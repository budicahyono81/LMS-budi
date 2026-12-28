import { useRef, useState, type FormEvent } from 'react';
import { Copy, ExternalLink, ImagePlus, Plus, Save, Trash2, Video, X } from 'lucide-react';
import type { MaterialItem, Meeting } from '../../types/lms';
import { compressImageFileToDataUrl } from '../../utils/imageUtils';
import {
  createId,
  getMeetingMaterials,
  getMeetingMinQuizScore,
  getQuestionType,
  isQuizQuestionComplete,
  normalizeCorrectIndices,
  validateHttpsUrl,
  validatePromptImageUrl,
  validateQuizImageUrl,
} from '../../utils/lmsLogic';
import { LinkBadge } from '../LinkBadge';
import { QuizEditorPanel } from './QuizEditorPanel';

interface MeetingEditorFormProps {
  meeting: Meeting;
  defaultMinQuizScore: number;
  onSave: (updated: Meeting) => void;
  onRequestCopy?: (meeting: Meeting) => void;
  onRequestDelete?: (meeting: Meeting) => void;
  onError: (msg: string) => void;
}

export function MeetingEditorForm({
  meeting,
  defaultMinQuizScore,
  onSave,
  onRequestCopy,
  onRequestDelete,
  onError,
}: MeetingEditorFormProps) {
  const [draft, setDraft] = useState<Meeting>(() => structuredClone(meeting));
  const [materials, setMaterials] = useState<MaterialItem[]>(() => {
    const existing = getMeetingMaterials(meeting);
    return existing.length > 0
      ? existing
      : [{ id: createId('mat'), title: '', description: '', url: '' }];
  });
  const [minQuizScore, setMinQuizScore] = useState<string>(() =>
    String(getMeetingMinQuizScore(meeting, defaultMinQuizScore))
  );
  const [quizQuestions, setQuizQuestions] = useState(() =>
    meeting.quiz.questions.length > 0 ? structuredClone(meeting.quiz.questions) : []
  );
  const [discImgPreviewFailed, setDiscImgPreviewFailed] = useState(false);
  const [discUploading, setDiscUploading] = useState(false);
  const discImageInputRef = useRef<HTMLInputElement | null>(null);
  const [onlineMeet, setOnlineMeet] = useState(() => ({
    url: meeting.onlineMeet?.url ?? meeting.discussion.meetUrl ?? '',
    scheduleText: meeting.onlineMeet?.scheduleText ?? '',
    note: meeting.onlineMeet?.note ?? '',
  }));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const handleUploadDiscImage = async (file: File) => {
    setDiscUploading(true);
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      setDraft((prev) => ({
        ...prev,
        discussion: { ...prev.discussion, promptImageUrl: dataUrl },
      }));
      setDiscImgPreviewFailed(false);
      setFieldErrors((p) => ({ ...p, discImageUrl: '' }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memproses gambar pemantik.';
      setFieldErrors((p) => ({ ...p, discImageUrl: msg }));
      onError(msg);
    } finally {
      setDiscUploading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const errors: Record<string, string> = {};

    if (!draft.title.trim()) {
      errors.title = 'Judul pertemuan wajib diisi.';
    }

    const normalizedMaterials: MaterialItem[] = [];
    materials.forEach((item, idx) => {
      const urlCheck = validateHttpsUrl(item.url, { required: true });
      if (!urlCheck.valid) {
        errors[`materialUrl-${item.id}`] = urlCheck.error ?? `URL materi ke-${idx + 1} tidak valid.`;
      }
      normalizedMaterials.push({
        id: item.id,
        title: item.title.trim() || `Materi ${idx + 1}`,
        description: item.description.trim(),
        url: urlCheck.normalized,
      });
    });

    const parsedMinScore = Number(minQuizScore);
    if (
      minQuizScore.trim() === '' ||
      Number.isNaN(parsedMinScore) ||
      parsedMinScore < 0 ||
      parsedMinScore > 100
    ) {
      errors.minQuizScore = 'Nilai minimal remidi wajib antara 0 hingga 100.';
    }

    const taskUrlCheck = validateHttpsUrl(draft.assignment.questionUrl, { required: false });
    if (!taskUrlCheck.valid) {
      errors.questionUrl = taskUrlCheck.error ?? 'URL soal tidak valid.';
    }

    let validatedQuestions = quizQuestions;
    if (draft.quiz.mode === 'link') {
      const quizUrlCheck = validateHttpsUrl(draft.quiz.externalUrl, { required: true });
      if (!quizUrlCheck.valid) {
        errors.quizUrl = quizUrlCheck.error ?? 'URL kuis tidak valid.';
      }
    } else {
      if (quizQuestions.length === 0) {
        errors.quizQuestions = 'Tambahkan minimal 1 soal (manual atau impor Excel/Word).';
      } else {
        const badIdx = quizQuestions.findIndex((q) => !isQuizQuestionComplete(q));
        if (badIdx >= 0) {
          errors.quizQuestions = `Soal ke-${badIdx + 1} belum lengkap atau gambar tidak valid. Pastikan pertanyaan, seluruh opsi, dan minimal satu kunci jawaban sudah dipilih.`;
        } else {
          validatedQuestions = quizQuestions.map((q) => {
            const imgCheck = validateQuizImageUrl(q.imageUrl ?? '');
            const qType = getQuestionType(q);
            const trimmedOpts = q.options.map((opt) => opt.trim());
            const base = {
              ...q,
              type: qType,
              question: q.question.trim(),
              ...(imgCheck.normalized ? { imageUrl: imgCheck.normalized } : { imageUrl: undefined }),
              options: qType === 'true_false' ? trimmedOpts.slice(0, 2) : trimmedOpts,
            };
            if (qType === 'multiple') {
              const keys = normalizeCorrectIndices({ ...base, options: base.options });
              return {
                ...base,
                correctIndex: keys[0] ?? 0,
                correctIndices: keys,
              };
            }
            return {
              ...base,
              correctIndices: undefined,
            };
          });
        }
      }
    }

    if (!draft.discussion.topic.trim()) {
      errors.discTopic = 'Tuliskan pertanyaan pemantik diskusi teks untuk siswa.';
    }

    const discImageCheck = validatePromptImageUrl(draft.discussion.promptImageUrl ?? '');
    if (!discImageCheck.valid) {
      errors.discImageUrl = discImageCheck.error ?? 'Gambar pemantik tidak valid.';
    }

    const discRefUrlCheck = validateHttpsUrl(draft.discussion.referenceUrl ?? '', {
      required: false,
    });
    if (!discRefUrlCheck.valid) {
      errors.discRefUrl =
        discRefUrlCheck.error ?? 'URL diskusi teks harus menggunakan format https:// yang valid.';
    }

    const meetUrlCheck = validateHttpsUrl(onlineMeet.url, { required: false });
    if (!meetUrlCheck.valid) {
      errors.onlineMeetUrl =
        meetUrlCheck.error ?? 'URL Google Meet harus menggunakan format https:// yang valid.';
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      onError('Periksa kembali kolom wajib atau tautan yang ditandai merah.');
      return;
    }

    const primaryMaterial = normalizedMaterials[0];
    onSave({
      ...draft,
      title: draft.title.trim(),
      summary: draft.summary.trim(),
      material: {
        title: primaryMaterial.title,
        description: primaryMaterial.description,
        url: primaryMaterial.url,
      },
      materials: normalizedMaterials,
      assignment: {
        ...draft.assignment,
        title: draft.assignment.title.trim() || 'Tugas Pertemuan',
        instructions: draft.assignment.instructions.trim(),
        questionUrl: taskUrlCheck.normalized,
      },
      quiz: {
        ...draft.quiz,
        title: draft.quiz.title.trim() || 'Kuis Evaluasi',
        minQuizScore: Math.round(parsedMinScore),
        externalUrl: draft.quiz.mode === 'link' ? validateHttpsUrl(draft.quiz.externalUrl).normalized : '',
        questions: draft.quiz.mode === 'json' ? validatedQuestions : draft.quiz.questions,
      },
      discussion: {
        topic: draft.discussion.topic.trim(),
        scheduleText: draft.discussion.scheduleText.trim(),
        promptImageUrl: discImageCheck.normalized || undefined,
        referenceUrl: discRefUrlCheck.normalized || undefined,
        meetUrl: meetUrlCheck.normalized || undefined,
      },
      onlineMeet: {
        url: meetUrlCheck.normalized,
        scheduleText: onlineMeet.scheduleText.trim(),
        note: onlineMeet.note.trim(),
      },
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      {/* Informasi Utama Pertemuan */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Informasi Pertemuan {draft.orderNumber}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Mode Link-Only (tanpa unggah berkas mentah)
            </p>
          </div>
          {(onRequestCopy || onRequestDelete) && (
            <div className="flex flex-wrap items-center gap-2">
              {onRequestCopy && (
                <button
                  type="button"
                  onClick={() => onRequestCopy(meeting)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100 hover:border-blue-300 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Salin Pertemuan</span>
                </button>
              )}
              {onRequestDelete && (
                <button
                  type="button"
                  onClick={() => onRequestDelete(meeting)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 hover:border-rose-300 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Hapus Pertemuan</span>
                </button>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label htmlFor="mtg-title" className="block text-xs font-medium text-slate-700 mb-1">
              Judul Pertemuan
            </label>
            <input
              id="mtg-title"
              type="text"
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
            />
            {fieldErrors.title && <p className="mt-1 text-xs text-red-700">{fieldErrors.title}</p>}
          </div>
          <div>
            <label htmlFor="mtg-date" className="block text-xs font-medium text-slate-700 mb-1">
              Tanggal Terjadwal
            </label>
            <input
              id="mtg-date"
              type="date"
              value={draft.scheduledDate}
              onChange={(e) => setDraft({ ...draft, scheduledDate: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-teal-700 focus:outline-none"
            />
          </div>
          <div className="sm:col-span-3">
            <label htmlFor="mtg-summary" className="block text-xs font-medium text-slate-700 mb-1">
              Ringkasan Tujuan Pembelajaran
            </label>
            <textarea
              id="mtg-summary"
              rows={2}
              value={draft.summary}
              onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* 1. Presensi */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-4">
          <h3 className="text-sm font-semibold text-slate-900">1. Presensi Kehadiran</h3>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.attendance.isOpen}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  attendance: { ...draft.attendance, isOpen: e.target.checked },
                })
              }
              className="h-4 w-4 rounded border-slate-300 accent-teal-700"
            />
            <span>{draft.attendance.isOpen ? 'Presensi Dibuka' : 'Presensi Ditutup'}</span>
          </label>
        </div>
        <div>
          <label htmlFor="att-note" className="block text-xs font-medium text-slate-600 mb-1">
            Catatan Jadwal Presensi
          </label>
          <input
            id="att-note"
            type="text"
            value={draft.attendance.note}
            onChange={(e) =>
              setDraft({
                ...draft,
                attendance: { ...draft.attendance, note: e.target.value },
              })
            }
            placeholder="Contoh: Dibuka pukul 07.00 – 15.00 WIB"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
          />
        </div>
      </section>

      {/* 2. Materi (Multi Link) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              2. Materi Pembelajaran ({materials.length} tautan)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Tambahkan lebih dari satu tautan untuk materi utama maupun pengayaan tambahan.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              setMaterials((prev) => [
                ...prev,
                { id: createId('mat'), title: '', description: '', url: '' },
              ])
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-teal-700 px-3 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-50 cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Tambah Link Materi</span>
          </button>
        </div>

        <div className="divide-y divide-slate-200">
          {materials.map((item, idx) => {
            const errKey = `materialUrl-${item.id}`;
            return (
              <div key={item.id} className="py-4 first:pt-1 last:pb-1 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="text-xs font-semibold text-slate-700">
                      Materi {idx + 1}
                    </span>
                    <LinkBadge url={item.url} showHost />
                  </div>
                  {materials.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setMaterials((prev) => prev.filter((m) => m.id !== item.id))
                      }
                      aria-label={`Hapus materi ${idx + 1}`}
                      className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:underline cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Hapus</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor={`mat-title-${item.id}`}
                      className="block text-xs font-medium text-slate-600 mb-1"
                    >
                      Judul Materi {idx + 1}
                    </label>
                    <input
                      id={`mat-title-${item.id}`}
                      type="text"
                      value={item.title}
                      onChange={(e) =>
                        setMaterials((prev) =>
                          prev.map((m) =>
                            m.id === item.id ? { ...m, title: e.target.value } : m
                          )
                        )
                      }
                      placeholder={idx === 0 ? 'Video / Slide Utama' : 'Materi Tambahan / Pengayaan'}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`mat-url-${item.id}`}
                      className="block text-xs font-medium text-slate-600 mb-1"
                    >
                      URL Materi {idx + 1} (wajib https://)
                    </label>
                    <div className="flex gap-2">
                      <input
                        id={`mat-url-${item.id}`}
                        type="url"
                        value={item.url}
                        onChange={(e) => {
                          setMaterials((prev) =>
                            prev.map((m) =>
                              m.id === item.id ? { ...m, url: e.target.value } : m
                            )
                          );
                          setFieldErrors((p) => ({ ...p, [errKey]: '' }));
                        }}
                        placeholder="https://drive.google.com/..."
                        className="flex-1 min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono focus:border-teal-700 focus:outline-none"
                      />
                      {validateHttpsUrl(item.url).valid && (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Buka pratinjau tautan materi ${idx + 1}`}
                          className="inline-flex items-center justify-center rounded-lg border border-slate-300 px-3 text-slate-700 hover:bg-slate-50 shrink-0"
                        >
                          <ExternalLink className="h-4 w-4" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                    {fieldErrors[errKey] && (
                      <p className="mt-1 text-xs text-red-700">{fieldErrors[errKey]}</p>
                    )}
                  </div>
                  <div className="sm:col-span-2">
                    <label
                      htmlFor={`mat-desc-${item.id}`}
                      className="block text-xs font-medium text-slate-600 mb-1"
                    >
                      Deskripsi Singkat (Opsional)
                    </label>
                    <input
                      id={`mat-desc-${item.id}`}
                      type="text"
                      value={item.description}
                      onChange={(e) =>
                        setMaterials((prev) =>
                          prev.map((m) =>
                            m.id === item.id ? { ...m, description: e.target.value } : m
                          )
                        )
                      }
                      placeholder="Penjelasan ringkas isi tautan materi..."
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. Tugas */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">3. Tugas (Pengumpulan URL)</h3>
          {draft.assignment.questionUrl && <LinkBadge url={draft.assignment.questionUrl} />}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label htmlFor="task-title" className="block text-xs font-medium text-slate-600 mb-1">
              Judul Tugas
            </label>
            <input
              id="task-title"
              type="text"
              value={draft.assignment.title}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  assignment: { ...draft.assignment, title: e.target.value },
                })
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="task-due" className="block text-xs font-medium text-slate-600 mb-1">
              Batas Pengumpulan
            </label>
            <input
              id="task-due"
              type="date"
              value={draft.assignment.dueDate}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  assignment: { ...draft.assignment, dueDate: e.target.value },
                })
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-teal-700 focus:outline-none"
            />
          </div>
          <div className="sm:col-span-3">
            <label htmlFor="task-inst" className="block text-xs font-medium text-slate-600 mb-1">
              Instruksi Tugas
            </label>
            <textarea
              id="task-inst"
              rows={2}
              value={draft.assignment.instructions}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  assignment: { ...draft.assignment, instructions: e.target.value },
                })
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
            />
          </div>
          <div className="sm:col-span-3">
            <label htmlFor="task-url" className="block text-xs font-medium text-slate-600 mb-1">
              URL Soal Eksternal (Opsional, harus https://)
            </label>
            <input
              id="task-url"
              type="url"
              value={draft.assignment.questionUrl}
              onChange={(e) => {
                setDraft({
                  ...draft,
                  assignment: { ...draft.assignment, questionUrl: e.target.value },
                });
                setFieldErrors((p) => ({ ...p, questionUrl: '' }));
              }}
              placeholder="https://docs.google.com/document/d/..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono focus:border-teal-700 focus:outline-none"
            />
            {fieldErrors.questionUrl && (
              <p className="mt-1 text-xs text-red-700">{fieldErrors.questionUrl}</p>
            )}
          </div>
        </div>
      </section>

      {/* 4. Kuis */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-900">4. Kuis Evaluasi</h3>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() =>
                setDraft({ ...draft, quiz: { ...draft.quiz, mode: 'link' } })
              }
              className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                draft.quiz.mode === 'link'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Tautan Eksternal
            </button>
            <button
              type="button"
              onClick={() =>
                setDraft({ ...draft, quiz: { ...draft.quiz, mode: 'json' } })
              }
              className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                draft.quiz.mode === 'json'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Soal Langsung (Manual / Excel / Word)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label htmlFor="quiz-title" className="block text-xs font-medium text-slate-600 mb-1">
              Judul Kuis
            </label>
            <input
              id="quiz-title"
              type="text"
              value={draft.quiz.title}
              onChange={(e) =>
                setDraft({ ...draft, quiz: { ...draft.quiz, title: e.target.value } })
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="quiz-min-score" className="block text-xs font-medium text-slate-600 mb-1">
              Nilai Minimal Remidi (KKM)
            </label>
            <input
              id="quiz-min-score"
              type="number"
              min={0}
              max={100}
              value={minQuizScore}
              onChange={(e) => {
                setMinQuizScore(e.target.value);
                setFieldErrors((p) => ({ ...p, minQuizScore: '' }));
              }}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums focus:border-teal-700 focus:outline-none"
            />
            {fieldErrors.minQuizScore && (
              <p className="mt-1 text-xs text-red-700">{fieldErrors.minQuizScore}</p>
            )}
          </div>
        </div>

        {draft.quiz.mode === 'link' ? (
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="quiz-url" className="text-xs font-medium text-slate-600">
                URL Kuis (Google Forms / Quizizz / Wordwall)
              </label>
              <LinkBadge url={draft.quiz.externalUrl} />
            </div>
            <input
              id="quiz-url"
              type="url"
              value={draft.quiz.externalUrl}
              onChange={(e) => {
                setDraft({ ...draft, quiz: { ...draft.quiz, externalUrl: e.target.value } });
                setFieldErrors((p) => ({ ...p, quizUrl: '' }));
              }}
              placeholder="https://quizizz.com/join atau https://docs.google.com/forms/..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono focus:border-teal-700 focus:outline-none"
            />
            {fieldErrors.quizUrl && (
              <p className="mt-1 text-xs text-red-700">{fieldErrors.quizUrl}</p>
            )}
          </div>
        ) : (
          <QuizEditorPanel
            questions={quizQuestions}
            onChange={(next) => {
              setQuizQuestions(next);
              setFieldErrors((p) => ({ ...p, quizQuestions: '' }));
            }}
            errorMessage={fieldErrors.quizQuestions}
          />
        )}
      </section>

      {/* 5. Diskusi Teks (Pertanyaan Pemantik) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              5. Diskusi Teks (Pertanyaan Pemantik)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Siswa berdiskusi langsung secara tertulis (tanpa meeting online) dan dapat saling membalas jawaban teman.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label htmlFor="disc-topic" className="block text-xs font-medium text-slate-600 mb-1">
              Pertanyaan Pemantik (Tulisan)
            </label>
            <textarea
              id="disc-topic"
              rows={3}
              value={draft.discussion.topic}
              onChange={(e) => {
                setDraft({
                  ...draft,
                  discussion: { ...draft.discussion, topic: e.target.value },
                });
                setFieldErrors((p) => ({ ...p, discTopic: '' }));
              }}
              placeholder="Contoh: Mengapa sel tumbuhan bisa berdiri kokoh tanpa tulang? Berikan alasanmu lalu tanggapi minimal 1 jawaban teman."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
            {fieldErrors.discTopic && (
              <p className="mt-1 text-xs text-red-700">{fieldErrors.discTopic}</p>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label htmlFor="disc-ref-url" className="text-xs font-medium text-slate-600">
                URL Diskusi Teks (Video / Artikel · Opsional)
              </label>
              <LinkBadge url={draft.discussion.referenceUrl ?? ''} />
            </div>
            <div className="flex gap-2">
              <input
                id="disc-ref-url"
                type="url"
                value={draft.discussion.referenceUrl ?? ''}
                onChange={(e) => {
                  setDraft({
                    ...draft,
                    discussion: { ...draft.discussion, referenceUrl: e.target.value },
                  });
                  setFieldErrors((p) => ({ ...p, discRefUrl: '' }));
                }}
                placeholder="https://youtube.com/... atau https://artikel-belajar..."
                className="flex-1 min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono focus:border-blue-600 focus:outline-none"
              />
              {draft.discussion.referenceUrl?.trim() &&
                validateHttpsUrl(draft.discussion.referenceUrl).valid && (
                  <a
                    href={draft.discussion.referenceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Buka pratinjau tautan bahan diskusi"
                    className="inline-flex items-center justify-center rounded-lg border border-slate-300 px-3 text-slate-700 hover:bg-slate-50 shrink-0"
                  >
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  </a>
                )}
            </div>
            {fieldErrors.discRefUrl && (
              <p className="mt-1 text-xs text-red-700">{fieldErrors.discRefUrl}</p>
            )}
          </div>

          <div>
            <label htmlFor="disc-sched" className="block text-xs font-medium text-slate-600 mb-1">
              Catatan / Batas Waktu Diskusi
            </label>
            <input
              id="disc-sched"
              type="text"
              value={draft.discussion.scheduleText}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  discussion: { ...draft.discussion, scheduleText: e.target.value },
                })
              }
              placeholder="Contoh: Diskusi teks dibuka sampai Jumat, 16.00 WIB"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2 space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                ref={discImageInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void handleUploadDiscImage(file);
                }}
              />
              <button
                type="button"
                disabled={discUploading}
                onClick={() => discImageInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
              >
                <ImagePlus className="h-3.5 w-3.5 text-blue-700" aria-hidden="true" />
                <span>
                  {discUploading
                    ? 'Memproses gambar...'
                    : draft.discussion.promptImageUrl?.trim()
                      ? 'Ganti Gambar Pemantik'
                      : 'Unggah Gambar'}
                </span>
              </button>
              <span className="text-[11px] text-slate-500">
                Opsional · PNG/JPG/WEBP/GIF (maks. 5 MB, otomatis dikompres)
              </span>
            </div>

            {fieldErrors.discImageUrl && (
              <p className="text-xs text-red-700">{fieldErrors.discImageUrl}</p>
            )}

            {draft.discussion.promptImageUrl?.trim() &&
              validatePromptImageUrl(draft.discussion.promptImageUrl).valid &&
              !discImgPreviewFailed && (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={validatePromptImageUrl(draft.discussion.promptImageUrl).normalized}
                      alt="Pratinjau gambar pemantik diskusi"
                      referrerPolicy="no-referrer"
                      onError={() => setDiscImgPreviewFailed(true)}
                      className="h-14 w-24 rounded object-cover border border-slate-200 shrink-0"
                    />
                    <p className="text-xs text-slate-600">
                      Gambar pemantik akan tampil di atas kolom jawaban siswa.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDraft((prev) => ({
                        ...prev,
                        discussion: { ...prev.discussion, promptImageUrl: '' },
                      }));
                      setDiscImgPreviewFailed(false);
                      setFieldErrors((p) => ({ ...p, discImageUrl: '' }));
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer shrink-0"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Hapus</span>
                  </button>
                </div>
              )}
          </div>
        </div>
      </section>

      {/* 6. Pertemuan Online (Google Meet · Opsional) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-700 shrink-0 mt-0.5">
              <Video className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                6. Pertemuan Online (Google Meet · Opsional)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Tambahkan tautan Google Meet jika siswa menginginkan pertemuan secara online. Tidak mengunci akses ke pertemuan berikutnya.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
            Opsional
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <div className="flex items-center justify-between gap-2 mb-1">
              <label htmlFor="online-meet-url" className="text-xs font-medium text-slate-600">
                URL Google Meet (opsional · https://)
              </label>
              <LinkBadge url={onlineMeet.url} />
            </div>
            <div className="flex gap-2">
              <input
                id="online-meet-url"
                type="url"
                value={onlineMeet.url}
                onChange={(e) => {
                  setOnlineMeet((prev) => ({ ...prev, url: e.target.value }));
                  setFieldErrors((p) => ({ ...p, onlineMeetUrl: '' }));
                }}
                placeholder="https://meet.google.com/xxx-xxxx-xxx"
                className="flex-1 min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono focus:border-blue-600 focus:outline-none"
              />
              {onlineMeet.url.trim() && validateHttpsUrl(onlineMeet.url).valid && (
                <a
                  href={onlineMeet.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Buka pratinjau tautan Google Meet"
                  className="inline-flex items-center justify-center rounded-lg border border-slate-300 px-3 text-slate-700 hover:bg-slate-50 shrink-0"
                >
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                </a>
              )}
            </div>
            {fieldErrors.onlineMeetUrl && (
              <p className="mt-1 text-xs text-red-700">{fieldErrors.onlineMeetUrl}</p>
            )}
          </div>

          <div>
            <label htmlFor="online-meet-schedule" className="block text-xs font-medium text-slate-600 mb-1">
              Jadwal / Waktu Online
            </label>
            <input
              id="online-meet-schedule"
              type="text"
              value={onlineMeet.scheduleText}
              onChange={(e) =>
                setOnlineMeet((prev) => ({ ...prev, scheduleText: e.target.value }))
              }
              placeholder="Contoh: Kamis, 15.00 – 15.40 WIB"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="online-meet-note" className="block text-xs font-medium text-slate-600 mb-1">
              Catatan Tambahan
            </label>
            <input
              id="online-meet-note"
              type="text"
              value={onlineMeet.note}
              onChange={(e) =>
                setOnlineMeet((prev) => ({ ...prev, note: e.target.value }))
              }
              placeholder="Contoh: Opsional bagi siswa yang butuh bimbingan langsung"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>
      </section>

      <div className="flex justify-end">
        <button
          type="submit"
          className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#1E40AF] transition-colors cursor-pointer"
        >
          <Save className="h-4 w-4" aria-hidden="true" />
          <span>Simpan Perubahan Pertemuan</span>
        </button>
      </div>
    </form>
  );
}
