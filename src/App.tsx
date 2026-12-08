import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SYMBOL_ASSETS } from './assets/symbols';
import { TabletopAudioEngine } from './engine/audio';
import {
  createGameState,
  getActiveMatchSymbolId,
  getCompletedMatches,
  getCooldownRemainingMs,
  getElapsedMs,
  getModeConfig,
  getRemainingCards,
  getTotalMatches,
  pauseGame,
  resumeGame,
  submitSymbolTap,
  triggerHint,
  type GameState,
  type ModeId,
} from './engine/gameMachine';
import type { HitTestResult } from './engine/hitTest';
import { computeCardLayout, type CardLayout } from './engine/layout';
import { generateRandomSeed, parseSeed } from './engine/prng';
import {
  loadPersistedState,
  makeRecordKey,
  recordCompletedRun,
  savePersistedState,
  type PersistedState,
} from './engine/storage';
import { DebugBar } from './components/DebugBar';
import { DobbleCard, type DebugTapMarker } from './components/DobbleCard';
import { TopBar } from './components/TopBar';
import { VictoryModal } from './components/VictoryModal';

interface FlyingGhost {
  id: number;
  layout: CardLayout;
  symbolMap: readonly number[];
  matchedSymbolId: number;
}

function getQueryFlags(): { debug: boolean; seed: number | null; mode: ModeId | null } {
  if (typeof window === 'undefined') return { debug: false, seed: null, mode: null };
  const params = new URLSearchParams(window.location.search);
  const debug = params.get('debug') === '1';
  const seed = parseSeed(params.get('seed'));
  const rawMode = params.get('mode');
  const mode: ModeId | null =
    rawMode === 'tutorial' || rawMode === 'quick' || rawMode === 'classic' ? rawMode : null;
  return { debug, seed, mode };
}

export const App: React.FC = () => {
  const queryFlags = useMemo(() => getQueryFlags(), []);
  const [persisted, setPersisted] = useState<PersistedState>(() => loadPersistedState());

  const initialMode: ModeId = queryFlags.mode
    ?? (persisted.hasCompletedTutorial ? persisted.lastModeId : 'tutorial');

  const [game, setGame] = useState<GameState>(() =>
    createGameState({
      modeId: initialMode,
      seed: queryFlags.seed ?? generateRandomSeed(),
      nowMs: typeof performance !== 'undefined' ? performance.now() : 0,
      totalVisualSymbols: SYMBOL_ASSETS.length,
    }),
  );

  const [nowMs, setNowMs] = useState<number>(() => (typeof performance !== 'undefined' ? performance.now() : 0));
  const [slapAnimKey, setSlapAnimKey] = useState(0);
  const [matchedFlashSymbolId, setMatchedFlashSymbolId] = useState<number | null>(null);
  const [wrongFeedback, setWrongFeedback] = useState<{ symbolId: number; side: 'hand' | 'deck' } | null>(null);
  const [ghosts, setGhosts] = useState<FlyingGhost[]>([]);
  const [debugTap, setDebugTap] = useState<DebugTapMarker | null>(null);
  const [lastFinishBestFlag, setLastFinishBestFlag] = useState(false);

  const audioRef = useRef<TabletopAudioEngine | null>(null);
  if (!audioRef.current) {
    audioRef.current = new TabletopAudioEngine(persisted.muted);
  }

  const ghostSeqRef = useRef(0);
  const flashTimerRef = useRef<number | null>(null);
  const wrongTimerRef = useRef<number | null>(null);

  // Sync mute state into audio engine & storage
  useEffect(() => {
    audioRef.current?.setMuted(persisted.muted);
    savePersistedState(persisted);
  }, [persisted]);

  // Animation-frame clock for smooth timer & cooldown ring progress
  useEffect(() => {
    const needsTick =
      game.status === 'playing' || (game.cooldownUntilMs > 0 && nowMs < game.cooldownUntilMs);
    if (!needsTick) return;

    let rafId = 0;
    const tick = () => {
      const t = performance.now();
      setNowMs(t);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [game.status, game.cooldownUntilMs]);

  // Auto-pause and flip cards face-down when tab loses visibility
  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden) {
        setGame((prev) => (prev.status === 'playing' ? pauseGame(prev, performance.now()) : prev));
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  // Precompute deterministic layouts for all cards in the current deck once per deal
  const cardLayouts = useMemo<readonly CardLayout[]>(() => {
    return game.cards.map((card, idx) => computeCardLayout(card, idx, game.seed));
  }, [game.cards, game.seed]);

  const handLayout = cardLayouts[game.playerCardIndex] ?? null;
  const deckLayout = game.deckCardIndex < cardLayouts.length ? (cardLayouts[game.deckCardIndex] ?? null) : null;
  const targetSymbolId = useMemo(() => getActiveMatchSymbolId(game), [game]);

  const startFreshRun = useCallback((modeId: ModeId, customSeed?: number) => {
    const t = performance.now();
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    if (wrongTimerRef.current !== null) window.clearTimeout(wrongTimerRef.current);

    setMatchedFlashSymbolId(null);
    setWrongFeedback(null);
    setGhosts([]);
    setDebugTap(null);
    setLastFinishBestFlag(false);
    setSlapAnimKey((k) => k + 1);
    setNowMs(t);

    setGame(
      createGameState({
        modeId,
        seed: customSeed ?? generateRandomSeed(),
        nowMs: t,
        totalVisualSymbols: SYMBOL_ASSETS.length,
      }),
    );

    setPersisted((prev) => (prev.lastModeId === modeId ? prev : { ...prev, lastModeId: modeId }));
    audioRef.current?.play('shuffle', { intensity: 0.85 });
  }, []);

  const handleCardPointerTap = useCallback(
    (result: HitTestResult, meta: { side: 'hand' | 'deck'; roundId: number; nx: number; ny: number }) => {
      const t = performance.now();
      setNowMs(t);
      audioRef.current?.unlock();

      if (queryFlags.debug) {
        setDebugTap({ nx: meta.nx, ny: meta.ny, kind: result.kind, cardSide: meta.side });
      }

      // Blank-space clicks are silently ignored with zero penalty
      if (result.kind === 'HIT_BLANK') {
        return;
      }

      const prevState = game;
      const nextState = submitSymbolTap(prevState, {
        symbolId: result.symbolId,
        roundId: meta.roundId,
        nowMs: t,
        cardSide: meta.side,
      });

      if (nextState === prevState) return;
      setGame(nextState);

      const ev = nextState.lastEvent;
      if (ev.type === 'match' || ev.type === 'finish') {
        // Spawn a non-blocking flying ghost of the captured deck card
        const capturedLayout = cardLayouts[prevState.deckCardIndex];
        if (capturedLayout) {
          const ghostId = ++ghostSeqRef.current;
          setGhosts((prev) => [
            ...prev.slice(-3),
            {
              id: ghostId,
              layout: capturedLayout,
              symbolMap: prevState.symbolMap,
              matchedSymbolId: result.symbolId,
            },
          ]);
          window.setTimeout(() => {
            setGhosts((prev) => prev.filter((g) => g.id !== ghostId));
          }, 360);
        }

        setSlapAnimKey((k) => k + 1);
        setWrongFeedback(null);
        setMatchedFlashSymbolId(result.symbolId);
        if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
        flashTimerRef.current = window.setTimeout(() => setMatchedFlashSymbolId(null), 220);

        if (ev.type === 'finish') {
          audioRef.current?.play('slap', { intensity: 0.95 });
          window.setTimeout(() => audioRef.current?.play('victory', { intensity: 0.9 }), 120);
          const recorded = recordCompletedRun(persisted, {
            modeId: nextState.modeId,
            orderQ: nextState.orderQ,
            deckSize: nextState.deckSize,
            elapsedMs: nextState.elapsedMs,
            maxStreak: nextState.maxStreak,
            assisted: nextState.assisted,
          });
          setPersisted(recorded.nextState);
          setLastFinishBestFlag(recorded.isNewBestTime);
        } else {
          // Vary subtle intensity with combo pace
          const speedBoost = ev.reactionMs && ev.reactionMs < 900 ? 1.0 : 0.86;
          audioRef.current?.play('slap', { intensity: speedBoost });
          window.setTimeout(() => audioRef.current?.play('flip', { intensity: 0.45 }), 55);
        }
      } else if (ev.type === 'wrong') {
        audioRef.current?.play('miss', { intensity: 0.9 });
        setWrongFeedback({ symbolId: result.symbolId, side: meta.side });
        if (wrongTimerRef.current !== null) window.clearTimeout(wrongTimerRef.current);
        wrongTimerRef.current = window.setTimeout(
          () => setWrongFeedback(null),
          Math.max(380, ev.cooldownMs ?? 400),
        );
      }
    },
    [cardLayouts, game, persisted, queryFlags.debug],
  );

  const handleTriggerHint = useCallback(() => {
    const t = performance.now();
    setNowMs(t);
    audioRef.current?.unlock();
    setGame((prev) => {
      const next = triggerHint(prev, t);
      if (next !== prev) {
        audioRef.current?.play('hint', { intensity: 0.85 });
      }
      return next;
    });
  }, []);

  const handleTogglePause = useCallback(() => {
    const t = performance.now();
    setNowMs(t);
    setGame((prev) => {
      if (prev.status === 'playing') return pauseGame(prev, t);
      if (prev.status === 'paused') return resumeGame(prev, t);
      return prev;
    });
  }, []);

  const handleToggleMute = useCallback(() => {
    setPersisted((prev) => {
      const nextMuted = !prev.muted;
      if (!nextMuted) {
        audioRef.current?.setMuted(false);
        audioRef.current?.unlock();
        audioRef.current?.play('flip', { intensity: 0.7 });
      }
      return { ...prev, muted: nextMuted };
    });
  }, []);

  const totalMatches = getTotalMatches(game);
  const completedMatches = getCompletedMatches(game);
  const remainingDeckCards = getRemainingCards(game);
  const collectedHandCards = completedMatches + 1;
  const elapsedMs = getElapsedMs(game, nowMs);
  const cooldownLeftMs = getCooldownRemainingMs(game, nowMs);
  const cooldownProgress =
    cooldownLeftMs > 0 && game.cooldownDurationMs > 0
      ? Math.min(1, cooldownLeftMs / game.cooldownDurationMs)
      : 0;

  const recordKey = makeRecordKey(game.modeId, game.orderQ, game.deckSize);
  const currentRecord = persisted.records[recordKey] ?? null;
  const modeConfig = getModeConfig(game.modeId);
  const activeHintSymbol = game.hintActiveRoundId === game.roundId ? targetSymbolId : null;

  const showRuleHintBanner = game.status === 'idle' || (game.modeId === 'tutorial' && completedMatches < 2);

  return (
    <div className="tabletop-app">
      <TopBar
        modeId={game.modeId}
        completed={completedMatches}
        total={totalMatches}
        elapsedMs={elapsedMs}
        bestTimeMs={currentRecord?.bestTimeMs ?? null}
        streak={game.streak}
        muted={persisted.muted}
        paused={game.status === 'paused'}
        canPause={game.status === 'playing' || game.status === 'paused'}
        canHint={game.status !== 'paused' && game.status !== 'finished' && activeHintSymbol === null}
        onSelectMode={(m) => startFreshRun(m)}
        onToggleMute={handleToggleMute}
        onTogglePause={handleTogglePause}
        onTriggerHint={handleTriggerHint}
        onRestart={() => startFreshRun(game.modeId)}
      />

      <main className="table-surface">
        <div className={`rule-banner ${showRuleHintBanner ? 'rule-banner--visible' : ''}`}>
          {game.modeId === 'tutorial' ? (
            <span>
              <strong>入门规则：</strong>无论图案大小和旋转角度，两张圆牌永远只有 <strong>1 个相同图案</strong> — 点击任意一张牌上的相同图案即可收牌。
            </span>
          ) : (
            <span>
              <strong>{modeConfig.label}：</strong>点中任意一张圆牌上的唯一相同图案即刻开始计时，拍空整叠牌堆。
            </span>
          )}
        </div>

        <section className="cards-arena" aria-label="牌桌区域">
          <DobbleCard
            side="hand"
            label="你的手牌"
            stackDepth={collectedHandCards}
            layout={handLayout}
            symbolMap={game.symbolMap}
            targetSymbolId={targetSymbolId}
            roundId={game.roundId}
            faceDown={game.status === 'paused'}
            disabled={game.status === 'paused' || game.status === 'finished'}
            hintSymbolId={activeHintSymbol}
            matchedFlashSymbolId={matchedFlashSymbolId}
            wrongSymbolId={wrongFeedback?.side === 'hand' ? wrongFeedback.symbolId : null}
            shaking={wrongFeedback?.side === 'hand'}
            cooldownProgress={cooldownProgress}
            cooldownMsLeft={cooldownLeftMs}
            slapAnimKey={slapAnimKey}
            debugMode={queryFlags.debug}
            debugTap={debugTap}
            onCardPointerTap={handleCardPointerTap}
          />

          <div className="arena-divider" aria-hidden="true">
            <span className="arena-arrow">←</span>
            <span className="arena-divider-text">找唯一相同</span>
          </div>

          <DobbleCard
            side="deck"
            label="公共牌堆"
            stackDepth={remainingDeckCards}
            layout={deckLayout}
            symbolMap={game.symbolMap}
            targetSymbolId={targetSymbolId}
            roundId={game.roundId}
            faceDown={game.status === 'paused' || remainingDeckCards === 0}
            disabled={game.status === 'paused' || game.status === 'finished'}
            hintSymbolId={activeHintSymbol}
            matchedFlashSymbolId={matchedFlashSymbolId}
            wrongSymbolId={wrongFeedback?.side === 'deck' ? wrongFeedback.symbolId : null}
            shaking={wrongFeedback?.side === 'deck'}
            cooldownProgress={cooldownProgress}
            cooldownMsLeft={cooldownLeftMs}
            slapAnimKey={slapAnimKey}
            debugMode={queryFlags.debug}
            debugTap={debugTap}
            onCardPointerTap={handleCardPointerTap}
          />

          {/* Non-blocking flying captured card transition layer */}
          <div className="ghost-layer" aria-hidden="true">
            {ghosts.map((g) => (
              <div key={g.id} className="flying-ghost-card">
                <svg viewBox="-100 -100 200 200" className="dobble-card-svg">
                  <circle cx="0" cy="0" r="98" fill="#fbf4e6" stroke="#d9cab0" strokeWidth="2.4" />
                  {g.layout.symbols.map((placed) => {
                    const visualIdx = g.symbolMap[placed.symbolId] ?? placed.symbolId;
                    const asset = SYMBOL_ASSETS[visualIdx % SYMBOL_ASSETS.length]!;
                    const cx = placed.x * 100;
                    const cy = placed.y * 100;
                    const r = placed.radius * 100;
                    const scale = (r * 1.88) / 256;
                    return (
                      <g key={placed.symbolId} transform={`translate(${cx.toFixed(1)}, ${cy.toFixed(1)})`}>
                        {placed.symbolId === g.matchedSymbolId && (
                          <circle cx="0" cy="0" r={r * 1.15} fill="rgba(46,160,96,0.22)" stroke="#2ea060" strokeWidth="3" />
                        )}
                        <g transform={`rotate(${placed.rotationDeg}) scale(${scale.toFixed(4)}) translate(-128, -128)`} fill={asset.color}>
                          {asset.paths.map((d, i) => (
                            <path key={i} d={d} />
                          ))}
                        </g>
                      </g>
                    );
                  })}
                </svg>
              </div>
            ))}
          </div>
        </section>

        {/* Pause overlay */}
        {game.status === 'paused' && (
          <div className="pause-overlay" role="dialog" aria-modal="true" aria-label="已暂停">
            <div className="pause-box">
              <h3>已暂停</h3>
              <p>牌面已翻扣，计时器已停止</p>
              <button type="button" className="btn btn--primary" onClick={handleTogglePause}>
                继续拍牌
              </button>
            </div>
          </div>
        )}
      </main>

      {game.status === 'finished' && (
        <VictoryModal
          modeId={game.modeId}
          elapsedMs={game.elapsedMs}
          bestTimeMs={currentRecord?.bestTimeMs ?? null}
          isNewBestTime={lastFinishBestFlag}
          totalMatches={totalMatches}
          mistakes={game.mistakes}
          maxStreak={game.maxStreak}
          hintsUsed={game.hintsUsed}
          assisted={game.assisted}
          onReplay={() => startFreshRun(game.modeId)}
          onSwitchMode={(m) => startFreshRun(m)}
        />
      )}

      {queryFlags.debug && (
        <DebugBar
          state={game}
          targetSymbolId={targetSymbolId}
          audioState={audioRef.current?.getDiagnostics().contextState ?? 'uninitialized'}
          cooldownLeftMs={cooldownLeftMs}
        />
      )}
    </div>
  );
};
