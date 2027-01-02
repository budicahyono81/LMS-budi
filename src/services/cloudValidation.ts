import type { LMSState, UserAccount } from '../types/lms';
import { normalizeSessionPolicy } from '../utils/lmsLogic';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'budicahyono81@guru.smp.belajar.id';

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_ROLES = new Set(['super_admin', 'kepala_sekolah', 'guru', 'siswa', 'orang_tua']);
const VALID_CAL_CATEGORIES = new Set([
  'national_holiday',
  'holiday',
  'exam',
  'school_event',
  'academic',
]);

export interface CloudValidationIssue {
  collection: string;
  docId: string;
  field: string;
  message: string;
}

export interface ParsedCloudError {
  code: string;
  path: string | null;
  userMessage: string;
  raw: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Menghapus properti bernilai undefined secara rekursif karena Firestore menolak undefined.
 * Nilai non-plain object seperti FieldValue (serverTimestamp) tetap dipertahankan utuh.
 */
export function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as T;
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

export function sanitizeMemberDoc(user: UserAccount): Record<string, unknown> {
  return stripUndefined({
    id: user.id,
    ...(user.id.startsWith('usr-') ? {} : { uid: user.id }),
    name: user.name.trim().slice(0, 160),
    email: user.email.trim().toLowerCase().slice(0, 180),
    username: typeof user.username === 'string' ? user.username.trim().slice(0, 120) : undefined,
    role: user.role,
    identifier: user.identifier.trim().slice(0, 64),
    classId: user.classId,
    linkedStudentIds: (user.linkedStudentIds ?? []).slice(0, 10),
    active: user.active !== false,
  });
}

/**
 * Menghasilkan kunci dokumen Firestore deterministik yang selalu memenuhi ^[a-zA-Z0-9_-]{1,128}$
 * untuk memetakan email terverifikasi ke peran dan relasi akun di /memberRoles/{emailKey}.
 */
export function encodeEmailKey(email: string): string {
  const normalized = email.trim().toLowerCase();
  const bytes = new TextEncoder().encode(normalized);
  let hex = '';
  for (const b of bytes) {
    hex += b.toString(16).padStart(2, '0');
  }
  if (hex.length <= 120) {
    return `em_${hex}`;
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (const b of bytes) {
    h1 ^= b;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 = (Math.imul(h2, 31) + b) >>> 0;
  }
  return `emh_${h1.toString(16).padStart(8, '0')}_${h2.toString(16).padStart(8, '0')}_${hex.slice(0, 64)}`;
}

export function buildMemberRoleIndexDoc(user: UserAccount): Record<string, unknown> {
  return {
    email: user.email.trim().toLowerCase().slice(0, 180),
    memberId: user.id,
    role: user.role,
    linkedStudentIds: user.role === 'orang_tua' ? (user.linkedStudentIds ?? []).slice(0, 10) : [],
  };
}

function isValidId(value: unknown): value is string {
  return typeof value === 'string' && VALID_ID_RE.test(value);
}

/**
 * Memvalidasi state LMS lokal terhadap batasan aturan keamanan Cloud Firestore
 * sebelum batch diunggah, sehingga error data dapat diketahui secara spesifik.
 */
export function validateStateForCloud(state: LMSState): CloudValidationIssue[] {
  const issues: CloudValidationIssue[] = [];
  const push = (collection: string, docId: string, field: string, message: string) => {
    issues.push({ collection, docId, field, message });
  };

  // Config / school doc
  const cfg = state.config;
  if (!cfg.schoolName || cfg.schoolName.trim().length < 1 || cfg.schoolName.trim().length > 160) {
    push('schools', 'config', 'schoolName', 'Nama sekolah wajib 1–160 karakter.');
  }
  if ((cfg.schoolLogoUrl ?? '').length > 600) {
    push('schools', 'config', 'schoolLogoUrl', 'URL logo sekolah maksimal 600 karakter (gunakan tautan https://, bukan gambar base64).');
  }
  if ((cfg.npsn ?? '').length > 40) {
    push('schools', 'config', 'npsn', 'NPSN maksimal 40 karakter.');
  }
  if (!cfg.academicYear || cfg.academicYear.trim().length < 4 || cfg.academicYear.trim().length > 30) {
    push('schools', 'config', 'academicYear', 'Tahun ajaran wajib 4–30 karakter.');
  }
  const policy = normalizeSessionPolicy(cfg.sessionPolicy);
  if (
    policy.studentParentMaxDays < 1 ||
    policy.studentParentMaxDays > 30 ||
    policy.staffMaxHours < 1 ||
    policy.staffMaxHours > 72 ||
    policy.staffIdleMinutes < 0 ||
    policy.staffIdleMinutes > 480
  ) {
    push('schools', 'config', 'sessionPolicy', 'Nilai batas waktu sesi berada di luar rentang yang diizinkan.');
  }

  for (const u of state.users) {
    if (!isValidId(u.id)) {
      push('members', u.id || '(kosong)', 'id', 'ID akun hanya boleh berisi huruf, angka, "_" atau "-".');
    }
    if (!u.name || u.name.trim().length < 1 || u.name.trim().length > 160) {
      push('members', u.id, 'name', 'Nama akun wajib 1–160 karakter.');
    }
    if (!u.email || u.email.trim().length < 3 || u.email.trim().length > 180) {
      push('members', u.id, 'email', 'Email akun wajib 3–180 karakter.');
    }
    if (!VALID_ROLES.has(u.role)) {
      push('members', u.id, 'role', `Peran "${u.role}" tidak valid.`);
    }
    if (!u.identifier || u.identifier.trim().length < 1 || u.identifier.trim().length > 64) {
      push('members', u.id, 'identifier', 'NIP/NIS/ID akun wajib 1–64 karakter.');
    }
    if ((u.linkedStudentIds?.length ?? 0) > 10) {
      push('members', u.id, 'linkedStudentIds', 'Maksimal 10 anak terhubung per akun orang tua.');
    }
  }

  for (const c of state.classes) {
    if (!isValidId(c.id)) push('classes', c.id, 'id', 'ID kelas tidak valid.');
    if (!c.name || c.name.length > 80) push('classes', c.id, 'name', 'Nama kelas wajib 1–80 karakter.');
    if (!c.gradeLevel || c.gradeLevel.length > 16) {
      push('classes', c.id, 'gradeLevel', 'Tingkat kelas wajib 1–16 karakter.');
    }
  }

  for (const s of state.subjects) {
    if (!isValidId(s.id)) push('subjects', s.id, 'id', 'ID mapel tidak valid.');
    if (!s.code || s.code.length > 32) push('subjects', s.id, 'code', 'Kode mapel wajib 1–32 karakter.');
    if (!s.name || s.name.length > 120) push('subjects', s.id, 'name', 'Nama mapel wajib 1–120 karakter.');
    if ((s.description ?? '').length > 600) {
      push('subjects', s.id, 'description', 'Deskripsi mapel maksimal 600 karakter.');
    }
  }

  for (const ta of state.teacherAssignments) {
    if (!isValidId(ta.id) || !isValidId(ta.teacherId) || !isValidId(ta.subjectId) || !isValidId(ta.classId)) {
      push('teacherAssignments', ta.id, 'id', 'ID penugasan guru/mapel/kelas tidak valid.');
    }
  }

  for (const m of state.meetings) {
    if (!isValidId(m.id) || !isValidId(m.subjectId) || !isValidId(m.classId)) {
      push('meetings', m.id, 'id', 'ID pertemuan/mapel/kelas tidak valid.');
    }
    if (!m.title || m.title.length > 200) {
      push('meetings', m.id, 'title', 'Judul pertemuan wajib 1–200 karakter.');
    }
    if ((m.summary ?? '').length > 1000) {
      push('meetings', m.id, 'summary', 'Ringkasan pertemuan maksimal 1000 karakter.');
    }
    if ((m.scheduledDate ?? '').length > 20) {
      push('meetings', m.id, 'scheduledDate', 'Tanggal pertemuan maksimal 20 karakter.');
    }
  }

  for (const a of state.announcements ?? []) {
    if (!isValidId(a.id) || !isValidId(a.authorId)) {
      push('announcements', a.id, 'id', 'ID pengumuman atau penulis tidak valid.');
    }
    if (!a.title || a.title.length > 200) {
      push('announcements', a.id, 'title', 'Judul pengumuman wajib 1–200 karakter.');
    }
    if (!a.content || a.content.length > 4000) {
      push('announcements', a.id, 'content', 'Isi pengumuman wajib 1–4000 karakter.');
    }
    if ((a.createdAt ?? '').length > 40) {
      push('announcements', a.id, 'createdAt', 'Format waktu createdAt maksimal 40 karakter.');
    }
  }

  for (const ev of state.calendarEvents ?? []) {
    if (!isValidId(ev.id)) push('calendarEvents', ev.id, 'id', 'ID agenda kalender tidak valid.');
    if (!ev.title || ev.title.length > 200) {
      push('calendarEvents', ev.id, 'title', 'Judul agenda wajib 1–200 karakter.');
    }
    if ((ev.description ?? '').length > 1000) {
      push('calendarEvents', ev.id, 'description', 'Deskripsi agenda maksimal 1000 karakter.');
    }
    if (!ISO_DATE_RE.test(ev.startDate)) {
      push('calendarEvents', ev.id, 'startDate', `Format tanggal mulai "${ev.startDate}" harus YYYY-MM-DD.`);
    }
    if (!ISO_DATE_RE.test(ev.endDate)) {
      push('calendarEvents', ev.id, 'endDate', `Format tanggal selesai "${ev.endDate}" harus YYYY-MM-DD.`);
    }
    if (!VALID_CAL_CATEGORIES.has(ev.category)) {
      push('calendarEvents', ev.id, 'category', `Kategori agenda "${ev.category}" tidak valid.`);
    }
    if ((ev.createdAt ?? '').length > 40) {
      push('calendarEvents', ev.id, 'createdAt', 'Format waktu createdAt maksimal 40 karakter.');
    }
  }

  for (const t of state.discussionThreads ?? []) {
    if (!isValidId(t.id) || !isValidId(t.subjectId) || !isValidId(t.classId) || !isValidId(t.teacherId)) {
      push('discussionThreads', t.id, 'id', 'ID topik diskusi tidak valid.');
    }
    if (!t.question || t.question.length > 2000) {
      push('discussionThreads', t.id, 'question', 'Pertanyaan diskusi wajib 1–2000 karakter.');
    }
    if ((t.promptImageUrl ?? '').length > 600) {
      push('discussionThreads', t.id, 'promptImageUrl', 'URL gambar pemantik diskusi maksimal 600 karakter.');
    }
    if ((t.referenceUrl ?? '').length > 600) {
      push('discussionThreads', t.id, 'referenceUrl', 'URL referensi diskusi maksimal 600 karakter.');
    }
    if ((t.createdAt ?? '').length > 40) {
      push('discussionThreads', t.id, 'createdAt', 'Format waktu createdAt maksimal 40 karakter.');
    }
  }

  return issues;
}

/**
 * Mengurai error Firestore (termasuk JSON FirestoreErrorInfo dari handleFirestoreError)
 * menjadi pesan Bahasa Indonesia yang jelas dengan kode error dan koleksi yang bermasalah.
 */
export function parseCloudErrorMessage(
  error: unknown,
  fallbackAction = 'menyinkronkan data ke cloud'
): ParsedCloudError {
  const directCode =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const directMessage =
    error && typeof error === 'object' && 'message' in error
      ? String((error as { message?: unknown }).message ?? '')
      : '';
  const raw = error instanceof Error ? error.message : directMessage || String(error);
  let code = directCode;
  let path: string | null = null;
  let innerMsg = raw;
  let authEmail: string | null = null;

  try {
    const parsed = JSON.parse(raw) as {
      error?: string;
      code?: string;
      path?: string | null;
      authInfo?: { email?: string | null };
    };
    if (parsed && typeof parsed === 'object' && typeof parsed.error === 'string') {
      innerMsg = parsed.error;
      code = typeof parsed.code === 'string' ? parsed.code : '';
      path = typeof parsed.path === 'string' ? parsed.path : null;
      authEmail =
        parsed.authInfo && typeof parsed.authInfo.email === 'string'
          ? parsed.authInfo.email
          : null;
    }
  } catch {
    // raw bukan JSON FirestoreErrorInfo
  }

  if (!code) {
    const match = innerMsg.match(
      /\b(permission-denied|invalid-argument|failed-precondition|not-found|unavailable|deadline-exceeded|resource-exhausted|unauthenticated|already-exists|auth\/unauthorized-domain)\b/i
    );
    if (match) code = match[1].toLowerCase();
  }

  const locationHint = path ? ` (koleksi: ${path})` : '';

  if (innerMsg.includes('Quota exceeded') || code === 'resource-exhausted') {
    return {
      code: code || 'resource-exhausted',
      path,
      raw,
      userMessage: `Kuota harian basis data cloud tercapai${locationHint}. Coba kembali besok.`,
    };
  }

  if (code === 'auth/unauthorized-domain') {
    return {
      code,
      path,
      raw,
      userMessage:
        'Domain aplikasi ini belum didaftarkan di Firebase Console → Authentication → Settings → Authorized domains.',
    };
  }

  if (code === 'permission-denied' || innerMsg.includes('Missing or insufficient permissions')) {
    const isAdminEmailMismatch =
      authEmail && authEmail.toLowerCase() !== BOOTSTRAPPED_ADMIN_EMAIL;
    const hint = isAdminEmailMismatch
      ? ` Akun Google aktif (${authEmail}) bukan admin utama (${BOOTSTRAPPED_ADMIN_EMAIL}). Masuk dengan akun admin utama atau daftarkan UID Anda ke koleksi /admins di Firestore.`
      : ' Pastikan masuk dengan Akun Google terverifikasi yang memiliki hak Super Admin dan aturan firestore.rules sudah ter-deploy.';
    return {
      code: code || 'permission-denied',
      path,
      raw,
      userMessage: `Akses ditolak [permission-denied]${locationHint}.${hint}`,
    };
  }

  if (code === 'unauthenticated') {
    return {
      code,
      path,
      raw,
      userMessage: `Sesi login Google belum aktif [unauthenticated]${locationHint}. Keluar lalu masuk ulang dengan Akun Google.`,
    };
  }

  if (code === 'unavailable' || innerMsg.includes('client is offline')) {
    return {
      code: code || 'unavailable',
      path,
      raw,
      userMessage: `Tidak dapat terhubung ke server Firebase [unavailable]${locationHint}. Periksa koneksi internet dan pastikan Firestore sudah dibuat.`,
    };
  }

  if (code === 'failed-precondition') {
    return {
      code,
      path,
      raw,
      userMessage: `Konfigurasi Firestore belum siap [failed-precondition]${locationHint}. Pastikan Database ID cocok dengan firebase-applet-config.json.`,
    };
  }

  if (code === 'invalid-argument') {
    return {
      code,
      path,
      raw,
      userMessage: `Format data ditolak Firestore [invalid-argument]${locationHint}: ${innerMsg}`,
    };
  }

  if (innerMsg.includes('Validasi data gagal')) {
    return {
      code: 'validation-error',
      path,
      raw,
      userMessage: innerMsg,
    };
  }

  return {
    code: code || 'unknown',
    path,
    raw,
    userMessage: `Gagal ${fallbackAction} [${code || 'error'}]${locationHint}: ${innerMsg}`,
  };
}
