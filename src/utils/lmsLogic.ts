import type {
  ActivityKey,
  Announcement,
  CalendarEvent,
  CalendarEventCategory,
  DiscussionThread,
  LMSState,
  LinkBadgeInfo,
  MaterialItem,
  Meeting,
  QuizAttempt,
  QuizQuestion,
  QuizQuestionType,
  SchoolClass,
  SessionPolicy,
  StoredSessionMeta,
  StudentMeetingProgress,
  UserAccount,
  UserRole,
} from '../types/lms';
import { APP_VERSION, CURRENT_SCHEMA_VERSION, migrateLMSState } from './versioning';

export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  kepala_sekolah: 'Kepala Sekolah',
  guru: 'Guru',
  siswa: 'Siswa',
  orang_tua: 'Orang Tua',
};

export const ACTIVITY_LABELS: Record<ActivityKey, string> = {
  attendance: 'Presensi Kehadiran',
  material: 'Materi Pembelajaran',
  assignment: 'Tugas (Tautan)',
  quiz: 'Kuis',
  discussion: 'Diskusi Teks Kelas',
};

export const ACTIVITY_ORDER: ActivityKey[] = [
  'attendance',
  'material',
  'assignment',
  'quiz',
  'discussion',
];

export interface UrlValidationResult {
  valid: boolean;
  normalized: string;
  error: string | null;
}

/**
 * Validasi ketat tautan eksternal: wajib berawalan https:// dan memiliki host valid.
 */
export function validateHttpsUrl(
  rawInput: string,
  options?: { required?: boolean }
): UrlValidationResult {
  const required = options?.required ?? true;
  const trimmed = rawInput.trim();

  if (!trimmed) {
    return required
      ? {
          valid: false,
          normalized: '',
          error: 'Tautan wajib diisi dan harus diawali dengan https://',
        }
      : { valid: true, normalized: '', error: null };
  }

  if (/\s/.test(trimmed)) {
    return {
      valid: false,
      normalized: '',
      error: 'Tautan tidak boleh mengandung spasi.',
    };
  }

  if (!/^https:\/\//i.test(trimmed)) {
    return {
      valid: false,
      normalized: '',
      error: 'Gunakan tautan aman yang diawali https:// (bukan http:// atau teks biasa).',
    };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return {
        valid: false,
        normalized: '',
        error: 'Protokol harus https://.',
      };
    }
    if (!parsed.hostname || !parsed.hostname.includes('.') || parsed.hostname.startsWith('.') || parsed.hostname.endsWith('.')) {
      return {
        valid: false,
        normalized: '',
        error: 'Domain tautan tidak valid (contoh: https://drive.google.com/...).',
      };
    }
    return { valid: true, normalized: parsed.toString(), error: null };
  } catch {
    return {
      valid: false,
      normalized: '',
      error: 'Format tautan tidak valid. Periksa kembali URL Anda.',
    };
  }
}

/**
 * Mengubah tautan berbagi Google Drive menjadi tautan gambar langsung agar logo
 * sekolah tampil normal di halaman login, sidebar, dan laporan cetak.
 */
export function resolveSchoolLogoUrl(rawInput?: string): string {
  const trimmed = (rawInput ?? '').trim();
  if (!trimmed) return '';
  if (!/^https:\/\//i.test(trimmed)) return trimmed;

  const fileMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  if (fileMatch?.[1]) {
    return `https://drive.google.com/thumbnail?id=${fileMatch[1]}&sz=w256`;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname.toLowerCase().endsWith('drive.google.com')) {
      const id = parsed.searchParams.get('id');
      if (id && /^[a-zA-Z0-9_-]+$/.test(id)) {
        return `https://drive.google.com/thumbnail?id=${id}&sz=w256`;
      }
    }
  } catch {
    return trimmed;
  }
  return trimmed;
}

/**
 * Deteksi sumber tautan otomatis untuk menampilkan badge ikon dan nama layanan.
 */
export function detectLinkSource(url: string): LinkBadgeInfo {
  if (!url) {
    return { type: 'general', label: 'Belum ada tautan', hostname: '' };
  }
  let host = '';
  let path = '';
  try {
    const parsed = new URL(url);
    host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    path = parsed.pathname.toLowerCase();
  } catch {
    return { type: 'general', label: 'Link Umum', hostname: '' };
  }

  if (host === 'youtu.be' || host.endsWith('youtube.com')) {
    return { type: 'youtube', label: 'YouTube', hostname: host };
  }
  if (host === 'meet.google.com') {
    return { type: 'gmeet', label: 'Google Meet', hostname: host };
  }
  if (host === 'docs.google.com') {
    if (path.includes('/forms')) {
      return { type: 'gforms', label: 'Google Forms', hostname: host };
    }
    if (path.includes('/presentation')) {
      return { type: 'gslides', label: 'Google Slides', hostname: host };
    }
    return { type: 'gdocs', label: 'Google Docs', hostname: host };
  }
  if (host === 'forms.gle') {
    return { type: 'gforms', label: 'Google Forms', hostname: host };
  }
  if (host === 'drive.google.com') {
    return { type: 'gdrive', label: 'Google Drive', hostname: host };
  }
  if (host.endsWith('zoom.us')) {
    return { type: 'zoom', label: 'Zoom', hostname: host };
  }
  if (host.endsWith('canva.com') || host.endsWith('canva.link')) {
    return { type: 'canva', label: 'Canva', hostname: host };
  }
  if (host.endsWith('quizizz.com')) {
    return { type: 'quizizz', label: 'Quizizz', hostname: host };
  }
  if (host.endsWith('wordwall.net')) {
    return { type: 'wordwall', label: 'Wordwall', hostname: host };
  }
  return { type: 'general', label: 'Link Umum', hostname: host };
}

export interface LMSActivityIndex {
  attendanceByKey: Map<string, LMSState['attendanceRecords'][number]>;
  materialKeys: Set<string>;
  assignmentByKey: Map<string, LMSState['assignmentSubmissions'][number]>;
  quizByKey: Map<string, LMSState['quizAttempts'][number]>;
  discussionByKey: Map<string, LMSState['discussionParticipations'][number]>;
  meetingsBySubjectClass: Map<string, Meeting[]>;
}

export function activityPairKey(meetingId: string, studentId: string): string {
  return `${meetingId}::${studentId}`;
}

export function buildLMSActivityIndex(state: LMSState): LMSActivityIndex {
  const attendanceByKey = new Map<string, LMSState['attendanceRecords'][number]>();
  for (const r of state.attendanceRecords) {
    attendanceByKey.set(activityPairKey(r.meetingId, r.studentId), r);
  }
  const materialKeys = new Set<string>();
  for (const r of state.materialCompletions) {
    materialKeys.add(activityPairKey(r.meetingId, r.studentId));
  }
  const assignmentByKey = new Map<string, LMSState['assignmentSubmissions'][number]>();
  for (const r of state.assignmentSubmissions) {
    assignmentByKey.set(activityPairKey(r.meetingId, r.studentId), r);
  }
  const quizByKey = new Map<string, LMSState['quizAttempts'][number]>();
  for (const r of state.quizAttempts) {
    quizByKey.set(activityPairKey(r.meetingId, r.studentId), r);
  }
  const discussionByKey = new Map<string, LMSState['discussionParticipations'][number]>();
  for (const r of state.discussionParticipations) {
    discussionByKey.set(activityPairKey(r.meetingId, r.studentId), r);
  }
  const meetingsBySubjectClass = new Map<string, Meeting[]>();
  for (const m of state.meetings) {
    if (!m.active) continue;
    const key = `${m.subjectId}::${m.classId}`;
    const list = meetingsBySubjectClass.get(key);
    if (list) list.push(m);
    else meetingsBySubjectClass.set(key, [m]);
  }
  for (const list of meetingsBySubjectClass.values()) {
    list.sort((a, b) => a.orderNumber - b.orderNumber);
  }
  return {
    attendanceByKey,
    materialKeys,
    assignmentByKey,
    quizByKey,
    discussionByKey,
    meetingsBySubjectClass,
  };
}

/**
 * Hitung progres & status kunci berjenjang (Sequential Locking) untuk seluruh pertemuan
 * pada satu mata pelajaran dan kelas bagi seorang siswa.
 * Mendukung indeks opsional (O(1)) untuk performa optimal pada ratusan siswa.
 */
export function computeSubjectMeetingProgress(
  state: LMSState,
  studentId: string,
  subjectId: string,
  classId: string,
  index?: LMSActivityIndex
): StudentMeetingProgress[] {
  const meetings = index
    ? (index.meetingsBySubjectClass.get(`${subjectId}::${classId}`) ?? [])
    : state.meetings
        .filter((m) => m.subjectId === subjectId && m.classId === classId && m.active)
        .sort((a, b) => a.orderNumber - b.orderNumber);

  const results: StudentMeetingProgress[] = [];

  for (let i = 0; i < meetings.length; i++) {
    const meeting = meetings[i];
    const pairKey = activityPairKey(meeting.id, studentId);
    const hasAttendance = index
      ? index.attendanceByKey.has(pairKey)
      : state.attendanceRecords.some(
          (r) => r.meetingId === meeting.id && r.studentId === studentId
        );
    const hasMaterial = index
      ? index.materialKeys.has(pairKey)
      : state.materialCompletions.some(
          (r) => r.meetingId === meeting.id && r.studentId === studentId
        );
    const hasAssignment = index
      ? index.assignmentByKey.has(pairKey)
      : state.assignmentSubmissions.some(
          (r) => r.meetingId === meeting.id && r.studentId === studentId
        );
    const meetingMinScore = getMeetingMinQuizScore(meeting, state.config.minQuizScore);
    const quizAttempt = index
      ? index.quizByKey.get(pairKey)
      : state.quizAttempts.find(
          (r) => r.meetingId === meeting.id && r.studentId === studentId
        );
    const quizState = getQuizVerificationState(quizAttempt, meetingMinScore);
    const hasQuiz = quizState === 'passed';
    const hasDiscussion = index
      ? index.discussionByKey.has(pairKey)
      : state.discussionParticipations.some(
          (r) => r.meetingId === meeting.id && r.studentId === studentId
        );

    const activities: Record<ActivityKey, boolean> = {
      attendance: hasAttendance,
      material: hasMaterial,
      assignment: hasAssignment,
      quiz: hasQuiz,
      discussion: hasDiscussion,
    };

    const missingLabels = ACTIVITY_ORDER.filter((key) => !activities[key]).map((key) => {
      if (key === 'quiz') {
        if (quizState === 'pending') {
          return quizAttempt?.mode === 'json'
            ? 'Kuis (Belum memenuhi KKM · menunggu verifikasi remidi)'
            : 'Kuis (Menunggu verifikasi guru)';
        }
        if (quizState === 'remedial') return 'Kuis (Soal remidi terbuka)';
      }
      return ACTIVITY_LABELS[key];
    });
    const completedCount = ACTIVITY_ORDER.length - missingLabels.length;
    const totalCount = ACTIVITY_ORDER.length;
    const percent = Math.round((completedCount / totalCount) * 100);
    const isCompleted = completedCount === totalCount;

    let isUnlocked = true;
    let lockReason: string | null = null;

    if (!state.config.meetingsEnabled) {
      isUnlocked = false;
      lockReason = 'Akses pertemuan sedang dinonaktifkan oleh Super Admin.';
    } else if (state.config.strictSequentialLocking && i > 0) {
      const prev = results[i - 1];
      if (!prev.isCompleted) {
        isUnlocked = false;
        lockReason = `Selesaikan seluruh kegiatan pada Pertemuan ${prev.orderNumber} terlebih dahulu (${prev.missingLabels.join(', ')}).`;
      }
    }

    results.push({
      meetingId: meeting.id,
      orderNumber: meeting.orderNumber,
      isUnlocked,
      isCompleted,
      percent,
      completedCount,
      totalCount,
      activities,
      missingLabels,
      lockReason,
    });
  }

  return results;
}

export function computeOverallSubjectPercent(
  meetingProgressList: StudentMeetingProgress[]
): number {
  if (meetingProgressList.length === 0) return 0;
  const sum = meetingProgressList.reduce((acc, item) => acc + item.percent, 0);
  return Math.round(sum / meetingProgressList.length);
}

/**
 * Menghapus pertemuan beserta seluruh data terkait (presensi, materi selesai,
 * pengumpulan tugas, percobaan kuis, partisipasi diskusi, dan utas diskusi kelas).
 */
export function deleteMeetingCascade(state: LMSState, meetingId: string): LMSState {
  return {
    ...state,
    meetings: state.meetings.filter((m) => m.id !== meetingId),
    attendanceRecords: state.attendanceRecords.filter((r) => r.meetingId !== meetingId),
    materialCompletions: state.materialCompletions.filter((r) => r.meetingId !== meetingId),
    assignmentSubmissions: state.assignmentSubmissions.filter((r) => r.meetingId !== meetingId),
    quizAttempts: state.quizAttempts.filter((r) => r.meetingId !== meetingId),
    discussionParticipations: state.discussionParticipations.filter(
      (r) => r.meetingId !== meetingId
    ),
    discussionThreads: state.discussionThreads
      ? state.discussionThreads.filter((t) => t.meetingId !== meetingId)
      : state.discussionThreads,
  };
}

export interface CopyMeetingTarget {
  subjectId: string;
  classId: string;
}

export interface CopyMeetingOptions {
  teacherId: string;
  titleOverride?: string;
  scheduledDateOverride?: string;
  includeDiscussionThread?: boolean;
}

/**
 * Menyalin satu pertemuan (beserta materi, tugas, kuis dengan tipe/gambar,
 * pertanyaan pemantik diskusi, dan tautan Google Meet opsional) ke satu atau
 * beberapa kelas tujuan tanpa membawa data/nilai siswa.
 */
export function copyMeetingToTargets(
  state: LMSState,
  sourceMeetingId: string,
  targets: CopyMeetingTarget[],
  options: CopyMeetingOptions
): { state: LMSState; createdMeetings: Meeting[] } {
  const source = state.meetings.find((m) => m.id === sourceMeetingId);
  if (!source || targets.length === 0) {
    return { state, createdMeetings: [] };
  }

  const seenTargetKeys = new Set<string>();
  const uniqueTargets: CopyMeetingTarget[] = [];
  for (const t of targets) {
    const key = `${t.subjectId}::${t.classId}`;
    if (!seenTargetKeys.has(key)) {
      seenTargetKeys.add(key);
      uniqueTargets.push(t);
    }
  }

  const nextMeetings = [...state.meetings];
  const nextThreads: DiscussionThread[] = [...(state.discussionThreads ?? [])];
  const createdMeetings: Meeting[] = [];
  const sourceMaterials = getMeetingMaterials(source);
  const nowIso = new Date().toISOString();
  const includeThread = options.includeDiscussionThread !== false;
  const trimmedTitleOverride = options.titleOverride?.trim() ?? '';
  const trimmedDateOverride = options.scheduledDateOverride?.trim() ?? '';

  for (const target of uniqueTargets) {
    const existingInTarget = nextMeetings.filter(
      (m) => m.subjectId === target.subjectId && m.classId === target.classId
    );
    const nextOrder =
      existingInTarget.length > 0
        ? Math.max(...existingInTarget.map((m) => m.orderNumber)) + 1
        : 1;
    const isSameBucket =
      target.subjectId === source.subjectId && target.classId === source.classId;
    const copiedTitle =
      trimmedTitleOverride ||
      (isSameBucket ? `${source.title} (Salinan)` : source.title);

    const clonedMaterials: MaterialItem[] = sourceMaterials.map((mat) => ({
      ...mat,
      id: createId('mat'),
    }));
    const primaryMaterial = clonedMaterials[0] ?? {
      title: source.material.title,
      description: source.material.description,
      url: source.material.url,
    };

    const clonedQuestions: QuizQuestion[] = source.quiz.questions.map((q) => ({
      ...q,
      id: createId('q'),
      options: [...q.options],
      ...(q.correctIndices ? { correctIndices: [...q.correctIndices] } : {}),
    }));

    const newMeetingId = createId('mtg');
    const copiedMeeting: Meeting = {
      ...structuredClone(source),
      id: newMeetingId,
      subjectId: target.subjectId,
      classId: target.classId,
      orderNumber: nextOrder,
      title: copiedTitle,
      scheduledDate: trimmedDateOverride || source.scheduledDate,
      material: {
        title: primaryMaterial.title,
        description: primaryMaterial.description,
        url: primaryMaterial.url,
      },
      materials: clonedMaterials,
      quiz: {
        ...structuredClone(source.quiz),
        questions: clonedQuestions,
      },
      discussion: { ...source.discussion },
      onlineMeet: source.onlineMeet ? { ...source.onlineMeet } : undefined,
    };

    nextMeetings.push(copiedMeeting);
    createdMeetings.push(copiedMeeting);

    if (includeThread && copiedMeeting.discussion.topic.trim()) {
      nextThreads.unshift({
        id: createId('thr'),
        subjectId: target.subjectId,
        classId: target.classId,
        meetingId: newMeetingId,
        teacherId: options.teacherId,
        question: copiedMeeting.discussion.topic.trim(),
        promptImageUrl: copiedMeeting.discussion.promptImageUrl,
        referenceUrl: copiedMeeting.discussion.referenceUrl,
        isOpen: true,
        createdAt: nowIso,
        messages: [],
      });
    }
  }

  return {
    state: {
      ...state,
      meetings: nextMeetings,
      discussionThreads: state.discussionThreads || includeThread ? nextThreads : state.discussionThreads,
    },
    createdMeetings,
  };
}

export const QUESTION_TYPE_LABELS: Record<QuizQuestionType, string> = {
  single: 'Pilihan Ganda',
  multiple: 'Pilihan Ganda Kompleks',
  true_false: 'Benar / Salah',
};

export function getQuestionType(question: QuizQuestion): QuizQuestionType {
  if (question.type === 'multiple' || question.type === 'true_false') {
    return question.type;
  }
  return 'single';
}

export function normalizeCorrectIndices(question: QuizQuestion): number[] {
  const qType = getQuestionType(question);
  if (qType === 'multiple') {
    const raw = Array.isArray(question.correctIndices) && question.correctIndices.length > 0
      ? question.correctIndices
      : [question.correctIndex];
    const unique = Array.from(
      new Set(raw.filter((n) => Number.isInteger(n) && n >= 0 && n < question.options.length))
    );
    return unique.sort((a, b) => a - b);
  }
  const idx = Number.isInteger(question.correctIndex) ? question.correctIndex : 0;
  return [idx];
}

export function isQuizQuestionComplete(question: QuizQuestion): boolean {
  if (!question.question.trim()) return false;
  if (question.imageUrl?.trim() && !validateQuizImageUrl(question.imageUrl).valid) return false;
  const qType = getQuestionType(question);
  if (qType === 'true_false') {
    return (
      question.options.length === 2 &&
      question.options.every((opt) => Boolean(opt.trim())) &&
      (question.correctIndex === 0 || question.correctIndex === 1)
    );
  }
  if (qType === 'multiple') {
    const keys = normalizeCorrectIndices(question);
    return (
      question.options.length === 4 &&
      question.options.every((opt) => Boolean(opt.trim())) &&
      keys.length >= 1
    );
  }
  return (
    question.options.length === 4 &&
    question.options.every((opt) => Boolean(opt.trim())) &&
    Number.isInteger(question.correctIndex) &&
    question.correctIndex >= 0 &&
    question.correctIndex <= 3
  );
}

export function isQuestionAnswerCorrect(
  question: QuizQuestion,
  selectedOriginalIndices: number[]
): boolean {
  const qType = getQuestionType(question);
  const selected = Array.from(
    new Set(selectedOriginalIndices.filter((n) => Number.isInteger(n)))
  ).sort((a, b) => a - b);
  if (selected.length === 0) return false;
  if (qType === 'multiple') {
    const expected = normalizeCorrectIndices(question);
    return (
      expected.length === selected.length &&
      expected.every((val, idx) => val === selected[idx])
    );
  }
  return selected.length === 1 && selected[0] === question.correctIndex;
}

export interface ShuffledQuizOption {
  originalIndex: number;
  text: string;
}

export interface ShuffledQuizQuestion {
  question: QuizQuestion;
  options: ShuffledQuizOption[];
}

function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createSeededRng(seed: string): () => number {
  let a = hashSeed(seed) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleArray<T>(items: T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Mengacak urutan soal dan pilihan jawaban secara deterministik berdasarkan seed
 * (mis. studentId + meetingId + attemptNumber) agar urutan konsisten selama siswa mengerjakan.
 */
export function buildShuffledQuiz(
  questions: QuizQuestion[],
  seed: string
): ShuffledQuizQuestion[] {
  const qRng = createSeededRng(`${seed}:questions`);
  const orderedQuestions = shuffleArray(questions, qRng);
  return orderedQuestions.map((question) => {
    const oRng = createSeededRng(`${seed}:opt:${question.id}`);
    const indexedOptions: ShuffledQuizOption[] = question.options.map((text, originalIndex) => ({
      originalIndex,
      text,
    }));
    return {
      question,
      options: shuffleArray(indexedOptions, oRng),
    };
  });
}

/**
 * Hitung skor kuis berbasis teks/gambar (mendukung Pilihan Ganda, PG Kompleks, Benar/Salah).
 * Menerima format lama number[] maupun format baru Record<questionId, originalIndices[]>.
 */
export function calculateQuizScore(
  questions: QuizQuestion[],
  selectedAnswers: number[] | Record<string, number[]>,
  minQuizScore: number
): { score: number; correctCount: number; total: number; passed: boolean } {
  const total = questions.length;
  if (total === 0) {
    return { score: 0, correctCount: 0, total: 0, passed: false };
  }
  let correctCount = 0;
  for (let i = 0; i < total; i++) {
    const q = questions[i];
    const picked = Array.isArray(selectedAnswers)
      ? (selectedAnswers[i] !== undefined ? [selectedAnswers[i]] : [])
      : (selectedAnswers[q.id] ?? []);
    if (isQuestionAnswerCorrect(q, picked)) {
      correctCount++;
    }
  }
  const score = Math.round((correctCount / total) * 100);
  return {
    score,
    correctCount,
    total,
    passed: score >= minQuizScore,
  };
}

/**
 * Evaluasi hasil pengumpulan kuis bawaan (mode 'json'):
 * - Jika skor >= KKM: langsung lulus & terverifikasi agar siswa dapat membuka materi berikutnya.
 * - Jika skor < KKM: berstatus pending dan menunggu verifikasi guru untuk membuka soal remidi.
 */
export function evaluateJsonQuizSubmission(
  questions: QuizQuestion[],
  selectedAnswers: number[] | Record<string, number[]>,
  minQuizScore: number
): {
  score: number;
  correctCount: number;
  total: number;
  passed: boolean;
  verificationStatus: 'verified' | 'pending';
  remedialUnlocked: boolean;
} {
  const result = calculateQuizScore(questions, selectedAnswers, minQuizScore);
  if (result.passed) {
    return {
      ...result,
      verificationStatus: 'verified',
      remedialUnlocked: false,
    };
  }
  return {
    ...result,
    verificationStatus: 'pending',
    remedialUnlocked: false,
  };
}

/**
 * Validasi gambar soal kuis (opsional):
 * menerima https://, aset lokal /src/assets/..., atau data URL gambar aman hasil kompresi unggahan.
 */
export function validateQuizImageUrl(rawInput: string): UrlValidationResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: true, normalized: '', error: null };
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return { valid: true, normalized: trimmed, error: null };
  }
  return validatePromptImageUrl(trimmed);
}

/**
 * Validasi dan parsing JSON pertanyaan kuis (Pilihan Ganda, Pilihan Ganda Kompleks, Benar/Salah).
 */
export function parseQuizQuestionsJson(rawJson: string): {
  valid: boolean;
  questions: QuizQuestion[];
  error: string | null;
} {
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return {
        valid: false,
        questions: [],
        error: 'JSON kuis harus berupa array minimal 1 soal.',
      };
    }

    const questions: QuizQuestion[] = [];
    for (let i = 0; i < parsed.length; i++) {
      const item = parsed[i];
      if (!item || typeof item.question !== 'string' || !item.question.trim()) {
        return {
          valid: false,
          questions: [],
          error: `Format soal ke-${i + 1} tidak valid. Kolom question wajib diisi.`,
        };
      }

      const rawImg = typeof item.imageUrl === 'string' ? item.imageUrl.trim() : '';
      if (rawImg && !validateQuizImageUrl(rawImg).valid) {
        return {
          valid: false,
          questions: [],
          error: `URL gambar pada soal ke-${i + 1} tidak valid.`,
        };
      }

      const qType: QuizQuestionType =
        item.type === 'multiple' || item.type === 'true_false' ? item.type : 'single';
      const id = typeof item.id === 'string' && item.id.trim() ? item.id : `q-${i + 1}`;
      const imagePart = rawImg ? { imageUrl: validateQuizImageUrl(rawImg).normalized } : {};

      if (qType === 'true_false') {
        const opts =
          Array.isArray(item.options) &&
          item.options.length === 2 &&
          item.options.every((opt: unknown) => typeof opt === 'string' && opt.trim())
            ? [item.options[0].trim(), item.options[1].trim()]
            : ['Benar', 'Salah'];
        if (item.correctIndex !== 0 && item.correctIndex !== 1) {
          return {
            valid: false,
            questions: [],
            error: `Soal Benar/Salah ke-${i + 1} wajib memiliki correctIndex 0 (Benar) atau 1 (Salah).`,
          };
        }
        questions.push({
          id,
          type: 'true_false',
          question: item.question.trim(),
          ...imagePart,
          options: opts,
          correctIndex: item.correctIndex,
        });
      } else if (qType === 'multiple') {
        if (
          !Array.isArray(item.options) ||
          item.options.length !== 4 ||
          item.options.some((opt: unknown) => typeof opt !== 'string' || !opt.trim()) ||
          !Array.isArray(item.correctIndices) ||
          item.correctIndices.length === 0 ||
          item.correctIndices.some(
            (n: unknown) => typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 3
          )
        ) {
          return {
            valid: false,
            questions: [],
            error: `Soal Pilihan Ganda Kompleks ke-${i + 1} wajib memiliki 4 options teks dan array correctIndices (0-3) minimal 1 kunci.`,
          };
        }
        const uniqueKeys = Array.from(new Set(item.correctIndices as number[])).sort((a, b) => a - b);
        questions.push({
          id,
          type: 'multiple',
          question: item.question.trim(),
          ...imagePart,
          options: item.options.map((opt: string) => opt.trim()),
          correctIndex: uniqueKeys[0],
          correctIndices: uniqueKeys,
        });
      } else {
        if (
          !Array.isArray(item.options) ||
          item.options.length !== 4 ||
          item.options.some((opt: unknown) => typeof opt !== 'string' || !opt.trim()) ||
          typeof item.correctIndex !== 'number' ||
          item.correctIndex < 0 ||
          item.correctIndex > 3 ||
          !Number.isInteger(item.correctIndex)
        ) {
          return {
            valid: false,
            questions: [],
            error: `Format soal ke-${i + 1} tidak valid. Wajib memiliki question, 4 options teks, dan correctIndex (0-3).`,
          };
        }
        questions.push({
          id,
          type: 'single',
          question: item.question.trim(),
          ...imagePart,
          options: item.options.map((opt: string) => opt.trim()),
          correctIndex: item.correctIndex,
        });
      }
    }

    return { valid: true, questions, error: null };
  } catch {
    return {
      valid: false,
      questions: [],
      error: 'Sintaks JSON tidak valid. Periksa tanda kurung, koma, dan tanda kutip.',
    };
  }
}

/**
 * Ambil daftar seluruh tautan materi pada sebuah pertemuan (mendukung 1 atau lebih link).
 */
export function getMeetingMaterials(meeting: Meeting): MaterialItem[] {
  if (Array.isArray(meeting.materials) && meeting.materials.length > 0) {
    return meeting.materials;
  }
  if (meeting.material && (meeting.material.title || meeting.material.url)) {
    return [
      {
        id: `${meeting.id}-mat-1`,
        title: meeting.material.title,
        description: meeting.material.description,
        url: meeting.material.url,
      },
    ];
  }
  return [];
}

/**
 * Ambil batas nilai minimal remidi kuis untuk sebuah pertemuan (fallback ke konfigurasi sekolah).
 */
export function getMeetingMinQuizScore(
  meeting: Meeting,
  schoolDefault: number
): number {
  const custom = meeting.quiz.minQuizScore;
  if (typeof custom === 'number' && !Number.isNaN(custom) && custom >= 0 && custom <= 100) {
    return Math.round(custom);
  }
  return schoolDefault;
}

export type QuizVerificationViewState = 'none' | 'pending' | 'passed' | 'remedial';

/**
 * Cek apakah nilai kuis sudah diverifikasi guru.
 * Mendukung kompatibilitas mundur data lama tanpa field verificationStatus.
 */
export function isQuizAttemptVerified(attempt: QuizAttempt | undefined): boolean {
  if (!attempt) return false;
  if (attempt.verificationStatus === 'pending') return false;
  if (attempt.verificationStatus === 'verified') return true;
  return Boolean(attempt.teacherVerified || attempt.gradedAt);
}

/**
 * Cek apakah peserta sudah memenuhi nilai kuis:
 * wajib sudah diverifikasi guru DAN (skor >= KKM pertemuan atau tanda lulus manual guru).
 */
export function isQuizAttemptPassing(
  attempt: QuizAttempt | undefined,
  minScore: number
): boolean {
  if (!attempt || !isQuizAttemptVerified(attempt)) return false;
  return Boolean(attempt.teacherVerified || attempt.score >= minScore);
}

/**
 * Kembalikan status ringkas kuis untuk tampilan Siswa, Guru, dan Orang Tua.
 */
export function getQuizVerificationState(
  attempt: QuizAttempt | undefined,
  minScore: number
): QuizVerificationViewState {
  if (!attempt) return 'none';
  if (!isQuizAttemptVerified(attempt)) return 'pending';
  return isQuizAttemptPassing(attempt, minScore) ? 'passed' : 'remedial';
}

/**
 * Cek kelengkapan 5 komponen kegiatan pada pertemuan yang dibuat Guru.
 */
export function getMeetingCompleteness(meeting: Meeting): {
  filledCount: number;
  totalCount: number;
  percent: number;
  missingComponents: string[];
} {
  const materials = getMeetingMaterials(meeting);
  const hasValidMaterial = materials.some(
    (item) => Boolean(item.title.trim() && item.url.trim())
  );
  const checks: Array<{ ok: boolean; label: string }> = [
    { ok: Boolean(meeting.attendance.isOpen || meeting.attendance.note.trim()), label: 'Presensi' },
    { ok: hasValidMaterial, label: 'Materi' },
    { ok: Boolean(meeting.assignment.title.trim() && meeting.assignment.instructions.trim()), label: 'Tugas' },
    {
      ok:
        meeting.quiz.mode === 'link'
          ? Boolean(meeting.quiz.externalUrl.trim())
          : meeting.quiz.questions.length > 0,
      label: 'Kuis',
    },
    {
      ok: Boolean(
        meeting.discussion.topic.trim() ||
          meeting.discussion.promptImageUrl?.trim() ||
          meeting.discussion.meetUrl?.trim()
      ),
      label: 'Diskusi',
    },
  ];

  const filledCount = checks.filter((c) => c.ok).length;
  const missingComponents = checks.filter((c) => !c.ok).map((c) => c.label);
  return {
    filledCount,
    totalCount: checks.length,
    percent: Math.round((filledCount / checks.length) * 100),
    missingComponents,
  };
}

/**
 * Sanitasi nilai sel CSV untuk mencegah formula injection dan escaping kutip.
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildCsvContent(
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>
): string {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}

export function triggerCsvDownload(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

/**
 * Format timestamp ISO menjadi format Indonesia ringkas.
 */
export function formatDateTimeId(iso: string | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatDateId(dateStr: string | undefined): string {
  if (!dateStr) return '—';
  const date = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(date.getTime())) return dateStr;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export const DEFAULT_USER_PASSWORD = 'sekolah123';

/**
 * Hash deterministik ringan untuk autentikasi demo sisi klien (localStorage).
 * Catatan: pada produksi server-side, gunakan bcrypt/argon2 atau layanan Auth (Supabase/Firebase).
 */
export function hashPasswordLocal(plain: string): string {
  const salted = `lms-ringan::${plain}`;
  let h1 = 0xdeadbeef ^ salted.length;
  let h2 = 0x41c6ce57 ^ salted.length;
  for (let i = 0; i < salted.length; i++) {
    const ch = salted.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `h1_${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

export function sanitizeUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '.')
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/^[._-]+|[._-]+$/g, '');
}

export function deriveUsernameFromEmail(email: string): string {
  const prefix = email.trim().toLowerCase().split('@')[0] ?? '';
  return sanitizeUsername(prefix) || 'user';
}

export function generateTemporaryPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let result = 'Skl';
  for (let i = 0; i < 5; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

export function authenticateUser(
  users: UserAccount[],
  rawLogin: string,
  rawPassword: string
): { ok: true; user: UserAccount } | { ok: false; error: string } {
  const login = rawLogin.trim().toLowerCase();
  const password = rawPassword.trim();
  if (!login) {
    return { ok: false, error: 'Masukkan alamat email yang terdaftar.' };
  }
  if (!password) {
    return { ok: false, error: 'Masukkan kata sandi akun Anda.' };
  }

  const emailMatchedUser = users.find((u) => u.email.toLowerCase() === login);
  const user =
    emailMatchedUser ??
    users.find(
      (u) =>
        (u.username ? u.username.toLowerCase() : deriveUsernameFromEmail(u.email)) === login ||
        u.identifier.toLowerCase() === login
    );

  if (!user) {
    return { ok: false, error: 'Email atau kata sandi tidak sesuai.' };
  }

  const requiresEmailLogin =
    user.role === 'guru' || user.role === 'siswa' || user.role === 'orang_tua';
  if (requiresEmailLogin && !emailMatchedUser) {
    return {
      ok: false,
      error: 'Akun Guru, Siswa, dan Orang Tua wajib masuk menggunakan alamat email yang terdaftar.',
    };
  }

  if (!user.active) {
    return {
      ok: false,
      error: 'Akun Anda sedang dinonaktifkan. Hubungi Super Admin sekolah.',
    };
  }
  const expectedHash = user.passwordHash ?? hashPasswordLocal(DEFAULT_USER_PASSWORD);
  if (hashPasswordLocal(password) !== expectedHash) {
    return { ok: false, error: 'Email atau kata sandi tidak sesuai.' };
  }
  return { ok: true, user };
}

export type ImportableUserRole = 'guru' | 'siswa' | 'orang_tua';

export interface ParsedImportUserRow {
  rowNumber: number;
  name: string;
  email: string;
  username: string;
  effectivePassword: string;
  passwordHash: string;
  usesCustomPassword: boolean;
  identifier: string;
  role: ImportableUserRole;
  classLabel?: string;
  classId?: string;
  childRefs: string[];
  linkedStudentIds: string[];
  linkedStudentNames: string[];
  unmatchedChildRefs: string[];
  error: string | null;
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function detectDelimiter(sampleLine: string): string {
  if (sampleLine.includes('\t')) return '\t';
  const semicolons = (sampleLine.match(/;/g) ?? []).length;
  const commas = (sampleLine.match(/,/g) ?? []).length;
  return semicolons > commas ? ';' : ',';
}

export interface UserImportTemplateData {
  headers: string[];
  rows: string[][];
}

export function buildUserImportTemplateData(
  role: ImportableUserRole,
  classes: SchoolClass[]
): UserImportTemplateData {
  const sampleClass = classes[0]?.name ?? 'VIII-A';
  if (role === 'guru') {
    return {
      headers: ['nama', 'email', 'nip', 'password'],
      rows: [
        ['Andi Wijaya S.Pd.', 'andi.wijaya@guru.sch.id', '198501012010011001', 'GuruAndi26'],
        ['Rina Kartika S.Pd.', 'rina.kartika@guru.sch.id', '199004122015022003', ''],
      ],
    };
  }
  if (role === 'siswa') {
    return {
      headers: ['nama', 'email', 'nis', 'kelas', 'password'],
      rows: [
        ['Bagas Pratama', 'bagas.pratama@siswa.sch.id', '2408011', sampleClass, 'Bagas2026'],
        ['Citra Lestari', 'citra.lestari@siswa.sch.id', '2408012', sampleClass, ''],
      ],
    };
  }
  return {
    headers: ['nama', 'email', 'id_wali', 'nis_atau_email_anak', 'password'],
    rows: [
      ['Agus Santoso', 'agus.santoso@wali.sch.id', 'WALI-010', '2408001', 'WaliAgus26'],
      ['Sri Wahyuni', 'sri.wahyuni@wali.sch.id', 'WALI-011', '2408002|2408003', ''],
    ],
  };
}

export function buildUserImportTemplate(
  role: ImportableUserRole,
  classes: SchoolClass[]
): string {
  const { headers, rows } = buildUserImportTemplateData(role, classes);
  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

export function buildUserImportTemplateTsv(
  role: ImportableUserRole,
  classes: SchoolClass[]
): string {
  const { headers, rows } = buildUserImportTemplateData(role, classes);
  return [headers.join('\t'), ...rows.map((r) => r.join('\t'))].join('\n');
}

interface ImportColumnMap {
  name: number;
  email: number;
  identifier: number;
  username: number;
  classCol: number;
  childCol: number;
  password: number;
}

function resolveImportColumnMap(
  headerCols: string[] | null,
  role: ImportableUserRole
): ImportColumnMap {
  const defaults: ImportColumnMap = {
    name: 0,
    email: 1,
    identifier: 2,
    username: -1,
    classCol: role === 'siswa' ? 3 : -1,
    childCol: role === 'orang_tua' ? 3 : -1,
    password: role === 'guru' ? 3 : 4,
  };
  if (!headerCols) {
    return defaults;
  }

  const normalized = headerCols.map((c) => c.toLowerCase().trim());
  const findIdx = (patterns: RegExp[]) =>
    normalized.findIndex((col) => patterns.some((re) => re.test(col)));

  const nameIdx = findIdx([/^nama/, /name/]);
  const emailIdx = findIdx([/email/, /e-mail/]);
  const idIdx = findIdx([/^nip$/, /^nisn?$/, /^id/, /id_wali/, /nomor/]);
  const usernameIdx = findIdx([/username/, /^user$/]);
  const classIdx = findIdx([/kelas/, /class/, /rombel/]);
  const childIdx = findIdx([/anak/, /relasi/, /siswa/, /child/]);
  const passwordIdx = findIdx([/password/, /sandi/, /^pass$/, /^pw$/]);

  return {
    name: nameIdx >= 0 ? nameIdx : defaults.name,
    email: emailIdx >= 0 ? emailIdx : defaults.email,
    identifier: idIdx >= 0 ? idIdx : defaults.identifier,
    username: usernameIdx,
    classCol: role === 'siswa' ? (classIdx >= 0 ? classIdx : defaults.classCol) : -1,
    childCol: role === 'orang_tua' ? (childIdx >= 0 ? childIdx : defaults.childCol) : -1,
    password: passwordIdx >= 0 ? passwordIdx : defaults.password,
  };
}

/**
 * Parse teks CSV/TSV (copy-paste dari Excel/Google Sheets) untuk import massal
 * akun Guru, Siswa, dan Orang Tua (termasuk pemetaan relasi anak & password).
 */
export function parseUserImportText(
  rawText: string,
  role: ImportableUserRole,
  existingUsers: UserAccount[],
  classes: SchoolClass[],
  defaultPassword: string = DEFAULT_USER_PASSWORD
): { rows: ParsedImportUserRow[]; validCount: number; errorCount: number } {
  const rawLines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (rawLines.length === 0) {
    return { rows: [], validCount: 0, errorCount: 0 };
  }

  const delimiter = detectDelimiter(rawLines[0]);
  const existingEmails = new Set(existingUsers.map((u) => u.email.toLowerCase()));
  const existingUsernames = new Set(
    existingUsers.map((u) =>
      (u.username ? u.username.toLowerCase() : deriveUsernameFromEmail(u.email))
    )
  );
  const existingIdentifiers = new Set(existingUsers.map((u) => u.identifier.toLowerCase()));
  const seenEmails = new Set<string>();
  const seenUsernames = new Set<string>();
  const seenIdentifiers = new Set<string>();
  const students = existingUsers.filter((u) => u.role === 'siswa');
  const trimmedDefault = defaultPassword.trim();
  const fallbackPassword = trimmedDefault || DEFAULT_USER_PASSWORD;

  const firstCols = splitDelimitedLine(rawLines[0], delimiter);
  const lowerFirstCols = firstCols.map((c) => c.toLowerCase());
  const looksLikeHeader =
    lowerFirstCols.length >= 2 &&
    (lowerFirstCols[0].includes('nama') ||
      lowerFirstCols[0].includes('name') ||
      lowerFirstCols.some((c) => c.includes('email') || c.includes('password') || c.includes('sandi')));

  const colMap = resolveImportColumnMap(looksLikeHeader ? firstCols : null, role);
  const dataLines = looksLikeHeader ? rawLines.slice(1) : rawLines;
  const rows: ParsedImportUserRow[] = dataLines.map((line, index) => {
    const rowNumber = index + 1 + (looksLikeHeader ? 1 : 0);
    const cols = splitDelimitedLine(line, delimiter);
    const name = (cols[colMap.name] ?? '').trim();
    const email = (cols[colMap.email] ?? '').trim().toLowerCase();
    const identifier = (cols[colMap.identifier] ?? '').trim();
    const rawUsername = colMap.username >= 0 ? (cols[colMap.username] ?? '').trim() : '';
    const username = rawUsername ? sanitizeUsername(rawUsername) : deriveUsernameFromEmail(email);
    const classRaw = colMap.classCol >= 0 ? (cols[colMap.classCol] ?? '').trim() : '';
    const childRaw = colMap.childCol >= 0 ? (cols[colMap.childCol] ?? '').trim() : '';
    const rawCustomPassword = colMap.password >= 0 ? (cols[colMap.password] ?? '').trim() : '';
    const effectivePassword = rawCustomPassword || fallbackPassword;

    let error: string | null = null;
    if (!name || !email || !identifier) {
      error = 'Nama, email, dan NIP/NIS/ID wajib diisi.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      error = 'Format email tidak valid.';
    } else if (existingEmails.has(email)) {
      error = 'Email sudah terdaftar di sistem.';
    } else if (seenEmails.has(email)) {
      error = 'Email duplikat di dalam daftar import.';
    } else if (!username) {
      error = 'Username login tidak valid.';
    } else if (existingUsernames.has(username)) {
      error = `Username "@${username}" sudah terdaftar.`;
    } else if (seenUsernames.has(username)) {
      error = `Username "@${username}" duplikat di daftar import.`;
    } else if (existingIdentifiers.has(identifier.toLowerCase())) {
      error = `ID/NIP/NIS "${identifier}" sudah terdaftar.`;
    } else if (seenIdentifiers.has(identifier.toLowerCase())) {
      error = `ID/NIP/NIS "${identifier}" duplikat di daftar import.`;
    } else if (effectivePassword.length < 6) {
      error = rawCustomPassword
        ? 'Password di baris ini minimal 6 karakter.'
        : 'Kata sandi default import minimal 6 karakter.';
    }

    if (email) {
      seenEmails.add(email);
    }
    if (username) {
      seenUsernames.add(username);
    }
    if (identifier) {
      seenIdentifiers.add(identifier.toLowerCase());
    }

    let classId: string | undefined;
    let classLabel: string | undefined;
    if (role === 'siswa') {
      classLabel = classRaw;
      if (!classRaw) {
        error = error ?? 'Kolom kelas wajib diisi untuk siswa.';
      } else {
        const matchedClass = classes.find(
          (c) =>
            c.name.toLowerCase() === classRaw.toLowerCase() ||
            c.id.toLowerCase() === classRaw.toLowerCase()
        );
        if (!matchedClass) {
          error = error ?? `Kelas "${classRaw}" tidak ditemukan.`;
        } else {
          classId = matchedClass.id;
          classLabel = matchedClass.name;
        }
      }
    }

    const childRefs: string[] = [];
    const linkedStudentIds: string[] = [];
    const linkedStudentNames: string[] = [];
    const unmatchedChildRefs: string[] = [];

    if (role === 'orang_tua' && childRaw) {
      const splitPattern = delimiter === ';' ? /[|,]/ : /[|;]/;
      const tokens = childRaw
        .split(splitPattern)
        .map((t) => t.trim())
        .filter(Boolean);
      for (const token of tokens) {
        childRefs.push(token);
        const lower = token.toLowerCase();
        const found = students.find(
          (s) =>
            s.identifier.toLowerCase() === lower ||
            s.email.toLowerCase() === lower ||
            s.id.toLowerCase() === lower
        );
        if (found) {
          if (!linkedStudentIds.includes(found.id)) {
            linkedStudentIds.push(found.id);
            linkedStudentNames.push(found.name);
          }
        } else {
          unmatchedChildRefs.push(token);
        }
      }
    }

    return {
      rowNumber,
      name,
      email,
      username,
      effectivePassword,
      passwordHash: hashPasswordLocal(effectivePassword),
      usesCustomPassword: Boolean(rawCustomPassword),
      identifier,
      role,
      classLabel,
      classId,
      childRefs,
      linkedStudentIds,
      linkedStudentNames,
      unmatchedChildRefs,
      error,
    };
  });

  const validCount = rows.filter((r) => !r.error).length;
  const errorCount = rows.length - validCount;
  return { rows, validCount, errorCount };
}

export interface StudentDiscussionStatRow {
  studentId: string;
  studentName: string;
  identifier: string;
  answeredThreadsCount: number;
  totalRepliesCount: number;
  lastRepliedAt: string | null;
  hasAnswered: boolean;
}

export interface ClassDiscussionSummary {
  totalThreads: number;
  openThreads: number;
  totalStudentReplies: number;
  uniqueStudentsAnswered: number;
  rows: StudentDiscussionStatRow[];
}

export function getDiscussionThreads(
  state: LMSState,
  subjectId: string,
  classId: string,
  meetingId?: string
): DiscussionThread[] {
  const list = state.discussionThreads ?? [];
  return list
    .filter(
      (t) =>
        t.subjectId === subjectId &&
        t.classId === classId &&
        (meetingId ? t.meetingId === meetingId : true)
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getDiscussionSummaryForClass(
  state: LMSState,
  subjectId: string,
  classId: string,
  classStudents: UserAccount[],
  meetingId?: string
): ClassDiscussionSummary {
  const threads = getDiscussionThreads(state, subjectId, classId, meetingId);
  const replyStatsByStudent = new Map<
    string,
    { threadIds: Set<string>; totalReplies: number; lastRepliedAt: string | null }
  >();

  let totalStudentReplies = 0;
  for (const thread of threads) {
    for (const msg of thread.messages) {
      if (msg.authorRole !== 'siswa') continue;
      totalStudentReplies++;
      let entry = replyStatsByStudent.get(msg.authorId);
      if (!entry) {
        entry = { threadIds: new Set(), totalReplies: 0, lastRepliedAt: null };
        replyStatsByStudent.set(msg.authorId, entry);
      }
      entry.threadIds.add(thread.id);
      entry.totalReplies++;
      if (!entry.lastRepliedAt || msg.createdAt > entry.lastRepliedAt) {
        entry.lastRepliedAt = msg.createdAt;
      }
    }
  }

  let uniqueStudentsAnswered = 0;
  const rows: StudentDiscussionStatRow[] = classStudents.map((student) => {
    const entry = replyStatsByStudent.get(student.id);
    const totalRepliesCount = entry?.totalReplies ?? 0;
    const hasAnswered = totalRepliesCount > 0;
    if (hasAnswered) uniqueStudentsAnswered++;
    return {
      studentId: student.id,
      studentName: student.name,
      identifier: student.identifier,
      answeredThreadsCount: entry?.threadIds.size ?? 0,
      totalRepliesCount,
      lastRepliedAt: entry?.lastRepliedAt ?? null,
      hasAnswered,
    };
  });

  return {
    totalThreads: threads.length,
    openThreads: threads.filter((t) => t.isOpen).length,
    totalStudentReplies,
    uniqueStudentsAnswered,
    rows,
  };
}

export function getStudentDiscussionReplyCount(
  state: LMSState,
  subjectId: string,
  classId: string,
  studentId: string,
  meetingId?: string
): number {
  const threads = getDiscussionThreads(state, subjectId, classId, meetingId);
  let count = 0;
  for (const thread of threads) {
    for (const msg of thread.messages) {
      if (msg.authorRole === 'siswa' && msg.authorId === studentId) {
        count++;
      }
    }
  }
  return count;
}

export function getInitials(name: string): string {
  const parts = name
    .replace(/\b(Drs?|H|Hj|S\.Pd|M\.Pd|S\.Si|S\.Kom)\.?\b/gi, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

const AVATAR_TONES = [
  'bg-blue-100 text-blue-800',
  'bg-sky-100 text-sky-800',
  'bg-teal-100 text-teal-800',
  'bg-indigo-100 text-indigo-800',
  'bg-emerald-100 text-emerald-800',
  'bg-amber-100 text-amber-800',
];

export function getAvatarTone(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

/**
 * Validasi tautan/data gambar pemantik diskusi (opsional).
 * Menerima https://, aset lokal /src/assets/..., atau data URL gambar aman hasil kompresi unggahan.
 */
export function validatePromptImageUrl(rawInput: string): UrlValidationResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: true, normalized: '', error: null };
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return { valid: true, normalized: trimmed, error: null };
  }
  if (trimmed.startsWith('/src/assets/') && !/\s|\.\./.test(trimmed)) {
    return { valid: true, normalized: trimmed, error: null };
  }
  return validateHttpsUrl(trimmed, { required: false });
}

export interface QuizImportRow {
  rowNumber: number;
  question: string;
  options: [string, string, string, string];
  correctIndex: number;
  error: string | null;
}

export interface QuizImportResult {
  rows: QuizImportRow[];
  validQuestions: QuizQuestion[];
  validCount: number;
  errorCount: number;
}

function normalizeQuizAnswerKey(raw: string, options: string[]): number | null {
  const cleaned = raw.trim().toUpperCase().replace(/^(KUNCI|JAWABAN|OPSI)\s*[:\-]?\s*/i, '');
  if (!cleaned) return null;
  if (['A', 'B', 'C', 'D'].includes(cleaned)) {
    return cleaned.charCodeAt(0) - 65;
  }
  if (cleaned.length >= 2 && ['A', 'B', 'C', 'D'].includes(cleaned[0]) && /^[.)\s:]/.test(cleaned[1])) {
    return cleaned.charCodeAt(0) - 65;
  }
  if (/^[1-4]$/.test(cleaned)) {
    return Number(cleaned) - 1;
  }
  if (cleaned === '0') {
    return 0;
  }
  const lowerRaw = raw.trim().toLowerCase();
  const matchedOpt = options.findIndex((o) => o.trim().toLowerCase() === lowerRaw);
  return matchedOpt >= 0 ? matchedOpt : null;
}

function findQuizHeaderMap(firstRow: string[]): {
  isHeader: boolean;
  q: number;
  a: number;
  b: number;
  c: number;
  d: number;
  key: number;
} {
  const norm = firstRow.map((c) => c.trim().toLowerCase());
  const looksLikeHeader =
    norm.length >= 5 &&
    (norm.some((c) => /soal|pertanyaan|question/.test(c)) ||
      norm.some((c) => /kunci|jawaban|answer/.test(c)));
  if (!looksLikeHeader) {
    return { isHeader: false, q: 0, a: 1, b: 2, c: 3, d: 4, key: 5 };
  }
  const findIdx = (patterns: RegExp[], fallback: number) => {
    const idx = norm.findIndex((col) => patterns.some((re) => re.test(col)));
    return idx >= 0 ? idx : fallback;
  };
  return {
    isHeader: true,
    q: findIdx([/soal/, /pertanyaan/, /question/], 0),
    a: findIdx([/^a$/, /^opsi\s*a/, /^pilihan\s*a/, /^option\s*a/], 1),
    b: findIdx([/^b$/, /^opsi\s*b/, /^pilihan\s*b/, /^option\s*b/], 2),
    c: findIdx([/^c$/, /^opsi\s*c/, /^pilihan\s*c/, /^option\s*c/], 3),
    d: findIdx([/^d$/, /^opsi\s*d/, /^pilihan\s*d/, /^option\s*d/], 4),
    key: findIdx([/kunci/, /jawaban/, /answer/, /correct/], 5),
  };
}

/**
 * Parse baris tabel Excel/Sheets (array 2D) menjadi daftar soal pilihan ganda tervalidasi.
 * Format kolom baku: Pertanyaan | Opsi A | Opsi B | Opsi C | Opsi D | Kunci (A/B/C/D atau 1-4)
 */
export function parseQuizFromSpreadsheetRows(rawRows: Array<Array<unknown>>): QuizImportResult {
  const cleanedRows = rawRows
    .map((r) => r.map((cell) => (cell === null || cell === undefined ? '' : String(cell).trim())))
    .filter((r) => r.some((cell) => cell.length > 0));

  if (cleanedRows.length === 0) {
    return { rows: [], validQuestions: [], validCount: 0, errorCount: 0 };
  }

  const colMap = findQuizHeaderMap(cleanedRows[0]);
  const dataRows = colMap.isHeader ? cleanedRows.slice(1) : cleanedRows;

  const rows: QuizImportRow[] = dataRows.map((cols, index) => {
    const rowNumber = index + 1 + (colMap.isHeader ? 1 : 0);
    const question = (cols[colMap.q] ?? '').trim();
    const optA = (cols[colMap.a] ?? '').trim();
    const optB = (cols[colMap.b] ?? '').trim();
    const optC = (cols[colMap.c] ?? '').trim();
    const optD = (cols[colMap.d] ?? '').trim();
    const keyRaw = (cols[colMap.key] ?? '').trim();
    const options: [string, string, string, string] = [optA, optB, optC, optD];
    const resolvedKey = normalizeQuizAnswerKey(keyRaw, options);

    let error: string | null = null;
    if (!question) {
      error = 'Teks pertanyaan kosong.';
    } else if (!optA || !optB || !optC || !optD) {
      error = 'Keempat pilihan jawaban (A, B, C, D) wajib terisi.';
    } else if (resolvedKey === null) {
      error = `Kunci jawaban "${keyRaw || '(kosong)'}" tidak dikenali (gunakan A/B/C/D atau 1-4).`;
    }

    return {
      rowNumber,
      question,
      options,
      correctIndex: resolvedKey ?? 0,
      error,
    };
  });

  const validQuestions: QuizQuestion[] = rows
    .filter((r) => !r.error)
    .map((r, idx) => ({
      id: `q-${idx + 1}`,
      question: r.question,
      options: r.options,
      correctIndex: r.correctIndex,
    }));

  const validCount = validQuestions.length;
  return {
    rows,
    validQuestions,
    validCount,
    errorCount: rows.length - validCount,
  };
}

/**
 * Parse teks copy-paste dari Excel/Google Sheets/CSV (pemisah tab, titik koma, atau koma).
 */
export function parseQuizFromSpreadsheetText(rawText: string): QuizImportResult {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) {
    return { rows: [], validQuestions: [], validCount: 0, errorCount: 0 };
  }
  const delimiter = detectDelimiter(lines[0]);
  const matrix = lines.map((line) => splitDelimitedLine(line, delimiter));
  return parseQuizFromSpreadsheetRows(matrix);
}

/**
 * Parse soal pilihan ganda dari teks dokumen Word (copy-paste atau ekstraksi .docx).
 * Mendukung pola:
 *   1. Pertanyaan?
 *   A. Pilihan A
 *   B. Pilihan B
 *   C. Pilihan C
 *   D. Pilihan D
 *   Kunci: B  (atau tanda * di awal/akhir opsi benar, misal: *B. Pilihan B)
 */
export function parseQuizFromWordText(rawText: string): QuizImportResult {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\u00A0/g, ' ').trim());

  interface DraftBlock {
    questionLines: string[];
    options: [string, string, string, string];
    keyRaw: string;
    starredIndex: number | null;
  }

  const blocks: DraftBlock[] = [];
  let current: DraftBlock | null = null;

  const createDraftBlock = (firstLine: string): DraftBlock => ({
    questionLines: firstLine ? [firstLine] : [],
    options: ['', '', '', ''],
    keyRaw: '',
    starredIndex: null,
  });

  const commitCurrent = () => {
    if (current && (current.questionLines.length > 0 || current.options.some(Boolean))) {
      blocks.push(current);
    }
    current = null;
  };

  for (const line of lines) {
    if (!line) continue;

    // Cek baris kunci jawaban
    const keyMatch = line.match(/^(?:kunci(?:\s+jawaban)?|jawaban(?:\s+benar)?|answer|key)\s*[:=\-]\s*(.+)$/i);
    if (keyMatch) {
      if (current) {
        current.keyRaw = keyMatch[1].trim();
      }
      continue;
    }

    // Cek baris opsi A/B/C/D (mendukung tanda bintang * sebagai penanda jawaban benar)
    const optionMatch = line.match(/^(\*)?\s*([A-Da-d])\s*[.):]\s*(.+)$/);
    if (optionMatch) {
      if (!current) {
        current = createDraftBlock('');
      }
      const hasLeadingStar = Boolean(optionMatch[1]);
      const optIdx = optionMatch[2].toUpperCase().charCodeAt(0) - 65;
      let optText = optionMatch[3].trim();
      const hasTrailingStar = /\*$/.test(optText);
      if (hasTrailingStar) {
        optText = optText.replace(/\*+$/, '').trim();
      }
      if (hasLeadingStar || hasTrailingStar) {
        current.starredIndex = optIdx;
      }
      current.options[optIdx] = optText;
      continue;
    }

    // Cek baris awal nomor soal (misal "1. ...", "2) ...", "Soal 3: ...")
    const qStartMatch = line.match(/^(?:soal\s*)?\d+\s*[.):\-]\s*(.+)$/i);
    if (qStartMatch) {
      commitCurrent();
      current = createDraftBlock(qStartMatch[1].trim());
      continue;
    }

    // Jika blok sudah punya kunci/keempat opsi penuh lalu ada teks baru, mulai soal baru
    if (current && (current.keyRaw || current.options.every(Boolean))) {
      commitCurrent();
      current = createDraftBlock(line);
      continue;
    }

    if (!current) {
      current = createDraftBlock(line);
    } else if (current.options.every((o) => !o)) {
      current.questionLines.push(line);
    }
  }

  commitCurrent();

  const rows: QuizImportRow[] = blocks.map((blk, idx) => {
    const question = blk.questionLines.join(' ').trim();
    const resolvedKey =
      blk.starredIndex !== null
        ? blk.starredIndex
        : normalizeQuizAnswerKey(blk.keyRaw, blk.options);

    let error: string | null = null;
    if (!question) {
      error = 'Teks pertanyaan kosong.';
    } else if (blk.options.some((o) => !o)) {
      error = 'Keempat pilihan (A, B, C, D) belum lengkap.';
    } else if (resolvedKey === null) {
      error = 'Kunci jawaban belum ditemukan (tulis "Kunci: B" atau beri tanda * pada opsi benar).';
    }

    return {
      rowNumber: idx + 1,
      question,
      options: blk.options,
      correctIndex: resolvedKey ?? 0,
      error,
    };
  });

  const validQuestions: QuizQuestion[] = rows
    .filter((r) => !r.error)
    .map((r, idx) => ({
      id: `q-${idx + 1}`,
      question: r.question,
      options: r.options,
      correctIndex: r.correctIndex,
    }));

  const validCount = validQuestions.length;
  return {
    rows,
    validQuestions,
    validCount,
    errorCount: rows.length - validCount,
  };
}

export function buildQuizExcelTemplateCsv(): string {
  return buildCsvContent(
    ['Pertanyaan', 'Opsi A', 'Opsi B', 'Opsi C', 'Opsi D', 'Kunci'],
    [
      [
        'Unit struktural dan fungsional terkecil dari makhluk hidup adalah...',
        'Sel',
        'Jaringan',
        'Organ',
        'Sistem organ',
        'A',
      ],
      [
        'Organel yang berfungsi sebagai tempat fotosintesis pada sel tumbuhan adalah...',
        'Mitokondria',
        'Ribosom',
        'Kloroplas',
        'Lisosom',
        'C',
      ],
    ]
  );
}

export function buildQuizWordSampleText(): string {
  return [
    '1. Suku berikutnya dari pola bilangan 3, 7, 11, 15, ... adalah...',
    'A. 17',
    'B. 18',
    'C. 19',
    'D. 21',
    'Kunci: C',
    '',
    '2. Jaringan tumbuhan yang bertugas mengangkut air dari akar ke daun adalah...',
    'A. Floem',
    '*B. Xilem',
    'C. Epidermis',
    'D. Kolenkim',
  ].join('\n');
}

export const BACKUP_FORMAT_ID = 'lms-sekolah-ringan-backup' as const;
export const BACKUP_FORMAT_VERSION = 1;

export interface LMSDataSummary {
  totalUsers: number;
  guruCount: number;
  siswaCount: number;
  orangTuaCount: number;
  kepsekCount: number;
  adminCount: number;
  classesCount: number;
  subjectsCount: number;
  teacherAssignmentsCount: number;
  meetingsCount: number;
  attendanceCount: number;
  materialCompletionsCount: number;
  assignmentSubmissionsCount: number;
  quizAttemptsCount: number;
  discussionParticipationsCount: number;
  discussionThreadsCount: number;
  announcementsCount: number;
  calendarEventsCount: number;
  linkedParentRelationsCount: number;
}

export interface LMSBackupEnvelope {
  format: typeof BACKUP_FORMAT_ID;
  version: number;
  appVersion?: string;
  schemaVersion?: number;
  exportedAt: string;
  schoolName: string;
  summary: LMSDataSummary;
  state: LMSState;
}

export function summarizeLMSState(state: LMSState): LMSDataSummary {
  let guruCount = 0;
  let siswaCount = 0;
  let orangTuaCount = 0;
  let kepsekCount = 0;
  let adminCount = 0;
  let linkedParentRelationsCount = 0;

  for (const user of state.users) {
    if (user.role === 'guru') guruCount += 1;
    else if (user.role === 'siswa') siswaCount += 1;
    else if (user.role === 'orang_tua') {
      orangTuaCount += 1;
      linkedParentRelationsCount += user.linkedStudentIds?.length ?? 0;
    } else if (user.role === 'kepala_sekolah') kepsekCount += 1;
    else if (user.role === 'super_admin') adminCount += 1;
  }

  return {
    totalUsers: state.users.length,
    guruCount,
    siswaCount,
    orangTuaCount,
    kepsekCount,
    adminCount,
    classesCount: state.classes.length,
    subjectsCount: state.subjects.length,
    teacherAssignmentsCount: state.teacherAssignments.length,
    meetingsCount: state.meetings.length,
    attendanceCount: state.attendanceRecords.length,
    materialCompletionsCount: state.materialCompletions.length,
    assignmentSubmissionsCount: state.assignmentSubmissions.length,
    quizAttemptsCount: state.quizAttempts.length,
    discussionParticipationsCount: state.discussionParticipations.length,
    discussionThreadsCount: state.discussionThreads?.length ?? 0,
    announcementsCount: state.announcements?.length ?? 0,
    calendarEventsCount: state.calendarEvents?.length ?? 0,
    linkedParentRelationsCount,
  };
}

export function buildBackupEnvelope(
  state: LMSState,
  nowIso: string = new Date().toISOString()
): LMSBackupEnvelope {
  return {
    format: BACKUP_FORMAT_ID,
    version: BACKUP_FORMAT_VERSION,
    appVersion: state.appVersion ?? APP_VERSION,
    schemaVersion: state.schemaVersion ?? CURRENT_SCHEMA_VERSION,
    exportedAt: nowIso,
    schoolName: state.config.schoolName,
    summary: summarizeLMSState(state),
    state,
  };
}

export function serializeBackupJson(
  state: LMSState,
  nowIso: string = new Date().toISOString()
): string {
  return JSON.stringify(buildBackupEnvelope(state, nowIso), null, 2);
}

export function buildBackupFilename(schoolName: string, nowIso: string = new Date().toISOString()): string {
  const slug = schoolName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'sekolah';
  const datePart = nowIso.slice(0, 10);
  return `backup-lms-${slug}-${datePart}.json`;
}

export function parseBackupJson(rawJson: string):
  | {
      ok: true;
      envelope: LMSBackupEnvelope;
      state: LMSState;
      summary: LMSDataSummary;
      migratedFromVersion: number | null;
    }
  | { ok: false; error: string } {
  const trimmed = rawJson.trim();
  if (!trimmed) {
    return { ok: false, error: 'File backup kosong. Pilih file .json hasil backup LMS.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {
      ok: false,
      error: 'Format JSON tidak valid atau file backup rusak. Pastikan Anda memilih file backup asli (.json).',
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Isi file backup tidak sesuai struktur data LMS.' };
  }

  const record = parsed as Record<string, unknown>;
  const isWrapped = record.format === BACKUP_FORMAT_ID;
  const candidate = (isWrapped ? record.state : record) as Record<string, unknown> | undefined;

  if (!candidate || typeof candidate !== 'object') {
    return { ok: false, error: 'Data utama ("state") tidak ditemukan di dalam file backup.' };
  }

  const config = candidate.config as Record<string, unknown> | undefined;
  if (!config || typeof config !== 'object' || typeof config.schoolName !== 'string' || !config.schoolName.trim()) {
    return { ok: false, error: 'Konfigurasi sekolah di dalam file backup tidak valid atau tidak lengkap.' };
  }

  const requiredArrays: Array<keyof LMSState> = [
    'users',
    'classes',
    'subjects',
    'teacherAssignments',
    'meetings',
    'attendanceRecords',
    'materialCompletions',
    'assignmentSubmissions',
    'quizAttempts',
    'discussionParticipations',
  ];

  for (const key of requiredArrays) {
    if (!Array.isArray(candidate[key])) {
      return {
        ok: false,
        error: `Data "${key}" tidak ditemukan atau rusak di dalam file backup.`,
      };
    }
  }

  const rawUsers = candidate.users as UserAccount[];
  const hasActiveAdmin = rawUsers.some((u) => u && u.role === 'super_admin' && u.active !== false);
  if (!hasActiveAdmin) {
    return {
      ok: false,
      error: 'File backup wajib memiliki minimal 1 akun Super Admin aktif agar akses admin tidak terkunci.',
    };
  }

  const defaultHash = hashPasswordLocal(DEFAULT_USER_PASSWORD);
  const rawConfig = candidate.config as LMSState['config'];
  const normalizedState: LMSState = {
    config: {
      ...rawConfig,
      schoolName: rawConfig.schoolName.trim(),
      schoolLogoUrl: rawConfig.schoolLogoUrl ?? '',
      npsn: String(rawConfig.npsn ?? ''),
      academicYear: String(rawConfig.academicYear ?? ''),
      activeSemester: rawConfig.activeSemester === 'Genap' ? 'Genap' : 'Ganjil',
      meetingsEnabled: rawConfig.meetingsEnabled !== false,
      strictSequentialLocking: rawConfig.strictSequentialLocking !== false,
      minQuizScore: Math.max(0, Math.min(100, Number(rawConfig.minQuizScore) || 75)),
      sessionPolicy: normalizeSessionPolicy(rawConfig.sessionPolicy),
    },
    users: rawUsers.map((u) => ({
      ...u,
      username: u.username || deriveUsernameFromEmail(u.email || ''),
      passwordHash: u.passwordHash || defaultHash,
      active: u.active !== false,
    })),
    classes: candidate.classes as SchoolClass[],
    subjects: candidate.subjects as LMSState['subjects'],
    teacherAssignments: candidate.teacherAssignments as LMSState['teacherAssignments'],
    meetings: candidate.meetings as Meeting[],
    attendanceRecords: candidate.attendanceRecords as LMSState['attendanceRecords'],
    materialCompletions: candidate.materialCompletions as LMSState['materialCompletions'],
    assignmentSubmissions: candidate.assignmentSubmissions as LMSState['assignmentSubmissions'],
    quizAttempts: candidate.quizAttempts as QuizAttempt[],
    discussionParticipations: candidate.discussionParticipations as LMSState['discussionParticipations'],
    discussionThreads: Array.isArray(candidate.discussionThreads)
      ? (candidate.discussionThreads as DiscussionThread[])
      : undefined,
    announcements: Array.isArray(candidate.announcements)
      ? (candidate.announcements as Announcement[])
      : undefined,
    calendarEvents: Array.isArray(candidate.calendarEvents)
      ? (candidate.calendarEvents as CalendarEvent[])
      : undefined,
    schemaVersion:
      typeof candidate.schemaVersion === 'number' ? candidate.schemaVersion : undefined,
    appVersion: typeof candidate.appVersion === 'string' ? candidate.appVersion : undefined,
    appliedPatches: Array.isArray(candidate.appliedPatches)
      ? (candidate.appliedPatches as LMSState['appliedPatches'])
      : undefined,
  };

  const migration = migrateLMSState(normalizedState);
  const migratedState = migration.state;
  const migratedFromVersion =
    migration.fromVersion < migration.toVersion ? migration.fromVersion : null;

  const summary = summarizeLMSState(migratedState);
  const exportedAt =
    isWrapped && typeof record.exportedAt === 'string' && record.exportedAt
      ? record.exportedAt
      : new Date().toISOString();

  const envelope: LMSBackupEnvelope = {
    format: BACKUP_FORMAT_ID,
    version:
      isWrapped && typeof record.version === 'number' ? record.version : BACKUP_FORMAT_VERSION,
    appVersion:
      isWrapped && typeof record.appVersion === 'string'
        ? record.appVersion
        : migratedState.appVersion ?? APP_VERSION,
    schemaVersion:
      isWrapped && typeof record.schemaVersion === 'number'
        ? record.schemaVersion
        : migratedState.schemaVersion ?? CURRENT_SCHEMA_VERSION,
    exportedAt,
    schoolName: migratedState.config.schoolName,
    summary,
    state: migratedState,
  };

  return {
    ok: true,
    envelope,
    state: migratedState,
    summary,
    migratedFromVersion,
  };
}

export interface ParentRelationTableRow {
  studentId: string;
  studentName: string;
  studentNis: string;
  studentEmail: string;
  classId: string;
  className: string;
  parents: UserAccount[];
  parentNamesText: string;
}

/**
 * Menyusun baris tabel Relasi Orang Tua & Siswa dengan kolom:
 * Kelas, NIS Siswa, Nama Siswa, dan Nama Orang Tua (diurutkan per kelas lalu nama siswa).
 */
export function buildParentRelationRows(state: LMSState): ParentRelationTableRow[] {
  const classNameById = new Map(state.classes.map((c) => [c.id, c.name]));
  const parentsByStudentId = new Map<string, UserAccount[]>();

  for (const user of state.users) {
    if (user.role !== 'orang_tua') continue;
    for (const sid of user.linkedStudentIds ?? []) {
      const list = parentsByStudentId.get(sid);
      if (list) list.push(user);
      else parentsByStudentId.set(sid, [user]);
    }
  }

  return state.users
    .filter((u) => u.role === 'siswa')
    .map((student) => {
      const parents = (parentsByStudentId.get(student.id) ?? []).slice().sort((a, b) =>
        a.name.localeCompare(b.name, 'id')
      );
      const className = student.classId ? (classNameById.get(student.classId) ?? '—') : '—';
      return {
        studentId: student.id,
        studentName: student.name,
        studentNis: student.identifier,
        studentEmail: student.email,
        classId: student.classId ?? '',
        className,
        parents,
        parentNamesText: parents.map((p) => p.name).join(', '),
      };
    })
    .sort((a, b) => {
      const clsCmp = a.className.localeCompare(b.className, 'id');
      if (clsCmp !== 0) return clsCmp;
      return a.studentName.localeCompare(b.studentName, 'id');
    });
}

/**
 * Menghapus seluruh data operasional sekolah (akun non-admin, kelas, mapel,
 * penugasan guru, pertemuan, presensi, materi selesai, tugas, kuis, dan diskusi)
 * sambil mempertahankan identitas konfigurasi sekolah dan akun Super Admin aktif
 * agar akses admin tidak terkunci.
 */
export function buildResetLMSState(state: LMSState, currentAdminId?: string): LMSState {
  const activeAdmins = state.users.filter((u) => u.role === 'super_admin' && u.active !== false);
  const preservedAdmin =
    (currentAdminId ? activeAdmins.find((u) => u.id === currentAdminId) : undefined) ??
    activeAdmins[0] ??
    state.users.find((u) => u.role === 'super_admin');

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    appVersion: APP_VERSION,
    appliedPatches: [],
    config: { ...state.config },
    users: preservedAdmin ? [{ ...preservedAdmin, active: true }] : [],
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
}

export interface TeacherAssignmentTableRow {
  id: string;
  classId: string;
  className: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  teacherId: string;
  teacherName: string;
  teacherNip: string;
}

/**
 * Menyusun baris tabel Penugasan Guru dengan urutan kolom:
 * Kelas, Mata Pelajaran, Guru (diurutkan per kelas, mapel, lalu nama guru).
 */
export function buildTeacherAssignmentTableRows(state: LMSState): TeacherAssignmentTableRow[] {
  const classById = new Map(state.classes.map((c) => [c.id, c]));
  const subjectById = new Map(state.subjects.map((s) => [s.id, s]));
  const teacherById = new Map(
    state.users.filter((u) => u.role === 'guru').map((t) => [t.id, t])
  );

  return state.teacherAssignments
    .map((ta) => {
      const cls = classById.get(ta.classId);
      const subject = subjectById.get(ta.subjectId);
      const teacher = teacherById.get(ta.teacherId);
      return {
        id: ta.id,
        classId: ta.classId,
        className: cls?.name ?? '—',
        subjectId: ta.subjectId,
        subjectCode: subject?.code ?? '',
        subjectName: subject?.name ?? '—',
        teacherId: ta.teacherId,
        teacherName: teacher?.name ?? '—',
        teacherNip: teacher?.identifier ?? '',
      };
    })
    .sort((a, b) => {
      const clsCmp = a.className.localeCompare(b.className, 'id');
      if (clsCmp !== 0) return clsCmp;
      const subCmp = a.subjectName.localeCompare(b.subjectName, 'id');
      if (subCmp !== 0) return subCmp;
      return a.teacherName.localeCompare(b.teacherName, 'id');
    });
}

export interface HomeroomTeacherEntry {
  teacherId: string;
  teacherName: string;
  subjects: string[];
}

export interface HomeroomSubjectProgress {
  subjectId: string;
  subjectName: string;
  percent: number;
  completedMeetings: number;
  totalMeetings: number;
}

export interface HomeroomOverviewRow {
  studentId: string;
  studentName: string;
  studentNis: string;
  classId: string;
  className: string;
  homeroomTeacherName: string;
  parentNames: string[];
  parentNamesText: string;
  teachingTeachers: HomeroomTeacherEntry[];
  teachingTeachersText: string;
  overallProgressPercent: number;
  completedMeetingsCount: number;
  totalMeetingsCount: number;
  subjectProgress: HomeroomSubjectProgress[];
}

/**
 * Menyusun data rekap Wali Kelas untuk setiap siswa:
 * nama siswa, nama orang tua, guru yang mengajar di kelasnya, dan progres belajar siswa.
 */
export function buildHomeroomOverviewRows(state: LMSState): HomeroomOverviewRow[] {
  const relationRows = buildParentRelationRows(state);
  const activityIndex = buildLMSActivityIndex(state);
  const classById = new Map(state.classes.map((c) => [c.id, c]));
  const subjectById = new Map(state.subjects.map((s) => [s.id, s]));
  const teacherById = new Map(
    state.users.filter((u) => u.role === 'guru').map((t) => [t.id, t])
  );

  // Kumpulkan daftar guru & mapel yang diajar per kelas
  const teachersByClassId = new Map<string, HomeroomTeacherEntry[]>();
  const classTeacherSubjectMap = new Map<string, Map<string, Set<string>>>();

  for (const ta of state.teacherAssignments) {
    const teacher = teacherById.get(ta.teacherId);
    if (!teacher) continue;
    const subjectName = subjectById.get(ta.subjectId)?.name ?? 'Mapel';
    let byTeacher = classTeacherSubjectMap.get(ta.classId);
    if (!byTeacher) {
      byTeacher = new Map();
      classTeacherSubjectMap.set(ta.classId, byTeacher);
    }
    let subjectSet = byTeacher.get(teacher.id);
    if (!subjectSet) {
      subjectSet = new Set();
      byTeacher.set(teacher.id, subjectSet);
    }
    subjectSet.add(subjectName);
  }

  for (const [classId, byTeacher] of classTeacherSubjectMap.entries()) {
    const entries: HomeroomTeacherEntry[] = Array.from(byTeacher.entries())
      .map(([teacherId, subjectSet]) => ({
        teacherId,
        teacherName: teacherById.get(teacherId)?.name ?? 'Guru',
        subjects: Array.from(subjectSet).sort((a, b) => a.localeCompare(b, 'id')),
      }))
      .sort((a, b) => a.teacherName.localeCompare(b.teacherName, 'id'));
    teachersByClassId.set(classId, entries);
  }

  // Kumpulkan daftar subjectId yang memiliki pertemuan aktif per kelas
  const activeSubjectsByClassId = new Map<string, string[]>();
  for (const key of activityIndex.meetingsBySubjectClass.keys()) {
    const [subjectId, classId] = key.split('::');
    if (!subjectId || !classId) continue;
    const list = activeSubjectsByClassId.get(classId);
    if (list) list.push(subjectId);
    else activeSubjectsByClassId.set(classId, [subjectId]);
  }

  return relationRows.map((rel) => {
    const cls = rel.classId ? classById.get(rel.classId) : undefined;
    const homeroomTeacher = cls?.homeroomTeacherId
      ? teacherById.get(cls.homeroomTeacherId)
      : undefined;
    const teachingTeachers = rel.classId ? (teachersByClassId.get(rel.classId) ?? []) : [];
    const teachingTeachersText = teachingTeachers
      .map((entry) => `${entry.teacherName} (${entry.subjects.join(', ')})`)
      .join('; ');

    const classSubjectIds = rel.classId ? (activeSubjectsByClassId.get(rel.classId) ?? []) : [];
    const subjectProgress: HomeroomSubjectProgress[] = [];
    let totalMeetingsCount = 0;
    let completedMeetingsCount = 0;
    let percentSum = 0;

    for (const subjectId of classSubjectIds) {
      const progressList = computeSubjectMeetingProgress(
        state,
        rel.studentId,
        subjectId,
        rel.classId,
        activityIndex
      );
      if (progressList.length === 0) continue;
      const pct = computeOverallSubjectPercent(progressList);
      const completed = progressList.filter((p) => p.isCompleted).length;
      subjectProgress.push({
        subjectId,
        subjectName: subjectById.get(subjectId)?.name ?? 'Mapel',
        percent: pct,
        completedMeetings: completed,
        totalMeetings: progressList.length,
      });
      totalMeetingsCount += progressList.length;
      completedMeetingsCount += completed;
      percentSum += pct;
    }

    subjectProgress.sort((a, b) => a.subjectName.localeCompare(b.subjectName, 'id'));
    const overallProgressPercent =
      subjectProgress.length > 0 ? Math.round(percentSum / subjectProgress.length) : 0;

    return {
      studentId: rel.studentId,
      studentName: rel.studentName,
      studentNis: rel.studentNis,
      classId: rel.classId,
      className: rel.className,
      homeroomTeacherName: homeroomTeacher?.name ?? 'Belum ditentukan',
      parentNames: rel.parents.map((p) => p.name),
      parentNamesText: rel.parentNamesText,
      teachingTeachers,
      teachingTeachersText,
      overallProgressPercent,
      completedMeetingsCount,
      totalMeetingsCount,
      subjectProgress,
    };
  });
}

// =====================================================================
// Pengelolaan Angkatan, Kode Cohort & Kenaikan Kelas Otomatis (7–9)
// =====================================================================

const ROMAN_BY_GRADE: Record<string, string> = {
  '7': 'VII',
  '8': 'VIII',
  '9': 'IX',
};

export function extractEntryYearFromAcademicYear(academicYear: string): number {
  const match = academicYear.match(/\b(20\d{2})\b/);
  return match ? Number(match[1]) : new Date().getFullYear();
}

export function incrementAcademicYear(academicYear: string): string {
  const match = academicYear.trim().match(/^(\d{4})\s*\/\s*(\d{4})$/);
  if (!match) return academicYear;
  const start = Number(match[1]) + 1;
  const end = Number(match[2]) + 1;
  return `${start}/${end}`;
}

export function suggestCohortCode(entryYear: number, className: string): string {
  const cleaned = className.trim().toUpperCase();
  const sectionMatch = cleaned.match(/([A-Z]|\d+)$/);
  const section = sectionMatch ? sectionMatch[1] : cleaned.replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'A';
  return `${entryYear}-${section}`;
}

/**
 * Menghasilkan nama tampilan kelas berikutnya untuk format Romawi (VII-A → VIII-A → IX-A)
 * maupun angka Arab (7A → 8A → 9A, 7-A → 8-A → 9-A).
 */
export function formatPromotedClassName(currentName: string, nextGrade: '8' | '9'): string {
  const trimmed = currentName.trim();
  const romanNext = ROMAN_BY_GRADE[nextGrade];

  // Format Romawi di awal (misal: VII-A, VIII B, VII.1)
  const romanMatch = trimmed.match(/^(VII|VIII|IX)(?=\b|[-.\s_])/i);
  if (romanMatch) {
    return `${romanNext}${trimmed.slice(romanMatch[0].length)}`;
  }

  // Format angka di awal (misal: 7A, 7-A, 8 B, 7.1)
  const digitMatch = trimmed.match(/^(7|8|9)(?=[A-Za-z\-.\s_]|$)/);
  if (digitMatch) {
    return `${nextGrade}${trimmed.slice(digitMatch[0].length)}`;
  }

  return trimmed;
}

export function formatClassOptionLabel(cls: SchoolClass): string {
  const base = `Kelas ${cls.name}`;
  if (cls.isGraduated) {
    return `${base} (Alumni${cls.cohortCode ? ` · ${cls.cohortCode}` : ''})`;
  }
  const parts = [base];
  if (cls.gradeLevel) parts.push(`Tingkat ${cls.gradeLevel}`);
  if (cls.cohortCode) parts.push(cls.cohortCode);
  return parts.join(' · ');
}

export interface ClassPromotionPreviewItem {
  classId: string;
  currentName: string;
  currentGrade: string;
  cohortCode: string;
  action: 'promote' | 'graduate' | 'skip';
  nextName: string;
  nextGrade: string;
  reason?: string;
}

export function previewClassPromotion(classes: SchoolClass[]): ClassPromotionPreviewItem[] {
  return classes
    .slice()
    .sort((a, b) => {
      const gCmp = (Number(a.gradeLevel) || 99) - (Number(b.gradeLevel) || 99);
      if (gCmp !== 0) return gCmp;
      return a.name.localeCompare(b.name, 'id');
    })
    .map((cls) => {
      const cohortCode = cls.cohortCode ?? '';
      if (cls.isGraduated) {
        return {
          classId: cls.id,
          currentName: cls.name,
          currentGrade: cls.gradeLevel,
          cohortCode,
          action: 'skip',
          nextName: cls.name,
          nextGrade: cls.gradeLevel,
          reason: 'Sudah berstatus Alumni',
        };
      }
      if (cls.gradeLevel === '7') {
        return {
          classId: cls.id,
          currentName: cls.name,
          currentGrade: '7',
          cohortCode,
          action: 'promote',
          nextName: formatPromotedClassName(cls.name, '8'),
          nextGrade: '8',
        };
      }
      if (cls.gradeLevel === '8') {
        return {
          classId: cls.id,
          currentName: cls.name,
          currentGrade: '8',
          cohortCode,
          action: 'promote',
          nextName: formatPromotedClassName(cls.name, '9'),
          nextGrade: '9',
        };
      }
      if (cls.gradeLevel === '9') {
        return {
          classId: cls.id,
          currentName: cls.name,
          currentGrade: '9',
          cohortCode,
          action: 'graduate',
          nextName: cls.name,
          nextGrade: '9',
        };
      }
      return {
        classId: cls.id,
        currentName: cls.name,
        currentGrade: cls.gradeLevel,
        cohortCode,
        action: 'skip',
        nextName: cls.name,
        nextGrade: cls.gradeLevel,
        reason: 'Tingkat di luar 7–9',
      };
    });
}

export function applyClassPromotion(
  state: LMSState,
  options: { advanceAcademicYear?: boolean; graduatedYear?: number } = {}
): { nextState: LMSState; promotedCount: number; graduatedCount: number } {
  const preview = previewClassPromotion(state.classes);
  const byId = new Map(preview.map((item) => [item.classId, item]));
  const gradYear =
    options.graduatedYear ??
    (extractEntryYearFromAcademicYear(state.config.academicYear) + 1);

  let promotedCount = 0;
  let graduatedCount = 0;

  const nextClasses: SchoolClass[] = state.classes.map((cls) => {
    const plan = byId.get(cls.id);
    if (!plan || plan.action === 'skip') return cls;
    if (plan.action === 'promote') {
      promotedCount += 1;
      return {
        ...cls,
        name: plan.nextName,
        gradeLevel: plan.nextGrade,
      };
    }
    graduatedCount += 1;
    return {
      ...cls,
      isGraduated: true,
      graduatedYear: gradYear,
    };
  });

  const nextConfig = options.advanceAcademicYear
    ? {
        ...state.config,
        academicYear: incrementAcademicYear(state.config.academicYear),
        activeSemester: 'Ganjil' as const,
      }
    : { ...state.config };

  return {
    nextState: {
      ...state,
      config: nextConfig,
      classes: nextClasses,
    },
    promotedCount,
    graduatedCount,
  };
}

// =====================================================================
// Pengumuman Terarah (Semua Sekolah / Tingkat / Kelas)
// =====================================================================

export function sortAnnouncements(announcements: Announcement[]): Announcement[] {
  return announcements.slice().sort((a, b) => {
    const pinA = a.isPinned ? 1 : 0;
    const pinB = b.isPinned ? 1 : 0;
    if (pinA !== pinB) return pinB - pinA;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

export function getAnnouncementTargetLabel(
  announcement: Announcement,
  classes: SchoolClass[]
): string {
  if (announcement.targetScope === 'all') return 'Semua Sekolah';
  if (announcement.targetScope === 'grade') {
    return `Tingkat ${announcement.targetGradeLevel || '—'}`;
  }
  const cls = classes.find((c) => c.id === announcement.targetClassId);
  if (!cls) return 'Kelas Tertentu';
  return cls.cohortCode ? `Kelas ${cls.name} (${cls.cohortCode})` : `Kelas ${cls.name}`;
}

export function getTeacherAllowedAnnouncementScopes(
  state: LMSState,
  teacherId: string
): { classIds: string[]; gradeLevels: string[] } {
  const classIdSet = new Set<string>();
  for (const ta of state.teacherAssignments) {
    if (ta.teacherId === teacherId) classIdSet.add(ta.classId);
  }
  for (const cls of state.classes) {
    if (cls.homeroomTeacherId === teacherId) classIdSet.add(cls.id);
  }
  const gradeSet = new Set<string>();
  for (const cls of state.classes) {
    if (classIdSet.has(cls.id) && cls.gradeLevel) {
      gradeSet.add(cls.gradeLevel);
    }
  }
  return {
    classIds: Array.from(classIdSet),
    gradeLevels: Array.from(gradeSet).sort((a, b) => Number(a) - Number(b)),
  };
}

export function getVisibleAnnouncementsForUser(
  state: LMSState,
  user: UserAccount
): Announcement[] {
  const all = state.announcements ?? [];
  if (user.role === 'super_admin' || user.role === 'kepala_sekolah') {
    return sortAnnouncements(all);
  }

  const classById = new Map(state.classes.map((c) => [c.id, c]));

  if (user.role === 'guru') {
    const allowed = getTeacherAllowedAnnouncementScopes(state, user.id);
    const allowedClassSet = new Set(allowed.classIds);
    const allowedGradeSet = new Set(allowed.gradeLevels);
    return sortAnnouncements(
      all.filter((ann) => {
        if (ann.authorId === user.id) return true;
        if (ann.targetScope === 'all') return true;
        if (ann.targetScope === 'grade') {
          return Boolean(ann.targetGradeLevel && allowedGradeSet.has(ann.targetGradeLevel));
        }
        if (ann.targetScope === 'class') {
          return Boolean(ann.targetClassId && allowedClassSet.has(ann.targetClassId));
        }
        return false;
      })
    );
  }

  if (user.role === 'siswa') {
    const studentClass = user.classId ? classById.get(user.classId) : undefined;
    return sortAnnouncements(
      all.filter((ann) => {
        if (ann.targetScope === 'all') return true;
        if (ann.targetScope === 'grade') {
          return Boolean(studentClass && ann.targetGradeLevel === studentClass.gradeLevel);
        }
        if (ann.targetScope === 'class') {
          return Boolean(user.classId && ann.targetClassId === user.classId);
        }
        return false;
      })
    );
  }

  // orang_tua: lihat pengumuman sekolah & yang sesuai kelas/tingkat anak tertaut
  const linkedIds = new Set(user.linkedStudentIds ?? []);
  const childClassIds = new Set<string>();
  const childGrades = new Set<string>();
  for (const s of state.users) {
    if (s.role !== 'siswa' || !linkedIds.has(s.id) || !s.classId) continue;
    childClassIds.add(s.classId);
    const cls = classById.get(s.classId);
    if (cls?.gradeLevel) childGrades.add(cls.gradeLevel);
  }
  return sortAnnouncements(
    all.filter((ann) => {
      if (ann.targetScope === 'all') return true;
      if (ann.targetScope === 'grade') {
        return Boolean(ann.targetGradeLevel && childGrades.has(ann.targetGradeLevel));
      }
      if (ann.targetScope === 'class') {
        return Boolean(ann.targetClassId && childClassIds.has(ann.targetClassId));
      }
      return false;
    })
  );
}

export function canUserDeleteAnnouncement(
  user: UserAccount,
  announcement: Announcement
): boolean {
  if (user.role === 'super_admin') return true;
  if (user.role === 'guru' && announcement.authorId === user.id) return true;
  return false;
}

// =====================================================================
// Kalender Pendidikan (Drag & Drop, Akhir Pekan Sabtu-Minggu, Libur Nasional)
// =====================================================================

export type DerivedCalendarItemType = 'meeting' | 'assignment_due';

export interface DerivedCalendarItem {
  id: string;
  date: string; // YYYY-MM-DD
  type: DerivedCalendarItemType;
  title: string;
  subtitle: string;
  classId: string;
  subjectId: string;
  meetingId: string;
}

export interface CalendarCategoryMeta {
  label: string;
  shortLabel: string;
  defaultHex: string;
  chipClass: string;
  dotClass: string;
  priority: number;
}

export const CALENDAR_CATEGORY_META: Record<CalendarEventCategory, CalendarCategoryMeta> = {
  national_holiday: {
    label: 'Libur Nasional',
    shortLabel: 'Libur Nas.',
    defaultHex: '#DC2626',
    chipClass: 'bg-red-100 text-red-900 border-red-200',
    dotClass: 'bg-red-600',
    priority: 1,
  },
  holiday: {
    label: 'Libur Sekolah / Cuti Bersama',
    shortLabel: 'Libur',
    defaultHex: '#E11D48',
    chipClass: 'bg-rose-100 text-rose-900 border-rose-200',
    dotClass: 'bg-rose-600',
    priority: 2,
  },
  exam: {
    label: 'Ujian (STS / SAS / ANBK)',
    shortLabel: 'Ujian',
    defaultHex: '#7C3AED',
    chipClass: 'bg-violet-100 text-violet-900 border-violet-200',
    dotClass: 'bg-violet-600',
    priority: 3,
  },
  school_event: {
    label: 'Kegiatan Sekolah',
    shortLabel: 'Kegiatan',
    defaultHex: '#0F766E',
    chipClass: 'bg-teal-100 text-teal-900 border-teal-200',
    dotClass: 'bg-teal-700',
    priority: 4,
  },
  academic: {
    label: 'Agenda Akademik',
    shortLabel: 'Akademik',
    defaultHex: '#1D4ED8',
    chipClass: 'bg-blue-100 text-blue-900 border-blue-200',
    dotClass: 'bg-blue-700',
    priority: 5,
  },
};

export const CALENDAR_CUSTOM_COLOR_OPTIONS: Array<{ hex: string; label: string }> = [
  { hex: '#DC2626', label: 'Merah' },
  { hex: '#E11D48', label: 'Merah Muda' },
  { hex: '#D97706', label: 'Oranye' },
  { hex: '#0F766E', label: 'Teal' },
  { hex: '#1D4ED8', label: 'Biru' },
  { hex: '#7C3AED', label: 'Ungu' },
  { hex: '#059669', label: 'Hijau' },
  { hex: '#475569', label: 'Abu-abu' },
];

export const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export const WEEKDAY_HEADERS_ID = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

function parseDateStrUtc(dateStr: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month, day));
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

export function formatDateStrUtc(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayDateStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Mengembalikan true untuk hari Sabtu (6) atau Minggu (0) — hari libur rutin sekolah.
 */
export function isWeekendDate(dateStr: string): boolean {
  const d = parseDateStrUtc(dateStr);
  if (!d) return false;
  const dow = d.getUTCDay();
  return dow === 0 || dow === 6;
}

export function getWeekdayNameId(dateStr: string): string {
  const d = parseDateStrUtc(dateStr);
  if (!d) return '';
  const names = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  return names[d.getUTCDay()];
}

export function diffDaysDateStr(startDate: string, endDate: string): number {
  const s = parseDateStrUtc(startDate);
  const e = parseDateStrUtc(endDate);
  if (!s || !e) return 0;
  return Math.round((e.getTime() - s.getTime()) / 86400000);
}

export function addDaysToDateStr(dateStr: string, days: number): string {
  const d = parseDateStrUtc(dateStr);
  if (!d) return dateStr;
  d.setUTCDate(d.getUTCDate() + days);
  return formatDateStrUtc(d);
}

/**
 * Memindahkan agenda kalender ke tanggal awal baru (saat Drag & Drop)
 * sambil mempertahankan durasi jumlah harinya.
 */
export function moveCalendarEventToDate(
  event: CalendarEvent,
  newStartDate: string
): CalendarEvent {
  if (!parseDateStrUtc(newStartDate)) return event;
  const duration = Math.max(0, diffDaysDateStr(event.startDate, event.endDate));
  return {
    ...event,
    startDate: newStartDate,
    endDate: addDaysToDateStr(newStartDate, duration),
  };
}

export function isDateInEventRange(dateStr: string, event: CalendarEvent): boolean {
  const start = event.startDate <= event.endDate ? event.startDate : event.endDate;
  const end = event.startDate <= event.endDate ? event.endDate : event.startDate;
  return dateStr >= start && dateStr <= end;
}

export function formatEventDateRangeId(startDate: string, endDate: string): string {
  if (!startDate) return '—';
  if (!endDate || endDate === startDate) return formatDateId(startDate);
  return `${formatDateId(startDate)} – ${formatDateId(endDate)}`;
}

export interface CalendarGridCell {
  dateStr: string;
  dayNumber: number;
  isCurrentMonth: boolean;
  isWeekend: boolean;
  isToday: boolean;
}

/**
 * Menyusun sel grid kalender bulanan dimulai dari hari Senin sampai Minggu.
 */
export function buildMonthGridCells(
  year: number,
  monthIndex: number,
  todayStr: string = getTodayDateStr()
): CalendarGridCell[] {
  const firstOfMonth = new Date(Date.UTC(year, monthIndex, 1));
  // JS getUTCDay(): 0=Min, 1=Sen, ..., 6=Sab -> offset Senin=0..Minggu=6
  const startOffset = (firstOfMonth.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

  const cells: CalendarGridCell[] = [];
  for (let i = 0; i < totalCells; i++) {
    const cellDate = new Date(Date.UTC(year, monthIndex, 1 - startOffset + i));
    const dateStr = formatDateStrUtc(cellDate);
    const dow = cellDate.getUTCDay();
    cells.push({
      dateStr,
      dayNumber: cellDate.getUTCDate(),
      isCurrentMonth: cellDate.getUTCMonth() === monthIndex && cellDate.getUTCFullYear() === year,
      isWeekend: dow === 0 || dow === 6,
      isToday: dateStr === todayStr,
    });
  }
  return cells;
}

export function getVisibleCalendarEventsForUser(
  state: LMSState,
  user: UserAccount
): CalendarEvent[] {
  const all = state.calendarEvents ?? [];
  if (user.role === 'super_admin' || user.role === 'kepala_sekolah') {
    return all
      .slice()
      .sort((a, b) => a.startDate.localeCompare(b.startDate) || CALENDAR_CATEGORY_META[a.category].priority - CALENDAR_CATEGORY_META[b.category].priority);
  }

  const classById = new Map(state.classes.map((c) => [c.id, c]));
  const allowedGrades = new Set<string>();

  if (user.role === 'guru') {
    const teacherScopes = getTeacherAllowedAnnouncementScopes(state, user.id);
    for (const g of teacherScopes.gradeLevels) allowedGrades.add(g);
  } else if (user.role === 'siswa') {
    const cls = user.classId ? classById.get(user.classId) : undefined;
    if (cls?.gradeLevel) allowedGrades.add(cls.gradeLevel);
  } else if (user.role === 'orang_tua') {
    const linked = new Set(user.linkedStudentIds ?? []);
    for (const s of state.users) {
      if (s.role !== 'siswa' || !linked.has(s.id) || !s.classId) continue;
      const cls = classById.get(s.classId);
      if (cls?.gradeLevel) allowedGrades.add(cls.gradeLevel);
    }
  }

  return all
    .filter((ev) => {
      if (ev.targetScope === 'all') return true;
      return Boolean(ev.targetGradeLevel && allowedGrades.has(ev.targetGradeLevel));
    })
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || CALENDAR_CATEGORY_META[a.category].priority - CALENDAR_CATEGORY_META[b.category].priority);
}

/**
 * Menarik jadwal pertemuan & tenggat tugas secara otomatis dari data meetings
 * sesuai hak akses peran pengguna.
 */
export function getDerivedMeetingCalendarItems(
  state: LMSState,
  user: UserAccount
): DerivedCalendarItem[] {
  const subjectById = new Map(state.subjects.map((s) => [s.id, s]));
  const classById = new Map(state.classes.map((c) => [c.id, c]));

  let allowedPairKeys: Set<string> | null = null;
  let allowedClassIds: Set<string> | null = null;

  if (user.role === 'guru') {
    allowedPairKeys = new Set(
      state.teacherAssignments
        .filter((ta) => ta.teacherId === user.id)
        .map((ta) => `${ta.subjectId}::${ta.classId}`)
    );
  } else if (user.role === 'siswa') {
    allowedClassIds = new Set(user.classId ? [user.classId] : []);
  } else if (user.role === 'orang_tua') {
    const linked = new Set(user.linkedStudentIds ?? []);
    allowedClassIds = new Set(
      state.users
        .filter((u) => u.role === 'siswa' && linked.has(u.id) && u.classId)
        .map((u) => u.classId!)
    );
  }

  const items: DerivedCalendarItem[] = [];
  for (const m of state.meetings) {
    if (!m.active) continue;
    if (allowedPairKeys && !allowedPairKeys.has(`${m.subjectId}::${m.classId}`)) continue;
    if (allowedClassIds && !allowedClassIds.has(m.classId)) continue;

    const subjName = subjectById.get(m.subjectId)?.code || subjectById.get(m.subjectId)?.name || 'Mapel';
    const clsName = classById.get(m.classId)?.name || '';
    const subtitle = clsName ? `${subjName} · Kelas ${clsName}` : subjName;

    if (m.scheduledDate && parseDateStrUtc(m.scheduledDate)) {
      items.push({
        id: `mtg-cal-${m.id}`,
        date: m.scheduledDate,
        type: 'meeting',
        title: `P${m.orderNumber}. ${m.title}`,
        subtitle,
        classId: m.classId,
        subjectId: m.subjectId,
        meetingId: m.id,
      });
    }

    if (m.assignment.dueDate && parseDateStrUtc(m.assignment.dueDate)) {
      items.push({
        id: `due-cal-${m.id}`,
        date: m.assignment.dueDate,
        type: 'assignment_due',
        title: `Tenggat: ${m.assignment.title || `Tugas P${m.orderNumber}`}`,
        subtitle,
        classId: m.classId,
        subjectId: m.subjectId,
        meetingId: m.id,
      });
    }
  }

  return items.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, 'id'));
}

/**
 * Menggabungkan libur nasional ke daftar agenda tanpa menduplikasi entri yang sudah ada.
 */
export function mergeNationalHolidayEvents(
  existing: CalendarEvent[],
  incoming: CalendarEvent[]
): { merged: CalendarEvent[]; addedCount: number } {
  const existingIds = new Set(existing.map((e) => e.id));
  const existingKeys = new Set(
    existing.map((e) => `${e.startDate}::${e.title.trim().toLowerCase()}`)
  );

  const additions: CalendarEvent[] = [];
  for (const ev of incoming) {
    const key = `${ev.startDate}::${ev.title.trim().toLowerCase()}`;
    if (existingIds.has(ev.id) || existingKeys.has(key)) continue;
    additions.push(ev);
    existingIds.add(ev.id);
    existingKeys.add(key);
  }

  return {
    merged: [...existing, ...additions],
    addedCount: additions.length,
  };
}

/**
 * Memberi peringatan jika suatu tanggal jatuh pada akhir pekan (Sabtu/Minggu)
 * atau hari libur sekolah/nasional.
 */
export function getHolidayWarningForDate(
  dateStr: string,
  events: CalendarEvent[]
): string | null {
  const holiday = events.find(
    (ev) =>
      (ev.category === 'national_holiday' || ev.category === 'holiday') &&
      isDateInEventRange(dateStr, ev)
  );
  if (holiday) {
    return `${formatDateId(dateStr)} bertepatan dengan ${holiday.title}.`;
  }
  if (isWeekendDate(dateStr)) {
    return `${getWeekdayNameId(dateStr)}, ${formatDateId(dateStr)} adalah hari libur akhir pekan.`;
  }
  return null;
}

export const DEFAULT_SESSION_POLICY: SessionPolicy = {
  enabled: true,
  studentParentMaxDays: 14,
  staffMaxHours: 24,
  staffIdleMinutes: 180,
};

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

/**
 * Menormalkan kebijakan batas waktu sesi ke rentang aman agar konsisten dengan aturan validasi cloud.
 */
export function normalizeSessionPolicy(raw?: Partial<SessionPolicy> | null): SessionPolicy {
  return {
    enabled: raw?.enabled !== false,
    studentParentMaxDays: clampInt(
      raw?.studentParentMaxDays,
      1,
      30,
      DEFAULT_SESSION_POLICY.studentParentMaxDays
    ),
    staffMaxHours: clampInt(raw?.staffMaxHours, 1, 72, DEFAULT_SESSION_POLICY.staffMaxHours),
    staffIdleMinutes: clampInt(
      raw?.staffIdleMinutes,
      0,
      480,
      DEFAULT_SESSION_POLICY.staffIdleMinutes
    ),
  };
}

export function isStaffRole(role: UserRole): boolean {
  return role === 'super_admin' || role === 'kepala_sekolah' || role === 'guru';
}

export interface SessionExpiryResult {
  expired: boolean;
  reason: 'max_duration' | 'idle_timeout' | null;
  message: string | null;
}

/**
 * Mengecek apakah sesi aktif sudah melewati batas durasi maksimal atau batas tidak aktif (khusus staff).
 */
export function evaluateSessionExpiry(
  meta: StoredSessionMeta,
  role: UserRole,
  rawPolicy?: Partial<SessionPolicy> | null,
  nowMs: number = Date.now()
): SessionExpiryResult {
  const policy = normalizeSessionPolicy(rawPolicy);
  if (!policy.enabled) {
    return { expired: false, reason: null, message: null };
  }

  const loginMs = Date.parse(meta.loginAt);
  const lastActiveMs = Date.parse(meta.lastActiveAt);

  if (Number.isFinite(loginMs)) {
    const maxMs = isStaffRole(role)
      ? policy.staffMaxHours * 60 * 60 * 1000
      : policy.studentParentMaxDays * 24 * 60 * 60 * 1000;
    if (nowMs - loginMs >= maxMs) {
      return {
        expired: true,
        reason: 'max_duration',
        message: isStaffRole(role)
          ? `Sesi Anda berakhir otomatis setelah ${policy.staffMaxHours} jam. Silakan masuk kembali.`
          : `Sesi Anda berakhir otomatis setelah ${policy.studentParentMaxDays} hari. Silakan masuk kembali.`,
      };
    }
  }

  if (isStaffRole(role) && policy.staffIdleMinutes > 0 && Number.isFinite(lastActiveMs)) {
    const idleMs = policy.staffIdleMinutes * 60 * 1000;
    if (nowMs - lastActiveMs >= idleMs) {
      return {
        expired: true,
        reason: 'idle_timeout',
        message: `Sesi Anda berakhir otomatis karena tidak aktif selama ${policy.staffIdleMinutes} menit. Silakan masuk kembali.`,
      };
    }
  }

  return { expired: false, reason: null, message: null };
}





