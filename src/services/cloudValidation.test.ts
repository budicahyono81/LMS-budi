import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_LMS_STATE } from '../data/seedData';
import type { LMSState, UserAccount } from '../types/lms';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  buildMemberRoleIndexDoc,
  encodeEmailKey,
  parseCloudErrorMessage,
  sanitizeMemberDoc,
  stripUndefined,
  validateStateForCloud,
} from './cloudValidation';

function cloneState(): LMSState {
  return structuredClone(INITIAL_LMS_STATE);
}

test('INITIAL_LMS_STATE lolos validasi cloud tanpa kendala', () => {
  const issues = validateStateForCloud(INITIAL_LMS_STATE);
  assert.deepEqual(issues, []);
});

test('validateStateForCloud mendeteksi URL logo base64 panjang, ID tidak valid, dan tanggal salah', () => {
  const state = cloneState();
  state.config.schoolLogoUrl = `data:image/png;base64,${'A'.repeat(700)}`;
  state.users[0].id = 'usr invalid id';
  state.users[0].linkedStudentIds = Array.from({ length: 12 }, (_, i) => `stu-${i}`);
  state.calendarEvents![0].startDate = '01-01-2026';
  state.discussionThreads![0].promptImageUrl = `https://example.com/${'x'.repeat(610)}`;

  const issues = validateStateForCloud(state);
  assert.ok(issues.some((i) => i.collection === 'schools' && i.field === 'schoolLogoUrl'));
  assert.ok(issues.some((i) => i.collection === 'members' && i.field === 'id'));
  assert.ok(issues.some((i) => i.collection === 'members' && i.field === 'linkedStudentIds'));
  assert.ok(issues.some((i) => i.collection === 'calendarEvents' && i.field === 'startDate'));
  assert.ok(issues.some((i) => i.collection === 'discussionThreads' && i.field === 'promptImageUrl'));
});

test('sanitizeMemberDoc menghapus undefined, membatasi linkedStudentIds, dan menormalkan email', () => {
  const user: UserAccount = {
    id: 'usr-ortu-test',
    name: '  Wali Murid  ',
    email: '  WALI@Sekolah.ID ',
    username: undefined,
    role: 'orang_tua',
    identifier: ' W-01 ',
    linkedStudentIds: Array.from({ length: 15 }, (_, i) => `usr-siswa-${i}`),
    active: true,
  };
  const doc = sanitizeMemberDoc(user);
  assert.equal(doc.name, 'Wali Murid');
  assert.equal(doc.email, 'wali@sekolah.id');
  assert.equal('username' in doc, false);
  assert.equal('uid' in doc, false);
  assert.equal((doc.linkedStudentIds as string[]).length, 10);
});

test('parseCloudErrorMessage menampilkan kode, koleksi, dan saran akun admin yang tepat', () => {
  const permMismatch = parseCloudErrorMessage(
    new Error(
      JSON.stringify({
        code: 'permission-denied',
        error: 'Missing or insufficient permissions.',
        path: 'schools/smp-nusantara-1/members [usr-admin-1]',
        authInfo: { email: 'userbiasa@gmail.com' },
      })
    )
  );
  assert.equal(permMismatch.code, 'permission-denied');
  assert.equal(permMismatch.path, 'schools/smp-nusantara-1/members [usr-admin-1]');
  assert.ok(permMismatch.userMessage.includes('userbiasa@gmail.com'));
  assert.ok(permMismatch.userMessage.includes(BOOTSTRAPPED_ADMIN_EMAIL));
  assert.ok(permMismatch.userMessage.includes('schools/smp-nusantara-1/members'));

  const domainErr = parseCloudErrorMessage({ code: 'auth/unauthorized-domain', message: 'Unauthorized domain' });
  assert.equal(domainErr.code, 'auth/unauthorized-domain');
  assert.ok(domainErr.userMessage.includes('Authorized domains'));

  const quotaErr = parseCloudErrorMessage(new Error('Quota exceeded for write ops'));
  assert.equal(quotaErr.code, 'resource-exhausted');
  assert.ok(quotaErr.userMessage.includes('Kuota harian'));

  const offlineErr = parseCloudErrorMessage(
    new Error(JSON.stringify({ code: 'unavailable', error: 'the client is offline', path: 'schools/smp-nusantara-1' }))
  );
  assert.equal(offlineErr.code, 'unavailable');
  assert.ok(offlineErr.userMessage.includes('Tidak dapat terhubung'));
});

test('encodeEmailKey bersifat deterministik, unik, dan selalu sesuai format ID Firestore', () => {
  const k1 = encodeEmailKey('  Budi.Guru@SMP.Sch.ID ');
  const k2 = encodeEmailKey('budi.guru@smp.sch.id');
  const k3 = encodeEmailKey('budi.guru2@smp.sch.id');
  const kLong = encodeEmailKey(`${'nama.sangat.panjang.'.repeat(6)}@sekolah.sch.id`);

  assert.equal(k1, k2);
  assert.notEqual(k1, k3);
  assert.match(k1, /^[a-zA-Z0-9_-]{1,128}$/);
  assert.match(k3, /^[a-zA-Z0-9_-]{1,128}$/);
  assert.match(kLong, /^[a-zA-Z0-9_-]{1,128}$/);
});

test('buildMemberRoleIndexDoc menormalkan email dan membatasi relasi anak hanya untuk orang_tua', () => {
  const parent: UserAccount = {
    id: 'usr-ortu-1',
    name: 'Wali Satu',
    email: '  WALI1@Sekolah.ID ',
    role: 'orang_tua',
    identifier: 'W-1',
    linkedStudentIds: Array.from({ length: 14 }, (_, i) => `stu-${i}`),
    active: true,
  };
  const parentDoc = buildMemberRoleIndexDoc(parent);
  assert.equal(parentDoc.email, 'wali1@sekolah.id');
  assert.equal(parentDoc.memberId, 'usr-ortu-1');
  assert.equal(parentDoc.role, 'orang_tua');
  assert.equal((parentDoc.linkedStudentIds as string[]).length, 10);

  const teacher: UserAccount = {
    id: 'usr-guru-1',
    name: 'Guru Satu',
    email: 'GURU1@Sekolah.ID',
    role: 'guru',
    identifier: '198501',
    linkedStudentIds: ['stu-1'],
    active: true,
  };
  const teacherDoc = buildMemberRoleIndexDoc(teacher);
  assert.equal(teacherDoc.email, 'guru1@sekolah.id');
  assert.equal(teacherDoc.role, 'guru');
  assert.deepEqual(teacherDoc.linkedStudentIds, []);
});

test('stripUndefined menghapus field undefined tanpa merusak instance objek seperti FieldValue/serverTimestamp', () => {
  class FakeFieldValue {
    _methodName = 'serverTimestamp';
  }
  const sentinel = new FakeFieldValue();
  const date = new Date('2027-01-02T00:00:00.000Z');
  const cleaned = stripUndefined({
    name: 'LMS Pawitikra',
    empty: undefined,
    nested: { ok: true, drop: undefined },
    updatedAt: sentinel,
    checkedAt: date,
  });

  assert.equal('empty' in cleaned, false);
  assert.equal('drop' in cleaned.nested, false);
  assert.equal(cleaned.updatedAt, sentinel);
  assert.equal(cleaned.updatedAt instanceof FakeFieldValue, true);
  assert.equal(cleaned.checkedAt, date);
});


