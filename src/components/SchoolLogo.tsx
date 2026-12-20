import { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';

interface SchoolLogoProps {
  logoUrl?: string;
  schoolName: string;
  sizeClass?: string;
  iconClassName?: string;
  className?: string;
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
}: SchoolLogoProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [logoUrl]);

  const trimmed = (logoUrl ?? '').trim();

  if (!trimmed || failed) {
    return (
      <BookOpen
        className={`${iconClassName} shrink-0 ${className}`}
        aria-hidden="true"
      />
    );
  }

  return (
    <img
      src={trimmed}
      alt={`Logo ${schoolName}`}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${sizeClass} shrink-0 rounded-md object-contain bg-white/95 p-0.5 ${className}`}
    />
  );
}
