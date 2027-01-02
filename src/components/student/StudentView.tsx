import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Clock,
  ExternalLink,
  Lock,
  Megaphone,
  Unlock,
  Video,
} from 'lucide-react';
import type {
  AttendanceStatus,
  LMSState,
  Meeting,
  UserAccount,
} from '../../types/lms';
import {
  ACTIVITY_LABELS,
  QUESTION_TYPE_LABELS,
  buildShuffledQuiz,
  computeOverallSubjectPercent,
  computeSubjectMeetingProgress,
  createId,
  evaluateJsonQuizSubmission,
  formatDateId,
  formatDateTimeId,
  getDiscussionThreads,
  getMeetingMaterials,
  getMeetingMinQuizScore,
  getQuestionType,
  getQuizVerificationState,
  validateHttpsUrl,
} from '../../utils/lmsLogic';
import {
  SMP_STUDENT_BANNER_IMG,
  getSubjectVisual,
} from '../../utils/subjectVisuals';
import { DiscussionBoard, type DiscussionReplyTarget } from '../DiscussionBoard';
import { LinkBadge } from '../LinkBadge';

interface StudentViewProps {
  currentUser: UserAccount;
  state: LMSState;
  selectedSubjectId: string | null;
  onSelectSubjectId: (id: string | null) => void;
  selectedMeetingId: string | null;
  onSelectMeetingId: (id: string | null) => void;
  onUpdateState: (updater: (prev: LMSState) => LMSState) => void;
  onNotify: (message: string, variant?: 'success' | 'error' | 'info') => void;
  onNavigateTab?: (tabId: string) => void;
}

export function StudentView({
  currentUser,
  state,
  selectedSubjectId,
  onSelectSubjectId,
  selectedMeetingId,
  onSelectMeetingId,
  onUpdateState,
  onNotify,
  onNavigateTab,
}: StudentViewProps) {
  const classId = currentUser.classId ?? '';
  const studentClass = state.classes.find((c) => c.id === classId);

  const [bannerError, setBannerError] = useState(false);
  const [quizLightboxSrc, setQuizLightboxSrc] = useState<string | null>(null);
  const [subjectImgErrors, setSubjectImgErrors] = useState<Record<string, boolean>>({});

  // Local form state for activities
  const [taskUrlInput, setTaskUrlInput] = useState('');
  const [taskNoteInput, setTaskNoteInput] = useState('');
  const [taskError, setTaskError] = useState('');
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number[]>>({});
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

  const activeQuizRecord = activeMeeting
    ? state.quizAttempts.find(
        (r) => r.meetingId === activeMeeting.id && r.studentId === currentUser.id
      )
    : undefined;
  const activeMeetingMinScore = activeMeeting
    ? getMeetingMinQuizScore(activeMeeting, state.config.minQuizScore)
    : state.config.minQuizScore;
  const activeQuizState = getQuizVerificationState(activeQuizRecord, activeMeetingMinScore);
  const quizAttemptSeed = activeQuizRecord?.attemptNumber
    ? activeQuizState === 'remedial'
      ? activeQuizRecord.attemptNumber + 1
      : activeQuizRecord.attemptNumber
    : 1;
  const quizShuffleSeed = activeMeeting
    ? `${currentUser.id}:${activeMeeting.id}:${quizAttemptSeed}`
    : '';
  const shuffledQuiz = useMemo(
    () =>
      activeMeeting
        ? buildShuffledQuiz(activeMeeting.quiz.questions, quizShuffleSeed)
        : [],
    [activeMeeting, quizShuffleSeed]
  );

  useEffect(() => {
    if (!selectedMeetingId) {
      setTaskUrlInput('');
      setTaskNoteInput('');
      setTaskError('');
      setQuizAnswers({});
      setDiscussionNote('');
      return;
    }
    const existingSub = state.assignmentSubmissions.find(
      (s) => s.meetingId === selectedMeetingId && s.studentId === currentUser.id
    );
    setTaskUrlInput(existingSub?.answerUrl ?? '');
    setTaskNoteInput(existingSub?.note ?? '');
    setTaskError('');
    setQuizAnswers({});
    setDiscussionNote('');
  }, [selectedMeetingId, currentUser.id, state.assignmentSubmissions]);

  const checkAndNotifyNextUnlock = (nextState: LMSState, subjectId: string, meeting: Meeting) => {
    const updatedProgress = computeSubjectMeetingProgress(
      nextState,
      currentUser.id,
      subjectId,
      classId
    );
    const currentIdx = updatedProgress.findIndex((p) => p.meetingId === meeting.id);
    const currentP = currentIdx >= 0 ? updatedProgress[currentIdx] : undefined;
    const nextP = currentIdx >= 0 ? updatedProgress[currentIdx + 1] : undefined;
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
    const unanswered = questions.some((q) => (quizAnswers[q.id]?.length ?? 0) < 1);
    if (unanswered) {
      onNotify('Jawab seluruh pertanyaan kuis sebelum mengumpulkan.', 'error');
      return;
    }
    const meetingMinScore = getMeetingMinQuizScore(meeting, state.config.minQuizScore);
    const result = evaluateJsonQuizSubmission(
      questions,
      quizAnswers,
      meetingMinScore
    );
    const legacySelected = questions.map((q) => quizAnswers[q.id]?.[0] ?? -1);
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
          passed: result.passed,
          teacherVerified: false,
          verificationStatus: result.verificationStatus,
          remedialUnlocked: result.remedialUnlocked,
          gradedAt: result.passed ? new Date().toISOString() : undefined,
          teacherFeedback: undefined,
          submittedAt: new Date().toISOString(),
          mode: 'json' as const,
          selectedAnswers: legacySelected,
          selectedAnswersByQuestion: quizAnswers,
          attemptNumber: (existing?.attemptNumber ?? 0) + 1,
        };
        return {
          ...prev,
          quizAttempts: existing
            ? prev.quizAttempts.map((r) => (r.id === existing.id ? record : r))
            : [...prev.quizAttempts, record],
        };
      },
      result.passed
        ? `Selamat! Skor ${result.score} memenuhi KKM (${meetingMinScore}). Anda dapat langsung melanjutkan ke materi berikutnya.`
        : `Skor ${result.score} belum memenuhi KKM (${meetingMinScore}). Menunggu verifikasi guru untuk membuka soal remidi.`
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
    const trimmed = discussionNote.trim();
    if (!trimmed) {
      onNotify('Tuliskan jawaban teks kamu terlebih dahulu sebelum mengirim.', 'error');
      return;
    }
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
                    note: trimmed,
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
              note: trimmed,
            },
          ],
        };
      },
      'Jawaban diskusi teksmu berhasil dikirim.'
    );
    setDiscussionNote('');
  };

  const handleReplyDiscussionThread = (
    threadId: string,
    content: string,
    replyTo?: DiscussionReplyTarget
  ) => {
    const nowIso = new Date().toISOString();
    const targetThread = (state.discussionThreads ?? []).find((t) => t.id === threadId);
    const linkedMeeting = targetThread?.meetingId
      ? state.meetings.find((m) => m.id === targetThread.meetingId)
      : undefined;

    const updater = (prev: LMSState): LMSState => {
      const nextThreads = (prev.discussionThreads ?? []).map((t) =>
        t.id === threadId
          ? {
              ...t,
              messages: [
                ...t.messages,
                {
                  id: createId('dmsg'),
                  threadId,
                  authorId: currentUser.id,
                  authorRole: 'siswa' as const,
                  content,
                  createdAt: nowIso,
                  replyToMessageId: replyTo?.messageId,
                  replyToAuthorName: replyTo?.authorName,
                  replyToSnippet: replyTo?.snippet,
                },
              ],
            }
          : t
      );

      if (!linkedMeeting) {
        return { ...prev, discussionThreads: nextThreads };
      }

      const existingDisc = prev.discussionParticipations.find(
        (r) => r.meetingId === linkedMeeting.id && r.studentId === currentUser.id
      );
      const nextParticipations = existingDisc
        ? prev.discussionParticipations.map((r) =>
            r.id === existingDisc.id ? { ...r, note: content, joinedAt: nowIso } : r
          )
        : [
            ...prev.discussionParticipations,
            {
              id: createId('dsc'),
              meetingId: linkedMeeting.id,
              studentId: currentUser.id,
              joinedAt: nowIso,
              note: content,
            },
          ];

      return {
        ...prev,
        discussionThreads: nextThreads,
        discussionParticipations: nextParticipations,
      };
    };

    if (linkedMeeting) {
      applyAndCheck(
        linkedMeeting,
        updater,
        replyTo
          ? `Balasan teksmu untuk ${replyTo.authorName} berhasil dikirim!`
          : 'Jawaban diskusimu berhasil dikirim!'
      );
    } else {
      onUpdateState(updater);
      onNotify(
        replyTo
          ? `Balasan teksmu untuk ${replyTo.authorName} berhasil dikirim!`
          : 'Jawaban diskusimu berhasil dikirim!'
      );
    }
  };

  const allClassThreads = useMemo(
    () =>
      (state.discussionThreads ?? [])
        .filter((t) => t.classId === classId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [state.discussionThreads, classId]
  );

  const totalCompletedMeetings = enrolledSubjects.reduce(
    (sum, item) => sum + item.completedMeetings,
    0
  );
  const totalMeetingsCount = enrolledSubjects.reduce(
    (sum, item) => sum + item.meetings.length,
    0
  );
  const firstName = currentUser.name.split(' ')[0] ?? currentUser.name;

  // === VIEW 1: DAFTAR MATA PELAJARAN (TEMA SMP) ===
  if (!activeSubjectBundle) {
    return (
      <div className="space-y-6">
        {/* Hero Banner Sambutan Siswa SMP */}
        <div className="relative rounded-2xl overflow-hidden bg-gradient-to-r from-[#1D4ED8] to-[#0D9488] min-h-[200px] sm:min-h-[220px] flex items-end">
          {!bannerError && (
            <img
              src={SMP_STUDENT_BANNER_IMG}
              alt="Siswa SMP belajar bersama dengan gembira"
              referrerPolicy="no-referrer"
              onError={() => setBannerError(true)}
              className="absolute inset-0 h-full w-full object-cover object-center"
            />
          )}
          <div
            className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-blue-950/75 to-slate-950/65"
            aria-hidden="true"
          />
          <div className="relative z-10 w-full p-6 sm:p-8 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="max-w-xl">
              <p className="text-xs sm:text-sm font-medium text-sky-200">
                Kelas {studentClass?.name ?? '—'}
                {studentClass?.gradeLevel ? ` · Tingkat ${studentClass.gradeLevel}` : ''}
                {studentClass?.cohortCode ? ` · Angkatan ${studentClass.cohortCode}` : ''}
                {' · '}Semester {state.config.activeSemester} · TA {state.config.academicYear}
              </p>
              <h1 className="mt-1.5 font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white [text-wrap:balance]">
                Semangat belajar, {firstName}!
              </h1>
              <p className="mt-2 text-sm text-slate-200 leading-relaxed">
                Selesaikan 5 kegiatan per pertemuan secara berurutan untuk membuka materi selanjutnya, dan aktif menjawab diskusi dari guru.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-5 shrink-0">
              <div className="text-white">
                <p className="font-mono text-2xl font-semibold tabular-nums leading-none">
                  {totalCompletedMeetings}
                  <span className="text-sm font-normal text-sky-200">/{totalMeetingsCount}</span>
                </p>
                <p className="mt-1 text-xs text-slate-200">Pertemuan tuntas</p>
              </div>
            </div>
          </div>
        </div>

        {!state.config.meetingsEnabled && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            Akses pertemuan sedang dinonaktifkan sementara oleh Super Admin.
          </div>
        )}

        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900 mb-4">
            Mata Pelajaran Saya
          </h2>
          {enrolledSubjects.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                <BookOpen className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="space-y-1 max-w-md mx-auto">
                <h3 className="text-base font-semibold text-slate-900">
                  Belum ada mata pelajaran aktif
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {studentClass
                    ? `Pertemuan untuk Kelas ${studentClass.name} akan tampil otomatis di sini setelah guru mata pelajaran mempublikasikannya.`
                    : 'Akun Anda belum ditetapkan ke kelas tertentu. Hubungi Super Admin sekolah untuk menetapkan kelas Anda.'}
                </p>
              </div>
              {onNavigateTab && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onNavigateTab('calendar')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
                  >
                    <CalendarDays className="h-4 w-4 text-blue-700" aria-hidden="true" />
                    <span>Kalender Pendidikan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('announcements')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1E40AF] cursor-pointer"
                  >
                    <Megaphone className="h-4 w-4" aria-hidden="true" />
                    <span>Pengumuman Sekolah</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {enrolledSubjects.map((item) => {
              const visual = getSubjectVisual(item.subject);
              const showImage = visual.imageUrl && !subjectImgErrors[item.subject.id];
              const subOpenQuestions = allClassThreads.filter(
                (t) =>
                  t.subjectId === item.subject.id &&
                  t.isOpen &&
                  !t.messages.some((m) => m.authorRole === 'siswa' && m.authorId === currentUser.id)
              ).length;

              return (
                <button
                  key={item.subject.id}
                  type="button"
                  onClick={() => {
                    onSelectSubjectId(item.subject.id);
                    onSelectMeetingId(null);
                  }}
                  className="group text-left bg-white border border-slate-200 rounded-2xl overflow-hidden hover:border-blue-500 transition-colors flex flex-col justify-between cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
                >
                  {/* Cover Ilustrasi Mata Pelajaran */}
                  <div className={`relative aspect-[16/10] w-full overflow-hidden bg-gradient-to-br ${visual.gradientClass}`}>
                    {showImage ? (
                      <img
                        src={visual.imageUrl!}
                        alt={`Ilustrasi mata pelajaran ${item.subject.name}`}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setSubjectImgErrors((prev) => ({ ...prev, [item.subject.id]: true }))
                        }
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-white/90">
                        <BookOpen className="h-12 w-12" aria-hidden="true" />
                      </div>
                    )}
                  </div>

                  {/* Detail Mapel */}
                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div>
                      <p className="text-xs font-mono text-slate-500">
                        {item.subject.code} · {item.teacherName}
                      </p>
                      <h3 className="mt-1 font-display text-lg font-semibold text-slate-900 group-hover:text-blue-700 transition-colors">
                        {item.subject.name}
                      </h3>
                      <p className="mt-1 text-sm text-slate-600 line-clamp-2">
                        {item.subject.description}
                      </p>
                      {subOpenQuestions > 0 && (
                        <p className="mt-2 text-xs font-medium text-blue-700">
                          {subOpenQuestions} pertanyaan diskusi menunggu jawaban
                        </p>
                      )}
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
                            item.percent === 100 ? 'bg-teal-600' : 'bg-[#1D4ED8]'
                          }`}
                          style={{ width: `${item.percent}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
            </div>
          )}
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

    const currentMeetingIdx = activeSubjectBundle.progressList.findIndex(
      (p) => p.meetingId === activeMeeting.id
    );
    const nextProgress =
      currentMeetingIdx >= 0
        ? activeSubjectBundle.progressList[currentMeetingIdx + 1]
        : undefined;

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <button
              type="button"
              onClick={() => onSelectMeetingId(null)}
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
                        {quizRecord?.mode === 'json'
                          ? `Skor ${quizRecord.score} (KKM ${meetingMinScore}) · Menunggu Verifikasi Remidi`
                          : 'Menunggu verifikasi guru'}
                      </span>
                    )}
                    {isPassed && quizRecord && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium tabular-nums text-emerald-700">
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        Skor {quizRecord.score} (KKM {meetingMinScore}) · Tuntas
                      </span>
                    )}
                    {isRemedial && quizRecord && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium tabular-nums text-rose-700">
                        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                        Skor {quizRecord.score} (KKM {meetingMinScore}) · Soal Remidi Terbuka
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
                      {quizRecord?.mode === 'json' ? (
                        <>
                          <p className="font-semibold">
                            Nilai belum memenuhi KKM ({meetingMinScore}) — menunggu verifikasi guru untuk membuka soal remidi
                          </p>
                          <p>
                            Skor Anda saat ini <strong className="font-mono tabular-nums">{quizRecord.score}</strong>. Soal remidi akan aktif setelah diverifikasi oleh guru pengampu.
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="font-semibold">Menunggu verifikasi guru</p>
                          <p>
                            Jawaban kuis Anda sudah tercatat dan sedang diperiksa guru. Skor belum ditampilkan dan tautan kuis dinonaktifkan sementara hingga guru memverifikasi nilai Anda.
                          </p>
                        </>
                      )}
                    </div>
                  )}

                  {isRemedial && quizRecord && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900 space-y-1">
                      <p className="font-semibold">
                        Soal remidi sudah dibuka oleh guru (KKM {meetingMinScore})
                      </p>
                      <p>
                        Silakan kerjakan ulang soal di bawah. Jika nilai baru memenuhi KKM ({meetingMinScore}), Anda dapat langsung membuka materi berikutnya.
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
                            <span>Kuis Tuntas · Materi Berikutnya Terbuka</span>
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
                              className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] cursor-pointer"
                            >
                              {isRemedial ? 'Tandai Remidi Selesai' : 'Tandai Kuis Selesai'}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <p className="text-xs text-slate-500">
                        Urutan soal dan pilihan jawaban diacak otomatis untuk setiap siswa.
                      </p>
                      {shuffledQuiz.map(({ question: q, options: shuffledOpts }, idx) => {
                        const qType = getQuestionType(q);
                        const originalQuestionIdx = activeMeeting.quiz.questions.findIndex(
                          (item) => item.id === q.id
                        );
                        const storedPicked =
                          isPending || isPassed
                            ? quizRecord?.selectedAnswersByQuestion?.[q.id] ??
                              (originalQuestionIdx >= 0 &&
                              quizRecord?.selectedAnswers?.[originalQuestionIdx] !== undefined &&
                              quizRecord.selectedAnswers[originalQuestionIdx] >= 0
                                ? [quizRecord.selectedAnswers[originalQuestionIdx]]
                                : [])
                            : [];
                        const currentPicked = quizAnswers[q.id] ?? storedPicked;
                        const letters = ['A', 'B', 'C', 'D'];

                        return (
                        <fieldset
                          key={q.id}
                          disabled={isPending || isPassed}
                          className="border-t border-slate-100 pt-3 first:border-t-0 first:pt-0 disabled:opacity-75"
                        >
                          <legend className="w-full text-sm font-medium text-slate-900 mb-2 flex flex-wrap items-center justify-between gap-2">
                            <span>
                              {idx + 1}. {q.question}
                            </span>
                            <span className="text-[11px] font-medium text-blue-800 bg-blue-50 border border-blue-100 rounded-md px-2 py-0.5 whitespace-nowrap">
                              {qType === 'multiple'
                                ? `${QUESTION_TYPE_LABELS.multiple} · Pilih lebih dari 1`
                                : QUESTION_TYPE_LABELS[qType]}
                            </span>
                          </legend>
                          {q.imageUrl && (
                            <div className="mb-3">
                              <button
                                type="button"
                                onClick={() => setQuizLightboxSrc(q.imageUrl ?? null)}
                                className="block overflow-hidden rounded-xl border border-slate-200 bg-slate-50 cursor-zoom-in focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                                aria-label={`Perbesar gambar soal ${idx + 1}`}
                              >
                                <img
                                  src={q.imageUrl}
                                  alt={`Gambar soal ${idx + 1}`}
                                  referrerPolicy="no-referrer"
                                  className="max-h-60 w-auto max-w-full object-contain"
                                />
                              </button>
                            </div>
                          )}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {shuffledOpts.map((opt, displayIdx) => {
                              const selected = currentPicked.includes(opt.originalIndex);
                              return (
                                <label
                                  key={`${q.id}-${opt.originalIndex}`}
                                  className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-sm transition-colors ${
                                    isPending || isPassed ? 'cursor-not-allowed' : 'cursor-pointer'
                                  } ${
                                    selected
                                      ? 'border-blue-600 bg-blue-50/70 text-blue-900'
                                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                                  }`}
                                >
                                  <input
                                    type={qType === 'multiple' ? 'checkbox' : 'radio'}
                                    name={`quiz-${q.id}`}
                                    disabled={isPending || isPassed}
                                    checked={selected}
                                    onChange={() =>
                                      setQuizAnswers((prev) => {
                                        if (qType === 'multiple') {
                                          const prevList = prev[q.id] ?? [];
                                          const nextList = prevList.includes(opt.originalIndex)
                                            ? prevList.filter((n) => n !== opt.originalIndex)
                                            : [...prevList, opt.originalIndex].sort((a, b) => a - b);
                                          return { ...prev, [q.id]: nextList };
                                        }
                                        return { ...prev, [q.id]: [opt.originalIndex] };
                                      })
                                    }
                                    className="accent-blue-700 shrink-0"
                                  />
                                  <span>
                                    {qType === 'true_false'
                                      ? opt.text
                                      : `${letters[displayIdx] ?? displayIdx + 1}. ${opt.text}`}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </fieldset>
                        );
                      })}

                      {isPending ? (
                        <button
                          type="button"
                          disabled
                          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-200 px-4 py-2 text-sm font-medium text-slate-500 cursor-not-allowed"
                        >
                          <Clock className="h-4 w-4" aria-hidden="true" />
                          <span>Menunggu verifikasi guru untuk membuka soal remidi</span>
                        </button>
                      ) : isPassed ? (
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-800">
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          <span>Kuis Tuntas · Materi Berikutnya Dapat Dibuka</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSubmitJsonQuiz(activeMeeting)}
                          className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] cursor-pointer"
                        >
                          {isRemedial ? 'Ulangi & Kirim Jawaban Remidi' : 'Kumpulkan Jawaban Kuis'}
                        </button>
                      )}
                    </div>
                  )}

                  {quizLightboxSrc && (
                    <div
                      role="dialog"
                      aria-modal="true"
                      aria-label="Pratinjau penuh gambar soal kuis"
                      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
                      onClick={() => setQuizLightboxSrc(null)}
                    >
                      <div
                        className="relative max-w-3xl w-full flex flex-col items-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => setQuizLightboxSrc(null)}
                          className="self-end mb-2 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/25 cursor-pointer"
                        >
                          Tutup
                        </button>
                        <img
                          src={quizLightboxSrc}
                          alt="Gambar soal kuis ukuran penuh"
                          referrerPolicy="no-referrer"
                          className="max-h-[80vh] w-auto max-w-full rounded-2xl object-contain bg-slate-900"
                        />
                      </div>
                    </div>
                  )}
                </>
              );
            })()}
          </section>

          {/* 5. Diskusi Kelas */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                5. Diskusi Kelas — Pertemuan {activeMeeting.orderNumber}
              </h2>
              {discRecord ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Selesai
                </span>
              ) : (
                <span className="text-xs text-slate-500">Jawab secara tertulis</span>
              )}
            </div>

            {(() => {
              const meetingThreads = getDiscussionThreads(
                state,
                activeMeeting.subjectId,
                activeMeeting.classId,
                activeMeeting.id
              );

              return (
                <div className="space-y-4">
                  {/* Pertanyaan pemantik pertemuan (ditampilkan jika belum ada thread khusus) */}
                  {meetingThreads.length === 0 && (
                    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                      <p className="text-sm text-slate-900 font-medium whitespace-pre-wrap">
                        {activeMeeting.discussion.topic}
                      </p>
                      {activeMeeting.discussion.scheduleText && (
                        <p className="text-xs text-slate-500">
                          {activeMeeting.discussion.scheduleText}
                        </p>
                      )}
                      {activeMeeting.discussion.promptImageUrl && (
                        <img
                          src={activeMeeting.discussion.promptImageUrl}
                          alt="Gambar pemantik diskusi pertemuan"
                          referrerPolicy="no-referrer"
                          className="max-h-56 w-full max-w-md rounded-xl object-cover border border-slate-200"
                        />
                      )}
                      {activeMeeting.discussion.referenceUrl &&
                        validateHttpsUrl(activeMeeting.discussion.referenceUrl).valid && (
                          <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                            <LinkBadge url={activeMeeting.discussion.referenceUrl} />
                            <a
                              href={activeMeeting.discussion.referenceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 transition-colors"
                            >
                              <span>Buka Bahan Diskusi</span>
                              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            </a>
                          </div>
                        )}
                      <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                        <input
                          type="text"
                          aria-label="Jawaban teks diskusi pertemuan"
                          value={discussionNote}
                          onChange={(e) => setDiscussionNote(e.target.value)}
                          placeholder="Tulis jawabanmu terhadap pertanyaan guru di sini..."
                          className="flex-1 min-w-0 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-blue-600 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleConfirmDiscussion(activeMeeting)}
                          className="rounded-xl bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] cursor-pointer whitespace-nowrap"
                        >
                          {discRecord ? 'Perbarui Jawaban' : 'Kirim Jawaban'}
                        </button>
                      </div>
                    </div>
                  )}

                  {discRecord && (
                    <p className="text-xs font-mono text-slate-500 tabular-nums">
                      Partisipasi tercatat: {formatDateTimeId(discRecord.joinedAt)}
                      {discRecord.score !== undefined && discRecord.score !== null ? ` · Nilai: ${discRecord.score}` : ''}
                    </p>
                  )}

                  {meetingThreads.length > 0 && (
                    <div className="space-y-2.5">
                      <p className="text-xs text-slate-600">
                        {activeMeeting.discussion.scheduleText || 'Tuliskan jawabanmu dan saling tanggapi pendapat teman secara sopan.'}
                      </p>
                      <DiscussionBoard
                        mode="student"
                        compact
                        currentUser={currentUser}
                        users={state.users}
                        meetings={activeSubjectBundle.meetings}
                        threads={meetingThreads}
                        totalClassStudents={
                          state.users.filter((u) => u.role === 'siswa' && u.classId === classId).length
                        }
                        onReplyThread={handleReplyDiscussionThread}
                      />
                    </div>
                  )}
                </div>
              );
            })()}
          </section>

          {/* 6. Pertemuan Online (Google Meet · Opsional) */}
          {(() => {
            const rawMeetUrl =
              activeMeeting.onlineMeet?.url?.trim() ||
              activeMeeting.discussion.meetUrl?.trim() ||
              '';
            const meetCheck = validateHttpsUrl(rawMeetUrl, { required: false });
            const meetUrl = rawMeetUrl && meetCheck.valid ? meetCheck.normalized : '';
            const meetSchedule = activeMeeting.onlineMeet?.scheduleText?.trim() || '';
            const meetNote = activeMeeting.onlineMeet?.note?.trim() || '';

            return (
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-700 shrink-0">
                      <Video className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">
                        6. Pertemuan Online (Google Meet · Opsional)
                      </h2>
                      <p className="text-xs text-slate-500">
                        Opsional · jika membutuhkan pertemuan secara online
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600">
                    Opsional
                  </span>
                </div>

                {meetUrl ? (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-blue-100 bg-blue-50/50 p-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <LinkBadge url={meetUrl} showHost />
                        {meetSchedule && (
                          <span className="text-xs font-medium text-slate-700">
                            {meetSchedule}
                          </span>
                        )}
                      </div>
                      {meetNote && <p className="text-xs text-slate-600">{meetNote}</p>}
                    </div>
                    <a
                      href={meetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] transition-colors whitespace-nowrap shrink-0"
                    >
                      <Video className="h-4 w-4" aria-hidden="true" />
                      <span>Gabung Google Meet</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-3.5 py-2.5">
                    Guru belum menambahkan jadwal Google Meet untuk pertemuan ini.
                  </p>
                )}
              </section>
            );
          })()}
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
          onClick={() => onSelectSubjectId(null)}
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
                      onSelectMeetingId(meeting.id);
                    }}
                    className={`rounded-xl px-4 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
                      locked
                        ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                        : 'bg-[#1D4ED8] text-white hover:bg-[#1E40AF] cursor-pointer'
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
