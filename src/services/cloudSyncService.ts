import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import type {
  Announcement,
  AssignmentSubmission,
  AttendanceRecord,
  CalendarEvent,
  DiscussionParticipation,
  DiscussionThread,
  LMSState,
  MaterialCompletion,
  Meeting,
  QuizAttempt,
  SchoolClass,
  Subject,
  TeacherAssignment,
  UserAccount,
  UserRole,
} from '../types/lms';
import { normalizeSessionPolicy } from '../utils/lmsLogic';
import { APP_VERSION, CURRENT_SCHEMA_VERSION, migrateLMSState } from '../utils/versioning';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  parseCloudErrorMessage,
  sanitizeMemberDoc,
  stripUndefined,
  validateStateForCloud,
  type CloudValidationIssue,
  type ParsedCloudError,
} from './cloudValidation';
import { OperationType, db, handleFirestoreError } from './firebase';

export {
  BOOTSTRAPPED_ADMIN_EMAIL,
  parseCloudErrorMessage,
  validateStateForCloud,
  type CloudValidationIssue,
  type ParsedCloudError,
};

export const DEFAULT_SCHOOL_ID = 'smp-nusantara-1';
const COLLECTION_QUERY_LIMIT = 500;
const MAX_BATCH_OPS = 15;

function toMemberAccount(data: DocumentData): UserAccount {
  return {
    id: String(data.id ?? ''),
    name: String(data.name ?? ''),
    email: String(data.email ?? ''),
    username: typeof data.username === 'string' ? data.username : undefined,
    role: (data.role as UserRole) ?? 'siswa',
    identifier: String(data.identifier ?? ''),
    classId: typeof data.classId === 'string' ? data.classId : undefined,
    linkedStudentIds: Array.isArray(data.linkedStudentIds)
      ? (data.linkedStudentIds as string[])
      : undefined,
    active: data.active !== false,
  };
}

function serializeComparable(obj: unknown): string {
  try {
    return JSON.stringify(stripUndefined(obj));
  } catch {
    return '';
  }
}

interface PendingOp {
  type: 'set' | 'delete';
  path: string;
  id: string;
  data?: Record<string, unknown>;
}

async function commitBatchedOps(ops: PendingOp[]): Promise<void> {
  if (ops.length === 0) return;

  // Kelompokkan per koleksi agar batas evaluasi rules batch tetap aman dan error menunjuk koleksi spesifik.
  const groups = new Map<string, PendingOp[]>();
  for (const op of ops) {
    const bucket = groups.get(op.path) ?? [];
    bucket.push(op);
    groups.set(op.path, bucket);
  }

  for (const [colPath, colOps] of groups) {
    for (let i = 0; i < colOps.length; i += MAX_BATCH_OPS) {
      const chunk = colOps.slice(i, i + MAX_BATCH_OPS);
      const batch = writeBatch(db);
      for (const op of chunk) {
        const ref = doc(db, op.path, op.id);
        if (op.type === 'delete') {
          batch.delete(ref);
        } else {
          batch.set(ref, { ...stripUndefined(op.data ?? {}), updatedAt: serverTimestamp() });
        }
      }
      try {
        await batch.commit();
      } catch (error) {
        const sampleIds = chunk
          .slice(0, 3)
          .map((c) => c.id)
          .join(', ');
        const detailedPath = sampleIds ? `${colPath} [${sampleIds}]` : colPath;
        handleFirestoreError(error, OperationType.WRITE, detailedPath);
      }
    }
  }
}

export type LearningOwnerMap = {
  attendanceRecords: Record<string, string>;
  materialCompletions: Record<string, string>;
  assignmentSubmissions: Record<string, string>;
  quizAttempts: Record<string, string>;
  discussionParticipations: Record<string, string>;
};

export function createEmptyOwnerMap(): LearningOwnerMap {
  return {
    attendanceRecords: {},
    materialCompletions: {},
    assignmentSubmissions: {},
    quizAttempts: {},
    discussionParticipations: {},
  };
}

export interface CloudBootstrapResult {
  role: UserRole;
  schoolId: string;
  isNewSchool: boolean;
  schoolExists: boolean;
}

/**
 * Memastikan admin utama terdaftar di /admins dan /userDirectory saat masuk dengan akun Google terverifikasi.
 */
export async function ensureCloudSessionProfile(
  firebaseUser: User,
  fallbackConfig: LMSState['config']
): Promise<CloudBootstrapResult | null> {
  if (!firebaseUser.emailVerified || !firebaseUser.email) {
    return null;
  }

  const emailLower = firebaseUser.email.toLowerCase();
  const isBootstrapAdmin = emailLower === BOOTSTRAPPED_ADMIN_EMAIL;
  const uid = firebaseUser.uid;
  const schoolId = DEFAULT_SCHOOL_ID;

  // 1. Jika admin bootstrap, pastikan dokumen /admins/{uid} ada
  if (isBootstrapAdmin) {
    const adminPath = `admins/${uid}`;
    try {
      const adminSnap = await getDoc(doc(db, 'admins', uid));
      if (!adminSnap.exists()) {
        await setDoc(doc(db, 'admins', uid), {
          uid,
          email: emailLower,
          displayName: (firebaseUser.displayName || 'Administrator Sekolah').trim().slice(0, 120),
          createdAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, adminPath);
    }
  }

  // 2. Pastikan dokumen /schools/{schoolId} ada (hanya dibuat oleh admin)
  let schoolExists = false;
  let isNewSchool = false;
  const schoolPath = `schools/${schoolId}`;
  try {
    const schoolSnap = await getDoc(doc(db, 'schools', schoolId));
    schoolExists = schoolSnap.exists();
  } catch (error) {
    // Pengguna baru non-admin mungkin belum punya akses baca sebelum userDirectory dibuat
    if (!isBootstrapAdmin) {
      console.warn('Akses awal sekolah ditunda hingga direktori pengguna terdaftar.', error);
    }
  }

  if (!schoolExists && isBootstrapAdmin) {
    try {
      await setDoc(doc(db, 'schools', schoolId), {
        ownerUid: uid,
        schoolName: (fallbackConfig.schoolName || 'LMS Pawitikra').trim().slice(0, 160),
        schoolLogoUrl: (fallbackConfig.schoolLogoUrl ?? '').trim().slice(0, 600),
        npsn: (fallbackConfig.npsn ?? '').trim().slice(0, 40),
        academicYear: (fallbackConfig.academicYear || '2026/2027').trim().slice(0, 30),
        activeSemester: fallbackConfig.activeSemester === 'Genap' ? 'Genap' : 'Ganjil',
        meetingsEnabled: fallbackConfig.meetingsEnabled !== false,
        minQuizScore: Math.max(0, Math.min(100, Number(fallbackConfig.minQuizScore) || 0)),
        strictSequentialLocking: fallbackConfig.strictSequentialLocking !== false,
        sessionPolicy: normalizeSessionPolicy(fallbackConfig.sessionPolicy),
        schemaVersion: CURRENT_SCHEMA_VERSION,
        appVersion: APP_VERSION,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      schoolExists = true;
      isNewSchool = true;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, schoolPath);
    }
  }

  // 3. Cek atau buat /userDirectory/{uid}
  const dirPath = `userDirectory/${uid}`;
  let resolvedRole: UserRole = isBootstrapAdmin ? 'super_admin' : 'siswa';
  try {
    const dirSnap = await getDoc(doc(db, 'userDirectory', uid));
    if (dirSnap.exists()) {
      const data = dirSnap.data();
      if (typeof data.role === 'string') {
        resolvedRole = data.role as UserRole;
      }
      if (isBootstrapAdmin && resolvedRole !== 'super_admin') {
        resolvedRole = 'super_admin';
      }
      return {
        role: resolvedRole,
        schoolId: typeof data.schoolId === 'string' ? data.schoolId : schoolId,
        isNewSchool,
        schoolExists: true,
      };
    }

    if (isBootstrapAdmin || schoolExists) {
      await setDoc(doc(db, 'userDirectory', uid), {
        uid,
        email: emailLower,
        displayName: (firebaseUser.displayName || emailLower.split('@')[0] || 'Pengguna')
          .trim()
          .slice(0, 120),
        schoolId,
        role: resolvedRole,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, dirPath);
  }

  return {
    role: resolvedRole,
    schoolId,
    isNewSchool,
    schoolExists,
  };
}

/**
 * Memuat state LMS sekolah dari Cloud Firestore dengan batas query aman (kuota hemat).
 */
export async function loadSchoolStateFromCloud(
  schoolId: string,
  firebaseUser: User
): Promise<{ state: LMSState | null; isEmpty: boolean; ownerMap: LearningOwnerMap }> {
  const ownerMap = createEmptyOwnerMap();
  const schoolPath = `schools/${schoolId}`;
  let schoolData: DocumentData | undefined;
  try {
    const snap = await getDoc(doc(db, 'schools', schoolId));
    if (!snap.exists()) return { state: null, isEmpty: true, ownerMap };
    schoolData = snap.data();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, schoolPath);
  }

  const readSub = async (subName: string): Promise<DocumentData[]> => {
    const subPath = `schools/${schoolId}/${subName}`;
    try {
      const q = query(collection(db, subPath), limit(COLLECTION_QUERY_LIMIT));
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ ...d.data(), id: d.data().id ?? d.id }));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, subPath);
    }
  };

  const [
    membersDocs,
    classesDocs,
    subjectsDocs,
    assignmentsDocs,
    meetingsDocs,
    announcementsDocs,
    calendarDocs,
    attendanceDocs,
    materialDocs,
    submissionDocs,
    quizDocs,
    discussionPartDocs,
    threadDocs,
  ] = await Promise.all([
    readSub('members'),
    readSub('classes'),
    readSub('subjects'),
    readSub('teacherAssignments'),
    readSub('meetings'),
    readSub('announcements'),
    readSub('calendarEvents'),
    readSub('attendanceRecords'),
    readSub('materialCompletions'),
    readSub('assignmentSubmissions'),
    readSub('quizAttempts'),
    readSub('discussionParticipations'),
    readSub('discussionThreads'),
  ]);

  const stripMeta = <T,>(docs: DocumentData[]): T[] =>
    docs.map((raw) => {
      const copy = { ...raw };
      delete copy.updatedAt;
      delete copy.ownerUid;
      return copy as unknown as T;
    });

  const recordOwners = (docs: DocumentData[], bucket: keyof LearningOwnerMap) => {
    for (const d of docs) {
      const id = typeof d.id === 'string' ? d.id : '';
      const owner = typeof d.ownerUid === 'string' ? d.ownerUid : '';
      if (id && owner) {
        ownerMap[bucket][id] = owner;
      }
    }
  };

  recordOwners(attendanceDocs, 'attendanceRecords');
  recordOwners(materialDocs, 'materialCompletions');
  recordOwners(submissionDocs, 'assignmentSubmissions');
  recordOwners(quizDocs, 'quizAttempts');
  recordOwners(discussionPartDocs, 'discussionParticipations');

  const users = membersDocs.map(toMemberAccount);
  const isEmpty =
    users.length === 0 &&
    classesDocs.length === 0 &&
    subjectsDocs.length === 0 &&
    meetingsDocs.length === 0;

  if (
    isEmpty &&
    !users.some((u) => u.email.toLowerCase() === (firebaseUser.email ?? '').toLowerCase())
  ) {
    return { state: null, isEmpty: true, ownerMap };
  }

  const assembled: LMSState = {
    schemaVersion:
      typeof schoolData?.schemaVersion === 'number'
        ? schoolData.schemaVersion
        : CURRENT_SCHEMA_VERSION,
    appVersion:
      typeof schoolData?.appVersion === 'string' ? schoolData.appVersion : APP_VERSION,
    appliedPatches: [],
    config: {
      schoolName: String(schoolData?.schoolName ?? 'SMP Negeri 1 Nusantara'),
      schoolLogoUrl: String(schoolData?.schoolLogoUrl ?? ''),
      npsn: String(schoolData?.npsn ?? ''),
      academicYear: String(schoolData?.academicYear ?? '2026/2027'),
      activeSemester: schoolData?.activeSemester === 'Genap' ? 'Genap' : 'Ganjil',
      meetingsEnabled: schoolData?.meetingsEnabled !== false,
      minQuizScore:
        typeof schoolData?.minQuizScore === 'number' ? schoolData.minQuizScore : 75,
      strictSequentialLocking: schoolData?.strictSequentialLocking !== false,
      sessionPolicy: normalizeSessionPolicy(
        schoolData?.sessionPolicy as LMSState['config']['sessionPolicy']
      ),
    },
    users,
    classes: stripMeta<SchoolClass>(classesDocs),
    subjects: stripMeta<Subject>(subjectsDocs),
    teacherAssignments: stripMeta<TeacherAssignment>(assignmentsDocs),
    meetings: stripMeta<Meeting>(meetingsDocs),
    attendanceRecords: stripMeta<AttendanceRecord>(attendanceDocs),
    materialCompletions: stripMeta<MaterialCompletion>(materialDocs),
    assignmentSubmissions: stripMeta<AssignmentSubmission>(submissionDocs),
    quizAttempts: stripMeta<QuizAttempt>(quizDocs),
    discussionParticipations: stripMeta<DiscussionParticipation>(discussionPartDocs),
    discussionThreads: stripMeta<DiscussionThread>(threadDocs),
    announcements: stripMeta<Announcement>(announcementsDocs),
    calendarEvents: stripMeta<CalendarEvent>(calendarDocs),
  };

  return {
    state: migrateLMSState(assembled).state,
    isEmpty,
    ownerMap,
  };
}

function diffCollection<T extends { id: string }>(
  path: string,
  prevItems: T[],
  nextItems: T[],
  transform: (item: T) => Record<string, unknown>
): PendingOp[] {
  const ops: PendingOp[] = [];
  const prevMap = new Map(prevItems.map((item) => [item.id, item]));
  const nextMap = new Map(nextItems.map((item) => [item.id, item]));

  for (const [id, nextItem] of nextMap) {
    const prevItem = prevMap.get(id);
    if (!prevItem || serializeComparable(prevItem) !== serializeComparable(nextItem)) {
      ops.push({ type: 'set', path, id, data: transform(nextItem) });
    }
  }
  for (const id of prevMap.keys()) {
    if (!nextMap.has(id)) {
      ops.push({ type: 'delete', path, id });
    }
  }
  return ops;
}

/**
 * Mengunggah hanya dokumen yang berubah (diff) ke Firestore agar hemat kuota baca/tulis.
 */
export async function syncStateDiffToCloud(
  schoolId: string,
  prevState: LMSState,
  nextState: LMSState,
  actorUid: string,
  ownerMap?: LearningOwnerMap
): Promise<number> {
  const ops: PendingOp[] = [];
  const resolveOwner = (bucket: keyof LearningOwnerMap, id: string): string =>
    ownerMap?.[bucket]?.[id] ?? actorUid;

  if (
    serializeComparable(prevState.config) !== serializeComparable(nextState.config) ||
    prevState.schemaVersion !== nextState.schemaVersion ||
    prevState.appVersion !== nextState.appVersion
  ) {
    try {
      await setDoc(
        doc(db, 'schools', schoolId),
        stripUndefined({
          schoolName: nextState.config.schoolName,
          schoolLogoUrl: nextState.config.schoolLogoUrl ?? '',
          npsn: nextState.config.npsn,
          academicYear: nextState.config.academicYear,
          activeSemester: nextState.config.activeSemester,
          meetingsEnabled: nextState.config.meetingsEnabled,
          minQuizScore: nextState.config.minQuizScore,
          strictSequentialLocking: nextState.config.strictSequentialLocking,
          sessionPolicy: normalizeSessionPolicy(nextState.config.sessionPolicy),
          schemaVersion: nextState.schemaVersion ?? CURRENT_SCHEMA_VERSION,
          appVersion: nextState.appVersion ?? APP_VERSION,
          updatedAt: serverTimestamp(),
        }),
        { merge: true }
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `schools/${schoolId}`);
    }
  }

  ops.push(
    ...diffCollection(
      `schools/${schoolId}/members`,
      prevState.users,
      nextState.users,
      sanitizeMemberDoc
    ),
    ...diffCollection(
      `schools/${schoolId}/classes`,
      prevState.classes,
      nextState.classes,
      (c) => stripUndefined({ ...c }) as unknown as Record<string, unknown>
    ),
    ...diffCollection(
      `schools/${schoolId}/subjects`,
      prevState.subjects,
      nextState.subjects,
      (s) => stripUndefined({ ...s }) as unknown as Record<string, unknown>
    ),
    ...diffCollection(
      `schools/${schoolId}/teacherAssignments`,
      prevState.teacherAssignments,
      nextState.teacherAssignments,
      (ta) => stripUndefined({ ...ta }) as unknown as Record<string, unknown>
    ),
    ...diffCollection(
      `schools/${schoolId}/meetings`,
      prevState.meetings,
      nextState.meetings,
      (m) => stripUndefined({ ...m }) as unknown as Record<string, unknown>
    ),
    ...diffCollection(
      `schools/${schoolId}/announcements`,
      prevState.announcements ?? [],
      nextState.announcements ?? [],
      (a) => stripUndefined({ ...a }) as unknown as Record<string, unknown>
    ),
    ...diffCollection(
      `schools/${schoolId}/calendarEvents`,
      prevState.calendarEvents ?? [],
      nextState.calendarEvents ?? [],
      (ev) => stripUndefined({ ...ev }) as unknown as Record<string, unknown>
    ),
    ...diffCollection(
      `schools/${schoolId}/attendanceRecords`,
      prevState.attendanceRecords,
      nextState.attendanceRecords,
      (r) =>
        stripUndefined({
          ...r,
          ownerUid: resolveOwner('attendanceRecords', r.id),
        }) as unknown as Record<string, unknown>
    ),
    ...diffCollection(
      `schools/${schoolId}/materialCompletions`,
      prevState.materialCompletions,
      nextState.materialCompletions,
      (r) =>
        stripUndefined({
          ...r,
          ownerUid: resolveOwner('materialCompletions', r.id),
        }) as unknown as Record<string, unknown>
    ),
    ...diffCollection(
      `schools/${schoolId}/assignmentSubmissions`,
      prevState.assignmentSubmissions,
      nextState.assignmentSubmissions,
      (r) =>
        stripUndefined({
          ...r,
          ownerUid: resolveOwner('assignmentSubmissions', r.id),
        }) as unknown as Record<string, unknown>
    ),
    ...diffCollection(
      `schools/${schoolId}/quizAttempts`,
      prevState.quizAttempts,
      nextState.quizAttempts,
      (r) =>
        stripUndefined({
          ...r,
          ownerUid: resolveOwner('quizAttempts', r.id),
        }) as unknown as Record<string, unknown>
    ),
    ...diffCollection(
      `schools/${schoolId}/discussionParticipations`,
      prevState.discussionParticipations,
      nextState.discussionParticipations,
      (r) =>
        stripUndefined({
          ...r,
          ownerUid: resolveOwner('discussionParticipations', r.id),
        }) as unknown as Record<string, unknown>
    ),
    ...diffCollection(
      `schools/${schoolId}/discussionThreads`,
      prevState.discussionThreads ?? [],
      nextState.discussionThreads ?? [],
      (t) =>
        stripUndefined({
          ...t,
          messages: (t.messages ?? []).slice(-200),
        }) as unknown as Record<string, unknown>
    )
  );

  await commitBatchedOps(ops);
  return ops.length;
}

/**
 * Mengunggah state sekolah saat ini secara penuh ke Firestore (hanya dipanggil lewat aksi eksplisit admin).
 */
export async function uploadFullStateToCloud(
  schoolId: string,
  state: LMSState,
  actorUid: string,
  ownerMap?: LearningOwnerMap
): Promise<number> {
  const issues = validateStateForCloud(state);
  if (issues.length > 0) {
    const first = issues[0];
    throw new Error(
      `Validasi data gagal pada ${first.collection}/${first.docId} (${first.field}): ${first.message}`
    );
  }

  // Pertahankan ownerUid dan createdAt dari dokumen yang sudah ada di cloud agar re-upload idempoten.
  const mergedOwnerMap: LearningOwnerMap = {
    attendanceRecords: { ...(ownerMap?.attendanceRecords ?? {}) },
    materialCompletions: { ...(ownerMap?.materialCompletions ?? {}) },
    assignmentSubmissions: { ...(ownerMap?.assignmentSubmissions ?? {}) },
    quizAttempts: { ...(ownerMap?.quizAttempts ?? {}) },
    discussionParticipations: { ...(ownerMap?.discussionParticipations ?? {}) },
  };
  const existingCreatedAt = {
    announcements: new Map<string, string>(),
    calendarEvents: new Map<string, string>(),
    discussionThreads: new Map<string, string>(),
  };

  try {
    const readMeta = async (subName: string): Promise<DocumentData[]> => {
      const snap = await getDocs(
        query(collection(db, `schools/${schoolId}/${subName}`), limit(COLLECTION_QUERY_LIMIT))
      );
      return snap.docs.map((d) => ({ ...d.data(), id: d.data().id ?? d.id }));
    };

    const [att, mat, sub, qz, dpart, anns, cals, thrs] = await Promise.all([
      readMeta('attendanceRecords'),
      readMeta('materialCompletions'),
      readMeta('assignmentSubmissions'),
      readMeta('quizAttempts'),
      readMeta('discussionParticipations'),
      readMeta('announcements'),
      readMeta('calendarEvents'),
      readMeta('discussionThreads'),
    ]);

    const applyOwners = (docs: DocumentData[], bucket: keyof LearningOwnerMap) => {
      for (const d of docs) {
        if (typeof d.id === 'string' && typeof d.ownerUid === 'string') {
          mergedOwnerMap[bucket][d.id] = d.ownerUid;
        }
      }
    };
    applyOwners(att, 'attendanceRecords');
    applyOwners(mat, 'materialCompletions');
    applyOwners(sub, 'assignmentSubmissions');
    applyOwners(qz, 'quizAttempts');
    applyOwners(dpart, 'discussionParticipations');

    for (const d of anns) {
      if (typeof d.id === 'string' && typeof d.createdAt === 'string') {
        existingCreatedAt.announcements.set(d.id, d.createdAt);
      }
    }
    for (const d of cals) {
      if (typeof d.id === 'string' && typeof d.createdAt === 'string') {
        existingCreatedAt.calendarEvents.set(d.id, d.createdAt);
      }
    }
    for (const d of thrs) {
      if (typeof d.id === 'string' && typeof d.createdAt === 'string') {
        existingCreatedAt.discussionThreads.set(d.id, d.createdAt);
      }
    }
  } catch (error) {
    // Jika belum punya izin baca koleksi atau dokumen sekolah belum ada, lanjutkan agar error tulis yang presisi tampil.
    console.warn('Melewati pembacaan metadata existing sebelum unggah penuh:', error);
  }

  const normalizedState: LMSState = {
    ...state,
    announcements: (state.announcements ?? []).map((a) => ({
      ...a,
      createdAt: existingCreatedAt.announcements.get(a.id) ?? a.createdAt,
    })),
    calendarEvents: (state.calendarEvents ?? []).map((ev) => ({
      ...ev,
      createdAt: existingCreatedAt.calendarEvents.get(ev.id) ?? ev.createdAt,
    })),
    discussionThreads: (state.discussionThreads ?? []).map((t) => ({
      ...t,
      createdAt: existingCreatedAt.discussionThreads.get(t.id) ?? t.createdAt,
    })),
  };

  const emptyBaseline: LMSState = {
    schemaVersion: 0,
    appVersion: '',
    appliedPatches: [],
    config: {
      schoolName: '',
      schoolLogoUrl: '',
      npsn: '',
      academicYear: '',
      activeSemester: 'Ganjil',
      meetingsEnabled: false,
      minQuizScore: 0,
      strictSequentialLocking: false,
    },
    users: [],
    classes: [],
    subjects: [],
    teacherAssignments: [],
    meetings: [],
    attendanceRecords: [],
    materialCompletions: [],
    assignmentSubmissions: [],
    quizAttempts: [],
    discussionParticipations: [],
    discussionThreads: [],
    announcements: [],
    calendarEvents: [],
  };

  return syncStateDiffToCloud(schoolId, emptyBaseline, normalizedState, actorUid, mergedOwnerMap);
}
