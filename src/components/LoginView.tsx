import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Eye,
  EyeOff,
  GraduationCap,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type { SchoolConfig, UserAccount, UserRole } from '../types/lms';
import { DEFAULT_USER_PASSWORD, ROLE_LABELS } from '../utils/lmsLogic';
import { SchoolLogo } from './SchoolLogo';

interface LoginViewProps {
  config: SchoolConfig;
  users: UserAccount[];
  onLogin: (identifier: string, password: string) => { ok: boolean; error?: string };
  onQuickSwitchRole: (role: UserRole) => void;
}

const ROLE_CARDS: Array<{
  role: UserRole;
  description: string;
  Icon: typeof ShieldCheck;
}> = [
  {
    role: 'super_admin',
    description: 'Konfigurasi sekolah, akun, kelas, dan relasi',
    Icon: ShieldCheck,
  },
  {
    role: 'kepala_sekolah',
    description: 'Monitoring KPI read-only dan ekspor laporan',
    Icon: BarChart3,
  },
  {
    role: 'guru',
    description: 'Pertemuan tautan, penilaian, dan unduh CSV',
    Icon: BookOpen,
  },
  {
    role: 'siswa',
    description: 'Kunci pertemuan berjenjang & tugas URL',
    Icon: GraduationCap,
  },
  {
    role: 'orang_tua',
    description: 'Pantau presensi, tugas, dan nilai anak',
    Icon: Users,
  },
];

export function LoginView({
  config,
  users,
  onLogin,
  onQuickSwitchRole,
}: LoginViewProps) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [heroError, setHeroError] = useState(false);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const res = onLogin(identifier, password);
    if (!res.ok) {
      setError(res.error ?? 'Username/email atau kata sandi tidak sesuai.');
      return;
    }
    setError('');
  };

  return (
    <div className="min-h-screen bg-[#F6F7F8] flex flex-col lg:grid lg:grid-cols-12">
      {/* Kolom kiri: visual sekolah */}
      <div className="relative hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-between overflow-hidden bg-slate-900">
        {!heroError ? (
          <img
            src="/src/assets/images/login_school_hero_1797695428891.jpg"
            alt="Ruang perpustakaan dan belajar modern siswa SMP"
            referrerPolicy="no-referrer"
            onError={() => setHeroError(true)}
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-[#0F766E] via-slate-900 to-slate-950" />
        )}
        <div
          className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/40 to-slate-950/25"
          aria-hidden="true"
        />

        <div className="relative z-10 p-10 xl:p-14">
          <div className="inline-flex items-center gap-2.5 text-white">
            <SchoolLogo
              logoUrl={config.schoolLogoUrl}
              schoolName={config.schoolName}
              sizeClass="h-8 w-8"
              iconClassName="h-5 w-5 text-teal-300"
            />
            <span className="text-base font-semibold tracking-tight whitespace-nowrap">
              LMS Sekolah Ringan
            </span>
          </div>
        </div>

        <div className="relative z-10 p-10 xl:p-14 max-w-2xl">
          <p className="text-sm font-medium text-teal-200 mb-3">
            {config.schoolName} · TA {config.academicYear} · Semester {config.activeSemester}
          </p>
          <h1 className="text-3xl xl:text-4xl font-semibold tracking-tight text-white leading-tight [text-wrap:balance]">
            Pembelajaran sekolah terstruktur, cepat, dan hemat kuota berbasis tautan.
          </h1>
          <p className="mt-4 text-base text-slate-200 leading-relaxed max-w-xl">
            Tanpa unggahan berkas berat. Seluruh materi, tugas, kuis, dan diskusi berlangsung ringan melalui tautan eksternal tervalidasi dengan alur pertemuan berjenjang.
          </p>
        </div>
      </div>

      {/* Kolom kanan: form login & quick demo role switcher */}
      <main className="flex-1 lg:col-span-6 xl:col-span-5 flex flex-col justify-center px-5 py-8 sm:px-10 lg:px-10 bg-white">
        <div className="w-full max-w-lg mx-auto">
          <div className="lg:hidden flex items-center gap-2 text-slate-900 mb-6">
            <SchoolLogo
              logoUrl={config.schoolLogoUrl}
              schoolName={config.schoolName}
              sizeClass="h-7 w-7"
              iconClassName="h-5 w-5 text-teal-700"
            />
            <span className="text-base font-semibold tracking-tight">LMS Sekolah Ringan</span>
          </div>

          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
            Masuk ke portal sekolah
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            {config.schoolName} · Semester {config.activeSemester} {config.academicYear}
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            <div>
              <label htmlFor="login-identifier" className="block text-sm font-medium text-slate-800 mb-1.5">
                Username / Email / NIP-NISN
              </label>
              <input
                id="login-identifier"
                type="text"
                value={identifier}
                onChange={(e) => {
                  setIdentifier(e.target.value);
                  if (error) setError('');
                }}
                placeholder="Contoh: budi atau budi.cahyono@guru..."
                autoComplete="username"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
              />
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
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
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

            {error && (
              <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#115E59] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2"
            >
              <span>Masuk</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>

            <p className="text-[11px] text-slate-500 text-center">
              Akun awal demo: username <span className="font-mono text-slate-700">admin</span>, <span className="font-mono text-slate-700">kepsek</span>, <span className="font-mono text-slate-700">budi</span>, <span className="font-mono text-slate-700">nadia</span>, <span className="font-mono text-slate-700">hendra</span> · sandi: <span className="font-mono text-slate-700">{DEFAULT_USER_PASSWORD}</span>
            </p>
          </form>

          <div className="my-7 flex items-center gap-3 text-xs text-slate-500">
            <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
            <span>Quick Demo Role Switcher</span>
            <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
          </div>

          <section aria-label="Pilih peran demo cepat" className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
            {ROLE_CARDS.map(({ role, description, Icon }) => {
              const sampleUser = users.find((u) => u.role === role && u.active);
              return (
                <button
                  key={role}
                  type="button"
                  onClick={() => onQuickSwitchRole(role)}
                  className="w-full flex items-center gap-3.5 px-4 py-3 text-left bg-white hover:bg-teal-50/60 transition-colors cursor-pointer focus-visible:outline-none focus-visible:bg-teal-50"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-teal-700">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        {ROLE_LABELS[role]}
                      </span>
                      {sampleUser && (
                        <span className="text-xs text-slate-500 truncate max-w-[200px]">
                          {sampleUser.name}
                        </span>
                      )}
                    </span>
                    <span className="block text-xs text-slate-500 truncate mt-0.5">
                      {description}
                    </span>
                  </span>
                  <ArrowRight className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
                </button>
              );
            })}
          </section>
        </div>
      </main>
    </div>
  );
}
