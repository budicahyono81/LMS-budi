import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  RefreshCw,
  X,
} from 'lucide-react';
import type { SchoolClass, UserAccount } from '../../types/lms';
import {
  DEFAULT_USER_PASSWORD,
  ROLE_LABELS,
  buildCsvContent,
  buildUserImportTemplateData,
  buildUserImportTemplateTsv,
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
  const [isDownloadingExcel, setIsDownloadingExcel] = useState(false);
  const [lastImportedCreds, setLastImportedCreds] = useState<ImportedCredentialRow[]>([]);

  const trimmedDefaultPassword = defaultPassword.trim();
  const defaultPasswordInvalid =
    trimmedDefaultPassword.length > 0 && trimmedDefaultPassword.length < 6;

  const parsed = useMemo(
    () => parseUserImportText(rawText, importRole, existingUsers, classes, defaultPassword),
    [rawText, importRole, existingUsers, classes, defaultPassword]
  );

  const templateData = useMemo(
    () => buildUserImportTemplateData(importRole, classes),
    [importRole, classes]
  );

  const templateTsv = useMemo(
    () => buildUserImportTemplateTsv(importRole, classes),
    [importRole, classes]
  );

  const handleSwitchRole = (role: ImportableUserRole) => {
    setImportRole(role);
    setRawText('');
    setLastImportedCreds([]);
  };

  const handleUseExample = () => {
    setRawText(templateTsv);
    setLastImportedCreds([]);
  };

  const handleCopyTemplate = async () => {
    try {
      await navigator.clipboard.writeText(templateTsv);
      onNotify(`Format kolom Excel (${ROLE_LABELS[importRole]}) berhasil disalin.`);
    } catch {
      onNotify('Tidak dapat menyalin otomatis. Gunakan tombol Gunakan Contoh atau Unduh Excel.', 'info');
    }
  };

  const handleDownloadExcelTemplate = async () => {
    setIsDownloadingExcel(true);
    try {
      const XLSX = await import('xlsx');
      const workbook = XLSX.utils.book_new();
      const sheetName = `Template_${importRole === 'orang_tua' ? 'OrangTua' : ROLE_LABELS[importRole]}`;
      const worksheet = XLSX.utils.aoa_to_sheet([templateData.headers, ...templateData.rows]);
      worksheet['!cols'] = templateData.headers.map((header) => {
        if (header === 'nama') return { wch: 24 };
        if (header === 'email') return { wch: 30 };
        if (header === 'nip' || header === 'nis_atau_email_anak') return { wch: 24 };
        if (header === 'nis' || header === 'id_wali') return { wch: 16 };
        if (header === 'kelas') return { wch: 14 };
        return { wch: 16 };
      });
      XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);

      const guideRows: string[][] = [
        ['Petunjuk Pengisian Template Import Akun', 'Keterangan'],
        ['Langkah 1', `Isi data ${ROLE_LABELS[importRole]} pada sheet "${sheetName}" mulai baris ke-2.`],
        ['Langkah 2', 'Hapus atau timpa 2 baris contoh dengan data asli sekolah.'],
        ['Langkah 3', 'Blok seluruh baris data (boleh beserta baris judul kolom), tekan Ctrl+C, lalu tempel (Ctrl+V) ke kotak format kolom di menu Import Akun Massal.'],
        ['Login Email', 'Guru, Siswa, dan Orang Tua wajib masuk ke portal menggunakan alamat email yang didaftarkan pada kolom "email".'],
        ['Kolom password', 'Bersifat opsional. Jika dikosongkan, sistem otomatis memakai Kata Sandi Default Import. Minimal 6 karakter.'],
      ];
      if (importRole === 'siswa') {
        guideRows.push([
          'Kelas Tersedia',
          classes.length > 0 ? classes.map((c) => c.name).join(', ') : 'Belum ada kelas terdaftar',
        ]);
      } else if (importRole === 'orang_tua') {
        guideRows.push([
          'Relasi Anak',
          'Isi NIS atau email siswa yang sudah terdaftar. Untuk lebih dari 1 anak, pisahkan dengan tanda | (contoh: 2408001|2408002).',
        ]);
      } else {
        guideRows.push(['Kolom nip', 'Masukkan NIP atau kode identitas unik guru tanpa spasi ganda.']);
      }
      const guideSheet = XLSX.utils.aoa_to_sheet(guideRows);
      guideSheet['!cols'] = [{ wch: 34 }, { wch: 76 }];
      XLSX.utils.book_append_sheet(workbook, guideSheet, 'Petunjuk');

      const filename = `template-import-akun-${importRole}.xlsx`;
      XLSX.writeFile(workbook, filename);
      onNotify(`Template Excel "${filename}" berhasil diunduh.`);
    } catch {
      onNotify('Gagal membuat file Excel. Coba gunakan tombol Salin Format Kolom.', 'error');
    } finally {
      setIsDownloadingExcel(false);
    }
  };

  const handleCopyCredentials = async () => {
    if (lastImportedCreds.length === 0) return;
    const csv = buildCsvContent(
      ['Nama', 'Peran', 'Email Login', 'ID/NIP/NIS', 'Password'],
      lastImportedCreds.map((c) => [
        c.name,
        c.roleLabel,
        c.email,
        c.identifier,
        c.password,
      ])
    ).replace(/^\uFEFF/, '');
    try {
      await navigator.clipboard.writeText(csv);
      onNotify('Daftar email login & password hasil import disalin ke clipboard.');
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

  const columnDescriptions: Record<string, string> = {
    nama: 'Nama lengkap',
    email: 'Wajib untuk login',
    nip: 'NIP / ID unik guru',
    nis: 'NIS unik siswa',
    kelas: classes.length > 0 ? classes.map((c) => c.name).join(', ') : 'Nama kelas',
    id_wali: 'Kode unik wali',
    nis_atau_email_anak: 'NIS / email siswa (opsional)',
    password: 'Opsional (min. 6)',
  };

  return (
    <section
      aria-label="Import Massal Akun Pengguna"
      className="bg-white border border-teal-200 rounded-xl p-5 space-y-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 inline-flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-teal-700" aria-hidden="true" />
            <span>Import Akun Massal (Template Excel → Tempel Kolom)</span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Unduh template Excel (.xlsx), isi data di Microsoft Excel / Google Sheets, lalu salin dan tempelkan barisnya ke kotak format kolom di bawah.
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

      {/* Pilihan peran yang diimport & aksi template Excel */}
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

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isDownloadingExcel}
            onClick={handleDownloadExcelTemplate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#115E59] disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isDownloadingExcel ? 'Menyiapkan...' : 'Unduh Template Excel (.xlsx)'}</span>
          </button>
          <button
            type="button"
            onClick={handleCopyTemplate}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Salin Format Kolom</span>
          </button>
          <button
            type="button"
            onClick={handleUseExample}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            Gunakan Contoh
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
              Dipakai otomatis jika kolom <span className="font-mono">password</span> dikosongkan di Excel. Semua akun Guru, Siswa, dan Orang Tua login menggunakan <span className="font-medium text-slate-700">email</span>.
            </p>
          </div>
        </div>
      </div>

      {/* Panduan urutan kolom Excel */}
      <div className="rounded-lg border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-xs text-left min-w-[540px]">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-700">
            <tr>
              {templateData.headers.map((header, idx) => (
                <th key={header} className="px-3 py-2 font-mono font-semibold whitespace-nowrap">
                  <span className="text-slate-400 font-sans font-normal mr-1">{idx + 1}.</span>
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="text-[11px] text-slate-500">
              {templateData.headers.map((header) => (
                <td key={header} className="px-3 py-1.5 align-top">
                  {columnDescriptions[header] ?? '—'}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>

      {/* Textarea tempel dari Excel / CSV */}
      <div className="space-y-1.5">
        <label htmlFor="bulk-import-textarea" className="block text-xs font-medium text-slate-700">
          Tempel baris dari Template Excel (Ctrl+C di Excel → Ctrl+V di sini, mendukung format kolom Tab / CSV)
        </label>
        <textarea
          id="bulk-import-textarea"
          rows={5}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder={templateTsv}
          className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs font-mono leading-relaxed focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
        />
        {importRole === 'orang_tua' && (
          <p className="text-[11px] text-slate-500">
            Kolom ke-4 opsional. Isi NIS atau email siswa yang sudah terdaftar untuk menautkan relasi Orang Tua ↔ Siswa secara otomatis (gunakan <span className="font-mono">|</span> untuk lebih dari 1 anak).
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
                Salin dan bagikan email login serta kata sandi berikut agar pengguna dapat langsung masuk ke portal sekolah.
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
                  <th className="px-3 py-1.5">Email Login</th>
                  <th className="px-3 py-1.5">Password</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-emerald-100">
                {lastImportedCreds.map((cred) => (
                  <tr key={cred.email}>
                    <td className="px-3 py-1.5 font-medium text-slate-900">{cred.name}</td>
                    <td className="px-3 py-1.5 font-mono text-slate-700">{cred.email}</td>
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
                  <th className="px-3 py-2">Nama & Email Login</th>
                  <th className="px-3 py-2">Password</th>
                  <th className="px-3 py-2">NIP/NIS/ID</th>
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
                      <div className="font-mono text-[11px] text-slate-600">{row.email || '—'}</div>
                    </td>
                    <td className="px-3 py-2 font-mono">
                      <div className="text-[11px] text-slate-700">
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
