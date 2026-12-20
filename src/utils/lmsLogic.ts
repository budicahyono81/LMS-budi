import type {
  ActivityKey,
  LMSState,
  LinkBadgeInfo,
  MaterialItem,
  Meeting,
  QuizAttempt,
  QuizQuestion,
  SchoolClass,
  StudentMeetingProgress,
  UserAccount,
  UserRole,
} from '../types/lms';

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
  discussion: 'Diskusi (Live Meet)',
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

/**
 * Hitung progres & status kunci berjenjang (Sequential Locking) untuk seluruh pertemuan
 * pada satu mata pelajaran dan kelas bagi seorang siswa.
 */
export function computeSubjectMeetingProgress(
  state: LMSState,
  studentId: string,
  subjectId: string,
  classId: string
): StudentMeetingProgress[] {
  const meetings = state.meetings
    .filter((m) => m.subjectId === subjectId && m.classId === classId && m.active)
    .sort((a, b) => a.orderNumber - b.orderNumber);

  const results: StudentMeetingProgress[] = [];

  for (let i = 0; i < meetings.length; i++) {
    const meeting = meetings[i];
    const hasAttendance = state.attendanceRecords.some(
      (r) => r.meetingId === meeting.id && r.studentId === studentId
    );
    const hasMaterial = state.materialCompletions.some(
      (r) => r.meetingId === meeting.id && r.studentId === studentId
    );
    const hasAssignment = state.assignmentSubmissions.some(
      (r) => r.meetingId === meeting.id && r.studentId === studentId
    );
    const meetingMinScore = getMeetingMinQuizScore(meeting, state.config.minQuizScore);
    const quizAttempt = state.quizAttempts.find(
      (r) => r.meetingId === meeting.id && r.studentId === studentId
    );
    const quizState = getQuizVerificationState(quizAttempt, meetingMinScore);
    const hasQuiz = quizState === 'passed';
    const hasDiscussion = state.discussionParticipations.some(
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
        if (quizState === 'pending') return 'Kuis (Menunggu verifikasi guru)';
        if (quizState === 'remedial') return 'Kuis (Perlu remidi)';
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
 * Hitung skor kuis pilihan ganda berbasis teks (JSON).
 */
export function calculateQuizScore(
  questions: QuizQuestion[],
  selectedAnswers: number[],
  minQuizScore: number
): { score: number; correctCount: number; total: number; passed: boolean } {
  const total = questions.length;
  if (total === 0) {
    return { score: 0, correctCount: 0, total: 0, passed: false };
  }
  let correctCount = 0;
  for (let i = 0; i < total; i++) {
    if (selectedAnswers[i] === questions[i].correctIndex) {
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
 * Validasi dan parsing JSON pertanyaan kuis berbasis teks (tanpa upload gambar).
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
      if (
        !item ||
        typeof item.question !== 'string' ||
        !item.question.trim() ||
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
        id: typeof item.id === 'string' && item.id.trim() ? item.id : `q-${i + 1}`,
        question: item.question.trim(),
        options: [
          item.options[0].trim(),
          item.options[1].trim(),
          item.options[2].trim(),
          item.options[3].trim(),
        ],
        correctIndex: item.correctIndex,
      });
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
    { ok: Boolean(meeting.discussion.meetUrl.trim()), label: 'Diskusi' },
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
    return { ok: false, error: 'Masukkan username, email, atau NIP/NISN Anda.' };
  }
  if (!password) {
    return { ok: false, error: 'Masukkan kata sandi akun Anda.' };
  }
  const user = users.find(
    (u) =>
      u.email.toLowerCase() === login ||
      (u.username ? u.username.toLowerCase() : deriveUsernameFromEmail(u.email)) === login ||
      u.identifier.toLowerCase() === login
  );
  if (!user) {
    return { ok: false, error: 'Username/email atau kata sandi tidak sesuai.' };
  }
  if (!user.active) {
    return {
      ok: false,
      error: 'Akun Anda sedang dinonaktifkan. Hubungi Super Admin sekolah.',
    };
  }
  const expectedHash = user.passwordHash ?? hashPasswordLocal(DEFAULT_USER_PASSWORD);
  if (hashPasswordLocal(password) !== expectedHash) {
    return { ok: false, error: 'Username/email atau kata sandi tidak sesuai.' };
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

export function buildUserImportTemplate(
  role: ImportableUserRole,
  classes: SchoolClass[]
): string {
  const sampleClass = classes[0]?.name ?? 'VIII-A';
  if (role === 'guru') {
    return [
      'nama,email,nip,password',
      'Andi Wijaya S.Pd.,andi.wijaya@guru.sch.id,198501012010011001,GuruAndi26',
      'Rina Kartika S.Pd.,rina.kartika@guru.sch.id,199004122015022003,',
    ].join('\n');
  }
  if (role === 'siswa') {
    return [
      'nama,email,nisn,kelas,password',
      `Bagas Pratama,bagas.pratama@siswa.sch.id,0094812091,${sampleClass},Bagas2026`,
      `Citra Lestari,citra.lestari@siswa.sch.id,0094812092,${sampleClass},`,
    ].join('\n');
  }
  return [
    'nama,email,id_wali,nisn_atau_email_anak,password',
    'Agus Santoso,agus.santoso@wali.sch.id,WALI-010,0094812031,WaliAgus26',
    'Sri Wahyuni,sri.wahyuni@wali.sch.id,WALI-011,0094812032|0094812045,',
  ].join('\n');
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
  const idIdx = findIdx([/^nip$/, /^nisn$/, /^id/, /id_wali/, /nomor/]);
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
      error = 'Nama, email, dan NIP/NISN/ID wajib diisi.';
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
      error = `ID/NIP/NISN "${identifier}" sudah terdaftar.`;
    } else if (seenIdentifiers.has(identifier.toLowerCase())) {
      error = `ID/NIP/NISN "${identifier}" duplikat di daftar import.`;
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
