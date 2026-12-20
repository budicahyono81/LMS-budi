import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Plus,
  Search,
} from 'lucide-react';
import type { LMSState, Meeting, UserAccount } from '../../types/lms';
import {
  buildCsvContent,
  createId,
  formatDateId,
  formatDateTimeId,
  getMeetingCompleteness,
  getMeetingMinQuizScore,
  getQuizVerificationState,
  triggerCsvDownload,
} from '../../utils/lmsLogic';
import { LinkBadge } from '../LinkBadge';
import { MeetingEditorForm } from './MeetingEditorForm';

interface TeacherViewProps {
  activeTab: string;
  currentUser: UserAccount;
  state: LMSState;
  onUpdateState: (updater: (prev: LMSState) => LMSState) => void;
  onNotify: (message: string, variant?: 'success' | 'error' | 'info') => void;
}

export function TeacherView({
  activeTab,
  currentUser,
  state,
  onUpdateState,
  onNotify,
}: TeacherViewProps) {
  const teacherAssignments = useMemo(() => {
    const owned = state.teacherAssignments.filter((ta) => ta.teacherId === currentUser.id);
    return owned.length > 0 ? owned : state.teacherAssignments;
  }, [state.teacherAssignments, currentUser.id]);

  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string>(
    teacherAssignments[0]?.id ?? ''
  );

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

  const [selectedMeetingId, setSelectedMeetingId] = useState<string>(meetings[0]?.id ?? '');

  useEffect(() => {
    if (!meetings.some((m) => m.id === selectedMeetingId)) {
      setSelectedMeetingId(meetings[0]?.id ?? '');
    }
  }, [meetings, selectedMeetingId]);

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
        meetUrl: 'https://meet.google.com/contoh-sesi',
        scheduleText: 'Jadwal menyusul',
        topic: 'Diskusi dan tanya jawab materi.',
      },
    };
    onUpdateState((prev) => ({ ...prev, meetings: [...prev.meetings, newMeeting] }));
    setSelectedMeetingId(newMeeting.id);
    onNotify(`Pertemuan ${nextOrder} berhasil dibuat. Lengkapi tautan kegiatan.`);
  };

  const handleSaveMeeting = (updated: Meeting) => {
    onUpdateState((prev) => ({
      ...prev,
      meetings: prev.meetings.map((m) => (m.id === updated.id ? updated : m)),
    }));
    onNotify(`Pertemuan ${updated.orderNumber} berhasil disimpan.`);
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
        `Nilai kuis (${finalScore}) diverifikasi di bawah KKM (${minScore}) — siswa diminta remidi.`,
        'info'
      );
    }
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

  const handleDownloadGradesCsv = () => {
    if (!selectedAssignment) return;
    const headers = [
      'NISN',
      'Nama Siswa',
      'Kelas',
      'Mata Pelajaran',
      'Pertemuan',
      'Presensi',
      'Waktu Presensi',
      'Link Tugas',
      'Waktu Kirim Tugas',
      'Nilai Tugas',
      'KKM Remidi Kuis',
      'Nilai Kuis',
      'Status Kuis',
      'Ditandai Memenuhi',
      'Nilai Diskusi',
      'Rata-rata Kegiatan',
    ];
    const rows: Array<Array<string | number | null>> = [];
    for (const student of classStudents) {
      for (const meeting of meetings) {
        const minScore = getMeetingMinQuizScore(meeting, state.config.minQuizScore);
        const att = state.attendanceRecords.find(
          (r) => r.meetingId === meeting.id && r.studentId === student.id
        );
        const sub = state.assignmentSubmissions.find(
          (r) => r.meetingId === meeting.id && r.studentId === student.id
        );
        const quiz = state.quizAttempts.find(
          (r) => r.meetingId === meeting.id && r.studentId === student.id
        );
        const disc = state.discussionParticipations.find(
          (r) => r.meetingId === meeting.id && r.studentId === student.id
        );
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
          student.identifier,
          student.name,
          schoolClass?.name ?? '',
          subject?.name ?? '',
          `Pertemuan ${meeting.orderNumber}: ${meeting.title}`,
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
          avg,
        ]);
      }
    }
    const csv = buildCsvContent(headers, rows);
    const filename = `rekap-nilai-${(subject?.code ?? 'mapel').toLowerCase()}-${(schoolClass?.name ?? 'kelas').toLowerCase()}.csv`;
    triggerCsvDownload(filename, csv);
    onNotify(`Rekap nilai ${subject?.name} Kelas ${schoolClass?.name} berhasil diunduh.`);
  };

  if (!selectedAssignment) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
        Belum ada penugasan kelas/mata pelajaran untuk akun guru ini. Hubungi Super Admin untuk menetapkan kelas.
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
                : 'Rekap & Unduh Nilai'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {subject?.name} · Kelas {schoolClass?.name} · Seluruh konten disimpan ringan berbasis tautan (URL)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <select
            aria-label="Pilih mata pelajaran dan kelas"
            value={selectedAssignment.id}
            onChange={(e) => setSelectedAssignmentId(e.target.value)}
            className="w-full sm:w-auto rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 focus:border-teal-700 focus:outline-none"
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
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#115E59] cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Pertemuan Baru</span>
            </button>
          )}

          {activeTab === 'grades' && (
            <button
              type="button"
              onClick={handleDownloadGradesCsv}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#115E59] cursor-pointer whitespace-nowrap"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Unduh Rekap Nilai (CSV)</span>
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: KELOLA PERTEMUAN */}
      {activeTab === 'meetings' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Daftar pertemuan */}
          <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 text-xs font-medium text-slate-500">
              Daftar Pertemuan ({meetings.length})
            </div>
            {meetings.length === 0 ? (
              <p className="p-5 text-sm text-slate-500">
                Belum ada pertemuan. Klik tombol Pertemuan Baru untuk memulai.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {meetings.map((m) => {
                  const comp = getMeetingCompleteness(m);
                  const active = m.id === selectedMeetingId;
                  return (
                    <li key={m.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedMeetingId(m.id)}
                        className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                          active ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-xs font-semibold ${active ? 'text-teal-800' : 'text-slate-600'}`}>
                            Pertemuan {m.orderNumber}
                          </span>
                          <span className="font-mono text-xs text-slate-500 tabular-nums">
                            {comp.filledCount}/5 lengkap
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-medium text-slate-900 truncate">
                          {m.title}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                          {formatDateId(m.scheduledDate)} · {m.attendance.isOpen ? 'Presensi dibuka' : 'Presensi ditutup'}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>

          {/* Editor 5 komponen */}
          <div className="lg:col-span-8">
            {selectedMeeting ? (
              <MeetingEditorForm
                key={selectedMeeting.id}
                meeting={selectedMeeting}
                defaultMinQuizScore={state.config.minQuizScore}
                onSave={handleSaveMeeting}
                onError={(msg) => onNotify(msg, 'error')}
              />
            ) : (
              <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
                Pilih pertemuan di sisi kiri untuk mengedit 5 komponen kegiatan.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: CEK & NILAI PEKERJAAN SISWA */}
      {activeTab === 'grading' && (
        <div className="space-y-5">
          {/* Pemilih pertemuan */}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
            {meetings.map((m) => {
              const mMin = getMeetingMinQuizScore(m, state.config.minQuizScore);
              const pendingCount = classStudents.filter((st) => {
                const q = state.quizAttempts.find(
                  (x) => x.meetingId === m.id && x.studentId === st.id
                );
                return getQuizVerificationState(q, mMin) === 'pending';
              }).length;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedMeetingId(m.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                    m.id === selectedMeetingId
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>
                    P{m.orderNumber}: {m.title.slice(0, 22)}{m.title.length > 22 ? '…' : ''}
                  </span>
                  {pendingCount > 0 && (
                    <span className="font-mono text-[10px] text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded-full tabular-nums">
                      {pendingCount} cek
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {selectedMeeting && (() => {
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
                      placeholder="Cari nama atau NISN siswa..."
                      aria-label="Cari nama atau NISN siswa"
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
                        <th className="px-2.5 py-3 w-[205px]">Diskusi (Live Meet)</th>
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
                                      Menunggu Verifikasi
                                    </span>
                                  )}
                                  {quizState === 'passed' && (
                                    <span className="text-[11px] font-medium text-emerald-700">
                                      Terverifikasi · Memenuhi
                                    </span>
                                  )}
                                  {quizState === 'remedial' && (
                                    <span className="text-[11px] font-medium text-rose-700">
                                      Terverifikasi · Perlu Remidi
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
                                  <p className="text-[10px] text-amber-800">
                                    Skor sistem: <strong className="font-mono tabular-nums">{quiz.score}</strong> (tersembunyi di siswa)
                                  </p>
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
                                    className="w-[68px] shrink-0 rounded border border-slate-300 px-2 py-1 font-mono tabular-nums focus:border-teal-700 focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleSaveQuizForStudent(selectedMeeting, student.id)
                                    }
                                    className={`rounded px-2.5 py-1 font-medium text-white cursor-pointer whitespace-nowrap ${
                                      quizState === 'pending'
                                        ? 'bg-[#0F766E] hover:bg-[#115E59]'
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
                                  <span className="text-slate-400">Belum hadir Meet</span>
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
          })()}
        </div>
      )}

      {/* TAB 3: REKAP & UNDUH NILAI */}
      {activeTab === 'grades' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-sm text-left min-w-[760px]">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-4 py-3">Siswa</th>
                <th className="px-4 py-3">Pertemuan</th>
                <th className="px-4 py-3">Presensi</th>
                <th className="px-4 py-3">Waktu Kirim Tugas</th>
                <th className="px-4 py-3 text-right">Tugas</th>
                <th className="px-4 py-3 text-right">Kuis (KKM)</th>
                <th className="px-4 py-3">Status Kuis</th>
                <th className="px-4 py-3 text-right">Diskusi</th>
                <th className="px-4 py-3 text-right">Rata-rata</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {classStudents.flatMap((student) =>
                meetings.map((meeting) => {
                  const minScore = getMeetingMinQuizScore(meeting, state.config.minQuizScore);
                  const att = state.attendanceRecords.find(
                    (r) => r.meetingId === meeting.id && r.studentId === student.id
                  );
                  const sub = state.assignmentSubmissions.find(
                    (r) => r.meetingId === meeting.id && r.studentId === student.id
                  );
                  const quiz = state.quizAttempts.find(
                    (r) => r.meetingId === meeting.id && r.studentId === student.id
                  );
                  const quizState = getQuizVerificationState(quiz, minScore);
                  const disc = state.discussionParticipations.find(
                    (r) => r.meetingId === meeting.id && r.studentId === student.id
                  );
                  const parts = [sub?.score, quiz?.score, disc?.score].filter(
                    (v): v is number => typeof v === 'number'
                  );
                  const avg =
                    parts.length > 0
                      ? Math.round(parts.reduce((a, b) => a + b, 0) / parts.length)
                      : null;

                  return (
                    <tr key={`${student.id}-${meeting.id}`} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">
                        {student.name}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        P{meeting.orderNumber} · {meeting.title}
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        {att ? (
                          <span className="text-emerald-700 font-medium capitalize">{att.status}</span>
                        ) : (
                          <span className="text-slate-400">Belum</span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {sub ? formatDateTimeId(sub.submittedAt) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800">
                        {sub?.score ?? '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {quiz ? `${quiz.score}` : '—'}{' '}
                        <span className="text-[11px] text-slate-400">/ {minScore}</span>
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        {quizState === 'pending' && (
                          <span className="text-amber-800 font-medium">Menunggu Verifikasi</span>
                        )}
                        {quizState === 'passed' && (
                          <span className="text-emerald-700 font-medium">Memenuhi</span>
                        )}
                        {quizState === 'remedial' && (
                          <span className="text-rose-700 font-medium">Perlu Remidi</span>
                        )}
                        {quizState === 'none' && (
                          <span className="text-slate-400">Belum</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800">
                        {disc?.score ?? '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {avg ?? '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
