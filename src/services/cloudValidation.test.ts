import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_LMS_STATE } from '../data/seedData';
import type { LMSState, UserAccount } from '../types/lms';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  parseCloudErrorMessage,
  sanitizeMemberDoc,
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
