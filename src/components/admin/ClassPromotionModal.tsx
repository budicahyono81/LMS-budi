import { useMemo, useState } from 'react';
import { ArrowRight, GraduationCap, X } from 'lucide-react';
import type { SchoolClass, SchoolConfig } from '../../types/lms';
import {
  incrementAcademicYear,
  previewClassPromotion,
} from '../../utils/lmsLogic';

interface ClassPromotionModalProps {
  classes: SchoolClass[];
  config: SchoolConfig;
  onConfirm: (options: { advanceAcademicYear: boolean }) => void;
  onClose: () => void;
}

export function ClassPromotionModal({
  classes,
  config,
  onConfirm,
  onClose,
}: ClassPromotionModalProps) {
  const [advanceAcademicYear, setAdvanceAcademicYear] = useState(true);
  const preview = useMemo(() => previewClassPromotion(classes), [classes]);

  const promoteCount = preview.filter((p) => p.action === 'promote').length;
  const graduateCount = preview.filter((p) => p.action === 'graduate').length;
  const hasActionable = promoteCount > 0 || graduateCount > 0;
  const nextAcademicYear = incrementAcademicYear(config.academicYear);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="promotion-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
    >
      <div className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#1D4ED8]">
              <GraduationCap className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="promotion-modal-title"
                className="text-base font-semibold text-slate-900"
              >
                Kenaikan Kelas Otomatis (Tingkat 7–9)
              </h2>
              <p className="text-xs text-slate-500">
                Kode angkatan tetap utuh sehingga riwayat belajar siswa lintas tahun tidak terputus.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog kenaikan kelas"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[65vh] overflow-y-auto">
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <span className="rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 font-medium text-blue-800">
              Naik tingkat: {promoteCount} kelas
            </span>
            <span className="rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 font-medium text-teal-800">
              Lulus (Alumni): {graduateCount} kelas
            </span>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-sm text-left min-w-[460px]">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-3.5 py-2.5">Kode Angkatan</th>
                  <th className="px-3.5 py-2.5">Kelas Saat Ini</th>
                  <th className="px-3.5 py-2.5">Perubahan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {preview.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-3.5 py-6 text-center text-xs text-slate-500">
                      Belum ada kelas yang dapat diproses.
                    </td>
                  </tr>
                ) : (
                  preview.map((item) => (
                    <tr key={item.classId} className="hover:bg-slate-50/70">
                      <td className="px-3.5 py-2.5 font-mono text-xs text-slate-600 whitespace-nowrap">
                        {item.cohortCode || '—'}
                      </td>
                      <td className="px-3.5 py-2.5 font-medium text-slate-900 whitespace-nowrap">
                        Kelas {item.currentName}
                        <span className="ml-1.5 text-xs font-normal text-slate-500">
                          (Tingkat {item.currentGrade})
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-xs">
                        {item.action === 'promote' ? (
                          <span className="inline-flex items-center gap-1.5 font-medium text-blue-800">
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              Kelas {item.nextName} (Tingkat {item.nextGrade})
                            </span>
                          </span>
                        ) : item.action === 'graduate' ? (
                          <span className="inline-flex items-center gap-1.5 font-medium text-teal-800">
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Ditandai Lulus / Alumni</span>
                          </span>
                        ) : (
                          <span className="text-slate-400">
                            {item.reason ?? 'Tidak diubah'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={advanceAcademicYear}
              onChange={(e) => setAdvanceAcademicYear(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-teal-700"
            />
            <span className="space-y-0.5">
              <span className="block font-medium text-slate-900">
                Majukan Tahun Ajaran ke {nextAcademicYear} & atur Semester ke Ganjil
              </span>
              <span className="block text-slate-500">
                Saat ini: TA {config.academicYear} · Semester {config.activeSemester}
              </span>
            </span>
          </label>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50/50 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={!hasActionable}
            onClick={() => onConfirm({ advanceAcademicYear })}
            className="rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-medium text-white hover:bg-[#115E59] disabled:opacity-50 cursor-pointer"
          >
            Jalankan Kenaikan Kelas
          </button>
        </div>
      </div>
    </div>
  );
}
