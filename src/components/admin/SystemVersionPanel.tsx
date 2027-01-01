import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  ArchiveRestore,
  CheckCircle2,
  CloudDownload,
  CloudUpload,
  Download,
  FileJson,
  History,
  PackagePlus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { lmsService } from '../../services/lmsService';
import type { LMSState, SystemPatchPackage, SystemSnapshotMeta, UserRole } from '../../types/lms';
import { formatDateTimeId } from '../../utils/lmsLogic';
import {
  APP_VERSION,
  CHANGELOG_ENTRIES,
  CURRENT_SCHEMA_VERSION,
  MAX_SAFETY_SNAPSHOTS,
  applyPatchPackage,
  buildBuiltInHolidayPatchPackage,
  buildPatchFilename,
  migrateLMSState,
  parsePatchPackage,
  serializePatchPackage,
} from '../../utils/versioning';

interface SystemVersionPanelProps {
  state: LMSState;
  onUpdateState: (updater: (prev: LMSState) => LMSState) => void;
  onNotify: (message: string, variant?: 'success' | 'error' | 'info') => void;
  cloudMode?: boolean;
  cloudUserEmail?: string;
  cloudUserRole?: UserRole;
  cloudSchoolId?: string;
  cloudError?: string | null;
  isCloudBusy?: boolean;
  onPushAllToCloud?: () => Promise<void>;
  onPullFromCloud?: () => Promise<void>;
}

const REASON_LABELS: Record<SystemSnapshotMeta['reason'], string> = {
  pre_patch: 'Sebelum Patch',
  pre_restore: 'Sebelum Restore',
  manual: 'Manual Admin',
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SystemVersionPanel({
  state,
  onUpdateState,
  onNotify,
  cloudMode = false,
  cloudUserEmail = '',
  cloudUserRole,
  cloudSchoolId = '',
  cloudError = null,
  isCloudBusy = false,
  onPushAllToCloud,
  onPullFromCloud,
}: SystemVersionPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [snapshots, setSnapshots] = useState<SystemSnapshotMeta[]>(() =>
    lmsService.listSnapshots()
  );
  const [pendingPatch, setPendingPatch] = useState<{
    fileName: string;
    pkg: SystemPatchPackage;
  } | null>(null);
  const [patchError, setPatchError] = useState('');
  const [isReadingFile, setIsReadingFile] = useState(false);
  const [confirmRollbackId, setConfirmRollbackId] = useState<string | null>(null);

  const currentSchema = state.schemaVersion ?? CURRENT_SCHEMA_VERSION;
  const isSchemaOutdated = currentSchema < CURRENT_SCHEMA_VERSION;
  const appliedPatches = useMemo(
    () => [...(state.appliedPatches ?? [])].sort((a, b) => b.appliedAt.localeCompare(a.appliedAt)),
    [state.appliedPatches]
  );

  const builtInHolidayPatch = useMemo(() => buildBuiltInHolidayPatchPackage([2026, 2027]), []);
  const holidayPatchAlreadyApplied = appliedPatches.some(
    (p) => p.id === builtInHolidayPatch.patchId
  );

  const refreshSnapshots = () => {
    setSnapshots(lmsService.listSnapshots());
  };

  const handleCreateManualSnapshot = () => {
    const label = `Cadangan manual admin (${APP_VERSION})`;
    const res = lmsService.saveSnapshot(state, label, 'manual');
    if (res.ok) {
      refreshSnapshots();
      onNotify('Titik pemulihan manual berhasil disimpan.');
    } else {
      onNotify(res.error ?? 'Gagal menyimpan titik pemulihan.', 'error');
    }
  };

  const handleRunMigrationCheck = () => {
    const check = migrateLMSState(state);
    if (!check.changed && check.appliedMigrations.length === 0) {
      onNotify(`Data sekolah sudah mutakhir (v${APP_VERSION} · Skema v${CURRENT_SCHEMA_VERSION}).`, 'info');
      return;
    }
    lmsService.saveSnapshot(
      state,
      `Otomatis sebelum migrasi v${check.fromVersion} → v${check.toVersion}`,
      'pre_patch'
    );
    onUpdateState(() => check.state);
    refreshSnapshots();
    onNotify(
      `Migrasi selesai ke Skema v${check.toVersion} (${check.appliedMigrations.length} pembaruan diterapkan).`
    );
  };

  const applyPackageWithSnapshot = (pkg: SystemPatchPackage, sourceLabel: string) => {
    const snapRes = lmsService.saveSnapshot(state, `Otomatis sebelum ${pkg.patchId}`, 'pre_patch');
    const result = applyPatchPackage(state, pkg);
    onUpdateState(() => result.nextState);
    refreshSnapshots();

    const { addedHolidays, addedAnnouncements, addedSubjects, skippedDuplicates } = result.stats;
    const totalAdded = addedHolidays + addedAnnouncements + addedSubjects;
    if (totalAdded > 0) {
      const snapNote = snapRes.ok ? ' Salinan pengaman tersimpan otomatis.' : '';
      onNotify(
        `Patch "${sourceLabel}" diterapkan: +${totalAdded} data baru (${skippedDuplicates} duplikat dilewati).${snapNote}`
      );
    } else {
      onNotify(
        `Patch "${sourceLabel}" sudah lengkap — tidak ada data baru (${skippedDuplicates} duplikat dilewati).`,
        'info'
      );
    }
  };

  const handleApplyBuiltInHolidayPatch = () => {
    applyPackageWithSnapshot(builtInHolidayPatch, builtInHolidayPatch.title);
  };

  const handleExportBuiltInHolidayPatch = () => {
    const content = serializePatchPackage(builtInHolidayPatch);
    const filename = buildPatchFilename(builtInHolidayPatch);
    const blob = new Blob([content], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
    onNotify(`Paket patch "${filename}" berhasil diunduh.`);
  };

  const handleSelectPatchFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setPatchError('');
    setPendingPatch(null);
    setIsReadingFile(true);
    try {
      const text = await file.text();
      const parsed = parsePatchPackage(text);
      if (!parsed.ok) {
        setPatchError(parsed.error);
        onNotify(parsed.error, 'error');
        return;
      }
      setPendingPatch({ fileName: file.name, pkg: parsed.pkg });
      onNotify(`Paket patch "${parsed.pkg.title}" siap ditinjau.`, 'info');
    } catch {
      const msg = 'Gagal membaca file patch. Pastikan file berformat .json yang valid.';
      setPatchError(msg);
      onNotify(msg, 'error');
    } finally {
      setIsReadingFile(false);
    }
  };

  const handleConfirmPendingPatch = () => {
    if (!pendingPatch) return;
    applyPackageWithSnapshot(pendingPatch.pkg, pendingPatch.pkg.title);
    setPendingPatch(null);
    setPatchError('');
  };

  const handleRollbackSnapshot = (meta: SystemSnapshotMeta) => {
    const restored = lmsService.loadSnapshotState(meta.id);
    if (!restored) {
      onNotify('Titik pemulihan tidak dapat dibaca atau sudah terhapus.', 'error');
      setConfirmRollbackId(null);
      refreshSnapshots();
      return;
    }
    onUpdateState(() => restored);
    setConfirmRollbackId(null);
    onNotify(`Data berhasil dikembalikan ke titik pemulihan "${meta.label}".`);
  };

  const handleDeleteSnapshot = (meta: SystemSnapshotMeta) => {
    lmsService.deleteSnapshot(meta.id);
    if (confirmRollbackId === meta.id) setConfirmRollbackId(null);
    refreshSnapshots();
    onNotify('Titik pemulihan dihapus.', 'info');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Versi & Pembaruan Sistem
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Kelola versi aplikasi, migrasi struktur data otomatis, paket patch (.json), dan titik pemulihan tanpa mengulang data dari awal.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleRunMigrationCheck}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cek &amp; Migrasi Data</span>
          </button>
          <button
            type="button"
            onClick={handleCreateManualSnapshot}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 py-2 text-sm font-medium text-white hover:bg-[#115E59] cursor-pointer whitespace-nowrap"
          >
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>Buat Titik Pemulihan</span>
          </button>
        </div>
      </div>

      {/* Ringkasan Versi (4 kartu KPI) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Versi Aplikasi</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 font-mono">
            v{APP_VERSION}
          </p>
          <p className="mt-0.5 text-xs text-slate-600">Rilis stabil aktif</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Versi Skema Data</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 font-mono">
            v{currentSchema}
            <span className="text-sm font-normal text-slate-500"> / v{CURRENT_SCHEMA_VERSION}</span>
          </p>
          <p className={`mt-0.5 text-xs font-medium ${isSchemaOutdated ? 'text-amber-700' : 'text-emerald-700'}`}>
            {isSchemaOutdated ? 'Perlu migrasi otomatis' : 'Sudah mutakhir'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Patch Terpasang</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 font-mono">
            {appliedPatches.length}
          </p>
          <p className="mt-0.5 text-xs text-slate-600">Migrasi &amp; patch data</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Titik Pemulihan</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 font-mono">
            {snapshots.length}
            <span className="text-sm font-normal text-slate-500"> / {MAX_SAFETY_SNAPSHOTS}</span>
          </p>
          <p className="mt-0.5 text-xs text-slate-600">Siap rollback lokal</p>
        </div>
      </div>

      {/* Sinkronisasi Cloud Sekolah (muncul saat login dengan Google) */}
      {cloudMode && onPushAllToCloud && onPullFromCloud && (
        <section className="rounded-xl border border-blue-200 bg-blue-50/50 p-5 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-slate-900">
                Sinkronisasi Basis Data Cloud Sekolah
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
                Perubahan data disinkronkan otomatis ke cloud. Gunakan tombol berikut jika Anda baru pertama kali mengunggah data sekolah atau ingin memuat ulang data terbaru dari perangkat lain.
              </p>
              {cloudUserEmail && (
                <p className="text-xs text-slate-700">
                  Akun Google aktif: <span className="font-mono font-medium">{cloudUserEmail}</span>
                  {cloudSchoolId ? ` · ID sekolah: ${cloudSchoolId}` : ''}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isCloudBusy}
                onClick={() => void onPullFromCloud()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <CloudDownload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Muat Ulang dari Cloud</span>
              </button>
              <button
                type="button"
                disabled={isCloudBusy}
                onClick={() => void onPushAllToCloud()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <CloudUpload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isCloudBusy ? 'Menyinkronkan...' : 'Unggah Data ke Cloud'}</span>
              </button>
            </div>
          </div>

          {cloudUserRole && cloudUserRole !== 'super_admin' && (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Akun Google ini belum terdaftar sebagai Super Admin cloud. Masuk dengan akun admin utama atau daftarkan UID akun ini pada koleksi <code className="font-mono">/admins</code> di Firestore.
              </span>
            </p>
          )}

          {cloudError && (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 break-words"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{cloudError}</span>
            </p>
          )}
        </section>
      )}

      {/* Paket Patch Data & Impor */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-stretch">
        <section className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-800">
              <PackagePlus className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">Paket Patch Bawaan</h2>
              <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">
                Terapkan pembaruan data resmi secara aditif tanpa menghapus nilai, akun, atau agenda sekolah yang sudah ada.
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 flex-1 flex flex-col justify-between gap-3">
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {builtInHolidayPatch.title}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    v{builtInHolidayPatch.version} · {builtInHolidayPatch.calendarEvents?.length ?? 0} agenda libur nasional &amp; cuti bersama
                  </p>
                </div>
                {holidayPatchAlreadyApplied && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-xs font-medium text-emerald-800">
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    <span>Terpasang</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {builtInHolidayPatch.description}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleApplyBuiltInHolidayPatch}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#115E59] cursor-pointer"
              >
                <PackagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{holidayPatchAlreadyApplied ? 'Periksa Ulang Patch' : 'Terapkan Patch'}</span>
              </button>
              <button
                type="button"
                onClick={handleExportBuiltInHolidayPatch}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ekspor Paket (.json)</span>
              </button>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#1D4ED8]">
              <Upload className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">Impor Paket Patch (.json)</h2>
              <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">
                Unggah file patch resmi untuk menambahkan libur nasional tahun berikutnya, pengumuman serentak, atau daftar mata pelajaran baru.
              </p>
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleSelectPatchFile}
            className="hidden"
          />

          <div className="flex-1 flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center">
            <FileJson className="h-7 w-7 text-slate-400" aria-hidden="true" />
            <p className="mt-2 text-xs font-medium text-slate-800">
              {isReadingFile ? 'Membaca file patch...' : 'Pilih file paket patch LMS (.json)'}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              Salinan pengaman dibuat otomatis sebelum patch dipasang.
            </p>
            <button
              type="button"
              disabled={isReadingFile}
              onClick={() => fileInputRef.current?.click()}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Pilih File Patch</span>
            </button>
          </div>

          {patchError && (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{patchError}</span>
            </p>
          )}

          {pendingPatch && (
            <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-[#1D4ED8]">{pendingPatch.fileName}</p>
                  <p className="text-sm font-semibold text-slate-900">{pendingPatch.pkg.title}</p>
                  <p className="text-xs text-slate-600">
                    Versi {pendingPatch.pkg.version} · Rilis {pendingPatch.pkg.releasedAt}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingPatch(null)}
                  aria-label="Batalkan pilihan patch"
                  className="rounded-md p-1 text-slate-500 hover:bg-white cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              {pendingPatch.pkg.description && (
                <p className="text-xs text-slate-700">{pendingPatch.pkg.description}</p>
              )}
              <div className="flex flex-wrap gap-2 text-xs text-slate-700">
                <span className="rounded-md bg-white border border-slate-200 px-2 py-1">
                  {pendingPatch.pkg.calendarEvents?.length ?? 0} agenda kalender
                </span>
                <span className="rounded-md bg-white border border-slate-200 px-2 py-1">
                  {pendingPatch.pkg.announcements?.length ?? 0} pengumuman
                </span>
                <span className="rounded-md bg-white border border-slate-200 px-2 py-1">
                  {pendingPatch.pkg.subjects?.length ?? 0} mata pelajaran
                </span>
              </div>
              {appliedPatches.some((p) => p.id === pendingPatch.pkg.patchId) && (
                <p className="text-xs text-amber-800">
                  Catatan: ID patch ini sudah pernah dipasang. Data duplikat akan dilewati otomatis.
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingPatch(null)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleConfirmPendingPatch}
                  className="rounded-lg bg-[#1D4ED8] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#1E40AF] cursor-pointer"
                >
                  Terapkan Patch
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Titik Pemulihan Otomatis (Rollback) */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <ArchiveRestore className="h-4 w-4 text-teal-800" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900">
              Titik Pemulihan Lokal (Rollback)
            </h2>
          </div>
          <span className="text-xs text-slate-500">
            Menyimpan otomatis maksimal {MAX_SAFETY_SNAPSHOTS} salinan terakhir
          </span>
        </div>

        {snapshots.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">
            Belum ada titik pemulihan lokal. Salinan pengaman akan dibuat otomatis sebelum migrasi, pemasangan patch, atau restore backup.
          </p>
        ) : (
          <div className="divide-y divide-slate-200">
            {snapshots.map((meta) => (
              <div
                key={meta.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-slate-900">{meta.label}</span>
                    <span className="rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-xs font-medium text-slate-700">
                      {REASON_LABELS[meta.reason]}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 font-mono">
                    {formatDateTimeId(meta.createdAt)} · v{meta.appVersion} (Skema v{meta.schemaVersion}) · {formatBytes(meta.sizeBytes)}
                  </p>
                </div>

                {confirmRollbackId === meta.id ? (
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-medium text-amber-800">Pulihkan salinan ini?</span>
                    <button
                      type="button"
                      onClick={() => handleRollbackSnapshot(meta)}
                      className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-700 cursor-pointer"
                    >
                      Ya, Pulihkan
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRollbackId(null)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Batal
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfirmRollbackId(meta.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <ArchiveRestore className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Pulihkan</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSnapshot(meta)}
                      aria-label={`Hapus titik pemulihan ${meta.label}`}
                      className="rounded-lg border border-red-200 bg-white p-1.5 text-red-700 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Riwayat Patch Terpasang & Changelog */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
        <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-4">
            <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900">Riwayat Patch Terpasang</h2>
          </div>

          {appliedPatches.length === 0 ? (
            <p className="px-5 py-6 text-sm text-slate-500">
              Data sekolah ini dibuat langsung pada versi terbaru (Skema v{CURRENT_SCHEMA_VERSION}), sehingga belum memerlukan migrasi tambahan.
            </p>
          ) : (
            <div className="divide-y divide-slate-200">
              {appliedPatches.map((patch) => (
                <div key={`${patch.id}-${patch.appliedAt}`} className="px-5 py-3.5 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900">{patch.title}</span>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-mono text-slate-700">
                      v{patch.version}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">{patch.summary}</p>
                  <p className="text-xs text-slate-400 font-mono">
                    {patch.type === 'migration' ? 'Migrasi otomatis' : 'Patch data'} · {formatDateTimeId(patch.appliedAt)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-4">
            <History className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900">
              Catatan Rilis (Changelog)
            </h2>
          </div>

          <div className="divide-y divide-slate-200 max-h-[420px] overflow-y-auto">
            {CHANGELOG_ENTRIES.map((entry, idx) => (
              <div key={entry.version} className="px-5 py-4 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-slate-900">
                      v{entry.version}
                    </span>
                    {idx === 0 && (
                      <span className="rounded-md bg-teal-50 border border-teal-200 px-2 py-0.5 text-xs font-medium text-teal-800">
                        Aktif
                      </span>
                    )}
                  </div>
                  <span className="text-xs font-mono text-slate-500">
                    {entry.releasedAt} · Skema v{entry.schemaVersion}
                  </span>
                </div>
                <p className="text-sm font-medium text-slate-800">{entry.title}</p>
                <ul className="list-disc pl-4 space-y-0.5 text-xs text-slate-600">
                  {entry.highlights.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Panduan Singkat Admin */}
      <section className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-2">
        <h3 className="text-sm font-semibold text-slate-900">Panduan Singkat Update Aman</h3>
        <ol className="list-decimal pl-5 space-y-1 text-xs text-slate-700 leading-relaxed">
          <li>Unduh <strong>Backup (.json)</strong> dari menu Backup &amp; Restore sebelum pembaruan besar.</li>
          <li>Perbarui aplikasi atau impor <strong>Paket Patch (.json)</strong> — sistem otomatis membuat salinan pengaman dan menjalankan migrasi skema data tanpa menghapus data lama.</li>
          <li>Saat sekolah sudah digunakan bersamaan oleh banyak guru, siswa, dan orang tua di perangkat berbeda, pertimbangkan migrasi ke basis data cloud terpusat agar seluruh pembaruan langsung sinkron ke semua perangkat.</li>
        </ol>
      </section>
    </div>
  );
}
