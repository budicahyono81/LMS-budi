import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Megaphone,
  MessageSquare,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { LMSState, Meeting, UserAccount } from '../../types/lms';
import {
  activityPairKey,
  buildCsvContent,
  buildLMSActivityIndex,
  copyMeetingToTargets,
  createId,
  deleteMeetingCascade,
  formatDateId,
  formatDateTimeId,
  getDiscussionSummaryForClass,
  getDiscussionThreads,
  getMeetingMinQuizScore,
  getQuizVerificationState,
  getStudentDiscussionReplyCount,
  triggerCsvDownload,
} from '../../utils/lmsLogic';
import { SMP_DISCUSSION_BANNER_IMG } from '../../utils/subjectVisuals';
import { DiscussionBoard, type DiscussionReplyTarget } from '../DiscussionBoard';
import { LinkBadge } from '../LinkBadge';
import { MeetingEditorForm } from './MeetingEditorForm';

interface TeacherViewProps {
  activeTab: string;
  currentUser: UserAccount;
  state: LMSState;
  selectedAssignmentId: string;
  onSelectAssignmentId: (id: string) => void;
  selectedMeetingId: string;
  onSelectMeetingId: (id: string) => void;
  discussionMeetingFilter: string;
  onSelectDiscussionMeetingFilter: (id: string) => void;
  recapClassScope: 'all' | string;
  onSelectRecapClassScope: (scope: 'all' | string) => void;
  onUpdateState: (updater: (prev: LMSState) => LMSState) => void;
  onNotify: (message: string, variant?: 'success' | 'error' | 'info') => void;
  onNavigateTab?: (tabId: string) => void;
}

export function TeacherView({
  activeTab,
  currentUser,
  state,
  selectedAssignmentId,
  onSelectAssignmentId,
  selectedMeetingId,
  onSelectMeetingId,
  discussionMeetingFilter,
  onSelectDiscussionMeetingFilter,
  recapClassScope,
  onSelectRecapClassScope,
  onUpdateState,
  onNotify,
  onNavigateTab,
}: TeacherViewProps) {
  const teacherAssignments = useMemo(
    () => state.teacherAssignments.filter((ta) => ta.teacherId === currentUser.id),
    [state.teacherAssignments, currentUser.id]
  );

  const activityIndex = useMemo(() => buildLMSActivityIndex(state), [state]);

  const selectedAssignment =
    teacherAssignments.find((ta) => ta.id === selectedAssignmentId) ?? teacherAssignments[0];

  const subject = state.subjects.find((s) => s.id === selectedAssignment?.subjectId);
  const schoolClass = state.classes.find((c) => c.id === selectedAssignment?.classId);

  const meetings = useMemo(() => {
    if (!selectedAssignment) return [];
    return state.meetings
      .filter(
        (m) =>
          m.subjectId === selectedAssignment.subjectId &&
          m.classId === selectedAssignment.classId
      )
      .sort((a, b) => a.orderNumber - b.orderNumber);
  }, [state.meetings, selectedAssignment]);

  useEffect(() => {
    if (meetings.length > 0 && !meetings.some((m) => m.id === selectedMeetingId)) {
      onSelectMeetingId(meetings[0].id);
    }
  }, [meetings, selectedMeetingId, onSelectMeetingId]);

  const selectedMeeting = meetings.find((m) => m.id === selectedMeetingId) ?? null;

  const classStudents = useMemo(() => {
    if (!selectedAssignment) return [];
    return state.users.filter(
      (u) => u.role === 'siswa' && u.classId === selectedAssignment.classId
    );
  }, [state.users, selectedAssignment]);

  // Draft skor untuk penilaian cepat
  const [gradeDrafts, setGradeDrafts] = useState<Record<string, { score: string; feedback: string }>>({});
  const [studentSearch, setStudentSearch] = useState('');
  const [gradingFilter, setGradingFilter] = useState<'all' | 'pending' | 'remedial' | 'passed'>('all');
  const [discBannerError, setDiscBannerError] = useState(false);
  const [pendingDeleteMeeting, setPendingDeleteMeeting] = useState<Meeting | null>(null);

  // State modal salin pertemuan antar kelas yang diajar guru
  const [copySourceMeeting, setCopySourceMeeting] = useState<Meeting | null>(null);
  const [copyTargetAssignmentIds, setCopyTargetAssignmentIds] = useState<string[]>([]);
  const [copyTitleInput, setCopyTitleInput] = useState('');
  const [copyDateInput, setCopyDateInput] = useState('');
  const [copyIncludeDiscussion, setCopyIncludeDiscussion] = useState(true);

  // State filter menu Rekap & Unduh Nilai
  const [recapSearch, setRecapSearch] = useState('');
  const [recapMeetingFilter, setRecapMeetingFilter] = useState<string>('all');

  const handleAddMeeting = () => {
    if (!selectedAssignment) return;
    const nextOrder =
      meetings.length > 0 ? Math.max(...meetings.map((m) => m.orderNumber)) + 1 : 1;
    const newMeeting: Meeting = {
      id: createId('mtg'),
      subjectId: selectedAssignment.subjectId,
      classId: selectedAssignment.classId,
      orderNumber: nextOrder,
      title: `Pertemuan ${nextOrder} — Topik Baru`,
      summary: 'Lengkapi deskripsi dan tautan kegiatan harian.',
      scheduledDate: new Date().toISOString().slice(0, 10),
      active: true,
      attendance: { isOpen: true, note: 'Presensi dibuka selama jam pelajaran.' },
      material: {
        title: 'Materi Baru',
        description: 'Tautan materi eksternal.',
        url: 'https://drive.google.com/file/d/contoh/view',
      },
      materials: [
        {
          id: createId('mat'),
          title: 'Materi Baru',
          description: 'Tautan materi eksternal.',
          url: 'https://drive.google.com/file/d/contoh/view',
        },
      ],
      assignment: {
        title: `Tugas Pertemuan ${nextOrder}`,
        instructions: 'Kumpulkan hasil pekerjaan berupa tautan Google Docs, Drive, atau Canva.',
        questionUrl: '',
        dueDate: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
      },
      quiz: {
        mode: 'link',
        title: `Kuis Pertemuan ${nextOrder}`,
        externalUrl: 'https://quizizz.com/join',
        minQuizScore: state.config.minQuizScore,
        questions: [],
      },
      discussion: {
        scheduleText: 'Diskusi teks aktif sepanjang minggu pertemuan',
        topic: 'Tuliskan pertanyaan pemantik untuk didiskusikan siswa secara tertulis.',
      },
      onlineMeet: {
        url: '',
        scheduleText: '',
        note: '',
      },
    };
    onUpdateState((prev) => ({ ...prev, meetings: [...prev.meetings, newMeeting] }));
    onSelectMeetingId(newMeeting.id);
    onNotify(`Pertemuan ${nextOrder} berhasil dibuat. Lengkapi tautan kegiatan.`);
  };

  const handleSaveMeeting = (updated: Meeting) => {
    onUpdateState((prev) => {
      const existingThreads = prev.discussionThreads ?? [];
      const hasMeetingThread = existingThreads.some((t) => t.meetingId === updated.id);
      const nextThreads =
        !hasMeetingThread && updated.discussion.topic.trim()
          ? [
              {
                id: createId('thr'),
                subjectId: updated.subjectId,
                classId: updated.classId,
                meetingId: updated.id,
                teacherId: currentUser.id,
                question: updated.discussion.topic.trim(),
                promptImageUrl: updated.discussion.promptImageUrl,
                referenceUrl: updated.discussion.referenceUrl,
                isOpen: true,
                createdAt: new Date().toISOString(),
                messages: [],
              },
              ...existingThreads,
            ]
          : existingThreads.map((t) =>
              t.meetingId === updated.id
                ? {
                    ...t,
                    promptImageUrl: updated.discussion.promptImageUrl ?? t.promptImageUrl,
                    referenceUrl: updated.discussion.referenceUrl ?? t.referenceUrl,
                  }
                : t
            );
      return {
        ...prev,
        meetings: prev.meetings.map((m) => (m.id === updated.id ? updated : m)),
        discussionThreads: nextThreads,
      };
    });
    onNotify(`Pertemuan ${updated.orderNumber} berhasil disimpan.`);
  };

  const handleConfirmDeleteMeeting = () => {
    if (!pendingDeleteMeeting) return;
    const target = pendingDeleteMeeting;
    const remaining = meetings.filter((m) => m.id !== target.id);
    onUpdateState((prev) => deleteMeetingCascade(prev, target.id));
    if (selectedMeetingId === target.id) {
      onSelectMeetingId(remaining[0]?.id ?? '');
    }
    if (discussionMeetingFilter === target.id) {
      onSelectDiscussionMeetingFilter('all');
    }
    setPendingDeleteMeeting(null);
    onNotify(
      `Pertemuan ${target.orderNumber} (${target.title}) beserta seluruh isinya berhasil dihapus.`,
      'info'
    );
  };

  const handleOpenCopyMeeting = (meeting: Meeting) => {
    const otherAssignmentIds = teacherAssignments
      .filter((ta) => ta.id !== selectedAssignment?.id)
      .map((ta) => ta.id);
    setCopySourceMeeting(meeting);
    setCopyTargetAssignmentIds(
      otherAssignmentIds.length > 0
        ? otherAssignmentIds
        : selectedAssignment
          ? [selectedAssignment.id]
          : []
    );
    setCopyTitleInput(meeting.title);
    setCopyDateInput(meeting.scheduledDate);
    setCopyIncludeDiscussion(true);
  };

  const handleToggleCopyTarget = (assignmentId: string) => {
    setCopyTargetAssignmentIds((prev) =>
      prev.includes(assignmentId)
        ? prev.filter((id) => id !== assignmentId)
        : [...prev, assignmentId]
    );
  };

  const handleConfirmCopyMeeting = () => {
    if (!copySourceMeeting || copyTargetAssignmentIds.length === 0) {
      onNotify('Pilih minimal satu kelas tujuan untuk menyalin pertemuan.', 'error');
      return;
    }
    const targetAssignments = teacherAssignments.filter((ta) =>
      copyTargetAssignmentIds.includes(ta.id)
    );
    const targets = targetAssignments.map((ta) => ({
      subjectId: ta.subjectId,
      classId: ta.classId,
    }));
    const trimmedTitle = copyTitleInput.trim();
    const isSingleSameTarget =
      targetAssignments.length === 1 &&
      targetAssignments[0].subjectId === copySourceMeeting.subjectId &&
      targetAssignments[0].classId === copySourceMeeting.classId;

    const effectiveTitleOverride =
      trimmedTitle && trimmedTitle !== copySourceMeeting.title
        ? trimmedTitle
        : undefined;

    const { state: nextState, createdMeetings } = copyMeetingToTargets(
      state,
      copySourceMeeting.id,
      targets,
      {
        teacherId: currentUser.id,
        titleOverride: effectiveTitleOverride,
        scheduledDateOverride: copyDateInput.trim() || copySourceMeeting.scheduledDate,
        includeDiscussionThread: copyIncludeDiscussion,
      }
    );

    if (createdMeetings.length === 0) {
      onNotify('Gagal menyalin pertemuan. Silakan coba lagi.', 'error');
      return;
    }

    onUpdateState(() => nextState);

    const summaryLabels = createdMeetings.map((m) => {
      const clsName = state.classes.find((c) => c.id === m.classId)?.name ?? 'Kelas';
      return `${clsName} (P${m.orderNumber})`;
    });

    if (isSingleSameTarget && createdMeetings[0]) {
      onSelectMeetingId(createdMeetings[0].id);
    }

    setCopySourceMeeting(null);
    onNotify(
      `Pertemuan berhasil disalin ke ${createdMeetings.length} kelas: ${summaryLabels.join(', ')}.`,
      'success'
    );
  };

  const handleSaveAssignmentGrade = (submissionId: string) => {
    const draft = gradeDrafts[submissionId];
    const existing = state.assignmentSubmissions.find((s) => s.id === submissionId);
    const rawScore = draft?.score ?? (existing?.score !== null && existing?.score !== undefined ? String(existing.score) : '');
    const numeric = Number(rawScore);
    if (rawScore === '' || Number.isNaN(numeric) || numeric < 0 || numeric > 100) {
      onNotify('Masukkan nilai tugas antara 0 hingga 100.', 'error');
      return;
    }
    onUpdateState((prev) => ({
      ...prev,
      assignmentSubmissions: prev.assignmentSubmissions.map((s) =>
        s.id === submissionId
          ? {
              ...s,
              score: Math.round(numeric),
              feedback: (draft?.feedback ?? s.feedback).trim(),
              gradedAt: new Date().toISOString(),
              gradedByTeacherId: currentUser.id,
            }
          : s
      ),
    }));
    onNotify('Nilai dan catatan tugas berhasil disimpan.');
  };

  const handleSaveQuizForStudent = (meeting: Meeting, studentId: string) => {
    const key = `qz-${meeting.id}-${studentId}`;
    const draft = gradeDrafts[key];
    const existing = state.quizAttempts.find(
      (q) => q.meetingId === meeting.id && q.studentId === studentId
    );
    const rawScore = draft?.score ?? (existing ? String(existing.score) : '');
    const numeric = Number(rawScore);
    if (rawScore === '' || Number.isNaN(numeric) || numeric < 0 || numeric > 100) {
      onNotify('Masukkan nilai kuis antara 0 hingga 100.', 'error');
      return;
    }
    const finalScore = Math.round(numeric);
    const minScore = getMeetingMinQuizScore(meeting, state.config.minQuizScore);
    const existingWasVerified = existing?.verificationStatus === 'verified';
    let passedAfterSave = false;
    onUpdateState((prev) => {
      const current = prev.quizAttempts.find(
        (q) => q.meetingId === meeting.id && q.studentId === studentId
      );
      const passed = Boolean(current?.teacherVerified || finalScore >= minScore);
      passedAfterSave = passed;
      const feedback = (draft?.feedback ?? current?.teacherFeedback ?? '').trim();
      if (current) {
        return {
          ...prev,
          quizAttempts: prev.quizAttempts.map((q) =>
            q.id === current.id
              ? {
                  ...q,
                  score: finalScore,
                  passed,
                  verificationStatus: 'verified' as const,
                  teacherFeedback: feedback,
                  gradedAt: new Date().toISOString(),
                }
              : q
          ),
        };
      }
      return {
        ...prev,
        quizAttempts: [
          ...prev.quizAttempts,
          {
            id: createId('qz'),
            meetingId: meeting.id,
            studentId,
            score: finalScore,
            passed,
            verificationStatus: 'verified' as const,
            submittedAt: new Date().toISOString(),
            mode: meeting.quiz.mode,
            teacherFeedback: feedback,
            gradedAt: new Date().toISOString(),
          },
        ],
      };
    });
    if (passedAfterSave) {
      onNotify(
        existingWasVerified
          ? `Nilai kuis (${finalScore}) diperbarui — Memenuhi KKM.`
          : `Nilai kuis (${finalScore}) diverifikasi — siswa dapat lanjut ke materi berikutnya.`
      );
    } else {
      onNotify(
        `Nilai kuis (${finalScore}) diverifikasi di bawah KKM (${minScore}) — soal remidi dibuka untuk siswa.`,
        'info'
      );
    }
  };

  const handleUnlockRemedialQuiz = (meeting: Meeting, studentId: string) => {
    const key = `qz-${meeting.id}-${studentId}`;
    const draftFeedback = gradeDrafts[key]?.feedback;
    onUpdateState((prev) => ({
      ...prev,
      quizAttempts: prev.quizAttempts.map((q) =>
        q.meetingId === meeting.id && q.studentId === studentId
          ? {
              ...q,
              verificationStatus: 'verified' as const,
              remedialUnlocked: true,
              passed: false,
              teacherVerified: false,
              teacherFeedback: (draftFeedback ?? q.teacherFeedback ?? '').trim(),
              gradedAt: new Date().toISOString(),
            }
          : q
      ),
    }));
    onNotify('Verifikasi selesai — soal remidi berhasil dibuka untuk siswa.', 'info');
  };

  const handleToggleQuizVerified = (meeting: Meeting, studentId: string) => {
    const minScore = getMeetingMinQuizScore(meeting, state.config.minQuizScore);
    onUpdateState((prev) => {
      const existing = prev.quizAttempts.find(
        (q) => q.meetingId === meeting.id && q.studentId === studentId
      );
      if (existing) {
        const nextVerified = !existing.teacherVerified;
        return {
          ...prev,
          quizAttempts: prev.quizAttempts.map((q) =>
            q.id === existing.id
              ? {
                  ...q,
                  teacherVerified: nextVerified,
                  verificationStatus: 'verified' as const,
                  passed: nextVerified || q.score >= minScore,
                  gradedAt: new Date().toISOString(),
                }
              : q
          ),
        };
      }
      return {
        ...prev,
        quizAttempts: [
          ...prev.quizAttempts,
          {
            id: createId('qz'),
            meetingId: meeting.id,
            studentId,
            score: minScore,
            passed: true,
            teacherVerified: true,
            verificationStatus: 'verified' as const,
            submittedAt: new Date().toISOString(),
            mode: meeting.quiz.mode,
            gradedAt: new Date().toISOString(),
          },
        ],
      };
    });
    onNotify('Status verifikasi dan pemenuhan nilai kuis peserta diperbarui.');
  };

  const handleSaveDiscussionGrade = (discId: string) => {
    const draft = gradeDrafts[`dsc-${discId}`];
    const existing = state.discussionParticipations.find((d) => d.id === discId);
    const rawScore = draft?.score ?? (existing?.score !== null && existing?.score !== undefined ? String(existing.score) : '');
    const numeric = Number(rawScore);
    if (rawScore === '' || Number.isNaN(numeric) || numeric < 0 || numeric > 100) {
      onNotify('Masukkan nilai keaktifan diskusi antara 0 hingga 100.', 'error');
      return;
    }
    onUpdateState((prev) => ({
      ...prev,
      discussionParticipations: prev.discussionParticipations.map((d) =>
        d.id === discId
          ? {
              ...d,
              score: Math.round(numeric),
              teacherFeedback: (draft?.feedback ?? d.teacherFeedback ?? '').trim(),
            }
          : d
      ),
    }));
    onNotify('Nilai partisipasi diskusi disimpan.');
  };

  const handleCreateDiscussionThread = (payload: {
    meetingId?: string;
    question: string;
    promptImageUrl?: string;
    referenceUrl?: string;
  }) => {
    if (!selectedAssignment) return;
    const newThread = {
      id: createId('thr'),
      subjectId: selectedAssignment.subjectId,
      classId: selectedAssignment.classId,
      meetingId: payload.meetingId,
      teacherId: currentUser.id,
      question: payload.question,
      promptImageUrl: payload.promptImageUrl,
      referenceUrl: payload.referenceUrl,
      isOpen: true,
      createdAt: new Date().toISOString(),
      messages: [],
    };
    onUpdateState((prev) => ({
      ...prev,
      discussionThreads: [newThread, ...(prev.discussionThreads ?? [])],
    }));
    onNotify('Pertanyaan pemantik diskusi teks berhasil dikirim ke siswa.');
  };

  const handleReplyDiscussionThread = (
    threadId: string,
    content: string,
    replyTo?: DiscussionReplyTarget
  ) => {
    onUpdateState((prev) => ({
      ...prev,
      discussionThreads: (prev.discussionThreads ?? []).map((t) =>
        t.id === threadId
          ? {
              ...t,
              messages: [
                ...t.messages,
                {
                  id: createId('dmsg'),
                  threadId,
                  authorId: currentUser.id,
                  authorRole: 'guru' as const,
                  content,
                  createdAt: new Date().toISOString(),
                  replyToMessageId: replyTo?.messageId,
                  replyToAuthorName: replyTo?.authorName,
                  replyToSnippet: replyTo?.snippet,
                },
              ],
            }
          : t
      ),
    }));
    onNotify('Tanggapan guru berhasil dikirim.');
  };

  const handleToggleDiscussionOpen = (threadId: string) => {
    let becameOpen = false;
    onUpdateState((prev) => ({
      ...prev,
      discussionThreads: (prev.discussionThreads ?? []).map((t) => {
        if (t.id !== threadId) return t;
        becameOpen = !t.isOpen;
        return { ...t, isOpen: !t.isOpen };
      }),
    }));
    onNotify(becameOpen ? 'Sesi diskusi dibuka kembali.' : 'Sesi diskusi ditutup.', 'info');
  };

  const handleDeleteDiscussionThread = (threadId: string) => {
    onUpdateState((prev) => ({
      ...prev,
      discussionThreads: (prev.discussionThreads ?? []).filter((t) => t.id !== threadId),
    }));
    onNotify('Pertanyaan diskusi dihapus.', 'info');
  };

  const handleDownloadGradesCsv = (targetAssignments?: typeof teacherAssignments) => {
    const scopeAssignments =
      targetAssignments && targetAssignments.length > 0
        ? targetAssignments
        : selectedAssignment
          ? [selectedAssignment]
          : [];
    if (scopeAssignments.length === 0) return;

    const headers = [
      'Kelas',
      'Mata Pelajaran',
      'Pertemuan',
      'NIS',
      'Nama Siswa',
      'Presensi',
      'Waktu Presensi',
      'Link Tugas',
      'Waktu Kirim Tugas',
      'Nilai Tugas',
      'KKM Remidi Kuis',
      'Nilai Kuis',
      'Status Kuis',
      'Ditandai Memenuhi',
      'Nilai Diskusi Meet',
      'Jumlah Jawab Diskusi Kelas',
      'Rata-rata Kegiatan',
    ];
    const rows: Array<Array<string | number | null>> = [];

    for (const ta of scopeAssignments) {
      const cls = state.classes.find((c) => c.id === ta.classId);
      const subj = state.subjects.find((s) => s.id === ta.subjectId);
      const studentsInClass = state.users
        .filter((u) => u.role === 'siswa' && u.classId === ta.classId)
        .sort((a, b) => a.name.localeCompare(b.name, 'id'));
      const meetingsInClass = state.meetings
        .filter((m) => m.subjectId === ta.subjectId && m.classId === ta.classId)
        .sort((a, b) => a.orderNumber - b.orderNumber);

      for (const meeting of meetingsInClass) {
        const minScore = getMeetingMinQuizScore(meeting, state.config.minQuizScore);
        for (const student of studentsInClass) {
          const key = activityPairKey(meeting.id, student.id);
          const att = activityIndex.attendanceByKey.get(key);
          const sub = activityIndex.assignmentByKey.get(key);
          const quiz = activityIndex.quizByKey.get(key);
          const disc = activityIndex.discussionByKey.get(key);
          const quizState = getQuizVerificationState(quiz, minScore);
          const quizStatusText =
            quizState === 'pending'
              ? 'Menunggu Verifikasi'
              : quizState === 'passed'
                ? 'Memenuhi Nilai'
                : quizState === 'remedial'
                  ? 'Perlu Remidi'
                  : 'Belum';
          const scoreParts = [sub?.score, quiz?.score, disc?.score].filter(
            (v): v is number => typeof v === 'number'
          );
          const avg =
            scoreParts.length > 0
              ? Math.round(scoreParts.reduce((a, b) => a + b, 0) / scoreParts.length)
              : '';
          rows.push([
            cls?.name ?? '',
            subj?.name ?? '',
            `Pertemuan ${meeting.orderNumber}: ${meeting.title}`,
            student.identifier,
            student.name,
            att ? att.status.toUpperCase() : 'BELUM',
            att ? formatDateTimeId(att.recordedAt) : '',
            sub?.answerUrl ?? '',
            sub ? formatDateTimeId(sub.submittedAt) : '',
            sub?.score ?? '',
            minScore,
            quiz?.score ?? '',
            quizStatusText,
            quiz?.teacherVerified ? 'Ya' : 'Tidak',
            disc?.score ?? '',
            getStudentDiscussionReplyCount(
              state,
              ta.subjectId,
              ta.classId,
              student.id,
              meeting.id
            ),
            avg,
          ]);
        }
      }
    }

    const csv = buildCsvContent(headers, rows);
    if (scopeAssignments.length === 1) {
      const only = scopeAssignments[0];
      const cls = state.classes.find((c) => c.id === only.classId);
      const subj = state.subjects.find((s) => s.id === only.subjectId);
      const filename = `rekap-nilai-${(subj?.code ?? 'mapel').toLowerCase()}-${(cls?.name ?? 'kelas').toLowerCase()}.csv`;
      triggerCsvDownload(filename, csv);
      onNotify(`Rekap nilai ${subj?.name} Kelas ${cls?.name} berhasil diunduh.`);
    } else {
      triggerCsvDownload('rekap-nilai-semua-kelas.csv', csv);
      onNotify(`Rekap nilai ${scopeAssignments.length} kelas berhasil diunduh.`);
    }
  };

  if (!selectedAssignment) {
    const homeroomClasses = state.classes.filter(
      (c) => c.homeroomTeacherId === currentUser.id
    );
    const roleMenus = [
      {
        title: 'Pertemuan & Tautan',
        desc: 'Susun pertemuan, materi, tugas, kuis, dan tautan pertemuan daring.',
        Icon: BookOpen,
      },
      {
        title: 'Cek & Nilai Tugas',
        desc: 'Periksa kiriman tugas, verifikasi nilai kuis, dan buka remidi siswa.',
        Icon: ClipboardCheck,
      },
      {
        title: 'Diskusi Siswa',
        desc: 'Buat topik diskusi kelas, balas pertanyaan, dan nilai keaktifan.',
        Icon: MessageSquare,
      },
      {
        title: 'Rekap & Unduh Nilai',
        desc: 'Lihat rekap presensi dan nilai tiap pertemuan serta ekspor CSV.',
        Icon: FileSpreadsheet,
      },
    ];
    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-teal-800">Beranda Guru</p>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              Selamat datang, {currentUser.name}
            </h1>
            <p className="text-sm text-slate-600">
              NIP / ID: <span className="font-mono tabular-nums">{currentUser.identifier}</span>
              {' · '}
              {state.config.schoolName} ({state.config.academicYear} · Semester {state.config.activeSemester})
            </p>
          </div>
          {onNavigateTab && (
            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onNavigateTab('calendar')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                <CalendarDays className="h-4 w-4 text-teal-700" aria-hidden="true" />
                <span>Kalender Pendidikan</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('announcements')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#115E59] cursor-pointer"
              >
                <Megaphone className="h-4 w-4" aria-hidden="true" />
                <span>Pengumuman</span>
              </button>
            </div>
          )}
        </div>

        {homeroomClasses.length > 0 && (
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-teal-700" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-900">Kelas Binaan (Wali Kelas)</h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {homeroomClasses.map((cls) => {
                const count = state.users.filter(
                  (u) => u.role === 'siswa' && u.classId === cls.id
                ).length;
                return (
                  <div
                    key={cls.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                  >
                    <p className="text-sm font-semibold text-slate-900">Kelas {cls.name}</p>
                    <p className="mt-1 text-xs text-slate-600 tabular-nums">
                      Tingkat {cls.gradeLevel} · {count} siswa terdaftar
                    </p>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <section className="bg-amber-50/70 border border-amber-200 rounded-2xl p-5 space-y-1.5">
          <h2 className="text-sm font-semibold text-amber-900">
            Menunggu Penugasan Mata Pelajaran &amp; Kelas
          </h2>
          <p className="text-sm text-amber-900/90 leading-relaxed">
            Akun guru Anda sudah aktif dan memiliki akses penuh. Agar empat menu pembelajaran di bawah bisa digunakan, minta Super Admin menetapkan mata pelajaran dan kelas ajar Anda melalui menu <span className="font-semibold">Manajemen Akun</span> atau <span className="font-semibold">Kelas &amp; Mapel</span>.
          </p>
        </section>

        <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {roleMenus.map(({ title, desc, Icon }) => (
            <div
              key={title}
              className="bg-white border border-slate-200 rounded-xl p-4 flex items-start gap-3"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
                <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">{desc}</p>
              </div>
            </div>
          ))}
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Pemilih Mapel/Kelas */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            {activeTab === 'meetings'
              ? 'Kelola Pertemuan & Tautan'
              : activeTab === 'grading'
                ? 'Cek & Nilai Pekerjaan Siswa'
                : activeTab === 'discussion'
                  ? 'Diskusi Tanya Jawab Siswa'
                  : 'Rekap & Unduh Nilai'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {activeTab === 'grades' && recapClassScope === 'all' && teacherAssignments.length > 1
              ? `Semua Kelas (${teacherAssignments.length}) · Pertemuan berjejer ke samping`
              : `${subject?.name} · Kelas ${schoolClass?.name}${schoolClass?.gradeLevel ? ` (Tingkat ${schoolClass.gradeLevel}${schoolClass.cohortCode ? ` · ${schoolClass.cohortCode}` : ''})` : ''} · Berbasis tautan (URL)`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <select
            aria-label="Pilih mata pelajaran dan kelas"
            value={selectedAssignment.id}
            onChange={(e) => {
              onSelectAssignmentId(e.target.value);
              onSelectDiscussionMeetingFilter('all');
              if (activeTab === 'grades') {
                onSelectRecapClassScope(e.target.value);
              }
            }}
            className="w-full sm:w-auto rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
          >
            {teacherAssignments.map((ta) => {
              const s = state.subjects.find((x) => x.id === ta.subjectId);
              const c = state.classes.find((x) => x.id === ta.classId);
              return (
                <option key={ta.id} value={ta.id}>
                  {s?.name} — Kelas {c?.name}
                </option>
              );
            })}
          </select>

          {activeTab === 'meetings' && (
            <button
              type="button"
              onClick={handleAddMeeting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D4ED8] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Pertemuan Baru</span>
            </button>
          )}

          {activeTab === 'grades' && (
            <button
              type="button"
              onClick={() => {
                const targetList =
                  recapClassScope === 'all'
                    ? teacherAssignments
                    : teacherAssignments.filter(
                        (ta) =>
                          ta.id ===
                          (recapClassScope === 'selected'
                            ? selectedAssignment.id
                            : recapClassScope)
                      );
                handleDownloadGradesCsv(targetList);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D4ED8] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] cursor-pointer whitespace-nowrap"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>
                {recapClassScope === 'all' && teacherAssignments.length > 1
                  ? 'Unduh Semua Kelas (CSV)'
                  : 'Unduh Rekap Nilai (CSV)'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: KELOLA PERTEMUAN (Daftar pertemuan kini berada di sidebar kiri di bawah Pertemuan & Tautan) */}
      {activeTab === 'meetings' && (
        <div>
          {selectedMeeting ? (
            <MeetingEditorForm
              key={selectedMeeting.id}
              meeting={selectedMeeting}
              defaultMinQuizScore={state.config.minQuizScore}
              onSave={handleSaveMeeting}
              onRequestCopy={handleOpenCopyMeeting}
              onRequestDelete={(m) => setPendingDeleteMeeting(m)}
              onError={(msg) => onNotify(msg, 'error')}
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
              Pilih pertemuan pada daftar di sidebar kiri atau klik <strong>Pertemuan Baru</strong> untuk mulai mengisi kegiatan.
            </div>
          )}
        </div>
      )}

      {/* TAB 2: CEK & NILAI PEKERJAAN SISWA (pemilih pertemuan kini di sidebar di bawah Cek & Nilai Tugas) */}
      {activeTab === 'grading' && (
        <div className="space-y-5">
          {selectedMeeting ? (() => {
            const meetingMinScore = getMeetingMinQuizScore(
              selectedMeeting,
              state.config.minQuizScore
            );
            const normalizedSearch = studentSearch.trim().toLowerCase();

            const filteredStudents = classStudents.filter((student) => {
              if (
                normalizedSearch &&
                !student.name.toLowerCase().includes(normalizedSearch) &&
                !student.identifier.toLowerCase().includes(normalizedSearch)
              ) {
                return false;
              }
              if (gradingFilter === 'all') return true;
              const sub = state.assignmentSubmissions.find(
                (r) => r.meetingId === selectedMeeting.id && r.studentId === student.id
              );
              const quiz = state.quizAttempts.find(
                (r) => r.meetingId === selectedMeeting.id && r.studentId === student.id
              );
              const qState = getQuizVerificationState(quiz, meetingMinScore);
              if (gradingFilter === 'pending') {
                return qState === 'pending' || Boolean(sub && sub.score === null);
              }
              if (gradingFilter === 'remedial') {
                return qState === 'remedial';
              }
              return qState === 'passed';
            });

            return (
              <div className="space-y-3">
                {/* Konteks pertemuan aktif dari sidebar */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <p>
                    Menampilkan pekerjaan{' '}
                    <strong className="text-slate-900">
                      Pertemuan {selectedMeeting.orderNumber}: {selectedMeeting.title}
                    </strong>
                    {' · '}KKM Kuis <span className="font-mono tabular-nums">{meetingMinScore}</span>
                  </p>
                  <span className="text-slate-400">
                    Pilih pertemuan lain melalui sidebar kiri
                  </span>
                </div>

                {/* Toolbar pencarian & filter untuk kelas besar */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="relative w-full md:max-w-xs">
                    <Search
                      className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                      placeholder="Cari nama atau NIS siswa..."
                      aria-label="Cari nama atau NIS siswa"
                      className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-xs focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
                      {([
                        { id: 'all', label: 'Semua' },
                        { id: 'pending', label: 'Perlu Verifikasi' },
                        { id: 'remedial', label: 'Remidi' },
                        { id: 'passed', label: 'Tuntas' },
                      ] as const).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setGradingFilter(opt.id)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                            gradingFilter === opt.id
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {filteredStudents.length}/{classStudents.length} siswa
                    </span>
                  </div>
                </div>

                {/* Tabel Cek & Nilai Tugas/Kuis */}
                <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                  <table className="w-full text-xs text-left min-w-[920px]">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600 sticky top-0">
                      <tr>
                        <th className="px-3 py-3 w-[145px]">Siswa</th>
                        <th className="px-2.5 py-3 w-[112px]">Presensi</th>
                        <th className="px-2.5 py-3">Tugas (Tautan URL & Nilai)</th>
                        <th className="px-2.5 py-3">
                          Kuis (KKM <span className="font-mono tabular-nums">{meetingMinScore}</span>)
                        </th>
                        <th className="px-2.5 py-3 w-[205px]">Diskusi Teks</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredStudents.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                            Tidak ada siswa yang sesuai dengan pencarian atau filter.
                          </td>
                        </tr>
                      ) : (
                        filteredStudents.map((student) => {
                          const att = state.attendanceRecords.find(
                            (r) => r.meetingId === selectedMeeting.id && r.studentId === student.id
                          );
                          const sub = state.assignmentSubmissions.find(
                            (r) => r.meetingId === selectedMeeting.id && r.studentId === student.id
                          );
                          const quiz = state.quizAttempts.find(
                            (r) => r.meetingId === selectedMeeting.id && r.studentId === student.id
                          );
                          const disc = state.discussionParticipations.find(
                            (r) => r.meetingId === selectedMeeting.id && r.studentId === student.id
                          );
                          const quizState = getQuizVerificationState(quiz, meetingMinScore);
                          const qKey = `qz-${selectedMeeting.id}-${student.id}`;

                          return (
                            <tr key={student.id} className="align-top hover:bg-slate-50/60">
                              {/* Siswa */}
                              <td className="px-3 py-3">
                                <p className="text-sm font-semibold text-slate-900 leading-snug">
                                  {student.name}
                                </p>
                                <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                                  {student.identifier}
                                </p>
                              </td>

                              {/* Presensi */}
                              <td className="px-2.5 py-3 whitespace-nowrap">
                                {att ? (
                                  <div className="space-y-0.5">
                                    <span className="inline-flex items-center gap-1 text-emerald-700 font-medium capitalize">
                                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                      {att.status}
                                    </span>
                                    <p className="text-[10px] font-mono text-slate-500 tabular-nums">
                                      {formatDateTimeId(att.recordedAt)}
                                    </p>
                                  </div>
                                ) : (
                                  <span className="text-slate-400">Belum</span>
                                )}
                              </td>

                              {/* Tugas */}
                              <td className="px-2.5 py-3 space-y-1.5">
                                {sub ? (
                                  <>
                                    <div className="flex items-center justify-between gap-2">
                                      <LinkBadge url={sub.answerUrl} />
                                      <a
                                        href={sub.answerUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 font-medium text-teal-700 hover:underline whitespace-nowrap"
                                      >
                                        Buka
                                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                      </a>
                                    </div>
                                    <p className="text-[10px] font-mono text-slate-500 tabular-nums">
                                      {formatDateTimeId(sub.submittedAt)}
                                      {sub.score !== null && (
                                        <span className="ml-1.5 font-sans font-medium text-emerald-700">
                                          · Dinilai
                                        </span>
                                      )}
                                    </p>
                                    <div className="flex items-center gap-1.5">
                                      <input
                                        type="number"
                                        min={0}
                                        max={100}
                                        aria-label={`Nilai tugas ${student.name}`}
                                        value={
                                          gradeDrafts[sub.id]?.score ??
                                          (sub.score !== null ? String(sub.score) : '')
                                        }
                                        onChange={(e) =>
                                          setGradeDrafts((prev) => ({
                                            ...prev,
                                            [sub.id]: {
                                              score: e.target.value,
                                              feedback: prev[sub.id]?.feedback ?? sub.feedback,
                                            },
                                          }))
                                        }
                                        placeholder="0-100"
                                        className="w-[68px] shrink-0 rounded border border-slate-300 px-2 py-1 font-mono tabular-nums focus:border-teal-700 focus:outline-none"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => handleSaveAssignmentGrade(sub.id)}
                                        className="rounded bg-[#0F766E] px-2.5 py-1 font-medium text-white hover:bg-[#115E59] cursor-pointer whitespace-nowrap"
                                      >
                                        Simpan
                                      </button>
                                    </div>
                                    <input
                                      type="text"
                                      aria-label={`Feedback tugas ${student.name}`}
                                      value={gradeDrafts[sub.id]?.feedback ?? sub.feedback}
                                      onChange={(e) =>
                                        setGradeDrafts((prev) => ({
                                          ...prev,
                                          [sub.id]: {
                                            score:
                                              prev[sub.id]?.score ??
                                              (sub.score !== null ? String(sub.score) : ''),
                                            feedback: e.target.value,
                                          },
                                        }))
                                      }
                                      placeholder="Catatan tugas..."
                                      className="w-full rounded border border-slate-300 px-2 py-1 focus:border-teal-700 focus:outline-none"
                                    />
                                  </>
                                ) : (
                                  <span className="text-slate-400">Belum mengumpulkan</span>
                                )}
                              </td>

                              {/* Kuis */}
                              <td className="px-2.5 py-3 space-y-1.5">
                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                  {quizState === 'pending' && (
                                    <span className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                                      {quiz?.mode === 'json'
                                        ? 'Perlu Verifikasi Remidi'
                                        : 'Menunggu Verifikasi'}
                                    </span>
                                  )}
                                  {quizState === 'passed' && (
                                    <span className="text-[11px] font-medium text-emerald-700">
                                      Tuntas · Memenuhi KKM
                                    </span>
                                  )}
                                  {quizState === 'remedial' && (
                                    <span className="text-[11px] font-medium text-rose-700">
                                      Soal Remidi Terbuka
                                    </span>
                                  )}
                                  {quizState === 'none' && (
                                    <span className="text-[11px] text-slate-400">
                                      Belum ada kiriman
                                    </span>
                                  )}
                                  {quiz && (
                                    <span className="text-[10px] font-mono text-slate-500 tabular-nums">
                                      {formatDateTimeId(quiz.submittedAt)}
                                    </span>
                                  )}
                                </div>
                                {quizState === 'pending' && quiz?.mode === 'json' && (
                                  <div className="flex flex-wrap items-center justify-between gap-1.5 rounded bg-amber-50/70 border border-amber-200/70 px-2 py-1">
                                    <p className="text-[10px] text-amber-900">
                                      Skor <strong className="font-mono tabular-nums">{quiz.score}</strong> &lt; KKM {meetingMinScore}
                                    </p>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleUnlockRemedialQuiz(selectedMeeting, student.id)
                                      }
                                      className="rounded bg-amber-700 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-amber-800 cursor-pointer whitespace-nowrap"
                                    >
                                      Buka Soal Remidi
                                    </button>
                                  </div>
                                )}
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="number"
                                    min={0}
                                    max={100}
                                    aria-label={`Nilai kuis ${student.name}`}
                                    value={
                                      gradeDrafts[qKey]?.score ?? (quiz ? String(quiz.score) : '')
                                    }
                                    onChange={(e) =>
                                      setGradeDrafts((prev) => ({
                                        ...prev,
                                        [qKey]: {
                                          score: e.target.value,
                                          feedback:
                                            prev[qKey]?.feedback ?? quiz?.teacherFeedback ?? '',
                                        },
                                      }))
                                    }
                                    placeholder="0-100"
                                    className="w-[68px] shrink-0 rounded border border-slate-300 px-2 py-1 font-mono tabular-nums focus:border-blue-600 focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleSaveQuizForStudent(selectedMeeting, student.id)
                                    }
                                    className={`rounded px-2.5 py-1 font-medium text-white cursor-pointer whitespace-nowrap ${
                                      quizState === 'pending'
                                        ? 'bg-[#1D4ED8] hover:bg-[#1E40AF]'
                                        : 'bg-slate-900 hover:bg-slate-800'
                                    }`}
                                  >
                                    {quizState === 'pending' ? 'Verifikasi Nilai' : 'Simpan'}
                                  </button>
                                </div>
                                <input
                                  type="text"
                                  aria-label={`Catatan kuis ${student.name}`}
                                  value={
                                    gradeDrafts[qKey]?.feedback ?? quiz?.teacherFeedback ?? ''
                                  }
                                  onChange={(e) =>
                                    setGradeDrafts((prev) => ({
                                      ...prev,
                                      [qKey]: {
                                        score:
                                          prev[qKey]?.score ?? (quiz ? String(quiz.score) : ''),
                                        feedback: e.target.value,
                                      },
                                    }))
                                  }
                                  placeholder="Catatan kuis..."
                                  className="w-full rounded border border-slate-300 px-2 py-1 focus:border-teal-700 focus:outline-none"
                                />
                                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(quiz?.teacherVerified)}
                                    onChange={() =>
                                      handleToggleQuizVerified(selectedMeeting, student.id)
                                    }
                                    className="h-3.5 w-3.5 rounded border-slate-300 accent-emerald-700"
                                  />
                                  <span>Tandai sudah memenuhi nilai</span>
                                </label>
                              </td>

                              {/* Diskusi */}
                              <td className="px-2.5 py-3 space-y-1.5">
                                {disc ? (
                                  <>
                                    <p className="text-[10px] font-mono text-slate-500 tabular-nums">
                                      {formatDateTimeId(disc.joinedAt)}
                                    </p>
                                    <div className="flex items-center gap-1.5">
                                      <input
                                        type="number"
                                        min={0}
                                        max={100}
                                        aria-label={`Nilai diskusi ${student.name}`}
                                        value={
                                          gradeDrafts[`dsc-${disc.id}`]?.score ??
                                          (disc.score !== null && disc.score !== undefined
                                            ? String(disc.score)
                                            : '')
                                        }
                                        onChange={(e) =>
                                          setGradeDrafts((prev) => ({
                                            ...prev,
                                            [`dsc-${disc.id}`]: {
                                              score: e.target.value,
                                              feedback:
                                                prev[`dsc-${disc.id}`]?.feedback ??
                                                disc.teacherFeedback ??
                                                '',
                                            },
                                          }))
                                        }
                                        placeholder="0-100"
                                        className="w-[68px] shrink-0 rounded border border-slate-300 px-2 py-1 font-mono tabular-nums focus:border-teal-700 focus:outline-none"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => handleSaveDiscussionGrade(disc.id)}
                                        className="rounded bg-slate-900 px-2.5 py-1 font-medium text-white hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                                      >
                                        Simpan
                                      </button>
                                    </div>
                                    <input
                                      type="text"
                                      aria-label={`Catatan diskusi ${student.name}`}
                                      value={
                                        gradeDrafts[`dsc-${disc.id}`]?.feedback ??
                                        disc.teacherFeedback ??
                                        ''
                                      }
                                      onChange={(e) =>
                                        setGradeDrafts((prev) => ({
                                          ...prev,
                                          [`dsc-${disc.id}`]: {
                                            score:
                                              prev[`dsc-${disc.id}`]?.score ??
                                              (disc.score !== null && disc.score !== undefined
                                                ? String(disc.score)
                                                : ''),
                                            feedback: e.target.value,
                                          },
                                        }))
                                      }
                                      placeholder="Catatan diskusi..."
                                      className="w-full rounded border border-slate-300 px-2 py-1 focus:border-teal-700 focus:outline-none"
                                    />
                                  </>
                                ) : (
                                  <span className="text-slate-400">Belum menjawab</span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })() : (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
              Pilih pertemuan pada daftar di sidebar kiri di bawah <strong>Cek & Nilai Tugas</strong> untuk memeriksa pekerjaan siswa.
            </div>
          )}
        </div>
      )}

      {/* TAB 3: DISKUSI TANYA JAWAB SISWA */}
      {activeTab === 'discussion' && (() => {
        const activeFilterId =
          discussionMeetingFilter === 'all' ? undefined : discussionMeetingFilter;
        const threads = getDiscussionThreads(
          state,
          selectedAssignment.subjectId,
          selectedAssignment.classId,
          activeFilterId
        );
        const discSummary = getDiscussionSummaryForClass(
          state,
          selectedAssignment.subjectId,
          selectedAssignment.classId,
          classStudents,
          activeFilterId
        );
        return (
          <div className="space-y-6">
            {/* Banner ruang diskusi SMP */}
            <div className="relative rounded-2xl overflow-hidden bg-gradient-to-r from-[#1D4ED8] to-[#0D9488] min-h-[156px] flex items-end">
              {!discBannerError && (
                <img
                  src={SMP_DISCUSSION_BANNER_IMG}
                  alt="Ilustrasi diskusi aktif guru dan siswa SMP"
                  referrerPolicy="no-referrer"
                  onError={() => setDiscBannerError(true)}
                  className="absolute inset-0 h-full w-full object-cover"
                />
              )}
              <div
                className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-blue-950/75 to-slate-950/65"
                aria-hidden="true"
              />
              <div className="relative z-10 w-full p-5 sm:p-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div className="max-w-xl">
                  <p className="text-xs font-medium text-sky-200">
                    Ruang Tanya Jawab · {subject?.name} · Kelas {schoolClass?.name}
                  </p>
                  <h2 className="mt-1 font-display text-xl sm:text-2xl font-semibold text-white">
                    Ajak siswa berdiskusi langsung seputar materi pelajaran
                  </h2>
                </div>
                <div className="flex items-center gap-5 text-white shrink-0">
                  <div>
                    <p className="font-mono text-2xl font-semibold tabular-nums leading-none">
                      {discSummary.uniqueStudentsAnswered}
                      <span className="text-sm font-normal text-sky-200">/{classStudents.length}</span>
                    </p>
                    <p className="mt-1 text-xs text-slate-200">Siswa menjawab</p>
                  </div>
                  <div className="h-8 w-px bg-white/25" aria-hidden="true" />
                  <div>
                    <p className="font-mono text-2xl font-semibold tabular-nums leading-none">
                      {discSummary.totalStudentReplies}
                    </p>
                    <p className="mt-1 text-xs text-slate-200">Total jawaban</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Ringkasan topik pertemuan aktif (pemilih pertemuan kini di sidebar di bawah Diskusi Siswa) */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <p>
                Menampilkan:{' '}
                <strong className="text-slate-900">
                  {activeFilterId
                    ? (() => {
                        const activeM = meetings.find((m) => m.id === activeFilterId);
                        return activeM
                          ? `Pertemuan ${activeM.orderNumber}: ${activeM.title}`
                          : 'Semua Topik';
                      })()
                    : 'Semua Topik Pertemuan'}
                </strong>
              </p>
              <p className="text-slate-500 tabular-nums">
                {discSummary.totalThreads} pertanyaan · {discSummary.openThreads} dibuka
              </p>
            </div>

            <DiscussionBoard
              mode="teacher"
              currentUser={currentUser}
              users={state.users}
              meetings={meetings}
              threads={threads}
              totalClassStudents={classStudents.length}
              selectedMeetingId={activeFilterId}
              onCreateThread={handleCreateDiscussionThread}
              onReplyThread={handleReplyDiscussionThread}
              onToggleThreadOpen={handleToggleDiscussionOpen}
              onDeleteThread={handleDeleteDiscussionThread}
            />
          </div>
        );
      })()}

      {/* TAB 4: REKAP & UNDUH NILAI (PERTEMUAN BERJEJER KE SAMPING, KELAS DI SIDEBAR) */}
      {activeTab === 'grades' && (() => {
        const normalizedRecapSearch = recapSearch.trim().toLowerCase();
        const visibleAssignments =
          recapClassScope === 'all'
            ? teacherAssignments
            : teacherAssignments.filter(
                (ta) =>
                  ta.id ===
                  (recapClassScope === 'selected' ? selectedAssignment.id : recapClassScope)
              );

        const meetingOrderOptions = Array.from(
          new Set(
            visibleAssignments.flatMap((ta) =>
              state.meetings
                .filter((m) => m.subjectId === ta.subjectId && m.classId === ta.classId)
                .map((m) => m.orderNumber)
            )
          )
        ).sort((a, b) => a - b);

        return (
          <div className="space-y-6">
            {/* Toolbar Pencarian Siswa & Filter Pertemuan */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                {/* Pencarian nama / NIS siswa */}
                <div className="relative flex-1 max-w-md">
                  <Search
                    className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={recapSearch}
                    onChange={(e) => setRecapSearch(e.target.value)}
                    placeholder="Cari nama atau NIS siswa..."
                    aria-label="Cari nama atau NIS siswa pada rekap nilai"
                    className="w-full rounded-xl border border-slate-300 bg-slate-50/70 pl-9 pr-9 py-2 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                  />
                  {recapSearch && (
                    <button
                      type="button"
                      onClick={() => setRecapSearch('')}
                      aria-label="Bersihkan pencarian siswa"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {/* Filter Pertemuan */}
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="recap-meeting-filter" className="text-xs font-medium text-slate-600">
                    Pertemuan:
                  </label>
                  <select
                    id="recap-meeting-filter"
                    value={recapMeetingFilter}
                    onChange={(e) => setRecapMeetingFilter(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none cursor-pointer"
                  >
                    <option value="all">Semua Pertemuan (Berjejer)</option>
                    {meetingOrderOptions.map((orderNum) => (
                      <option key={orderNum} value={`order:${orderNum}`}>
                        Pertemuan {orderNum}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                <p>
                  <strong className="text-slate-700">Keterangan:</strong>{' '}
                  <span className="text-emerald-700 font-medium">H</span> = Hadir ·{' '}
                  <span className="text-amber-700 font-medium">Bln</span> = Belum dinilai ·{' '}
                  <span className="text-rose-700 font-medium">Merah</span> = Perlu remidi ·{' '}
                  <span className="text-blue-700 font-medium">Dsk</span> = Jawab diskusi
                </p>
                <span>Pilih kelas lain di sidebar kiri di bawah Rekap &amp; Unduh Nilai</span>
              </div>
            </div>

            {/* Daftar Matriks Nilai per Kelas (Pertemuan ke Samping) */}
            {visibleAssignments.map((ta) => {
              const cls = state.classes.find((c) => c.id === ta.classId);
              const subj = state.subjects.find((s) => s.id === ta.subjectId);
              const studentsSorted = state.users
                .filter((u) => u.role === 'siswa' && u.classId === ta.classId)
                .sort((a, b) => a.name.localeCompare(b.name, 'id'));
              const matchedStudents = normalizedRecapSearch
                ? studentsSorted.filter(
                    (s) =>
                      s.name.toLowerCase().includes(normalizedRecapSearch) ||
                      s.identifier.toLowerCase().includes(normalizedRecapSearch)
                  )
                : studentsSorted;

              const classMeetingsAll = state.meetings
                .filter((m) => m.subjectId === ta.subjectId && m.classId === ta.classId)
                .sort((a, b) => a.orderNumber - b.orderNumber);
              const filteredClassMeetings =
                recapMeetingFilter === 'all'
                  ? classMeetingsAll
                  : classMeetingsAll.filter(
                      (m) => `order:${m.orderNumber}` === recapMeetingFilter
                    );

              const discussionSummary = getDiscussionSummaryForClass(
                state,
                ta.subjectId,
                ta.classId,
                studentsSorted
              );
              const filteredDiscRows = normalizedRecapSearch
                ? discussionSummary.rows.filter(
                    (r) =>
                      r.studentName.toLowerCase().includes(normalizedRecapSearch) ||
                      r.identifier.toLowerCase().includes(normalizedRecapSearch)
                  )
                : discussionSummary.rows;

              return (
                <div key={ta.id} className="space-y-4">
                  {/* Header Kelas */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-b border-slate-200 pb-3">
                    <div>
                      <h2 className="text-lg font-semibold text-slate-900">
                        Kelas {cls?.name ?? '—'} · {subj?.name ?? 'Mata Pelajaran'}
                      </h2>
                      <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                        {matchedStudents.length}/{studentsSorted.length} siswa ditampilkan ·{' '}
                        {classMeetingsAll.length} pertemuan tersedia
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDownloadGradesCsv([ta])}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap self-start sm:self-auto"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Unduh CSV Kelas {cls?.name}</span>
                    </button>
                  </div>

                  {/* Matriks Leger Nilai: Siswa ke Bawah, Pertemuan Berjejer ke Samping */}
                  <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/50">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          Rekap Nilai per Pertemuan — Kelas {cls?.name}
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                          {matchedStudents.length} siswa · {filteredClassMeetings.length} pertemuan berjejer ke samping
                        </p>
                      </div>
                      {filteredClassMeetings.length >= 3 && (
                        <span className="text-xs text-slate-500">
                          Geser tabel ke kanan untuk melihat seluruh pertemuan →
                        </span>
                      )}
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead>
                          {/* Baris header 1: Nama pertemuan */}
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-700">
                            <th
                              rowSpan={2}
                              className="sticky left-0 z-20 bg-slate-50 px-2.5 py-2.5 w-10 min-w-[40px] text-center font-semibold border-r border-slate-200"
                            >
                              No
                            </th>
                            <th
                              rowSpan={2}
                              className="sticky left-[40px] z-20 bg-slate-50 px-3 py-2.5 min-w-[175px] font-semibold border-r-2 border-slate-200"
                            >
                              Nama Siswa / NIS
                            </th>
                            {filteredClassMeetings.length === 0 ? (
                              <th
                                rowSpan={2}
                                className="px-4 py-2.5 text-center font-medium text-slate-400"
                              >
                                Belum ada pertemuan
                              </th>
                            ) : (
                              filteredClassMeetings.map((meeting, idx) => {
                                const minScore = getMeetingMinQuizScore(
                                  meeting,
                                  state.config.minQuizScore
                                );
                                return (
                                  <th
                                    key={meeting.id}
                                    colSpan={4}
                                    title={`Pertemuan ${meeting.orderNumber}: ${meeting.title} (${formatDateId(meeting.scheduledDate)})`}
                                    className={`px-3 py-2 text-center border-r border-slate-200 min-w-[228px] ${
                                      idx % 2 === 0 ? 'bg-blue-50/50' : 'bg-slate-50'
                                    }`}
                                  >
                                    <p className="text-xs font-semibold text-blue-800 truncate max-w-[220px] mx-auto">
                                      P{meeting.orderNumber}. {meeting.title}
                                    </p>
                                    <p className="text-[10px] font-normal text-slate-500 tabular-nums mt-0.5">
                                      {formatDateId(meeting.scheduledDate)} · KKM {minScore}
                                    </p>
                                  </th>
                                );
                              })
                            )}
                            <th
                              colSpan={2}
                              className="px-3 py-2 text-center bg-slate-100/90 font-semibold text-slate-800 min-w-[128px] border-l border-slate-300"
                            >
                              Ringkasan
                            </th>
                          </tr>

                          {/* Baris header 2: Sub-kolom isian tiap pertemuan */}
                          <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-600">
                            {filteredClassMeetings.map((meeting, idx) => {
                              const bg = idx % 2 === 0 ? 'bg-blue-50/30' : 'bg-slate-50';
                              return (
                                <Fragment key={`sub-${meeting.id}`}>
                                  <th className={`px-2 py-2 text-center w-[48px] ${bg}`}>Pres</th>
                                  <th className={`px-2 py-2 text-center w-[56px] ${bg}`}>Tugas</th>
                                  <th className={`px-2 py-2 text-center w-[64px] ${bg}`}>Kuis</th>
                                  <th
                                    className={`px-2 py-2 text-center w-[52px] border-r border-slate-200 ${bg}`}
                                  >
                                    Dsk
                                  </th>
                                </Fragment>
                              );
                            })}
                            <th className="px-2 py-2 text-center bg-slate-100/90 w-[64px] border-l border-slate-300">
                              Diskusi
                            </th>
                            <th className="px-2 py-2 text-center bg-slate-100/90 w-[64px]">
                              Rata²
                            </th>
                          </tr>
                        </thead>

                        <tbody className="divide-y divide-slate-100">
                          {matchedStudents.length === 0 ? (
                            <tr>
                              <td
                                colSpan={2 + Math.max(1, filteredClassMeetings.length * 4) + 2}
                                className="px-4 py-6 text-center text-xs text-slate-500"
                              >
                                {normalizedRecapSearch
                                  ? `Tidak ada siswa dengan nama/NIS "${recapSearch.trim()}" di kelas ${cls?.name}.`
                                  : 'Belum ada siswa terdaftar di kelas ini.'}
                              </td>
                            </tr>
                          ) : (
                            matchedStudents.map((student, studentIdx) => {
                              const allScoresForStudent: number[] = [];
                              let totalDiscReplies = 0;

                              return (
                                <tr
                                  key={`${ta.id}-${student.id}`}
                                  className="group hover:bg-slate-50/90"
                                >
                                  <td className="sticky left-0 z-10 bg-white group-hover:bg-slate-50 px-2.5 py-2.5 text-center font-mono text-slate-400 tabular-nums border-r border-slate-200">
                                    {studentIdx + 1}
                                  </td>
                                  <td className="sticky left-[40px] z-10 bg-white group-hover:bg-slate-50 px-3 py-2 border-r-2 border-slate-200 whitespace-nowrap">
                                    <p className="text-sm font-medium text-slate-900 leading-tight">
                                      {student.name}
                                    </p>
                                    <p className="text-[11px] font-mono text-slate-400 tabular-nums">
                                      {student.identifier}
                                    </p>
                                  </td>

                                  {filteredClassMeetings.length === 0 ? (
                                    <td className="px-4 py-2.5 text-center text-slate-300">—</td>
                                  ) : (
                                    filteredClassMeetings.map((meeting, idx) => {
                                      const minScore = getMeetingMinQuizScore(
                                        meeting,
                                        state.config.minQuizScore
                                      );
                                      const key = activityPairKey(meeting.id, student.id);
                                      const att = activityIndex.attendanceByKey.get(key);
                                      const sub = activityIndex.assignmentByKey.get(key);
                                      const quiz = activityIndex.quizByKey.get(key);
                                      const quizState = getQuizVerificationState(quiz, minScore);
                                      const disc = activityIndex.discussionByKey.get(key);
                                      const meetingDiscReplies = getStudentDiscussionReplyCount(
                                        state,
                                        ta.subjectId,
                                        ta.classId,
                                        student.id,
                                        meeting.id
                                      );

                                      totalDiscReplies += meetingDiscReplies;
                                      if (typeof sub?.score === 'number') {
                                        allScoresForStudent.push(sub.score);
                                      }
                                      if (typeof quiz?.score === 'number') {
                                        allScoresForStudent.push(quiz.score);
                                      }
                                      if (typeof disc?.score === 'number') {
                                        allScoresForStudent.push(disc.score);
                                      }

                                      const stripeBg = idx % 2 === 0 ? 'bg-blue-50/15' : '';

                                      return (
                                        <Fragment key={`${meeting.id}-${student.id}`}>
                                          <td
                                            title={
                                              att
                                                ? `${att.status.toUpperCase()} (${formatDateTimeId(att.recordedAt)})`
                                                : 'Belum presensi'
                                            }
                                            className={`px-2 py-2.5 text-center whitespace-nowrap ${stripeBg}`}
                                          >
                                            {att ? (
                                              <span className="font-semibold text-emerald-700">
                                                H
                                              </span>
                                            ) : (
                                              <span className="text-slate-300">—</span>
                                            )}
                                          </td>
                                          <td
                                            className={`px-2 py-2.5 text-center font-mono tabular-nums whitespace-nowrap ${stripeBg}`}
                                          >
                                            {sub ? (
                                              sub.score !== null ? (
                                                <span className="text-slate-800">{sub.score}</span>
                                              ) : (
                                                <span
                                                  title="Sudah mengumpulkan, belum dinilai"
                                                  className="font-sans text-[11px] font-medium text-amber-700"
                                                >
                                                  Bln
                                                </span>
                                              )
                                            ) : (
                                              <span className="text-slate-300">—</span>
                                            )}
                                          </td>
                                          <td
                                            title={
                                              quiz
                                                ? `${quiz.score} / KKM ${minScore} (${
                                                    quizState === 'passed'
                                                      ? 'Memenuhi'
                                                      : quizState === 'pending'
                                                        ? 'Menunggu Verifikasi'
                                                        : 'Perlu Remidi'
                                                  })`
                                                : `Belum kuis (KKM ${minScore})`
                                            }
                                            className={`px-2 py-2.5 text-center font-mono tabular-nums whitespace-nowrap ${stripeBg}`}
                                          >
                                            {quiz ? (
                                              <span
                                                className={`font-medium ${
                                                  quizState === 'passed'
                                                    ? 'text-emerald-700'
                                                    : quizState === 'pending'
                                                      ? 'text-amber-700'
                                                      : 'text-rose-700'
                                                }`}
                                              >
                                                {quiz.score}
                                              </span>
                                            ) : (
                                              <span className="text-slate-300">—</span>
                                            )}
                                          </td>
                                          <td
                                            className={`px-2 py-2.5 text-center font-mono tabular-nums border-r border-slate-200 whitespace-nowrap ${stripeBg}`}
                                          >
                                            {meetingDiscReplies > 0 ? (
                                              <span className="font-semibold text-blue-700">
                                                {meetingDiscReplies}
                                              </span>
                                            ) : (
                                              <span className="text-slate-300">0</span>
                                            )}
                                          </td>
                                        </Fragment>
                                      );
                                    })
                                  )}

                                  <td className="px-2 py-2.5 text-center font-mono tabular-nums font-semibold text-blue-700 bg-slate-50/70 border-l border-slate-300">
                                    {totalDiscReplies}
                                  </td>
                                  <td className="px-2 py-2.5 text-center font-mono tabular-nums font-semibold text-slate-900 bg-slate-50/70">
                                    {allScoresForStudent.length > 0
                                      ? Math.round(
                                          allScoresForStudent.reduce((a, b) => a + b, 0) /
                                            allScoresForStudent.length
                                        )
                                      : '—'}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  {/* Tabel Ringkasan Siswa & Jumlah Jawaban Diskusi */}
                  <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/50">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          Rekap Partisipasi Diskusi Siswa — Kelas {cls?.name}
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Daftar keaktifan menjawab diskusi seluruh pertemuan (diurutkan A–Z)
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
                        <div>
                          <span className="text-slate-500">Pertanyaan:</span>{' '}
                          <strong className="font-mono text-slate-900">
                            {discussionSummary.totalThreads}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-500">Menjawab:</span>{' '}
                          <strong className="font-mono text-blue-700">
                            {discussionSummary.uniqueStudentsAnswered}/{studentsSorted.length}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-500">Total Jawaban:</span>{' '}
                          <strong className="font-mono text-teal-700">
                            {discussionSummary.totalStudentReplies}
                          </strong>
                        </div>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-sm text-left min-w-[660px]">
                        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                          <tr>
                            <th className="px-3 py-2.5 w-10 text-center">No</th>
                            <th className="px-4 py-2.5">Nama Siswa</th>
                            <th className="px-4 py-2.5">NIS</th>
                            <th className="px-4 py-2.5 text-right">Pertanyaan Dijawab</th>
                            <th className="px-4 py-2.5 text-right">Jumlah Jawaban</th>
                            <th className="px-4 py-2.5">Jawaban Terakhir</th>
                            <th className="px-4 py-2.5 text-right">Status Diskusi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredDiscRows.length === 0 ? (
                            <tr>
                              <td colSpan={7} className="px-4 py-5 text-center text-xs text-slate-500">
                                {normalizedRecapSearch
                                  ? `Tidak ada siswa dengan nama/NIS "${recapSearch.trim()}" di kelas ${cls?.name}.`
                                  : 'Belum ada siswa terdaftar pada kelas ini.'}
                              </td>
                            </tr>
                          ) : (
                            [...filteredDiscRows]
                              .sort((a, b) => a.studentName.localeCompare(b.studentName, 'id'))
                              .map((row, idx) => (
                                <tr key={row.studentId} className="hover:bg-slate-50/70">
                                  <td className="px-3 py-2.5 text-center font-mono text-xs text-slate-400 tabular-nums">
                                    {idx + 1}
                                  </td>
                                  <td className="px-4 py-2.5 font-medium text-slate-900 whitespace-nowrap">
                                    {row.studentName}
                                  </td>
                                  <td className="px-4 py-2.5 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                                    {row.identifier}
                                  </td>
                                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                                    {row.answeredThreadsCount} / {discussionSummary.totalThreads}
                                  </td>
                                  <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                                    {row.totalRepliesCount}
                                  </td>
                                  <td className="px-4 py-2.5 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                                    {row.lastRepliedAt ? formatDateTimeId(row.lastRepliedAt) : '—'}
                                  </td>
                                  <td className="px-4 py-2.5 text-right text-xs whitespace-nowrap">
                                    {row.hasAnswered ? (
                                      <span className="font-medium text-teal-700">Sudah menjawab</span>
                                    ) : (
                                      <span className="text-slate-400">Belum menjawab</span>
                                    )}
                                  </td>
                                </tr>
                              ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </div>
              );
            })}
          </div>
        );
      })()}

      {/* Modal Konfirmasi Hapus Pertemuan */}
      {pendingDeleteMeeting && (() => {
        const targetId = pendingDeleteMeeting.id;
        const attCount = state.attendanceRecords.filter((r) => r.meetingId === targetId).length;
        const subCount = state.assignmentSubmissions.filter((r) => r.meetingId === targetId).length;
        const quizCount = state.quizAttempts.filter((r) => r.meetingId === targetId).length;
        const threadCount = (state.discussionThreads ?? []).filter(
          (t) => t.meetingId === targetId
        ).length;

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-meeting-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
            onClick={() => setPendingDeleteMeeting(null)}
          >
            <div
              className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
                <div className="flex items-start gap-3">
                  <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-700">
                    <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h2 id="delete-meeting-title" className="text-base font-semibold text-slate-900">
                      Hapus Pertemuan {pendingDeleteMeeting.orderNumber}?
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {pendingDeleteMeeting.title}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingDeleteMeeting(null)}
                  aria-label="Tutup dialog hapus pertemuan"
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="px-5 pb-5 space-y-3 text-sm text-slate-600">
                <p>
                  Tindakan ini akan menghapus pertemuan beserta{' '}
                  <strong className="text-slate-900">seluruh isinya secara permanen</strong>:
                  materi, presensi, tugas, kuis, diskusi teks, dan tautan Google Meet.
                </p>
                <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs tabular-nums">
                  <div>
                    <span className="text-slate-500">Presensi:</span>{' '}
                    <strong className="text-slate-900">{attCount} data</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Kiriman tugas:</span>{' '}
                    <strong className="text-slate-900">{subCount} data</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Nilai kuis:</span>{' '}
                    <strong className="text-slate-900">{quizCount} data</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Topik diskusi:</span>{' '}
                    <strong className="text-slate-900">{threadCount} topik</strong>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setPendingDeleteMeeting(null)}
                    className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmDeleteMeeting}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-4 py-2 text-xs font-medium text-white hover:bg-rose-800 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Ya, Hapus Permanen</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
      {/* Modal Salin Pertemuan ke Kelas Lain / Sama */}
      {copySourceMeeting && (() => {
        const otherAssignments = teacherAssignments.filter(
          (ta) => ta.id !== selectedAssignment.id
        );
        const allOthersSelected =
          otherAssignments.length > 0 &&
          otherAssignments.every((ta) => copyTargetAssignmentIds.includes(ta.id));

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="copy-meeting-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
            onClick={() => setCopySourceMeeting(null)}
          >
            <div
              className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3 border-b border-slate-100">
                <div className="flex items-start gap-3">
                  <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                    <Copy className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h2 id="copy-meeting-title" className="text-base font-semibold text-slate-900">
                      Salin Pertemuan {copySourceMeeting.orderNumber}
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {copySourceMeeting.title} · Kelas {schoolClass?.name}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setCopySourceMeeting(null)}
                  aria-label="Tutup dialog salin pertemuan"
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="px-5 py-4 space-y-4 text-sm text-slate-700 max-h-[75vh] overflow-y-auto">
                <p className="text-xs text-slate-600 leading-relaxed">
                  Seluruh isi pertemuan (materi, tugas, soal kuis termasuk gambar &amp; tipe soal, pertanyaan diskusi teks, serta link Google Meet) akan disalin ke kelas pilihan{' '}
                  <strong className="text-slate-900">tanpa membawa data/nilai siswa</strong>.
                </p>

                {/* Pilih kelas tujuan */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800">
                      Pilih Kelas Tujuan ({copyTargetAssignmentIds.length} dipilih)
                    </span>
                    {otherAssignments.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setCopyTargetAssignmentIds(
                            allOthersSelected ? [] : otherAssignments.map((ta) => ta.id)
                          )
                        }
                        className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                      >
                        {allOthersSelected ? 'Kosongkan' : 'Pilih semua kelas lain'}
                      </button>
                    )}
                  </div>

                  <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-2">
                    {teacherAssignments.map((ta) => {
                      const cls = state.classes.find((c) => c.id === ta.classId);
                      const subj = state.subjects.find((s) => s.id === ta.subjectId);
                      const existingInCls = state.meetings.filter(
                        (m) => m.subjectId === ta.subjectId && m.classId === ta.classId
                      );
                      const nextOrder =
                        existingInCls.length > 0
                          ? Math.max(...existingInCls.map((m) => m.orderNumber)) + 1
                          : 1;
                      const isCurrent = ta.id === selectedAssignment.id;
                      const checked = copyTargetAssignmentIds.includes(ta.id);

                      return (
                        <label
                          key={ta.id}
                          className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 cursor-pointer transition-colors ${
                            checked
                              ? 'border-blue-500 bg-blue-50/80 text-slate-900'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => handleToggleCopyTarget(ta.id)}
                              className="h-4 w-4 accent-blue-700 shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold truncate">
                                {subj?.name} — Kelas {cls?.name}
                                {isCurrent && (
                                  <span className="ml-1.5 font-normal text-slate-500">
                                    (kelas saat ini)
                                  </span>
                                )}
                              </p>
                              <p className="text-[11px] text-slate-500 tabular-nums">
                                {existingInCls.length} pertemuan ada · akan menjadi Pertemuan {nextOrder}
                              </p>
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Opsional judul & tanggal */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="copy-meeting-title-input"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Judul Pertemuan Salinan
                    </label>
                    <input
                      id="copy-meeting-title-input"
                      type="text"
                      value={copyTitleInput}
                      onChange={(e) => setCopyTitleInput(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="copy-meeting-date-input"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Tanggal Terjadwal
                    </label>
                    <input
                      id="copy-meeting-date-input"
                      type="date"
                      value={copyDateInput}
                      onChange={(e) => setCopyDateInput(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </div>

                <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={copyIncludeDiscussion}
                    onChange={(e) => setCopyIncludeDiscussion(e.target.checked)}
                    className="h-4 w-4 mt-0.5 accent-blue-700 shrink-0"
                  />
                  <span>
                    Salin juga pertanyaan pemantik ke utas <strong>Diskusi Kelas</strong> pada kelas tujuan (tanpa membawa komentar siswa sebelumnya).
                  </span>
                </label>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setCopySourceMeeting(null)}
                    className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={copyTargetAssignmentIds.length === 0}
                    onClick={handleConfirmCopyMeeting}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D4ED8] px-4 py-2 text-xs font-medium text-white hover:bg-[#1E40AF] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      Salin ke {copyTargetAssignmentIds.length} Kelas
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
