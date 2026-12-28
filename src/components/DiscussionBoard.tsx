import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  CornerDownRight,
  ExternalLink,
  Image as ImageIcon,
  ImagePlus,
  Lock,
  MessageSquare,
  Send,
  Trash2,
  Unlock,
  X,
  ZoomIn,
} from 'lucide-react';
import type { DiscussionMessage, DiscussionThread, Meeting, UserAccount } from '../types/lms';
import { compressImageFileToDataUrl } from '../utils/imageUtils';
import {
  formatDateTimeId,
  getAvatarTone,
  getInitials,
  validateHttpsUrl,
  validatePromptImageUrl,
} from '../utils/lmsLogic';
import { LinkBadge } from './LinkBadge';

export interface DiscussionReplyTarget {
  messageId: string;
  authorName: string;
  snippet: string;
}

interface DiscussionBoardProps {
  mode: 'teacher' | 'student';
  currentUser: UserAccount;
  users: UserAccount[];
  meetings: Meeting[];
  threads: DiscussionThread[];
  totalClassStudents?: number;
  selectedMeetingId?: string;
  compact?: boolean;
  onCreateThread?: (payload: {
    meetingId?: string;
    question: string;
    promptImageUrl?: string;
    referenceUrl?: string;
  }) => void;
  onReplyThread: (
    threadId: string,
    content: string,
    replyTo?: DiscussionReplyTarget
  ) => void;
  onToggleThreadOpen?: (threadId: string) => void;
  onDeleteThread?: (threadId: string) => void;
}

function PromptImageBlock({
  src,
  alt,
  onZoom,
}: {
  src: string;
  alt: string;
  onZoom: (src: string) => void;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div className="flex items-center gap-2.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3.5 py-3 text-xs text-slate-600">
        <ImageIcon className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
        <span>Gambar pemantik tidak dapat dimuat. Pastikan tautan mengarah langsung ke berkas gambar publik (https://).</span>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onZoom(src)}
      className="group relative block w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-slate-100 text-left cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-600/30"
      aria-label="Perbesar gambar pemantik diskusi"
    >
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="max-h-60 w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
      />
      <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-lg bg-slate-900/75 px-2 py-1 text-[11px] font-medium text-white">
        <ZoomIn className="h-3 w-3" aria-hidden="true" />
        Perbesar
      </span>
    </button>
  );
}

export function DiscussionBoard({
  mode,
  currentUser,
  users,
  meetings,
  threads,
  totalClassStudents = 0,
  selectedMeetingId,
  compact = false,
  onCreateThread,
  onReplyThread,
  onToggleThreadOpen,
  onDeleteThread,
}: DiscussionBoardProps) {
  const [newQuestion, setNewQuestion] = useState('');
  const [newPromptImageUrl, setNewPromptImageUrl] = useState('');
  const [newRefUrl, setNewRefUrl] = useState('');
  const [newMeetingId, setNewMeetingId] = useState<string>(selectedMeetingId ?? '');
  const [formError, setFormError] = useState('');
  const [previewFailed, setPreviewFailed] = useState(false);

  useEffect(() => {
    setNewMeetingId(selectedMeetingId ?? '');
  }, [selectedMeetingId]);

  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyErrors, setReplyErrors] = useState<Record<string, string>>({});
  const [replyTargets, setReplyTargets] = useState<Record<string, DiscussionReplyTarget | null>>({});
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const meetingById = useMemo(() => new Map(meetings.map((m) => [m.id, m])), [meetings]);

  const previewImageCheck = validatePromptImageUrl(newPromptImageUrl);

  const handleUploadPromptImage = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      setNewPromptImageUrl(dataUrl);
      setPreviewFailed(false);
      setFormError('');
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Gagal memproses gambar diskusi.'
      );
    }
  };

  const handleCreateSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!onCreateThread) return;
    const trimmed = newQuestion.trim();
    if (trimmed.length < 5) {
      setFormError('Tuliskan pertanyaan pemantik minimal 5 karakter agar jelas bagi siswa.');
      return;
    }

    let normalizedImageUrl: string | undefined;
    if (newPromptImageUrl.trim()) {
      const imgCheck = validatePromptImageUrl(newPromptImageUrl);
      if (!imgCheck.valid) {
        setFormError(imgCheck.error ?? 'Tautan gambar pemantik harus diawali https://.');
        return;
      }
      normalizedImageUrl = imgCheck.normalized;
    }

    let normalizedUrl: string | undefined;
    if (newRefUrl.trim()) {
      const check = validateHttpsUrl(newRefUrl, { required: false });
      if (!check.valid) {
        setFormError(check.error ?? 'Tautan referensi harus berawalan https://.');
        return;
      }
      normalizedUrl = check.normalized;
    }

    setFormError('');
    onCreateThread({
      meetingId: newMeetingId || undefined,
      question: trimmed,
      promptImageUrl: normalizedImageUrl,
      referenceUrl: normalizedUrl,
    });
    setNewQuestion('');
    setNewPromptImageUrl('');
    setNewRefUrl('');
    setPreviewFailed(false);
  };

  const handleStartReplyToMessage = (threadId: string, msg: DiscussionMessage) => {
    const author = userById.get(msg.authorId);
    const authorName = author?.name ?? (msg.authorRole === 'guru' ? 'Guru' : 'Teman');
    const cleanContent = msg.content.replace(/\s+/g, ' ').trim();
    const snippet = cleanContent.length > 72 ? `${cleanContent.slice(0, 72)}...` : cleanContent;
    setReplyTargets((prev) => ({
      ...prev,
      [threadId]: {
        messageId: msg.id,
        authorName,
        snippet,
      },
    }));
    setReplyErrors((prev) => ({ ...prev, [threadId]: '' }));
  };

  const handleReplySubmit = (event: FormEvent, threadId: string) => {
    event.preventDefault();
    const content = (replyDrafts[threadId] ?? '').trim();
    if (!content) {
      setReplyErrors((prev) => ({
        ...prev,
        [threadId]:
          mode === 'teacher'
            ? 'Tuliskan tanggapan teks terlebih dahulu.'
            : 'Tuliskan jawaban atau tanggapanmu sebelum mengirim.',
      }));
      return;
    }
    setReplyErrors((prev) => ({ ...prev, [threadId]: '' }));
    const target = replyTargets[threadId] ?? undefined;
    onReplyThread(threadId, content, target);
    setReplyDrafts((prev) => ({ ...prev, [threadId]: '' }));
    setReplyTargets((prev) => ({ ...prev, [threadId]: null }));
  };

  return (
    <div className={compact ? 'space-y-4' : 'space-y-6'}>
      {/* Form Buat Pertanyaan Pemantik (khusus Guru) */}
      {mode === 'teacher' && onCreateThread && (
        <form
          onSubmit={handleCreateSubmit}
          className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
          noValidate
        >
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Buat Pertanyaan Pemantik Diskusi Teks
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Kirim pertanyaan tulisan (dan gambar pemantik opsional). Seluruh siswa dapat menjawab dan saling membalas menggunakan teks.
            </p>
          </div>

          <div className="space-y-3">
            <div>
              <label htmlFor="new-discussion-question" className="block text-xs font-medium text-slate-700 mb-1">
                Pertanyaan Pemantik (Tulisan)
              </label>
              <textarea
                id="new-discussion-question"
                rows={3}
                value={newQuestion}
                onChange={(e) => {
                  setNewQuestion(e.target.value);
                  if (formError) setFormError('');
                }}
                placeholder="Contoh: Amati gambar di bawah, lalu jelaskan mengapa sel tumbuhan tetap kokoh tanpa tulang! Tanggapi juga pendapat temanmu."
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label htmlFor="new-discussion-meeting" className="block text-xs font-medium text-slate-700 mb-1">
                  Terkait Pertemuan (Opsional)
                </label>
                <select
                  id="new-discussion-meeting"
                  value={newMeetingId}
                  onChange={(e) => setNewMeetingId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                >
                  <option value="">Umum (seluruh kelas)</option>
                  {meetings.map((m) => (
                    <option key={m.id} value={m.id}>
                      Pertemuan {m.orderNumber}: {m.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="new-discussion-ref-url" className="block text-xs font-medium text-slate-700 mb-1">
                  URL Diskusi Teks (Video / Artikel · Opsional)
                </label>
                <input
                  id="new-discussion-ref-url"
                  type="url"
                  value={newRefUrl}
                  onChange={(e) => {
                    setNewRefUrl(e.target.value);
                    if (formError) setFormError('');
                  }}
                  placeholder="https://www.youtube.com/watch?v=... atau tautan artikel"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
              <span className="text-xs font-medium text-slate-700">
                Gambar Bahan Diskusi (Opsional)
              </span>
              <div className="flex items-center gap-2">
                <label
                  htmlFor="new-discussion-image-file"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-800 hover:bg-blue-50 cursor-pointer"
                >
                  <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{newPromptImageUrl ? 'Ganti Gambar' : 'Unggah Gambar'}</span>
                </label>
                <input
                  id="new-discussion-image-file"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleUploadPromptImage}
                  className="sr-only"
                />
                {newPromptImageUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setNewPromptImageUrl('');
                      setPreviewFailed(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Hapus</span>
                  </button>
                )}
              </div>
            </div>

            {newPromptImageUrl.trim() && previewImageCheck.valid && !previewFailed && (
              <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                <img
                  src={previewImageCheck.normalized}
                  alt="Pratinjau gambar diskusi"
                  referrerPolicy="no-referrer"
                  onError={() => setPreviewFailed(true)}
                  className="h-20 w-32 rounded-lg object-cover border border-slate-200 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-slate-800">Pratinjau Gambar Diskusi</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Gambar telah siap dikirim bersama pertanyaan pemantik (otomatis dikompres agar ringan).
                  </p>
                </div>
              </div>
            )}

            {newPromptImageUrl.trim() && (!previewImageCheck.valid || previewFailed) && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                {!previewImageCheck.valid
                  ? previewImageCheck.error
                  : 'Gambar tidak dapat dimuat dari tautan ini. Periksa kembali URL gambar langsung (https://).'}
              </p>
            )}
          </div>

          {formError && (
            <p role="alert" className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {formError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500">
              Tips: gunakan tautan gambar publik berawalan <span className="font-mono">https://</span> agar ringan dibuka siswa.
            </p>
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-xl bg-[#1D4ED8] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1E40AF] transition-colors cursor-pointer"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              <span>Kirim Pertanyaan</span>
            </button>
          </div>
        </form>
      )}

      {/* Daftar Thread Pertanyaan */}
      {threads.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
            <MessageSquare className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-sm font-medium text-slate-900">
            Belum ada pertanyaan diskusi
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {mode === 'teacher'
              ? 'Gunakan formulir di atas untuk melempar pertanyaan pemantik (tulisan atau gambar) kepada siswa.'
              : 'Guru belum menambahkan pertanyaan diskusi pada topik ini. Cek kembali nanti!'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {threads.map((thread) => {
            const teacher = userById.get(thread.teacherId);
            const meeting = thread.meetingId ? meetingById.get(thread.meetingId) : undefined;
            const studentMsgs = thread.messages.filter((m) => m.authorRole === 'siswa');
            const uniqueStudents = new Set(studentMsgs.map((m) => m.authorId)).size;
            const currentUserReplied = studentMsgs.some((m) => m.authorId === currentUser.id);
            const canReply = mode === 'teacher' || thread.isOpen;
            const activeTarget = replyTargets[thread.id] ?? null;

            return (
              <article
                key={thread.id}
                data-thread-id={thread.id}
                className="bg-white border border-slate-200 rounded-2xl overflow-hidden"
              >
                {/* Kepala Pertanyaan Pemantik */}
                <div className="p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${getAvatarTone(teacher?.id ?? thread.teacherId)}`}
                        aria-hidden="true"
                      >
                        {getInitials(teacher?.name ?? 'Guru')}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 leading-snug">
                          {teacher?.name ?? 'Guru Pengampu'}
                        </p>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {formatDateTimeId(thread.createdAt)}
                          {meeting ? ` · Pertemuan ${meeting.orderNumber}` : ' · Diskusi Umum'}
                          {' · '}
                          <span className={thread.isOpen ? 'text-teal-700 font-medium' : 'text-slate-500'}>
                            {thread.isOpen ? 'Dibuka' : 'Ditutup'}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 text-xs">
                      <span className="text-slate-600 tabular-nums">
                        <strong className="text-slate-900">{uniqueStudents}</strong>
                        {totalClassStudents > 0 ? `/${totalClassStudents}` : ''} siswa menjawab
                        {' · '}
                        {studentMsgs.length} pesan
                      </span>

                      {mode === 'teacher' && onToggleThreadOpen && (
                        <button
                          type="button"
                          onClick={() => onToggleThreadOpen(thread.id)}
                          aria-label={thread.isOpen ? 'Tutup diskusi' : 'Buka kembali diskusi'}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                        >
                          {thread.isOpen ? (
                            <>
                              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Tutup</span>
                            </>
                          ) : (
                            <>
                              <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Buka</span>
                            </>
                          )}
                        </button>
                      )}

                      {mode === 'teacher' && onDeleteThread && (
                        <button
                          type="button"
                          onClick={() => onDeleteThread(thread.id)}
                          aria-label="Hapus pertanyaan diskusi"
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-[15px] leading-relaxed text-slate-900 font-medium whitespace-pre-wrap">
                    {thread.question}
                  </p>

                  {thread.promptImageUrl && (
                    <PromptImageBlock
                      src={thread.promptImageUrl}
                      alt={`Gambar pemantik: ${thread.question.slice(0, 60)}`}
                      onZoom={setLightboxImage}
                    />
                  )}

                  {thread.referenceUrl && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <LinkBadge url={thread.referenceUrl} />
                      <a
                        href={thread.referenceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
                      >
                        <span>Buka Bahan Diskusi</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </div>
                  )}

                  {mode === 'student' && currentUserReplied && (
                    <p className="text-xs font-medium text-teal-700">
                      Kamu sudah berpartisipasi menjawab pertanyaan ini.
                    </p>
                  )}
                </div>

                {/* Daftar Jawaban & Balasan Teks Antar Siswa/Guru */}
                <div className="border-t border-slate-100 bg-slate-50/70 px-5 py-4 space-y-3">
                  {thread.messages.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Belum ada jawaban teks masuk.{' '}
                      {mode === 'student' && thread.isOpen ? 'Jadilah yang pertama berbagi pendapat!' : ''}
                    </p>
                  ) : (
                    <ul className="space-y-2.5">
                      {thread.messages.map((msg) => {
                        const author = userById.get(msg.authorId);
                        const isTeacherMsg = msg.authorRole === 'guru';
                        const isMe = msg.authorId === currentUser.id;
                        return (
                          <li
                            key={msg.id}
                            className={`rounded-xl border px-3.5 py-2.5 text-sm ${
                              isTeacherMsg
                                ? 'bg-blue-50/80 border-blue-200/80'
                                : 'bg-white border-slate-200'
                            } ${msg.replyToMessageId ? 'ml-4 sm:ml-6' : ''}`}
                          >
                            <div className="flex items-start gap-2.5">
                              <div
                                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold mt-0.5 ${
                                  isTeacherMsg
                                    ? 'bg-blue-700 text-white'
                                    : getAvatarTone(msg.authorId)
                                }`}
                                aria-hidden="true"
                              >
                                {getInitials(author?.name ?? (isTeacherMsg ? 'G' : 'S'))}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <p className="text-xs font-semibold text-slate-900">
                                    {author?.name ?? (isTeacherMsg ? 'Guru' : 'Siswa')}
                                    {isMe ? ' (Kamu)' : ''}
                                    <span className={`ml-1.5 font-normal ${isTeacherMsg ? 'text-blue-700' : 'text-slate-500'}`}>
                                      · {isTeacherMsg ? 'Guru' : 'Siswa'}
                                    </span>
                                  </p>
                                  <div className="flex items-center gap-2">
                                    <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                                      {formatDateTimeId(msg.createdAt)}
                                    </span>
                                    {canReply && (
                                      <button
                                        type="button"
                                        onClick={() => handleStartReplyToMessage(thread.id, msg)}
                                        className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:text-blue-900 hover:underline cursor-pointer"
                                      >
                                        <CornerDownRight className="h-3 w-3" aria-hidden="true" />
                                        <span>Balas</span>
                                      </button>
                                    )}
                                  </div>
                                </div>

                                {msg.replyToAuthorName && (
                                  <div className="mt-1.5 rounded-lg bg-slate-100/90 px-2.5 py-1.5 text-[11px] text-slate-600">
                                    <span className="font-semibold text-slate-700">
                                      Membalas {msg.replyToAuthorName}
                                    </span>
                                    {msg.replyToSnippet && (
                                      <span className="text-slate-500"> · “{msg.replyToSnippet}”</span>
                                    )}
                                  </div>
                                )}

                                <p className="mt-1 text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                                  {msg.content}
                                </p>
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {/* Form Kirim Jawaban / Tanggapan Teks */}
                  {canReply ? (
                    <form
                      onSubmit={(e) => handleReplySubmit(e, thread.id)}
                      className="pt-2 space-y-2"
                      noValidate
                    >
                      {activeTarget && (
                        <div className="flex items-center justify-between gap-2 rounded-lg bg-blue-50 border border-blue-200/80 px-3 py-1.5 text-xs text-blue-900">
                          <span className="truncate">
                            Membalas <strong>{activeTarget.authorName}</strong>: “{activeTarget.snippet}”
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setReplyTargets((prev) => ({ ...prev, [thread.id]: null }))
                            }
                            aria-label="Batalkan balasan ke pesan"
                            className="p-0.5 text-blue-700 hover:text-blue-950 cursor-pointer shrink-0"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      )}

                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          aria-label={
                            mode === 'teacher'
                              ? `Tanggapan guru untuk pertanyaan ${thread.question.slice(0, 24)}`
                              : `Jawaban teks siswa untuk pertanyaan ${thread.question.slice(0, 24)}`
                          }
                          value={replyDrafts[thread.id] ?? ''}
                          onChange={(e) => {
                            setReplyDrafts((prev) => ({ ...prev, [thread.id]: e.target.value }));
                            if (replyErrors[thread.id]) {
                              setReplyErrors((prev) => ({ ...prev, [thread.id]: '' }));
                            }
                          }}
                          placeholder={
                            activeTarget
                              ? `Tulis balasan teks untuk ${activeTarget.authorName}...`
                              : mode === 'teacher'
                                ? 'Tulis tanggapan atau penguatan materi...'
                                : 'Tulis jawaban atau tanggapanmu di sini...'
                          }
                          className="flex-1 min-w-0 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                        />
                        <button
                          type="submit"
                          className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-sm font-medium text-white transition-colors cursor-pointer whitespace-nowrap ${
                            mode === 'teacher'
                              ? 'bg-slate-900 hover:bg-slate-800'
                              : 'bg-[#1D4ED8] hover:bg-[#1E40AF]'
                          }`}
                        >
                          <Send className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {activeTarget
                              ? 'Kirim Balasan'
                              : mode === 'teacher'
                                ? 'Balas'
                                : 'Kirim Jawaban'}
                          </span>
                        </button>
                      </div>
                      {replyErrors[thread.id] && (
                        <p role="alert" className="text-xs text-rose-700">
                          {replyErrors[thread.id]}
                        </p>
                      )}
                    </form>
                  ) : (
                    <p className="pt-1 text-xs text-slate-500">
                      Sesi diskusi teks ini telah ditutup oleh guru sehingga tidak menerima jawaban baru.
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Lightbox perbesar gambar pemantik */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pratinjau penuh gambar pemantik"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="relative max-w-3xl w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              aria-label="Tutup pratinjau gambar"
              className="absolute -top-11 right-0 inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/25 cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span>Tutup</span>
            </button>
            <img
              src={lightboxImage}
              alt="Gambar pemantik diskusi ukuran penuh"
              referrerPolicy="no-referrer"
              className="max-h-[80vh] w-full rounded-2xl object-contain bg-slate-900"
            />
          </div>
        </div>
      )}
    </div>
  );
}
