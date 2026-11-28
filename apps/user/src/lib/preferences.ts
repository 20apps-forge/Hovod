export type ThemeMode = 'dark' | 'light';

export const THEME_STORAGE_KEY = 'streamdock_user_theme';
export const HISTORY_STORAGE_KEY = 'streamdock_history';
export const WATCH_LATER_STORAGE_KEY = 'streamdock_watch_later';
export const LIKED_STORAGE_KEY = 'streamdock_liked';
export const UNLOCKED_STORAGE_KEY = 'streamdock_unlocked';
export const VIEWER_IDENTITY_STORAGE_KEY = 'streamdock_viewer_identity';

export interface LibraryEntry {
  playbackId: string;
  title: string;
  thumbnailUrl?: string | null;
  durationSec?: number | null;
  durationLabel?: string | null;
  qualityLabel?: string | null;
  category?: string | null;
  channelName?: string | null;
  viewsCount?: number | null;
  rating?: number | null;
  timeAgo?: string | null;
  price?: number | null;
  paid?: boolean | null;
  savedAt: number;
}

export interface ViewerIdentity {
  name: string;
  email: string;
}

export function normalizeTheme(value: unknown): ThemeMode {
  return value === 'light' ? 'light' : 'dark';
}

export function readStoredTheme(storage?: Pick<Storage, 'getItem'>): ThemeMode {
  try {
    const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!target) return 'dark';
    return normalizeTheme(target.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'dark';
  }
}

export function writeStoredTheme(theme: ThemeMode, storage?: Pick<Storage, 'setItem'>): boolean {
  try {
    const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!target) return false;
    target.setItem(THEME_STORAGE_KEY, theme);
    return true;
  } catch {
    return false;
  }
}

export function readUnlockedIds(storage?: Pick<Storage, 'getItem'>): Set<string> {
  try {
    const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!target) return new Set();
    const raw = target.getItem(UNLOCKED_STORAGE_KEY) || target.getItem('tubex_unlocked');
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.map((v) => String(v)));
  } catch {
    return new Set();
  }
}

export function isVideoUnlocked(playbackId: string, storage?: Pick<Storage, 'getItem'>): boolean {
  return readUnlockedIds(storage).has(playbackId);
}

export function unlockVideoId(
  playbackId: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): boolean {
  try {
    const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!target) return false;
    const set = readUnlockedIds(target);
    set.add(playbackId);
    target.setItem(UNLOCKED_STORAGE_KEY, JSON.stringify([...set]));
    return true;
  } catch {
    return false;
  }
}

export function readLibraryEntries(key: string, storage?: Pick<Storage, 'getItem'>): LibraryEntry[] {
  try {
    const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!target) return [];
    const raw = target.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is LibraryEntry =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as LibraryEntry).playbackId === 'string' &&
        typeof (item as LibraryEntry).title === 'string' &&
        typeof (item as LibraryEntry).savedAt === 'number',
    );
  } catch {
    return [];
  }
}

export function writeLibraryEntries(
  key: string,
  entries: LibraryEntry[],
  storage?: Pick<Storage, 'setItem'>,
): boolean {
  try {
    const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!target) return false;
    target.setItem(key, JSON.stringify(entries.slice(0, 100)));
    return true;
  } catch {
    return false;
  }
}

export function upsertLibraryEntry(
  key: string,
  entry: Omit<LibraryEntry, 'savedAt'> & { savedAt?: number },
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): boolean {
  const existing = readLibraryEntries(key, storage);
  const next: LibraryEntry[] = [
    { ...entry, savedAt: entry.savedAt ?? Date.now() },
    ...existing.filter((item) => item.playbackId !== entry.playbackId),
  ];
  return writeLibraryEntries(key, next, storage);
}

export function clearLibraryEntries(key: string, storage?: Pick<Storage, 'removeItem'>): boolean {
  try {
    const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!target) return false;
    target.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function readViewerIdentity(storage?: Pick<Storage, 'getItem'>): ViewerIdentity | null {
  try {
    const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!target) return null;
    const raw = target.getItem(VIEWER_IDENTITY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ViewerIdentity> | null;
    if (
      parsed &&
      typeof parsed.name === 'string' &&
      parsed.name.trim() &&
      typeof parsed.email === 'string' &&
      parsed.email.includes('@')
    ) {
      return { name: parsed.name.trim(), email: parsed.email.trim() };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeViewerIdentity(
  identity: ViewerIdentity,
  storage?: Pick<Storage, 'setItem'>,
): boolean {
  try {
    const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!target) return false;
    target.setItem(
      VIEWER_IDENTITY_STORAGE_KEY,
      JSON.stringify({ name: identity.name.trim(), email: identity.email.trim() }),
    );
    return true;
  } catch {
    return false;
  }
}
