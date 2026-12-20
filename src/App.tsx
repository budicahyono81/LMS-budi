import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  ClipboardCheck,
  FileSpreadsheet,
  GraduationCap,
  Link2,
  Settings,
  Users,
} from 'lucide-react';
import { AppShell, type NavItem } from './components/AppShell';
import { LoginView } from './components/LoginView';
import { ToastContainer } from './components/ToastContainer';
import { SuperAdminView } from './components/admin/SuperAdminView';
import { PrincipalView } from './components/principal/PrincipalView';
import { TeacherView } from './components/teacher/TeacherView';
import { StudentView } from './components/student/StudentView';
import { ParentView } from './components/parent/ParentView';
import { lmsService } from './services/lmsService';
import type { LMSState, ToastMessage, UserRole } from './types/lms';
import { ROLE_LABELS, authenticateUser, createId } from './utils/lmsLogic';

const ROLE_NAV_MAP: Record<UserRole, NavItem[]> = {
  super_admin: [
    { id: 'config', label: 'Konfigurasi Sekolah', Icon: Settings },
    { id: 'users', label: 'Manajemen Akun', Icon: Users },
    { id: 'academics', label: 'Kelas & Mapel', Icon: BookOpen },
    { id: 'relations', label: 'Relasi Orang Tua', Icon: Link2 },
  ],
  kepala_sekolah: [
    { id: 'executive', label: 'Monitoring Eksekutif', Icon: BarChart3 },
  ],
  guru: [
    { id: 'meetings', label: 'Pertemuan & Tautan', Icon: BookOpen },
    { id: 'grading', label: 'Cek & Nilai Tugas', Icon: ClipboardCheck },
    { id: 'grades', label: 'Rekap & Unduh Nilai', Icon: FileSpreadsheet },
  ],
  siswa: [
    { id: 'courses', label: 'Mata Pelajaran', Icon: GraduationCap },
  ],
  orang_tua: [
    { id: 'monitor', label: 'Pantauan Anak', Icon: Users },
  ],
};

export default function App() {
  const [state, setState] = useState<LMSState>(() => lmsService.loadState());
  const [sessionUserId, setSessionUserId] = useState<string | null>(() => {
    const saved = lmsService.loadSessionUserId();
    if (saved) return saved;
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      return lmsService.getDemoUserIdByRole('siswa');
    }
    return null;
  });
  const [activeNavId, setActiveNavId] = useState<string>('config');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Simpan state ke service persistence setiap kali berubah
  useEffect(() => {
    lmsService.saveState(state);
  }, [state]);

  useEffect(() => {
    lmsService.saveSessionUserId(sessionUserId);
  }, [sessionUserId]);

  const currentUser = useMemo(() => {
    if (!sessionUserId) return null;
    return state.users.find((u) => u.id === sessionUserId && u.active) ?? null;
  }, [state.users, sessionUserId]);

  // Pastikan activeNavId selalu valid untuk peran yang login
  useEffect(() => {
    if (!currentUser) return;
    const items = ROLE_NAV_MAP[currentUser.role];
    if (!items.some((item) => item.id === activeNavId)) {
      setActiveNavId(items[0].id);
    }
  }, [currentUser, activeNavId]);

  const notify = useCallback(
    (message: string, variant: 'success' | 'error' | 'info' = 'success') => {
      const id = createId('toast');
      setToasts((prev) => [...prev.slice(-3), { id, message, variant }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const handleLogin = useCallback(
    (identifier: string, password: string): { ok: boolean; error?: string } => {
      const result = authenticateUser(state.users, identifier, password);
      if (!result.ok) {
        return { ok: false, error: result.error };
      }
      setSessionUserId(result.user.id);
      setActiveNavId(ROLE_NAV_MAP[result.user.role][0].id);
      notify(`Selamat datang, ${result.user.name} (${ROLE_LABELS[result.user.role]}).`);
      return { ok: true };
    },
    [state.users, notify]
  );

  const handleQuickSwitchRole = useCallback(
    (role: UserRole) => {
      const demoId = lmsService.getDemoUserIdByRole(role);
      const user =
        state.users.find((u) => u.id === demoId && u.active) ??
        state.users.find((u) => u.role === role && u.active);
      if (!user) {
        notify(`Tidak ada akun aktif untuk peran ${ROLE_LABELS[role]}.`, 'error');
        return;
      }
      setSessionUserId(user.id);
      setActiveNavId(ROLE_NAV_MAP[user.role][0].id);
      notify(`Berpindah ke mode ${ROLE_LABELS[role]} (${user.name}).`, 'info');
    },
    [state.users, notify]
  );

  const handleLogout = useCallback(() => {
    setSessionUserId(null);
    notify('Anda telah keluar dari portal sekolah.', 'info');
  }, [notify]);

  const handleResetDemo = useCallback(() => {
    const fresh = lmsService.resetDemoState();
    setState(fresh);
    if (currentUser) {
      const stillExists = fresh.users.find((u) => u.id === currentUser.id);
      if (!stillExists) {
        setSessionUserId(fresh.users[0]?.id ?? null);
      }
    }
    notify('Data demo berhasil dikembalikan ke kondisi awal.', 'info');
  }, [currentUser, notify]);

  if (!currentUser) {
    return (
      <>
        <LoginView
          config={state.config}
          users={state.users}
          onLogin={handleLogin}
          onQuickSwitchRole={handleQuickSwitchRole}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const navItems = ROLE_NAV_MAP[currentUser.role];

  return (
    <>
      <AppShell
        config={state.config}
        currentUser={currentUser}
        navItems={navItems}
        activeNavId={activeNavId}
        onSelectNav={setActiveNavId}
        onSwitchRole={handleQuickSwitchRole}
        onLogout={handleLogout}
        onResetDemo={handleResetDemo}
      >
        {currentUser.role === 'super_admin' && (
          <SuperAdminView
            activeTab={activeNavId}
            state={state}
            onUpdateState={setState}
            onNotify={notify}
          />
        )}
        {currentUser.role === 'kepala_sekolah' && (
          <PrincipalView state={state} onNotify={notify} />
        )}
        {currentUser.role === 'guru' && (
          <TeacherView
            activeTab={activeNavId}
            currentUser={currentUser}
            state={state}
            onUpdateState={setState}
            onNotify={notify}
          />
        )}
        {currentUser.role === 'siswa' && (
          <StudentView
            currentUser={currentUser}
            state={state}
            onUpdateState={setState}
            onNotify={notify}
          />
        )}
        {currentUser.role === 'orang_tua' && (
          <ParentView currentUser={currentUser} state={state} />
        )}
      </AppShell>
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}
