import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Database,
  FileSpreadsheet,
  GraduationCap,
  Link2,
  Lock,
  Megaphone,
  MessageSquare,
  RefreshCw,
  Settings,
  UserCheck,
  Users,
} from 'lucide-react';
import { AppShell, type NavItem } from './components/AppShell';
import { AnnouncementsPanel } from './components/AnnouncementsPanel';
import { EducationCalendarPanel } from './components/EducationCalendarPanel';
import { LoginView } from './components/LoginView';
import { ToastContainer } from './components/ToastContainer';
import { SuperAdminView } from './components/admin/SuperAdminView';
import { PrincipalView } from './components/principal/PrincipalView';
import { TeacherView } from './components/teacher/TeacherView';
import { StudentView } from './components/student/StudentView';
import { ParentView } from './components/parent/ParentView';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  DEFAULT_SCHOOL_ID,
  createEmptyOwnerMap,
  ensureCloudSessionProfile,
  loadPublicSchoolConfig,
  loadSchoolStateFromCloud,
  parseCloudErrorMessage,
  syncStateDiffToCloud,
  uploadFullStateToCloud,
  type LearningOwnerMap,
} from './services/cloudSyncService';
import { auth, googleProvider } from './services/firebase';
import { lmsService } from './services/lmsService';
import type {
  LMSState,
  StoredSessionMeta,
  ToastMessage,
  UserAccount,
  UserRole,
} from './types/lms';
import {
  ROLE_LABELS,
  authenticateUser,
  computeOverallSubjectPercent,
  computeSubjectMeetingProgress,
  createId,
  evaluateSessionExpiry,
  getDiscussionThreads,
  getMeetingCompleteness,
  getMeetingMinQuizScore,
  getQuizVerificationState,
} from './utils/lmsLogic';

const ROLE_NAV_MAP: Record<UserRole, NavItem[]> = {
  super_admin: [
    { id: 'config', label: 'Konfigurasi Sekolah', Icon: Settings },
    { id: 'users', label: 'Manajemen Akun', Icon: Users },
    { id: 'academics', label: 'Kelas & Mapel', Icon: BookOpen },
    { id: 'relations', label: 'Relasi Orang Tua', Icon: Link2 },
    { id: 'homeroom', label: 'Wali Kelas', Icon: UserCheck },
    { id: 'calendar', label: 'Kalender Pendidikan', Icon: CalendarDays },
    { id: 'announcements', label: 'Pengumuman', Icon: Megaphone },
    { id: 'backup', label: 'Backup & Restore', Icon: Database },
    { id: 'updates', label: 'Versi & Pembaruan', Icon: RefreshCw },
  ],
  kepala_sekolah: [
    { id: 'executive', label: 'Monitoring Eksekutif', Icon: BarChart3 },
    { id: 'calendar', label: 'Kalender Pendidikan', Icon: CalendarDays },
    { id: 'announcements', label: 'Pengumuman', Icon: Megaphone },
  ],
  guru: [
    { id: 'meetings', label: 'Pertemuan & Tautan', Icon: BookOpen },
    { id: 'grading', label: 'Cek & Nilai Tugas', Icon: ClipboardCheck },
    { id: 'discussion', label: 'Diskusi Siswa', Icon: MessageSquare },
    { id: 'grades', label: 'Rekap & Unduh Nilai', Icon: FileSpreadsheet },
    { id: 'calendar', label: 'Kalender Pendidikan', Icon: CalendarDays },
    { id: 'announcements', label: 'Pengumuman', Icon: Megaphone },
  ],
  siswa: [
    { id: 'courses', label: 'Mata Pelajaran', Icon: GraduationCap },
    { id: 'calendar', label: 'Kalender Pendidikan', Icon: CalendarDays },
    { id: 'announcements', label: 'Pengumuman', Icon: Megaphone },
  ],
  orang_tua: [
    { id: 'monitor', label: 'Pantauan Anak', Icon: Users },
    { id: 'calendar', label: 'Kalender Pendidikan', Icon: CalendarDays },
    { id: 'announcements', label: 'Pengumuman', Icon: Megaphone },
  ],
};

export default function App() {
  const [state, setState] = useState<LMSState>(() => lmsService.loadState());
  const [sessionUserId, setSessionUserId] = useState<string | null>(() =>
    lmsService.loadSessionUserId()
  );
  const [activeNavId, setActiveNavId] = useState<string>('config');
  const [selectedTeacherAssignmentId, setSelectedTeacherAssignmentId] = useState<string>('');
  const [selectedTeacherMeetingId, setSelectedTeacherMeetingId] = useState<string>('');
  const [discussionMeetingFilter, setDiscussionMeetingFilter] = useState<string>('all');
  const [recapClassScope, setRecapClassScope] = useState<'all' | string>('selected');
  const [selectedStudentSubjectId, setSelectedStudentSubjectId] = useState<string | null>(null);
  const [selectedStudentMeetingId, setSelectedStudentMeetingId] = useState<string | null>(null);
  const [selectedParentChildId, setSelectedParentChildId] = useState<string>('');
  const [selectedParentSubjectId, setSelectedParentSubjectId] = useState<string>('all');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [cloudProfile, setCloudProfile] = useState<{
    role: UserRole;
    schoolId: string;
    memberId?: string;
    linkedStudentIds?: string[];
  } | null>(null);
  const [isCloudBusy, setIsCloudBusy] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [sessionMeta, setSessionMeta] = useState<StoredSessionMeta | null>(() =>
    lmsService.loadSessionMeta()
  );
  const storageWarnedRef = useRef(false);
  const stateRef = useRef(state);
  const lastSyncedStateRef = useRef<LMSState | null>(null);
  const learningOwnerMapRef = useRef<LearningOwnerMap>(createEmptyOwnerMap());
  const cloudReadyRef = useRef(false);
  const sharedDevicePrefRef = useRef(false);
  const lastTouchMsRef = useRef(0);

  stateRef.current = state;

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

  // Simpan state ke service persistence lokal setiap kali berubah + deteksi kapasitas penuh
  useEffect(() => {
    const res = lmsService.saveState(state);
    if (!res.ok && !storageWarnedRef.current) {
      storageWarnedRef.current = true;
      notify(
        res.error ?? 'Kapasitas penyimpanan browser penuh. Segera migrasikan data ke basis data server.',
        'error'
      );
    } else if (res.ok) {
      storageWarnedRef.current = false;
    }
  }, [state, notify]);

  // Sinkronkan judul tab browser dengan nama sekolah aktif
  useEffect(() => {
    const cleanName = state.config.schoolName.trim();
    document.title = cleanName ? `LMS Pawitikra — ${cleanName}` : 'LMS Pawitikra';
  }, [state.config.schoolName]);

  // Ambil identitas sekolah publik (non-PII) agar halaman login & seluruh peran mengikuti konfigurasi Super Admin
  useEffect(() => {
    let active = true;
    void (async () => {
      const publicCfg = await loadPublicSchoolConfig(DEFAULT_SCHOOL_ID);
      if (!active || !publicCfg || cloudReadyRef.current) return;
      setState((prev) => {
        if (cloudReadyRef.current) return prev;
        const unchanged =
          prev.config.schoolName === publicCfg.schoolName &&
          (prev.config.schoolLogoUrl ?? '') === publicCfg.schoolLogoUrl &&
          prev.config.npsn === publicCfg.npsn &&
          prev.config.academicYear === publicCfg.academicYear &&
          prev.config.activeSemester === publicCfg.activeSemester;
        if (unchanged) return prev;
        return {
          ...prev,
          config: {
            ...prev.config,
            schoolName: publicCfg.schoolName,
            schoolLogoUrl: publicCfg.schoolLogoUrl,
            npsn: publicCfg.npsn,
            academicYear: publicCfg.academicYear,
            activeSemester: publicCfg.activeSemester,
          },
        };
      });
    })();
    return () => {
      active = false;
    };
  }, []);

  // Dengarkan perubahan autentikasi Google (Firebase Auth)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      if (!fbUser || !fbUser.emailVerified) {
        setFirebaseUser(null);
        setCloudProfile(null);
        cloudReadyRef.current = false;
        lastSyncedStateRef.current = null;
        learningOwnerMapRef.current = createEmptyOwnerMap();
        return;
      }

      setFirebaseUser(fbUser);
      const fbEmailLower = (fbUser.email ?? '').toLowerCase();
      setSessionUserId((prevId) => {
        if (!prevId) return null;
        const prevUser = stateRef.current.users.find((u) => u.id === prevId);
        return prevUser && prevUser.email.toLowerCase() === fbEmailLower ? prevId : null;
      });
      const existingMeta = lmsService.loadSessionMeta();
      const nowIso = new Date().toISOString();
      if (existingMeta && existingMeta.authMode === 'google' && existingMeta.userId === fbUser.uid) {
        setSessionMeta(existingMeta);
      } else {
        const freshMeta: StoredSessionMeta = {
          userId: fbUser.uid,
          loginAt: nowIso,
          lastActiveAt: nowIso,
          sharedDevice: sharedDevicePrefRef.current,
          authMode: 'google',
        };
        lmsService.saveSessionMeta(freshMeta);
        setSessionMeta(freshMeta);
      }
      void (async () => {
        try {
          const profile = await ensureCloudSessionProfile(fbUser, stateRef.current.config);
          if (!profile) return;
          setCloudProfile({
            role: profile.role,
            schoolId: profile.schoolId,
            memberId: profile.memberId,
            linkedStudentIds: profile.linkedStudentIds,
          });
          setCloudError(null);

          const loaded = await loadSchoolStateFromCloud(profile.schoolId, fbUser, {
            role: profile.role,
            memberId: profile.memberId,
            linkedStudentIds: profile.linkedStudentIds,
          });
          const emailLower = (fbUser.email ?? '').toLowerCase();
          if (!loaded.isEmpty && loaded.state) {
            learningOwnerMapRef.current = loaded.ownerMap;
            lastSyncedStateRef.current = loaded.state;
            cloudReadyRef.current = true;
            setState(loaded.state);
            const matchedUser =
              (profile.memberId
                ? loaded.state.users.find((u) => u.id === profile.memberId && u.active)
                : undefined) ??
              loaded.state.users.find((u) => u.email.toLowerCase() === emailLower && u.active);
            if (matchedUser) {
              setSessionUserId(matchedUser.id);
              setActiveNavId(ROLE_NAV_MAP[matchedUser.role][0].id);
            } else {
              setSessionUserId(null);
              setActiveNavId(ROLE_NAV_MAP[profile.role][0].id);
            }
          } else {
            cloudReadyRef.current = false;
            if (loaded.schoolConfig) {
              const cloudCfg = loaded.schoolConfig;
              setState((prev) => ({
                ...prev,
                config: {
                  ...prev.config,
                  ...cloudCfg,
                },
              }));
            }
            const localMatch =
              (profile.memberId
                ? stateRef.current.users.find((u) => u.id === profile.memberId && u.active)
                : undefined) ??
              stateRef.current.users.find((u) => u.email.toLowerCase() === emailLower && u.active);
            if (localMatch) {
              setSessionUserId(localMatch.id);
              setActiveNavId(ROLE_NAV_MAP[localMatch.role][0].id);
            } else {
              setSessionUserId(null);
              setActiveNavId(ROLE_NAV_MAP[profile.role][0].id);
            }
          }
        } catch (error) {
          const parsed = parseCloudErrorMessage(error, 'memuat data cloud');
          setCloudError(parsed.userMessage);
          notify(parsed.userMessage, parsed.code === 'resource-exhausted' ? 'error' : 'info');
        }
      })();
    });

    return unsubscribe;
  }, [notify]);

  // Sinkronisasi diff ter-debounce ke Cloud Firestore agar hemat kuota
  useEffect(() => {
    if (
      !firebaseUser?.emailVerified ||
      !cloudProfile ||
      !cloudReadyRef.current ||
      !lastSyncedStateRef.current ||
      lastSyncedStateRef.current === state
    ) {
      return;
    }

    const prevSnapshot = lastSyncedStateRef.current;
    const nextSnapshot = state;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          await syncStateDiffToCloud(
            cloudProfile.schoolId,
            prevSnapshot,
            nextSnapshot,
            firebaseUser.uid,
            learningOwnerMapRef.current
          );
          if (lastSyncedStateRef.current === prevSnapshot) {
            lastSyncedStateRef.current = nextSnapshot;
          }
          setCloudError(null);
        } catch (error) {
          const parsed = parseCloudErrorMessage(error, 'menyinkronkan perubahan ke cloud');
          setCloudError(parsed.userMessage);
          notify(parsed.userMessage, 'error');
        }
      })();
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [state, firebaseUser, cloudProfile, notify]);

  const currentUser = useMemo<UserAccount | null>(() => {
    if (sessionUserId) {
      const matched = state.users.find((u) => u.id === sessionUserId && u.active);
      if (matched) return matched;
    }
    if (firebaseUser && cloudProfile) {
      const byMemberId = cloudProfile.memberId
        ? state.users.find((u) => u.id === cloudProfile.memberId && u.active)
        : undefined;
      if (byMemberId) return byMemberId;
      const emailLower = (firebaseUser.email ?? '').toLowerCase();
      const byEmail = state.users.find((u) => u.email.toLowerCase() === emailLower && u.active);
      if (byEmail) return byEmail;
      return {
        id: cloudProfile.memberId ?? firebaseUser.uid,
        name: firebaseUser.displayName || emailLower.split('@')[0] || 'Pengguna Google',
        email: emailLower,
        role: cloudProfile.role,
        identifier: firebaseUser.uid.slice(0, 12).toUpperCase(),
        linkedStudentIds: cloudProfile.linkedStudentIds,
        active: true,
      };
    }
    return null;
  }, [state.users, sessionUserId, firebaseUser, cloudProfile]);

  const forceExpireSession = useCallback(
    (reasonMessage: string) => {
      if (auth.currentUser) {
        void signOut(auth);
      }
      cloudReadyRef.current = false;
      lastSyncedStateRef.current = null;
      learningOwnerMapRef.current = createEmptyOwnerMap();
      lmsService.clearSessionMeta();
      setSessionMeta(null);
      setFirebaseUser(null);
      setCloudProfile(null);
      setSessionUserId(null);
      setRecapClassScope('selected');
      setSelectedStudentSubjectId(null);
      setSelectedStudentMeetingId(null);
      setSelectedParentChildId('');
      setSelectedParentSubjectId('all');
      notify(reasonMessage, 'info');
    },
    [notify]
  );

  // Periksa batas waktu sesi otomatis saat aplikasi dimuat, tiap 60 detik, dan saat tab dibuka kembali
  useEffect(() => {
    if (!currentUser || !sessionMeta) return;

    const checkExpiry = () => {
      const check = evaluateSessionExpiry(
        sessionMeta,
        currentUser.role,
        state.config.sessionPolicy
      );
      if (check.expired && check.message) {
        forceExpireSession(check.message);
      }
    };

    checkExpiry();
    const intervalId = window.setInterval(checkExpiry, 60_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkExpiry();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [currentUser, sessionMeta, state.config.sessionPolicy, forceExpireSession]);

  // Catat aktivitas pengguna secara lokal (dibatasi maksimal 1x per 60 detik) untuk idle timeout staff
  useEffect(() => {
    if (!currentUser || !sessionMeta) return;

    const markActive = () => {
      const nowMs = Date.now();
      if (nowMs - lastTouchMsRef.current < 60_000) return;
      lastTouchMsRef.current = nowMs;
      const nowIso = new Date(nowMs).toISOString();
      lmsService.touchSessionLastActive(nowIso);
      setSessionMeta((prev) => (prev ? { ...prev, lastActiveAt: nowIso } : prev));
    };

    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
    for (const evt of events) {
      window.addEventListener(evt, markActive, { passive: true });
    }
    return () => {
      for (const evt of events) {
        window.removeEventListener(evt, markActive);
      }
    };
  }, [currentUser, sessionMeta?.userId]);

  const teacherAssignments = useMemo(() => {
    if (!currentUser || currentUser.role !== 'guru') return [];
    return state.teacherAssignments.filter((ta) => ta.teacherId === currentUser.id);
  }, [state.teacherAssignments, currentUser]);

  const activeTeacherAssignment =
    teacherAssignments.find((ta) => ta.id === selectedTeacherAssignmentId) ??
    teacherAssignments[0];

  const teacherMeetings = useMemo(() => {
    if (!activeTeacherAssignment) return [];
    return state.meetings
      .filter(
        (m) =>
          m.subjectId === activeTeacherAssignment.subjectId &&
          m.classId === activeTeacherAssignment.classId
      )
      .sort((a, b) => a.orderNumber - b.orderNumber);
  }, [state.meetings, activeTeacherAssignment]);

  const activeTeacherMeetingId = teacherMeetings.some((m) => m.id === selectedTeacherMeetingId)
    ? selectedTeacherMeetingId
    : (teacherMeetings[0]?.id ?? '');

  const teacherClassStudents = useMemo(() => {
    if (!activeTeacherAssignment) return [];
    return state.users.filter(
      (u) => u.role === 'siswa' && u.classId === activeTeacherAssignment.classId
    );
  }, [state.users, activeTeacherAssignment]);

  const activeDiscussionMeetingFilter =
    discussionMeetingFilter === 'all' ||
    teacherMeetings.some((m) => m.id === discussionMeetingFilter)
      ? discussionMeetingFilter
      : 'all';

  const teacherDiscussionStats = useMemo(() => {
    if (!activeTeacherAssignment) {
      return { totalCount: 0, byMeetingId: new Map<string, number>() };
    }
    const allThreads = getDiscussionThreads(
      state,
      activeTeacherAssignment.subjectId,
      activeTeacherAssignment.classId
    );
    const byMeetingId = new Map<string, number>();
    for (const thread of allThreads) {
      if (thread.meetingId) {
        byMeetingId.set(thread.meetingId, (byMeetingId.get(thread.meetingId) ?? 0) + 1);
      }
    }
    return { totalCount: allThreads.length, byMeetingId };
  }, [state, activeTeacherAssignment]);

  const teacherGradingPendingByMeetingId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of teacherMeetings) {
      const mMin = getMeetingMinQuizScore(m, state.config.minQuizScore);
      let pending = 0;
      for (const st of teacherClassStudents) {
        const q = state.quizAttempts.find(
          (x) => x.meetingId === m.id && x.studentId === st.id
        );
        if (getQuizVerificationState(q, mMin) === 'pending') {
          pending += 1;
        }
      }
      counts.set(m.id, pending);
    }
    return counts;
  }, [teacherMeetings, teacherClassStudents, state.quizAttempts, state.config.minQuizScore]);

  const studentEnrolledSubjects = useMemo(() => {
    if (!currentUser || currentUser.role !== 'siswa') return [];
    const classId = currentUser.classId ?? '';
    return state.subjects
      .map((sub) => {
        const meetings = state.meetings
          .filter((m) => m.subjectId === sub.id && m.classId === classId && m.active)
          .sort((a, b) => a.orderNumber - b.orderNumber);
        const progressList = computeSubjectMeetingProgress(state, currentUser.id, sub.id, classId);
        const percent = computeOverallSubjectPercent(progressList);
        return {
          subject: sub,
          meetings,
          progressList,
          percent,
        };
      })
      .filter((item) => item.meetings.length > 0);
  }, [state, currentUser]);

  const parentLinkedStudents = useMemo(() => {
    if (!currentUser || currentUser.role !== 'orang_tua') return [];
    return state.users.filter(
      (u) => u.role === 'siswa' && (currentUser.linkedStudentIds ?? []).includes(u.id)
    );
  }, [state.users, currentUser]);

  const activeParentChild =
    parentLinkedStudents.find((s) => s.id === selectedParentChildId) ??
    parentLinkedStudents[0] ??
    null;

  const parentEnrolledSubjects = useMemo(() => {
    if (!activeParentChild) return [];
    const classId = activeParentChild.classId ?? '';
    return state.subjects
      .map((sub) => {
        const meetings = state.meetings.filter(
          (m) => m.subjectId === sub.id && m.classId === classId && m.active
        );
        if (meetings.length === 0) return null;
        const progressList = computeSubjectMeetingProgress(
          state,
          activeParentChild.id,
          sub.id,
          classId
        );
        return {
          subject: sub,
          percent: computeOverallSubjectPercent(progressList),
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [state, activeParentChild]);

  const activeParentSubjectId =
    selectedParentSubjectId === 'all' ||
    parentEnrolledSubjects.some((item) => item.subject.id === selectedParentSubjectId)
      ? selectedParentSubjectId
      : 'all';

  // Pastikan activeNavId selalu valid untuk peran yang login
  useEffect(() => {
    if (!currentUser) return;
    const items = ROLE_NAV_MAP[currentUser.role];
    if (!items.some((item) => item.id === activeNavId)) {
      setActiveNavId(items[0].id);
    }
  }, [currentUser, activeNavId]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const handleLogin = useCallback(
    (
      identifier: string,
      password: string,
      options?: { sharedDevice?: boolean }
    ): { ok: boolean; error?: string } => {
      const result = authenticateUser(state.users, identifier, password);
      if (!result.ok) {
        return { ok: false, error: result.error };
      }
      const nowIso = new Date().toISOString();
      const freshMeta: StoredSessionMeta = {
        userId: result.user.id,
        loginAt: nowIso,
        lastActiveAt: nowIso,
        sharedDevice: Boolean(options?.sharedDevice),
        authMode: 'local',
      };
      lmsService.saveSessionMeta(freshMeta);
      lastTouchMsRef.current = Date.now();
      setSessionMeta(freshMeta);
      setSessionUserId(result.user.id);
      setActiveNavId(ROLE_NAV_MAP[result.user.role][0].id);
      setRecapClassScope('selected');
      setSelectedStudentSubjectId(null);
      setSelectedStudentMeetingId(null);
      setSelectedParentChildId('');
      setSelectedParentSubjectId('all');
      notify(`Selamat datang, ${result.user.name} (${ROLE_LABELS[result.user.role]}).`);
      return { ok: true };
    },
    [state.users, notify]
  );

  const handleGoogleLogin = useCallback(
    async (options?: { sharedDevice?: boolean }): Promise<{ ok: boolean; error?: string }> => {
      try {
        const isShared = Boolean(options?.sharedDevice);
        sharedDevicePrefRef.current = isShared;
        await setPersistence(
          auth,
          isShared ? browserSessionPersistence : browserLocalPersistence
        );
        const cred = await signInWithPopup(auth, googleProvider);
        if (!cred.user.emailVerified) {
          await signOut(auth);
          return {
            ok: false,
            error: 'Email akun Google belum terverifikasi.',
          };
        }
        const nowIso = new Date().toISOString();
        const freshMeta: StoredSessionMeta = {
          userId: cred.user.uid,
          loginAt: nowIso,
          lastActiveAt: nowIso,
          sharedDevice: isShared,
          authMode: 'google',
        };
        lmsService.saveSessionMeta(freshMeta);
        lastTouchMsRef.current = Date.now();
        setSessionUserId(null);
        setSessionMeta(freshMeta);
        notify(`Berhasil masuk dengan akun Google (${cred.user.email}).`);
        return { ok: true };
      } catch (error: unknown) {
        const code =
          error && typeof error === 'object' && 'code' in error
            ? String((error as { code?: unknown }).code)
            : '';
        if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
          return { ok: false };
        }
        if (code === 'auth/popup-blocked') {
          return {
            ok: false,
            error: 'Jendela login Google diblokir browser. Izinkan popup untuk situs ini lalu coba lagi.',
          };
        }
        if (code === 'auth/unauthorized-domain') {
          return {
            ok: false,
            error:
              'Domain situs ini belum didaftarkan di Firebase Console → Authentication → Settings → Authorized domains.',
          };
        }
        return {
          ok: false,
          error: `Gagal masuk dengan akun Google${code ? ` (${code})` : ''}. Silakan coba kembali.`,
        };
      }
    },
    [notify]
  );

  const handlePushAllToCloud = useCallback(async () => {
    if (!firebaseUser || !cloudProfile) {
      notify('Masuk dengan akun Google terlebih dahulu untuk mengunggah data ke cloud.', 'info');
      return;
    }
    setIsCloudBusy(true);
    setCloudError(null);
    try {
      const refreshedProfile = await ensureCloudSessionProfile(firebaseUser, state.config);
      const targetSchoolId = refreshedProfile?.schoolId ?? cloudProfile.schoolId;
      if (refreshedProfile) {
        setCloudProfile({
          role: refreshedProfile.role,
          schoolId: targetSchoolId,
          memberId: refreshedProfile.memberId,
          linkedStudentIds: refreshedProfile.linkedStudentIds,
        });
      }
      const count = await uploadFullStateToCloud(
        targetSchoolId,
        state,
        firebaseUser.uid,
        learningOwnerMapRef.current
      );
      lastSyncedStateRef.current = state;
      cloudReadyRef.current = true;
      setCloudError(null);
      notify(`Berhasil mengunggah ${count} data ke basis data cloud (${targetSchoolId}).`);
    } catch (error) {
      const parsed = parseCloudErrorMessage(error, 'mengunggah data ke cloud');
      setCloudError(parsed.userMessage);
      notify(parsed.userMessage, 'error');
    } finally {
      setIsCloudBusy(false);
    }
  }, [firebaseUser, cloudProfile, state, notify]);

  const handlePullFromCloud = useCallback(async () => {
    if (!firebaseUser || !cloudProfile) {
      notify('Masuk dengan akun Google terlebih dahulu untuk memuat data dari cloud.', 'info');
      return;
    }
    setIsCloudBusy(true);
    setCloudError(null);
    try {
      const loaded = await loadSchoolStateFromCloud(cloudProfile.schoolId, firebaseUser, {
        role: cloudProfile.role,
        memberId: cloudProfile.memberId,
        linkedStudentIds: cloudProfile.linkedStudentIds,
      });
      if (!loaded.isEmpty && loaded.state) {
        learningOwnerMapRef.current = loaded.ownerMap;
        lastSyncedStateRef.current = loaded.state;
        cloudReadyRef.current = true;
        setState(loaded.state);
        const emailLower = (firebaseUser.email ?? '').toLowerCase();
        const matchedUser =
          (cloudProfile.memberId
            ? loaded.state.users.find((u) => u.id === cloudProfile.memberId && u.active)
            : undefined) ??
          loaded.state.users.find((u) => u.email.toLowerCase() === emailLower && u.active);
        if (matchedUser) {
          setSessionUserId(matchedUser.id);
          setActiveNavId(ROLE_NAV_MAP[matchedUser.role][0].id);
        } else {
          setSessionUserId(null);
          setActiveNavId(ROLE_NAV_MAP[cloudProfile.role][0].id);
        }
        setCloudError(null);
        notify('Data terbaru berhasil dimuat dari basis data cloud.');
      } else {
        if (loaded.schoolConfig) {
          const cloudCfg = loaded.schoolConfig;
          setState((prev) => ({
            ...prev,
            config: {
              ...prev.config,
              ...cloudCfg,
            },
          }));
        }
        notify('Basis data cloud sekolah masih kosong. Gunakan "Unggah Data ke Cloud".', 'info');
      }
    } catch (error) {
      const parsed = parseCloudErrorMessage(error, 'memuat ulang data dari cloud');
      setCloudError(parsed.userMessage);
      notify(parsed.userMessage, 'error');
    } finally {
      setIsCloudBusy(false);
    }
  }, [firebaseUser, cloudProfile, notify]);

  const handleLogout = useCallback(() => {
    forceExpireSession('Anda telah keluar dari portal sekolah.');
  }, [forceExpireSession]);

  if (!currentUser) {
    return (
      <>
        <LoginView
          config={state.config}
          onLogin={handleLogin}
          onGoogleLogin={handleGoogleLogin}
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
        onSelectNav={(id) => {
          setActiveNavId(id);
          if (currentUser.role === 'siswa' && id === 'courses') {
            setSelectedStudentSubjectId(null);
            setSelectedStudentMeetingId(null);
          }
        }}
        onLogout={handleLogout}
        renderSubContent={(navId, closeMobileMenu) => {
          if (currentUser.role === 'orang_tua' && navId === 'monitor') {
            const isAllSelected = activeParentSubjectId === 'all';
            return (
              <div className="ml-3 pl-3 border-l border-slate-200 space-y-0.5 py-1">
                <p className="px-2 pb-1 text-[11px] font-medium text-slate-400">
                  Mata Pelajaran ({parentEnrolledSubjects.length})
                </p>
                {parentEnrolledSubjects.length === 0 ? (
                  <p className="px-2 py-1 text-[11px] text-slate-400">
                    Belum ada mata pelajaran aktif
                  </p>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedParentSubjectId('all');
                        setActiveNavId('monitor');
                        closeMobileMenu();
                      }}
                      className={`w-full text-left rounded-lg px-2.5 py-1.5 transition-colors cursor-pointer ${
                        isAllSelected
                          ? 'bg-blue-50/90 text-blue-800'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-xs font-semibold truncate ${
                            isAllSelected ? 'text-blue-800' : 'text-slate-700'
                          }`}
                        >
                          Semua Mata Pelajaran
                        </span>
                        <span className="text-[10px] font-mono text-slate-400 tabular-nums shrink-0">
                          {parentEnrolledSubjects.length}
                        </span>
                      </div>
                    </button>
                    {parentEnrolledSubjects.map((item) => {
                      const isSelected = activeParentSubjectId === item.subject.id;
                      return (
                        <button
                          key={item.subject.id}
                          type="button"
                          onClick={() => {
                            setSelectedParentSubjectId(item.subject.id);
                            setActiveNavId('monitor');
                            closeMobileMenu();
                          }}
                          className={`w-full text-left rounded-lg px-2.5 py-1.5 transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-blue-50/90 text-blue-800'
                              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-xs font-semibold truncate ${
                                isSelected ? 'text-blue-800' : 'text-slate-700'
                              }`}
                            >
                              {item.subject.name}
                            </span>
                            <span className="text-[10px] font-mono text-slate-400 tabular-nums shrink-0">
                              {item.percent}%
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </>
                )}
              </div>
            );
          }

          if (currentUser.role === 'siswa' && navId === 'courses') {
            return (
              <div className="ml-3 pl-3 border-l border-slate-200 space-y-2 py-1">
                {studentEnrolledSubjects.length === 0 ? (
                  <p className="px-2 py-1 text-[11px] text-slate-400">
                    Belum ada mata pelajaran aktif
                  </p>
                ) : (
                  studentEnrolledSubjects.map((bundle) => {
                    const isSubjectActive =
                      selectedStudentSubjectId === bundle.subject.id && !selectedStudentMeetingId;
                    return (
                      <div key={bundle.subject.id} className="space-y-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedStudentSubjectId(bundle.subject.id);
                            setSelectedStudentMeetingId(null);
                            setActiveNavId('courses');
                            closeMobileMenu();
                          }}
                          className={`w-full text-left rounded-lg px-2 py-1.5 transition-colors cursor-pointer ${
                            isSubjectActive
                              ? 'bg-blue-50 text-blue-800'
                              : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold truncate">
                              {bundle.subject.name}
                            </span>
                            <span className="text-[10px] font-mono text-slate-400 tabular-nums shrink-0">
                              {bundle.percent}%
                            </span>
                          </div>
                        </button>

                        <div className="ml-2 pl-2.5 border-l border-slate-200/80 space-y-0.5">
                          {bundle.meetings.map((m) => {
                            const prog = bundle.progressList.find((p) => p.meetingId === m.id);
                            const isLocked = prog ? !prog.isUnlocked : false;
                            const isCompleted = prog?.isCompleted ?? false;
                            const isMeetingActive =
                              selectedStudentSubjectId === bundle.subject.id &&
                              selectedStudentMeetingId === m.id;
                            return (
                              <button
                                key={m.id}
                                type="button"
                                aria-disabled={isLocked}
                                onClick={() => {
                                  if (isLocked) {
                                    notify(
                                      prog?.lockReason ??
                                        `Selesaikan pertemuan sebelumnya untuk membuka Pertemuan ${m.orderNumber}.`,
                                      'info'
                                    );
                                    return;
                                  }
                                  setSelectedStudentSubjectId(bundle.subject.id);
                                  setSelectedStudentMeetingId(m.id);
                                  setActiveNavId('courses');
                                  closeMobileMenu();
                                }}
                                className={`w-full text-left rounded-lg px-2 py-1 transition-colors flex items-center justify-between gap-1.5 ${
                                  isLocked
                                    ? 'text-slate-400 hover:bg-slate-50 cursor-not-allowed'
                                    : isMeetingActive
                                      ? 'bg-blue-50/90 text-blue-800 cursor-pointer'
                                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer'
                                }`}
                              >
                                <span className="text-[11px] font-medium truncate">
                                  P{m.orderNumber}. {m.title}
                                </span>
                                {isLocked ? (
                                  <Lock className="h-3 w-3 text-slate-400 shrink-0" aria-hidden="true" />
                                ) : isCompleted ? (
                                  <CheckCircle2 className="h-3 w-3 text-emerald-600 shrink-0" aria-hidden="true" />
                                ) : (
                                  <span className="text-[10px] font-mono text-slate-400 tabular-nums shrink-0">
                                    {prog?.percent ?? 0}%
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            );
          }

          if (currentUser.role !== 'guru' || !activeTeacherAssignment) {
            return null;
          }
          const subjectName =
            state.subjects.find((s) => s.id === activeTeacherAssignment.subjectId)?.code ?? '';
          const className =
            state.classes.find((c) => c.id === activeTeacherAssignment.classId)?.name ?? '';

          if (navId === 'meetings') {
            return (
              <div className="ml-3 pl-3 border-l border-slate-200 space-y-0.5 py-1">
                <p className="px-2 pb-1 text-[11px] font-medium text-slate-400">
                  Daftar Pertemuan ({teacherMeetings.length}) · {subjectName} {className}
                </p>
                {teacherMeetings.length === 0 ? (
                  <p className="px-2 py-1.5 text-[11px] text-slate-400">
                    Belum ada pertemuan
                  </p>
                ) : (
                  teacherMeetings.map((m) => {
                    const isSelected = activeNavId === 'meetings' && m.id === activeTeacherMeetingId;
                    const comp = getMeetingCompleteness(m);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setSelectedTeacherMeetingId(m.id);
                          setActiveNavId('meetings');
                          closeMobileMenu();
                        }}
                        className={`w-full text-left rounded-lg px-2.5 py-1.5 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-blue-50/90 text-blue-800'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-xs font-semibold truncate ${
                              isSelected ? 'text-blue-800' : 'text-slate-700'
                            }`}
                          >
                            P{m.orderNumber}. {m.title}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400 tabular-nums shrink-0">
                            {comp.filledCount}/{comp.totalCount}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            );
          }

          if (navId === 'grading') {
            return (
              <div className="ml-3 pl-3 border-l border-slate-200 space-y-0.5 py-1">
                <p className="px-2 pb-1 text-[11px] font-medium text-slate-400">
                  Cek & Nilai per Pertemuan
                </p>
                {teacherMeetings.length === 0 ? (
                  <p className="px-2 py-1.5 text-[11px] text-slate-400">
                    Belum ada pertemuan
                  </p>
                ) : (
                  teacherMeetings.map((m) => {
                    const isSelected = activeNavId === 'grading' && m.id === activeTeacherMeetingId;
                    const pendingCount = teacherGradingPendingByMeetingId.get(m.id) ?? 0;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setSelectedTeacherMeetingId(m.id);
                          setActiveNavId('grading');
                          closeMobileMenu();
                        }}
                        className={`w-full text-left rounded-lg px-2.5 py-1.5 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-blue-50/90 text-blue-800'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-xs font-semibold truncate ${
                              isSelected ? 'text-blue-800' : 'text-slate-700'
                            }`}
                          >
                            P{m.orderNumber}. {m.title}
                          </span>
                          {pendingCount > 0 && (
                            <span className="font-mono text-[10px] text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded-full tabular-nums shrink-0">
                              {pendingCount} cek
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            );
          }

          if (navId === 'discussion') {
            const isAllSelected =
              activeNavId === 'discussion' && activeDiscussionMeetingFilter === 'all';
            return (
              <div className="ml-3 pl-3 border-l border-slate-200 space-y-0.5 py-1">
                <p className="px-2 pb-1 text-[11px] font-medium text-slate-400">
                  Diskusi per Pertemuan
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setDiscussionMeetingFilter('all');
                    setActiveNavId('discussion');
                    closeMobileMenu();
                  }}
                  className={`w-full text-left rounded-lg px-2.5 py-1.5 transition-colors cursor-pointer ${
                    isAllSelected
                      ? 'bg-blue-50/90 text-blue-800'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-xs font-semibold truncate ${
                        isAllSelected ? 'text-blue-800' : 'text-slate-700'
                      }`}
                    >
                      Semua Topik
                    </span>
                    <span className="text-[10px] font-mono text-slate-400 tabular-nums shrink-0">
                      {teacherDiscussionStats.totalCount}
                    </span>
                  </div>
                </button>
                {teacherMeetings.map((m) => {
                  const isSelected =
                    activeNavId === 'discussion' && activeDiscussionMeetingFilter === m.id;
                  const threadCount = teacherDiscussionStats.byMeetingId.get(m.id) ?? 0;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setDiscussionMeetingFilter(m.id);
                        setActiveNavId('discussion');
                        closeMobileMenu();
                      }}
                      className={`w-full text-left rounded-lg px-2.5 py-1.5 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50/90 text-blue-800'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-xs font-semibold truncate ${
                            isSelected ? 'text-blue-800' : 'text-slate-700'
                          }`}
                        >
                          P{m.orderNumber}. {m.title}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400 tabular-nums shrink-0">
                          {threadCount}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            );
          }

          if (navId === 'grades') {
            const isAllSelected = activeNavId === 'grades' && recapClassScope === 'all';
            return (
              <div className="ml-3 pl-3 border-l border-slate-200 space-y-0.5 py-1">
                <p className="px-2 pb-1 text-[11px] font-medium text-slate-400">
                  Rekap per Kelas ({teacherAssignments.length})
                </p>
                {teacherAssignments.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setRecapClassScope('all');
                      setActiveNavId('grades');
                      closeMobileMenu();
                    }}
                    className={`w-full text-left rounded-lg px-2.5 py-1.5 transition-colors cursor-pointer ${
                      isAllSelected
                        ? 'bg-blue-50/90 text-blue-800'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-xs font-semibold truncate ${
                          isAllSelected ? 'text-blue-800' : 'text-slate-700'
                        }`}
                      >
                        Semua Kelas
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 tabular-nums shrink-0">
                        {teacherAssignments.length}
                      </span>
                    </div>
                  </button>
                )}
                {teacherAssignments.map((ta) => {
                  const subj = state.subjects.find((s) => s.id === ta.subjectId);
                  const cls = state.classes.find((c) => c.id === ta.classId);
                  const mtgCount = state.meetings.filter(
                    (m) => m.subjectId === ta.subjectId && m.classId === ta.classId
                  ).length;
                  const isSelected =
                    activeNavId === 'grades' &&
                    (recapClassScope === ta.id ||
                      (recapClassScope === 'selected' && ta.id === activeTeacherAssignment.id));
                  return (
                    <button
                      key={ta.id}
                      type="button"
                      onClick={() => {
                        setSelectedTeacherAssignmentId(ta.id);
                        setSelectedTeacherMeetingId('');
                        setDiscussionMeetingFilter('all');
                        setRecapClassScope(ta.id);
                        setActiveNavId('grades');
                        closeMobileMenu();
                      }}
                      className={`w-full text-left rounded-lg px-2.5 py-1.5 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50/90 text-blue-800'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-xs font-semibold truncate ${
                            isSelected ? 'text-blue-800' : 'text-slate-700'
                          }`}
                        >
                          {subj?.code ?? subj?.name} · Kelas {cls?.name}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400 tabular-nums shrink-0">
                          {mtgCount}P
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            );
          }

          return null;
        }}
      >
        {currentUser.role === 'super_admin' && (
          <SuperAdminView
            activeTab={activeNavId}
            currentAdminId={currentUser.id}
            state={state}
            onUpdateState={setState}
            onNotify={notify}
            cloudMode={Boolean(firebaseUser && cloudProfile)}
            cloudUserEmail={firebaseUser?.email ?? ''}
            cloudUserRole={cloudProfile?.role}
            cloudSchoolId={cloudProfile?.schoolId}
            cloudError={cloudError}
            isCloudBusy={isCloudBusy}
            onPushAllToCloud={handlePushAllToCloud}
            onPullFromCloud={handlePullFromCloud}
            onNavigateTab={setActiveNavId}
          />
        )}
        {currentUser.role === 'kepala_sekolah' && (
          activeNavId === 'calendar' ? (
            <EducationCalendarPanel
              currentUser={currentUser}
              state={state}
              onUpdateState={setState}
              onNotify={notify}
            />
          ) : activeNavId === 'announcements' ? (
            <AnnouncementsPanel
              currentUser={currentUser}
              state={state}
              onUpdateState={setState}
              onNotify={notify}
            />
          ) : (
            <PrincipalView state={state} onNotify={notify} />
          )
        )}
        {currentUser.role === 'guru' && (
          activeNavId === 'calendar' ? (
            <EducationCalendarPanel
              currentUser={currentUser}
              state={state}
              onUpdateState={setState}
              onNotify={notify}
            />
          ) : activeNavId === 'announcements' ? (
            <AnnouncementsPanel
              currentUser={currentUser}
              state={state}
              onUpdateState={setState}
              onNotify={notify}
            />
          ) : (
            <TeacherView
              activeTab={activeNavId}
              currentUser={currentUser}
              state={state}
              selectedAssignmentId={activeTeacherAssignment?.id ?? ''}
              onSelectAssignmentId={(id) => {
                setSelectedTeacherAssignmentId(id);
                setSelectedTeacherMeetingId('');
                setDiscussionMeetingFilter('all');
              }}
              selectedMeetingId={activeTeacherMeetingId}
              onSelectMeetingId={setSelectedTeacherMeetingId}
              discussionMeetingFilter={activeDiscussionMeetingFilter}
              onSelectDiscussionMeetingFilter={setDiscussionMeetingFilter}
              recapClassScope={recapClassScope}
              onSelectRecapClassScope={setRecapClassScope}
              onUpdateState={setState}
              onNotify={notify}
              onNavigateTab={setActiveNavId}
            />
          )
        )}
        {currentUser.role === 'siswa' && (
          activeNavId === 'calendar' ? (
            <EducationCalendarPanel
              currentUser={currentUser}
              state={state}
              onUpdateState={setState}
              onNotify={notify}
            />
          ) : activeNavId === 'announcements' ? (
            <AnnouncementsPanel
              currentUser={currentUser}
              state={state}
              onUpdateState={setState}
              onNotify={notify}
            />
          ) : (
            <StudentView
              currentUser={currentUser}
              state={state}
              selectedSubjectId={selectedStudentSubjectId}
              onSelectSubjectId={setSelectedStudentSubjectId}
              selectedMeetingId={selectedStudentMeetingId}
              onSelectMeetingId={setSelectedStudentMeetingId}
              onUpdateState={setState}
              onNotify={notify}
              onNavigateTab={setActiveNavId}
            />
          )
        )}
        {currentUser.role === 'orang_tua' && (
          activeNavId === 'calendar' ? (
            <EducationCalendarPanel
              currentUser={currentUser}
              state={state}
              onUpdateState={setState}
              onNotify={notify}
            />
          ) : activeNavId === 'announcements' ? (
            <AnnouncementsPanel
              currentUser={currentUser}
              state={state}
              onUpdateState={setState}
              onNotify={notify}
            />
          ) : (
            <ParentView
              currentUser={currentUser}
              state={state}
              selectedChildId={activeParentChild?.id ?? ''}
              onSelectChildId={(id) => {
                setSelectedParentChildId(id);
                setSelectedParentSubjectId('all');
              }}
              selectedSubjectId={activeParentSubjectId}
            />
          )
        )}
      </AppShell>
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}
