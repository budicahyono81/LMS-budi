import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Printer, Search } from 'lucide-react';
import type { LMSState } from '../../types/lms';
import {
  buildCsvContent,
  buildLMSActivityIndex,
  computeOverallSubjectPercent,
  computeSubjectMeetingProgress,
  formatDateId,
  getMeetingCompleteness,
  triggerCsvDownload,
} from '../../utils/lmsLogic';
import { SchoolLogo } from '../SchoolLogo';

interface PrincipalViewProps {
  state: LMSState;
  onNotify: (message: string, variant?: 'success' | 'error' | 'info') => void;
}

const LAGGING_PAGE_SIZE = 20;

export function PrincipalView({ state, onNotify }: PrincipalViewProps) {
  const [classFilter, setClassFilter] = useState('all');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [laggingSearch, setLaggingSearch] = useState('');
  const [laggingPage, setLaggingPage] = useState(1);

  const filteredMeetings = useMemo(() => {
    return state.meetings.filter((m) => {
      if (classFilter !== 'all' && m.classId !== classFilter) return false;
      if (subjectFilter !== 'all' && m.subjectId !== subjectFilter) return false;
      if (dateFrom && m.scheduledDate < dateFrom) return false;
      if (dateTo && m.scheduledDate > dateTo) return false;
      return true;
    });
  }, [state.meetings, classFilter, subjectFilter, dateFrom, dateTo]);

  const students = useMemo(() => {
    return state.users.filter(
      (u) => u.role === 'siswa' && (classFilter === 'all' || u.classId === classFilter)
    );
  }, [state.users, classFilter]);

  const metrics = useMemo(() => {
    const index = buildLMSActivityIndex(state);
    const meetingIds = new Set(filteredMeetings.map((m) => m.id));
    const userById = new Map(state.users.map((u) => [u.id, u]));
    const classById = new Map(state.classes.map((c) => [c.id, c]));
    const subjectById = new Map(state.subjects.map((s) => [s.id, s]));

    const studentsByClass = new Map<string, typeof state.users>();
    for (const u of state.users) {
      if (u.role !== 'siswa' || !u.classId) continue;
      const list = studentsByClass.get(u.classId);
      if (list) list.push(u);
      else studentsByClass.set(u.classId, [u]);
    }

    const expectedAttendance = filteredMeetings.reduce(
      (acc, m) => acc + (studentsByClass.get(m.classId)?.length ?? 0),
      0
    );

    const presentCount = state.attendanceRecords.filter(
      (r) => meetingIds.has(r.meetingId) && r.status === 'hadir'
    ).length;
    const attendanceRate =
      expectedAttendance > 0 ? Math.round((presentCount / expectedAttendance) * 100) : 0;

    // Precompute submissions per class for filtered meetings in O(M)
    const submissionsByClass = new Map<string, number>();
    let totalSubmissions = 0;
    for (const sub of state.assignmentSubmissions) {
      if (!meetingIds.has(sub.meetingId)) continue;
      totalSubmissions++;
      const stu = userById.get(sub.studentId);
      if (stu?.classId) {
        submissionsByClass.set(stu.classId, (submissionsByClass.get(stu.classId) ?? 0) + 1);
      }
    }

    // Kelengkapan input materi per mata pelajaran
    const subjectStats = state.subjects
      .filter((s) => subjectFilter === 'all' || s.id === subjectFilter)
      .map((sub) => {
        const subMeetings = filteredMeetings.filter((m) => m.subjectId === sub.id);
        const avgCompleteness =
          subMeetings.length > 0
            ? Math.round(
                subMeetings.reduce((acc, m) => acc + getMeetingCompleteness(m).percent, 0) /
                  subMeetings.length
              )
            : 0;
        const assignment = state.teacherAssignments.find(
          (ta) => ta.subjectId === sub.id && (classFilter === 'all' || ta.classId === classFilter)
        );
        const teacher = assignment ? userById.get(assignment.teacherId) : undefined;
        return {
          subject: sub,
          teacherName: teacher?.name ?? 'Belum ditugaskan',
          meetingCount: subMeetings.length,
          completenessPercent: avgCompleteness,
        };
      });

    const overallMaterialCompleteness =
      filteredMeetings.length > 0
        ? Math.round(
            filteredMeetings.reduce((acc, m) => acc + getMeetingCompleteness(m).percent, 0) /
              filteredMeetings.length
          )
        : 0;

    const activeSubjects = state.subjects.filter(
      (s) => subjectFilter === 'all' || s.id === subjectFilter
    );

    // Progres penyelesaian pertemuan per kelas (O(1) lookup via LMSActivityIndex)
    const classStats = state.classes
      .filter((c) => classFilter === 'all' || c.id === classFilter)
      .map((cls) => {
        const clsStudents = studentsByClass.get(cls.id) ?? [];
        let sumPercent = 0;
        let countPercent = 0;
        for (const student of clsStudents) {
          for (const sub of activeSubjects) {
            const list = computeSubjectMeetingProgress(state, student.id, sub.id, cls.id, index).filter(
              (p) => meetingIds.has(p.meetingId)
            );
            if (list.length > 0) {
              sumPercent += computeOverallSubjectPercent(list);
              countPercent++;
            }
          }
        }
        const avgProgress = countPercent > 0 ? Math.round(sumPercent / countPercent) : 0;
        return {
          cls,
          studentCount: clsStudents.length,
          avgProgress,
          totalSubmissions: submissionsByClass.get(cls.id) ?? 0,
        };
      });

    const overallClassProgress =
      classStats.length > 0
        ? Math.round(classStats.reduce((a, c) => a + c.avgProgress, 0) / classStats.length)
        : 0;

    // Daftar siswa & guru yang tertinggal jadwal
    const laggingStudents = students
      .map((student) => {
        const clsId = student.classId ?? '';
        const list = activeSubjects.flatMap((sub) =>
          computeSubjectMeetingProgress(state, student.id, sub.id, clsId, index).filter((p) =>
            meetingIds.has(p.meetingId)
          )
        );
        const avg = computeOverallSubjectPercent(list);
        const incompleteCount = list.filter((p) => !p.isCompleted).length;
        return { student, className: classById.get(clsId)?.name ?? '—', avg, incompleteCount };
      })
      .filter((row) => row.incompleteCount > 0 && row.avg < 80)
      .sort((a, b) => a.avg - b.avg);

    const assignmentBySubClass = new Map(
      state.teacherAssignments.map((x) => [`${x.subjectId}::${x.classId}`, x.teacherId])
    );

    const laggingTeachers = filteredMeetings
      .map((m) => {
        const completeness = getMeetingCompleteness(m);
        const teacherId = assignmentBySubClass.get(`${m.subjectId}::${m.classId}`);
        return {
          meeting: m,
          teacher: teacherId ? userById.get(teacherId) : undefined,
          subject: subjectById.get(m.subjectId),
          cls: classById.get(m.classId),
          completeness,
        };
      })
      .filter((item) => item.completeness.percent < 100);

    return {
      attendanceRate,
      overallMaterialCompleteness,
      overallClassProgress,
      totalSubmissions,
      subjectStats,
      classStats,
      laggingStudents,
      laggingTeachers,
    };
  }, [state, filteredMeetings, students, classFilter, subjectFilter]);

  const filteredLaggingStudents = useMemo(() => {
    const q = laggingSearch.trim().toLowerCase();
    if (!q) return metrics.laggingStudents;
    return metrics.laggingStudents.filter(
      (row) =>
        row.student.name.toLowerCase().includes(q) ||
        row.student.identifier.toLowerCase().includes(q) ||
        row.className.toLowerCase().includes(q)
    );
  }, [metrics.laggingStudents, laggingSearch]);

  const totalLaggingPages = Math.max(1, Math.ceil(filteredLaggingStudents.length / LAGGING_PAGE_SIZE));
  const safeLaggingPage = Math.min(laggingPage, totalLaggingPages);
  const pagedLaggingStudents = filteredLaggingStudents.slice(
    (safeLaggingPage - 1) * LAGGING_PAGE_SIZE,
    safeLaggingPage * LAGGING_PAGE_SIZE
  );

  const handleExportCsv = () => {
    const headers = [
      'Kategori',
      'Nama',
      'Keterangan',
      'Persentase',
      'Jumlah Pertemuan / Item',
    ];
    const rows: Array<Array<string | number>> = [];
    for (const s of metrics.subjectStats) {
      rows.push([
        'Kelengkapan Materi Mapel',
        s.subject.name,
        s.teacherName,
        `${s.completenessPercent}%`,
        s.meetingCount,
      ]);
    }
    for (const c of metrics.classStats) {
      rows.push([
        'Progres Kelas',
        `Kelas ${c.cls.name}`,
        `${c.studentCount} siswa`,
        `${c.avgProgress}%`,
        c.totalSubmissions,
      ]);
    }
    for (const ls of metrics.laggingStudents) {
      rows.push([
        'Siswa Tertinggal',
        ls.student.name,
        `Kelas ${ls.className}`,
        `${ls.avg}%`,
        `${ls.incompleteCount} pertemuan belum tuntas`,
      ]);
    }
    const csv = buildCsvContent(headers, rows);
    triggerCsvDownload(`laporan-eksekutif-${state.config.academicYear.replace('/', '-')}.csv`, csv);
    onNotify('Ringkasan laporan eksekutif berhasil diunduh (CSV).');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="flex items-start gap-3">
          {state.config.schoolLogoUrl && (
            <SchoolLogo
              logoUrl={state.config.schoolLogoUrl}
              schoolName={state.config.schoolName}
              sizeClass="h-11 w-11"
              className="mt-0.5 border border-slate-200"
            />
          )}
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              Monitoring Eksekutif Pembelajaran
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Tampilan pemantauan read-only · {state.config.schoolName} · Semester {state.config.activeSemester} {state.config.academicYear}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 no-print shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Ekspor CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#115E59] cursor-pointer whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cetak Laporan</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 no-print">
        <div>
          <label htmlFor="kepsek-class" className="block text-xs font-medium text-slate-600 mb-1">
            Kelas
          </label>
          <select
            id="kepsek-class"
            value={classFilter}
            onChange={(e) => {
              setClassFilter(e.target.value);
              setLaggingPage(1);
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
          >
            <option value="all">Semua Kelas</option>
            {state.classes.map((cls) => (
              <option key={cls.id} value={cls.id}>Kelas {cls.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="kepsek-subject" className="block text-xs font-medium text-slate-600 mb-1">
            Mata Pelajaran
          </label>
          <select
            id="kepsek-subject"
            value={subjectFilter}
            onChange={(e) => {
              setSubjectFilter(e.target.value);
              setLaggingPage(1);
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
          >
            <option value="all">Semua Mata Pelajaran</option>
            {state.subjects.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="kepsek-from" className="block text-xs font-medium text-slate-600 mb-1">
            Dari Tanggal
          </label>
          <input
            id="kepsek-from"
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setLaggingPage(1);
            }}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-teal-700 focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="kepsek-to" className="block text-xs font-medium text-slate-600 mb-1">
            Sampai Tanggal
          </label>
          <input
            id="kepsek-to"
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setLaggingPage(1);
            }}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-teal-700 focus:outline-none"
          />
        </div>
      </div>

      {/* KPI Strip */}
      <section aria-label="Indikator Kinerja Utama" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Kehadiran Siswa',
            value: `${metrics.attendanceRate}%`,
            note: `${filteredMeetings.length} pertemuan terfilter`,
          },
          {
            label: 'Kelengkapan Input Guru',
            value: `${metrics.overallMaterialCompleteness}%`,
            note: 'Rata-rata 5 komponen kegiatan',
          },
          {
            label: 'Progres Kelas',
            value: `${metrics.overallClassProgress}%`,
            note: `${metrics.classStats.length} rombongan belajar`,
          },
          {
            label: 'Tautan Tugas Masuk',
            value: `${metrics.totalSubmissions}`,
            note: 'Pengumpulan berbasis URL',
          },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">{kpi.label}</p>
            <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
              {kpi.value}
            </p>
            <p className="mt-1 text-xs text-slate-500">{kpi.note}</p>
          </div>
        ))}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Kelengkapan per Mapel */}
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-base font-semibold text-slate-900 mb-4">
            Kelengkapan Input Materi per Mata Pelajaran
          </h2>
          <div className="divide-y divide-slate-100 max-h-[380px] overflow-y-auto pr-1">
            {metrics.subjectStats.map((item) => (
              <div key={item.subject.id} className="py-3 space-y-2">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 truncate">{item.subject.name}</p>
                    <p className="text-xs text-slate-500 truncate">
                      {item.teacherName} · {item.meetingCount} pertemuan
                    </p>
                  </div>
                  <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums shrink-0">
                    {item.completenessPercent}%
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      item.completenessPercent === 100
                        ? 'bg-emerald-600'
                        : item.completenessPercent >= 60
                          ? 'bg-teal-600'
                          : 'bg-amber-500'
                    }`}
                    style={{ width: `${item.completenessPercent}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Progres per Kelas */}
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-base font-semibold text-slate-900 mb-4">
            Progres Penyelesaian Pertemuan per Kelas
          </h2>
          <div className="divide-y divide-slate-100 max-h-[380px] overflow-y-auto pr-1">
            {metrics.classStats.map((item) => (
              <div key={item.cls.id} className="py-3 space-y-2">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <div>
                    <p className="font-medium text-slate-900">Kelas {item.cls.name}</p>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {item.studentCount} siswa · {item.totalSubmissions} tugas terkumpul
                    </p>
                  </div>
                  <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {item.avgProgress}%
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      item.avgProgress >= 75
                        ? 'bg-emerald-600'
                        : item.avgProgress >= 40
                          ? 'bg-teal-600'
                          : 'bg-amber-500'
                    }`}
                    style={{ width: `${item.avgProgress}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Daftar Tertinggal Jadwal */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">
              Siswa yang Perlu Tindak Lanjut ({filteredLaggingStudents.length})
            </h2>
            {metrics.laggingStudents.length > 5 && (
              <div className="relative w-full sm:w-48 no-print">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <input
                  type="text"
                  value={laggingSearch}
                  onChange={(e) => {
                    setLaggingSearch(e.target.value);
                    setLaggingPage(1);
                  }}
                  placeholder="Cari siswa/kelas..."
                  aria-label="Cari siswa tertinggal"
                  className="w-full rounded-lg border border-slate-300 pl-8 pr-2.5 py-1.5 text-xs focus:border-teal-700 focus:outline-none"
                />
              </div>
            )}
          </div>
          {filteredLaggingStudents.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">
              {metrics.laggingStudents.length === 0
                ? 'Seluruh siswa pada filter saat ini berada pada jalur penyelesaian yang baik.'
                : 'Tidak ada siswa yang sesuai dengan kata kunci pencarian.'}
            </p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="text-xs font-medium text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-2 pr-3">Nama Siswa</th>
                      <th className="py-2 pr-3">Kelas</th>
                      <th className="py-2 pr-3 text-right">Progres</th>
                      <th className="py-2 text-right">Tertinggal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pagedLaggingStudents.map(({ student, className, avg, incompleteCount }) => (
                      <tr key={student.id}>
                        <td className="py-2.5 pr-3 font-medium text-slate-900">{student.name}</td>
                        <td className="py-2.5 pr-3 text-slate-600">{className}</td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-amber-700 font-medium">
                          {avg}%
                        </td>
                        <td className="py-2.5 text-right text-xs text-slate-600 tabular-nums whitespace-nowrap">
                          {incompleteCount} pertemuan
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {totalLaggingPages > 1 && (
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs text-slate-500 no-print">
                  <span className="tabular-nums">
                    Halaman {safeLaggingPage} dari {totalLaggingPages}
                  </span>
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      disabled={safeLaggingPage <= 1}
                      onClick={() => setLaggingPage((p) => Math.max(1, p - 1))}
                      aria-label="Halaman sebelumnya"
                      className="p-1 rounded border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={safeLaggingPage >= totalLaggingPages}
                      onClick={() => setLaggingPage((p) => Math.min(totalLaggingPages, p + 1))}
                      aria-label="Halaman berikutnya"
                      className="p-1 rounded border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-base font-semibold text-slate-900 mb-3">
            Pertemuan Guru Belum Lengkap ({metrics.laggingTeachers.length})
          </h2>
          {metrics.laggingTeachers.length === 0 ? (
            <p className="text-sm text-emerald-700 py-4">
              Semua pertemuan telah memiliki 5 komponen kegiatan lengkap.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm max-h-[420px] overflow-y-auto pr-1">
              {metrics.laggingTeachers.slice(0, 50).map(({ meeting, teacher, subject, cls, completeness }) => (
                <li key={meeting.id} className="py-2.5 flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium text-slate-900">
                      {subject?.name} · Kelas {cls?.name} — P{meeting.orderNumber}
                    </p>
                    <p className="text-xs text-slate-500">
                      {teacher?.name ?? 'Guru belum ditugaskan'} · {formatDateId(meeting.scheduledDate)} · Kurang: {completeness.missingComponents.join(', ')}
                    </p>
                  </div>
                  <span className="font-mono text-xs font-semibold text-amber-700 tabular-nums shrink-0">
                    {completeness.percent}%
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
