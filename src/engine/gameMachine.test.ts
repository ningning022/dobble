import { describe, expect, it } from 'vitest';
import {
  createGameState,
  getActiveMatchSymbolId,
  getElapsedMs,
  pauseGame,
  resumeGame,
  submitSymbolTap,
  triggerHint,
} from './gameMachine';
import {
  createDefaultPersistedState,
  loadPersistedState,
  makeRecordKey,
  recordCompletedRun,
  savePersistedState,
  STORAGE_KEY,
  type StorageLike,
} from './storage';

describe('Pure Dobble solo game state machine', () => {
  it('completes a full tutorial run (12 matches) accepting taps on either hand or deck card', () => {
    let state = createGameState({ modeId: 'tutorial', seed: 555, nowMs: 1000 });
    expect(state.status).toBe('idle');
    expect(state.cards.length).toBe(13);

    let now = 1000;
    for (let step = 0; step < 12; step += 1) {
      const target = getActiveMatchSymbolId(state);
      expect(target).not.toBeNull();
      now += 650;
      state = submitSymbolTap(state, {
        symbolId: target!,
        roundId: state.roundId,
        nowMs: now,
        cardSide: step % 2 === 0 ? 'deck' : 'hand',
      });
    }

    expect(state.status).toBe('finished');
    expect(state.streak).toBe(12);
    expect(state.maxStreak).toBe(12);
    expect(state.mistakes).toBe(0);
    // First tap started the clock, remaining 11 intervals * 650ms = 7150ms
    expect(state.elapsedMs).toBe(7150);
  });

  it('escalates cooldown progressively (0.4s -> 1.0s -> 2.0s) and never resets during active cooldown', () => {
    let state = createGameState({ modeId: 'classic', seed: 77, nowMs: 1000 });
    const target = getActiveMatchSymbolId(state)!;
    const wrongSymbol = state.cards[state.playerCardIndex]!.find((s) => s !== target)!;

    // 1st isolated wrong tap -> 400ms
    state = submitSymbolTap(state, { symbolId: wrongSymbol, roundId: state.roundId, nowMs: 2000, cardSide: 'hand' });
    expect(state.lastEvent.type).toBe('wrong');
    expect(state.cooldownDurationMs).toBe(400);
    expect(state.cooldownUntilMs).toBe(2400);

    // Tapping during active cooldown -> ignored, cooldownUntilMs MUST NOT extend
    state = submitSymbolTap(state, { symbolId: wrongSymbol, roundId: state.roundId, nowMs: 2200, cardSide: 'hand' });
    expect(state.lastEvent.type).toBe('cooldown_ignored');
    expect(state.cooldownUntilMs).toBe(2400);
    expect(state.mistakes).toBe(1);

    // 2nd wrong tap within 2.5s window -> escalates to 1000ms
    state = submitSymbolTap(state, { symbolId: wrongSymbol, roundId: state.roundId, nowMs: 2500, cardSide: 'deck' });
    expect(state.cooldownDurationMs).toBe(1000);
    expect(state.cooldownUntilMs).toBe(3500);

    // 3rd wrong tap within 2.5s window -> escalates to 2000ms
    state = submitSymbolTap(state, { symbolId: wrongSymbol, roundId: state.roundId, nowMs: 3600, cardSide: 'deck' });
    expect(state.cooldownDurationMs).toBe(2000);
    expect(state.cooldownUntilMs).toBe(5600);

    // After >2.5s calm window, resets back to 400ms
    state = submitSymbolTap(state, { symbolId: wrongSymbol, roundId: state.roundId, nowMs: 9000, cardSide: 'hand' });
    expect(state.cooldownDurationMs).toBe(400);
  });

  it('drops stale roundId taps and freezes elapsed clock cleanly while paused', () => {
    let state = createGameState({ modeId: 'quick', seed: 12, nowMs: 0 });
    const t1 = getActiveMatchSymbolId(state)!;
    state = submitSymbolTap(state, { symbolId: t1, roundId: 1, nowMs: 1000, cardSide: 'deck' });
    expect(state.roundId).toBe(2);

    // Stale roundId 1 is ignored
    const afterStale = submitSymbolTap(state, { symbolId: t1, roundId: 1, nowMs: 1100, cardSide: 'deck' });
    expect(afterStale).toBe(state);

    // Pause at 3000ms (2000ms active) -> resume at 13000ms -> check at 15000ms (total 4000ms)
    state = pauseGame(state, 3000);
    expect(state.status).toBe('paused');
    expect(getElapsedMs(state, 10000)).toBe(2000);

    state = resumeGame(state, 13000);
    expect(state.status).toBe('playing');
    expect(getElapsedMs(state, 15000)).toBe(4000);
  });

  it('marks assisted runs when hint is used and protects pure personal best in storage', () => {
    let state = createGameState({ modeId: 'tutorial', seed: 9, nowMs: 0 });
    state = triggerHint(state, 500);
    expect(state.assisted).toBe(true);
    expect(state.hintsUsed).toBe(1);

    let persisted = createDefaultPersistedState();
    // Pure run sets initial best time: 18000ms
    const pureRes = recordCompletedRun(persisted, {
      modeId: 'classic',
      orderQ: 7,
      deckSize: 55,
      elapsedMs: 18000,
      maxStreak: 20,
      assisted: false,
    });
    expect(pureRes.isNewBestTime).toBe(true);
    persisted = pureRes.nextState;

    // Faster assisted run (10000ms) must NOT overwrite pure best time
    const assistedRes = recordCompletedRun(persisted, {
      modeId: 'classic',
      orderQ: 7,
      deckSize: 55,
      elapsedMs: 10000,
      maxStreak: 54,
      assisted: true,
    });
    expect(assistedRes.isNewBestTime).toBe(false);
    const key = makeRecordKey('classic', 7, 55);
    expect(assistedRes.nextState.records[key]?.bestTimeMs).toBe(18000);
    expect(assistedRes.nextState.records[key]?.pureClears).toBe(1);
    expect(assistedRes.nextState.records[key]?.totalClears).toBe(2);
  });

  it('gracefully handles corrupt storage JSON and preserves unknown future fields', () => {
    const map = new Map<string, string>();
    const fakeStorage: StorageLike = {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => map.set(k, v),
    };

    map.set(STORAGE_KEY, '{not-valid-json');
    expect(loadPersistedState(fakeStorage).schemaVersion).toBe(1);

    // Future schema field preservation
    map.set(
      STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 2,
        muted: true,
        lastModeId: 'quick',
        hasCompletedTutorial: true,
        records: {},
        futureThemePack: 'neon-v2',
      }),
    );
    const loaded = loadPersistedState(fakeStorage);
    expect(loaded.muted).toBe(true);
    expect(loaded.futureThemePack).toBe('neon-v2');
    savePersistedState(loaded, fakeStorage);
    expect(JSON.parse(map.get(STORAGE_KEY)!).futureThemePack).toBe('neon-v2');
  });
});
