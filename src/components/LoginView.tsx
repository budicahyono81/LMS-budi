import { useState, type FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff, Lock } from 'lucide-react';
import type { SchoolConfig } from '../types/lms';
import { SchoolLogo } from './SchoolLogo';
import { SMP_STUDENT_BANNER_IMG } from '../utils/subjectVisuals';

interface LoginViewProps {
  config: SchoolConfig;
  onLogin: (
    identifier: string,
    password: string,
    options?: { sharedDevice?: boolean }
  ) => { ok: boolean; error?: string };
  onGoogleLogin?: (options?: { sharedDevice?: boolean }) => Promise<{ ok: boolean; error?: string }>;
}

export function LoginView({ config, onLogin, onGoogleLogin }: LoginViewProps) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [sharedDevice, setSharedDevice] = useState(false);
  const [error, setError] = useState('');
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [heroError, setHeroError] = useState(false);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const res = onLogin(identifier, password, { sharedDevice });
    if (!res.ok) {
      setError(res.error ?? 'Email atau kata sandi tidak sesuai.');
      return;
    }
    setError('');
  };

  const handleGoogleSignIn = async () => {
    if (!onGoogleLogin || isGoogleLoading) return;
    setError('');
    setIsGoogleLoading(true);
    try {
      const res = await onGoogleLogin({ sharedDevice });
      if (!res.ok && res.error) {
        setError(res.error);
      }
    } finally {
      setIsGoogleLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F7FB] flex flex-col lg:grid lg:grid-cols-12">
      {/* Kolom kiri: visual sekolah SMP */}
      <div className="relative hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-between overflow-hidden bg-slate-900">
        {!heroError ? (
          <img
            src={SMP_STUDENT_BANNER_IMG}
            alt="Siswa SMP belajar bersama di perpustakaan sekolah modern"
            referrerPolicy="no-referrer"
            onError={() => setHeroError(true)}
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-[#1D4ED8] via-slate-900 to-teal-900" />
        )}
        <div
          className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-blue-950/35"
          aria-hidden="true"
        />

        <div className="relative z-10 p-10 xl:p-14">
          <div className="inline-flex items-center gap-2.5 text-white">
            <SchoolLogo
              logoUrl={config.schoolLogoUrl}
              schoolName={config.schoolName}
              sizeClass="h-9 w-9"
              iconClassName="h-5 w-5 text-sky-300"
            />
            <span className="font-display text-lg font-semibold tracking-tight whitespace-nowrap">
              LMS Pawitikra
            </span>
          </div>
        </div>

        <div className="relative z-10 p-10 xl:p-14 max-w-2xl">
          <p className="text-sm font-medium text-sky-200 mb-3">
            {config.schoolName} · TA {config.academicYear} · Semester {config.activeSemester}
          </p>
          <h1 className="font-display text-3xl xl:text-4xl font-semibold tracking-tight text-white leading-tight [text-wrap:balance]">
            Belajar lebih seru, terstruktur, dan ringan untuk siswa SMP.
          </h1>
          <p className="mt-4 text-base text-slate-100 leading-relaxed max-w-xl">
            Materi, tugas, kuis, hingga diskusi tanya jawab langsung dengan guru — semua hemat kuota berbasis tautan dengan alur pertemuan berjenjang.
          </p>
        </div>
      </div>

      {/* Kolom kanan: form login resmi */}
      <main className="flex-1 lg:col-span-6 xl:col-span-5 flex flex-col justify-center px-5 py-10 sm:px-10 lg:px-12 bg-white">
        <div className="w-full max-w-md mx-auto">
          <div className="lg:hidden flex items-center gap-3 text-slate-900 mb-7">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-blue-50/70">
              <SchoolLogo
                logoUrl={config.schoolLogoUrl}
                schoolName={config.schoolName}
                sizeClass="h-7 w-7"
                iconClassName="h-5 w-5 text-blue-700"
              />
            </div>
            <div className="min-w-0">
              <p className="font-display text-sm font-semibold tracking-tight text-slate-900 truncate">
                LMS Pawitikra
              </p>
              <p className="text-xs text-slate-600 truncate">
                {config.schoolName}
                {config.npsn ? ` · NPSN ${config.npsn}` : ''}
              </p>
            </div>
          </div>

          <div className="hidden lg:flex items-center gap-3 mb-6">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-blue-50/70">
              <SchoolLogo
                logoUrl={config.schoolLogoUrl}
                schoolName={config.schoolName}
                sizeClass="h-8 w-8"
                iconClassName="h-5 w-5 text-blue-700"
              />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 truncate">{config.schoolName}</p>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                NPSN {config.npsn || '—'}
              </p>
            </div>
          </div>

          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
            Masuk ke portal sekolah
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            Semester {config.activeSemester} · Tahun Ajaran {config.academicYear}
          </p>

          <form onSubmit={handleSubmit} className="mt-7 space-y-4" noValidate>
            <div>
              <label htmlFor="login-identifier" className="block text-sm font-medium text-slate-800 mb-1.5">
                Email Terdaftar
              </label>
              <input
                id="login-identifier"
                type="text"
                inputMode="email"
                value={identifier}
                onChange={(e) => {
                  setIdentifier(e.target.value);
                  if (error) setError('');
                }}
                placeholder="nama@sekolah.sch.id"
                autoComplete="email"
                autoFocus
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
              <p className="mt-1.5 text-xs text-slate-500">
                Guru, Siswa, dan Orang Tua masuk menggunakan email yang didaftarkan sekolah.
              </p>
            </div>

            <div>
              <label htmlFor="login-password" className="block text-sm font-medium text-slate-800 mb-1.5">
                Kata sandi
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="Masukkan kata sandi akun Anda"
                  autoComplete="current-password"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={sharedDevice}
                onChange={(e) => setSharedDevice(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-[#1D4ED8]"
              />
              <span>Perangkat bersama (akhiri sesi saat browser ditutup)</span>
            </label>

            {error && (
              <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#1D4ED8] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1E40AF] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2"
            >
              <span>Masuk</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>

          {onGoogleLogin && (
            <div className="mt-5">
              <div className="relative flex items-center py-2">
                <div className="flex-grow border-t border-slate-200" />
                <span className="shrink-0 mx-3 text-xs font-medium text-slate-400">atau</span>
                <div className="flex-grow border-t border-slate-200" />
              </div>

              <button
                type="button"
                disabled={isGoogleLoading}
                onClick={handleGoogleSignIn}
                className="mt-2 w-full inline-flex items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors disabled:opacity-60 disabled:cursor-wait cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                  />
                </svg>
                <span>{isGoogleLoading ? 'Menghubungkan akun Google...' : 'Masuk dengan Akun Google'}</span>
              </button>
              <p className="mt-2 text-center text-[11px] text-slate-500">
                Gunakan akun Google resmi untuk sinkronisasi data cloud lintas perangkat.
              </p>
            </div>
          )}

          <div className="mt-8 pt-6 border-t border-slate-200 flex items-start gap-2.5 text-xs text-slate-500 leading-relaxed">
            <Lock className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              Akses hanya untuk akun resmi yang terdaftar oleh Admin Sekolah (Guru, Siswa, Orang Tua, Kepala Sekolah, dan Administrator). Hubungi operator sekolah apabila Anda lupa kata sandi atau belum menerima akun.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
