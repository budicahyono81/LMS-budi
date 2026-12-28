import { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Pencil,
  Plus,
  Search,
  X,
} from 'lucide-react';
import type { LMSState } from '../../types/lms';
import {
  buildCsvContent,
  buildParentRelationRows,
  triggerCsvDownload,
} from '../../utils/lmsLogic';

interface ParentRelationsTablePanelProps {
  state: LMSState;
  onToggleParentStudentLink: (parentId: string, studentId: string) => void;
  onNotify: (message: string, variant?: 'success' | 'error' | 'info') => void;
}

const PAGE_SIZE = 25;

export function ParentRelationsTablePanel({
  state,
  onToggleParentStudentLink,
  onNotify,
}: ParentRelationsTablePanelProps) {
  const [classFilter, setClassFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'linked' | 'unlinked'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [modalParentSearch, setModalParentSearch] = useState('');

  const allParents = useMemo(
    () =>
      state.users
        .filter((u) => u.role === 'orang_tua')
        .sort((a, b) => a.name.localeCompare(b.name, 'id')),
    [state.users]
  );

  const relationRows = useMemo(() => buildParentRelationRows(state), [state]);

  const linkedCount = useMemo(
    () => relationRows.filter((row) => row.parents.length > 0).length,
    [relationRows]
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return relationRows.filter((row) => {
      if (classFilter !== 'all' && row.classId !== classFilter) return false;
      if (statusFilter === 'linked' && row.parents.length === 0) return false;
      if (statusFilter === 'unlinked' && row.parents.length > 0) return false;
      if (!q) return true;
      return (
        row.className.toLowerCase().includes(q) ||
        row.studentNis.toLowerCase().includes(q) ||
        row.studentName.toLowerCase().includes(q) ||
        row.parentNamesText.toLowerCase().includes(q)
      );
    });
  }, [relationRows, classFilter, statusFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = filteredRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const activeStudentRow = editingStudentId
    ? relationRows.find((r) => r.studentId === editingStudentId) ?? null
    : null;

  const filteredModalParents = useMemo(() => {
    const q = modalParentSearch.trim().toLowerCase();
    if (!q) return allParents;
    return allParents.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.email.toLowerCase().includes(q) ||
        p.identifier.toLowerCase().includes(q)
    );
  }, [allParents, modalParentSearch]);

  const handleExportCsv = () => {
    const csv = buildCsvContent(
      ['Kelas', 'NIS Siswa', 'Nama Siswa', 'Nama Orang Tua'],
      filteredRows.map((row) => [
        row.className,
        row.studentNis,
        row.studentName,
        row.parentNamesText || 'Belum tertaut',
      ])
    );
    triggerCsvDownload('relasi-orang-tua-siswa.csv', csv);
    onNotify(`Daftar relasi orang tua (${filteredRows.length} siswa) berhasil diunduh.`);
  };

  const handleOpenEdit = (studentId: string) => {
    setEditingStudentId(studentId);
    setModalParentSearch('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Relasi Orang Tua & Siswa
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Tabel hubungan kelas, NIS siswa, nama siswa, dan akun orang tua/wali yang tertaut.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={filteredRows.length === 0}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          <span>Unduh CSV</span>
        </button>
      </div>

      {/* Filter & pencarian */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter kelas pada tabel relasi orang tua"
            value={classFilter}
            onChange={(e) => {
              setClassFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-teal-700 focus:outline-none"
          >
            <option value="all">Semua Kelas</option>
            {state.classes.map((cls) => (
              <option key={cls.id} value={cls.id}>
                Kelas {cls.name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            {([
              { id: 'all', label: `Semua (${relationRows.length})` },
              { id: 'linked', label: `Tertaut (${linkedCount})` },
              { id: 'unlinked', label: `Belum (${relationRows.length - linkedCount})` },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setStatusFilter(opt.id);
                  setPage(1);
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                  statusFilter === opt.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative w-full lg:w-80">
          <Search
            className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Cari kelas, NIS, siswa, atau orang tua..."
            aria-label="Cari relasi orang tua dan siswa"
            className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-8 py-2 text-xs focus:border-teal-700 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setPage(1);
              }}
              aria-label="Bersihkan pencarian relasi"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Tabel Relasi Orang Tua & Siswa */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-sm text-left min-w-[680px]">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
            <tr>
              <th className="px-4 py-3">Kelas</th>
              <th className="px-4 py-3">NIS Siswa</th>
              <th className="px-4 py-3">Nama Siswa</th>
              <th className="px-4 py-3">Nama Orang Tua</th>
              <th className="px-4 py-3 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {pagedRows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                  {relationRows.length === 0
                    ? 'Belum ada akun siswa terdaftar. Tambahkan terlebih dahulu di menu Manajemen Akun.'
                    : 'Tidak ada data siswa atau orang tua yang cocok dengan filter pencarian.'}
                </td>
              </tr>
            ) : (
              pagedRows.map((row) => (
                <tr key={row.studentId} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-medium text-slate-700 whitespace-nowrap">
                    {row.className}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                    {row.studentNis}
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-900">
                    {row.studentName}
                  </td>
                  <td className="px-4 py-3">
                    {row.parents.length > 0 ? (
                      <div className="space-y-0.5">
                        {row.parents.map((parent) => (
                          <div key={parent.id} className="text-slate-800">
                            <span className="font-medium">{parent.name}</span>
                            <span className="ml-1.5 text-xs text-slate-500">
                              ({parent.email})
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">Belum tertaut</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleOpenEdit(row.studentId)}
                      aria-label={`Atur orang tua untuk ${row.studentName}`}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-teal-600 hover:bg-teal-50 hover:text-teal-800 cursor-pointer"
                    >
                      {row.parents.length > 0 ? (
                        <>
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                          <span>Ubah</span>
                        </>
                      ) : (
                        <>
                          <Plus className="h-3 w-3" aria-hidden="true" />
                          <span>Tautkan</span>
                        </>
                      )}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {filteredRows.length > PAGE_SIZE && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600">
          <span className="tabular-nums">
            Menampilkan {(safePage - 1) * PAGE_SIZE + 1}–
            {Math.min(safePage * PAGE_SIZE, filteredRows.length)} dari {filteredRows.length} siswa
          </span>
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sebelumnya</span>
            </button>
            <span className="px-2 font-mono tabular-nums">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              <span>Berikutnya</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Dialog atur orang tua untuk siswa terpilih */}
      {activeStudentRow && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-relasi-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
        >
          <div className="w-full max-w-lg rounded-xl bg-white border border-slate-200 shadow-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="edit-relasi-title" className="text-base font-semibold text-slate-900">
                  Atur Orang Tua — {activeStudentRow.studentName}
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  Kelas {activeStudentRow.className} · NIS{' '}
                  <span className="font-mono tabular-nums">{activeStudentRow.studentNis}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingStudentId(null)}
                aria-label="Tutup dialog atur orang tua"
                className="p-1 rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {allParents.length === 0 ? (
              <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-500 text-center">
                Belum ada akun Orang Tua terdaftar. Tambahkan terlebih dahulu di menu Manajemen Akun.
              </p>
            ) : (
              <>
                <div className="relative">
                  <Search
                    className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={modalParentSearch}
                    onChange={(e) => setModalParentSearch(e.target.value)}
                    placeholder="Cari nama, email, atau ID orang tua..."
                    aria-label="Cari akun orang tua di dialog"
                    className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {filteredModalParents.length === 0 ? (
                    <p className="py-4 text-center text-xs text-slate-500">
                      Tidak ada akun orang tua yang cocok.
                    </p>
                  ) : (
                    filteredModalParents.slice(0, 60).map((parent) => {
                      const checked = (parent.linkedStudentIds ?? []).includes(
                        activeStudentRow.studentId
                      );
                      return (
                        <label
                          key={parent.id}
                          className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 cursor-pointer transition-colors ${
                            checked
                              ? 'border-teal-600 bg-teal-50/50'
                              : 'border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              onToggleParentStudentLink(parent.id, activeStudentRow.studentId)
                            }
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-teal-700"
                          />
                          <span className="min-w-0">
                            <span className="block text-sm font-medium text-slate-900 truncate">
                              {parent.name}
                            </span>
                            <span className="block text-xs text-slate-500 truncate">
                              {parent.identifier} · {parent.email}
                            </span>
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setEditingStudentId(null)}
                className="rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-medium text-white hover:bg-[#115E59] cursor-pointer"
              >
                Selesai
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
