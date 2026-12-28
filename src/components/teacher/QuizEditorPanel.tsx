import { useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  ImagePlus,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { QuizQuestion, QuizQuestionType } from '../../types/lms';
import { compressImageFileToDataUrl } from '../../utils/imageUtils';
import {
  QUESTION_TYPE_LABELS,
  buildQuizExcelTemplateCsv,
  buildQuizWordSampleText,
  createId,
  getQuestionType,
  normalizeCorrectIndices,
  parseQuizFromSpreadsheetRows,
  parseQuizFromSpreadsheetText,
  parseQuizFromWordText,
  parseQuizQuestionsJson,
  triggerCsvDownload,
  validateQuizImageUrl,
  type QuizImportResult,
} from '../../utils/lmsLogic';

interface QuizEditorPanelProps {
  questions: QuizQuestion[];
  onChange: (next: QuizQuestion[]) => void;
  errorMessage?: string;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

export function QuizEditorPanel({
  questions,
  onChange,
  errorMessage,
}: QuizEditorPanelProps) {
  const [subTab, setSubTab] = useState<'manual' | 'import' | 'json'>('manual');
  const [importSource, setImportSource] = useState<'excel' | 'word'>('excel');
  const [pasteText, setPasteText] = useState('');
  const [importResult, setImportResult] = useState<QuizImportResult | null>(null);
  const [importNotice, setImportNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [isParsingFile, setIsParsingFile] = useState(false);

  const [jsonDraft, setJsonDraft] = useState(() => JSON.stringify(questions, null, 2));
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [imageErrors, setImageErrors] = useState<Record<string, string>>({});

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleUploadQuestionImage = async (
    qIdx: number,
    questionId: string,
    event: ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      setImageErrors((prev) => ({ ...prev, [questionId]: '' }));
      handleUpdateQuestion(qIdx, (prev) => ({ ...prev, imageUrl: dataUrl }));
    } catch (err) {
      setImageErrors((prev) => ({
        ...prev,
        [questionId]:
          err instanceof Error ? err.message : 'Gagal memproses gambar soal.',
      }));
    }
  };

  const syncJsonFromQuestions = (next: QuizQuestion[]) => {
    setJsonDraft(JSON.stringify(next, null, 2));
    setJsonError(null);
  };

  const createEmptyQuestion = (type: QuizQuestionType): QuizQuestion => {
    if (type === 'true_false') {
      return {
        id: createId('q'),
        type: 'true_false',
        question: '',
        options: ['Benar', 'Salah'],
        correctIndex: 0,
      };
    }
    if (type === 'multiple') {
      return {
        id: createId('q'),
        type: 'multiple',
        question: '',
        options: ['', '', '', ''],
        correctIndex: 0,
        correctIndices: [0],
      };
    }
    return {
      id: createId('q'),
      type: 'single',
      question: '',
      options: ['', '', '', ''],
      correctIndex: 0,
    };
  };

  const handleAddQuestion = (type: QuizQuestionType = 'single') => {
    const next: QuizQuestion[] = [...questions, createEmptyQuestion(type)];
    onChange(next);
    syncJsonFromQuestions(next);
  };

  const handleChangeQuestionType = (qIdx: number, nextType: QuizQuestionType) => {
    handleUpdateQuestion(qIdx, (prev) => {
      const currentType = getQuestionType(prev);
      if (currentType === nextType) return prev;

      if (nextType === 'true_false') {
        return {
          ...prev,
          type: 'true_false',
          options: ['Benar', 'Salah'],
          correctIndex: prev.correctIndex === 1 ? 1 : 0,
          correctIndices: undefined,
        };
      }

      const preservedOptions =
        currentType === 'true_false'
          ? ['', '', '', '']
          : [0, 1, 2, 3].map((idx) => prev.options[idx] ?? '');

      if (nextType === 'multiple') {
        const existingKeys =
          prev.correctIndices && prev.correctIndices.length > 0
            ? prev.correctIndices.filter((n) => n >= 0 && n <= 3)
            : [prev.correctIndex >= 0 && prev.correctIndex <= 3 ? prev.correctIndex : 0];
        const sortedKeys = Array.from(new Set(existingKeys)).sort((a, b) => a - b);
        return {
          ...prev,
          type: 'multiple',
          options: preservedOptions,
          correctIndex: sortedKeys[0] ?? 0,
          correctIndices: sortedKeys.length > 0 ? sortedKeys : [0],
        };
      }

      const singleKey =
        prev.correctIndices?.[0] !== undefined && prev.correctIndices[0] <= 3
          ? prev.correctIndices[0]
          : prev.correctIndex >= 0 && prev.correctIndex <= 3
            ? prev.correctIndex
            : 0;
      return {
        ...prev,
        type: 'single',
        options: preservedOptions,
        correctIndex: singleKey,
        correctIndices: undefined,
      };
    });
  };

  const handleUpdateQuestion = (
    idx: number,
    updater: (prev: QuizQuestion) => QuizQuestion
  ) => {
    const next = questions.map((q, i) => (i === idx ? updater(q) : q));
    onChange(next);
    syncJsonFromQuestions(next);
  };

  const handleRemoveQuestion = (idx: number) => {
    const next = questions.filter((_, i) => i !== idx);
    onChange(next);
    syncJsonFromQuestions(next);
  };

  const handleParsePaste = (raw: string, source: 'excel' | 'word') => {
    setPasteText(raw);
    setImportNotice(null);
    if (!raw.trim()) {
      setImportResult(null);
      return;
    }
    const parsed =
      source === 'excel'
        ? parseQuizFromSpreadsheetText(raw)
        : parseQuizFromWordText(raw);
    setImportResult(parsed);
  };

  const handleDownloadExcelTemplate = () => {
    triggerCsvDownload('template-soal-kuis-lms.csv', buildQuizExcelTemplateCsv());
    setImportNotice({
      type: 'success',
      text: 'Template Excel (.csv) berhasil diunduh. Isi kolom Pertanyaan, Opsi A-D, dan Kunci.',
    });
  };

  const handleLoadSample = () => {
    if (importSource === 'excel') {
      const sample = [
        'Pertanyaan\tOpsi A\tOpsi B\tOpsi C\tOpsi D\tKunci',
        'Unit terkecil penyusun makhluk hidup adalah...\tSel\tJaringan\tOrgan\tSistem organ\tA',
        'Organel tempat berlangsungnya fotosintesis adalah...\tMitokondria\tRibosom\tKloroplas\tVakuola\tC',
      ].join('\n');
      handleParsePaste(sample, 'excel');
    } else {
      handleParsePaste(buildQuizWordSampleText(), 'word');
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    setImportNotice(null);
    setIsParsingFile(true);

    try {
      if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') {
        setImportSource('excel');
        const buffer = await file.arrayBuffer();
        const XLSX = await import('xlsx');
        const workbook = XLSX.read(buffer, { type: 'array' });
        const firstSheetName = workbook.SheetNames[0];
        if (!firstSheetName) {
          throw new Error('Berkas Excel tidak memiliki lembar kerja.');
        }
        const sheet = workbook.Sheets[firstSheetName];
        const rows = XLSX.utils.sheet_to_json<Array<unknown>>(sheet, {
          header: 1,
          defval: '',
        });
        const parsed = parseQuizFromSpreadsheetRows(rows);
        setImportResult(parsed);
        setImportNotice({
          type: parsed.validCount > 0 ? 'success' : 'error',
          text:
            parsed.validCount > 0
              ? `Berhasil membaca ${parsed.validCount} soal valid dari "${file.name}"${parsed.errorCount > 0 ? ` (${parsed.errorCount} baris perlu diperbaiki).` : '.'}`
              : `Tidak ditemukan soal valid di "${file.name}". Pastikan kolom: Pertanyaan | Opsi A | Opsi B | Opsi C | Opsi D | Kunci.`,
        });
      } else if (ext === 'docx') {
        setImportSource('word');
        const buffer = await file.arrayBuffer();
        const mammoth = await import('mammoth');
        const { value } = await mammoth.extractRawText({ arrayBuffer: buffer });
        setPasteText(value);
        const parsed = parseQuizFromWordText(value);
        setImportResult(parsed);
        setImportNotice({
          type: parsed.validCount > 0 ? 'success' : 'error',
          text:
            parsed.validCount > 0
              ? `Berhasil membaca ${parsed.validCount} soal valid dari "${file.name}"${parsed.errorCount > 0 ? ` (${parsed.errorCount} blok perlu diperbaiki).` : '.'}`
              : `Tidak ditemukan pola soal valid di "${file.name}". Gunakan nomor soal, opsi A–D, dan baris "Kunci: A/B/C/D" atau tanda *.`,
        });
      } else if (ext === 'txt') {
        const text = await file.text();
        setPasteText(text);
        const parsed =
          importSource === 'excel'
            ? parseQuizFromSpreadsheetText(text)
            : parseQuizFromWordText(text);
        setImportResult(parsed);
      } else {
        setImportNotice({
          type: 'error',
          text: 'Format tidak didukung. Gunakan berkas Excel (.xlsx, .xls, .csv) atau Word (.docx).',
        });
      }
    } catch (err) {
      setImportNotice({
        type: 'error',
        text:
          err instanceof Error
            ? `Gagal membaca berkas: ${err.message}`
            : 'Gagal membaca berkas. Coba copy-paste teks soal langsung ke kotak di bawah.',
      });
    } finally {
      setIsParsingFile(false);
    }
  };

  const applyImportedQuestions = (mode: 'append' | 'replace') => {
    if (!importResult || importResult.validCount === 0) return;
    const freshQuestions = importResult.validQuestions.map((q) => ({
      ...q,
      id: createId('q'),
    }));
    const next = mode === 'replace' ? freshQuestions : [...questions, ...freshQuestions];
    onChange(next);
    syncJsonFromQuestions(next);
    setImportNotice({
      type: 'success',
      text:
        mode === 'replace'
          ? `Seluruh soal diganti dengan ${freshQuestions.length} soal impor. Klik "Simpan Perubahan Pertemuan" di bawah untuk menyimpan.`
          : `${freshQuestions.length} soal berhasil ditambahkan (total ${next.length} soal). Klik "Simpan Perubahan Pertemuan" di bawah.`,
    });
    setSubTab('manual');
  };

  const handleApplyJson = () => {
    const check = parseQuizQuestionsJson(jsonDraft);
    if (!check.valid) {
      setJsonError(check.error ?? 'Format JSON tidak valid.');
      return;
    }
    setJsonError(null);
    onChange(check.questions);
    setSubTab('manual');
  };

  return (
    <div className="space-y-4">
      {/* Navigasi sub-mode */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setSubTab('manual')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap ${
              subTab === 'manual'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Input Manual ({questions.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('import')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap ${
              subTab === 'import'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Import Excel / Word
          </button>
          <button
            type="button"
            onClick={() => {
              syncJsonFromQuestions(questions);
              setSubTab('json');
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap ${
              subTab === 'json'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            JSON (Lanjutan)
          </button>
        </div>

        <p className="text-[11px] text-slate-500">
          Berkas Excel/Word dibaca langsung di browser menjadi teks soal (tidak diunggah ke server).
        </p>
      </div>

      {errorMessage && (
        <p role="alert" className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
          {errorMessage}
        </p>
      )}

      {/* === SUBTAB 1: INPUT MANUAL === */}
      {subTab === 'manual' && (
        <div className="space-y-3">
          {questions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center space-y-2">
              <p className="text-sm font-medium text-slate-800">Belum ada soal kuis</p>
              <p className="text-xs text-slate-500">
                Tambahkan soal satu per satu secara manual atau impor cepat dari berkas Excel / Word.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleAddQuestion('single')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-2 text-xs font-medium text-white hover:bg-[#1E40AF] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Pilihan Ganda</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddQuestion('multiple')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-700 bg-white px-3 py-2 text-xs font-medium text-blue-800 hover:bg-blue-50 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>PG Kompleks</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddQuestion('true_false')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-700 bg-white px-3 py-2 text-xs font-medium text-blue-800 hover:bg-blue-50 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Benar / Salah</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('import')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Import Excel / Word</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {questions.map((q, qIdx) => {
                const qType = getQuestionType(q);
                const multipleKeys = qType === 'multiple' ? normalizeCorrectIndices(q) : [];

                return (
                <div
                  key={q.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-xs font-semibold text-blue-800 tabular-nums">
                        Soal {qIdx + 1}
                      </span>
                      <select
                        aria-label={`Tipe soal ${qIdx + 1}`}
                        value={qType}
                        onChange={(e) =>
                          handleChangeQuestionType(qIdx, e.target.value as QuizQuestionType)
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none cursor-pointer"
                      >
                        <option value="single">{QUESTION_TYPE_LABELS.single}</option>
                        <option value="multiple">{QUESTION_TYPE_LABELS.multiple}</option>
                        <option value="true_false">{QUESTION_TYPE_LABELS.true_false}</option>
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveQuestion(qIdx)}
                      aria-label={`Hapus soal ${qIdx + 1}`}
                      className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 hover:underline cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Hapus</span>
                    </button>
                  </div>

                  <div>
                    <label
                      htmlFor={`manual-q-${q.id}`}
                      className="block text-[11px] font-medium text-slate-600 mb-1"
                    >
                      Pertanyaan
                    </label>
                    <textarea
                      id={`manual-q-${q.id}`}
                      rows={2}
                      value={q.question}
                      onChange={(e) =>
                        handleUpdateQuestion(qIdx, (prev) => ({
                          ...prev,
                          question: e.target.value,
                        }))
                      }
                      placeholder={
                        qType === 'true_false'
                          ? 'Tuliskan pernyataan untuk dinilai Benar atau Salah...'
                          : qType === 'multiple'
                            ? 'Tuliskan pertanyaan dengan lebih dari satu jawaban benar...'
                            : 'Tuliskan teks pertanyaan pilihan ganda...'
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  {/* Gambar Soal (Opsional — Unggah atau URL) */}
                  <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-slate-700">
                        Gambar Soal (Opsional)
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <label
                          htmlFor={`quiz-img-file-${q.id}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-medium text-blue-800 hover:bg-blue-100 cursor-pointer"
                        >
                          <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{q.imageUrl ? 'Ganti Gambar' : 'Unggah Gambar'}</span>
                        </label>
                        <input
                          id={`quiz-img-file-${q.id}`}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          onChange={(e) => handleUploadQuestionImage(qIdx, q.id, e)}
                          className="sr-only"
                        />
                        {q.imageUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              handleUpdateQuestion(qIdx, (prev) => ({
                                ...prev,
                                imageUrl: undefined,
                              }));
                              setImageErrors((prev) => ({ ...prev, [q.id]: '' }));
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50 cursor-pointer"
                          >
                            <X className="h-3 w-3" aria-hidden="true" />
                            <span>Hapus</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <input
                      type="url"
                      aria-label={`URL gambar soal ${qIdx + 1}`}
                      value={q.imageUrl?.startsWith('data:') ? '' : (q.imageUrl ?? '')}
                      onChange={(e) => {
                        const val = e.target.value;
                        const check = validateQuizImageUrl(val);
                        setImageErrors((prev) => ({
                          ...prev,
                          [q.id]: val.trim() && !check.valid ? (check.error ?? 'URL gambar tidak valid.') : '',
                        }));
                        handleUpdateQuestion(qIdx, (prev) => ({
                          ...prev,
                          imageUrl: val.trim() ? val : undefined,
                        }));
                      }}
                      placeholder="Atau tempel tautan gambar https://... (gambar unggahan otomatis dikompres)"
                      className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-mono text-slate-700 focus:border-blue-600 focus:bg-white focus:outline-none"
                    />

                    {imageErrors[q.id] && (
                      <p role="alert" className="text-[11px] text-rose-700">
                        {imageErrors[q.id]}
                      </p>
                    )}

                    {q.imageUrl && validateQuizImageUrl(q.imageUrl).valid && (
                      <div className="flex items-center gap-3 pt-1">
                        <img
                          src={validateQuizImageUrl(q.imageUrl).normalized}
                          alt={`Pratinjau gambar soal ${qIdx + 1}`}
                          referrerPolicy="no-referrer"
                          className="max-h-28 rounded-lg border border-slate-200 object-contain bg-slate-50"
                        />
                        <p className="text-[11px] text-slate-500">
                          {q.imageUrl.startsWith('data:')
                            ? 'Gambar berhasil diunggah dan dikompres otomatis.'
                            : 'Menampilkan gambar dari tautan eksternal.'}
                        </p>
                      </div>
                    )}
                  </div>

                  {qType === 'true_false' ? (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-medium text-slate-600">
                        Kunci Jawaban Benar / Salah (pilih salah satu)
                      </p>
                      <div className="grid grid-cols-2 gap-2 max-w-sm">
                        {(['Benar', 'Salah'] as const).map((label, optIdx) => {
                          const isCorrect = q.correctIndex === optIdx;
                          return (
                            <label
                              key={label}
                              className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer transition-colors ${
                                isCorrect
                                  ? 'border-emerald-400 bg-emerald-50/70 text-emerald-900'
                                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <input
                                type="radio"
                                name={`correct-${q.id}`}
                                aria-label={`Tandai ${label} sebagai kunci jawaban soal ${qIdx + 1}`}
                                checked={isCorrect}
                                onChange={() =>
                                  handleUpdateQuestion(qIdx, (prev) => ({
                                    ...prev,
                                    options: ['Benar', 'Salah'],
                                    correctIndex: optIdx,
                                    correctIndices: undefined,
                                  }))
                                }
                                className="h-4 w-4 accent-emerald-700 cursor-pointer shrink-0"
                              />
                              <span>{label}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ) : qType === 'multiple' ? (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-medium text-slate-600">
                        Pilihan Jawaban (centang minimal 1 kunci jawaban benar — siswa wajib memilih semua kunci dengan tepat)
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {OPTION_LETTERS.map((letter, optIdx) => {
                          const isCorrect = multipleKeys.includes(optIdx);
                          return (
                            <div
                              key={letter}
                              className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 transition-colors ${
                                isCorrect
                                  ? 'border-emerald-400 bg-emerald-50/70'
                                  : 'border-slate-300 bg-white'
                              }`}
                            >
                              <input
                                type="checkbox"
                                aria-label={`Tandai pilihan ${letter} sebagai salah satu kunci jawaban soal ${qIdx + 1}`}
                                checked={isCorrect}
                                onChange={() =>
                                  handleUpdateQuestion(qIdx, (prev) => {
                                    const current = normalizeCorrectIndices(prev);
                                    const exists = current.includes(optIdx);
                                    if (exists && current.length <= 1) {
                                      return prev;
                                    }
                                    const nextKeys = exists
                                      ? current.filter((n) => n !== optIdx)
                                      : [...current, optIdx].sort((a, b) => a - b);
                                    return {
                                      ...prev,
                                      type: 'multiple',
                                      correctIndices: nextKeys,
                                      correctIndex: nextKeys[0] ?? 0,
                                    };
                                  })
                                }
                                className="h-4 w-4 accent-emerald-700 cursor-pointer shrink-0"
                              />
                              <span
                                className={`text-xs font-semibold shrink-0 ${
                                  isCorrect ? 'text-emerald-800' : 'text-slate-600'
                                }`}
                              >
                                {letter}.
                              </span>
                              <input
                                type="text"
                                aria-label={`Opsi ${letter} soal ${qIdx + 1}`}
                                value={q.options[optIdx] ?? ''}
                                onChange={(e) =>
                                  handleUpdateQuestion(qIdx, (prev) => {
                                    const opts = [0, 1, 2, 3].map((idx) => prev.options[idx] ?? '');
                                    opts[optIdx] = e.target.value;
                                    return { ...prev, options: opts };
                                  })
                                }
                                placeholder={`Pilihan ${letter}`}
                                className="flex-1 min-w-0 bg-transparent text-xs text-slate-900 focus:outline-none"
                              />
                            </div>
                          );
                        })}
                      </div>
                      <p className="text-[11px] text-emerald-800 font-medium tabular-nums">
                        Kunci aktif: {multipleKeys.map((k) => OPTION_LETTERS[k]).join(', ')}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-medium text-slate-600">
                        Pilihan Jawaban (pilih tombol lingkaran pada kunci jawaban benar)
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {OPTION_LETTERS.map((letter, optIdx) => {
                          const isCorrect = q.correctIndex === optIdx;
                          return (
                            <div
                              key={letter}
                              className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 transition-colors ${
                                isCorrect
                                  ? 'border-emerald-400 bg-emerald-50/70'
                                  : 'border-slate-300 bg-white'
                              }`}
                            >
                              <input
                                type="radio"
                                name={`correct-${q.id}`}
                                aria-label={`Tandai pilihan ${letter} sebagai kunci jawaban soal ${qIdx + 1}`}
                                checked={isCorrect}
                                onChange={() =>
                                  handleUpdateQuestion(qIdx, (prev) => ({
                                    ...prev,
                                    correctIndex: optIdx,
                                  }))
                                }
                                className="h-4 w-4 accent-emerald-700 cursor-pointer shrink-0"
                              />
                              <span
                                className={`text-xs font-semibold shrink-0 ${
                                  isCorrect ? 'text-emerald-800' : 'text-slate-600'
                                }`}
                              >
                                {letter}.
                              </span>
                              <input
                                type="text"
                                aria-label={`Opsi ${letter} soal ${qIdx + 1}`}
                                value={q.options[optIdx] ?? ''}
                                onChange={(e) =>
                                  handleUpdateQuestion(qIdx, (prev) => {
                                    const opts = [0, 1, 2, 3].map((idx) => prev.options[idx] ?? '');
                                    opts[optIdx] = e.target.value;
                                    return { ...prev, options: opts };
                                  })
                                }
                                placeholder={`Pilihan ${letter}`}
                                className="flex-1 min-w-0 bg-transparent text-xs text-slate-900 focus:outline-none"
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
                );
              })}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleAddQuestion('single')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-700 bg-white px-3 py-2 text-xs font-medium text-blue-800 hover:bg-blue-50 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Pilihan Ganda</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddQuestion('multiple')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-700 bg-white px-3 py-2 text-xs font-medium text-blue-800 hover:bg-blue-50 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Pilihan Ganda Kompleks</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddQuestion('true_false')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-700 bg-white px-3 py-2 text-xs font-medium text-blue-800 hover:bg-blue-50 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Benar / Salah</span>
                  </button>
                </div>
                <span className="text-xs text-slate-500 tabular-nums">
                  Total {questions.length} soal aktif
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* === SUBTAB 2: IMPORT EXCEL / WORD === */}
      {subTab === 'import' && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          {/* Pilih sumber Excel vs Word */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 rounded-lg bg-white border border-slate-200 p-1">
              <button
                type="button"
                onClick={() => {
                  setImportSource('excel');
                  setImportResult(null);
                  setPasteText('');
                  setImportNotice(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  importSource === 'excel'
                    ? 'bg-emerald-700 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Excel / Google Sheets</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportSource('word');
                  setImportResult(null);
                  setPasteText('');
                  setImportNotice(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  importSource === 'word'
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Microsoft Word (.docx)</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {importSource === 'excel' && (
                <button
                  type="button"
                  onClick={handleDownloadExcelTemplate}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Unduh Template</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleLoadSample}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <span>Muat Contoh {importSource === 'excel' ? 'Excel' : 'Word'}</span>
              </button>
            </div>
          </div>

          {/* Panduan format singkat */}
          <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-600 space-y-1">
            {importSource === 'excel' ? (
              <>
                <p className="font-medium text-slate-800">
                  Format kolom Excel (.xlsx, .xls, .csv):
                </p>
                <p className="font-mono text-[11px] text-slate-700">
                  Pertanyaan | Opsi A | Opsi B | Opsi C | Opsi D | Kunci (A/B/C/D atau 1–4)
                </p>
              </>
            ) : (
              <>
                <p className="font-medium text-slate-800">
                  Format soal Word (.docx) atau tempel teks:
                </p>
                <p className="font-mono text-[11px] text-slate-700 whitespace-pre-line">
                  {'1. Teks pertanyaan?\nA. Pilihan A   B. Pilihan B   C. Pilihan C   D. Pilihan D\nKunci: B   (atau beri tanda * pada opsi benar, misal: *B. Pilihan B)'}
                </p>
              </>
            )}
          </div>

          {/* Upload file client-side */}
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={fileInputRef}
              type="file"
              accept={importSource === 'excel' ? '.xlsx,.xls,.csv' : '.docx,.txt'}
              onChange={handleFileChange}
              className="sr-only"
              id="quiz-import-file-input"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isParsingFile}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {isParsingFile
                  ? 'Membaca berkas...'
                  : importSource === 'excel'
                    ? 'Pilih Berkas Excel (.xlsx / .csv)'
                    : 'Pilih Berkas Word (.docx)'}
              </span>
            </button>
            <span className="text-xs text-slate-500">
              atau copy-paste langsung isi soal ke kotak di bawah:
            </span>
          </div>

          {/* Area tempel teks */}
          <textarea
            rows={6}
            aria-label={
              importSource === 'excel'
                ? 'Tempel data soal dari Excel atau Google Sheets'
                : 'Tempel teks soal dari dokumen Word'
            }
            value={pasteText}
            onChange={(e) => handleParsePaste(e.target.value, importSource)}
            placeholder={
              importSource === 'excel'
                ? 'Tempel baris tabel dari Excel / Google Sheets di sini...'
                : 'Tempel soal bernomor beserta pilihan A–D dan Kunci dari Word di sini...'
            }
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none"
          />

          {importNotice && (
            <div
              role={importNotice.type === 'error' ? 'alert' : 'status'}
              className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                importNotice.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              {importNotice.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <span>{importNotice.text}</span>
            </div>
          )}

          {/* Pratinjau hasil parse */}
          {importResult && importResult.rows.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-slate-800 tabular-nums">
                  Pratinjau: <strong className="text-emerald-700">{importResult.validCount} valid</strong>
                  {importResult.errorCount > 0 && (
                    <>
                      {' · '}
                      <strong className="text-rose-700">{importResult.errorCount} perlu dicek</strong>
                    </>
                  )}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={importResult.validCount === 0}
                    onClick={() => applyImportedQuestions('append')}
                    className="rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
                  >
                    Tambahkan {importResult.validCount} Soal
                  </button>
                  <button
                    type="button"
                    disabled={importResult.validCount === 0}
                    onClick={() => applyImportedQuestions('replace')}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                  >
                    Ganti Semua Soal
                  </button>
                </div>
              </div>

              <div className="max-h-60 overflow-auto rounded-lg border border-slate-200 bg-white">
                <table className="w-full text-xs text-left min-w-[560px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                    <tr>
                      <th className="px-2.5 py-2 w-10">#</th>
                      <th className="px-2.5 py-2">Pertanyaan</th>
                      <th className="px-2.5 py-2 w-14">Kunci</th>
                      <th className="px-2.5 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {importResult.rows.map((row) => (
                      <tr key={row.rowNumber} className="align-top">
                        <td className="px-2.5 py-2 font-mono text-slate-500 tabular-nums">
                          {row.rowNumber}
                        </td>
                        <td className="px-2.5 py-2 text-slate-800">
                          <p className="font-medium line-clamp-2">{row.question || '—'}</p>
                          <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                            {row.options
                              .map((opt, idx) => `${OPTION_LETTERS[idx]}. ${opt || '…'}`)
                              .join(' · ')}
                          </p>
                        </td>
                        <td className="px-2.5 py-2 font-mono font-semibold text-emerald-700">
                          {row.error ? '—' : OPTION_LETTERS[row.correctIndex]}
                        </td>
                        <td className="px-2.5 py-2">
                          {row.error ? (
                            <span className="text-rose-700">{row.error}</span>
                          ) : (
                            <span className="text-emerald-700 font-medium">Siap impor</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* === SUBTAB 3: JSON (LANJUTAN) === */}
      {subTab === 'json' && (
        <div className="space-y-2.5">
          <p className="text-xs text-slate-500">
            Mode lanjutan JSON. Gunakan <span className="font-mono">type</span>: <span className="font-mono">&quot;single&quot;</span> (4 opsi, <span className="font-mono">correctIndex</span> 0–3), <span className="font-mono">&quot;multiple&quot;</span> (4 opsi, <span className="font-mono">correctIndices</span> array), atau <span className="font-mono">&quot;true_false&quot;</span> (2 opsi Benar/Salah, <span className="font-mono">correctIndex</span> 0–1), serta <span className="font-mono">imageUrl</span> opsional.
          </p>
          <textarea
            rows={8}
            aria-label="Editor JSON soal kuis"
            value={jsonDraft}
            onChange={(e) => {
              setJsonDraft(e.target.value);
              setJsonError(null);
            }}
            className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-mono leading-relaxed focus:border-blue-600 focus:bg-white focus:outline-none"
          />
          {jsonError && <p className="text-xs text-rose-700">{jsonError}</p>}
          <button
            type="button"
            onClick={handleApplyJson}
            className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
          >
            Terapkan JSON ke Daftar Soal
          </button>
        </div>
      )}
    </div>
  );
}
