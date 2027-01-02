import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SESSION_POLICY,
  DEFAULT_USER_PASSWORD,
  applyClassPromotion,
  authenticateUser,
  buildBackupFilename,
  buildCsvContent,
  buildHomeroomOverviewRows,
  buildLMSActivityIndex,
  buildMonthGridCells,
  buildParentRelationRows,
  buildResetLMSState,
  buildShuffledQuiz,
  buildTeacherAssignmentTableRows,
  buildUserImportTemplate,
  buildUserImportTemplateData,
  buildUserImportTemplateTsv,
  calculateQuizScore,
  canUserDeleteAnnouncement,
  computeOverallSubjectPercent,
  computeSubjectMeetingProgress,
  copyMeetingToTargets,
  deleteMeetingCascade,
  detectLinkSource,
  evaluateJsonQuizSubmission,
  evaluateSessionExpiry,
  formatPromotedClassName,
  getDerivedMeetingCalendarItems,
  getDiscussionSummaryForClass,
  getDiscussionThreads,
  getHolidayWarningForDate,
  getInitials,
  getMeetingCompleteness,
  getMeetingMaterials,
  getMeetingMinQuizScore,
  getQuizVerificationState,
  getStudentDiscussionReplyCount,
  getVisibleAnnouncementsForUser,
  getVisibleCalendarEventsForUser,
  hashPasswordLocal,
  incrementAcademicYear,
  isQuestionAnswerCorrect,
  isQuizAttemptPassing,
  isQuizQuestionComplete,
  isWeekendDate,
  mergeNationalHolidayEvents,
  moveCalendarEventToDate,
  normalizeSessionPolicy,
  parseBackupJson,
  parseQuizFromSpreadsheetText,
  parseQuizFromWordText,
  parseQuizQuestionsJson,
  parseUserImportText,
  previewClassPromotion,
  resolveSchoolLogoUrl,
  serializeBackupJson,
  suggestCohortCode,
  summarizeLMSState,
  validateHttpsUrl,
  validatePromptImageUrl,
  validateQuizImageUrl,
} from './lmsLogic';
import type { LMSState } from '../types/lms';

function createBaseState(): LMSState {
  return {
    config: {
      schoolName: 'SMP Negeri 1 Nusantara',
      npsn: '20100123',
      academicYear: '2026/2027',
      activeSemester: 'Ganjil',
      meetingsEnabled: true,
      minQuizScore: 75,
      strictSequentialLocking: true,
    },
    users: [
      {
        id: 'stu-1',
        name: 'Alya Putri',
        email: 'alya@siswa.sch.id',
        role: 'siswa',
        identifier: '00912345',
        classId: 'cls-8a',
        active: true,
      },
    ],
    classes: [{ id: 'cls-8a', name: 'VIII-A', gradeLevel: '8' }],
    subjects: [{ id: 'sub-ipa', code: 'IPA', name: 'IPA', description: 'Ilmu Pengetahuan Alam' }],
    teacherAssignments: [],
    meetings: [
      {
        id: 'mtg-1',
        subjectId: 'sub-ipa',
        classId: 'cls-8a',
        orderNumber: 1,
        title: 'Pertemuan 1',
        summary: 'Pengenalan Sel',
        scheduledDate: '2026-10-01',
        active: true,
        attendance: { isOpen: true, note: 'Wajib' },
        material: { title: 'Video Sel', description: 'Tonton video', url: 'https://youtu.be/abc123' },
        assignment: { title: 'Ringkasan', instructions: 'Buat di Docs', questionUrl: '', dueDate: '2026-10-05' },
        quiz: {
          mode: 'json',
          title: 'Kuis Sel',
          externalUrl: '',
          questions: [
            { id: 'q1', question: 'Unit terkecil makhluk hidup?', options: ['Sel', 'Organ', 'Jaringan', 'Sistem'], correctIndex: 0 },
          ],
        },
        discussion: { meetUrl: 'https://meet.google.com/abc-defg-hij', scheduleText: 'Senin 09.00', topic: 'Tanya Jawab Sel' },
      },
      {
        id: 'mtg-2',
        subjectId: 'sub-ipa',
        classId: 'cls-8a',
        orderNumber: 2,
        title: 'Pertemuan 2',
        summary: 'Jaringan Tumbuhan',
        scheduledDate: '2026-10-08',
        active: true,
        attendance: { isOpen: true, note: 'Wajib' },
        material: { title: 'Slide', description: 'Baca slide', url: 'https://drive.google.com/file/d/123/view' },
        assignment: { title: 'Diagram', instructions: 'Buat di Canva', questionUrl: '', dueDate: '2026-10-12' },
        quiz: { mode: 'link', title: 'Kuis Jaringan', externalUrl: 'https://quizizz.com/join', questions: [] },
        discussion: { meetUrl: 'https://zoom.us/j/123456', scheduleText: 'Senin 09.00', topic: 'Diskusi' },
      },
    ],
    attendanceRecords: [],
    materialCompletions: [],
    assignmentSubmissions: [],
    quizAttempts: [],
    discussionParticipations: [],
  };
}

test('validateHttpsUrl rejects non-https, invalid domain, and whitespace', () => {
  assert.equal(validateHttpsUrl('').valid, false);
  assert.equal(validateHttpsUrl('', { required: false }).valid, true);
  assert.equal(validateHttpsUrl('http://example.com').valid, false);
  assert.equal(validateHttpsUrl('https://localhost').valid, false);
  assert.equal(validateHttpsUrl('https://drive.google.com/file 123').valid, false);
  assert.equal(validateHttpsUrl('https://docs.google.com/document/d/abc').valid, true);
});

test('detectLinkSource detects known educational platforms', () => {
  assert.equal(detectLinkSource('https://www.youtube.com/watch?v=123').type, 'youtube');
  assert.equal(detectLinkSource('https://youtu.be/abc').type, 'youtube');
  assert.equal(detectLinkSource('https://drive.google.com/file/d/1/view').type, 'gdrive');
  assert.equal(detectLinkSource('https://docs.google.com/forms/d/e/1/viewform').type, 'gforms');
  assert.equal(detectLinkSource('https://docs.google.com/presentation/d/1/edit').type, 'gslides');
  assert.equal(detectLinkSource('https://docs.google.com/document/d/1/edit').type, 'gdocs');
  assert.equal(detectLinkSource('https://meet.google.com/abc-defg-hij').type, 'gmeet');
  assert.equal(detectLinkSource('https://us02web.zoom.us/j/123').type, 'zoom');
  assert.equal(detectLinkSource('https://www.canva.com/design/abc').type, 'canva');
  assert.equal(detectLinkSource('https://quizizz.com/join').type, 'quizizz');
  assert.equal(detectLinkSource('https://wordwall.net/resource/123').type, 'wordwall');
  assert.equal(detectLinkSource('https://kemdikbud.go.id').type, 'general');
});

test('sequential locking keeps Pertemuan 2 locked until all 5 activities in Pertemuan 1 finish', () => {
  const state = createBaseState();

  // Only 4 of 5 complete in Pertemuan 1
  state.attendanceRecords.push({ id: 'a1', meetingId: 'mtg-1', studentId: 'stu-1', status: 'hadir', recordedAt: '2026-10-01T08:00:00Z' });
  state.materialCompletions.push({ id: 'm1', meetingId: 'mtg-1', studentId: 'stu-1', completedAt: '2026-10-01T08:15:00Z' });
  state.assignmentSubmissions.push({ id: 't1', meetingId: 'mtg-1', studentId: 'stu-1', answerUrl: 'https://docs.google.com/document/d/1', note: '', submittedAt: '2026-10-01T09:00:00Z', score: null, feedback: '' });
  state.quizAttempts.push({
    id: 'q1',
    meetingId: 'mtg-1',
    studentId: 'stu-1',
    score: 100,
    passed: true,
    verificationStatus: 'verified',
    submittedAt: '2026-10-01T09:10:00Z',
    mode: 'json',
  });

  let progress = computeSubjectMeetingProgress(state, 'stu-1', 'sub-ipa', 'cls-8a');
  assert.equal(progress[0].isUnlocked, true);
  assert.equal(progress[0].percent, 80);
  assert.equal(progress[0].isCompleted, false);
  assert.deepEqual(progress[0].missingLabels, ['Diskusi Teks Kelas']);
  assert.equal(progress[1].isUnlocked, false);
  assert.match(progress[1].lockReason ?? '', /Diskusi/);
  assert.equal(computeOverallSubjectPercent(progress), 40);

  // Complete 5th activity (discussion)
  state.discussionParticipations.push({ id: 'd1', meetingId: 'mtg-1', studentId: 'stu-1', joinedAt: '2026-10-01T09:30:00Z', note: 'Hadir Meet' });
  progress = computeSubjectMeetingProgress(state, 'stu-1', 'sub-ipa', 'cls-8a');
  assert.equal(progress[0].isCompleted, true);
  assert.equal(progress[0].percent, 100);
  assert.equal(progress[1].isUnlocked, true);
  assert.equal(progress[1].lockReason, null);
  assert.equal(computeOverallSubjectPercent(progress), 50);
});

test('parseQuizQuestionsJson and calculateQuizScore validate and grade accurately', () => {
  const validJson = JSON.stringify([
    { question: '2 + 2 = ?', options: ['3', '4', '5', '6'], correctIndex: 1 },
    { question: 'Ibukota Indonesia?', options: ['Jakarta', 'Bandung', 'Surabaya', 'Medan'], correctIndex: 0 },
  ]);
  const parsed = parseQuizQuestionsJson(validJson);
  assert.equal(parsed.valid, true);
  assert.equal(parsed.questions.length, 2);

  const scoredPass = calculateQuizScore(parsed.questions, [1, 0], 75);
  assert.equal(scoredPass.score, 100);
  assert.equal(scoredPass.passed, true);

  const scoredFail = calculateQuizScore(parsed.questions, [1, 2], 75);
  assert.equal(scoredFail.score, 50);
  assert.equal(scoredFail.passed, false);

  const invalid = parseQuizQuestionsJson('[{"question":"Bad","options":["A","B"],"correctIndex":0}]');
  assert.equal(invalid.valid, false);
});

test('buildCsvContent escapes formula injection and commas safely', () => {
  const csv = buildCsvContent(['Nama', 'Catatan'], [['=SUM(A1)', 'Bagus, rapi']]);
  assert.equal(csv.startsWith('\uFEFFNama,Catatan'), true);
  assert.equal(csv.includes("'=SUM(A1)"), true);
  assert.equal(csv.includes('"Bagus, rapi"'), true);
});

test('getMeetingMaterials supports multiple links and falls back to legacy single material', () => {
  const state = createBaseState();
  const mtg = state.meetings[0];
  assert.equal(getMeetingMaterials(mtg).length, 1);

  mtg.materials = [
    { id: 'm1', title: 'Video Utama', description: '', url: 'https://youtu.be/1' },
    { id: 'm2', title: 'PDF Pengayaan', description: '', url: 'https://drive.google.com/file/d/2/view' },
  ];
  assert.equal(getMeetingMaterials(mtg).length, 2);
  assert.equal(getMeetingCompleteness(mtg).percent, 100);
});

test('getMeetingMinQuizScore and isQuizAttemptPassing respect per-meeting KKM and teacher override', () => {
  const state = createBaseState();
  const mtg = state.meetings[0];
  assert.equal(getMeetingMinQuizScore(mtg, 75), 75);
  mtg.quiz.minQuizScore = 85;
  assert.equal(getMeetingMinQuizScore(mtg, 75), 85);

  const attempt = {
    id: 'qz-t',
    meetingId: mtg.id,
    studentId: 'stu-1',
    score: 78,
    passed: false,
    verificationStatus: 'verified' as const,
    submittedAt: '2026-10-01T10:00:00Z',
    mode: 'link' as const,
  };
  assert.equal(isQuizAttemptPassing(attempt, 85), false);
  assert.equal(isQuizAttemptPassing({ ...attempt, teacherVerified: true }, 85), true);
  assert.equal(isQuizAttemptPassing({ ...attempt, score: 85 }, 85), true);
  assert.equal(isQuizAttemptPassing({ ...attempt, score: 100, verificationStatus: 'pending' }, 85), false);
});

test('pending and remedial quizzes keep next meeting locked until teacher verifies passing score', () => {
  const state = createBaseState();
  state.attendanceRecords.push({ id: 'a1', meetingId: 'mtg-1', studentId: 'stu-1', status: 'hadir', recordedAt: '2026-10-01T08:00:00Z' });
  state.materialCompletions.push({ id: 'm1', meetingId: 'mtg-1', studentId: 'stu-1', completedAt: '2026-10-01T08:15:00Z' });
  state.assignmentSubmissions.push({ id: 't1', meetingId: 'mtg-1', studentId: 'stu-1', answerUrl: 'https://docs.google.com/document/d/1', note: '', submittedAt: '2026-10-01T09:00:00Z', score: null, feedback: '' });
  state.discussionParticipations.push({ id: 'd1', meetingId: 'mtg-1', studentId: 'stu-1', joinedAt: '2026-10-01T09:30:00Z', note: 'Hadir Meet' });

  // Pending verification even with high score
  state.quizAttempts.push({
    id: 'qz-p',
    meetingId: 'mtg-1',
    studentId: 'stu-1',
    score: 100,
    passed: false,
    verificationStatus: 'pending',
    submittedAt: '2026-10-01T09:10:00Z',
    mode: 'json',
  });
  let progress = computeSubjectMeetingProgress(state, 'stu-1', 'sub-ipa', 'cls-8a');
  assert.equal(getQuizVerificationState(state.quizAttempts[0], 75), 'pending');
  assert.equal(progress[0].activities.quiz, false);
  assert.equal(progress[1].isUnlocked, false);
  assert.match(progress[0].missingLabels.join(', '), /menunggu verifikasi remidi/i);

  // Verified below KKM -> remedial, still locked
  state.quizAttempts[0].verificationStatus = 'verified';
  state.quizAttempts[0].score = 60;
  progress = computeSubjectMeetingProgress(state, 'stu-1', 'sub-ipa', 'cls-8a');
  assert.equal(getQuizVerificationState(state.quizAttempts[0], 75), 'remedial');
  assert.equal(progress[0].activities.quiz, false);
  assert.equal(progress[1].isUnlocked, false);
  assert.match(progress[0].missingLabels.join(', '), /remidi/i);

  // Verified >= KKM -> passed, Pertemuan 2 unlocked
  state.quizAttempts[0].score = 80;
  progress = computeSubjectMeetingProgress(state, 'stu-1', 'sub-ipa', 'cls-8a');
  assert.equal(getQuizVerificationState(state.quizAttempts[0], 75), 'passed');
  assert.equal(progress[0].activities.quiz, true);
  assert.equal(progress[0].isCompleted, true);
  assert.equal(progress[1].isUnlocked, true);
});

test('parseUserImportText validates guru, siswa, and orang_tua with parent-student linking', () => {
  const state = createBaseState();

  const guruParsed = parseUserImportText(
    buildUserImportTemplate('guru', state.classes),
    'guru',
    state.users,
    state.classes
  );
  assert.equal(guruParsed.validCount, 2);
  assert.equal(guruParsed.errorCount, 0);

  const siswaParsed = parseUserImportText(
    'nama,email,nis,kelas\nBima Sakti,bima@siswa.sch.id,2408991,VIII-A\nDup User,alya@siswa.sch.id,2408992,VIII-A\nBad Class,cici@siswa.sch.id,2408993,IX-Z',
    'siswa',
    state.users,
    state.classes
  );
  assert.equal(siswaParsed.validCount, 1);
  assert.equal(siswaParsed.errorCount, 2);
  assert.equal(siswaParsed.rows[0].classId, 'cls-8a');

  // Legacy "nisn" header & tab-separated Excel copy-paste remain supported
  const siswaTsv = parseUserImportText(
    buildUserImportTemplateTsv('siswa', state.classes),
    'siswa',
    state.users,
    state.classes
  );
  assert.equal(siswaTsv.validCount, 2);
  assert.equal(siswaTsv.errorCount, 0);
  assert.deepEqual(buildUserImportTemplateData('siswa', state.classes).headers, [
    'nama',
    'email',
    'nis',
    'kelas',
    'password',
  ]);

  const ortuParsed = parseUserImportText(
    'nama,email,id_wali,nis_atau_email_anak\nPak Budi,pakbudi@wali.sch.id,WALI-9,00912345|tidakada@siswa.sch.id',
    'orang_tua',
    state.users,
    state.classes
  );
  assert.equal(ortuParsed.validCount, 1);
  assert.deepEqual(ortuParsed.rows[0].linkedStudentIds, ['stu-1']);
  assert.deepEqual(ortuParsed.rows[0].unmatchedChildRefs, ['tidakada@siswa.sch.id']);
});

test('authenticateUser enforces email login for guru, siswa, and orang_tua while supporting admin username', () => {
  const users = [
    {
      id: 'u-admin',
      name: 'Admin Sekolah',
      email: 'admin@sekolah.sch.id',
      username: 'admin',
      passwordHash: hashPasswordLocal('AdminPass1'),
      role: 'super_admin' as const,
      identifier: 'ADM-1',
      active: true,
    },
    {
      id: 'u1',
      name: 'Budi',
      email: 'budi@guru.sch.id',
      username: 'budi.guru',
      passwordHash: hashPasswordLocal('Rahasia123'),
      role: 'guru' as const,
      identifier: '1981001',
      active: true,
    },
    {
      id: 'u2',
      name: 'Nonaktif',
      email: 'off@guru.sch.id',
      username: 'offuser',
      passwordHash: hashPasswordLocal(DEFAULT_USER_PASSWORD),
      role: 'guru' as const,
      identifier: '1981002',
      active: false,
    },
    {
      id: 'u3',
      name: 'Nadia',
      email: 'nadia@siswa.sch.id',
      username: 'nadia',
      passwordHash: hashPasswordLocal('Siswa123'),
      role: 'siswa' as const,
      identifier: '2408001',
      active: true,
    },
    {
      id: 'u4',
      name: 'Hendra',
      email: 'hendra@wali.sch.id',
      username: 'hendra',
      passwordHash: hashPasswordLocal('Wali1234'),
      role: 'orang_tua' as const,
      identifier: 'WALI-01',
      active: true,
    },
  ];

  // Email login works for guru, siswa, orang_tua
  assert.equal(authenticateUser(users, 'budi@guru.sch.id', 'Rahasia123').ok, true);
  assert.equal(authenticateUser(users, '  NADIA@SISWA.SCH.ID  ', 'Siswa123').ok, true);
  assert.equal(authenticateUser(users, 'hendra@wali.sch.id', 'Wali1234').ok, true);

  // Bare username or NIP/NIS rejected for guru, siswa, orang_tua with explicit email guidance
  const guruByUsername = authenticateUser(users, 'budi.guru', 'Rahasia123');
  assert.equal(guruByUsername.ok, false);
  if (!guruByUsername.ok) assert.match(guruByUsername.error, /email/i);

  const guruByNip = authenticateUser(users, '1981001', 'Rahasia123');
  assert.equal(guruByNip.ok, false);
  if (!guruByNip.ok) assert.match(guruByNip.error, /email/i);

  const siswaByNis = authenticateUser(users, '2408001', 'Siswa123');
  assert.equal(siswaByNis.ok, false);
  if (!siswaByNis.ok) assert.match(siswaByNis.error, /email/i);

  const waliByUsername = authenticateUser(users, 'hendra', 'Wali1234');
  assert.equal(waliByUsername.ok, false);
  if (!waliByUsername.ok) assert.match(waliByUsername.error, /email/i);

  // Super admin can still log in with username or email
  assert.equal(authenticateUser(users, 'admin', 'AdminPass1').ok, true);
  assert.equal(authenticateUser(users, 'admin@sekolah.sch.id', 'AdminPass1').ok, true);

  // Wrong password / inactive / empty rejected
  assert.equal(authenticateUser(users, 'budi@guru.sch.id', 'salah').ok, false);
  assert.equal(authenticateUser(users, 'off@guru.sch.id', DEFAULT_USER_PASSWORD).ok, false);
  assert.equal(authenticateUser(users, '', 'Rahasia123').ok, false);
  assert.equal(authenticateUser(users, 'budi@guru.sch.id', '').ok, false);

  // Import assigns password hash from custom/default password
  const imported = parseUserImportText(
    'nama,email,nip\nDewi,dewi@guru.sch.id,1990001',
    'guru',
    users,
    [],
    'Baru2026'
  );
  assert.equal(imported.rows[0].passwordHash, hashPasswordLocal('Baru2026'));
  assert.equal(imported.rows[0].effectivePassword, 'Baru2026');
  assert.equal(imported.rows[0].username, 'dewi');

  // Header-aware CSV with custom username & password in custom column order (legacy nisn header still accepted)
  const headerAware = parseUserImportText(
    'nama,username,email,nisn,kelas,password\nRafi,rafi.k,rafi@siswa.sch.id,0097771,VIII-A,SandiRafi9\nTika,tika.k,tika@siswa.sch.id,0097772,VIII-A,\nShortPw,short.p,short@siswa.sch.id,0097773,VIII-A,123\nDupUser,budi.guru,other@siswa.sch.id,0097774,VIII-A,Valid999\nDupId,unik.id,unik@siswa.sch.id,1981001,VIII-A,Valid999',
    'siswa',
    users,
    [{ id: 'cls-8a', name: 'VIII-A', gradeLevel: '8' }],
    'Default99'
  );
  assert.equal(headerAware.validCount, 2);
  assert.equal(headerAware.errorCount, 3);
  assert.equal(headerAware.rows[0].username, 'rafi.k');
  assert.equal(headerAware.rows[0].effectivePassword, 'SandiRafi9');
  assert.equal(headerAware.rows[0].usesCustomPassword, true);
  assert.equal(headerAware.rows[1].effectivePassword, 'Default99');
  assert.equal(headerAware.rows[1].usesCustomPassword, false);
  assert.match(headerAware.rows[2].error ?? '', /minimal 6 karakter/i);
  assert.match(headerAware.rows[3].error ?? '', /Username/i);
  assert.match(headerAware.rows[4].error ?? '', /ID\/NIP\/NIS\b/i);

  // Short default password rejected when row omits password
  const shortDefault = parseUserImportText(
    'nama,email,nip\nEka,eka@guru.sch.id,1990009',
    'guru',
    users,
    [],
    '1234'
  );
  assert.equal(shortDefault.validCount, 0);
  assert.match(shortDefault.rows[0].error ?? '', /minimal 6 karakter/i);

  // Template with custom password + blank password fallback works
  const tmpl = parseUserImportTemplateCheck();
  assert.equal(tmpl.validCount, 2);
  assert.equal(tmpl.rows[0].usesCustomPassword, true);
  assert.equal(tmpl.rows[1].usesCustomPassword, false);

  // authenticateUser trims accidental spaces pasted around password
  assert.equal(authenticateUser(users, 'budi@guru.sch.id', '  Rahasia123  ').ok, true);
});

function parseUserImportTemplateCheck() {
  return parseUserImportText(
    buildUserImportTemplate('guru', [{ id: 'cls-8a', name: 'VIII-A', gradeLevel: '8' }]),
    'guru',
    [],
    [{ id: 'cls-8a', name: 'VIII-A', gradeLevel: '8' }],
    'Sekolah99'
  );
}

test('700-user school scale simulation (320 siswa, 320 orang tua, 50 guru, 10 admin) works accurately and fast', () => {
  const pwHash = hashPasswordLocal('SekolahAman26');
  const classes = Array.from({ length: 10 }, (_, i) => ({
    id: `cls-${i + 1}`,
    name: `${i < 4 ? 'VII' : i < 7 ? 'VIII' : 'IX'}-${String.fromCharCode(65 + (i % 4))}`,
    gradeLevel: i < 4 ? '7' : i < 7 ? '8' : '9',
    homeroomTeacherId: `guru-${i + 1}`,
  }));
  const subjects = Array.from({ length: 10 }, (_, i) => ({
    id: `sub-${i + 1}`,
    code: `MP-${i + 1}`,
    name: `Mata Pelajaran ${i + 1}`,
    description: `Deskripsi mapel ${i + 1}`,
  }));
  const users: LMSState['users'] = [];
  for (let i = 1; i <= 10; i++) {
    users.push({
      id: `adm-${i}`,
      name: `Admin ${i}`,
      email: `admin${i}@sekolah.sch.id`,
      username: `admin${i}`,
      passwordHash: pwHash,
      role: 'super_admin',
      identifier: `ADM-${String(i).padStart(3, '0')}`,
      active: true,
    });
  }
  for (let i = 1; i <= 50; i++) {
    users.push({
      id: `guru-${i}`,
      name: `Guru ${i}`,
      email: `guru${i}@sekolah.sch.id`,
      username: `guru${i}`,
      passwordHash: pwHash,
      role: 'guru',
      identifier: `19850101201001${String(i).padStart(4, '0')}`,
      active: true,
    });
  }
  for (let i = 1; i <= 320; i++) {
    const classId = classes[(i - 1) % classes.length].id;
    users.push({
      id: `stu-${i}`,
      name: `Siswa ${i}`,
      email: `siswa${i}@sekolah.sch.id`,
      username: `siswa${i}`,
      passwordHash: pwHash,
      role: 'siswa',
      identifier: `00948${String(i).padStart(5, '0')}`,
      classId,
      active: true,
    });
    users.push({
      id: `ortu-${i}`,
      name: `Wali Siswa ${i}`,
      email: `wali${i}@sekolah.sch.id`,
      username: `wali${i}`,
      passwordHash: pwHash,
      role: 'orang_tua',
      identifier: `WALI-${String(i).padStart(3, '0')}`,
      linkedStudentIds: [`stu-${i}`],
      active: true,
    });
  }

  assert.equal(users.length, 700);
  assert.equal(users.filter((u) => u.role === 'siswa').length, 320);
  assert.equal(users.filter((u) => u.role === 'orang_tua').length, 320);
  assert.equal(users.filter((u) => u.role === 'guru').length, 50);
  assert.equal(users.filter((u) => u.role === 'super_admin').length, 10);

  const meetings: LMSState['meetings'] = [];
  for (const cls of classes) {
    for (let s = 0; s < 5; s++) {
      for (let order = 1; order <= 2; order++) {
        meetings.push({
          id: `mtg-${cls.id}-s${s + 1}-p${order}`,
          subjectId: subjects[s].id,
          classId: cls.id,
          orderNumber: order,
          title: `Pertemuan ${order}`,
          summary: 'Ringkasan',
          scheduledDate: `2026-10-0${order}`,
          active: true,
          attendance: { isOpen: true, note: 'Wajib' },
          material: { title: 'Materi', description: 'Baca', url: 'https://youtu.be/abc' },
          assignment: { title: 'Tugas', instructions: 'Kirim URL', questionUrl: '', dueDate: '2026-10-10' },
          quiz: { mode: 'link', title: 'Kuis', externalUrl: 'https://quizizz.com/join', questions: [] },
          discussion: { meetUrl: 'https://meet.google.com/abc-defg-hij', scheduleText: '09.00', topic: 'Diskusi' },
        });
      }
    }
  }

  const attendanceRecords: LMSState['attendanceRecords'] = [];
  const materialCompletions: LMSState['materialCompletions'] = [];
  const assignmentSubmissions: LMSState['assignmentSubmissions'] = [];
  const quizAttempts: LMSState['quizAttempts'] = [];
  const discussionParticipations: LMSState['discussionParticipations'] = [];

  for (const m of meetings) {
    const clsStudents = users.filter((u) => u.role === 'siswa' && u.classId === m.classId);
    for (let idx = 0; idx < clsStudents.length; idx++) {
      const stu = clsStudents[idx];
      attendanceRecords.push({ id: `a-${m.id}-${stu.id}`, meetingId: m.id, studentId: stu.id, status: 'hadir', recordedAt: '2026-10-01T08:00:00Z' });
      if (idx % 5 !== 0) {
        materialCompletions.push({ id: `mc-${m.id}-${stu.id}`, meetingId: m.id, studentId: stu.id, completedAt: '2026-10-01T08:10:00Z' });
        assignmentSubmissions.push({ id: `as-${m.id}-${stu.id}`, meetingId: m.id, studentId: stu.id, answerUrl: 'https://docs.google.com/document/d/1', note: '', submittedAt: '2026-10-01T08:30:00Z', score: 85, feedback: 'Bagus' });
        quizAttempts.push({ id: `qz-${m.id}-${stu.id}`, meetingId: m.id, studentId: stu.id, score: 85, passed: true, verificationStatus: 'verified', submittedAt: '2026-10-01T08:40:00Z', mode: 'link' });
        discussionParticipations.push({ id: `ds-${m.id}-${stu.id}`, meetingId: m.id, studentId: stu.id, joinedAt: '2026-10-01T09:00:00Z', note: 'Hadir' });
      }
    }
  }

  const bigState: LMSState = {
    config: {
      schoolName: 'SMP Negeri 1 Nusantara',
      npsn: '20102488',
      academicYear: '2026/2027',
      activeSemester: 'Ganjil',
      meetingsEnabled: true,
      minQuizScore: 75,
      strictSequentialLocking: true,
    },
    users,
    classes,
    subjects,
    teacherAssignments: [],
    meetings,
    attendanceRecords,
    materialCompletions,
    assignmentSubmissions,
    quizAttempts,
    discussionParticipations,
  };

  const index = buildLMSActivityIndex(bigState);
  const sampleStudent = users.find((u) => u.id === 'stu-2')!;
  const linear = computeSubjectMeetingProgress(bigState, sampleStudent.id, 'sub-1', sampleStudent.classId!);
  const indexed = computeSubjectMeetingProgress(bigState, sampleStudent.id, 'sub-1', sampleStudent.classId!, index);
  assert.deepEqual(indexed, linear);

  const authCheck = authenticateUser(users, 'wali320@sekolah.sch.id', 'SekolahAman26');
  assert.equal(authCheck.ok, true);
  if (authCheck.ok) {
    assert.deepEqual(authCheck.user.linkedStudentIds, ['stu-320']);
  }
});

test('discussion summary accurately counts unique students answering and replies per student', () => {
  const state = createBaseState();
  state.users.push({
    id: 'stu-2',
    name: 'Bima Pratama',
    email: 'bima@siswa.sch.id',
    role: 'siswa',
    identifier: '00912346',
    classId: 'cls-8a',
    active: true,
  });
  state.discussionThreads = [
    {
      id: 't1',
      subjectId: 'sub-ipa',
      classId: 'cls-8a',
      meetingId: 'mtg-1',
      teacherId: 'guru-1',
      question: 'Mengapa sel tumbuhan kaku?',
      isOpen: true,
      createdAt: '2026-10-01T08:00:00Z',
      messages: [
        {
          id: 'm1',
          threadId: 't1',
          authorId: 'stu-1',
          authorRole: 'siswa',
          content: 'Karena ada dinding sel.',
          createdAt: '2026-10-01T08:10:00Z',
        },
        {
          id: 'm2',
          threadId: 't1',
          authorId: 'guru-1',
          authorRole: 'guru',
          content: 'Tepat sekali!',
          createdAt: '2026-10-01T08:15:00Z',
        },
        {
          id: 'm3',
          threadId: 't1',
          authorId: 'stu-1',
          authorRole: 'siswa',
          content: 'Dan dibantu tekanan turgor vakuola.',
          createdAt: '2026-10-01T08:20:00Z',
        },
      ],
    },
    {
      id: 't2',
      subjectId: 'sub-ipa',
      classId: 'cls-8a',
      meetingId: 'mtg-2',
      teacherId: 'guru-1',
      question: 'Apa fungsi xilem?',
      isOpen: false,
      createdAt: '2026-10-02T08:00:00Z',
      messages: [],
    },
  ];

  const allThreads = getDiscussionThreads(state, 'sub-ipa', 'cls-8a');
  assert.equal(allThreads.length, 2);
  assert.equal(allThreads[0].id, 't2'); // newest first

  const summary = getDiscussionSummaryForClass(
    state,
    'sub-ipa',
    'cls-8a',
    state.users.filter((u) => u.role === 'siswa')
  );
  assert.equal(summary.totalThreads, 2);
  assert.equal(summary.openThreads, 1);
  assert.equal(summary.totalStudentReplies, 2);
  assert.equal(summary.uniqueStudentsAnswered, 1);

  const stu1 = summary.rows.find((r) => r.studentId === 'stu-1')!;
  assert.equal(stu1.hasAnswered, true);
  assert.equal(stu1.answeredThreadsCount, 1);
  assert.equal(stu1.totalRepliesCount, 2);
  assert.equal(stu1.lastRepliedAt, '2026-10-01T08:20:00Z');

  const stu2 = summary.rows.find((r) => r.studentId === 'stu-2')!;
  assert.equal(stu2.hasAnswered, false);
  assert.equal(stu2.totalRepliesCount, 0);

  assert.equal(getStudentDiscussionReplyCount(state, 'sub-ipa', 'cls-8a', 'stu-1', 'mtg-1'), 2);
  assert.equal(getStudentDiscussionReplyCount(state, 'sub-ipa', 'cls-8a', 'stu-1', 'mtg-2'), 0);
  assert.equal(getInitials('Budi Cahyono, S.Pd.'), 'BC');
  assert.equal(getInitials('Nadia Kusuma'), 'NK');
});

test('parseQuizFromSpreadsheetText and parseQuizFromWordText import valid and flag invalid questions', () => {
  const spreadsheetSample = [
    'Pertanyaan,Opsi A,Opsi B,Opsi C,Opsi D,Kunci',
    '"Ibu kota Indonesia?",Jakarta,Bandung,Surabaya,Medan,A',
    '"2 x 6 = ?",10,11,12,14,3',
    '"Soal kurang opsi",Satu,Dua,,,B',
    '"Kunci salah",A1,B1,C1,D1,Z',
  ].join('\n');

  const sheetRes = parseQuizFromSpreadsheetText(spreadsheetSample);
  assert.equal(sheetRes.validCount, 2);
  assert.equal(sheetRes.errorCount, 2);
  assert.equal(sheetRes.validQuestions[0].correctIndex, 0);
  assert.equal(sheetRes.validQuestions[1].correctIndex, 2);
  assert.match(sheetRes.rows[2].error ?? '', /Keempat pilihan/);
  assert.match(sheetRes.rows[3].error ?? '', /Kunci jawaban/);

  const wordSample = [
    '1. Organel penghasil energi sel adalah...',
    'A. Ribosom',
    'B. Mitokondria',
    'C. Vakuola',
    'D. Dinding sel',
    'Kunci: B',
    '',
    '2. Lambang kimia air adalah...',
    'A. O2',
    'B. CO2',
    '*C. H2O',
    'D. NaCl',
    '',
    '3. Soal tanpa kunci?',
    'A. Satu',
    'B. Dua',
    'C. Tiga',
    'D. Empat',
  ].join('\n');

  const wordRes = parseQuizFromWordText(wordSample);
  assert.equal(wordRes.validCount, 2);
  assert.equal(wordRes.errorCount, 1);
  assert.equal(wordRes.validQuestions[0].correctIndex, 1);
  assert.equal(wordRes.validQuestions[1].correctIndex, 2);
  assert.match(wordRes.rows[2].error ?? '', /Kunci jawaban/);
});

test('getMeetingCompleteness accepts text-only discussion without meetUrl and validates prompt image URLs', () => {
  const state = createBaseState();
  const mtg = state.meetings[0];
  mtg.discussion = {
    scheduleText: 'Sepanjang minggu ini',
    topic: 'Mengapa sel tumbuhan tetap tegak tanpa tulang?',
  };
  assert.equal(getMeetingCompleteness(mtg).percent, 100);

  assert.equal(validatePromptImageUrl('').valid, true);
  assert.equal(validatePromptImageUrl('https://images.unsplash.com/photo-123.jpg').valid, true);
  assert.equal(validatePromptImageUrl('/src/assets/images/smp_subject_ipa_1798348020023.jpg').valid, true);
  assert.equal(validatePromptImageUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg==').valid, true);
  assert.equal(validatePromptImageUrl('data:image/png;base64,iVBORw0KGgo=').valid, true);
  assert.equal(validatePromptImageUrl('data:image/svg+xml;base64,PHN2Zz4=').valid, false);
  assert.equal(validatePromptImageUrl('http://insecure.example.com/a.jpg').valid, false);
  assert.equal(validatePromptImageUrl('javascript:alert(1)').valid, false);

  mtg.onlineMeet = { url: '', scheduleText: '', note: '' };
  assert.equal(getMeetingCompleteness(mtg).percent, 100);
});

test('evaluateJsonQuizSubmission auto-passes >= KKM and requires teacher verification below KKM to unlock remedial', () => {
  const state = createBaseState();
  state.attendanceRecords.push({ id: 'a1', meetingId: 'mtg-1', studentId: 'stu-1', status: 'hadir', recordedAt: '2026-10-01T08:00:00Z' });
  state.materialCompletions.push({ id: 'm1', meetingId: 'mtg-1', studentId: 'stu-1', completedAt: '2026-10-01T08:15:00Z' });
  state.assignmentSubmissions.push({ id: 't1', meetingId: 'mtg-1', studentId: 'stu-1', answerUrl: 'https://docs.google.com/document/d/1', note: '', submittedAt: '2026-10-01T09:00:00Z', score: null, feedback: '' });
  state.discussionParticipations.push({ id: 'd1', meetingId: 'mtg-1', studentId: 'stu-1', joinedAt: '2026-10-01T09:30:00Z', note: 'Setuju' });

  const questions = state.meetings[0].quiz.questions;

  // Skor 100 (>= KKM 75): langsung lulus & Pertemuan 2 terbuka
  const passEval = evaluateJsonQuizSubmission(questions, [0], 75);
  assert.equal(passEval.score, 100);
  assert.equal(passEval.passed, true);
  assert.equal(passEval.verificationStatus, 'verified');
  assert.equal(passEval.remedialUnlocked, false);

  state.quizAttempts = [
    {
      id: 'qz-pass',
      meetingId: 'mtg-1',
      studentId: 'stu-1',
      score: passEval.score,
      passed: passEval.passed,
      verificationStatus: passEval.verificationStatus,
      remedialUnlocked: passEval.remedialUnlocked,
      submittedAt: '2026-10-01T09:10:00Z',
      mode: 'json',
    },
  ];
  let progress = computeSubjectMeetingProgress(state, 'stu-1', 'sub-ipa', 'cls-8a');
  assert.equal(progress[0].activities.quiz, true);
  assert.equal(progress[1].isUnlocked, true);

  // Skor 0 (< KKM 75): pending verifikasi guru untuk buka remidi, Pertemuan 2 terkunci
  const failEval = evaluateJsonQuizSubmission(questions, [2], 75);
  assert.equal(failEval.score, 0);
  assert.equal(failEval.passed, false);
  assert.equal(failEval.verificationStatus, 'pending');
  assert.equal(failEval.remedialUnlocked, false);

  state.quizAttempts[0] = {
    ...state.quizAttempts[0],
    score: failEval.score,
    passed: failEval.passed,
    verificationStatus: failEval.verificationStatus,
    remedialUnlocked: failEval.remedialUnlocked,
  };
  progress = computeSubjectMeetingProgress(state, 'stu-1', 'sub-ipa', 'cls-8a');
  assert.equal(getQuizVerificationState(state.quizAttempts[0], 75), 'pending');
  assert.equal(progress[0].activities.quiz, false);
  assert.equal(progress[1].isUnlocked, false);

  // Guru membuka soal remidi (verificationStatus = 'verified', remedialUnlocked = true, passed = false)
  state.quizAttempts[0].verificationStatus = 'verified';
  state.quizAttempts[0].remedialUnlocked = true;
  progress = computeSubjectMeetingProgress(state, 'stu-1', 'sub-ipa', 'cls-8a');
  assert.equal(getQuizVerificationState(state.quizAttempts[0], 75), 'remedial');
  assert.equal(progress[1].isUnlocked, false);
});

test('validateQuizImageUrl accepts compressed data URLs, https URLs, and rejects SVG/http/js', () => {
  assert.equal(validateQuizImageUrl('').valid, true);
  assert.equal(validateQuizImageUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg==').valid, true);
  assert.equal(validateQuizImageUrl('data:image/png;base64,iVBORw0KGgo=').valid, true);
  assert.equal(validateQuizImageUrl('data:image/svg+xml;base64,PHN2Zz4=').valid, false);
  assert.equal(validateQuizImageUrl('https://cdn.example.com/diagram.png').valid, true);
  assert.equal(validateQuizImageUrl('http://cdn.example.com/diagram.png').valid, false);
  assert.equal(validateQuizImageUrl('javascript:alert(1)').valid, false);
});

test('deleteMeetingCascade removes the selected meeting and all linked records while keeping other meetings intact', () => {
  const state = createBaseState();
  state.attendanceRecords.push(
    { id: 'a1', meetingId: 'mtg-1', studentId: 'stu-1', status: 'hadir', recordedAt: '2026-10-01T08:00:00Z' },
    { id: 'a2', meetingId: 'mtg-2', studentId: 'stu-1', status: 'hadir', recordedAt: '2026-10-08T08:00:00Z' }
  );
  state.materialCompletions.push(
    { id: 'm1', meetingId: 'mtg-1', studentId: 'stu-1', completedAt: '2026-10-01T08:10:00Z' }
  );
  state.assignmentSubmissions.push(
    { id: 't1', meetingId: 'mtg-1', studentId: 'stu-1', answerUrl: 'https://docs.google.com/document/d/1', note: '', submittedAt: '2026-10-01T09:00:00Z', score: 90, feedback: 'Ok' }
  );
  state.quizAttempts.push(
    { id: 'q1', meetingId: 'mtg-1', studentId: 'stu-1', score: 100, passed: true, verificationStatus: 'verified', submittedAt: '2026-10-01T09:10:00Z', mode: 'json' }
  );
  state.discussionParticipations.push(
    { id: 'd1', meetingId: 'mtg-1', studentId: 'stu-1', joinedAt: '2026-10-01T09:20:00Z', note: 'Jawab' }
  );
  state.discussionThreads = [
    { id: 'thr-1', subjectId: 'sub-ipa', classId: 'cls-8a', meetingId: 'mtg-1', teacherId: 'g1', question: 'Q1?', isOpen: true, createdAt: '2026-10-01T08:00:00Z', messages: [] },
    { id: 'thr-2', subjectId: 'sub-ipa', classId: 'cls-8a', meetingId: 'mtg-2', teacherId: 'g1', question: 'Q2?', isOpen: true, createdAt: '2026-10-08T08:00:00Z', messages: [] },
  ];

  const after = deleteMeetingCascade(state, 'mtg-1');
  assert.deepEqual(after.meetings.map((m) => m.id), ['mtg-2']);
  assert.deepEqual(after.attendanceRecords.map((r) => r.id), ['a2']);
  assert.equal(after.materialCompletions.length, 0);
  assert.equal(after.assignmentSubmissions.length, 0);
  assert.equal(after.quizAttempts.length, 0);
  assert.equal(after.discussionParticipations.length, 0);
  assert.deepEqual(after.discussionThreads?.map((t) => t.id), ['thr-2']);

  // Remaining Pertemuan 2 becomes the first meeting and is unlocked automatically
  const progress = computeSubjectMeetingProgress(after, 'stu-1', 'sub-ipa', 'cls-8a');
  assert.equal(progress.length, 1);
  assert.equal(progress[0].meetingId, 'mtg-2');
  assert.equal(progress[0].isUnlocked, true);
});

test('buildShuffledQuiz is deterministic per seed, preserves original indices, and shuffles questions & options', () => {
  const questions = Array.from({ length: 6 }, (_, i) => ({
    id: `q-${i + 1}`,
    type: 'single' as const,
    question: `Pertanyaan ${i + 1}`,
    options: ['Opsi A', 'Opsi B', 'Opsi C', 'Opsi D'],
    correctIndex: i % 4,
  }));

  const firstRun = buildShuffledQuiz(questions, 'stu-1:mtg-1:1');
  const sameSeedRun = buildShuffledQuiz(questions, 'stu-1:mtg-1:1');
  assert.deepEqual(firstRun, sameSeedRun);

  // Every question and original option index is preserved exactly once
  assert.deepEqual(
    firstRun.map((item) => item.question.id).sort(),
    questions.map((q) => q.id).sort()
  );
  for (const item of firstRun) {
    assert.deepEqual(
      item.options.map((o) => o.originalIndex).sort((a, b) => a - b),
      [0, 1, 2, 3]
    );
  }

  // Different seeds produce different question/option orderings
  const differentOrders = new Set(
    Array.from({ length: 8 }, (_, idx) => {
      const s = buildShuffledQuiz(questions, `stu-${idx + 1}:mtg-1:1`);
      return s.map((x) => `${x.question.id}[${x.options.map((o) => o.originalIndex).join(',')}]`).join('|');
    })
  );
  assert.equal(differentOrders.size > 1, true);
});

test('varied quiz question types (single, multiple, true_false) validate, parse JSON, and grade accurately', () => {
  const multiTypeJson = JSON.stringify([
    {
      type: 'single',
      question: 'Ibu kota Indonesia?',
      options: ['Jakarta', 'Bandung', 'Surabaya', 'Medan'],
      correctIndex: 0,
    },
    {
      type: 'multiple',
      question: 'Pilih bilangan prima!',
      options: ['2', '4', '5', '9'],
      correctIndices: [0, 2],
    },
    {
      type: 'true_false',
      question: 'Air mendidih pada 100°C di tekanan normal.',
      correctIndex: 0,
    },
  ]);

  const parsed = parseQuizQuestionsJson(multiTypeJson);
  assert.equal(parsed.valid, true);
  assert.equal(parsed.questions.length, 3);
  assert.deepEqual(parsed.questions[2].options, ['Benar', 'Salah']);

  // Completeness checks
  for (const q of parsed.questions) {
    assert.equal(isQuizQuestionComplete(q), true);
  }
  assert.equal(
    isQuizQuestionComplete({
      id: 'bad-tf',
      type: 'true_false',
      question: 'Salah kunci',
      options: ['Benar', 'Salah'],
      correctIndex: 3,
    }),
    false
  );
  assert.equal(
    isQuizQuestionComplete({
      id: 'bad-mult',
      type: 'multiple',
      question: 'Kosong kunci',
      options: ['A', 'B', 'C', 'D'],
      correctIndex: 0,
      correctIndices: [],
    }),
    true // normalizeCorrectIndices safely falls back to correctIndex 0
  );

  const [qSingle, qMulti, qTf] = parsed.questions;
  assert.equal(isQuestionAnswerCorrect(qSingle, [0]), true);
  assert.equal(isQuestionAnswerCorrect(qSingle, [1]), false);
  // Multiple requires exact set match (order-independent)
  assert.equal(isQuestionAnswerCorrect(qMulti, [2, 0]), true);
  assert.equal(isQuestionAnswerCorrect(qMulti, [0]), false);
  assert.equal(isQuestionAnswerCorrect(qMulti, [0, 1, 2]), false);
  assert.equal(isQuestionAnswerCorrect(qTf, [0]), true);
  assert.equal(isQuestionAnswerCorrect(qTf, [1]), false);

  const allRight = evaluateJsonQuizSubmission(
    parsed.questions,
    { [qSingle.id]: [0], [qMulti.id]: [2, 0], [qTf.id]: [0] },
    75
  );
  assert.equal(allRight.score, 100);
  assert.equal(allRight.passed, true);
  assert.equal(allRight.verificationStatus, 'verified');

  const partial = evaluateJsonQuizSubmission(
    parsed.questions,
    { [qSingle.id]: [0], [qMulti.id]: [0], [qTf.id]: [0] },
    75
  );
  assert.equal(partial.score, 67);
  assert.equal(partial.passed, false);
  assert.equal(partial.verificationStatus, 'pending');

  // Invalid multiple JSON without valid correctIndices
  const badJson = parseQuizQuestionsJson(
    JSON.stringify([
      { type: 'multiple', question: 'Test?', options: ['A', 'B', 'C', 'D'], correctIndices: [] },
    ])
  );
  assert.equal(badJson.valid, false);
});

test('copyMeetingToTargets deep-clones meeting content with fresh IDs and ignores student records', () => {
  const state = createBaseState();
  state.classes.push({ id: 'cls-8b', name: 'VIII-B', gradeLevel: '8' });
  state.meetings[0].quiz.questions.push({
    id: 'q-mult',
    type: 'multiple',
    question: 'Pilih dua',
    options: ['A', 'B', 'C', 'D'],
    correctIndex: 0,
    correctIndices: [0, 2],
  });
  state.meetings[0].materials = [
    { id: 'mat-1', title: 'Video 1', description: 'Desc', url: 'https://youtu.be/abc123' },
  ];
  state.attendanceRecords.push({
    id: 'a1',
    meetingId: 'mtg-1',
    studentId: 'stu-1',
    status: 'hadir',
    recordedAt: '2026-10-01T08:00:00Z',
  });
  state.discussionThreads = [
    {
      id: 'thr-src',
      subjectId: 'sub-ipa',
      classId: 'cls-8a',
      meetingId: 'mtg-1',
      teacherId: 'guru-1',
      question: 'Tanya Jawab Sel',
      isOpen: true,
      createdAt: '2026-10-01T08:00:00Z',
      messages: [
        {
          id: 'msg-1',
          threadId: 'thr-src',
          authorId: 'stu-1',
          authorRole: 'siswa',
          content: 'Jawaban lama',
          createdAt: '2026-10-01T08:10:00Z',
        },
      ],
    },
  ];

  const { state: next, createdMeetings } = copyMeetingToTargets(
    state,
    'mtg-1',
    [
      { subjectId: 'sub-ipa', classId: 'cls-8b' },
      { subjectId: 'sub-ipa', classId: 'cls-8a' },
      { subjectId: 'sub-ipa', classId: 'cls-8b' }, // duplicate target ignored
    ],
    {
      teacherId: 'guru-1',
      includeDiscussionThread: true,
    }
  );

  assert.equal(createdMeetings.length, 2);
  const copy8b = createdMeetings.find((m) => m.classId === 'cls-8b')!;
  const copy8a = createdMeetings.find((m) => m.classId === 'cls-8a')!;

  assert.equal(copy8b.orderNumber, 1);
  assert.equal(copy8b.title, 'Pertemuan 1');
  assert.equal(copy8a.orderNumber, 3);
  assert.equal(copy8a.title, 'Pertemuan 1 (Salinan)');

  // Fresh IDs for meeting, materials, and quiz questions
  assert.notEqual(copy8b.id, 'mtg-1');
  assert.notEqual(copy8b.materials?.[0].id, 'mat-1');
  assert.notEqual(copy8b.quiz.questions[1].id, 'q-mult');
  assert.deepEqual(copy8b.quiz.questions[1].correctIndices, [0, 2]);

  // Mutating copied question options must not affect source
  copy8b.quiz.questions[1].options[0] = 'DIUBAH';
  assert.equal(state.meetings[0].quiz.questions[1].options[0], 'A');

  // Student records were not copied
  assert.equal(next.attendanceRecords.length, 1);

  // Fresh empty discussion threads created for both copies
  const threads8b = (next.discussionThreads ?? []).filter((t) => t.meetingId === copy8b.id);
  const threads8a = (next.discussionThreads ?? []).filter((t) => t.meetingId === copy8a.id);
  assert.equal(threads8b.length, 1);
  assert.equal(threads8b[0].messages.length, 0);
  assert.equal(threads8a.length, 1);
  assert.equal(threads8a[0].messages.length, 0);
});

test('serializeBackupJson and parseBackupJson round-trip full state and reject invalid backups', () => {
  const state = createBaseState();
  state.users.push({
    id: 'adm-1',
    name: 'Admin Sekolah',
    email: 'admin@sekolah.sch.id',
    role: 'super_admin',
    identifier: 'ADM-01',
    active: true,
  });

  const fixedTime = '2026-12-28T10:00:00.000Z';
  const filename = buildBackupFilename(state.config.schoolName, fixedTime);
  assert.equal(filename, 'backup-lms-smp-negeri-1-nusantara-2026-12-28.json');

  const json = serializeBackupJson(state, fixedTime);
  const parsed = parseBackupJson(json);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.envelope.schoolName, 'SMP Negeri 1 Nusantara');
    assert.equal(parsed.envelope.exportedAt, fixedTime);
    assert.equal(parsed.summary.totalUsers, state.users.length);
    assert.equal(parsed.summary.meetingsCount, state.meetings.length);
    assert.equal(parsed.state.users.length, state.users.length);
    assert.ok(parsed.state.users.every((u) => Boolean(u.passwordHash)));
  }

  // Raw LMSState JSON (without wrapper envelope) is also accepted
  const rawParsed = parseBackupJson(JSON.stringify(state));
  assert.equal(rawParsed.ok, true);

  // Reject empty / invalid JSON
  assert.equal(parseBackupJson('').ok, false);
  assert.equal(parseBackupJson('{rusak').ok, false);

  // Reject missing required array
  const broken = structuredClone(state) as unknown as Record<string, unknown>;
  delete broken.meetings;
  const brokenRes = parseBackupJson(JSON.stringify(broken));
  assert.equal(brokenRes.ok, false);

  // Reject backup without any active super_admin
  const noAdmin = createBaseState();
  const noAdminRes = parseBackupJson(JSON.stringify(noAdmin));
  assert.equal(noAdminRes.ok, false);
  if (!noAdminRes.ok) {
    assert.match(noAdminRes.error, /Super Admin/i);
  }
  assert.equal(summarizeLMSState(noAdmin).adminCount, 0);
});

test('buildParentRelationRows joins class, NIS, student name, and multiple parents sorted cleanly', () => {
  const state = createBaseState();
  state.classes.push({ id: 'cls-8b', name: 'VIII-B', gradeLevel: '8' });
  state.users.push(
    {
      id: 'stu-2',
      name: 'Bima Sakti',
      email: 'bima@siswa.sch.id',
      role: 'siswa',
      identifier: '00912346',
      classId: 'cls-8b',
      active: true,
    },
    {
      id: 'stu-3',
      name: 'Andini Putri',
      email: 'andini@siswa.sch.id',
      role: 'siswa',
      identifier: '00912347',
      classId: 'cls-8a',
      active: true,
    },
    {
      id: 'ortu-1',
      name: 'Zainal Abidin',
      email: 'zainal@wali.sch.id',
      role: 'orang_tua',
      identifier: 'WALI-1',
      linkedStudentIds: ['stu-1'],
      active: true,
    },
    {
      id: 'ortu-2',
      name: 'Ani Rahma',
      email: 'ani@wali.sch.id',
      role: 'orang_tua',
      identifier: 'WALI-2',
      linkedStudentIds: ['stu-1', 'stu-2'],
      active: true,
    }
  );

  const rows = buildParentRelationRows(state);
  assert.equal(rows.length, 3);
  // Sorted by class name (VIII-A before VIII-B), then student name (Alya before Andini)
  assert.equal(rows[0].className, 'VIII-A');
  assert.equal(rows[0].studentName, 'Alya Putri');
  assert.equal(rows[0].studentNis, '00912345');
  assert.equal(rows[0].parentNamesText, 'Ani Rahma, Zainal Abidin');

  assert.equal(rows[1].className, 'VIII-A');
  assert.equal(rows[1].studentName, 'Andini Putri');
  assert.equal(rows[1].parentNamesText, '');
  assert.equal(rows[1].parents.length, 0);

  assert.equal(rows[2].className, 'VIII-B');
  assert.equal(rows[2].studentName, 'Bima Sakti');
  assert.equal(rows[2].parentNamesText, 'Ani Rahma');
});

test('buildResetLMSState clears all school data while preserving config and active super_admin', () => {
  const state = createBaseState();
  state.users.push(
    {
      id: 'adm-1',
      name: 'Admin Utama',
      email: 'admin1@sekolah.sch.id',
      role: 'super_admin',
      identifier: 'ADM-01',
      active: true,
    },
    {
      id: 'adm-2',
      name: 'Admin Cadangan',
      email: 'admin2@sekolah.sch.id',
      role: 'super_admin',
      identifier: 'ADM-02',
      active: true,
    },
    {
      id: 'guru-1',
      name: 'Budi',
      email: 'budi@guru.sch.id',
      role: 'guru',
      identifier: '1985001',
      active: true,
    }
  );
  state.teacherAssignments.push({
    id: 'ta-1',
    teacherId: 'guru-1',
    subjectId: 'sub-ipa',
    classId: 'cls-8a',
  });
  state.attendanceRecords.push({
    id: 'a-1',
    meetingId: 'mtg-1',
    studentId: 'stu-1',
    status: 'hadir',
    recordedAt: '2026-10-01T08:00:00Z',
  });
  state.discussionThreads = [
    {
      id: 'thr-1',
      subjectId: 'sub-ipa',
      classId: 'cls-8a',
      teacherId: 'guru-1',
      question: 'Tanya?',
      isOpen: true,
      createdAt: '2026-10-01T08:00:00Z',
      messages: [],
    },
  ];

  const reset = buildResetLMSState(state, 'adm-2');
  assert.equal(reset.config.schoolName, state.config.schoolName);
  assert.equal(reset.users.length, 1);
  assert.equal(reset.users[0].id, 'adm-2');
  assert.equal(reset.users[0].active, true);
  assert.equal(reset.classes.length, 0);
  assert.equal(reset.subjects.length, 0);
  assert.equal(reset.teacherAssignments.length, 0);
  assert.equal(reset.meetings.length, 0);
  assert.equal(reset.attendanceRecords.length, 0);
  assert.equal(reset.materialCompletions.length, 0);
  assert.equal(reset.assignmentSubmissions.length, 0);
  assert.equal(reset.quizAttempts.length, 0);
  assert.equal(reset.discussionParticipations.length, 0);
  assert.equal(reset.discussionThreads?.length, 0);
});

test('buildTeacherAssignmentTableRows sorts by class, subject, and teacher', () => {
  const state = createBaseState();
  state.classes.push({ id: 'cls-8b', name: 'VIII-B', gradeLevel: '8' });
  state.subjects.push({ id: 'sub-bind', code: 'BIN', name: 'Bahasa Indonesia', description: '' });
  state.users.push(
    {
      id: 'guru-1',
      name: 'Zaki Rahman',
      email: 'zaki@guru.sch.id',
      role: 'guru',
      identifier: '1981',
      active: true,
    },
    {
      id: 'guru-2',
      name: 'Amalia Sari',
      email: 'amalia@guru.sch.id',
      role: 'guru',
      identifier: '1982',
      active: true,
    }
  );
  state.teacherAssignments.push(
    { id: 'ta-1', teacherId: 'guru-1', subjectId: 'sub-ipa', classId: 'cls-8b' },
    { id: 'ta-2', teacherId: 'guru-1', subjectId: 'sub-ipa', classId: 'cls-8a' },
    { id: 'ta-3', teacherId: 'guru-2', subjectId: 'sub-bind', classId: 'cls-8a' }
  );

  const rows = buildTeacherAssignmentTableRows(state);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].className, 'VIII-A');
  assert.equal(rows[0].subjectName, 'Bahasa Indonesia');
  assert.equal(rows[0].teacherName, 'Amalia Sari');
  assert.equal(rows[1].className, 'VIII-A');
  assert.equal(rows[1].subjectName, 'IPA');
  assert.equal(rows[1].teacherName, 'Zaki Rahman');
  assert.equal(rows[2].className, 'VIII-B');
  assert.equal(rows[2].subjectName, 'IPA');
});

test('buildHomeroomOverviewRows combines student, parents, class teachers, and learning progress', () => {
  const state = createBaseState();
  state.classes[0].homeroomTeacherId = 'guru-1';
  state.subjects.push({ id: 'sub-bind', code: 'BIN', name: 'Bahasa Indonesia', description: '' });
  state.users.push(
    {
      id: 'guru-1',
      name: 'Budi Santoso',
      email: 'budi@guru.sch.id',
      role: 'guru',
      identifier: '1985',
      active: true,
    },
    {
      id: 'guru-2',
      name: 'Siti Aminah',
      email: 'siti@guru.sch.id',
      role: 'guru',
      identifier: '1986',
      active: true,
    },
    {
      id: 'ortu-1',
      name: 'Hendra Putra',
      email: 'hendra@wali.sch.id',
      role: 'orang_tua',
      identifier: 'WALI-1',
      linkedStudentIds: ['stu-1'],
      active: true,
    }
  );
  state.teacherAssignments.push(
    { id: 'ta-1', teacherId: 'guru-1', subjectId: 'sub-ipa', classId: 'cls-8a' },
    { id: 'ta-2', teacherId: 'guru-1', subjectId: 'sub-bind', classId: 'cls-8a' },
    { id: 'ta-3', teacherId: 'guru-2', subjectId: 'sub-bind', classId: 'cls-8a' }
  );
  // Complete all 5 activities in mtg-1 (1 of 2 active meetings = 50%)
  state.attendanceRecords.push({ id: 'a1', meetingId: 'mtg-1', studentId: 'stu-1', status: 'hadir', recordedAt: '2026-10-01T08:00:00Z' });
  state.materialCompletions.push({ id: 'm1', meetingId: 'mtg-1', studentId: 'stu-1', completedAt: '2026-10-01T08:10:00Z' });
  state.assignmentSubmissions.push({ id: 't1', meetingId: 'mtg-1', studentId: 'stu-1', answerUrl: 'https://docs.google.com/document/d/1', note: '', submittedAt: '2026-10-01T08:20:00Z', score: 90, feedback: 'Baik' });
  state.quizAttempts.push({ id: 'q1', meetingId: 'mtg-1', studentId: 'stu-1', score: 100, passed: true, verificationStatus: 'verified', submittedAt: '2026-10-01T08:30:00Z', mode: 'json' });
  state.discussionParticipations.push({ id: 'd1', meetingId: 'mtg-1', studentId: 'stu-1', joinedAt: '2026-10-01T08:40:00Z', note: 'Aktif' });

  const rows = buildHomeroomOverviewRows(state);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].studentName, 'Alya Putri');
  assert.equal(rows[0].homeroomTeacherName, 'Budi Santoso');
  assert.equal(rows[0].parentNamesText, 'Hendra Putra');
  assert.equal(rows[0].teachingTeachers.length, 2);
  assert.deepEqual(rows[0].teachingTeachers[0].subjects, ['Bahasa Indonesia', 'IPA']);
  assert.equal(rows[0].teachingTeachers[1].teacherName, 'Siti Aminah');
  assert.equal(rows[0].overallProgressPercent, 50);
  assert.equal(rows[0].completedMeetingsCount, 1);
  assert.equal(rows[0].totalMeetingsCount, 2);
});

test('formatPromotedClassName, incrementAcademicYear, and suggestCohortCode handle Roman and Arabic formats', () => {
  assert.equal(formatPromotedClassName('VII-A', '8'), 'VIII-A');
  assert.equal(formatPromotedClassName('VIII-B', '9'), 'IX-B');
  assert.equal(formatPromotedClassName('7A', '8'), '8A');
  assert.equal(formatPromotedClassName('8-C', '9'), '9-C');
  assert.equal(incrementAcademicYear('2026/2027'), '2027/2028');
  assert.equal(incrementAcademicYear('2026'), '2026');
  assert.equal(suggestCohortCode(2026, 'VII-C'), '2026-C');
  assert.equal(suggestCohortCode(2027, '7A'), '2027-A');
});

test('previewClassPromotion and applyClassPromotion promote 7->8->9, graduate 9, keep cohortCode intact, and advance year', () => {
  const state = createBaseState();
  state.config.activeSemester = 'Genap';
  state.classes = [
    { id: 'c7', name: 'VII-A', gradeLevel: '7', cohortCode: '2026-A', entryYear: 2026 },
    { id: 'c8', name: '8B', gradeLevel: '8', cohortCode: '2025-B', entryYear: 2025 },
    { id: 'c9', name: 'IX-A', gradeLevel: '9', cohortCode: '2024-A', entryYear: 2024 },
    { id: 'calum', name: 'IX-Z', gradeLevel: '9', cohortCode: '2023-Z', isGraduated: true, graduatedYear: 2026 },
  ];

  const preview = previewClassPromotion(state.classes);
  assert.equal(preview.find((p) => p.classId === 'c7')?.nextName, 'VIII-A');
  assert.equal(preview.find((p) => p.classId === 'c8')?.nextName, '9B');
  assert.equal(preview.find((p) => p.classId === 'c9')?.action, 'graduate');
  assert.equal(preview.find((p) => p.classId === 'calum')?.action, 'skip');

  const result = applyClassPromotion(state, { advanceAcademicYear: true });
  assert.equal(result.promotedCount, 2);
  assert.equal(result.graduatedCount, 1);
  assert.equal(result.nextState.config.academicYear, '2027/2028');
  assert.equal(result.nextState.config.activeSemester, 'Ganjil');

  const c7After = result.nextState.classes.find((c) => c.id === 'c7')!;
  assert.equal(c7After.name, 'VIII-A');
  assert.equal(c7After.gradeLevel, '8');
  assert.equal(c7After.cohortCode, '2026-A');

  const c8After = result.nextState.classes.find((c) => c.id === 'c8')!;
  assert.equal(c8After.name, '9B');
  assert.equal(c8After.gradeLevel, '9');
  assert.equal(c8After.cohortCode, '2025-B');

  const c9After = result.nextState.classes.find((c) => c.id === 'c9')!;
  assert.equal(c9After.isGraduated, true);
  assert.equal(c9After.cohortCode, '2024-A');
});

test('getVisibleAnnouncementsForUser enforces strict targeting per role and pins first', () => {
  const state = createBaseState();
  state.classes = [
    { id: 'cls-7a', name: 'VII-A', gradeLevel: '7', cohortCode: '2026-A' },
    { id: 'cls-8a', name: 'VIII-A', gradeLevel: '8', cohortCode: '2025-A' },
    { id: 'cls-8b', name: 'VIII-B', gradeLevel: '8', cohortCode: '2025-B' },
  ];
  const admin = { id: 'adm', name: 'Admin', email: 'a@s.id', role: 'super_admin' as const, identifier: 'A1', active: true };
  const kepsek = { id: 'kp', name: 'Kepsek', email: 'k@s.id', role: 'kepala_sekolah' as const, identifier: 'K1', active: true };
  const guru = { id: 'g1', name: 'Guru', email: 'g@s.id', role: 'guru' as const, identifier: 'G1', active: true };
  const stu8a = { id: 's8a', name: 'Siswa 8A', email: 's8a@s.id', role: 'siswa' as const, identifier: '101', classId: 'cls-8a', active: true };
  const stu7a = { id: 's7a', name: 'Siswa 7A', email: 's7a@s.id', role: 'siswa' as const, identifier: '102', classId: 'cls-7a', active: true };
  const ortu = { id: 'o1', name: 'Ortu', email: 'o@s.id', role: 'orang_tua' as const, identifier: 'W1', linkedStudentIds: ['s8a'], active: true };
  state.users = [admin, kepsek, guru, stu8a, stu7a, ortu];
  state.teacherAssignments = [{ id: 'ta1', teacherId: 'g1', subjectId: 'sub-ipa', classId: 'cls-8a' }];
  state.announcements = [
    { id: 'a-all', title: 'Sekolah', content: 'Info', authorId: 'adm', authorName: 'Admin', authorRole: 'super_admin', targetScope: 'all', isPinned: false, createdAt: '2026-10-01T08:00:00Z' },
    { id: 'a-g8', title: 'Tingkat 8', content: 'Info', authorId: 'adm', authorName: 'Admin', authorRole: 'super_admin', targetScope: 'grade', targetGradeLevel: '8', isPinned: true, createdAt: '2026-10-01T07:00:00Z' },
    { id: 'a-8a', title: 'VIII-A', content: 'Info', authorId: 'g1', authorName: 'Guru', authorRole: 'guru', targetScope: 'class', targetClassId: 'cls-8a', createdAt: '2026-10-02T08:00:00Z' },
    { id: 'a-8b', title: 'VIII-B', content: 'Info', authorId: 'adm', authorName: 'Admin', authorRole: 'super_admin', targetScope: 'class', targetClassId: 'cls-8b', createdAt: '2026-10-03T08:00:00Z' },
  ];

  // Admin & Kepsek see all, pinned first
  assert.deepEqual(getVisibleAnnouncementsForUser(state, admin).map((a) => a.id), ['a-g8', 'a-8b', 'a-8a', 'a-all']);
  assert.equal(getVisibleAnnouncementsForUser(state, kepsek).length, 4);

  // Guru assigned to cls-8a (grade 8) sees all, grade 8, and 8A (not 8B)
  assert.deepEqual(getVisibleAnnouncementsForUser(state, guru).map((a) => a.id), ['a-g8', 'a-8a', 'a-all']);

  // Student 8A sees all, grade 8, and 8A (not 8B)
  assert.deepEqual(getVisibleAnnouncementsForUser(state, stu8a).map((a) => a.id), ['a-g8', 'a-8a', 'a-all']);

  // Student 7A sees only school-wide
  assert.deepEqual(getVisibleAnnouncementsForUser(state, stu7a).map((a) => a.id), ['a-all']);

  // Parent linked to 8A sees all, grade 8, and 8A
  assert.deepEqual(getVisibleAnnouncementsForUser(state, ortu).map((a) => a.id), ['a-g8', 'a-8a', 'a-all']);

  // Delete permissions
  assert.equal(canUserDeleteAnnouncement(admin, state.announcements[3]), true);
  assert.equal(canUserDeleteAnnouncement(guru, state.announcements[2]), true);
  assert.equal(canUserDeleteAnnouncement(guru, state.announcements[3]), false);
  assert.equal(canUserDeleteAnnouncement(stu8a, state.announcements[0]), false);
});

test('backup, restore, and reset preserve or clear announcements cleanly', () => {
  const state = createBaseState();
  state.users.push({
    id: 'adm-1',
    name: 'Admin',
    email: 'admin@sekolah.sch.id',
    role: 'super_admin',
    identifier: 'ADM-1',
    active: true,
  });
  state.announcements = [
    {
      id: 'ann-1',
      title: 'Info Penting',
      content: 'Ujian dimulai Senin.',
      authorId: 'adm-1',
      authorName: 'Admin',
      authorRole: 'super_admin',
      targetScope: 'all',
      createdAt: '2026-10-01T08:00:00Z',
    },
  ];

  assert.equal(summarizeLMSState(state).announcementsCount, 1);

  const json = serializeBackupJson(state);
  const parsed = parseBackupJson(json);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.state.announcements?.length, 1);
    assert.equal(parsed.summary.announcementsCount, 1);
  }

  // Legacy backup without announcements still parses cleanly
  const legacyObj = JSON.parse(json) as { state: Record<string, unknown> };
  delete legacyObj.state.announcements;
  const legacyParsed = parseBackupJson(JSON.stringify(legacyObj));
  assert.equal(legacyParsed.ok, true);
  if (legacyParsed.ok) {
    assert.deepEqual(legacyParsed.state.announcements, []);
  }

  const reset = buildResetLMSState(state, 'adm-1');
  assert.deepEqual(reset.announcements, []);
});

test('calendar helpers handle Sat/Sun weekends, Monday-first grid, drag-and-drop duration, and holiday warnings', () => {
  // 2026-12-26 is Saturday, 2026-12-27 is Sunday, 2026-12-28 is Monday
  assert.equal(isWeekendDate('2026-12-26'), true);
  assert.equal(isWeekendDate('2026-12-27'), true);
  assert.equal(isWeekendDate('2026-12-28'), false);

  const cells = buildMonthGridCells(2026, 11, '2026-12-28');
  // December 2026 starts on Tuesday (2026-12-01), so grid starts Monday 2026-11-30
  assert.equal(cells[0].dateStr, '2026-11-30');
  assert.equal(cells[0].isCurrentMonth, false);
  assert.equal(cells[1].dateStr, '2026-12-01');
  assert.equal(cells[1].isCurrentMonth, true);
  assert.equal(cells.find((c) => c.dateStr === '2026-12-28')?.isToday, true);
  assert.equal(cells.find((c) => c.dateStr === '2026-12-26')?.isWeekend, true);

  // Drag & drop preserves multi-day duration (5-day event Dec 7–11 -> Dec 14–18)
  const ev = {
    id: 'e1',
    title: 'SAS Ganjil',
    startDate: '2026-12-07',
    endDate: '2026-12-11',
    category: 'exam' as const,
    targetScope: 'all' as const,
    createdAt: '2026-07-01T00:00:00Z',
  };
  const moved = moveCalendarEventToDate(ev, '2026-12-14');
  assert.equal(moved.startDate, '2026-12-14');
  assert.equal(moved.endDate, '2026-12-18');

  const holidays = [
    {
      id: 'h1',
      title: 'Hari Raya Natal',
      startDate: '2026-12-25',
      endDate: '2026-12-25',
      category: 'national_holiday' as const,
      targetScope: 'all' as const,
      createdAt: '2026-01-01T00:00:00Z',
    },
  ];
  assert.match(getHolidayWarningForDate('2026-12-25', holidays) ?? '', /Hari Raya Natal/);
  assert.match(getHolidayWarningForDate('2026-12-26', holidays) ?? '', /Sabtu/);
  assert.equal(getHolidayWarningForDate('2026-12-28', holidays), null);

  // Merging duplicates does not add extra copies
  const merged1 = mergeNationalHolidayEvents(holidays, [
    ...holidays,
    { ...holidays[0], id: 'h2', startDate: '2026-12-24', title: 'Cuti Bersama Natal' },
  ]);
  assert.equal(merged1.addedCount, 1);
  assert.equal(merged1.merged.length, 2);
});

test('calendar visibility, derived meetings, and backup/reset support calendarEvents cleanly', () => {
  const state = createBaseState();
  state.classes = [
    { id: 'cls-7a', name: 'VII-A', gradeLevel: '7' },
    { id: 'cls-8a', name: 'VIII-A', gradeLevel: '8' },
  ];
  const admin = { id: 'adm-1', name: 'Admin', email: 'a@s.id', role: 'super_admin' as const, identifier: 'A1', active: true };
  const stu8a = { id: 'stu-8a', name: 'Siswa 8A', email: 's8@s.id', role: 'siswa' as const, identifier: '101', classId: 'cls-8a', active: true };
  const stu7a = { id: 'stu-7a', name: 'Siswa 7A', email: 's7@s.id', role: 'siswa' as const, identifier: '102', classId: 'cls-7a', active: true };
  state.users = [admin, stu8a, stu7a];
  state.calendarEvents = [
    { id: 'c1', title: 'Semua', startDate: '2026-12-01', endDate: '2026-12-01', category: 'academic', targetScope: 'all', createdAt: '2026-07-01T00:00:00Z' },
    { id: 'c2', title: 'Khusus 8', startDate: '2026-12-02', endDate: '2026-12-02', category: 'exam', targetScope: 'grade', targetGradeLevel: '8', createdAt: '2026-07-01T00:00:00Z' },
  ];

  assert.equal(getVisibleCalendarEventsForUser(state, admin).length, 2);
  assert.deepEqual(getVisibleCalendarEventsForUser(state, stu8a).map((e) => e.id), ['c1', 'c2']);
  assert.deepEqual(getVisibleCalendarEventsForUser(state, stu7a).map((e) => e.id), ['c1']);

  const stu8Items = getDerivedMeetingCalendarItems(state, stu8a);
  assert.ok(stu8Items.length > 0);
  const stu7Items = getDerivedMeetingCalendarItems(state, stu7a);
  assert.equal(stu7Items.length, 0);

  assert.equal(summarizeLMSState(state).calendarEventsCount, 2);
  const json = serializeBackupJson(state);
  const parsed = parseBackupJson(json);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.state.calendarEvents?.length, 2);
  }

  // Legacy backup without calendarEvents
  const legacyObj = JSON.parse(json) as { state: Record<string, unknown> };
  delete legacyObj.state.calendarEvents;
  const legacyParsed = parseBackupJson(JSON.stringify(legacyObj));
  assert.equal(legacyParsed.ok, true);
  if (legacyParsed.ok) {
    assert.deepEqual(legacyParsed.state.calendarEvents, []);
  }

  assert.deepEqual(buildResetLMSState(state, 'adm-1').calendarEvents, []);
});

test('normalizeSessionPolicy clamps invalid values safely to recommended bounds', () => {
  assert.deepEqual(normalizeSessionPolicy(undefined), DEFAULT_SESSION_POLICY);
  assert.deepEqual(
    normalizeSessionPolicy({
      enabled: false,
      studentParentMaxDays: 99,
      staffMaxHours: 0,
      staffIdleMinutes: 9999,
    }),
    {
      enabled: false,
      studentParentMaxDays: 30,
      staffMaxHours: 1,
      staffIdleMinutes: 480,
    }
  );
});

test('evaluateSessionExpiry enforces role-specific max duration and staff idle timeout', () => {
  const base = Date.parse('2026-12-29T08:00:00.000Z');
  const meta = {
    userId: 'u1',
    loginAt: new Date(base).toISOString(),
    lastActiveAt: new Date(base).toISOString(),
    sharedDevice: false,
  };
  const policy = {
    enabled: true,
    studentParentMaxDays: 14,
    staffMaxHours: 24,
    staffIdleMinutes: 180,
  };

  // Student stays signed in after 13 days even with no activity updates
  assert.equal(
    evaluateSessionExpiry(meta, 'siswa', policy, base + 13 * 24 * 60 * 60 * 1000).expired,
    false
  );
  // Student expires at 14 days
  const stuExpired = evaluateSessionExpiry(meta, 'siswa', policy, base + 14 * 24 * 60 * 60 * 1000);
  assert.equal(stuExpired.expired, true);
  assert.equal(stuExpired.reason, 'max_duration');

  // Parent follows same student/parent duration
  assert.equal(
    evaluateSessionExpiry(meta, 'orang_tua', policy, base + 14 * 24 * 60 * 60 * 1000).reason,
    'max_duration'
  );

  // Staff expires on idle timeout after 180 minutes
  const staffIdle = evaluateSessionExpiry(meta, 'guru', policy, base + 180 * 60 * 1000);
  assert.equal(staffIdle.expired, true);
  assert.equal(staffIdle.reason, 'idle_timeout');

  // Staff stays active if lastActiveAt is recent (< 180m) and total < 24h
  const activeMeta = { ...meta, lastActiveAt: new Date(base + 22 * 60 * 60 * 1000).toISOString() };
  assert.equal(
    evaluateSessionExpiry(activeMeta, 'super_admin', policy, base + 23 * 60 * 60 * 1000).expired,
    false
  );
  // Staff expires at 24h even if recently active
  const maxMeta = { ...meta, lastActiveAt: new Date(base + 23.9 * 60 * 60 * 1000).toISOString() };
  const staffMax = evaluateSessionExpiry(maxMeta, 'kepala_sekolah', policy, base + 24 * 60 * 60 * 1000);
  assert.equal(staffMax.expired, true);
  assert.equal(staffMax.reason, 'max_duration');

  // Disabled policy never expires
  assert.equal(
    evaluateSessionExpiry(meta, 'guru', { ...policy, enabled: false }, base + 365 * 24 * 60 * 60 * 1000).expired,
    false
  );
});

test('resolveSchoolLogoUrl mengonversi tautan berbagi Google Drive dan mempertahankan URL langsung', () => {
  assert.equal(resolveSchoolLogoUrl(''), '');
  assert.equal(
    resolveSchoolLogoUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrSt/view?usp=sharing'),
    'https://drive.google.com/thumbnail?id=1AbCdEfGhIjKlMnOpQrSt&sz=w256'
  );
  assert.equal(
    resolveSchoolLogoUrl('https://drive.google.com/open?id=1XyZ987654321'),
    'https://drive.google.com/thumbnail?id=1XyZ987654321&sz=w256'
  );
  assert.equal(
    resolveSchoolLogoUrl('https://sekolah.sch.id/assets/logo.png'),
    'https://sekolah.sch.id/assets/logo.png'
  );
});




