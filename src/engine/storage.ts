import type { ModeId } from './gameMachine';
import type { PrimeOrder } from './deck';

export const STORAGE_KEY = 'dobble:v1:state';
export const CURRENT_SCHEMA_VERSION = 1;

export interface ModeRecord {
  bestTimeMs: number | null;
  bestStreak: number;
  pureClears: number;
  totalClears: number;
  updatedAt: string;
}

export interface PersistedState {
  schemaVersion: number;
  muted: boolean;
  lastModeId: ModeId;
  hasCompletedTutorial: boolean;
  records: Record<string, ModeRecord>;
  /** Preserve unknown future keys on rollback */
  [extra: string]: unknown;
}

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

const memoryFallback = new Map<string, string>();

const defaultMemoryStorage: StorageLike = {
  getItem: (key) => memoryFallback.get(key) ?? null,
  setItem: (key, value) => {
    memoryFallback.set(key, value);
  },
};

function resolveStorage(customStorage?: StorageLike): StorageLike {
  if (customStorage) return customStorage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const probe = '__dobble_probe__';
      window.localStorage.setItem(probe, '1');
      window.localStorage.removeItem(probe);
      return window.localStorage;
    }
  } catch {
    // Private browsing / restricted WebView fallback
  }
  return defaultMemoryStorage;
}

export function makeRecordKey(modeId: ModeId, orderQ: PrimeOrder, deckSize: number): string {
  return `${modeId}:q${orderQ}:n${deckSize}`;
}

export function createDefaultPersistedState(): PersistedState {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    muted: false,
    lastModeId: 'classic',
    hasCompletedTutorial: false,
    records: {},
  };
}

function isValidModeId(val: unknown): val is ModeId {
  return val === 'tutorial' || val === 'quick' || val === 'classic';
}

function sanitizeRecord(raw: unknown): ModeRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const bestTimeMs = typeof r.bestTimeMs === 'number' && Number.isFinite(r.bestTimeMs) && r.bestTimeMs >= 0
    ? r.bestTimeMs
    : null;
  const bestStreak = typeof r.bestStreak === 'number' && Number.isFinite(r.bestStreak) && r.bestStreak >= 0
    ? Math.floor(r.bestStreak)
    : 0;
  const pureClears = typeof r.pureClears === 'number' && Number.isFinite(r.pureClears) && r.pureClears >= 0
    ? Math.floor(r.pureClears)
    : 0;
  const totalClears = typeof r.totalClears === 'number' && Number.isFinite(r.totalClears) && r.totalClears >= 0
    ? Math.floor(r.totalClears)
    : 0;
  const updatedAt = typeof r.updatedAt === 'string' ? r.updatedAt : new Date(0).toISOString();
  return { bestTimeMs, bestStreak, pureClears, totalClears, updatedAt };
}

export function loadPersistedState(customStorage?: StorageLike): PersistedState {
  const storage = resolveStorage(customStorage);
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultPersistedState();
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return createDefaultPersistedState();
    }

    const obj = parsed as Record<string, unknown>;
    const sanitizedRecords: Record<string, ModeRecord> = {};
    if (obj.records && typeof obj.records === 'object' && !Array.isArray(obj.records)) {
      for (const [key, val] of Object.entries(obj.records as Record<string, unknown>)) {
        const clean = sanitizeRecord(val);
        if (clean) sanitizedRecords[key] = clean;
      }
    }

    return {
      ...obj,
      schemaVersion: typeof obj.schemaVersion === 'number' ? obj.schemaVersion : CURRENT_SCHEMA_VERSION,
      muted: typeof obj.muted === 'boolean' ? obj.muted : false,
      lastModeId: isValidModeId(obj.lastModeId) ? obj.lastModeId : 'classic',
      hasCompletedTutorial: typeof obj.hasCompletedTutorial === 'boolean' ? obj.hasCompletedTutorial : false,
      records: sanitizedRecords,
    };
  } catch {
    return createDefaultPersistedState();
  }
}

export function savePersistedState(state: PersistedState, customStorage?: StorageLike): void {
  const storage = resolveStorage(customStorage);
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // QuotaExceededError or SecurityError -> fallback silently
    defaultMemoryStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }
}

export interface RecordRunResult {
  nextState: PersistedState;
  isNewBestTime: boolean;
  record: ModeRecord;
}

export function recordCompletedRun(
  prevState: PersistedState,
  run: {
    modeId: ModeId;
    orderQ: PrimeOrder;
    deckSize: number;
    elapsedMs: number;
    maxStreak: number;
    assisted: boolean;
    nowIso?: string;
  },
): RecordRunResult {
  const key = makeRecordKey(run.modeId, run.orderQ, run.deckSize);
  const existing = prevState.records[key];
  const prevBest = existing?.bestTimeMs ?? null;

  // Assisted (hint-used) runs never overwrite pure personal best time
  const isNewBestTime = !run.assisted && (prevBest === null || run.elapsedMs < prevBest);
  const nextBestTimeMs = isNewBestTime ? Math.round(run.elapsedMs) : prevBest;

  const nextRecord: ModeRecord = {
    bestTimeMs: nextBestTimeMs,
    bestStreak: Math.max(existing?.bestStreak ?? 0, run.maxStreak),
    pureClears: (existing?.pureClears ?? 0) + (run.assisted ? 0 : 1),
    totalClears: (existing?.totalClears ?? 0) + 1,
    updatedAt: run.nowIso ?? new Date().toISOString(),
  };

  const nextState: PersistedState = {
    ...prevState,
    hasCompletedTutorial: prevState.hasCompletedTutorial || run.modeId === 'tutorial',
    records: {
      ...prevState.records,
      [key]: nextRecord,
    },
  };

  return {
    nextState,
    isNewBestTime,
    record: nextRecord,
  };
}
