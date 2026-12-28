import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileJson,
  HardDrive,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { lmsService } from '../../services/lmsService';
import type { LMSState } from '../../types/lms';
import {
  buildBackupFilename,
  formatDateTimeId,
  parseBackupJson,
  serializeBackupJson,
  summarizeLMSState,
  type LMSBackupEnvelope,
} from '../../utils/lmsLogic';

interface BackupRestorePanelProps {
  state: LMSState;
  onRestoreState: (nextState: LMSState) => void;
  onResetAllData: () => void;
  onNotify: (message: string, variant?: 'success' | 'error' | 'info') => void;
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function BackupRestorePanel({
  state,
  onRestoreState,
  onResetAllData,
  onNotify,
}: BackupRestorePanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);
  const [pendingBackup, setPendingBackup] = useState<{
    fileName: string;
    envelope: LMSBackupEnvelope;
  } | null>(null);
  const [restoreError, setRestoreError] = useState('');
  const [isReadingFile, setIsReadingFile] = useState(false);
  const [showResetDialog, setShowResetDialog] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');

  const summary = useMemo(() => summarizeLMSState(state), [state]);
  const estimatedBytes = useMemo(() => {
    try {
      return new Blob([JSON.stringify(state)]).size;
    } catch {
      return JSON.stringify(state).length;
    }
  }, [state]);
  const storagePercent = Math.min(100, Math.round((estimatedBytes / (5 * 1024 * 1024)) * 100));

  const handleDownloadBackup = () => {
    const nowIso = new Date().toISOString();
    const jsonContent = serializeBackupJson(state, nowIso);
    const filename = buildBackupFilename(state.config.schoolName, nowIso);
    const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
    setLastBackupAt(nowIso);
    onNotify(`Backup seluruh data berhasil diunduh (${filename}).`);
  };

  const handleSelectRestoreFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setRestoreError('');
    setPendingBackup(null);
    setIsReadingFile(true);
    try {
      const text = await file.text();
      const parsed = parseBackupJson(text);
      if (!parsed.ok) {
        setRestoreError(parsed.error);
        onNotify(parsed.error, 'error');
        return;
      }
      setPendingBackup({
        fileName: file.name,
        envelope: parsed.envelope,
      });
      if (parsed.migratedFromVersion !== null) {
        onNotify(
          `File backup "${file.name}" berasal dari Skema v${parsed.migratedFromVersion} dan otomatis disesuaikan ke versi terbaru saat dipulihkan.`,
          'info'
        );
      } else {
        onNotify(`File backup "${file.name}" valid dan siap dipulihkan.`, 'info');
      }
    } catch {
      const msg = 'Gagal membaca file backup. Coba pilih ulang file .json yang valid.';
      setRestoreError(msg);
      onNotify(msg, 'error');
    } finally {
      setIsReadingFile(false);
    }
  };

  const handleConfirmRestore = () => {
    if (!pendingBackup) return;
    const snapRes = lmsService.saveSnapshot(
      state,
      `Otomatis sebelum restore ${pendingBackup.fileName}`,
      'pre_restore'
    );
    onRestoreState(pendingBackup.envelope.state);
    const restoredSchool = pendingBackup.envelope.schoolName;
    const restoredUsers = pendingBackup.envelope.summary.totalUsers;
    setPendingBackup(null);
    setRestoreError('');
    const snapNote = snapRes.ok ? ' Salinan pengaman tersimpan di menu Versi & Pembaruan.' : '';
    onNotify(
      `Data sekolah "${restoredSchool}" (${restoredUsers} akun) berhasil dipulihkan.${snapNote}`
    );
  };

  const handleOpenResetDialog = () => {
    setResetConfirmText('');
    setShowResetDialog(true);
  };

  const handleConfirmResetData = () => {
    if (resetConfirmText.trim().toUpperCase() !== 'RESET') return;
    onResetAllData();
    setShowResetDialog(false);
    setResetConfirmText('');
    setPendingBackup(null);
    setRestoreError('');
    onNotify(
      'Seluruh data operasional sekolah berhasil direset. Akun Super Admin tetap aktif.'
    );
  };

  const stats = [
    { label: 'Total Akun', value: summary.totalUsers, detail: `${summary.guruCount} guru · ${summary.siswaCount} siswa · ${summary.orangTuaCount} wali` },
    { label: 'Kelas & Mapel', value: summary.classesCount + summary.subjectsCount, detail: `${summary.classesCount} kelas · ${summary.subjectsCount} mapel` },
    { label: 'Pertemuan', value: summary.meetingsCount, detail: `${summary.teacherAssignmentsCount} penugasan guru` },
    { label: 'Presensi & Tugas', value: summary.attendanceCount + summary.assignmentSubmissionsCount, detail: `${summary.attendanceCount} presensi · ${summary.assignmentSubmissionsCount} tugas` },
    { label: 'Kuis & Nilai', value: summary.quizAttemptsCount, detail: `${summary.materialCompletionsCount} materi selesai` },
    { label: 'Info & Kalender', value: summary.announcementsCount + summary.calendarEventsCount, detail: `${summary.announcementsCount} pengumuman · ${summary.calendarEventsCount} agenda` },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Backup & Restore Data
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Cadangkan seluruh data LMS ke file lokal (.json) atau pulihkan data kembali dari file backup kapan saja.
        </p>
      </div>

      {/* Ringkasan data saat ini */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-teal-700" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900">
              Ringkasan Data Tersimpan
            </h2>
          </div>
          <div className="inline-flex items-center gap-2 text-xs text-slate-600">
            <HardDrive className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            <span className="font-mono tabular-nums">
              {formatByteSize(estimatedBytes)} ({storagePercent}% dari ±5 MB)
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {stats.map((item) => (
            <div
              key={item.label}
              className="rounded-lg border border-slate-200 bg-slate-50/60 px-4 py-3"
            >
              <p className="text-xs font-medium text-slate-500">{item.label}</p>
              <p className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">
                {item.value}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">{item.detail}</p>
            </div>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Card Backup */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
              <Download className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Backup Seluruh Data
              </h2>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                Unduh satu file cadangan lengkap berformat <span className="font-mono">.json</span> yang berisi seluruh konfigurasi sekolah, akun pengguna, relasi orang tua, kelas, mata pelajaran, pertemuan, materi, tugas, kuis, diskusi, presensi, dan nilai.
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3 text-xs text-slate-600 space-y-1">
            <p>
              <strong className="text-slate-800">Sekolah:</strong> {state.config.schoolName}
            </p>
            <p>
              <strong className="text-slate-800">Periode:</strong> TA {state.config.academicYear} · Semester {state.config.activeSemester}
            </p>
            <p>
              <strong className="text-slate-800">Ukuran estimasi:</strong>{' '}
              <span className="font-mono tabular-nums">{formatByteSize(estimatedBytes)}</span>
            </p>
            {lastBackupAt && (
              <p className="text-emerald-700 font-medium pt-0.5">
                Backup terakhir di sesi ini: {formatDateTimeId(lastBackupAt)}
              </p>
            )}
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#115E59] transition-colors cursor-pointer"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Unduh File Backup (.json)</span>
            </button>
          </div>
        </section>

        {/* Card Restore */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
              <RotateCcw className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Restore Data dari Backup
              </h2>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                Pilih file <span className="font-mono">.json</span> hasil backup sebelumnya untuk memeriksa isi datanya terlebih dahulu sebelum memulihkan seluruh sistem.
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-4 text-center space-y-3">
            <input
              ref={fileInputRef}
              id="lms-restore-file-input"
              type="file"
              accept=".json,application/json"
              onChange={handleSelectRestoreFile}
              className="sr-only"
            />
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-white border border-slate-200 text-slate-500">
              <FileJson className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-xs font-medium text-slate-800">
                {isReadingFile ? 'Membaca file backup...' : 'Pilih file backup LMS (.json)'}
              </p>
              <p className="text-[11px] text-slate-500">
                File dibaca langsung di perangkat tanpa dikirim ke server luar.
              </p>
            </div>
            <button
              type="button"
              disabled={isReadingFile}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Unggah File Backup (.json)</span>
            </button>
          </div>

          {restoreError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{restoreError}</span>
            </div>
          )}

          {pendingBackup && (
            <div
              aria-label="Pratinjau data backup yang akan dipulihkan"
              className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="text-xs font-semibold text-slate-900">
                      Siap dipulihkan: {pendingBackup.fileName}
                    </p>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      {pendingBackup.envelope.schoolName} · Dibuat{' '}
                      {formatDateTimeId(pendingBackup.envelope.exportedAt)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingBackup(null)}
                  aria-label="Batalkan pratinjau restore"
                  className="p-1 rounded-md text-slate-500 hover:bg-amber-100 cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] text-slate-700 bg-white/80 border border-amber-200/80 rounded-lg p-3">
                <div>
                  <span className="text-slate-500">Akun:</span>{' '}
                  <strong className="tabular-nums">{pendingBackup.envelope.summary.totalUsers}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Kelas:</span>{' '}
                  <strong className="tabular-nums">{pendingBackup.envelope.summary.classesCount}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Mapel:</span>{' '}
                  <strong className="tabular-nums">{pendingBackup.envelope.summary.subjectsCount}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Pertemuan:</span>{' '}
                  <strong className="tabular-nums">{pendingBackup.envelope.summary.meetingsCount}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Tugas:</span>{' '}
                  <strong className="tabular-nums">{pendingBackup.envelope.summary.assignmentSubmissionsCount}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Kuis:</span>{' '}
                  <strong className="tabular-nums">{pendingBackup.envelope.summary.quizAttemptsCount}</strong>
                </div>
              </div>

              <p className="text-[11px] text-amber-900 leading-relaxed">
                <strong>Perhatian:</strong> Memulihkan data akan menggantikan seluruh data yang sedang aktif saat ini. Pastikan Anda sudah mengunduh backup data saat ini jika masih diperlukan.
              </p>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingBackup(null)}
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleConfirmRestore}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#1E40AF] cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Pulihkan Seluruh Data</span>
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Zona Berbahaya: Reset Seluruh Data */}
      <section className="rounded-xl border border-red-200 bg-red-50/40 p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-100 text-red-700">
              <Trash2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-red-900">
                Reset Seluruh Data
              </h2>
              <p className="mt-1 text-xs text-red-800/90 leading-relaxed max-w-2xl">
                Hapus permanen seluruh data akun non-admin (Guru, Siswa, Orang Tua, Kepala Sekolah), relasi orang tua, kelas, mata pelajaran, penugasan guru, pertemuan, presensi, tugas, kuis, nilai, dan diskusi. Akun <strong>Super Admin</strong> yang sedang login dan identitas sekolah tetap dipertahankan agar akses tidak terkunci.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Unduh Backup Dulu</span>
            </button>
            <button
              type="button"
              onClick={handleOpenResetDialog}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-4 py-2 text-xs font-medium text-white hover:bg-red-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset Data</span>
            </button>
          </div>
        </div>
      </section>

      {/* Dialog Konfirmasi Reset Data */}
      {showResetDialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-all-data-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
        >
          <div className="w-full max-w-lg rounded-xl bg-white border border-slate-200 shadow-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-100 text-red-700">
                  <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2
                    id="reset-all-data-title"
                    className="text-base font-semibold text-slate-900"
                  >
                    Konfirmasi Reset Seluruh Data
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Tindakan ini tidak dapat dibatalkan tanpa file backup.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowResetDialog(false)}
                aria-label="Tutup dialog reset data"
                className="p-1 rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="rounded-lg border border-red-200 bg-red-50/70 p-3.5 space-y-2 text-xs text-red-900">
              <p className="font-medium">Data berikut akan dihapus permanen:</p>
              <ul className="grid grid-cols-2 gap-x-4 gap-y-1 tabular-nums text-[11px]">
                <li>• Akun non-admin: <strong>{Math.max(0, summary.totalUsers - 1)}</strong></li>
                <li>• Kelas: <strong>{summary.classesCount}</strong></li>
                <li>• Mata pelajaran: <strong>{summary.subjectsCount}</strong></li>
                <li>• Penugasan guru: <strong>{summary.teacherAssignmentsCount}</strong></li>
                <li>• Pertemuan: <strong>{summary.meetingsCount}</strong></li>
                <li>• Presensi & tugas: <strong>{summary.attendanceCount + summary.assignmentSubmissionsCount}</strong></li>
                <li>• Percobaan kuis: <strong>{summary.quizAttemptsCount}</strong></li>
                <li>• Diskusi kelas: <strong>{summary.discussionThreadsCount}</strong></li>
              </ul>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="confirm-reset-keyword"
                className="block text-xs font-medium text-slate-800"
              >
                Ketik <code className="font-mono font-semibold text-red-700 bg-red-50 px-1.5 py-0.5 rounded">RESET</code> untuk mengonfirmasi penghapusan seluruh data:
              </label>
              <input
                id="confirm-reset-keyword"
                type="text"
                autoComplete="off"
                value={resetConfirmText}
                onChange={(e) => setResetConfirmText(e.target.value)}
                placeholder="Ketik RESET"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono focus:border-red-600 focus:outline-none focus:ring-2 focus:ring-red-600/20"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowResetDialog(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={resetConfirmText.trim().toUpperCase() !== 'RESET'}
                onClick={handleConfirmResetData}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-4 py-2 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ya, Hapus Seluruh Data</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
