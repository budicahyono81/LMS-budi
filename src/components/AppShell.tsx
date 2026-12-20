import { useState, type ReactNode } from 'react';
import {
  BookOpen,
  LogOut,
  Menu,
  RotateCcw,
  X,
} from 'lucide-react';
import type { SchoolConfig, UserAccount, UserRole } from '../types/lms';
import { ROLE_LABELS } from '../utils/lmsLogic';
import { SchoolLogo } from './SchoolLogo';

export interface NavItem {
  id: string;
  label: string;
  Icon: typeof BookOpen;
}

interface AppShellProps {
  config: SchoolConfig;
  currentUser: UserAccount;
  navItems: NavItem[];
  activeNavId: string;
  onSelectNav: (id: string) => void;
  onSwitchRole: (role: UserRole) => void;
  onLogout: () => void;
  onResetDemo: () => void;
  children: ReactNode;
}

const ALL_ROLES: UserRole[] = [
  'super_admin',
  'kepala_sekolah',
  'guru',
  'siswa',
  'orang_tua',
];

export function AppShell({
  config,
  currentUser,
  navItems,
  activeNavId,
  onSelectNav,
  onSwitchRole,
  onLogout,
  onResetDemo,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const activeNav = navItems.find((item) => item.id === activeNavId);

  const renderSidebarContent = (mode: 'desktop' | 'mobile') => {
    const switcherId = `demo-role-switcher-${mode}`;
    return (
    <div className="flex h-full flex-col bg-white">
      <div className="px-5 py-5 border-b border-slate-200">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <SchoolLogo
              logoUrl={config.schoolLogoUrl}
              schoolName={config.schoolName}
              sizeClass="h-7 w-7"
              iconClassName="h-5 w-5 text-teal-700"
            />
            <span className="text-[15px] font-semibold tracking-tight text-slate-900 whitespace-nowrap truncate">
              LMS Sekolah Ringan
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Tutup menu navigasi"
            className="lg:hidden p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <p className="mt-1.5 text-xs text-slate-500 truncate">
          {config.schoolName}
        </p>
      </div>

      <nav aria-label="Menu utama" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {navItems.map(({ id, label, Icon }) => {
          const active = id === activeNavId;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                onSelectNav(id);
                setMobileMenuOpen(false);
              }}
              aria-current={active ? 'page' : undefined}
              className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-teal-50 text-teal-800'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${active ? 'text-teal-700' : 'text-slate-400'}`}
                aria-hidden="true"
              />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </nav>

      <div className="border-t border-slate-200 p-4 space-y-3">
        <div>
          <label
            htmlFor={switcherId}
            className="block text-xs font-medium text-slate-500 mb-1.5"
          >
            Ganti Peran Demo
          </label>
          <select
            id={switcherId}
            value={currentUser.role}
            onChange={(e) => {
              onSwitchRole(e.target.value as UserRole);
              setMobileMenuOpen(false);
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
          >
            {ALL_ROLES.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}
              </option>
            ))}
          </select>
        </div>

        <div className="pt-2 border-t border-slate-100">
          <p className="text-sm font-medium text-slate-900 truncate">{currentUser.name}</p>
          <p className="text-xs text-slate-500 truncate">
            {ROLE_LABELS[currentUser.role]} · <span className="font-mono tabular-nums">{currentUser.identifier}</span>
          </p>
        </div>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={onResetDemo}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset Data</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-red-50 hover:border-red-200 hover:text-red-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Keluar</span>
          </button>
        </div>
      </div>
    </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#F6F7F8] flex">
      {/* Sidebar desktop */}
      <aside className="hidden lg:block lg:w-64 lg:shrink-0 border-r border-slate-200 bg-white sticky top-0 h-screen no-print">
        {renderSidebarContent('desktop')}
      </aside>

      {/* Drawer mobile */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden no-print">
          <div
            className="fixed inset-0 bg-slate-950/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] border-r border-slate-200 shadow-xl">
            {renderSidebarContent('mobile')}
          </aside>
        </div>
      )}

      {/* Area konten utama */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-200 bg-white/95 backdrop-blur px-4 sm:px-6 lg:px-8 h-14 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu navigasi"
              className="lg:hidden p-1.5 -ml-1.5 rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 whitespace-nowrap hidden sm:inline">
                {ROLE_LABELS[currentUser.role]}
              </span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">/</span>
              <span className="font-semibold text-slate-900 truncate">
                {activeNav?.label ?? 'Beranda'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs text-slate-500 shrink-0">
            <span className="hidden md:inline whitespace-nowrap tabular-nums">
              TA {config.academicYear} · Semester {config.activeSemester}
            </span>
            <span className="whitespace-nowrap font-medium text-slate-700 hidden sm:inline">
              {currentUser.name}
            </span>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 max-w-6xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
