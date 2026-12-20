import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  ExternalLink,
  Lock,
  Unlock,
} from 'lucide-react';
import type {
  AttendanceStatus,
  LMSState,
  Meeting,
  UserAccount,
} from '../../types/lms';
import {
  ACTIVITY_LABELS,
  calculateQuizScore,
  computeOverallSubjectPercent,
  computeSubjectMeetingProgress,
  createId,
  formatDateId,
  formatDateTimeId,
  getMeetingMaterials,
  getMeetingMinQuizScore,
  getQuizVerificationState,
  validateHttpsUrl,
} from '../../utils/lmsLogic';
import { LinkBadge } from '../LinkBadge';

interface StudentViewProps {
  currentUser: UserAccount;
  state: LMSState;
  onUpdateState: (updater: (prev: LMSState) => LMSState) => void;
  onNotify: (message: string, variant?: 'success' | 'error' | 'info') => void;
}

export function StudentView({
  currentUser,
  state,
  onUpdateState,
  onNotify,
}: StudentViewProps) {
  const classId = currentUser.classId ?? '';
  const studentClass = state.classes.find((c) => c.id === classId);

  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(null);
  const [selectedMeetingId, setSelectedMeetingId] = useState<string | null>(null);

  // Local form state for activities
  const [taskUrlInput, setTaskUrlInput] = useState('');
  const [taskNoteInput, setTaskNoteInput] = useState('');
  const [taskError, setTaskError] = useState('');
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [discussionNote, setDiscussionNote] = useState('');

  const enrolledSubjects = useMemo(() => {
    return state.subjects
      .map((sub) => {
        const meetings = state.meetings
          .filter((m) => m.subjectId === sub.id && m.classId === classId && m.active)
          .sort((a, b) => a.orderNumber - b.orderNumber);
        const progressList = computeSubjectMeetingProgress(state, currentUser.id, sub.id, classId);
        const percent = computeOverallSubjectPercent(progressList);
        const completedMeetings = progressList.filter((p) => p.isCompleted).length;
        const assignment = state.teacherAssignments.find(
          (ta) => ta.subjectId === sub.id && ta.classId === classId
        );
        const teacher = state.users.find((u) => u.id === assignment?.teacherId);
        return {
          subject: sub,
          meetings,
          progressList,
          percent,
          completedMeetings,
          teacherName: teacher?.name ?? 'Guru Pengampu',
        };
      })
      .filter((item) => item.meetings.length > 0);
  }, [state, currentUser.id, classId]);

  const activeSubjectBundle =
    enrolledSubjects.find((item) => item.subject.id === selectedSubjectId) ?? null;

  const activeMeeting: Meeting | null =
    activeSubjectBundle?.meetings.find((m) => m.id === selectedMeetingId) ?? null;

  const activeMeetingProgress =
    activeSubjectBundle?.progressList.find((p) => p.meetingId === selectedMeetingId) ?? null;

  const checkAndNotifyNextUnlock = (nextState: LMSState, subjectId: string, meeting: Meeting) => {
    const updatedProgress = computeSubjectMeetingProgress(
      nextState,
      currentUser.id,
      subjectId,
      classId
    );
    const currentP = updatedProgress.find((p) => p.meetingId === meeting.id);
    const nextP = updatedProgress.find((p) => p.orderNumber === meeting.orderNumber + 1);
    if (currentP?.isCompleted && nextP?.isUnlocked) {
      onNotify(
        `Semua kegiatan Pertemuan ${meeting.orderNumber} tuntas. Pertemuan ${nextP.orderNumber} kini terbuka!`,
        'success'
      );
      return true;
    }
    return false;
  };

  const applyAndCheck = (
    meeting: Meeting,
    updater: (prev: LMSState) => LMSState,
    fallbackToast: string
  ) => {
    const wasCompleted =
      computeSubjectMeetingProgress(state, currentUser.id, meeting.subjectId, classId).find(
        (p) => p.meetingId === meeting.id
      )?.isCompleted ?? false;
    const nextState = updater(state);
    onUpdateState(() => nextState);
    if (!wasCompleted) {
      const unlocked = checkAndNotifyNextUnlock(nextState, meeting.subjectId, meeting);
      if (unlocked) return;
    }
    onNotify(fallbackToast, 'success');
  };

  const handleAttendance = (meeting: Meeting, status: AttendanceStatus) => {
    if (!meeting.attendance.isOpen) {
      onNotify('Presensi untuk pertemuan ini sedang ditutup oleh guru.', 'error');
      return;
    }
    applyAndCheck(
      meeting,
      (prev) => {
        const exists = prev.attendanceRecords.some(
          (r) => r.meetingId === meeting.id && r.studentId === currentUser.id
        );
        if (exists) {
          return {
            ...prev,
            attendanceRecords: prev.attendanceRecords.map((r) =>
              r.meetingId === meeting.id && r.studentId === currentUser.id
                ? { ...r, status, recordedAt: new Date().toISOString() }
                : r
            ),
          };
        }
        return {
          ...prev,
          attendanceRecords: [
            ...prev.attendanceRecords,
            {
              id: createId('att'),
              meetingId: meeting.id,
              studentId: currentUser.id,
              status,
              recordedAt: new Date().toISOString(),
            },
          ],
        };
      },
      `Presensi "${status}" berhasil tercatat.`
    );
  };

  const handleCompleteMaterial = (meeting: Meeting) => {
    applyAndCheck(
      meeting,
      (prev) => {
        if (
          prev.materialCompletions.some(
            (r) => r.meetingId === meeting.id && r.studentId === currentUser.id
          )
        ) {
          return prev;
        }
        return {
          ...prev,
          materialCompletions: [
            ...prev.materialCompletions,
            {
              id: createId('mat'),
              meetingId: meeting.id,
              studentId: currentUser.id,
              completedAt: new Date().toISOString(),
            },
          ],
        };
      },
      'Materi ditandai selesai dipelajari.'
    );
  };

  const handleSubmitAssignment = (e: FormEvent, meeting: Meeting) => {
    e.preventDefault();
    const validation = validateHttpsUrl(taskUrlInput, { required: true });
    if (!validation.valid) {
      setTaskError(validation.error ?? 'Tautan tidak valid.');
      return;
    }
    setTaskError('');
    applyAndCheck(
      meeting,
      (prev) => {
        const existing = prev.assignmentSubmissions.find(
          (r) => r.meetingId === meeting.id && r.studentId === currentUser.id
        );
        if (existing) {
          return {
            ...prev,
            assignmentSubmissions: prev.assignmentSubmissions.map((r) =>
              r.id === existing.id
                ? {
                    ...r,
                    answerUrl: validation.normalized,
                    note: taskNoteInput.trim(),
                    submittedAt: new Date().toISOString(),
                  }
                : r
            ),
          };
        }
        return {
          ...prev,
          assignmentSubmissions: [
            ...prev.assignmentSubmissions,
            {
              id: createId('subm'),
              meetingId: meeting.id,
              studentId: currentUser.id,
              answerUrl: validation.normalized,
              note: taskNoteInput.trim(),
              submittedAt: new Date().toISOString(),
              score: null,
              feedback: '',
            },
          ],
        };
      },
      'Tautan jawaban tugas berhasil dikirim.'
    );
  };

  const handleSubmitJsonQuiz = (meeting: Meeting) => {
    const questions = meeting.quiz.questions;
    const selectedArr = questions.map((q) => quizAnswers[q.id]);
    if (selectedArr.some((idx) => idx === undefined)) {
      onNotify('Jawab seluruh pertanyaan kuis sebelum mengumpulkan.', 'error');
      return;
    }
    const meetingMinScore = getMeetingMinQuizScore(meeting, state.config.minQuizScore);
    const result = calculateQuizScore(
      questions,
      selectedArr,
      meetingMinScore
    );
    applyAndCheck(
      meeting,
      (prev) => {
        const existing = prev.quizAttempts.find(
          (r) => r.meetingId === meeting.id && r.studentId === currentUser.id
        );
        const record = {
          id: existing?.id ?? createId('qz'),
          meetingId: meeting.id,
          studentId: currentUser.id,
          score: result.score,
          passed: false,
          teacherVerified: false,
          verificationStatus: 'pending' as const,
          gradedAt: undefined,
          teacherFeedback: undefined,
          submittedAt: new Date().toISOString(),
          mode: 'json' as const,
          selectedAnswers: selectedArr,
        };
        return {
          ...prev,
          quizAttempts: existing
            ? prev.quizAttempts.map((r) => (r.id === existing.id ? record : r))
            : [...prev.quizAttempts, record],
        };
      },
      'Jawaban kuis berhasil dikirim! Skor akan tampil setelah diverifikasi guru.'
    );
  };

  const handleConfirmExternalQuiz = (meeting: Meeting) => {
    applyAndCheck(
      meeting,
      (prev) => {
        const existing = prev.quizAttempts.find(
          (r) => r.meetingId === meeting.id && r.studentId === currentUser.id
        );
        const record = {
          id: existing?.id ?? createId('qz'),
          meetingId: meeting.id,
          studentId: currentUser.id,
          score: 0,
          passed: false,
          teacherVerified: false,
          verificationStatus: 'pending' as const,
          gradedAt: undefined,
          teacherFeedback: undefined,
          submittedAt: new Date().toISOString(),
          mode: 'link' as const,
        };
        return {
          ...prev,
          quizAttempts: existing
            ? prev.quizAttempts.map((r) => (r.id === existing.id ? record : r))
            : [...prev.quizAttempts, record],
        };
      },
      'Kuis eksternal ditandai selesai. Menunggu verifikasi nilai dari guru.'
    );
  };

  const handleConfirmDiscussion = (meeting: Meeting) => {
    applyAndCheck(
      meeting,
      (prev) => {
        const existing = prev.discussionParticipations.find(
          (r) => r.meetingId === meeting.id && r.studentId === currentUser.id
        );
        if (existing) {
          return {
            ...prev,
            discussionParticipations: prev.discussionParticipations.map((r) =>
              r.id === existing.id
                ? {
                    ...r,
                    note: discussionNote.trim() || r.note,
                    joinedAt: new Date().toISOString(),
                  }
                : r
            ),
          };
        }
        return {
          ...prev,
          discussionParticipations: [
            ...prev.discussionParticipations,
            {
              id: createId('dsc'),
              meetingId: meeting.id,
              studentId: currentUser.id,
              joinedAt: new Date().toISOString(),
              note: discussionNote.trim() || 'Hadir dalam sesi diskusi langsung.',
            },
          ],
        };
      },
      'Partisipasi diskusi Live Meet berhasil dicatat.'
    );
    setDiscussionNote('');
  };

  // === VIEW 1: DAFTAR MATA PELAJARAN ===
  if (!activeSubjectBundle) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Mata Pelajaran Saya
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Kelas {studentClass?.name ?? '—'} · Selesaikan 5 kegiatan per pertemuan secara berurutan untuk membuka pertemuan berikutnya.
          </p>
        </div>

        {!state.config.meetingsEnabled && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            Akses pertemuan sedang dinonaktifkan sementara oleh Super Admin.
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {enrolledSubjects.map((item) => (
            <button
              key={item.subject.id}
              type="button"
              onClick={() => {
                setSelectedSubjectId(item.subject.id);
                setSelectedMeetingId(null);
              }}
              className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-teal-600 transition-colors flex flex-col justify-between gap-5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
            >
              <div>
                <p className="text-xs font-mono text-slate-500">
                  {item.subject.code} · {item.teacherName}
                </p>
                <h2 className="mt-1.5 text-lg font-semibold text-slate-900">
                  {item.subject.name}
                </h2>
                <p className="mt-1 text-sm text-slate-600 line-clamp-2">
                  {item.subject.description}
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600 tabular-nums">
                    {item.completedMeetings}/{item.meetings.length} pertemuan tuntas
                  </span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {item.percent}%
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      item.percent === 100 ? 'bg-emerald-600' : 'bg-[#0F766E]'
                    }`}
                    style={{ width: `${item.percent}%` }}
                  />
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // === VIEW 2: DETAIL PERTEMUAN AKTIF (5 KEGIATAN LINK-ONLY) ===
  if (activeMeeting && activeMeetingProgress && activeMeetingProgress.isUnlocked) {
    const attRecord = state.attendanceRecords.find(
      (r) => r.meetingId === activeMeeting.id && r.studentId === currentUser.id
    );
    const matRecord = state.materialCompletions.find(
      (r) => r.meetingId === activeMeeting.id && r.studentId === currentUser.id
    );
    const subRecord = state.assignmentSubmissions.find(
      (r) => r.meetingId === activeMeeting.id && r.studentId === currentUser.id
    );
    const quizRecord = state.quizAttempts.find(
      (r) => r.meetingId === activeMeeting.id && r.studentId === currentUser.id
    );
    const discRecord = state.discussionParticipations.find(
      (r) => r.meetingId === activeMeeting.id && r.studentId === currentUser.id
    );

    const nextProgress = activeSubjectBundle.progressList.find(
      (p) => p.orderNumber === activeMeeting.orderNumber + 1
    );

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <button
              type="button"
              onClick={() => setSelectedMeetingId(null)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:underline cursor-pointer mb-2"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Kembali ke daftar pertemuan {activeSubjectBundle.subject.name}
            </button>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              Pertemuan {activeMeeting.orderNumber}: {activeMeeting.title}
            </h1>
            <p className="mt-1 text-sm text-slate-600">{activeMeeting.summary}</p>
          </div>
          <div className="text-left sm:text-right shrink-0">
            <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
              {activeMeetingProgress.percent}%
            </p>
            <p className="text-xs text-slate-500 tabular-nums">
              {activeMeetingProgress.completedCount}/{activeMeetingProgress.totalCount} kegiatan selesai
            </p>
          </div>
        </div>

        <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${
              activeMeetingProgress.isCompleted ? 'bg-emerald-600' : 'bg-[#0F766E]'
            }`}
            style={{ width: `${activeMeetingProgress.percent}%` }}
          />
        </div>

        {activeMeetingProgress.isCompleted ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 flex items-center gap-2.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" aria-hidden="true" />
            <span>
              Seluruh kegiatan wajib Pertemuan {activeMeeting.orderNumber} telah tuntas.
              {nextProgress ? ` Pertemuan ${nextProgress.orderNumber} sudah terbuka dan siap diakses.` : ''}
            </span>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
            Belum selesai untuk membuka pertemuan berikutnya:{' '}
            <span className="font-medium text-slate-900">
              {activeMeetingProgress.missingLabels.join(', ')}
            </span>
          </div>
        )}

        <div className="space-y-4">
          {/* 1. Presensi */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                1. {ACTIVITY_LABELS.attendance}
              </h2>
              {attRecord ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Selesai ({attRecord.status})
                </span>
              ) : (
                <span className="text-xs text-slate-500">Wajib diselesaikan</span>
              )}
            </div>
            <p className="text-sm text-slate-600">{activeMeeting.attendance.note}</p>
            {attRecord ? (
              <p className="text-xs font-mono text-slate-500 tabular-nums">
                Tercatat pada: {formatDateTimeId(attRecord.recordedAt)}
              </p>
            ) : (
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleAttendance(activeMeeting, 'hadir')}
                  disabled={!activeMeeting.attendance.isOpen}
                  className="rounded-lg bg-[#0F766E] px-4 py-2 text-sm font-medium text-white hover:bg-[#115E59] disabled:bg-slate-300 cursor-pointer"
                >
                  Klik Hadir Sekarang
                </button>
                <button
                  type="button"
                  onClick={() => handleAttendance(activeMeeting, 'izin')}
                  disabled={!activeMeeting.attendance.isOpen}
                  className="rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:text-slate-400 cursor-pointer"
                >
                  Izin
                </button>
                <button
                  type="button"
                  onClick={() => handleAttendance(activeMeeting, 'sakit')}
                  disabled={!activeMeeting.attendance.isOpen}
                  className="rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:text-slate-400 cursor-pointer"
                >
                  Sakit
                </button>
              </div>
            )}
          </section>

          {/* 2. Materi (Mendukung Banyak Tautan) */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                2. {ACTIVITY_LABELS.material} ({getMeetingMaterials(activeMeeting).length} tautan)
              </h2>
              {matRecord ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Selesai
                </span>
              ) : (
                <span className="text-xs text-slate-500">Wajib diselesaikan</span>
              )}
            </div>
            <div className="divide-y divide-slate-100">
              {getMeetingMaterials(activeMeeting).map((item, idx) => (
                <div key={item.id} className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900">
                      {idx + 1}. {item.title}
                    </p>
                    {item.description && (
                      <p className="mt-0.5 text-sm text-slate-600">{item.description}</p>
                    )}
                    <div className="mt-1.5">
                      <LinkBadge url={item.url} showHost />
                    </div>
                  </div>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 shrink-0 whitespace-nowrap"
                  >
                    <span>Buka Materi</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100">
              {!matRecord ? (
                <button
                  type="button"
                  onClick={() => handleCompleteMaterial(activeMeeting)}
                  className="rounded-lg bg-[#0F766E] px-4 py-2 text-sm font-medium text-white hover:bg-[#115E59] cursor-pointer"
                >
                  Tandai Semua Materi Selesai
                </button>
              ) : (
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  Selesai pada: {formatDateTimeId(matRecord.completedAt)}
                </span>
              )}
            </div>
          </section>

          {/* 3. Tugas (URL-Only) */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                3. {ACTIVITY_LABELS.assignment}
              </h2>
              {subRecord ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  {subRecord.score !== null ? `Dinilai (${subRecord.score})` : 'Terkirim · Menunggu Nilai'}
                </span>
              ) : (
                <span className="text-xs text-slate-500 tabular-nums">
                  Tenggat {formatDateId(activeMeeting.assignment.dueDate)}
                </span>
              )}
            </div>

            <div>
              <p className="text-sm font-medium text-slate-900">{activeMeeting.assignment.title}</p>
              <p className="mt-1 text-sm text-slate-600">{activeMeeting.assignment.instructions}</p>
              {activeMeeting.assignment.questionUrl && (
                <a
                  href={activeMeeting.assignment.questionUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:underline"
                >
                  <LinkBadge url={activeMeeting.assignment.questionUrl} />
                  <span>· Buka Tautan Soal</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
            </div>

            {subRecord && (
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <LinkBadge url={subRecord.answerUrl} showHost />
                  <a
                    href={subRecord.answerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-teal-700 hover:underline inline-flex items-center gap-1"
                  >
                    Buka Jawaban <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </div>
                <p className="font-mono text-slate-500 tabular-nums">
                  Dikirim: {formatDateTimeId(subRecord.submittedAt)}
                </p>
                {subRecord.feedback && (
                  <p className="text-slate-700 pt-1">
                    Feedback guru: <span className="font-medium">{subRecord.feedback}</span>
                  </p>
                )}
              </div>
            )}

            <form
              onSubmit={(e) => handleSubmitAssignment(e, activeMeeting)}
              className="space-y-3 pt-1"
              noValidate
            >
              <div>
                <label htmlFor="student-task-url" className="block text-xs font-medium text-slate-700 mb-1">
                  Tautan Hasil Pekerjaan (Google Docs / Drive / Canva — wajib https://)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="student-task-url"
                    type="url"
                    value={taskUrlInput}
                    onChange={(e) => {
                      setTaskUrlInput(e.target.value);
                      if (taskError) setTaskError('');
                    }}
                    placeholder="https://docs.google.com/document/d/..."
                    className="flex-1 min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono focus:border-teal-700 focus:outline-none"
                  />
                  {taskUrlInput && (
                    <div className="flex items-center px-2">
                      <LinkBadge url={taskUrlInput} />
                    </div>
                  )}
                </div>
                {taskError && (
                  <p role="alert" className="mt-1 text-xs text-red-700">{taskError}</p>
                )}
              </div>
              <input
                type="text"
                aria-label="Catatan singkat tugas"
                value={taskNoteInput}
                onChange={(e) => setTaskNoteInput(e.target.value)}
                placeholder="Catatan singkat untuk guru (opsional)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-[#0F766E] px-4 py-2 text-sm font-medium text-white hover:bg-[#115E59] cursor-pointer"
              >
                {subRecord ? 'Perbarui Tautan Jawaban' : 'Kirim Tautan Tugas'}
              </button>
            </form>
          </section>

          {/* 4. Kuis */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            {(() => {
              const meetingMinScore = getMeetingMinQuizScore(activeMeeting, state.config.minQuizScore);
              const quizState = getQuizVerificationState(quizRecord, meetingMinScore);
              const isPending = quizState === 'pending';
              const isPassed = quizState === 'passed';
              const isRemedial = quizState === 'remedial';

              return (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-semibold text-slate-900">
                      4. {ACTIVITY_LABELS.quiz} — {activeMeeting.quiz.title}
                    </h2>
                    {isPending && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800">
                        <Clock className="h-4 w-4" aria-hidden="true" />
                        Menunggu verifikasi guru
                      </span>
                    )}
                    {isPassed && quizRecord && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium tabular-nums text-emerald-700">
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        Skor {quizRecord.score} (KKM {meetingMinScore}) · Memenuhi Nilai
                      </span>
                    )}
                    {isRemedial && quizRecord && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium tabular-nums text-rose-700">
                        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                        Skor {quizRecord.score} (KKM {meetingMinScore}) · Perlu Remidi
                      </span>
                    )}
                    {quizState === 'none' && (
                      <span className="text-xs text-slate-500 tabular-nums">
                        Batas Remidi (KKM) {meetingMinScore}
                      </span>
                    )}
                  </div>

                  {isPending && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 space-y-1">
                      <p className="font-semibold">Menunggu verifikasi guru</p>
                      <p>
                        Jawaban kuis Anda sudah tercatat dan sedang diperiksa guru. Skor belum ditampilkan dan tautan kuis dinonaktifkan sementara hingga guru memverifikasi nilai Anda.
                      </p>
                    </div>
                  )}

                  {isRemedial && quizRecord && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900 space-y-1">
                      <p className="font-semibold">
                        Nilai belum memenuhi KKM ({meetingMinScore}) — silakan kerjakan ulang / remidi
                      </p>
                      <p>
                        Setelah Anda mengerjakan ulang, jawaban akan dikirim kembali untuk diverifikasi guru sebelum dapat melanjutkan ke materi berikutnya.
                      </p>
                      {quizRecord.teacherFeedback && (
                        <p className="pt-1 font-medium">
                          Catatan guru: {quizRecord.teacherFeedback}
                        </p>
                      )}
                    </div>
                  )}

                  {isPassed && quizRecord && quizRecord.teacherFeedback && (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
                      Catatan guru: <span className="font-medium">{quizRecord.teacherFeedback}</span>
                    </div>
                  )}

                  {activeMeeting.quiz.mode === 'link' ? (
                    <div className="space-y-3">
                      <LinkBadge url={activeMeeting.quiz.externalUrl} showHost />
                      <div className="flex flex-wrap items-center gap-2.5">
                        {isPending ? (
                          <button
                            type="button"
                            disabled
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-4 py-2 text-sm font-medium text-slate-500 cursor-not-allowed"
                          >
                            <Clock className="h-4 w-4" aria-hidden="true" />
                            <span>Menunggu verifikasi guru</span>
                          </button>
                        ) : isPassed ? (
                          <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-800">
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                            <span>Kuis Tuntas & Terverifikasi</span>
                          </span>
                        ) : (
                          <>
                            <a
                              href={activeMeeting.quiz.externalUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
                            >
                              <span>
                                {isRemedial ? 'Kerjakan Ulang Kuis (Remidi)' : 'Kerjakan Kuis Eksternal'}
                              </span>
                              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            </a>
                            <button
                              type="button"
                              onClick={() => handleConfirmExternalQuiz(activeMeeting)}
                              className="rounded-lg bg-[#0F766E] px-4 py-2 text-sm font-medium text-white hover:bg-[#115E59] cursor-pointer"
                            >
                              {isRemedial ? 'Tandai Remidi Selesai' : 'Tandai Kuis Selesai'}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {activeMeeting.quiz.questions.map((q, idx) => (
                        <fieldset
                          key={q.id}
                          disabled={isPending || isPassed}
                          className="border-t border-slate-100 pt-3 first:border-t-0 first:pt-0 disabled:opacity-70"
                        >
                          <legend className="text-sm font-medium text-slate-900 mb-2">
                            {idx + 1}. {q.question}
                          </legend>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {q.options.map((opt, optIdx) => {
                              const selected =
                                (quizAnswers[q.id] ?? (isPending || isPassed ? quizRecord?.selectedAnswers?.[idx] : undefined)) ===
                                optIdx;
                              return (
                                <label
                                  key={optIdx}
                                  className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-sm transition-colors ${
                                    isPending || isPassed ? 'cursor-not-allowed' : 'cursor-pointer'
                                  } ${
                                    selected
                                      ? 'border-teal-700 bg-teal-50/70 text-teal-900'
                                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                                  }`}
                                >
                                  <input
                                    type="radio"
                                    name={`quiz-${q.id}`}
                                    disabled={isPending || isPassed}
                                    checked={selected}
                                    onChange={() =>
                                      setQuizAnswers((prev) => ({ ...prev, [q.id]: optIdx }))
                                    }
                                    className="accent-teal-700"
                                  />
                                  <span>{opt}</span>
                                </label>
                              );
                            })}
                          </div>
                        </fieldset>
                      ))}

                      {isPending ? (
                        <button
                          type="button"
                          disabled
                          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-200 px-4 py-2 text-sm font-medium text-slate-500 cursor-not-allowed"
                        >
                          <Clock className="h-4 w-4" aria-hidden="true" />
                          <span>Menunggu verifikasi guru</span>
                        </button>
                      ) : isPassed ? (
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-800">
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          <span>Kuis Tuntas & Terverifikasi</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSubmitJsonQuiz(activeMeeting)}
                          className="rounded-lg bg-[#0F766E] px-4 py-2 text-sm font-medium text-white hover:bg-[#115E59] cursor-pointer"
                        >
                          {isRemedial ? 'Ulangi & Kirim Jawaban Remidi' : 'Kumpulkan Jawaban Kuis'}
                        </button>
                      )}
                    </div>
                  )}
                </>
              );
            })()}
          </section>

          {/* 5. Diskusi Live Meet */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                5. {ACTIVITY_LABELS.discussion}
              </h2>
              {discRecord ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Selesai
                </span>
              ) : (
                <span className="text-xs text-slate-500">Wajib diselesaikan</span>
              )}
            </div>
            <p className="text-sm text-slate-700 font-medium">{activeMeeting.discussion.topic}</p>
            <p className="text-xs text-slate-500">{activeMeeting.discussion.scheduleText}</p>
            <LinkBadge url={activeMeeting.discussion.meetUrl} showHost />

            {discRecord && (
              <p className="text-xs font-mono text-slate-500 tabular-nums">
                Partisipasi tercatat: {formatDateTimeId(discRecord.joinedAt)}
                {discRecord.score !== undefined && discRecord.score !== null ? ` · Nilai: ${discRecord.score}` : ''}
              </p>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <a
                href={activeMeeting.discussion.meetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
              >
                <span>Buka Ruang Meet</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              <input
                type="text"
                aria-label="Ringkasan partisipasi diskusi"
                value={discussionNote}
                onChange={(e) => setDiscussionNote(e.target.value)}
                placeholder="Tulis pertanyaan/catatan diskusi (opsional)"
                className="flex-1 min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleConfirmDiscussion(activeMeeting)}
                className="rounded-lg bg-[#0F766E] px-4 py-2 text-sm font-medium text-white hover:bg-[#115E59] cursor-pointer whitespace-nowrap"
              >
                {discRecord ? 'Perbarui Kehadiran' : 'Tandai Partisipasi Diskusi'}
              </button>
            </div>
          </section>
        </div>
      </div>
    );
  }

  // === VIEW 3: DAFTAR PERTEMUAN BERJENJANG (SEQUENTIAL LOCKING) ===
  return (
    <div className="space-y-6">
      <div>
        <button
          type="button"
          onClick={() => setSelectedSubjectId(null)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:underline cursor-pointer mb-2"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Kembali ke semua mata pelajaran
        </button>
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              {activeSubjectBundle.subject.name}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {activeSubjectBundle.teacherName} · Kelas {studentClass?.name}
            </p>
          </div>
          <div className="text-left sm:text-right">
            <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
              {activeSubjectBundle.percent}%
            </p>
            <p className="text-xs text-slate-500 tabular-nums">
              {activeSubjectBundle.completedMeetings}/{activeSubjectBundle.meetings.length} pertemuan selesai
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        {activeSubjectBundle.meetings.map((meeting) => {
          const progress = activeSubjectBundle.progressList.find(
            (p) => p.meetingId === meeting.id
          );
          if (!progress) return null;

          const locked = !progress.isUnlocked;

          return (
            <article
              key={meeting.id}
              data-meeting-order={meeting.orderNumber}
              data-locked={locked ? 'true' : 'false'}
              className={`rounded-xl border p-5 transition-colors ${
                locked
                  ? 'border-slate-200 bg-slate-50/80 text-slate-500'
                  : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-medium">
                    {locked ? (
                      <span className="inline-flex items-center gap-1 text-slate-600">
                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                        Terkunci · Pertemuan {meeting.orderNumber}
                      </span>
                    ) : progress.isCompleted ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Selesai · Pertemuan {meeting.orderNumber}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-teal-700">
                        <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                        Terbuka · Pertemuan {meeting.orderNumber}
                      </span>
                    )}
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="tabular-nums text-slate-500">
                      {formatDateId(meeting.scheduledDate)}
                    </span>
                  </div>

                  <h2 className={`text-lg font-semibold ${locked ? 'text-slate-600' : 'text-slate-900'}`}>
                    {meeting.title}
                  </h2>
                  <p className="text-sm text-slate-500">{meeting.summary}</p>

                  {locked && progress.lockReason ? (
                    <p className="pt-2 text-xs text-amber-800">
                      {progress.lockReason}
                    </p>
                  ) : !progress.isCompleted ? (
                    <p className="pt-2 text-xs text-slate-600">
                      Belum selesai: <span className="font-medium text-slate-800">{progress.missingLabels.join(', ')}</span>
                    </p>
                  ) : null}
                </div>

                <div className="flex sm:flex-col items-center sm:items-end justify-between gap-3 shrink-0">
                  <span className="font-mono text-sm font-semibold tabular-nums text-slate-800">
                    {progress.percent}%
                  </span>
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => {
                      setSelectedMeetingId(meeting.id);
                      const existingSub = state.assignmentSubmissions.find(
                        (s) => s.meetingId === meeting.id && s.studentId === currentUser.id
                      );
                      setTaskUrlInput(existingSub?.answerUrl ?? '');
                      setTaskNoteInput(existingSub?.note ?? '');
                      setTaskError('');
                    }}
                    className={`rounded-lg px-4 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
                      locked
                        ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                        : 'bg-[#0F766E] text-white hover:bg-[#115E59] cursor-pointer'
                    }`}
                  >
                    {locked
                      ? 'Terkunci'
                      : progress.isCompleted
                        ? 'Tinjau Kembali'
                        : 'Lanjutkan Belajar'}
                  </button>
                </div>
              </div>

              <div className="mt-4 h-1.5 rounded-full bg-slate-200/80 overflow-hidden">
                <div
                  className={`h-full rounded-full ${
                    progress.isCompleted ? 'bg-emerald-600' : locked ? 'bg-slate-300' : 'bg-[#0F766E]'
                  }`}
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
