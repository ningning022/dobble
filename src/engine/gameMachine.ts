import { dealDeck, findCommonSymbol, type Card, type PrimeOrder } from './deck';
import { generateRandomSeed } from './prng';

export type ModeId = 'tutorial' | 'quick' | 'classic';

export interface GameModeConfig {
  id: ModeId;
  label: string;
  shortLabel: string;
  description: string;
  orderQ: PrimeOrder;
  deckSize: number;
  symbolsPerCard: number;
  isTutorial: boolean;
}

export const GAME_MODES: readonly GameModeConfig[] = [
  {
    id: 'tutorial',
    label: '入门引导',
    shortLabel: '入门 4图·13张',
    description: '4 个图案 / 13 张牌，1 分钟熟悉无视大小和角度找相同的规则',
    orderQ: 3,
    deckSize: 13,
    symbolsPerCard: 4,
    isTutorial: true,
  },
  {
    id: 'quick',
    label: '经典快局',
    shortLabel: '快局 8图·15张',
    description: '标准 8 图案牌面，抽取 15 张牌，随时随地 1 分钟刷一把',
    orderQ: 7,
    deckSize: 15,
    symbolsPerCard: 8,
    isTutorial: false,
  },
  {
    id: 'classic',
    label: '经典标准',
    shortLabel: '经典 8图·55张',
    description: '完整 55 张实体盒装规格，8 个图案，连续拍空整副牌堆',
    orderQ: 7,
    deckSize: 55,
    symbolsPerCard: 8,
    isTutorial: false,
  },
] as const;

export function getModeConfig(modeId: ModeId): GameModeConfig {
  return GAME_MODES.find((m) => m.id === modeId) ?? GAME_MODES[2]!;
}

export type GameStatus = 'idle' | 'playing' | 'paused' | 'finished';

export type GameEventType =
  | 'init'
  | 'match'
  | 'wrong'
  | 'cooldown_ignored'
  | 'hint'
  | 'pause'
  | 'resume'
  | 'finish';

export interface GameEvent {
  type: GameEventType;
  atMs: number;
  roundId: number;
  symbolId?: number;
  cooldownMs?: number;
  reactionMs?: number;
  cardSide?: 'hand' | 'deck';
}

export interface GameState {
  modeId: ModeId;
  orderQ: PrimeOrder;
  deckSize: number;
  seed: number;
  status: GameStatus;
  cards: readonly Card[];
  symbolMap: readonly number[];
  /** Index into cards for the player's current top hand card */
  playerCardIndex: number;
  /** Index into cards for the center deck top card (equals cards.length when finished) */
  deckCardIndex: number;
  /** Monotonic counter incremented on every match or game reset */
  roundId: number;
  /** Total active play milliseconds (excludes paused intervals) */
  elapsedMs: number;
  /** Monotonic timestamp of the start of the active playing slice */
  activeSinceMs: number | null;
  /** Monotonic timestamp of when the current round became visible */
  roundStartedAtMs: number | null;
  streak: number;
  maxStreak: number;
  mistakes: number;
  hintsUsed: number;
  assisted: boolean;
  hintActiveRoundId: number | null;
  cooldownUntilMs: number;
  cooldownDurationMs: number;
  recentWrongTimestamps: readonly number[];
  lastEvent: GameEvent;
  /** Recent diagnostic events for ?debug=1 inspection */
  debugLog: readonly GameEvent[];
}

const WRONG_WINDOW_MS = 2500;
const COOLDOWN_STEPS_MS = [400, 1000, 2000] as const;
const MAX_DEBUG_LOG = 80;

export function getTotalMatches(state: Pick<GameState, 'cards'>): number {
  return Math.max(0, state.cards.length - 1);
}

export function getCompletedMatches(state: Pick<GameState, 'deckCardIndex'>): number {
  return Math.max(0, state.deckCardIndex - 1);
}

export function getRemainingCards(state: Pick<GameState, 'cards' | 'deckCardIndex'>): number {
  return Math.max(0, state.cards.length - state.deckCardIndex);
}

export function getActiveMatchSymbolId(state: Pick<GameState, 'cards' | 'playerCardIndex' | 'deckCardIndex' | 'status'>): number | null {
  if (state.status === 'finished' || state.deckCardIndex >= state.cards.length) {
    return null;
  }
  const handCard = state.cards[state.playerCardIndex];
  const deckCard = state.cards[state.deckCardIndex];
  if (!handCard || !deckCard) return null;
  return findCommonSymbol(handCard, deckCard);
}

export function getElapsedMs(state: GameState, nowMs: number): number {
  if (state.status === 'playing' && state.activeSinceMs !== null) {
    return state.elapsedMs + Math.max(0, nowMs - state.activeSinceMs);
  }
  return state.elapsedMs;
}

export function isCooldownActive(state: Pick<GameState, 'cooldownUntilMs'>, nowMs: number): boolean {
  return nowMs < state.cooldownUntilMs;
}

export function getCooldownRemainingMs(state: Pick<GameState, 'cooldownUntilMs'>, nowMs: number): number {
  return Math.max(0, state.cooldownUntilMs - nowMs);
}

function appendEvent(log: readonly GameEvent[], event: GameEvent): readonly GameEvent[] {
  const next = [...log, event];
  return next.length > MAX_DEBUG_LOG ? next.slice(next.length - MAX_DEBUG_LOG) : next;
}

export function createGameState(options: {
  modeId: ModeId;
  seed?: number;
  nowMs?: number;
  totalVisualSymbols?: number;
}): GameState {
  const config = getModeConfig(options.modeId);
  const seed = options.seed ?? generateRandomSeed();
  const nowMs = options.nowMs ?? 0;

  const dealt = dealDeck({
    orderQ: config.orderQ,
    deckSize: config.deckSize,
    seed,
    totalVisualSymbols: options.totalVisualSymbols ?? 57,
  });

  const initEvent: GameEvent = {
    type: 'init',
    atMs: nowMs,
    roundId: 1,
  };

  return {
    modeId: config.id,
    orderQ: config.orderQ,
    deckSize: config.deckSize,
    seed,
    status: 'idle',
    cards: dealt.cards,
    symbolMap: dealt.symbolMap,
    playerCardIndex: 0,
    deckCardIndex: 1,
    roundId: 1,
    elapsedMs: 0,
    activeSinceMs: null,
    roundStartedAtMs: null,
    streak: 0,
    maxStreak: 0,
    mistakes: 0,
    hintsUsed: 0,
    assisted: false,
    hintActiveRoundId: null,
    cooldownUntilMs: 0,
    cooldownDurationMs: 0,
    recentWrongTimestamps: [],
    lastEvent: initEvent,
    debugLog: [initEvent],
  };
}

/**
 * Processes a symbol tap on either visible card.
 * Rejects stale roundIds and ignores taps during active cooldown without resetting it.
 */
export function submitSymbolTap(
  state: GameState,
  input: {
    symbolId: number;
    roundId: number;
    nowMs: number;
    cardSide: 'hand' | 'deck';
  },
): GameState {
  const { symbolId, roundId, nowMs, cardSide } = input;

  if (state.status === 'paused' || state.status === 'finished') {
    return state;
  }

  // Drop stale clicks from transitioning cards
  if (roundId !== state.roundId) {
    return state;
  }

  // Cooldown active: ignore without extending cooldown timer
  if (nowMs < state.cooldownUntilMs) {
    const ignoredEvent: GameEvent = {
      type: 'cooldown_ignored',
      atMs: nowMs,
      roundId: state.roundId,
      symbolId,
      cardSide,
    };
    return {
      ...state,
      lastEvent: ignoredEvent,
      debugLog: appendEvent(state.debugLog, ignoredEvent),
    };
  }

  const target = getActiveMatchSymbolId(state);
  if (target === null) return state;

  // Start clock on the first symbol interaction if currently idle
  const baseElapsed = state.status === 'playing' && state.activeSinceMs !== null
    ? state.elapsedMs + Math.max(0, nowMs - state.activeSinceMs)
    : state.elapsedMs;

  if (symbolId === target) {
    const nextPlayerIndex = state.deckCardIndex;
    const nextDeckIndex = state.deckCardIndex + 1;
    const isFinished = nextDeckIndex >= state.cards.length;
    const nextStreak = state.streak + 1;
    const nextMaxStreak = Math.max(state.maxStreak, nextStreak);
    const reactionMs = state.roundStartedAtMs !== null ? Math.max(0, nowMs - state.roundStartedAtMs) : 0;

    const event: GameEvent = {
      type: isFinished ? 'finish' : 'match',
      atMs: nowMs,
      roundId: state.roundId,
      symbolId,
      reactionMs,
      cardSide,
    };

    return {
      ...state,
      status: isFinished ? 'finished' : 'playing',
      playerCardIndex: nextPlayerIndex,
      deckCardIndex: nextDeckIndex,
      roundId: state.roundId + 1,
      elapsedMs: baseElapsed,
      activeSinceMs: isFinished ? null : nowMs,
      roundStartedAtMs: isFinished ? null : nowMs,
      streak: nextStreak,
      maxStreak: nextMaxStreak,
      hintActiveRoundId: null,
      lastEvent: event,
      debugLog: appendEvent(state.debugLog, event),
    };
  }

  // Wrong symbol tap -> progressive dynamic cooldown (0.4s -> 1.0s -> 2.0s)
  const recentWrongs = state.recentWrongTimestamps.filter((ts) => nowMs - ts <= WRONG_WINDOW_MS);
  const stepIndex = Math.min(recentWrongs.length, COOLDOWN_STEPS_MS.length - 1);
  const cooldownMs = COOLDOWN_STEPS_MS[stepIndex]!;

  const wrongEvent: GameEvent = {
    type: 'wrong',
    atMs: nowMs,
    roundId: state.roundId,
    symbolId,
    cooldownMs,
    cardSide,
  };

  return {
    ...state,
    status: 'playing',
    elapsedMs: baseElapsed,
    activeSinceMs: nowMs,
    roundStartedAtMs: state.roundStartedAtMs ?? nowMs,
    streak: 0,
    mistakes: state.mistakes + 1,
    cooldownUntilMs: nowMs + cooldownMs,
    cooldownDurationMs: cooldownMs,
    recentWrongTimestamps: [...recentWrongs, nowMs],
    lastEvent: wrongEvent,
    debugLog: appendEvent(state.debugLog, wrongEvent),
  };
}

export function triggerHint(state: GameState, nowMs: number): GameState {
  if (state.status === 'paused' || state.status === 'finished') {
    return state;
  }
  if (state.hintActiveRoundId === state.roundId) {
    return state;
  }

  const target = getActiveMatchSymbolId(state);
  if (target === null) return state;

  const baseElapsed = getElapsedMs(state, nowMs);
  const hintEvent: GameEvent = {
    type: 'hint',
    atMs: nowMs,
    roundId: state.roundId,
    symbolId: target,
  };

  return {
    ...state,
    status: 'playing',
    elapsedMs: baseElapsed,
    activeSinceMs: nowMs,
    roundStartedAtMs: state.roundStartedAtMs ?? nowMs,
    hintsUsed: state.hintsUsed + 1,
    assisted: true,
    hintActiveRoundId: state.roundId,
    lastEvent: hintEvent,
    debugLog: appendEvent(state.debugLog, hintEvent),
  };
}

export function pauseGame(state: GameState, nowMs: number): GameState {
  if (state.status !== 'playing') return state;
  const pauseEvent: GameEvent = {
    type: 'pause',
    atMs: nowMs,
    roundId: state.roundId,
  };

  return {
    ...state,
    status: 'paused',
    elapsedMs: getElapsedMs(state, nowMs),
    activeSinceMs: null,
    lastEvent: pauseEvent,
    debugLog: appendEvent(state.debugLog, pauseEvent),
  };
}

export function resumeGame(state: GameState, nowMs: number): GameState {
  if (state.status !== 'paused') return state;
  const resumeEvent: GameEvent = {
    type: 'resume',
    atMs: nowMs,
    roundId: state.roundId,
  };

  return {
    ...state,
    status: 'playing',
    activeSinceMs: nowMs,
    roundStartedAtMs: nowMs,
    lastEvent: resumeEvent,
    debugLog: appendEvent(state.debugLog, resumeEvent),
  };
}
