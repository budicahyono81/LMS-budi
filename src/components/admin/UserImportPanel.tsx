import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  FileSpreadsheet,
  RefreshCw,
  X,
} from 'lucide-react';
import type { SchoolClass, UserAccount } from '../../types/lms';
import {
  DEFAULT_USER_PASSWORD,
  ROLE_LABELS,
  buildCsvContent,
  buildUserImportTemplate,
  createId,
  generateTemporaryPassword,
  parseUserImportText,
  type ImportableUserRole,
} from '../../utils/lmsLogic';

interface UserImportPanelProps {
  existingUsers: UserAccount[];
  classes: SchoolClass[];
  onImportUsers: (newUsers: UserAccount[], role: ImportableUserRole, linkedRelationsCount: number) => void;
  onNotify: (message: string, variant?: 'success' | 'error' | 'info') => void;
  onClose: () => void;
}

interface ImportedCredentialRow {
  name: string;
  username: string;
  email: string;
  identifier: string;
  password: string;
  roleLabel: string;
}

const IMPORT_ROLES: ImportableUserRole[] = ['guru', 'siswa', 'orang_tua'];

export function UserImportPanel({
  existingUsers,
  classes,
  onImportUsers,
  onNotify,
  onClose,
}: UserImportPanelProps) {
  const [importRole, setImportRole] = useState<ImportableUserRole>('guru');
  const [rawText, setRawText] = useState('');
  const [defaultPassword, setDefaultPassword] = useState(DEFAULT_USER_PASSWORD);
  const [lastImportedCreds, setLastImportedCreds] = useState<ImportedCredentialRow[]>([]);

  const trimmedDefaultPassword = defaultPassword.trim();
  const defaultPasswordInvalid =
    trimmedDefaultPassword.length > 0 && trimmedDefaultPassword.length < 6;

  const parsed = useMemo(
    () => parseUserImportText(rawText, importRole, existingUsers, classes, defaultPassword),
    [rawText, importRole, existingUsers, classes, defaultPassword]
  );

  const templateText = useMemo(
    () => buildUserImportTemplate(importRole, classes),
    [importRole, classes]
  );

  const handleSwitchRole = (role: ImportableUserRole) => {
    setImportRole(role);
    setRawText('');
    setLastImportedCreds([]);
  };

  const handleUseExample = () => {
    setRawText(templateText);
    setLastImportedCreds([]);
  };

  const handleCopyTemplate = async () => {
    try {
      await navigator.clipboard.writeText(templateText);
      onNotify(`Template CSV ${ROLE_LABELS[importRole]} disalin.`);
    } catch {
      onNotify('Tidak dapat menyalin otomatis. Gunakan tombol Gunakan Contoh.', 'info');
    }
  };

  const handleCopyCredentials = async () => {
    if (lastImportedCreds.length === 0) return;
    const csv = buildCsvContent(
      ['Nama', 'Peran', 'Username', 'Email', 'ID/NIP/NISN', 'Password'],
      lastImportedCreds.map((c) => [
        c.name,
        c.roleLabel,
        c.username,
        c.email,
        c.identifier,
        c.password,
      ])
    ).replace(/^\uFEFF/, '');
    try {
      await navigator.clipboard.writeText(csv);
      onNotify('Daftar username & password hasil import disalin ke clipboard.');
    } catch {
      onNotify('Salin kredensial secara manual dari tabel ringkasan.', 'info');
    }
  };

  const handleConfirmImport = () => {
    const validRows = parsed.rows.filter((r) => !r.error);
    if (validRows.length === 0) {
      onNotify('Belum ada baris valid untuk diimport.', 'error');
      return;
    }

    const newUsers: UserAccount[] = validRows.map((row) => ({
      id: createId('usr'),
      name: row.name,
      email: row.email,
      username: row.username,
      passwordHash: row.passwordHash,
      passwordUpdatedAt: new Date().toISOString(),
      role: row.role,
      identifier: row.identifier,
      classId: row.role === 'siswa' ? row.classId : undefined,
      linkedStudentIds: row.role === 'orang_tua' ? row.linkedStudentIds : undefined,
      active: true,
    }));

    const creds: ImportedCredentialRow[] = validRows.map((row) => ({
      name: row.name,
      username: row.username,
      email: row.email,
      identifier: row.identifier,
      password: row.effectivePassword,
      roleLabel: ROLE_LABELS[row.role],
    }));

    const linkedRelationsCount =
      importRole === 'orang_tua'
        ? validRows.reduce((acc, row) => acc + row.linkedStudentIds.length, 0)
        : 0;

    onImportUsers(newUsers, importRole, linkedRelationsCount);
    setLastImportedCreds(creds);
    setRawText('');
  };

  const formatHint =
    importRole === 'guru'
      ? 'nama, email, nip, password (opsional)'
      : importRole === 'siswa'
        ? `nama, email, nisn, kelas, password (tersedia: ${classes.map((c) => c.name).join(', ') || '—'})`
        : 'nama, email, id_wali, nisn_atau_email_anak, password (opsional)';

  return (
    <section
      aria-label="Import Massal Akun Pengguna"
      className="bg-white border border-teal-200 rounded-xl p-5 space-y-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 inline-flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-teal-700" aria-hidden="true" />
            <span>Import Akun Massal (Tempel Data CSV / Excel)</span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Ringan tanpa unggah berkas: cukup tempel baris CSV atau copy-paste langsung dari Excel / Google Sheets.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup panel import akun"
          className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Pilihan peran yang diimport */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
          {IMPORT_ROLES.map((role) => (
            <button
              key={role}
              type="button"
              onClick={() => handleSwitchRole(role)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                importRole === role
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Import {ROLE_LABELS[role]}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleUseExample}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            Gunakan Contoh
          </button>
          <button
            type="button"
            onClick={handleCopyTemplate}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Salin Template</span>
          </button>
        </div>
      </div>

      {/* Password default untuk akun hasil import */}
      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
          <div className="md:col-span-5 space-y-1.5">
            <label htmlFor="bulk-import-default-pw" className="block text-xs font-medium text-slate-700">
              Kata Sandi Default Import (Min. 6 karakter)
            </label>
            <input
              id="bulk-import-default-pw"
              type="text"
              value={defaultPassword}
              onChange={(e) => setDefaultPassword(e.target.value)}
              placeholder={DEFAULT_USER_PASSWORD}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono focus:border-teal-700 focus:outline-none"
            />
            {defaultPasswordInvalid && (
              <p role="alert" className="text-[11px] text-red-700">
                Kata sandi default minimal 6 karakter.
              </p>
            )}
          </div>
          <div className="md:col-span-7 flex flex-col justify-between gap-2 md:pt-5">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setDefaultPassword(DEFAULT_USER_PASSWORD)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Default ({DEFAULT_USER_PASSWORD})
              </button>
              <button
                type="button"
                onClick={() => setDefaultPassword(generateTemporaryPassword())}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>Buat Sandi Acak</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              Dipakai otomatis jika kolom <span className="font-mono">password</span> kosong di CSV. Kolom <span className="font-mono">username</span> opsional (default dari bagian depan email).
            </p>
          </div>
        </div>
      </div>

      {/* Format & Textarea */}
      <div className="space-y-1.5">
        <label htmlFor="bulk-import-textarea" className="block text-xs font-medium text-slate-700">
          Format kolom: <span className="font-mono text-slate-900">{formatHint}</span>
        </label>
        <textarea
          id="bulk-import-textarea"
          rows={5}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder={templateText}
          className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs font-mono leading-relaxed focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
        />
        {importRole === 'orang_tua' && (
          <p className="text-[11px] text-slate-500">
            Kolom ke-4 opsional. Isi NISN atau email siswa yang sudah terdaftar untuk menautkan relasi Orang Tua ↔ Siswa secara otomatis (gunakan <span className="font-mono">|</span> untuk lebih dari 1 anak).
          </p>
        )}
      </div>

      {/* Ringkasan kredensial akun yang baru saja diimport */}
      {lastImportedCreds.length > 0 && (
        <div
          aria-label="Kredensial akun hasil import"
          className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-emerald-900">
                {lastImportedCreds.length} akun berhasil ditambahkan dengan password
              </p>
              <p className="text-[11px] text-emerald-800">
                Salin dan bagikan username serta kata sandi berikut agar pengguna dapat langsung masuk ke portal sekolah.
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyCredentials}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#115E59] cursor-pointer whitespace-nowrap"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Salin Semua (CSV)</span>
            </button>
          </div>

          <div className="border border-emerald-200 bg-white rounded-lg overflow-x-auto max-h-48 overflow-y-auto">
            <table className="w-full text-xs text-left min-w-[460px]">
              <thead className="bg-emerald-50/80 border-b border-emerald-200 text-emerald-900 font-medium">
                <tr>
                  <th className="px-3 py-1.5">Nama</th>
                  <th className="px-3 py-1.5">Username</th>
                  <th className="px-3 py-1.5">Password</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-emerald-100">
                {lastImportedCreds.map((cred) => (
                  <tr key={cred.email}>
                    <td className="px-3 py-1.5 font-medium text-slate-900">{cred.name}</td>
                    <td className="px-3 py-1.5 font-mono text-slate-700">@{cred.username}</td>
                    <td className="px-3 py-1.5 font-mono font-semibold text-slate-900 select-all">
                      {cred.password}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Preview hasil parsing */}
      {parsed.rows.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-700">
              Pratinjau <strong className="tabular-nums">{parsed.rows.length}</strong> baris:{' '}
              <span className="text-emerald-700 font-medium tabular-nums">
                {parsed.validCount} siap diimport
              </span>
              {parsed.errorCount > 0 && (
                <>
                  {' · '}
                  <span className="text-red-700 font-medium tabular-nums">
                    {parsed.errorCount} perlu diperbaiki
                  </span>
                </>
              )}
            </span>
          </div>

          <div className="border border-slate-200 rounded-lg overflow-x-auto max-h-64 overflow-y-auto">
            <table className="w-full text-xs text-left min-w-[720px]">
              <thead className="bg-slate-50 border-b border-slate-200 font-medium text-slate-600 sticky top-0">
                <tr>
                  <th className="px-3 py-2">Baris</th>
                  <th className="px-3 py-2">Nama & Email</th>
                  <th className="px-3 py-2">Login & Password</th>
                  <th className="px-3 py-2">NIP/NISN/ID</th>
                  {importRole !== 'guru' && (
                    <th className="px-3 py-2">
                      {importRole === 'siswa' ? 'Kelas' : 'Relasi Siswa (Anak)'}
                    </th>
                  )}
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {parsed.rows.map((row) => (
                  <tr key={row.rowNumber} className={row.error ? 'bg-red-50/40' : ''}>
                    <td className="px-3 py-2 font-mono text-slate-500 tabular-nums">
                      #{row.rowNumber}
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-medium text-slate-900">{row.name || '—'}</div>
                      <div className="text-slate-500">{row.email || '—'}</div>
                    </td>
                    <td className="px-3 py-2 font-mono">
                      <div className="text-slate-800">@{row.username || '—'}</div>
                      <div className="text-[11px] text-slate-600">
                        {row.effectivePassword}{' '}
                        <span className={row.usesCustomPassword ? 'font-sans text-teal-700 font-medium' : 'font-sans text-slate-400'}>
                          ({row.usesCustomPassword ? 'Kustom' : 'Default'})
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-600 tabular-nums">
                      {row.identifier || '—'}
                    </td>
                    {importRole === 'siswa' && (
                      <td className="px-3 py-2 text-slate-700">{row.classLabel || '—'}</td>
                    )}
                    {importRole === 'orang_tua' && (
                      <td className="px-3 py-2 text-slate-700">
                        {row.linkedStudentNames.length > 0 ? (
                          <div className="text-emerald-700 font-medium">
                            Tertaut: {row.linkedStudentNames.join(', ')}
                          </div>
                        ) : (
                          <span className="text-slate-400">Belum ada anak tertaut</span>
                        )}
                        {row.unmatchedChildRefs.length > 0 && (
                          <div className="text-amber-700">
                            Tidak ditemukan: {row.unmatchedChildRefs.join(', ')}
                          </div>
                        )}
                      </td>
                    )}
                    <td className="px-3 py-2 whitespace-nowrap">
                      {row.error ? (
                        <span className="inline-flex items-center gap-1 text-red-700 font-medium">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{row.error}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Siap</span>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          Tutup
        </button>
        <button
          type="button"
          disabled={parsed.validCount === 0}
          onClick={handleConfirmImport}
          className="rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-medium text-white hover:bg-[#115E59] disabled:bg-slate-300 disabled:cursor-not-allowed cursor-pointer"
        >
          Import {parsed.validCount} Akun {ROLE_LABELS[importRole]}
        </button>
      </div>
    </section>
  );
}
