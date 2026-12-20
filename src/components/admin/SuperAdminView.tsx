import { useState, type FormEvent } from 'react';
import { Pencil, Plus, Trash2, Check, X, Upload, KeyRound, Copy, RefreshCw } from 'lucide-react';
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
  createId,
  deriveUsernameFromEmail,
  generateTemporaryPassword,
  hashPasswordLocal,
  sanitizeUsername,
  validateHttpsUrl,
  type ImportableUserRole,
} from '../../utils/lmsLogic';
import { SchoolLogo } from '../SchoolLogo';
import { UserImportPanel } from './UserImportPanel';

interface SuperAdminViewProps {
  activeTab: string;
  state: LMSState;
  onUpdateState: (updater: (prev: LMSState) => LMSState) => void;
  onNotify: (message: string, variant?: 'success' | 'error' | 'info') => void;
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
  state,
  onUpdateState,
  onNotify,
}: SuperAdminViewProps) {
  // === Config state ===
  const [configDraft, setConfigDraft] = useState<SchoolConfig>(state.config);
  const [logoError, setLogoError] = useState('');

  const handleSaveConfig = (e: FormEvent) => {
    e.preventDefault();
    if (!configDraft.schoolName.trim()) {
      onNotify('Nama sekolah tidak boleh kosong.', 'error');
      return;
    }
    const logoCheck = validateHttpsUrl(configDraft.schoolLogoUrl ?? '', { required: false });
    if (!logoCheck.valid) {
      setLogoError(logoCheck.error ?? 'URL logo tidak valid.');
      onNotify('Periksa kembali tautan logo sekolah (wajib https://).', 'error');
      return;
    }
    setLogoError('');
    const minScore = Math.max(0, Math.min(100, Number(configDraft.minQuizScore) || 0));
    onUpdateState((prev) => ({
      ...prev,
      config: {
        ...configDraft,
        schoolName: configDraft.schoolName.trim(),
        schoolLogoUrl: logoCheck.normalized,
        npsn: configDraft.npsn.trim(),
        academicYear: configDraft.academicYear.trim(),
        minQuizScore: minScore,
      },
    }));
    onNotify('Konfigurasi sekolah dan logo berhasil disimpan.');
  };

  // === Users CRUD state ===
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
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
    roleLabel: string;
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
  });
  const [userError, setUserError] = useState('');

  const handleStartEditUser = (user: UserAccount) => {
    setEditingUserId(user.id);
    setCreatedCredential(null);
    setUserForm({
      name: user.name,
      email: user.email,
      username: user.username ?? deriveUsernameFromEmail(user.email),
      password: '',
      role: user.role,
      identifier: user.identifier,
      classId: user.classId ?? state.classes[0]?.id ?? '',
      linkedStudentIds: user.linkedStudentIds ?? [],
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
      setUserError('Nama lengkap, email, dan NIP/NISN/ID wajib diisi.');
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
      setUserError(`ID / NIP / NISN "${identifier}" sudah terdaftar pada akun lain.`);
      return;
    }

    if (editingUserId) {
      onUpdateState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === editingUserId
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
      }));
      if (rawPassword) {
        setCreatedCredential({
          name,
          username,
          email,
          identifier,
          password: rawPassword,
          roleLabel: ROLE_LABELS[userForm.role],
        });
      }
      onNotify(`Akun ${name} (@${username}) diperbarui.`);
    } else {
      const newUser: UserAccount = {
        id: createId('usr'),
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
      }));
      setCreatedCredential({
        name,
        username,
        email,
        identifier,
        password: rawPassword,
        roleLabel: ROLE_LABELS[userForm.role],
      });
      onNotify(`Akun ${ROLE_LABELS[userForm.role]} baru (${name} · @${username}) ditambahkan.`);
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
    }));
    onNotify(`Akun ${user.name} dihapus.`);
  };

  // === Classes & Subjects CRUD state ===
  const [classForm, setClassForm] = useState({ name: '', gradeLevel: '8', homeroomTeacherId: '' });
  const [subjectForm, setSubjectForm] = useState({ code: '', name: '', description: '' });
  const [assignmentForm, setAssignmentForm] = useState({
    teacherId: state.users.find((u) => u.role === 'guru')?.id ?? '',
    subjectId: state.subjects[0]?.id ?? '',
    classId: state.classes[0]?.id ?? '',
  });

  const handleAddClass = (e: FormEvent) => {
    e.preventDefault();
    if (!classForm.name.trim()) {
      onNotify('Nama kelas wajib diisi.', 'error');
      return;
    }
    const newClass: SchoolClass = {
      id: createId('cls'),
      name: classForm.name.trim(),
      gradeLevel: classForm.gradeLevel.trim() || '8',
      homeroomTeacherId: classForm.homeroomTeacherId || undefined,
    };
    onUpdateState((prev) => ({ ...prev, classes: [...prev.classes, newClass] }));
    setClassForm({ name: '', gradeLevel: '8', homeroomTeacherId: '' });
    onNotify(`Kelas ${newClass.name} berhasil ditambahkan.`);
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

  const teachers = state.users.filter((u) => u.role === 'guru');
  const students = state.users.filter((u) => u.role === 'siswa');
  const parents = state.users.filter((u) => u.role === 'orang_tua');
  const filteredUsers =
    roleFilter === 'all' ? state.users : state.users.filter((u) => u.role === roleFilter);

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
                    placeholder="https://sekolah.sch.id/assets/logo.png"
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
              ) : (
                <p className="mt-1.5 text-xs text-slate-500">
                  Gunakan tautan gambar langsung (PNG/JPG/SVG berawalan https://). Logo tampil resmi di halaman login, sidebar, dan cetak laporan.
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
            <span>{showImportPanel ? 'Tutup Import Akun' : 'Import Akun (CSV)'}</span>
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
                NIP / NISN / ID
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
                            {cls?.name ?? '—'} · NISN {student.identifier}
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
                Username: <code className="font-mono font-semibold text-slate-900 select-all">{createdCredential.username}</code>
                {' · '}
                Password: <code className="font-mono font-semibold text-slate-900 select-all">{createdCredential.password}</code>
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  handleCopyPassword(
                    `Username: ${createdCredential.username}\nPassword: ${createdCredential.password}`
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

        {/* Filter & tabel akun */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
            {(['all', ...MANAGEABLE_ROLES] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRoleFilter(r)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  roleFilter === r
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {r === 'all' ? `Semua (${state.users.length})` : ROLE_LABELS[r]}
              </button>
            ))}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-sm text-left min-w-[680px]">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-4 py-3">Nama & Email</th>
                  <th className="px-4 py-3">Peran</th>
                  <th className="px-4 py-3">ID / NIP / NISN</th>
                  <th className="px-4 py-3">Kelas / Relasi Anak</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map((user) => {
                  const cls = state.classes.find((c) => c.id === user.classId);
                  const linkedChildren =
                    user.role === 'orang_tua'
                      ? (user.linkedStudentIds ?? [])
                          .map((sid) => students.find((s) => s.id === sid)?.name)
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
                          ) : (
                            <span className="text-xs text-slate-400">Belum tertaut</span>
                          )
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
                })}
              </tbody>
            </table>
          </div>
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
                    <span className="font-mono">
                      @{resetTargetUser.username ?? deriveUsernameFromEmail(resetTargetUser.email)}
                    </span>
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
    return (
      <div className="space-y-8">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Kelas, Mata Pelajaran & Penugasan Guru
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Kelola rombongan belajar, daftar mata pelajaran, dan distribusi guru pengampu.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Kelas */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Daftar Kelas</h2>
            <form onSubmit={handleAddClass} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={classForm.name}
                onChange={(e) => setClassForm({ ...classForm, name: e.target.value })}
                placeholder="Nama kelas (cth: VIII-C)"
                aria-label="Nama kelas"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
              />
              <select
                value={classForm.homeroomTeacherId}
                onChange={(e) => setClassForm({ ...classForm, homeroomTeacherId: e.target.value })}
                aria-label="Wali kelas"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
              >
                <option value="">Wali kelas (opsional)</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
              <button
                type="submit"
                className="rounded-lg bg-[#0F766E] px-3 py-2 text-sm font-medium text-white hover:bg-[#115E59] cursor-pointer whitespace-nowrap"
              >
                Tambah Kelas
              </button>
            </form>

            <ul className="divide-y divide-slate-100 border-t border-slate-100">
              {state.classes.map((cls) => {
                const homeroom = teachers.find((t) => t.id === cls.homeroomTeacherId);
                const studentCount = students.filter((s) => s.classId === cls.id).length;
                return (
                  <li key={cls.id} className="py-3 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-slate-900">Kelas {cls.name}</p>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {studentCount} siswa · Wali: {homeroom?.name ?? 'Belum ditentukan'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteClass(cls)}
                      aria-label={`Hapus kelas ${cls.name}`}
                      className="p-1.5 rounded-md text-slate-400 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          {/* Mata Pelajaran */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Mata Pelajaran</h2>
            <form onSubmit={handleAddSubject} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={subjectForm.code}
                onChange={(e) => setSubjectForm({ ...subjectForm, code: e.target.value })}
                placeholder="Kode (cth: IPS-8)"
                aria-label="Kode mata pelajaran"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-teal-700 focus:outline-none"
              />
              <input
                type="text"
                value={subjectForm.name}
                onChange={(e) => setSubjectForm({ ...subjectForm, name: e.target.value })}
                placeholder="Nama mapel"
                aria-label="Nama mata pelajaran"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-[#0F766E] px-3 py-2 text-sm font-medium text-white hover:bg-[#115E59] cursor-pointer whitespace-nowrap"
              >
                Tambah Mapel
              </button>
            </form>

            <ul className="divide-y divide-slate-100 border-t border-slate-100">
              {state.subjects.map((sub) => (
                <li key={sub.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900">
                      {sub.name}{' '}
                      <span className="font-mono text-xs font-normal text-slate-500">
                        · {sub.code}
                      </span>
                    </p>
                    {sub.description && (
                      <p className="text-xs text-slate-500 truncate">{sub.description}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteSubject(sub)}
                    aria-label={`Hapus mata pelajaran ${sub.name}`}
                    className="p-1.5 rounded-md text-slate-400 hover:bg-red-50 hover:text-red-700 cursor-pointer shrink-0"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>

        {/* Penugasan Guru */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Penugasan Guru ke Mata Pelajaran & Kelas</h2>
          <form onSubmit={handleAddAssignment} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select
              value={assignmentForm.teacherId}
              onChange={(e) => setAssignmentForm({ ...assignmentForm, teacherId: e.target.value })}
              aria-label="Pilih guru"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
            >
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
            <select
              value={assignmentForm.subjectId}
              onChange={(e) => setAssignmentForm({ ...assignmentForm, subjectId: e.target.value })}
              aria-label="Pilih mata pelajaran"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
            >
              {state.subjects.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            <select
              value={assignmentForm.classId}
              onChange={(e) => setAssignmentForm({ ...assignmentForm, classId: e.target.value })}
              aria-label="Pilih kelas"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
            >
              {state.classes.map((c) => (
                <option key={c.id} value={c.id}>Kelas {c.name}</option>
              ))}
            </select>
            <button
              type="submit"
              className="rounded-lg bg-[#0F766E] px-4 py-2 text-sm font-medium text-white hover:bg-[#115E59] cursor-pointer whitespace-nowrap"
            >
              Tetapkan Guru
            </button>
          </form>

          <div className="overflow-x-auto border-t border-slate-100">
            <table className="w-full text-sm text-left min-w-[560px]">
              <thead className="text-xs font-medium text-slate-500 border-b border-slate-100">
                <tr>
                  <th className="py-2.5 pr-4">Guru Pengampu</th>
                  <th className="py-2.5 pr-4">Mata Pelajaran</th>
                  <th className="py-2.5 pr-4">Kelas</th>
                  <th className="py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.teacherAssignments.map((ta) => {
                  const teacher = teachers.find((t) => t.id === ta.teacherId);
                  const subject = state.subjects.find((s) => s.id === ta.subjectId);
                  const cls = state.classes.find((c) => c.id === ta.classId);
                  return (
                    <tr key={ta.id}>
                      <td className="py-2.5 pr-4 font-medium text-slate-900">{teacher?.name ?? '—'}</td>
                      <td className="py-2.5 pr-4 text-slate-700">{subject?.name ?? '—'}</td>
                      <td className="py-2.5 pr-4 text-slate-700">Kelas {cls?.name ?? '—'}</td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateState((prev) => ({
                              ...prev,
                              teacherAssignments: prev.teacherAssignments.filter((x) => x.id !== ta.id),
                            }));
                            onNotify('Penugasan guru dihapus.');
                          }}
                          className="text-xs font-medium text-red-700 hover:underline cursor-pointer"
                        >
                          Hapus
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    );
  }

  // === Tab: relations (Pemetaan Orang Tua - Siswa) ===
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Pemetaan Relasi Orang Tua & Siswa
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Tentukan siswa (anak) mana saja yang dapat dipantau oleh setiap akun Orang Tua.
        </p>
      </div>

      <div className="space-y-4">
        {parents.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            Belum ada akun Orang Tua terdaftar. Tambahkan terlebih dahulu di menu Manajemen Akun.
          </div>
        ) : (
          parents.map((parent) => {
            const linkedIds = parent.linkedStudentIds ?? [];
            return (
              <section key={parent.id} className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">{parent.name}</h2>
                    <p className="text-xs text-slate-500">
                      {parent.email} · {linkedIds.length} anak tertaut
                    </p>
                  </div>
                </div>

                <div className="pt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {students.map((student) => {
                    const cls = state.classes.find((c) => c.id === student.classId);
                    const checked = linkedIds.includes(student.id);
                    return (
                      <label
                        key={student.id}
                        className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-3 cursor-pointer transition-colors ${
                          checked
                            ? 'border-teal-600 bg-teal-50/50'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleParentStudentLink(parent.id, student.id)}
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-teal-700"
                        />
                        <span className="min-w-0">
                          <span className="block text-sm font-medium text-slate-900 truncate">
                            {student.name}
                          </span>
                          <span className="block text-xs text-slate-500 tabular-nums">
                            Kelas {cls?.name ?? '—'} · NISN {student.identifier}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}
