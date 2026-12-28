import type { Subject } from '../types/lms';

export const SMP_STUDENT_BANNER_IMG = '/src/assets/images/smp_student_banner_1798348021931.jpg';
export const SMP_DISCUSSION_BANNER_IMG = '/src/assets/images/smp_discussion_banner_1798348023578.jpg';

const SUBJECT_IMAGE_MAP: Record<string, string> = {
  ipa: '/src/assets/images/smp_subject_ipa_1798348020023.jpg',
  mtk: '/src/assets/images/smp_subject_mtk_1798348021164.jpg',
  ind: '/src/assets/images/smp_subject_bindo_1798348022959.jpg',
};

export interface SubjectVisualMeta {
  imageUrl: string | null;
  gradientClass: string;
  accentTextClass: string;
}

export function getSubjectVisual(subject: Pick<Subject, 'code' | 'name'>): SubjectVisualMeta {
  const key = `${subject.code} ${subject.name}`.toLowerCase();

  if (key.includes('ipa') || key.includes('alam') || key.includes('biologi') || key.includes('fisika')) {
    return {
      imageUrl: SUBJECT_IMAGE_MAP.ipa,
      gradientClass: 'from-sky-500 to-teal-500',
      accentTextClass: 'text-teal-700',
    };
  }
  if (key.includes('mtk') || key.includes('matematika')) {
    return {
      imageUrl: SUBJECT_IMAGE_MAP.mtk,
      gradientClass: 'from-indigo-600 to-blue-700',
      accentTextClass: 'text-indigo-700',
    };
  }
  if (key.includes('ind') || key.includes('bahasa indonesia') || key.includes('sastra')) {
    return {
      imageUrl: SUBJECT_IMAGE_MAP.ind,
      gradientClass: 'from-blue-600 to-amber-500',
      accentTextClass: 'text-blue-700',
    };
  }

  // Fallback gradient harmonis untuk mata pelajaran tambahan lainnya
  const fallbacks = [
    { gradientClass: 'from-blue-600 to-sky-500', accentTextClass: 'text-blue-700' },
    { gradientClass: 'from-teal-600 to-emerald-500', accentTextClass: 'text-teal-700' },
    { gradientClass: 'from-indigo-600 to-sky-600', accentTextClass: 'text-indigo-700' },
  ];
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return {
    imageUrl: null,
    ...fallbacks[hash % fallbacks.length],
  };
}
