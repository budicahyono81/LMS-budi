import { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { resolveSchoolLogoUrl } from '../utils/lmsLogic';

interface SchoolLogoProps {
  logoUrl?: string;
  schoolName: string;
  sizeClass?: string;
  iconClassName?: string;
  className?: string;
  onStatusChange?: (status: 'empty' | 'loaded' | 'error') => void;
}

/**
 * Menampilkan logo resmi sekolah dari URL tervalidasi.
 * Jika URL kosong atau gagal dimuat, otomatis kembali ke ikon buku bawaan.
 */
export function SchoolLogo({
  logoUrl,
  schoolName,
  sizeClass = 'h-7 w-7',
  iconClassName = 'h-5 w-5 text-teal-700',
  className = '',
  onStatusChange,
}: SchoolLogoProps) {
  const [failed, setFailed] = useState(false);
  const resolved = resolveSchoolLogoUrl(logoUrl);

  useEffect(() => {
    setFailed(false);
    if (!resolved) {
      onStatusChange?.('empty');
    }
  }, [resolved, onStatusChange]);

  if (!resolved || failed) {
    return (
      <BookOpen
        className={`${iconClassName} shrink-0 ${className}`}
        aria-hidden="true"
      />
    );
  }

  return (
    <img
      src={resolved}
      alt={`Logo ${schoolName}`}
      referrerPolicy="no-referrer"
      onLoad={() => onStatusChange?.('loaded')}
      onError={() => {
        setFailed(true);
        onStatusChange?.('error');
      }}
      className={`${sizeClass} shrink-0 rounded-md object-contain bg-white/95 p-0.5 ${className}`}
    />
  );
}
