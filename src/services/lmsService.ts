import { INITIAL_LMS_STATE, SEED_DEMO_IDS } from '../data/seedData';
import type { LMSState, UserRole } from '../types/lms';
import {
  DEFAULT_USER_PASSWORD,
  deriveUsernameFromEmail,
  hashPasswordLocal,
} from '../utils/lmsLogic';

const STORAGE_KEY = 'lms_sekolah_ringan_state_v1';
const SESSION_KEY = 'lms_sekolah_ringan_session_v1';

/**
 * Lapisan layanan data LMS Sekolah Ringan.
 * Saat ini menggunakan localStorage agar aplikasi ringan & langsung berjalan offline/demo.
 * Untuk menghubungkan ke Supabase/PostgreSQL atau Firebase Firestore di masa depan,
 * cukup ganti implementasi fungsi loadState/saveState di berkas ini.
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
      return {
        ...parsed,
        config: {
          ...parsed.config,
          schoolLogoUrl: parsed.config.schoolLogoUrl ?? '',
        },
        users: parsed.users.map((u) => ({
          ...u,
          username: u.username || deriveUsernameFromEmail(u.email),
          passwordHash: u.passwordHash || defaultHash,
        })),
      };
    } catch {
      return structuredClone(INITIAL_LMS_STATE);
    }
  },

  saveState(state: LMSState): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Abaikan kegagalan quota storage pada mode privat
    }
  },

  resetDemoState(): LMSState {
    const fresh = structuredClone(INITIAL_LMS_STATE);
    this.saveState(fresh);
    return fresh;
  },

  loadSessionUserId(): string | null {
    try {
      return localStorage.getItem(SESSION_KEY);
    } catch {
      return null;
    }
  },

  saveSessionUserId(userId: string | null): void {
    try {
      if (userId) {
        localStorage.setItem(SESSION_KEY, userId);
      } else {
        localStorage.removeItem(SESSION_KEY);
      }
    } catch {
      // Abaikan kegagalan storage
    }
  },

  getDemoUserIdByRole(role: UserRole): string {
    return SEED_DEMO_IDS[role];
  },
};
