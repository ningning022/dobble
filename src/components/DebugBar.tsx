import React, { useState } from 'react';
import { SYMBOL_ASSETS } from '../assets/symbols';
import type { GameState } from '../engine/gameMachine';

export interface DebugBarProps {
  state: GameState;
  targetSymbolId: number | null;
  audioState: string;
  cooldownLeftMs: number;
}

export const DebugBar: React.FC<DebugBarProps> = ({
  state,
  targetSymbolId,
  audioState,
  cooldownLeftMs,
}) => {
  const [copied, setCopied] = useState(false);

  const targetAsset =
    targetSymbolId !== null
      ? SYMBOL_ASSETS[(state.symbolMap[targetSymbolId] ?? targetSymbolId) % SYMBOL_ASSETS.length]
      : null;

  const copyDiagnostics = () => {
    const payload = {
      modeId: state.modeId,
      orderQ: state.orderQ,
      deckSize: state.deckSize,
      seed: state.seed,
      status: state.status,
      roundId: state.roundId,
      playerCardIndex: state.playerCardIndex,
      deckCardIndex: state.deckCardIndex,
      audioState,
      recentEvents: state.debugLog,
    };
    void navigator.clipboard?.writeText(JSON.stringify(payload, null, 2)).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <aside className="debug-bar" aria-label="调试信息">
      <span>seed: <code>{state.seed}</code></span>
      <span>q={state.orderQ} / {state.deckSize}张</span>
      <span>match: <code>{targetAsset ? `${targetAsset.label}(${targetAsset.name})` : '-'}</code></span>
      <span>audio: <code>{audioState}</code></span>
      <span>cd: <code>{Math.round(cooldownLeftMs)}ms</code></span>
      <button type="button" className="debug-copy-btn" onClick={copyDiagnostics}>
        {copied ? '已复制' : '复制诊断JSON'}
      </button>
    </aside>
  );
};
