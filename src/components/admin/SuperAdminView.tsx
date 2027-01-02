import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  GraduationCap,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  LMSState,
  SchoolClass,
  SchoolConfig,
  Subject,
  UserAccount,
  UserRole,
} from '../../types/lms';
import {
  DEFAULT_USER_PASSWORD,
  ROLE_LABELS,
  applyClassPromotion,
  buildCsvContent,
  buildResetLMSState,
  buildTeacherAssignmentTableRows,
  createId,
  deriveUsernameFromEmail,
  extractEntryYearFromAcademicYear,
  generateTemporaryPassword,
  hashPasswordLocal,
  normalizeSessionPolicy,
  resolveSchoolLogoUrl,
  sanitizeUsername,
  suggestCohortCode,
  triggerCsvDownload,
  validateHttpsUrl,
  type ImportableUserRole,
} from '../../utils/lmsLogic';
import { AnnouncementsPanel } from '../AnnouncementsPanel';
import { EducationCalendarPanel } from '../EducationCalendarPanel';
import { SchoolLogo } from '../SchoolLogo';
import { UserImportPanel } from './UserImportPanel';
import { BackupRestorePanel } from './BackupRestorePanel';
import { ClassPromotionModal } from './ClassPromotionModal';
import { ParentRelationsTablePanel } from './ParentRelationsTablePanel';
import { HomeroomPanel } from './HomeroomPanel';
import { SystemVersionPanel } from './SystemVersionPanel';

interface SuperAdminViewProps {
  activeTab: string;
  currentAdminId?: string;
  state: LMSState;
  onUpdateState: (updater: (prev: LMSState) => LMSState) => void;
  onNotify: (message: string, variant?: 'success' | 'error' | 'info') => void;
  cloudMode?: boolean;
  cloudUserEmail?: string;
  cloudUserRole?: UserRole;
  cloudSchoolId?: string;
  cloudError?: string | null;
  isCloudBusy?: boolean;
  onPushAllToCloud?: () => Promise<void>;
  onPullFromCloud?: () => Promise<void>;
  onNavigateTab?: (tabId: string) => void;
}

const MANAGEABLE_ROLES: UserRole[] = [
  'guru',
  'siswa',
  'orang_tua',
  'kepala_sekolah',
  'super_admin',
];

export function SuperAdminView({
  activeTab,
  currentAdminId,
  state,
  onUpdateState,
  onNotify,
  cloudMode,
  cloudUserEmail,
  cloudUserRole,
  cloudSchoolId,
  cloudError,
  isCloudBusy,
  onPushAllToCloud,
  onPullFromCloud,
  onNavigateTab,
}: SuperAdminViewProps) {
  // === Config state ===
  const [configDraft, setConfigDraft] = useState<SchoolConfig>(state.config);
  const [logoError, setLogoError] = useState('');
  const [logoPreviewStatus, setLogoPreviewStatus] = useState<'empty' | 'loaded' | 'error'>('empty');

  useEffect(() => {
    setConfigDraft(state.config);
  }, [state.config]);

  const handleSaveConfig = (e: FormEvent) => {
    e.preventDefault();
    const cleanSchoolName = configDraft.schoolName.trim();
    if (!cleanSchoolName || cleanSchoolName.length > 160) {
      onNotify('Nama sekolah wajib diisi (1–160 karakter).', 'error');
      return;
    }
    const cleanNpsn = configDraft.npsn.trim();
    if (cleanNpsn.length > 40) {
      onNotify('NPSN maksimal 40 karakter.', 'error');
      return;
    }
    const cleanAcademicYear = configDraft.academicYear.trim();
    if (cleanAcademicYear.length < 4 || cleanAcademicYear.length > 30) {
      onNotify('Tahun ajaran wajib 4–30 karakter (contoh: 2026/2027).', 'error');
      return;
    }
    const logoCheck = validateHttpsUrl(configDraft.schoolLogoUrl ?? '', { required: false });
    if (!logoCheck.valid) {
      setLogoError(logoCheck.error ?? 'URL logo tidak valid.');
      onNotify('Periksa kembali tautan logo sekolah (wajib https://).', 'error');
      return;
    }
    const resolvedLogoUrl = resolveSchoolLogoUrl(logoCheck.normalized);
    if (resolvedLogoUrl.length > 600) {
      setLogoError('Tautan logo terlalu panjang (maksimal 600 karakter).');
      onNotify('Tautan logo terlalu panjang (maksimal 600 karakter).', 'error');
      return;
    }
    setLogoError('');
    const minScore = Math.max(0, Math.min(100, Number(configDraft.minQuizScore) || 0));
    const normalizedPolicy = normalizeSessionPolicy(configDraft.sessionPolicy);
    const nextConfig: SchoolConfig = {
      ...configDraft,
      schoolName: cleanSchoolName,
      schoolLogoUrl: resolvedLogoUrl,
      npsn: cleanNpsn,
      academicYear: cleanAcademicYear,
      minQuizScore: minScore,
      sessionPolicy: normalizedPolicy,
    };
    onUpdateState((prev) => ({
      ...prev,
      config: nextConfig,
    }));
    setConfigDraft(nextConfig);
    onNotify('Konfigurasi sekolah dan kebijakan sesi berhasil disimpan.');
  };

  // === Users CRUD state ===
  const USERS_PAGE_SIZE = 25;
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [userSearch, setUserSearch] = useState('');
  const [userClassFilter, setUserClassFilter] = useState('all');
  const [userPage, setUserPage] = useState(1);
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [resetTargetUser, setResetTargetUser] = useState<UserAccount | null>(null);
  const [resetNewPassword, setResetNewPassword] = useState(DEFAULT_USER_PASSWORD);
  const [resetSavedPassword, setResetSavedPassword] = useState<string | null>(null);
  const [resetError, setResetError] = useState('');
  const [createdCredential, setCreatedCredential] = useState<{
    name: string;
    username: string;
    email: string;
    identifier: string;
    password: string;
    role: UserRole;
    roleLabel: string;
    assignedCount?: number;
    linkedCount?: number;
  } | null>(null);
  const [userForm, setUserForm] = useState({
    name: '',
    email: '',
    username: '',
    password: '',
    role: 'siswa' as UserRole,
    identifier: '',
    classId: state.classes[0]?.id ?? '',
    linkedStudentIds: [] as string[],
    assignmentKeys: [] as string[],
  });
  const [userError, setUserError] = useState('');

  const handleStartEditUser = (user: UserAccount) => {
    setEditingUserId(user.id);
    setCreatedCredential(null);
    const existingKeys =
      user.role === 'guru'
        ? state.teacherAssignments
            .filter((ta) => ta.teacherId === user.id)
            .map((ta) => `${ta.subjectId}::${ta.classId}`)
        : [];
    setUserForm({
      name: user.name,
      email: user.email,
      username: user.username ?? deriveUsernameFromEmail(user.email),
      password: '',
      role: user.role,
      identifier: user.identifier,
      classId: user.classId ?? state.classes[0]?.id ?? '',
      linkedStudentIds: user.linkedStudentIds ?? [],
      assignmentKeys: existingKeys,
    });
    setUserError('');
  };

  const resetUserForm = () => {
    setEditingUserId(null);
    setUserForm({
      name: '',
      email: '',
      username: '',
      password: '',
      role: 'siswa',
      identifier: '',
      classId: state.classes[0]?.id ?? '',
      linkedStudentIds: [],
      assignmentKeys: [],
    });
    setUserError('');
  };

  const handleSubmitUser = (e: FormEvent) => {
    e.preventDefault();
    const name = userForm.name.trim();
    const email = userForm.email.trim().toLowerCase();
    const username = sanitizeUsername(userForm.username) || deriveUsernameFromEmail(email);
    const identifier = userForm.identifier.trim();
    const rawPassword = userForm.password.trim();

    if (!name || !email || !identifier) {
      setUserError('Nama lengkap, email, dan NIP/NIS/ID wajib diisi.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setUserError('Format email tidak valid.');
      return;
    }
    if (!username) {
      setUserError('Username login tidak valid.');
      return;
    }
    if (!editingUserId && rawPassword.length < 6) {
      setUserError('Kata sandi akun baru wajib diisi minimal 6 karakter.');
      return;
    }
    if (editingUserId && rawPassword && rawPassword.length < 6) {
      setUserError('Kata sandi baru minimal 6 karakter (atau kosongkan jika tidak diubah).');
      return;
    }
    const emailExists = state.users.some(
      (u) => u.email.toLowerCase() === email && u.id !== editingUserId
    );
    if (emailExists) {
      setUserError('Email tersebut sudah terdaftar pada akun lain.');
      return;
    }
    const usernameExists = state.users.some(
      (u) =>
        (u.username ? u.username.toLowerCase() : deriveUsernameFromEmail(u.email)) === username &&
        u.id !== editingUserId
    );
    if (usernameExists) {
      setUserError(`Username "${username}" sudah digunakan akun lain.`);
      return;
    }
    const identifierExists = state.users.some(
      (u) => u.identifier.toLowerCase() === identifier.toLowerCase() && u.id !== editingUserId
    );
    if (identifierExists) {
      setUserError(`ID / NIP / NIS "${identifier}" sudah terdaftar pada akun lain.`);
      return;
    }

    const parseAssignmentKeys = (keys: string[]) => {
      const seen = new Set<string>();
      const out: Array<{ subjectId: string; classId: string }> = [];
      for (const k of keys) {
        if (seen.has(k)) continue;
        seen.add(k);
        const [subjectId, classId] = k.split('::');
        if (subjectId && classId) {
          out.push({ subjectId, classId });
        }
      }
      return out;
    };

    const desiredPairs =
      userForm.role === 'guru' ? parseAssignmentKeys(userForm.assignmentKeys) : [];

    if (editingUserId) {
      const targetUserId = editingUserId;
      onUpdateState((prev) => {
        const nextAssignments =
          userForm.role === 'guru'
            ? [
                ...prev.teacherAssignments.filter((ta) => ta.teacherId !== targetUserId),
                ...desiredPairs.map((pair) => {
                  const existing = prev.teacherAssignments.find(
                    (ta) =>
                      ta.teacherId === targetUserId &&
                      ta.subjectId === pair.subjectId &&
                      ta.classId === pair.classId
                  );
                  return existing ?? { id: createId('ta'), teacherId: targetUserId, ...pair };
                }),
              ]
            : prev.teacherAssignments.filter((ta) => ta.teacherId !== targetUserId);
        const nextClasses =
          userForm.role === 'guru'
            ? prev.classes
            : prev.classes.map((c) =>
                c.homeroomTeacherId === targetUserId
                  ? { ...c, homeroomTeacherId: undefined }
                  : c
              );
        return {
          ...prev,
          users: prev.users.map((u) =>
            u.id === targetUserId
              ? {
                  ...u,
                  name,
                  email,
                  username,
                  passwordHash: rawPassword ? hashPasswordLocal(rawPassword) : u.passwordHash,
                  passwordUpdatedAt: rawPassword ? new Date().toISOString() : u.passwordUpdatedAt,
                  role: userForm.role,
                  identifier,
                  classId: userForm.role === 'siswa' ? userForm.classId : undefined,
                  linkedStudentIds:
                    userForm.role === 'orang_tua' ? userForm.linkedStudentIds : undefined,
                }
              : u
          ),
          teacherAssignments: nextAssignments,
          classes: nextClasses,
        };
      });
      if (rawPassword) {
        setCreatedCredential({
          name,
          username,
          email,
          identifier,
          password: rawPassword,
          role: userForm.role,
          roleLabel: ROLE_LABELS[userForm.role],
          assignedCount: userForm.role === 'guru' ? desiredPairs.length : undefined,
          linkedCount:
            userForm.role === 'orang_tua' ? userForm.linkedStudentIds.length : undefined,
        });
      }
      onNotify(`Akun ${name} (@${username}) diperbarui.`);
    } else {
      const newUserId = createId('usr');
      const newUser: UserAccount = {
        id: newUserId,
        name,
        email,
        username,
        passwordHash: hashPasswordLocal(rawPassword),
        passwordUpdatedAt: new Date().toISOString(),
        role: userForm.role,
        identifier,
        classId: userForm.role === 'siswa' ? userForm.classId : undefined,
        linkedStudentIds:
          userForm.role === 'orang_tua' ? userForm.linkedStudentIds : undefined,
        active: true,
      };
      onUpdateState((prev) => ({
        ...prev,
        users: [...prev.users, newUser],
        teacherAssignments:
          userForm.role === 'guru' && desiredPairs.length > 0
            ? [
                ...prev.teacherAssignments,
                ...desiredPairs.map((pair) => ({
                  id: createId('ta'),
                  teacherId: newUserId,
                  ...pair,
                })),
              ]
            : prev.teacherAssignments,
      }));
      setCreatedCredential({
        name,
        username,
        email,
        identifier,
        password: rawPassword,
        role: userForm.role,
        roleLabel: ROLE_LABELS[userForm.role],
        assignedCount: userForm.role === 'guru' ? desiredPairs.length : undefined,
        linkedCount:
          userForm.role === 'orang_tua' ? userForm.linkedStudentIds.length : undefined,
      });
      const assignNote =
        userForm.role === 'guru' && desiredPairs.length > 0
          ? ` dengan ${desiredPairs.length} penugasan mengajar`
          : '';
      onNotify(
        `Akun ${ROLE_LABELS[userForm.role]} baru (${name} · @${username}) ditambahkan${assignNote}.`
      );
    }
    resetUserForm();
  };

  const handleOpenResetPassword = (user: UserAccount) => {
    setResetTargetUser(user);
    setResetNewPassword(DEFAULT_USER_PASSWORD);
    setResetSavedPassword(null);
    setResetError('');
  };

  const handleConfirmResetPassword = (e: FormEvent) => {
    e.preventDefault();
    if (!resetTargetUser) return;
    const trimmed = resetNewPassword.trim();
    if (trimmed.length < 6) {
      setResetError('Kata sandi baru minimal 6 karakter.');
      return;
    }
    setResetError('');
    onUpdateState((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.id === resetTargetUser.id
          ? {
              ...u,
              passwordHash: hashPasswordLocal(trimmed),
              passwordUpdatedAt: new Date().toISOString(),
            }
          : u
      ),
    }));
    setResetSavedPassword(trimmed);
    onNotify(`Password akun ${resetTargetUser.name} berhasil direset.`);
  };

  const handleCopyPassword = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      onNotify('Password baru disalin ke clipboard.');
    } catch {
      onNotify('Salin password secara manual dari kolom yang tampil.', 'info');
    }
  };

  const handleToggleFormLinkedStudent = (studentId: string) => {
    setUserForm((prev) => ({
      ...prev,
      linkedStudentIds: prev.linkedStudentIds.includes(studentId)
        ? prev.linkedStudentIds.filter((id) => id !== studentId)
        : [...prev.linkedStudentIds, studentId],
    }));
  };

  const handleToggleFormAssignment = (key: string) => {
    setUserForm((prev) => ({
      ...prev,
      assignmentKeys: prev.assignmentKeys.includes(key)
        ? prev.assignmentKeys.filter((k) => k !== key)
        : [...prev.assignmentKeys, key],
    }));
  };

  const handleImportUsers = (
    newUsers: UserAccount[],
    role: ImportableUserRole,
    linkedRelationsCount: number
  ) => {
    onUpdateState((prev) => ({
      ...prev,
      users: [...prev.users, ...newUsers],
    }));
    const relationNote =
      role === 'orang_tua' && linkedRelationsCount > 0
        ? ` (${linkedRelationsCount} relasi anak otomatis tertaut)`
        : '';
    onNotify(
      `${newUsers.length} akun ${ROLE_LABELS[role]} berhasil diimport${relationNote}.`
    );
    setRoleFilter(role);
  };

  const handleToggleUserActive = (userId: string) => {
    onUpdateState((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.id === userId ? { ...u, active: !u.active } : u
      ),
    }));
    onNotify('Status aktif akun diperbarui.');
  };

  const handleDeleteUser = (user: UserAccount) => {
    if (user.role === 'super_admin' && state.users.filter((u) => u.role === 'super_admin').length <= 1) {
      onNotify('Minimal harus ada 1 akun Super Admin aktif.', 'error');
      return;
    }
    onUpdateState((prev) => ({
      ...prev,
      users: prev.users.filter((u) => u.id !== user.id),
      teacherAssignments: prev.teacherAssignments.filter((ta) => ta.teacherId !== user.id),
      classes: prev.classes.map((c) =>
        c.homeroomTeacherId === user.id ? { ...c, homeroomTeacherId: undefined } : c
      ),
    }));
    onNotify(`Akun ${user.name} dihapus.`);
  };

  // === Classes & Subjects CRUD state ===
  const [classForm, setClassForm] = useState({
    name: '',
    gradeLevel: '7',
    cohortCode: '',
    homeroomTeacherId: '',
  });
  const [classGradeFilter, setClassGradeFilter] = useState<'all' | '7' | '8' | '9' | 'alumni'>('all');
  const [showPromotionModal, setShowPromotionModal] = useState(false);
  const [subjectForm, setSubjectForm] = useState({ code: '', name: '', description: '' });
  const [assignmentForm, setAssignmentForm] = useState({
    teacherId: state.users.find((u) => u.role === 'guru')?.id ?? '',
    subjectId: state.subjects[0]?.id ?? '',
    classId: state.classes[0]?.id ?? '',
  });
  const [assignmentClassFilter, setAssignmentClassFilter] = useState('all');
  const [assignmentSearch, setAssignmentSearch] = useState('');

  const handleAddClass = (e: FormEvent) => {
    e.preventDefault();
    const cleanName = classForm.name.trim();
    if (!cleanName) {
      onNotify('Nama kelas wajib diisi.', 'error');
      return;
    }
    const grade = classForm.gradeLevel.trim() || '7';
    const entryYear = extractEntryYearFromAcademicYear(state.config.academicYear);
    const cohortCode =
      classForm.cohortCode.trim().toUpperCase() || suggestCohortCode(entryYear, cleanName);
    const newClass: SchoolClass = {
      id: createId('cls'),
      name: cleanName,
      gradeLevel: grade,
      cohortCode,
      entryYear,
      homeroomTeacherId: classForm.homeroomTeacherId || undefined,
    };
    onUpdateState((prev) => ({ ...prev, classes: [...prev.classes, newClass] }));
    setClassForm({ name: '', gradeLevel: grade, cohortCode: '', homeroomTeacherId: '' });
    onNotify(`Kelas ${newClass.name} (Angkatan ${cohortCode}) berhasil ditambahkan.`);
  };

  const handleConfirmPromotion = (options: { advanceAcademicYear: boolean }) => {
    const result = applyClassPromotion(state, options);
    onUpdateState(() => result.nextState);
    setShowPromotionModal(false);
    const yearNote = options.advanceAcademicYear
      ? ` · Tahun Ajaran kini ${result.nextState.config.academicYear} (Ganjil)`
      : '';
    onNotify(
      `Kenaikan kelas selesai: ${result.promotedCount} kelas naik tingkat, ${result.graduatedCount} kelas menjadi Alumni${yearNote}.`
    );
  };

  const handleDeleteClass = (cls: SchoolClass) => {
    onUpdateState((prev) => ({
      ...prev,
      classes: prev.classes.filter((c) => c.id !== cls.id),
      teacherAssignments: prev.teacherAssignments.filter((ta) => ta.classId !== cls.id),
    }));
    onNotify(`Kelas ${cls.name} dihapus.`);
  };

  const handleAddSubject = (e: FormEvent) => {
    e.preventDefault();
    if (!subjectForm.code.trim() || !subjectForm.name.trim()) {
      onNotify('Kode dan nama mata pelajaran wajib diisi.', 'error');
      return;
    }
    const newSubject: Subject = {
      id: createId('sub'),
      code: subjectForm.code.trim().toUpperCase(),
      name: subjectForm.name.trim(),
      description: subjectForm.description.trim(),
    };
    onUpdateState((prev) => ({ ...prev, subjects: [...prev.subjects, newSubject] }));
    setSubjectForm({ code: '', name: '', description: '' });
    onNotify(`Mata pelajaran ${newSubject.name} ditambahkan.`);
  };

  const handleDeleteSubject = (sub: Subject) => {
    onUpdateState((prev) => ({
      ...prev,
      subjects: prev.subjects.filter((s) => s.id !== sub.id),
      teacherAssignments: prev.teacherAssignments.filter((ta) => ta.subjectId !== sub.id),
    }));
    onNotify(`Mata pelajaran ${sub.name} dihapus.`);
  };

  const handleAddAssignment = (e: FormEvent) => {
    e.preventDefault();
    if (!assignmentForm.teacherId || !assignmentForm.subjectId || !assignmentForm.classId) {
      onNotify('Pilih guru, mata pelajaran, dan kelas.', 'error');
      return;
    }
    const duplicate = state.teacherAssignments.some(
      (ta) =>
        ta.teacherId === assignmentForm.teacherId &&
        ta.subjectId === assignmentForm.subjectId &&
        ta.classId === assignmentForm.classId
    );
    if (duplicate) {
      onNotify('Penugasan guru pada kelas & mapel tersebut sudah ada.', 'info');
      return;
    }
    onUpdateState((prev) => ({
      ...prev,
      teacherAssignments: [
        ...prev.teacherAssignments,
        { id: createId('ta'), ...assignmentForm },
      ],
    }));
    onNotify('Penugasan guru berhasil disimpan.');
  };

  // === Parent-Student Mapping ===
  const handleToggleParentStudentLink = (parentId: string, studentId: string) => {
    onUpdateState((prev) => ({
      ...prev,
      users: prev.users.map((u) => {
        if (u.id !== parentId) return u;
        const current = u.linkedStudentIds ?? [];
        const exists = current.includes(studentId);
        return {
          ...u,
          linkedStudentIds: exists
            ? current.filter((id) => id !== studentId)
            : [...current, studentId],
        };
      }),
    }));
    onNotify('Relasi akun Orang Tua dan Siswa diperbarui.');
  };

  const teachers = useMemo(() => state.users.filter((u) => u.role === 'guru'), [state.users]);
  const students = useMemo(() => state.users.filter((u) => u.role === 'siswa'), [state.users]);
  const studentById = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const classById = useMemo(() => new Map(state.classes.map((c) => [c.id, c])), [state.classes]);
  const assignmentRows = useMemo(() => buildTeacherAssignmentTableRows(state), [state]);
  const filteredAssignmentRows = useMemo(() => {
    const q = assignmentSearch.trim().toLowerCase();
    return assignmentRows.filter((row) => {
      if (assignmentClassFilter !== 'all' && row.classId !== assignmentClassFilter) return false;
      if (!q) return true;
      return (
        row.className.toLowerCase().includes(q) ||
        row.subjectName.toLowerCase().includes(q) ||
        row.subjectCode.toLowerCase().includes(q) ||
        row.teacherName.toLowerCase().includes(q) ||
        row.teacherNip.toLowerCase().includes(q)
      );
    });
  }, [assignmentRows, assignmentClassFilter, assignmentSearch]);

  const handleExportAssignmentsCsv = () => {
    const csv = buildCsvContent(
      ['Kelas', 'Mata Pelajaran', 'Kode Mapel', 'Guru'],
      filteredAssignmentRows.map((row) => [
        row.className,
        row.subjectName,
        row.subjectCode,
        row.teacherName,
      ])
    );
    triggerCsvDownload('penugasan-kelas-mapel-guru.csv', csv);
    onNotify(`Daftar penugasan guru (${filteredAssignmentRows.length} baris) berhasil diunduh.`);
  };

  const roleCounts = useMemo(() => {
    const counts: Record<UserRole, number> = {
      super_admin: 0,
      kepala_sekolah: 0,
      guru: 0,
      siswa: 0,
      orang_tua: 0,
    };
    for (const u of state.users) counts[u.role]++;
    return counts;
  }, [state.users]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return state.users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (roleFilter === 'siswa' && userClassFilter !== 'all' && u.classId !== userClassFilter) {
        return false;
      }
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.username ?? '').toLowerCase().includes(q) ||
        u.identifier.toLowerCase().includes(q)
      );
    });
  }, [state.users, roleFilter, userSearch, userClassFilter]);

  const totalUserPages = Math.max(1, Math.ceil(filteredUsers.length / USERS_PAGE_SIZE));
  const safeUserPage = Math.min(userPage, totalUserPages);
  const pagedUsers = filteredUsers.slice(
    (safeUserPage - 1) * USERS_PAGE_SIZE,
    safeUserPage * USERS_PAGE_SIZE
  );

  if (activeTab === 'config') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Konfigurasi Teknis LMS
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Atur identitas sekolah, periode aktif, aktivasi pertemuan, dan batas minimal ketuntasan kuis.
          </p>
        </div>

        <form onSubmit={handleSaveConfig} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6 max-w-3xl">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="sm:col-span-2">
              <label htmlFor="cfg-school-name" className="block text-sm font-medium text-slate-800 mb-1.5">
                Nama Sekolah
              </label>
              <input
                id="cfg-school-name"
                type="text"
                value={configDraft.schoolName}
                onChange={(e) => setConfigDraft({ ...configDraft, schoolName: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="cfg-school-logo" className="block text-sm font-medium text-slate-800 mb-1.5">
                Logo Sekolah (Tautan URL Gambar https://)
              </label>
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50">
                  <SchoolLogo
                    logoUrl={configDraft.schoolLogoUrl}
                    schoolName={configDraft.schoolName || 'Sekolah'}
                    sizeClass="h-10 w-10"
                    iconClassName="h-6 w-6 text-teal-700"
                    onStatusChange={setLogoPreviewStatus}
                  />
                </div>
                <div className="flex-1 min-w-0 flex gap-2">
                  <input
                    id="cfg-school-logo"
                    type="url"
                    value={configDraft.schoolLogoUrl ?? ''}
                    onChange={(e) => {
                      setConfigDraft({ ...configDraft, schoolLogoUrl: e.target.value });
                      if (logoError) setLogoError('');
                    }}
                    placeholder="https://sekolah.sch.id/assets/logo.png atau link Google Drive"
                    className="flex-1 min-w-0 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-mono focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
                  />
                  {configDraft.schoolLogoUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setConfigDraft({ ...configDraft, schoolLogoUrl: '' });
                        setLogoError('');
                      }}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                    >
                      Hapus
                    </button>
                  )}
                </div>
              </div>
              {logoError ? (
                <p role="alert" className="mt-1.5 text-xs text-red-700">{logoError}</p>
              ) : logoPreviewStatus === 'error' && configDraft.schoolLogoUrl?.trim() ? (
                <p role="alert" className="mt-1.5 text-xs text-amber-800">
                  Pratinjau logo gagal dimuat. Pastikan tautan mengarah langsung ke file gambar publik (PNG/JPG/SVG) atau tautan berbagi Google Drive sudah disetel ke &ldquo;Siapa saja yang memiliki tautan&rdquo;.
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-slate-500">
                  Mendukung tautan gambar langsung (PNG/JPG/SVG berawalan https://) dan tautan berbagi Google Drive (otomatis dikonversi). Logo tampil di halaman login, sidebar, dan laporan cetak.
                </p>
              )}
            </div>

            <div>
              <label htmlFor="cfg-npsn" className="block text-sm font-medium text-slate-800 mb-1.5">
                NPSN
              </label>
              <input
                id="cfg-npsn"
                type="text"
                value={configDraft.npsn}
                onChange={(e) => setConfigDraft({ ...configDraft, npsn: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono tabular-nums focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
              />
            </div>

            <div>
              <label htmlFor="cfg-year" className="block text-sm font-medium text-slate-800 mb-1.5">
                Tahun Ajaran
              </label>
              <input
                id="cfg-year"
                type="text"
                value={configDraft.academicYear}
                onChange={(e) => setConfigDraft({ ...configDraft, academicYear: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono tabular-nums focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
              />
            </div>

            <div>
              <label htmlFor="cfg-semester" className="block text-sm font-medium text-slate-800 mb-1.5">
                Semester Aktif
              </label>
              <select
                id="cfg-semester"
                value={configDraft.activeSemester}
                onChange={(e) =>
                  setConfigDraft({
                    ...configDraft,
                    activeSemester: e.target.value as 'Ganjil' | 'Genap',
                  })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
              >
                <option value="Ganjil">Ganjil</option>
                <option value="Genap">Genap</option>
              </select>
            </div>

            <div>
              <label htmlFor="cfg-kkm" className="block text-sm font-medium text-slate-800 mb-1.5">
                Batas Minimal Nilai Kuis (KKM)
              </label>
              <input
                id="cfg-kkm"
                type="number"
                min={0}
                max={100}
                value={configDraft.minQuizScore}
                onChange={(e) =>
                  setConfigDraft({ ...configDraft, minQuizScore: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono tabular-nums focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
              />
            </div>
          </div>

          <div className="border-t border-slate-200 pt-5 space-y-4">
            <label className="flex items-start justify-between gap-4 cursor-pointer">
              <span>
                <span className="block text-sm font-medium text-slate-900">
                  Aktivasi Akses Pertemuan
                </span>
                <span className="block text-xs text-slate-500 mt-0.5">
                  Jika dinonaktifkan, seluruh pertemuan pada sisi Siswa akan dikunci sementara.
                </span>
              </span>
              <input
                type="checkbox"
                checked={configDraft.meetingsEnabled}
                onChange={(e) =>
                  setConfigDraft({ ...configDraft, meetingsEnabled: e.target.checked })
                }
                className="mt-1 h-4 w-4 rounded border-slate-300 accent-teal-700"
              />
            </label>

            <label className="flex items-start justify-between gap-4 cursor-pointer">
              <span>
                <span className="block text-sm font-medium text-slate-900">
                  Aturan Kunci Berjenjang (Sequential Locking)
                </span>
                <span className="block text-xs text-slate-500 mt-0.5">
                  Siswa wajib menuntaskan 5 komponen pada Pertemuan N sebelum Pertemuan N+1 terbuka.
                </span>
              </span>
              <input
                type="checkbox"
                checked={configDraft.strictSequentialLocking}
                onChange={(e) =>
                  setConfigDraft({ ...configDraft, strictSequentialLocking: e.target.checked })
                }
                className="mt-1 h-4 w-4 rounded border-slate-300 accent-teal-700"
              />
            </label>
          </div>

          <div className="border-t border-slate-200 pt-5 space-y-4">
            <label className="flex items-start justify-between gap-4 cursor-pointer">
              <span>
                <span className="block text-sm font-medium text-slate-900">
                  Batas Waktu Sesi Otomatis
                </span>
                <span className="block text-xs text-slate-500 mt-0.5">
                  Mengakhiri sesi secara otomatis agar akun tidak tertinggal aktif di perangkat bersama atau komputer lab.
                </span>
              </span>
              <input
                type="checkbox"
                checked={normalizeSessionPolicy(configDraft.sessionPolicy).enabled}
                onChange={(e) =>
                  setConfigDraft((prev) => ({
                    ...prev,
                    sessionPolicy: {
                      ...normalizeSessionPolicy(prev.sessionPolicy),
                      enabled: e.target.checked,
                    },
                  }))
                }
                className="mt-1 h-4 w-4 rounded border-slate-300 accent-teal-700"
              />
            </label>

            {normalizeSessionPolicy(configDraft.sessionPolicy).enabled && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div>
                  <label htmlFor="cfg-stu-days" className="block text-xs font-medium text-slate-700 mb-1">
                    Siswa &amp; Orang Tua (Hari)
                  </label>
                  <input
                    id="cfg-stu-days"
                    type="number"
                    min={1}
                    max={30}
                    value={normalizeSessionPolicy(configDraft.sessionPolicy).studentParentMaxDays}
                    onChange={(e) =>
                      setConfigDraft((prev) => ({
                        ...prev,
                        sessionPolicy: {
                          ...normalizeSessionPolicy(prev.sessionPolicy),
                          studentParentMaxDays: Number(e.target.value),
                        },
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">Rekomendasi: 7–14 hari (1–30)</p>
                </div>

                <div>
                  <label htmlFor="cfg-staff-hours" className="block text-xs font-medium text-slate-700 mb-1">
                    Guru, Kepsek &amp; Admin (Jam)
                  </label>
                  <input
                    id="cfg-staff-hours"
                    type="number"
                    min={1}
                    max={72}
                    value={normalizeSessionPolicy(configDraft.sessionPolicy).staffMaxHours}
                    onChange={(e) =>
                      setConfigDraft((prev) => ({
                        ...prev,
                        sessionPolicy: {
                          ...normalizeSessionPolicy(prev.sessionPolicy),
                          staffMaxHours: Number(e.target.value),
                        },
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">Rekomendasi: 12–24 jam (1–72)</p>
                </div>

                <div>
                  <label htmlFor="cfg-staff-idle" className="block text-xs font-medium text-slate-700 mb-1">
                    Idle Staff Otomatis (Menit)
                  </label>
                  <input
                    id="cfg-staff-idle"
                    type="number"
                    min={0}
                    max={480}
                    value={normalizeSessionPolicy(configDraft.sessionPolicy).staffIdleMinutes}
                    onChange={(e) =>
                      setConfigDraft((prev) => ({
                        ...prev,
                        sessionPolicy: {
                          ...normalizeSessionPolicy(prev.sessionPolicy),
                          staffIdleMinutes: Number(e.target.value),
                        },
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">Rekomendasi: 120–240 menit (0 = mati)</p>
                </div>
              </div>
            )}
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              className="rounded-lg bg-[#0F766E] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#115E59] transition-colors cursor-pointer"
            >
              Simpan Konfigurasi
            </button>
          </div>
        </form>
      </div>
    );
  }

  if (activeTab === 'users') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              Manajemen Akun Pengguna
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Tambah, import massal, ubah, nonaktifkan, atau hapus akun Guru, Siswa, Orang Tua, dan Kepala Sekolah.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowImportPanel((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-4 py-2 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              showImportPanel
                ? 'border-teal-700 bg-teal-50 text-teal-800'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
            }`}
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            <span>{showImportPanel ? 'Tutup Import Akun' : 'Import Akun (Excel / CSV)'}</span>
          </button>
        </div>

        {showImportPanel && (
          <UserImportPanel
            existingUsers={state.users}
            classes={state.classes}
            onImportUsers={handleImportUsers}
            onNotify={onNotify}
            onClose={() => setShowImportPanel(false)}
          />
        )}

        {/* Form tambah / edit */}
        <form onSubmit={handleSubmitUser} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              {editingUserId ? 'Ubah Data Akun' : 'Tambah Akun Baru'}
            </h2>
            {editingUserId && (
              <button
                type="button"
                onClick={resetUserForm}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Batal Ubah
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label htmlFor="usr-name" className="block text-xs font-medium text-slate-600 mb-1">
                Nama Lengkap
              </label>
              <input
                id="usr-name"
                type="text"
                value={userForm.name}
                onChange={(e) => setUserForm({ ...userForm, name: e.target.value })}
                placeholder="Nama lengkap"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="usr-email" className="block text-xs font-medium text-slate-600 mb-1">
                Email
              </label>
              <input
                id="usr-email"
                type="email"
                value={userForm.email}
                onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
                placeholder="nama@sekolah.sch.id"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="usr-username" className="block text-xs font-medium text-slate-600 mb-1">
                Username Login
              </label>
              <input
                id="usr-username"
                type="text"
                value={userForm.username}
                onChange={(e) => setUserForm({ ...userForm, username: e.target.value })}
                placeholder="Otomatis dari email"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="usr-password" className="block text-xs font-medium text-slate-600 mb-1">
                {editingUserId ? 'Kata Sandi Baru (Opsional)' : 'Kata Sandi (Min. 6)'}
              </label>
              <input
                id="usr-password"
                type="text"
                value={userForm.password}
                onChange={(e) => {
                  setUserForm({ ...userForm, password: e.target.value });
                  if (userError) setUserError('');
                }}
                placeholder={editingUserId ? 'Kosongkan jika tetap' : DEFAULT_USER_PASSWORD}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-teal-700 focus:outline-none"
              />
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setUserForm({ ...userForm, password: DEFAULT_USER_PASSWORD });
                    if (userError) setUserError('');
                  }}
                  className="rounded border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Default
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUserForm({ ...userForm, password: generateTemporaryPassword() });
                    if (userError) setUserError('');
                  }}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  <span>Acak</span>
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="usr-role" className="block text-xs font-medium text-slate-600 mb-1">
                Peran
              </label>
              <select
                id="usr-role"
                value={userForm.role}
                onChange={(e) => setUserForm({ ...userForm, role: e.target.value as UserRole })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
              >
                {MANAGEABLE_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {ROLE_LABELS[role]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="usr-id" className="block text-xs font-medium text-slate-600 mb-1">
                NIP / NIS / ID
              </label>
              <input
                id="usr-id"
                type="text"
                value={userForm.identifier}
                onChange={(e) => setUserForm({ ...userForm, identifier: e.target.value })}
                placeholder="0094812099"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="usr-class" className="block text-xs font-medium text-slate-600 mb-1">
                Kelas (Khusus Siswa)
              </label>
              <select
                id="usr-class"
                value={userForm.classId}
                disabled={userForm.role !== 'siswa'}
                onChange={(e) => setUserForm({ ...userForm, classId: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-400 focus:border-teal-700 focus:outline-none"
              >
                {state.classes.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {userForm.role === 'guru' && (
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-800">
                  Penugasan Mengajar (Opsional) — pilih mata pelajaran dan kelas yang diampu
                </p>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {userForm.assignmentKeys.length} dipilih
                </span>
              </div>
              {state.subjects.length === 0 || state.classes.length === 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span>Tambahkan data Kelas dan Mata Pelajaran terlebih dahulu untuk menugaskan guru.</span>
                  {onNavigateTab && (
                    <button
                      type="button"
                      onClick={() => onNavigateTab('academics')}
                      className="font-medium text-teal-800 hover:underline cursor-pointer"
                    >
                      Buka Kelas &amp; Mapel
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-1">
                  {state.subjects.map((sub) => (
                    <div
                      key={sub.id}
                      className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-1.5"
                    >
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        {sub.code} · {sub.name}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {state.classes.map((cls) => {
                          const key = `${sub.id}::${cls.id}`;
                          const checked = userForm.assignmentKeys.includes(key);
                          return (
                            <label
                              key={key}
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] cursor-pointer transition-colors ${
                                checked
                                  ? 'border-teal-700 bg-teal-50 text-teal-900 font-medium'
                                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-white'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => handleToggleFormAssignment(key)}
                                className="h-3 w-3 rounded border-slate-300 accent-teal-700"
                              />
                              <span>{cls.name}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {userForm.role === 'orang_tua' && (
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-800">
                  Relasi Siswa (Anak) — pilih satu atau lebih siswa
                </p>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {userForm.linkedStudentIds.length} dipilih
                </span>
              </div>
              {students.length === 0 ? (
                <p className="text-xs text-slate-500">Belum ada akun siswa terdaftar.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {students.map((student) => {
                    const cls = state.classes.find((c) => c.id === student.classId);
                    const checked = userForm.linkedStudentIds.includes(student.id);
                    return (
                      <label
                        key={student.id}
                        className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs cursor-pointer transition-colors ${
                          checked
                            ? 'border-teal-600 bg-white text-slate-900'
                            : 'border-slate-200 bg-white/60 text-slate-700 hover:bg-white'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleFormLinkedStudent(student.id)}
                          className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 accent-teal-700"
                        />
                        <span className="min-w-0">
                          <span className="block font-medium truncate">{student.name}</span>
                          <span className="block text-[11px] text-slate-500 tabular-nums">
                            {cls?.name ?? '—'} · NIS {student.identifier}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {userError && (
            <p role="alert" className="text-xs text-red-700">{userError}</p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 py-2 text-sm font-medium text-white hover:bg-[#115E59] transition-colors cursor-pointer"
            >
              {editingUserId ? <Check className="h-4 w-4" aria-hidden="true" /> : <Plus className="h-4 w-4" aria-hidden="true" />}
              <span>{editingUserId ? 'Simpan Perubahan' : 'Tambah Akun'}</span>
            </button>
          </div>
        </form>

        {createdCredential && (
          <div
            aria-label="Kredensial akun yang baru disimpan"
            className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="space-y-1 text-xs">
              <p className="font-semibold text-emerald-900">
                Kredensial akun {createdCredential.name} ({createdCredential.roleLabel}) siap digunakan
              </p>
              <p className="text-emerald-800">
                Email Login: <code className="font-mono font-semibold text-slate-900 select-all">{createdCredential.email}</code>
                {' · '}
                Password: <code className="font-mono font-semibold text-slate-900 select-all">{createdCredential.password}</code>
              </p>
              {createdCredential.role === 'guru' && createdCredential.assignedCount === 0 && (
                <p className="text-amber-800">
                  Guru ini belum memiliki penugasan mapel/kelas sehingga menu ajar masih kosong.{' '}
                  {onNavigateTab && (
                    <button
                      type="button"
                      onClick={() => onNavigateTab('academics')}
                      className="font-semibold underline underline-offset-2 cursor-pointer"
                    >
                      Atur Mapel &amp; Kelas
                    </button>
                  )}
                </p>
              )}
              {createdCredential.role === 'orang_tua' && createdCredential.linkedCount === 0 && (
                <p className="text-amber-800">
                  Akun orang tua ini belum ditautkan ke data siswa.{' '}
                  {onNavigateTab && (
                    <button
                      type="button"
                      onClick={() => onNavigateTab('relations')}
                      className="font-semibold underline underline-offset-2 cursor-pointer"
                    >
                      Tautkan Anak
                    </button>
                  )}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  handleCopyPassword(
                    `Email: ${createdCredential.email}\nPassword: ${createdCredential.password}`
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#115E59] cursor-pointer whitespace-nowrap"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Salin Kredensial</span>
              </button>
              <button
                type="button"
                onClick={() => setCreatedCredential(null)}
                aria-label="Tutup informasi kredensial"
                className="p-1.5 rounded-md text-emerald-800 hover:bg-emerald-100 cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Filter & tabel akun (paginasi + pencarian untuk skala ratusan pengguna) */}
        <div className="space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
              {(['all', ...MANAGEABLE_ROLES] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => {
                    setRoleFilter(r);
                    setUserPage(1);
                    if (r !== 'siswa') setUserClassFilter('all');
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    roleFilter === r
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {r === 'all'
                    ? `Semua (${state.users.length})`
                    : `${ROLE_LABELS[r]} (${roleCounts[r]})`}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {roleFilter === 'siswa' && (
                <select
                  aria-label="Filter kelas siswa"
                  value={userClassFilter}
                  onChange={(e) => {
                    setUserClassFilter(e.target.value);
                    setUserPage(1);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 focus:border-teal-700 focus:outline-none"
                >
                  <option value="all">Semua Kelas</option>
                  {state.classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>Kelas {cls.name}</option>
                  ))}
                </select>
              )}
              <div className="relative w-full sm:w-64">
                <Search
                  className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => {
                    setUserSearch(e.target.value);
                    setUserPage(1);
                  }}
                  placeholder="Cari nama, username, email, ID..."
                  aria-label="Cari akun pengguna"
                  className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-sm text-left min-w-[680px]">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-4 py-3">Nama & Email</th>
                  <th className="px-4 py-3">Peran</th>
                  <th className="px-4 py-3">ID / NIP / NIS</th>
                  <th className="px-4 py-3">Kelas / Relasi Anak</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedUsers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-500">
                      Tidak ada akun yang cocok dengan filter atau pencarian.
                    </td>
                  </tr>
                ) : (
                  pagedUsers.map((user) => {
                    const cls = user.classId ? classById.get(user.classId) : undefined;
                    const linkedChildren =
                      user.role === 'orang_tua'
                        ? (user.linkedStudentIds ?? [])
                            .map((sid) => studentById.get(sid)?.name)
                            .filter((n): n is string => Boolean(n))
                        : [];
                    return (
                      <tr key={user.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{user.name}</div>
                          <div className="text-xs text-slate-500">
                            {user.email}
                            {user.username && (
                              <span className="font-mono text-slate-600"> · @{user.username}</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                          {ROLE_LABELS[user.role]}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                          {user.identifier}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {user.role === 'orang_tua' ? (
                            linkedChildren.length > 0 ? (
                              <span className="text-xs text-teal-800 font-medium">
                                Anak: {linkedChildren.join(', ')}
                              </span>
                            ) : onNavigateTab ? (
                              <button
                                type="button"
                                onClick={() => onNavigateTab('relations')}
                                className="text-xs font-medium text-amber-800 hover:underline cursor-pointer"
                              >
                                Tautkan Anak
                              </button>
                            ) : (
                              <span className="text-xs text-slate-400">Belum tertaut</span>
                            )
                          ) : user.role === 'guru' ? (
                            (() => {
                              const teacherLabels = state.teacherAssignments
                                .filter((ta) => ta.teacherId === user.id)
                                .map((ta) => {
                                  const s = state.subjects.find((x) => x.id === ta.subjectId);
                                  const c = classById.get(ta.classId);
                                  return `${s?.code ?? s?.name ?? 'Mapel'} · ${c?.name ?? 'Kelas'}`;
                                });
                              if (teacherLabels.length > 0) {
                                return (
                                  <span className="text-xs text-teal-800 font-medium">
                                    {teacherLabels.slice(0, 3).join(', ')}
                                    {teacherLabels.length > 3 ? ` +${teacherLabels.length - 3}` : ''}
                                  </span>
                                );
                              }
                              return onNavigateTab ? (
                                <button
                                  type="button"
                                  onClick={() => onNavigateTab('academics')}
                                  className="text-xs font-medium text-amber-800 hover:underline cursor-pointer"
                                >
                                  Atur Mapel &amp; Kelas
                                </button>
                              ) : (
                                <span className="text-xs text-slate-400">Belum ada mapel</span>
                              );
                            })()
                          ) : (
                            cls?.name ?? '—'
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleToggleUserActive(user.id)}
                            className={`text-xs font-medium cursor-pointer underline-offset-2 hover:underline ${
                              user.active ? 'text-emerald-700' : 'text-slate-500'
                            }`}
                          >
                            {user.active ? 'Aktif' : 'Nonaktif'}
                          </button>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleOpenResetPassword(user)}
                              aria-label={`Reset password ${user.name}`}
                              title="Reset password"
                              className="p-1.5 rounded-md text-slate-500 hover:bg-amber-50 hover:text-amber-800 cursor-pointer"
                            >
                              <KeyRound className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStartEditUser(user)}
                              aria-label={`Ubah akun ${user.name}`}
                              title="Ubah akun"
                              className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                            >
                              <Pencil className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteUser(user)}
                              aria-label={`Hapus akun ${user.name}`}
                              title="Hapus akun"
                              className="p-1.5 rounded-md text-slate-500 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {filteredUsers.length > USERS_PAGE_SIZE && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600">
              <span className="tabular-nums">
                Menampilkan {(safeUserPage - 1) * USERS_PAGE_SIZE + 1}–
                {Math.min(safeUserPage * USERS_PAGE_SIZE, filteredUsers.length)} dari{' '}
                {filteredUsers.length} akun
              </span>
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safeUserPage <= 1}
                  onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sebelumnya</span>
                </button>
                <span className="px-2 font-mono tabular-nums">
                  {safeUserPage} / {totalUserPages}
                </span>
                <button
                  type="button"
                  disabled={safeUserPage >= totalUserPages}
                  onClick={() => setUserPage((p) => Math.min(totalUserPages, p + 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                >
                  <span>Berikutnya</span>
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Modal Reset Password */}
        {resetTargetUser && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-pw-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          >
            <div className="w-full max-w-md rounded-xl bg-white border border-slate-200 shadow-xl p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 id="reset-pw-title" className="text-base font-semibold text-slate-900">
                    Reset Password Akun
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {resetTargetUser.name} ·{' '}
                    <span className="font-mono">{resetTargetUser.email}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setResetTargetUser(null)}
                  aria-label="Tutup dialog reset password"
                  className="p-1 rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {resetSavedPassword ? (
                <div className="space-y-4">
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 space-y-2">
                    <p className="text-xs font-medium text-emerald-900">
                      Password berhasil direset! Berikan kata sandi sementara berikut kepada pengguna:
                    </p>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 rounded bg-white border border-emerald-200 px-3 py-2 text-sm font-mono font-semibold text-slate-900 select-all">
                        {resetSavedPassword}
                      </code>
                      <button
                        type="button"
                        onClick={() => handleCopyPassword(resetSavedPassword)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3 py-2 text-xs font-medium text-white hover:bg-[#115E59] cursor-pointer whitespace-nowrap"
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Salin</span>
                      </button>
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setResetTargetUser(null)}
                      className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Selesai
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleConfirmResetPassword} className="space-y-4">
                  <div>
                    <label htmlFor="reset-pw-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                      Kata Sandi Baru (Minimal 6 karakter)
                    </label>
                    <input
                      id="reset-pw-input"
                      type="text"
                      value={resetNewPassword}
                      onChange={(e) => {
                        setResetNewPassword(e.target.value);
                        if (resetError) setResetError('');
                      }}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
                    />
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setResetNewPassword(DEFAULT_USER_PASSWORD);
                          setResetError('');
                        }}
                        className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Default ({DEFAULT_USER_PASSWORD})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setResetNewPassword(generateTemporaryPassword());
                          setResetError('');
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <RefreshCw className="h-3 w-3" aria-hidden="true" />
                        <span>Buat Sandi Acak</span>
                      </button>
                    </div>
                  </div>

                  {resetError && (
                    <p role="alert" className="text-xs text-red-700">{resetError}</p>
                  )}

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setResetTargetUser(null)}
                      className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      className="rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-medium text-white hover:bg-[#115E59] cursor-pointer"
                    >
                      Reset Password
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (activeTab === 'academics') {
    const filteredClasses = state.classes
      .filter((cls) => {
        if (classGradeFilter === 'all') return true;
        if (classGradeFilter === 'alumni') return Boolean(cls.isGraduated);
        return !cls.isGraduated && cls.gradeLevel === classGradeFilter;
      })
      .sort((a, b) => {
        const gA = a.isGraduated ? 99 : Number(a.gradeLevel) || 98;
        const gB = b.isGraduated ? 99 : Number(b.gradeLevel) || 98;
        if (gA !== gB) return gA - gB;
        return a.name.localeCompare(b.name, 'id');
      });

    return (
      <div className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              Kelas, Mata Pelajaran & Penugasan Guru
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Satu sistem terpadu Tingkat 7–9 dengan kode angkatan tetap dan promosi kenaikan kelas otomatis.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowPromotionModal(true)}
            disabled={state.classes.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-4 py-2 text-sm font-medium text-blue-800 hover:bg-blue-100 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <GraduationCap className="h-4 w-4" aria-hidden="true" />
            <span>Kenaikan Kelas</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* Kelas */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">Daftar Kelas</h2>
              <select
                aria-label="Filter tingkat kelas"
                value={classGradeFilter}
                onChange={(e) =>
                  setClassGradeFilter(e.target.value as 'all' | '7' | '8' | '9' | 'alumni')
                }
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 focus:border-teal-700 focus:outline-none"
              >
                <option value="all">Semua Tingkat ({state.classes.length})</option>
                <option value="7">Tingkat 7</option>
                <option value="8">Tingkat 8</option>
                <option value="9">Tingkat 9</option>
                <option value="alumni">Alumni</option>
              </select>
            </div>

            <form onSubmit={handleAddClass} className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={classForm.name}
                  onChange={(e) => setClassForm({ ...classForm, name: e.target.value })}
                  placeholder="Nama kelas, cth: VII-A"
                  aria-label="Nama kelas"
                  className="min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                />
                <select
                  value={classForm.gradeLevel}
                  onChange={(e) => setClassForm({ ...classForm, gradeLevel: e.target.value })}
                  aria-label="Tingkat kelas"
                  className="min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                >
                  <option value="7">Tingkat 7 (Kelas VII)</option>
                  <option value="8">Tingkat 8 (Kelas VIII)</option>
                  <option value="9">Tingkat 9 (Kelas IX)</option>
                </select>
                <input
                  type="text"
                  value={classForm.cohortCode}
                  onChange={(e) => setClassForm({ ...classForm, cohortCode: e.target.value })}
                  placeholder="Angkatan, cth: 2026-C"
                  aria-label="Kode angkatan"
                  className="min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-teal-700 focus:outline-none"
                />
                <select
                  value={classForm.homeroomTeacherId}
                  onChange={(e) => setClassForm({ ...classForm, homeroomTeacherId: e.target.value })}
                  aria-label="Wali kelas"
                  className="min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                >
                  <option value="">Wali kelas (opsional)</option>
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="rounded-lg bg-[#0F766E] px-4 py-2 text-sm font-medium text-white hover:bg-[#115E59] cursor-pointer whitespace-nowrap shrink-0"
                >
                  Tambah Kelas
                </button>
              </div>
            </form>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-sm text-left min-w-[460px]">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <tr>
                    <th className="px-3.5 py-2.5">Kelas & Angkatan</th>
                    <th className="px-3.5 py-2.5">Wali Kelas</th>
                    <th className="px-3.5 py-2.5 text-center">Siswa</th>
                    <th className="px-3.5 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredClasses.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-3.5 py-6 text-center text-xs text-slate-500">
                        {state.classes.length === 0
                          ? 'Belum ada kelas terdaftar.'
                          : 'Tidak ada kelas pada filter tingkat ini.'}
                      </td>
                    </tr>
                  ) : (
                    filteredClasses.map((cls) => {
                      const homeroom = teachers.find((t) => t.id === cls.homeroomTeacherId);
                      const studentCount = students.filter((s) => s.classId === cls.id).length;
                      return (
                        <tr key={cls.id} className="hover:bg-slate-50/70">
                          <td className="px-3.5 py-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium text-slate-900 whitespace-nowrap">
                                Kelas {cls.name}
                              </span>
                              {cls.isGraduated ? (
                                <span className="rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                  Alumni{cls.graduatedYear ? ` ${cls.graduatedYear}` : ''}
                                </span>
                              ) : (
                                <span className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-800">
                                  Tingkat {cls.gradeLevel}
                                </span>
                              )}
                            </div>
                            {cls.cohortCode && (
                              <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                                Angkatan {cls.cohortCode}
                              </p>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 text-xs text-slate-600">
                            {homeroom?.name ?? 'Belum ditentukan'}
                          </td>
                          <td className="px-3.5 py-2.5 text-center text-xs font-mono text-slate-600 tabular-nums">
                            {studentCount}
                          </td>
                          <td className="px-3.5 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleDeleteClass(cls)}
                              aria-label={`Hapus kelas ${cls.name}`}
                              className="p-1.5 rounded-md text-slate-400 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Mata Pelajaran */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Mata Pelajaran</h2>
            <form onSubmit={handleAddSubject} className="grid grid-cols-1 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.4fr)_auto] gap-2.5">
              <input
                type="text"
                value={subjectForm.code}
                onChange={(e) => setSubjectForm({ ...subjectForm, code: e.target.value })}
                placeholder="cth: IPS-8"
                aria-label="Kode mata pelajaran"
                className="min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-teal-700 focus:outline-none"
              />
              <input
                type="text"
                value={subjectForm.name}
                onChange={(e) => setSubjectForm({ ...subjectForm, name: e.target.value })}
                placeholder="Nama mata pelajaran"
                aria-label="Nama mata pelajaran"
                className="min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-[#0F766E] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#115E59] cursor-pointer whitespace-nowrap"
              >
                Tambah
              </button>
            </form>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-sm text-left min-w-[420px]">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <tr>
                    <th className="px-3.5 py-2.5">Kode</th>
                    <th className="px-3.5 py-2.5">Mata Pelajaran</th>
                    <th className="px-3.5 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {state.subjects.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-3.5 py-6 text-center text-xs text-slate-500">
                        Belum ada mata pelajaran terdaftar.
                      </td>
                    </tr>
                  ) : (
                    state.subjects.map((sub) => (
                      <tr key={sub.id} className="hover:bg-slate-50/70">
                        <td className="px-3.5 py-2.5 font-mono text-xs text-slate-600 whitespace-nowrap">
                          {sub.code}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <p className="font-medium text-slate-900">{sub.name}</p>
                          {sub.description && (
                            <p className="text-xs text-slate-500 line-clamp-1">{sub.description}</p>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteSubject(sub)}
                            aria-label={`Hapus mata pelajaran ${sub.name}`}
                            className="p-1.5 rounded-md text-slate-400 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* Penugasan Guru (Tabel: Kelas, Mata Pelajaran, Guru) */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Penugasan Guru ke Kelas & Mata Pelajaran
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Tabel pemetaan kelas, mata pelajaran, dan guru pengampu.
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportAssignmentsCsv}
              disabled={filteredAssignmentRows.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Unduh CSV</span>
            </button>
          </div>

          <form onSubmit={handleAddAssignment} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select
              value={assignmentForm.classId}
              onChange={(e) => setAssignmentForm({ ...assignmentForm, classId: e.target.value })}
              aria-label="Pilih kelas"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
            >
              <option value="">Pilih kelas...</option>
              {state.classes.map((c) => (
                <option key={c.id} value={c.id}>Kelas {c.name}</option>
              ))}
            </select>
            <select
              value={assignmentForm.subjectId}
              onChange={(e) => setAssignmentForm({ ...assignmentForm, subjectId: e.target.value })}
              aria-label="Pilih mata pelajaran"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
            >
              <option value="">Pilih mata pelajaran...</option>
              {state.subjects.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            <select
              value={assignmentForm.teacherId}
              onChange={(e) => setAssignmentForm({ ...assignmentForm, teacherId: e.target.value })}
              aria-label="Pilih guru"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
            >
              <option value="">Pilih guru...</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
            <button
              type="submit"
              className="rounded-lg bg-[#0F766E] px-4 py-2 text-sm font-medium text-white hover:bg-[#115E59] cursor-pointer whitespace-nowrap"
            >
              Tetapkan Guru
            </button>
          </form>

          {/* Filter tabel penugasan */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
            <select
              aria-label="Filter kelas pada tabel penugasan guru"
              value={assignmentClassFilter}
              onChange={(e) => setAssignmentClassFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-teal-700 focus:outline-none w-fit"
            >
              <option value="all">Semua Kelas ({assignmentRows.length})</option>
              {state.classes.map((cls) => (
                <option key={cls.id} value={cls.id}>Kelas {cls.name}</option>
              ))}
            </select>

            <div className="relative w-full sm:w-72">
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="text"
                value={assignmentSearch}
                onChange={(e) => setAssignmentSearch(e.target.value)}
                placeholder="Cari kelas, mapel, atau guru..."
                aria-label="Cari penugasan guru"
                className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-8 py-1.5 text-xs focus:border-teal-700 focus:outline-none"
              />
              {assignmentSearch && (
                <button
                  type="button"
                  onClick={() => setAssignmentSearch('')}
                  aria-label="Bersihkan pencarian penugasan"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-sm text-left min-w-[600px]">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-4 py-3">Kelas</th>
                  <th className="px-4 py-3">Mata Pelajaran</th>
                  <th className="px-4 py-3">Guru</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAssignmentRows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-xs text-slate-500">
                      {assignmentRows.length === 0
                        ? 'Belum ada penugasan guru. Pilih kelas, mata pelajaran, dan guru di atas.'
                        : 'Tidak ada penugasan yang cocok dengan filter atau pencarian.'}
                    </td>
                  </tr>
                ) : (
                  filteredAssignmentRows.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">
                        Kelas {row.className}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        <span className="font-medium text-slate-800">{row.subjectName}</span>
                        {row.subjectCode && (
                          <span className="ml-1.5 font-mono text-xs text-slate-400">
                            ({row.subjectCode})
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-800">
                        <span className="font-medium">{row.teacherName}</span>
                        {row.teacherNip && (
                          <span className="ml-1.5 font-mono text-xs text-slate-400 tabular-nums">
                            · {row.teacherNip}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateState((prev) => ({
                              ...prev,
                              teacherAssignments: prev.teacherAssignments.filter((x) => x.id !== row.id),
                            }));
                            onNotify('Penugasan guru dihapus.');
                          }}
                          className="text-xs font-medium text-red-700 hover:underline cursor-pointer"
                        >
                          Hapus
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {showPromotionModal && (
          <ClassPromotionModal
            classes={state.classes}
            config={state.config}
            onConfirm={handleConfirmPromotion}
            onClose={() => setShowPromotionModal(false)}
          />
        )}
      </div>
    );
  }

  if (activeTab === 'homeroom') {
    return <HomeroomPanel state={state} onNotify={onNotify} />;
  }

  if (activeTab === 'calendar') {
    const adminUser =
      (currentAdminId ? state.users.find((u) => u.id === currentAdminId) : undefined) ??
      state.users.find((u) => u.role === 'super_admin');
    if (!adminUser) return null;
    return (
      <EducationCalendarPanel
        currentUser={adminUser}
        state={state}
        onUpdateState={onUpdateState}
        onNotify={onNotify}
      />
    );
  }

  if (activeTab === 'announcements') {
    const adminUser =
      (currentAdminId ? state.users.find((u) => u.id === currentAdminId) : undefined) ??
      state.users.find((u) => u.role === 'super_admin');
    if (!adminUser) return null;
    return (
      <AnnouncementsPanel
        currentUser={adminUser}
        state={state}
        onUpdateState={onUpdateState}
        onNotify={onNotify}
      />
    );
  }

  if (activeTab === 'backup') {
    return (
      <BackupRestorePanel
        state={state}
        onRestoreState={(nextState) => onUpdateState(() => nextState)}
        onResetAllData={() =>
          onUpdateState((prev) => buildResetLMSState(prev, currentAdminId))
        }
        onNotify={onNotify}
      />
    );
  }

  if (activeTab === 'updates') {
    return (
      <SystemVersionPanel
        state={state}
        onUpdateState={onUpdateState}
        onNotify={onNotify}
        cloudMode={cloudMode}
        cloudUserEmail={cloudUserEmail}
        cloudUserRole={cloudUserRole}
        cloudSchoolId={cloudSchoolId}
        cloudError={cloudError}
        isCloudBusy={isCloudBusy}
        onPushAllToCloud={onPushAllToCloud}
        onPullFromCloud={onPullFromCloud}
      />
    );
  }

  return (
    <ParentRelationsTablePanel
      state={state}
      onToggleParentStudentLink={handleToggleParentStudentLink}
      onNotify={onNotify}
    />
  );
}
