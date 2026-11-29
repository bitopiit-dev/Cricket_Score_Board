import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export type Lang = 'bn' | 'en';
/** 'neon' is the dark theme with the stadium-broadcast look on top (the `neon` class). */
export type Theme = 'system' | 'light' | 'dark' | 'neon';

/** Match alerts this phone asked for (see src/push/client.ts); null when off. */
export interface PushPrefs {
  /** Tournament team ids; empty means every team. */
  teams: string[];
  /** 'key': start, wickets, fifties, innings break and result. 'result': the result only. */
  level: 'key' | 'result';
}

interface PrefsState {
  lang: Lang;
  /** Show numbers in Bengali digits when the language is Bengali. */
  bengaliDigits: boolean;
  theme: Theme;
  /** The viewer's own team, shown first on Home; null for none. */
  favoriteTeam: string | null;
  push: PushPrefs | null;
  /** Play the bat-and-crowd sound when the installed app is opened from its icon. */
  launchSound: boolean;
  setLang: (lang: Lang) => void;
  setBengaliDigits: (on: boolean) => void;
  setTheme: (theme: Theme) => void;
  setFavoriteTeam: (id: string | null) => void;
  setPush: (push: PushPrefs | null) => void;
  setLaunchSound: (on: boolean) => void;
}

/** localStorage that never throws (private mode, blocked storage). */
const safeStorage = createJSONStorage(() => ({
  getItem: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  setItem: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* ignore */
    }
  },
  removeItem: (k: string) => {
    try {
      localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
  },
}));

export const usePrefs = create<PrefsState>()(
  persist(
    (set) => ({
      lang: 'bn',
      bengaliDigits: true,
      theme: 'system',
      favoriteTeam: null,
      push: null,
      launchSound: true,
      setLang: (lang) => set({ lang }),
      setBengaliDigits: (bengaliDigits) => set({ bengaliDigits }),
      setTheme: (theme) => set({ theme }),
      setFavoriteTeam: (favoriteTeam) => set({ favoriteTeam }),
      setPush: (push) => set({ push }),
      setLaunchSound: (launchSound) => set({ launchSound }),
    }),
    { name: 'csb-prefs', storage: safeStorage },
  ),
);
