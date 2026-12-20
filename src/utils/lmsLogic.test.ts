import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_USER_PASSWORD,
  authenticateUser,
  buildCsvContent,
  buildUserImportTemplate,
  calculateQuizScore,
  computeOverallSubjectPercent,
  computeSubjectMeetingProgress,
  detectLinkSource,
  getMeetingCompleteness,
  getMeetingMaterials,
  getMeetingMinQuizScore,
  getQuizVerificationState,
  hashPasswordLocal,
  isQuizAttemptPassing,
  parseQuizQuestionsJson,
  parseUserImportText,
  validateHttpsUrl,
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
  assert.deepEqual(progress[0].missingLabels, ['Diskusi (Live Meet)']);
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
  assert.match(progress[0].missingLabels.join(', '), /Menunggu verifikasi guru/i);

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
    'nama,email,nisn,kelas\nBima Sakti,bima@siswa.sch.id,00999991,VIII-A\nDup User,alya@siswa.sch.id,00999992,VIII-A\nBad Class,cici@siswa.sch.id,00999993,IX-Z',
    'siswa',
    state.users,
    state.classes
  );
  assert.equal(siswaParsed.validCount, 1);
  assert.equal(siswaParsed.errorCount, 2);
  assert.equal(siswaParsed.rows[0].classId, 'cls-8a');

  const ortuParsed = parseUserImportText(
    'nama,email,id_wali,nisn_atau_email_anak\nPak Budi,pakbudi@wali.sch.id,WALI-9,00912345|tidakada@siswa.sch.id',
    'orang_tua',
    state.users,
    state.classes
  );
  assert.equal(ortuParsed.validCount, 1);
  assert.deepEqual(ortuParsed.rows[0].linkedStudentIds, ['stu-1']);
  assert.deepEqual(ortuParsed.rows[0].unmatchedChildRefs, ['tidakada@siswa.sch.id']);
});

test('authenticateUser verifies username/email/identifier, password hash, and active flag', () => {
  const users = [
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
  ];

  assert.equal(authenticateUser(users, 'budi.guru', 'Rahasia123').ok, true);
  assert.equal(authenticateUser(users, 'budi@guru.sch.id', 'Rahasia123').ok, true);
  assert.equal(authenticateUser(users, '1981001', 'Rahasia123').ok, true);
  assert.equal(authenticateUser(users, 'budi.guru', 'salah').ok, false);
  assert.equal(authenticateUser(users, 'offuser', DEFAULT_USER_PASSWORD).ok, false);
  assert.equal(authenticateUser(users, '', 'Rahasia123').ok, false);
  assert.equal(authenticateUser(users, 'budi.guru', '').ok, false);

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

  // Header-aware CSV with custom username & password in custom column order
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
  assert.match(headerAware.rows[4].error ?? '', /ID\/NIP\/NISN/i);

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
  assert.equal(authenticateUser(users, 'budi.guru', '  Rahasia123  ').ok, true);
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
