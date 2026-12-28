import { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import type { LMSState } from '../../types/lms';
import {
  buildCsvContent,
  buildHomeroomOverviewRows,
  triggerCsvDownload,
} from '../../utils/lmsLogic';

interface HomeroomPanelProps {
  state: LMSState;
  onNotify: (message: string, variant?: 'success' | 'error' | 'info') => void;
}

const PAGE_SIZE = 25;

export function HomeroomPanel({ state, onNotify }: HomeroomPanelProps) {
  const [classFilter, setClassFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  const teacherById = useMemo(
    () =>
      new Map(
        state.users.filter((u) => u.role === 'guru').map((t) => [t.id, t])
      ),
    [state.users]
  );

  const allRows = useMemo(() => buildHomeroomOverviewRows(state), [state]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allRows.filter((row) => {
      if (classFilter !== 'all' && row.classId !== classFilter) return false;
      if (!q) return true;
      return (
        row.className.toLowerCase().includes(q) ||
        row.studentName.toLowerCase().includes(q) ||
        row.studentNis.toLowerCase().includes(q) ||
        row.parentNamesText.toLowerCase().includes(q) ||
        row.teachingTeachersText.toLowerCase().includes(q) ||
        row.homeroomTeacherName.toLowerCase().includes(q)
      );
    });
  }, [allRows, classFilter, searchQuery]);

  const stats = useMemo(() => {
    if (filteredRows.length === 0) {
      return { totalStudents: 0, avgProgress: 0, onTrackCount: 0, linkedParentsCount: 0 };
    }
    let progressSum = 0;
    let onTrackCount = 0;
    let linkedParentsCount = 0;
    for (const row of filteredRows) {
      progressSum += row.overallProgressPercent;
      if (row.overallProgressPercent >= 75) onTrackCount += 1;
      if (row.parentNames.length > 0) linkedParentsCount += 1;
    }
    return {
      totalStudents: filteredRows.length,
      avgProgress: Math.round(progressSum / filteredRows.length),
      onTrackCount,
      linkedParentsCount,
    };
  }, [filteredRows]);

  const selectedClassObj =
    classFilter !== 'all' ? state.classes.find((c) => c.id === classFilter) : undefined;
  const selectedHomeroomName = selectedClassObj?.homeroomTeacherId
    ? teacherById.get(selectedClassObj.homeroomTeacherId)?.name ?? 'Belum ditentukan'
    : 'Belum ditentukan';

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = filteredRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleExportCsv = () => {
    const csv = buildCsvContent(
      [
        'Kelas',
        'Wali Kelas',
        'NIS Siswa',
        'Nama Siswa',
        'Nama Orang Tua',
        'Guru yang Mengajar',
        'Progress Belajar (%)',
        'Pertemuan Tuntas',
      ],
      filteredRows.map((row) => [
        row.className,
        row.homeroomTeacherName,
        row.studentNis,
        row.studentName,
        row.parentNamesText || 'Belum tertaut',
        row.teachingTeachersText || 'Belum ada guru ditugaskan',
        row.overallProgressPercent,
        `${row.completedMeetingsCount}/${row.totalMeetingsCount}`,
      ])
    );
    triggerCsvDownload('rekap-wali-kelas.csv', csv);
    onNotify(`Rekap wali kelas (${filteredRows.length} siswa) berhasil diunduh.`);
  };

  const getProgressBarColor = (percent: number): string => {
    if (percent >= 80) return 'bg-emerald-600';
    if (percent >= 50) return 'bg-[#1D4ED8]';
    if (percent > 0) return 'bg-amber-500';
    return 'bg-slate-300';
  };

  const getProgressTextColor = (percent: number): string => {
    if (percent >= 80) return 'text-emerald-700';
    if (percent >= 50) return 'text-blue-700';
    if (percent > 0) return 'text-amber-700';
    return 'text-slate-500';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Data Wali Kelas
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Pantau daftar siswa, orang tua/wali, guru pengajar kelas, dan progres belajar setiap siswa.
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

      {/* Ringkasan metrik */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
          <p className="text-xs font-medium text-slate-500">Jumlah Siswa</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.totalStudents}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {stats.linkedParentsCount} siswa terhubung dengan akun orang tua
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
          <p className="text-xs font-medium text-slate-500">Rata-rata Progress Belajar</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.avgProgress}%
          </p>
          <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${getProgressBarColor(stats.avgProgress)}`}
              style={{ width: `${stats.avgProgress}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
          <p className="text-xs font-medium text-slate-500">
            {selectedClassObj ? `Wali Kelas ${selectedClassObj.name}` : 'Siswa Progres Baik (≥75%)'}
          </p>
          {selectedClassObj ? (
            <>
              <div className="mt-1 flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-teal-700 shrink-0" aria-hidden="true" />
                <p className="text-base font-semibold text-slate-900 truncate">
                  {selectedHomeroomName}
                </p>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                {stats.onTrackCount} dari {stats.totalStudents} siswa mencapai ≥75%
              </p>
            </>
          ) : (
            <>
              <p className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">
                {stats.onTrackCount}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                dari {stats.totalStudents} siswa di seluruh kelas
              </p>
            </>
          )}
        </div>
      </div>

      {/* Filter kelas & pencarian */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter kelas pada menu wali kelas"
            value={classFilter}
            onChange={(e) => {
              setClassFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-teal-700 focus:outline-none"
          >
            <option value="all">Semua Kelas ({state.classes.length})</option>
            {state.classes.map((cls) => {
              const homeroom = cls.homeroomTeacherId
                ? teacherById.get(cls.homeroomTeacherId)?.name
                : undefined;
              return (
                <option key={cls.id} value={cls.id}>
                  Kelas {cls.name}
                  {homeroom ? ` — Wali: ${homeroom}` : ''}
                </option>
              );
            })}
          </select>
        </div>

        <div className="relative w-full sm:w-80">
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
            placeholder="Cari siswa, orang tua, guru, atau kelas..."
            aria-label="Cari data wali kelas"
            className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-8 py-2 text-xs focus:border-teal-700 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setPage(1);
              }}
              aria-label="Bersihkan pencarian wali kelas"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Tabel Wali Kelas */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-sm text-left min-w-[780px]">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
            <tr>
              <th className="px-4 py-3">Nama Siswa</th>
              <th className="px-4 py-3">Nama Orang Tua</th>
              <th className="px-4 py-3">Guru yang Mengajar</th>
              <th className="px-4 py-3 w-[260px]">Progress Belajar Siswa</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {pagedRows.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-sm text-slate-500">
                  {allRows.length === 0
                    ? 'Belum ada data siswa. Tambahkan kelas dan akun siswa terlebih dahulu.'
                    : 'Tidak ada data siswa yang cocok dengan filter atau pencarian.'}
                </td>
              </tr>
            ) : (
              pagedRows.map((row) => (
                <tr key={row.studentId} className="hover:bg-slate-50/70 align-top">
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">{row.studentName}</p>
                    <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                      Kelas {row.className} · NIS <span className="font-mono">{row.studentNis}</span>
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Wali: {row.homeroomTeacherName}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    {row.parentNames.length > 0 ? (
                      <div className="space-y-0.5">
                        {row.parentNames.map((name) => (
                          <p key={name} className="text-slate-800 font-medium">
                            {name}
                          </p>
                        ))}
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">Belum tertaut</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {row.teachingTeachers.length > 0 ? (
                      <ul className="space-y-1">
                        {row.teachingTeachers.map((entry) => (
                          <li key={entry.teacherId} className="text-xs text-slate-800">
                            <span className="font-medium">{entry.teacherName}</span>
                            <span className="text-slate-500">
                              {' '}
                              — {entry.subjects.join(', ')}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span className="text-xs text-slate-400">Belum ada guru ditugaskan</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className={`font-semibold tabular-nums ${getProgressTextColor(row.overallProgressPercent)}`}>
                        {row.overallProgressPercent}%
                      </span>
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        {row.totalMeetingsCount > 0
                          ? `${row.completedMeetingsCount}/${row.totalMeetingsCount} pertemuan tuntas`
                          : 'Belum ada pertemuan aktif'}
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${getProgressBarColor(row.overallProgressPercent)}`}
                        style={{ width: `${row.overallProgressPercent}%` }}
                      />
                    </div>
                    {row.subjectProgress.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                        {row.subjectProgress.map((sp) => (
                          <span key={sp.subjectId} className="tabular-nums">
                            {sp.subjectName}: <strong className="text-slate-700">{sp.percent}%</strong>
                          </span>
                        ))}
                      </div>
                    )}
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
    </div>
  );
}
