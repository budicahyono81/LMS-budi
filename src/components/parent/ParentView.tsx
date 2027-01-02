import { useMemo } from 'react';
import type { LMSState, UserAccount } from '../../types/lms';
import {
  computeOverallSubjectPercent,
  computeSubjectMeetingProgress,
  formatDateTimeId,
  getMeetingMinQuizScore,
  getQuizVerificationState,
} from '../../utils/lmsLogic';

interface ParentViewProps {
  currentUser: UserAccount;
  state: LMSState;
  selectedChildId: string;
  onSelectChildId: (id: string) => void;
  selectedSubjectId: string;
}

type ParentStatusKey = 'none' | 'pending' | 'remedial' | 'passed';

function getStatusBadge(status: ParentStatusKey): { label: string; className: string } {
  switch (status) {
    case 'passed':
      return {
        label: 'Siswa sudah tuntas',
        className: 'text-emerald-700 font-medium',
      };
    case 'remedial':
      return {
        label: 'Remidi',
        className: 'text-rose-700 font-medium',
      };
    case 'pending':
      return {
        label: 'Nilai belum diverifikasi',
        className: 'text-amber-800 font-medium',
      };
    default:
      return {
        label: 'Belum dikerjakan',
        className: 'text-slate-500',
      };
  }
}

export function ParentView({
  currentUser,
  state,
  selectedChildId,
  onSelectChildId,
  selectedSubjectId,
}: ParentViewProps) {
  const linkedStudents = state.users.filter(
    (u) => u.role === 'siswa' && (currentUser.linkedStudentIds ?? []).includes(u.id)
  );

  const child =
    linkedStudents.find((s) => s.id === selectedChildId) ?? linkedStudents[0] ?? null;

  const enrolledSubjects = useMemo(() => {
    if (!child) return [];
    return state.subjects.filter((sub) =>
      state.meetings.some(
        (m) => m.subjectId === sub.id && m.classId === child.classId && m.active
      )
    );
  }, [state.subjects, state.meetings, child]);

  if (!child) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
        <h1 className="text-lg font-semibold text-slate-900">Belum ada anak tertaut</h1>
        <p className="text-sm text-slate-600">
          Hubungi Super Admin sekolah untuk menautkan akun Anda dengan data siswa (anak).
        </p>
      </div>
    );
  }

  const childClass = state.classes.find((c) => c.id === child.classId);

  const activeSubjectFilter =
    selectedSubjectId === 'all' ||
    enrolledSubjects.some((s) => s.id === selectedSubjectId)
      ? selectedSubjectId
      : 'all';

  const visibleSubjects =
    activeSubjectFilter === 'all'
      ? enrolledSubjects
      : enrolledSubjects.filter((s) => s.id === activeSubjectFilter);

  const subjectProgressRows = visibleSubjects.map((sub) => {
    const list = computeSubjectMeetingProgress(state, child.id, sub.id, child.classId ?? '');
    return {
      subject: sub,
      percent: computeOverallSubjectPercent(list),
      completed: list.filter((p) => p.isCompleted).length,
      total: list.length,
    };
  });

  const childMeetings = state.meetings
    .filter(
      (m) =>
        m.classId === child.classId &&
        m.active &&
        (activeSubjectFilter === 'all' || m.subjectId === activeSubjectFilter)
    )
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));

  const allowedMeetingIds = new Set(childMeetings.map((m) => m.id));

  const attendanceLogs = state.attendanceRecords
    .filter((r) => r.studentId === child.id && allowedMeetingIds.has(r.meetingId))
    .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));

  const quizLogs = state.quizAttempts
    .filter((q) => q.studentId === child.id && allowedMeetingIds.has(q.meetingId))
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Pantauan Belajar Anak
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {child.name} · Kelas {childClass?.name ?? '—'} · NIS{' '}
            <span className="font-mono tabular-nums">{child.identifier}</span>
          </p>
        </div>

        {linkedStudents.length > 1 && (
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
            {linkedStudents.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelectChildId(s.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                  s.id === child.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {s.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Progres per mata pelajaran */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">
          Progres Pertemuan per Mata Pelajaran
        </h2>
        {subjectProgressRows.length === 0 ? (
          <p className="text-sm text-slate-500">
            Belum ada mata pelajaran atau pertemuan aktif untuk kelas anak Anda saat ini.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {subjectProgressRows.map((row) => (
              <div key={row.subject.id} className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-medium text-slate-900 truncate">{row.subject.name}</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums shrink-0">
                    {row.percent}%
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      row.percent === 100 ? 'bg-emerald-600' : 'bg-[#0F766E]'
                    }`}
                    style={{ width: `${row.percent}%` }}
                  />
                </div>
                <p className="text-xs text-slate-500 tabular-nums">
                  {row.completed} dari {row.total} pertemuan selesai
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Status Tugas Harian (tanpa kolom angka nilai, dengan catatan guru) */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">Status Tugas Harian</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left min-w-[680px]">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-5 py-3">Mata Pelajaran & Tugas</th>
                <th className="px-4 py-3 whitespace-nowrap">Waktu Kirim</th>
                <th className="px-4 py-3 whitespace-nowrap">Status Ketuntasan</th>
                <th className="px-5 py-3 min-w-[220px]">Catatan Guru</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {childMeetings.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-6 text-center text-sm text-slate-500">
                    Belum ada tugas harian aktif untuk mata pelajaran ini.
                  </td>
                </tr>
              ) : (
                childMeetings.map((m) => {
                  const sub = state.subjects.find((s) => s.id === m.subjectId);
                  const submission = state.assignmentSubmissions.find(
                    (x) => x.meetingId === m.id && x.studentId === child.id
                  );
                  const minScore = getMeetingMinQuizScore(m, state.config.minQuizScore);

                  let statusKey: ParentStatusKey = 'none';
                  if (submission) {
                    if (submission.score === null) {
                      statusKey = 'pending';
                    } else if (submission.score >= minScore) {
                      statusKey = 'passed';
                    } else {
                      statusKey = 'remedial';
                    }
                  }
                  const badge = getStatusBadge(statusKey);
                  const teacherNote = submission?.feedback?.trim() ?? '';

                  return (
                    <tr key={m.id} className="align-top hover:bg-slate-50/60">
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-900">{m.assignment.title}</p>
                        <p className="text-xs text-slate-500">
                          {sub?.name} · Pertemuan {m.orderNumber}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {submission ? formatDateTimeId(submission.submittedAt) : '—'}
                      </td>
                      <td className={`px-4 py-3 text-xs whitespace-nowrap ${badge.className}`}>
                        {badge.label}
                      </td>
                      <td className="px-5 py-3 text-xs text-slate-700 leading-relaxed">
                        {teacherNote ? teacherNote : <span className="text-slate-400">—</span>}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Status Ketuntasan Kuis (tanpa angka nilai, dengan catatan guru) */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">Status Ketuntasan Kuis</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left min-w-[680px]">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-5 py-3">Kuis & Pertemuan</th>
                <th className="px-4 py-3 whitespace-nowrap">Waktu Kirim</th>
                <th className="px-4 py-3 whitespace-nowrap">Status Ketuntasan</th>
                <th className="px-5 py-3 min-w-[220px]">Catatan Guru</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {quizLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-6 text-center text-sm text-slate-500">
                    Belum ada pengerjaan kuis pada mata pelajaran ini.
                  </td>
                </tr>
              ) : (
                quizLogs.map((qz) => {
                  const meeting = state.meetings.find((m) => m.id === qz.meetingId);
                  const subject = state.subjects.find((s) => s.id === meeting?.subjectId);
                  const minScore = meeting
                    ? getMeetingMinQuizScore(meeting, state.config.minQuizScore)
                    : state.config.minQuizScore;
                  const quizState = getQuizVerificationState(qz, minScore);
                  const badge = getStatusBadge(quizState);
                  const teacherNote = qz.teacherFeedback?.trim() ?? '';

                  return (
                    <tr key={qz.id} className="align-top hover:bg-slate-50/60">
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-900">{meeting?.quiz.title ?? 'Kuis'}</p>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {subject?.name} · Pertemuan {meeting?.orderNumber ?? '—'}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {formatDateTimeId(qz.submittedAt)}
                      </td>
                      <td className={`px-4 py-3 text-xs whitespace-nowrap ${badge.className}`}>
                        {badge.label}
                      </td>
                      <td className="px-5 py-3 text-xs text-slate-700 leading-relaxed">
                        {teacherNote ? teacherNote : <span className="text-slate-400">—</span>}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Log Presensi Harian */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <h2 className="text-base font-semibold text-slate-900 mb-3">Log Presensi Harian</h2>
        {attendanceLogs.length === 0 ? (
          <p className="text-sm text-slate-500">
            Belum ada catatan presensi pada mata pelajaran ini.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {attendanceLogs.map((att) => {
              const meeting = state.meetings.find((m) => m.id === att.meetingId);
              const subject = state.subjects.find((s) => s.id === meeting?.subjectId);
              return (
                <li key={att.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 truncate">
                      {subject?.name} · P{meeting?.orderNumber}
                    </p>
                    <p className="font-mono text-xs text-slate-500 tabular-nums">
                      {formatDateTimeId(att.recordedAt)}
                    </p>
                  </div>
                  <span className="text-xs font-medium capitalize text-emerald-700 shrink-0">
                    {att.status}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
