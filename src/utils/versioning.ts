import { buildNationalHolidayEvents } from '../data/indonesiaHolidays';
import type {
  Announcement,
  AppliedPatchRecord,
  CalendarEvent,
  LMSState,
  SchoolClass,
  Subject,
  SystemPatchPackage,
} from '../types/lms';

export const APP_VERSION = '1.5.0';
export const CURRENT_SCHEMA_VERSION = 4;
export const PATCH_FORMAT_ID = 'lms-sekolah-ringan-patch' as const;
export const MAX_SAFETY_SNAPSHOTS = 3;

export interface ChangelogEntry {
  version: string;
  schemaVersion: number;
  releasedAt: string;
  title: string;
  type: 'major' | 'minor' | 'patch';
  highlights: string[];
}

export const CHANGELOG_ENTRIES: ChangelogEntry[] = [
  {
    version: '1.5.0',
    schemaVersion: 4,
    releasedAt: '2026-12-28',
    title: 'Sistem Versi, Auto-Migration & Patching Data',
    type: 'minor',
    highlights: [
      'Nomor versi aplikasi dan versi skema data (v4) dengan rantai migrasi otomatis v1 → v4.',
      'Titik pemulihan otomatis (rollback hingga 3 salinan) sebelum migrasi, impor patch, atau restore backup.',
      'Paket impor & ekspor patch data (.json) untuk update libur nasional, pengumuman, atau mata pelajaran tanpa menimpa data sekolah.',
      'Riwayat pembaruan (changelog) dan catatan patch terpasang untuk memudahkan administrasi.',
    ],
  },
  {
    version: '1.4.0',
    schemaVersion: 4,
    releasedAt: '2026-12-27',
    title: 'Kalender Pendidikan & Libur Nasional SKB 3 Menteri',
    type: 'minor',
    highlights: [
      'Kalender bulanan & daftar agenda untuk seluruh peran dengan warna kategori dan pilihan warna khusus.',
      'Penandaan otomatis libur rutin Sabtu & Minggu serta peringatan bentrok hari libur.',
      'Libur nasional & cuti bersama Indonesia 2026–2027 bawaan offline sesuai SKB 3 Menteri.',
      'Pengaturan drag & drop bagi Super Admin dengan durasi agenda multi-hari tetap terjaga.',
    ],
  },
  {
    version: '1.3.0',
    schemaVersion: 3,
    releasedAt: '2026-12-25',
    title: 'Pengumuman Terarah & Kenaikan Kelas Otomatis',
    type: 'minor',
    highlights: [
      'Menu Pengumuman dengan sasaran semua sekolah, per tingkat (7/8/9), atau per kelas.',
      'Kode angkatan tetap (misal 2026-A) dan wizard Kenaikan Kelas Otomatis lintas tahun ajaran.',
    ],
  },
  {
    version: '1.2.0',
    schemaVersion: 2,
    releasedAt: '2026-12-20',
    title: 'Backup, Restore, Reset, Wali Kelas & Relasi Orang Tua',
    type: 'minor',
    highlights: [
      'Backup dan restore seluruh data LMS ke file .json serta opsi reset data dengan konfirmasi ganda.',
      'Tabel Relasi Orang Tua, tabel Penugasan Guru, dan halaman Wali Kelas dengan ringkasan progres belajar.',
    ],
  },
  {
    version: '1.1.0',
    schemaVersion: 2,
    releasedAt: '2026-12-12',
    title: 'Login Email, NIS & Impor Akun Massal Excel',
    type: 'minor',
    highlights: [
      'Penggantian label NISN menjadi NIS dan kewajiban login email bagi guru, siswa, serta orang tua.',
      'Template Excel (.xlsx) untuk impor akun massal langsung dari spreadsheet.',
    ],
  },
  {
    version: '1.0.0',
    schemaVersion: 1,
    releasedAt: '2026-12-01',
    title: 'Rilis Awal LMS Sekolah Ringan',
    type: 'major',
    highlights: [
      'Portal 5 peran (Super Admin, Kepala Sekolah, Guru, Siswa, Orang Tua) berbasis tautan hemat kuota.',
      'Alur pertemuan berjenjang (Presensi, Materi, Tugas, Kuis, Diskusi) dan rekap nilai CSV.',
    ],
  },
];

interface MigrationStep {
  fromVersion: number;
  toVersion: number;
  id: string;
  version: string;
  title: string;
  summary: string;
  apply: (state: LMSState) => LMSState;
}

function inferCohortFromClass(cls: SchoolClass, fallbackYear: number): SchoolClass {
  if (cls.cohortCode && cls.entryYear) return cls;
  const trimmedName = (cls.name || '').trim();
  const rombelMatch = trimmedName.match(/[-_\s]([A-Za-z0-9]+)$/);
  const rombel = rombelMatch ? rombelMatch[1].toUpperCase() : 'A';
  const gradeNum = Number(cls.gradeLevel);
  const offset = Number.isFinite(gradeNum) && gradeNum >= 7 && gradeNum <= 9 ? gradeNum - 7 : 0;
  const inferredEntryYear = cls.entryYear ?? fallbackYear - offset;
  return {
    ...cls,
    entryYear: inferredEntryYear,
    cohortCode: cls.cohortCode || `${inferredEntryYear}-${rombel}`,
    isGraduated: Boolean(cls.isGraduated),
  };
}

function extractBaseAcademicYear(academicYear: string): number {
  const match = (academicYear || '').match(/(20\d{2})/);
  return match ? Number(match[1]) : 2026;
}

const MIGRATION_STEPS: MigrationStep[] = [
  {
    fromVersion: 1,
    toVersion: 2,
    id: 'mig-v1-to-v2',
    version: '1.2.0',
    title: 'Migrasi Logo Sekolah & Forum Diskusi',
    summary: 'Menambahkan kolom logo sekolah, status aktif akun, serta ruang penyimpanan diskusi terstruktur.',
    apply: (state) => ({
      ...state,
      config: {
        ...state.config,
        schoolLogoUrl: state.config.schoolLogoUrl ?? '',
      },
      users: state.users.map((u) => ({
        ...u,
        active: u.active !== false,
      })),
      discussionThreads: Array.isArray(state.discussionThreads) ? state.discussionThreads : [],
      schemaVersion: 2,
    }),
  },
  {
    fromVersion: 2,
    toVersion: 3,
    id: 'mig-v2-to-v3',
    version: '1.3.0',
    title: 'Migrasi Pengumuman & Kode Angkatan Kelas',
    summary: 'Menambahkan daftar pengumuman sekolah dan melengkapi kode angkatan (misal 2026-A) pada kelas lama tanpa mengubah nama kelas.',
    apply: (state) => {
      const baseYear = extractBaseAcademicYear(state.config.academicYear);
      return {
        ...state,
        classes: state.classes.map((c) => inferCohortFromClass(c, baseYear)),
        announcements: Array.isArray(state.announcements) ? state.announcements : [],
        schemaVersion: 3,
      };
    },
  },
  {
    fromVersion: 3,
    toVersion: 4,
    id: 'mig-v3-to-v4',
    version: '1.5.0',
    title: 'Migrasi Kalender Pendidikan & Metadata Versi',
    summary: 'Menyiapkan struktur agenda kalender pendidikan serta pencatatan riwayat patch dan nomor versi sistem.',
    apply: (state) => ({
      ...state,
      calendarEvents: Array.isArray(state.calendarEvents) ? state.calendarEvents : [],
      appliedPatches: Array.isArray(state.appliedPatches) ? state.appliedPatches : [],
      schemaVersion: CURRENT_SCHEMA_VERSION,
      appVersion: APP_VERSION,
    }),
  },
];

/**
 * Mendeteksi versi skema data secara aman termasuk untuk data lama yang belum menyimpan field schemaVersion.
 */
export function detectSchemaVersion(raw: Partial<LMSState> | null | undefined): number {
  if (!raw || typeof raw !== 'object') return 1;
  if (typeof raw.schemaVersion === 'number' && Number.isFinite(raw.schemaVersion)) {
    return Math.max(1, Math.floor(raw.schemaVersion));
  }
  if (Array.isArray(raw.calendarEvents)) return 4;
  if (Array.isArray(raw.announcements)) return 3;
  if (Array.isArray(raw.discussionThreads)) return 2;
  return 1;
}

export interface MigrationResult {
  state: LMSState;
  fromVersion: number;
  toVersion: number;
  appliedMigrations: AppliedPatchRecord[];
  changed: boolean;
}

/**
 * Menjalankan rantai migrasi otomatis secara berurutan dari versi lama menuju CURRENT_SCHEMA_VERSION.
 * Seluruh migrasi bersifat non-destruktif dan idempoten.
 */
export function migrateLMSState(
  rawState: LMSState,
  options?: { nowIso?: string }
): MigrationResult {
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const explicitVersion =
    typeof rawState.schemaVersion === 'number' && Number.isFinite(rawState.schemaVersion)
      ? Math.max(1, Math.floor(rawState.schemaVersion))
      : null;
  const fromVersion = explicitVersion ?? detectSchemaVersion(rawState);

  let current: LMSState = {
    ...rawState,
    appliedPatches: Array.isArray(rawState.appliedPatches) ? [...rawState.appliedPatches] : [],
  };

  const appliedMigrations: AppliedPatchRecord[] = [];
  let versionCursor = fromVersion;

  for (const step of MIGRATION_STEPS) {
    if (versionCursor < step.toVersion) {
      current = step.apply(current);
      const alreadyRecorded = (current.appliedPatches ?? []).some((p) => p.id === step.id);
      const record: AppliedPatchRecord = {
        id: step.id,
        version: step.version,
        title: step.title,
        summary: step.summary,
        type: 'migration',
        appliedAt: nowIso,
      };
      if (!alreadyRecorded) {
        current = {
          ...current,
          appliedPatches: [...(current.appliedPatches ?? []), record],
        };
      }
      appliedMigrations.push(record);
      versionCursor = step.toVersion;
    }
  }

  // Pastikan metadata versi selalu lengkap pada data baru maupun data lama
  const needsStamp =
    current.schemaVersion !== CURRENT_SCHEMA_VERSION ||
    current.appVersion !== APP_VERSION ||
    !Array.isArray(current.discussionThreads) ||
    !Array.isArray(current.announcements) ||
    !Array.isArray(current.calendarEvents) ||
    !Array.isArray(current.appliedPatches);

  if (needsStamp) {
    current = {
      ...current,
      discussionThreads: Array.isArray(current.discussionThreads) ? current.discussionThreads : [],
      announcements: Array.isArray(current.announcements) ? current.announcements : [],
      calendarEvents: Array.isArray(current.calendarEvents) ? current.calendarEvents : [],
      appliedPatches: Array.isArray(current.appliedPatches) ? current.appliedPatches : [],
      schemaVersion: CURRENT_SCHEMA_VERSION,
      appVersion: APP_VERSION,
    };
  }

  return {
    state: current,
    fromVersion,
    toVersion: CURRENT_SCHEMA_VERSION,
    appliedMigrations,
    changed: appliedMigrations.length > 0 || explicitVersion === null || needsStamp,
  };
}

export function buildPatchFilename(patch: SystemPatchPackage): string {
  const slug = (patch.patchId || patch.title || 'patch')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `patch-lms-${slug || 'update'}.json`;
}

export function buildBuiltInHolidayPatchPackage(
  years: number[] = [2026, 2027]
): SystemPatchPackage {
  const sortedYears = [...years].sort((a, b) => a - b);
  const labelYears =
    sortedYears.length > 1
      ? `${sortedYears[0]}-${sortedYears[sortedYears.length - 1]}`
      : String(sortedYears[0] ?? 2026);
  return {
    format: PATCH_FORMAT_ID,
    patchId: `id-holidays-${labelYears}`,
    version: '1.4.0',
    title: `Libur Nasional & Cuti Bersama Indonesia (${labelYears})`,
    description:
      'Menambahkan daftar libur nasional dan cuti bersama resmi berdasarkan SKB 3 Menteri tanpa menimpa agenda sekolah yang sudah ada.',
    releasedAt: '2026-12-27',
    calendarEvents: buildNationalHolidayEvents(sortedYears),
  };
}

export function serializePatchPackage(pkg: SystemPatchPackage): string {
  return JSON.stringify(pkg, null, 2);
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parsePatchPackage(
  rawJson: string
): { ok: true; pkg: SystemPatchPackage } | { ok: false; error: string } {
  const trimmed = rawJson.trim();
  if (!trimmed) {
    return { ok: false, error: 'File patch kosong. Pilih file paket patch (.json) yang valid.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {
      ok: false,
      error: 'Format JSON tidak valid. Pastikan Anda memilih file paket patch LMS (.json).',
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Struktur file patch tidak dikenali.' };
  }

  const record = parsed as Record<string, unknown>;
  if (record.format !== PATCH_FORMAT_ID) {
    return {
      ok: false,
      error:
        'File ini bukan paket patch LMS Sekolah Ringan. Jika ingin memulihkan seluruh data, gunakan menu Backup & Restore.',
    };
  }

  const patchId = typeof record.patchId === 'string' ? record.patchId.trim() : '';
  const title = typeof record.title === 'string' ? record.title.trim() : '';
  const version = typeof record.version === 'string' ? record.version.trim() : '';
  const description = typeof record.description === 'string' ? record.description.trim() : '';
  const releasedAt =
    typeof record.releasedAt === 'string' && record.releasedAt.trim()
      ? record.releasedAt.trim()
      : new Date().toISOString().slice(0, 10);

  if (!patchId || !title || !version) {
    return {
      ok: false,
      error: 'Metadata paket patch tidak lengkap (wajib memuat patchId, version, dan title).',
    };
  }

  let calendarEvents: CalendarEvent[] | undefined;
  if (record.calendarEvents !== undefined) {
    if (!Array.isArray(record.calendarEvents)) {
      return { ok: false, error: 'Daftar "calendarEvents" di dalam patch harus berupa array.' };
    }
    calendarEvents = [];
    for (const item of record.calendarEvents) {
      if (!item || typeof item !== 'object') continue;
      const ev = item as Record<string, unknown>;
      const evId = typeof ev.id === 'string' ? ev.id.trim() : '';
      const evTitle = typeof ev.title === 'string' ? ev.title.trim() : '';
      const startDate = typeof ev.startDate === 'string' ? ev.startDate.trim() : '';
      const endDate = typeof ev.endDate === 'string' ? ev.endDate.trim() : startDate;
      if (!evId || !evTitle || !ISO_DATE_RE.test(startDate) || !ISO_DATE_RE.test(endDate)) {
        return {
          ok: false,
          error: `Agenda kalender pada patch tidak valid ("${evTitle || evId || 'tanpa judul'}").`,
        };
      }
      calendarEvents.push(item as CalendarEvent);
    }
  }

  let announcements: Announcement[] | undefined;
  if (record.announcements !== undefined) {
    if (!Array.isArray(record.announcements)) {
      return { ok: false, error: 'Daftar "announcements" di dalam patch harus berupa array.' };
    }
    announcements = [];
    for (const item of record.announcements) {
      if (!item || typeof item !== 'object') continue;
      const ann = item as Record<string, unknown>;
      if (typeof ann.id !== 'string' || !ann.id.trim() || typeof ann.title !== 'string' || !ann.title.trim()) {
        return { ok: false, error: 'Data pengumuman pada patch tidak valid.' };
      }
      announcements.push(item as Announcement);
    }
  }

  let subjects: Subject[] | undefined;
  if (record.subjects !== undefined) {
    if (!Array.isArray(record.subjects)) {
      return { ok: false, error: 'Daftar "subjects" di dalam patch harus berupa array.' };
    }
    subjects = [];
    for (const item of record.subjects) {
      if (!item || typeof item !== 'object') continue;
      const sub = item as Record<string, unknown>;
      if (
        typeof sub.id !== 'string' ||
        !sub.id.trim() ||
        typeof sub.code !== 'string' ||
        !sub.code.trim() ||
        typeof sub.name !== 'string' ||
        !sub.name.trim()
      ) {
        return { ok: false, error: 'Data mata pelajaran pada patch tidak valid.' };
      }
      subjects.push(item as Subject);
    }
  }

  const totalItems =
    (calendarEvents?.length ?? 0) + (announcements?.length ?? 0) + (subjects?.length ?? 0);
  if (totalItems === 0) {
    return {
      ok: false,
      error: 'Paket patch tidak berisi perubahan data (kalender, pengumuman, atau mata pelajaran kosong).',
    };
  }

  return {
    ok: true,
    pkg: {
      format: PATCH_FORMAT_ID,
      patchId,
      version,
      title,
      description,
      releasedAt,
      calendarEvents,
      announcements,
      subjects,
    },
  };
}

export interface ApplyPatchResult {
  nextState: LMSState;
  stats: {
    addedHolidays: number;
    addedAnnouncements: number;
    addedSubjects: number;
    skippedDuplicates: number;
  };
  alreadyApplied: boolean;
}

/**
 * Menerapkan paket patch data secara aditif (non-destruktif) tanpa menimpa data sekolah yang sudah ada.
 */
export function applyPatchPackage(
  state: LMSState,
  pkg: SystemPatchPackage,
  nowIso: string = new Date().toISOString()
): ApplyPatchResult {
  const existingEvents = state.calendarEvents ?? [];
  const existingAnnouncements = state.announcements ?? [];
  const existingSubjects = state.subjects ?? [];
  const existingPatches = state.appliedPatches ?? [];

  const alreadyApplied = existingPatches.some((p) => p.id === pkg.patchId);

  let skippedDuplicates = 0;

  // 1. Kalender pendidikan (dedup by id OR title+startDate)
  const eventIds = new Set(existingEvents.map((e) => e.id));
  const eventKeys = new Set(
    existingEvents.map((e) => `${e.startDate}::${e.title.trim().toLowerCase()}`)
  );
  const newEvents: CalendarEvent[] = [];
  for (const ev of pkg.calendarEvents ?? []) {
    const key = `${ev.startDate}::${ev.title.trim().toLowerCase()}`;
    if (eventIds.has(ev.id) || eventKeys.has(key)) {
      skippedDuplicates += 1;
      continue;
    }
    eventIds.add(ev.id);
    eventKeys.add(key);
    newEvents.push(ev);
  }

  // 2. Pengumuman (dedup by id OR title+createdAt)
  const annIds = new Set(existingAnnouncements.map((a) => a.id));
  const annKeys = new Set(
    existingAnnouncements.map((a) => `${a.title.trim().toLowerCase()}::${a.createdAt}`)
  );
  const newAnnouncements: Announcement[] = [];
  for (const ann of pkg.announcements ?? []) {
    const key = `${ann.title.trim().toLowerCase()}::${ann.createdAt}`;
    if (annIds.has(ann.id) || annKeys.has(key)) {
      skippedDuplicates += 1;
      continue;
    }
    annIds.add(ann.id);
    annKeys.add(key);
    newAnnouncements.push(ann);
  }

  // 3. Mata pelajaran (dedup by id OR code)
  const subIds = new Set(existingSubjects.map((s) => s.id));
  const subCodes = new Set(existingSubjects.map((s) => s.code.trim().toLowerCase()));
  const newSubjects: Subject[] = [];
  for (const sub of pkg.subjects ?? []) {
    const codeKey = sub.code.trim().toLowerCase();
    if (subIds.has(sub.id) || subCodes.has(codeKey)) {
      skippedDuplicates += 1;
      continue;
    }
    subIds.add(sub.id);
    subCodes.add(codeKey);
    newSubjects.push(sub);
  }

  const summaryParts: string[] = [];
  if (newEvents.length > 0) summaryParts.push(`${newEvents.length} agenda kalender`);
  if (newAnnouncements.length > 0) summaryParts.push(`${newAnnouncements.length} pengumuman`);
  if (newSubjects.length > 0) summaryParts.push(`${newSubjects.length} mata pelajaran`);

  const record: AppliedPatchRecord = {
    id: pkg.patchId,
    version: pkg.version,
    title: pkg.title,
    summary:
      summaryParts.length > 0
        ? `Ditambahkan: ${summaryParts.join(', ')}${skippedDuplicates > 0 ? ` (${skippedDuplicates} duplikat dilewati)` : ''}.`
        : `Tidak ada data baru (${skippedDuplicates} duplikat dilewati).`,
    type: 'data_patch',
    appliedAt: nowIso,
  };

  const nextPatches = alreadyApplied
    ? existingPatches.map((p) => (p.id === pkg.patchId ? record : p))
    : [...existingPatches, record];

  return {
    nextState: {
      ...state,
      calendarEvents: [...existingEvents, ...newEvents],
      announcements: [...existingAnnouncements, ...newAnnouncements],
      subjects: [...existingSubjects, ...newSubjects],
      appliedPatches: nextPatches,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      appVersion: APP_VERSION,
    },
    stats: {
      addedHolidays: newEvents.length,
      addedAnnouncements: newAnnouncements.length,
      addedSubjects: newSubjects.length,
      skippedDuplicates,
    },
    alreadyApplied,
  };
}
