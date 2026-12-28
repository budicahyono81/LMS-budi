import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_LMS_STATE } from '../data/seedData';
import type { LMSState } from '../types/lms';
import { parseBackupJson, serializeBackupJson } from './lmsLogic';
import {
  APP_VERSION,
  CURRENT_SCHEMA_VERSION,
  applyPatchPackage,
  buildBuiltInHolidayPatchPackage,
  detectSchemaVersion,
  migrateLMSState,
  parsePatchPackage,
  serializePatchPackage,
} from './versioning';

test('detectSchemaVersion and migrateLMSState upgrade legacy v1 data sequentially to v4 without data loss', () => {
  const legacyV1: LMSState = {
    config: {
      schoolName: 'SMP Lama Nusantara',
      npsn: '10101010',
      academicYear: '2026/2027',
      activeSemester: 'Ganjil',
      meetingsEnabled: true,
      minQuizScore: 75,
      strictSequentialLocking: true,
    },
    users: [
      {
        id: 'adm-1',
        name: 'Admin Lama',
        email: 'admin@lama.sch.id',
        role: 'super_admin',
        identifier: 'ADM-1',
        active: true,
      },
    ],
    classes: [
      {
        id: 'cls-8a',
        name: 'VIII-A',
        gradeLevel: '8',
      },
    ],
    subjects: [],
    teacherAssignments: [],
    meetings: [],
    attendanceRecords: [],
    materialCompletions: [],
    assignmentSubmissions: [],
    quizAttempts: [],
    discussionParticipations: [],
  };

  assert.equal(detectSchemaVersion(legacyV1), 1);

  const migrated = migrateLMSState(legacyV1, { nowIso: '2026-12-28T10:00:00.000Z' });
  assert.equal(migrated.fromVersion, 1);
  assert.equal(migrated.toVersion, CURRENT_SCHEMA_VERSION);
  assert.equal(migrated.changed, true);
  assert.equal(migrated.appliedMigrations.length, 3);
  assert.equal(migrated.state.schemaVersion, CURRENT_SCHEMA_VERSION);
  assert.equal(migrated.state.appVersion, APP_VERSION);
  assert.equal(migrated.state.config.schoolName, 'SMP Lama Nusantara');
  assert.equal(migrated.state.config.schoolLogoUrl, '');
  assert.equal(migrated.state.classes[0].cohortCode, '2025-A');
  assert.equal(migrated.state.classes[0].entryYear, 2025);
  assert.deepEqual(migrated.state.discussionThreads, []);
  assert.deepEqual(migrated.state.announcements, []);
  assert.deepEqual(migrated.state.calendarEvents, []);
  assert.equal(migrated.state.appliedPatches?.length, 3);

  // Idempotent on second run
  const secondRun = migrateLMSState(migrated.state, { nowIso: '2026-12-28T11:00:00.000Z' });
  assert.equal(secondRun.appliedMigrations.length, 0);
  assert.equal(secondRun.changed, false);
  assert.equal(secondRun.state.appliedPatches?.length, 3);
});

test('parsePatchPackage validates format and rejects backups or empty patches', () => {
  const builtIn = buildBuiltInHolidayPatchPackage([2026, 2027]);
  const raw = serializePatchPackage(builtIn);
  const parsed = parsePatchPackage(raw);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.pkg.patchId, builtIn.patchId);
    assert.ok((parsed.pkg.calendarEvents?.length ?? 0) > 20);
  }

  // Reject full backup file pasted into patch importer
  const fullBackup = serializeBackupJson(INITIAL_LMS_STATE);
  const wrongFormat = parsePatchPackage(fullBackup);
  assert.equal(wrongFormat.ok, false);

  // Reject empty patch
  const emptyPatch = parsePatchPackage(
    JSON.stringify({
      format: 'lms-sekolah-ringan-patch',
      patchId: 'empty-1',
      version: '1.5.1',
      title: 'Kosong',
      description: '',
      releasedAt: '2026-12-28',
    })
  );
  assert.equal(emptyPatch.ok, false);
});

test('applyPatchPackage merges additively without overwriting school data and skips duplicates', () => {
  const baseState = structuredClone(INITIAL_LMS_STATE);
  const customEvent = {
    id: 'cal-custom-school',
    title: 'Ulang Tahun Sekolah',
    startDate: '2026-08-10',
    endDate: '2026-08-10',
    category: 'school_event' as const,
    targetScope: 'all' as const,
    createdAt: '2026-08-01T00:00:00.000Z',
  };
  baseState.calendarEvents = [customEvent];

  const patchPkg = {
    format: 'lms-sekolah-ringan-patch' as const,
    patchId: 'patch-uji-2026',
    version: '1.5.1',
    title: 'Patch Libur & Pengumuman Uji',
    description: 'Menguji penggabungan aditif.',
    releasedAt: '2026-12-28',
    calendarEvents: [
      customEvent, // duplicate
      {
        id: 'cal-new-2028',
        title: 'Tahun Baru 2028',
        startDate: '2028-01-01',
        endDate: '2028-01-01',
        category: 'national_holiday' as const,
        targetScope: 'all' as const,
        isNationalHoliday: true,
        createdAt: '2026-12-28T00:00:00.000Z',
      },
    ],
    announcements: [
      {
        id: 'ann-patch-1',
        title: 'Info Patch Semester Genap',
        content: 'Jadwal terbaru sudah diperbarui.',
        authorId: 'usr-admin-1',
        authorName: 'Rendra Pratama',
        authorRole: 'super_admin' as const,
        targetScope: 'all' as const,
        createdAt: '2026-12-28T00:00:00.000Z',
      },
    ],
    subjects: [
      {
        id: 'sub-mtk', // duplicate existing subject ID
        code: 'MTK',
        name: 'Matematika Duplikat',
        description: '',
      },
      {
        id: 'sub-inf',
        code: 'INF',
        name: 'Informatika',
        description: 'Literasi digital dan berpikir komputasional.',
      },
    ],
  };

  const firstApply = applyPatchPackage(baseState, patchPkg, '2026-12-28T12:00:00.000Z');
  assert.equal(firstApply.alreadyApplied, false);
  assert.equal(firstApply.stats.addedHolidays, 1);
  assert.equal(firstApply.stats.addedAnnouncements, 1);
  assert.equal(firstApply.stats.addedSubjects, 1);
  assert.equal(firstApply.stats.skippedDuplicates, 2);
  assert.ok(firstApply.nextState.calendarEvents?.some((e) => e.id === 'cal-custom-school'));
  assert.ok(firstApply.nextState.calendarEvents?.some((e) => e.id === 'cal-new-2028'));
  assert.ok(firstApply.nextState.appliedPatches?.some((p) => p.id === 'patch-uji-2026'));

  // Re-apply skips everything cleanly
  const secondApply = applyPatchPackage(firstApply.nextState, patchPkg, '2026-12-28T12:05:00.000Z');
  assert.equal(secondApply.alreadyApplied, true);
  assert.equal(secondApply.stats.addedHolidays, 0);
  assert.equal(secondApply.stats.addedAnnouncements, 0);
  assert.equal(secondApply.stats.addedSubjects, 0);
  assert.equal(secondApply.stats.skippedDuplicates, 5);
});

test('parseBackupJson auto-migrates legacy v1 backup and reports migratedFromVersion', () => {
  const legacyRawBackup = JSON.stringify({
    format: 'lms-sekolah-ringan-backup',
    version: 1,
    exportedAt: '2026-10-01T00:00:00.000Z',
    schoolName: 'SMP Arsip',
    state: {
      config: {
        schoolName: 'SMP Arsip',
        npsn: '20202020',
        academicYear: '2026/2027',
        activeSemester: 'Ganjil',
        meetingsEnabled: true,
        minQuizScore: 75,
        strictSequentialLocking: true,
      },
      users: [
        {
          id: 'adm-1',
          name: 'Admin Arsip',
          email: 'admin@arsip.sch.id',
          role: 'super_admin',
          identifier: 'ADM-1',
          active: true,
        },
      ],
      classes: [{ id: 'cls-7a', name: 'VII-A', gradeLevel: '7' }],
      subjects: [],
      teacherAssignments: [],
      meetings: [],
      attendanceRecords: [],
      materialCompletions: [],
      assignmentSubmissions: [],
      quizAttempts: [],
      discussionParticipations: [],
    },
  });

  const parsed = parseBackupJson(legacyRawBackup);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.migratedFromVersion, 1);
    assert.equal(parsed.state.schemaVersion, CURRENT_SCHEMA_VERSION);
    assert.equal(parsed.state.appVersion, APP_VERSION);
    assert.equal(parsed.state.classes[0].cohortCode, '2026-A');
    assert.ok(Array.isArray(parsed.state.calendarEvents));
    assert.ok(Array.isArray(parsed.state.announcements));
  }
});
