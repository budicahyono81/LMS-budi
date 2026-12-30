import { INITIAL_LMS_STATE } from '../data/seedData';
import type { LMSState, StoredSessionMeta, SystemSnapshotMeta } from '../types/lms';
import {
  DEFAULT_USER_PASSWORD,
  deriveUsernameFromEmail,
  hashPasswordLocal,
  normalizeSessionPolicy,
} from '../utils/lmsLogic';
import {
  APP_VERSION,
  CURRENT_SCHEMA_VERSION,
  MAX_SAFETY_SNAPSHOTS,
  migrateLMSState,
} from '../utils/versioning';

const STORAGE_KEY = 'lms_sekolah_ringan_state_v1';
const SESSION_KEY = 'lms_sekolah_ringan_session_v1';
const SNAPSHOTS_KEY = 'lms_sekolah_ringan_snapshots_v1';

interface StoredSnapshotEntry {
  meta: SystemSnapshotMeta;
  serializedState: string;
}

function readSnapshotEntries(): StoredSnapshotEntry[] {
  try {
    const raw = localStorage.getItem(SNAPSHOTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredSnapshotEntry[]) : [];
  } catch {
    return [];
  }
}

function writeSnapshotEntries(entries: StoredSnapshotEntry[]): boolean {
  try {
    localStorage.setItem(SNAPSHOTS_KEY, JSON.stringify(entries));
    return true;
  } catch {
    return false;
  }
}

function computeByteSize(text: string): number {
  try {
    return new Blob([text]).size;
  } catch {
    return text.length;
  }
}

/**
 * Lapisan layanan data LMS Pawitikra.
 * Saat ini menggunakan localStorage perangkat lokal dengan dukungan migrasi skema otomatis
 * dan titik pemulihan (snapshot) sebelum patch/restore.
 * Untuk penggunaan produksi multi-perangkat (700+ pengguna aktif bersamaan),
 * ganti implementasi loadState/saveState di berkas ini ke API server (PostgreSQL/Supabase/Firebase).
 */
export const lmsService = {
  loadState(): LMSState {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return structuredClone(INITIAL_LMS_STATE);
      }
      const parsed = JSON.parse(raw) as LMSState;
      if (!parsed || !parsed.config || !Array.isArray(parsed.users) || !Array.isArray(parsed.meetings)) {
        return structuredClone(INITIAL_LMS_STATE);
      }

      const defaultHash = hashPasswordLocal(DEFAULT_USER_PASSWORD);
      const normalizedBase: LMSState = {
        ...parsed,
        config: {
          ...parsed.config,
          schoolLogoUrl: parsed.config.schoolLogoUrl ?? '',
          sessionPolicy: normalizeSessionPolicy(parsed.config.sessionPolicy),
        },
        users: parsed.users.map((u) => ({
          ...u,
          username: u.username || deriveUsernameFromEmail(u.email),
          passwordHash: u.passwordHash || defaultHash,
        })),
        discussionThreads: Array.isArray(parsed.discussionThreads) ? parsed.discussionThreads : [],
        announcements: Array.isArray(parsed.announcements) ? parsed.announcements : [],
        calendarEvents: Array.isArray(parsed.calendarEvents) ? parsed.calendarEvents : [],
      };

      const migration = migrateLMSState(normalizedBase);
      if (migration.appliedMigrations.length > 0) {
        // Simpan salinan pengaman otomatis sebelum menyimpan hasil migrasi
        this.saveSnapshot(
          parsed,
          `Salinan otomatis sebelum migrasi v${migration.fromVersion} → v${migration.toVersion}`,
          'pre_patch'
        );
      }
      if (migration.changed) {
        this.saveState(migration.state);
      }
      return migration.state;
    } catch {
      return structuredClone(INITIAL_LMS_STATE);
    }
  },

  saveState(state: LMSState): { ok: boolean; error?: string } {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return { ok: true };
    } catch {
      return {
        ok: false,
        error:
          'Penyimpanan lokal browser penuh (±5 MB). Unduh cadangan laporan dan migrasikan ke basis data server.',
      };
    }
  },

  listSnapshots(): SystemSnapshotMeta[] {
    return readSnapshotEntries()
      .map((e) => e.meta)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  saveSnapshot(
    state: LMSState,
    label: string,
    reason: SystemSnapshotMeta['reason']
  ): { ok: boolean; snapshot?: SystemSnapshotMeta; error?: string } {
    try {
      const serializedState = JSON.stringify(state);
      const nowIso = new Date().toISOString();
      const meta: SystemSnapshotMeta = {
        id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: label.trim() || 'Titik pemulihan',
        reason,
        createdAt: nowIso,
        appVersion: state.appVersion ?? APP_VERSION,
        schemaVersion: state.schemaVersion ?? CURRENT_SCHEMA_VERSION,
        sizeBytes: computeByteSize(serializedState),
      };

      const existing = readSnapshotEntries().sort((a, b) =>
        b.meta.createdAt.localeCompare(a.meta.createdAt)
      );
      const nextEntries = [{ meta, serializedState }, ...existing].slice(0, MAX_SAFETY_SNAPSHOTS);

      if (writeSnapshotEntries(nextEntries)) {
        return { ok: true, snapshot: meta };
      }
      // Coba simpan hanya 1 snapshot terbaru bila kuota lokal mulai sempit
      if (writeSnapshotEntries([{ meta, serializedState }])) {
        return { ok: true, snapshot: meta };
      }
      return {
        ok: false,
        error:
          'Ruang penyimpanan browser tidak cukup untuk menyimpan titik pemulihan lokal. Unduh Backup (.json) secara manual.',
      };
    } catch {
      return {
        ok: false,
        error: 'Gagal membuat titik pemulihan lokal.',
      };
    }
  },

  loadSnapshotState(snapshotId: string): LMSState | null {
    const entry = readSnapshotEntries().find((e) => e.meta.id === snapshotId);
    if (!entry) return null;
    try {
      const parsed = JSON.parse(entry.serializedState) as LMSState;
      return migrateLMSState(parsed).state;
    } catch {
      return null;
    }
  },

  deleteSnapshot(snapshotId: string): void {
    const next = readSnapshotEntries().filter((e) => e.meta.id !== snapshotId);
    writeSnapshotEntries(next);
  },

  loadSessionMeta(): StoredSessionMeta | null {
    const parseRaw = (raw: string | null, defaultShared: boolean): StoredSessionMeta | null => {
      if (!raw) return null;
      try {
        if (raw.startsWith('{')) {
          const parsed = JSON.parse(raw) as Partial<StoredSessionMeta>;
          if (typeof parsed.userId === 'string' && parsed.userId) {
            const nowIso = new Date().toISOString();
            return {
              userId: parsed.userId,
              loginAt: typeof parsed.loginAt === 'string' ? parsed.loginAt : nowIso,
              lastActiveAt: typeof parsed.lastActiveAt === 'string' ? parsed.lastActiveAt : nowIso,
              sharedDevice: Boolean(parsed.sharedDevice ?? defaultShared),
              authMode: parsed.authMode === 'google' ? 'google' : 'local',
            };
          }
          return null;
        }
        // Kompatibilitas sesi lama (string userId saja)
        const nowIso = new Date().toISOString();
        return {
          userId: raw,
          loginAt: nowIso,
          lastActiveAt: nowIso,
          sharedDevice: defaultShared,
          authMode: 'local',
        };
      } catch {
        return null;
      }
    };

    try {
      const fromSession = parseRaw(sessionStorage.getItem(SESSION_KEY), true);
      if (fromSession) return fromSession;
      return parseRaw(localStorage.getItem(SESSION_KEY), false);
    } catch {
      return null;
    }
  },

  saveSessionMeta(meta: StoredSessionMeta | null): void {
    try {
      localStorage.removeItem(SESSION_KEY);
      sessionStorage.removeItem(SESSION_KEY);
      if (!meta) return;
      const serialized = JSON.stringify(meta);
      if (meta.sharedDevice) {
        sessionStorage.setItem(SESSION_KEY, serialized);
      } else {
        localStorage.setItem(SESSION_KEY, serialized);
      }
    } catch {
      // Abaikan kegagalan storage
    }
  },

  touchSessionLastActive(nowIso: string = new Date().toISOString()): void {
    const current = this.loadSessionMeta();
    if (!current) return;
    this.saveSessionMeta({ ...current, lastActiveAt: nowIso });
  },

  clearSessionMeta(): void {
    this.saveSessionMeta(null);
  },

  loadSessionUserId(): string | null {
    return this.loadSessionMeta()?.userId ?? null;
  },

  saveSessionUserId(userId: string | null): void {
    if (!userId) {
      this.clearSessionMeta();
      return;
    }
    const existing = this.loadSessionMeta();
    const nowIso = new Date().toISOString();
    if (existing && existing.userId === userId) {
      this.saveSessionMeta({ ...existing, lastActiveAt: nowIso });
      return;
    }
    this.saveSessionMeta({
      userId,
      loginAt: nowIso,
      lastActiveAt: nowIso,
      sharedDevice: false,
      authMode: 'local',
    });
  },
};
