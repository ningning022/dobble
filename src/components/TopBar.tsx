import React from 'react';
import { GAME_MODES, type ModeId } from '../engine/gameMachine';

export interface TopBarProps {
  modeId: ModeId;
  completed: number;
  total: number;
  elapsedMs: number;
  bestTimeMs: number | null;
  streak: number;
  muted: boolean;
  paused: boolean;
  canPause: boolean;
  canHint: boolean;
  onSelectMode: (modeId: ModeId) => void;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onTriggerHint: () => void;
  onRestart: () => void;
}

export function formatDuration(ms: number): string {
  const totalSec = ms / 1000;
  if (totalSec < 60) {
    return `${totalSec.toFixed(1)}s`;
  }
  const mins = Math.floor(totalSec / 60);
  const secs = (totalSec % 60).toFixed(1).padStart(4, '0');
  return `${mins}:${secs}`;
}

export const TopBar: React.FC<TopBarProps> = ({
  modeId,
  completed,
  total,
  elapsedMs,
  bestTimeMs,
  streak,
  muted,
  paused,
  canPause,
  canHint,
  onSelectMode,
  onToggleMute,
  onTogglePause,
  onTriggerHint,
  onRestart,
}) => {
  return (
    <header className="topbar">
      <div className="topbar-row topbar-row--brand">
        <div className="brand">
          <span className="brand-dot" aria-hidden="true" />
          <span className="brand-title">DOBBLE</span>
        </div>

        <nav className="mode-tabs" aria-label="游戏模式">
          {GAME_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`mode-tab ${m.id === modeId ? 'mode-tab--active' : ''}`}
              onClick={() => onSelectMode(m.id)}
              title={m.description}
            >
              {m.shortLabel}
            </button>
          ))}
        </nav>
      </div>

      <div className="topbar-row topbar-row--hud">
        <div className="hud-stats">
          <div className="stat-chip">
            <span className="stat-label">进度</span>
            <span className="stat-value" data-testid="hud-progress">
              {completed}/{total}
            </span>
          </div>
          <div className="stat-chip">
            <span className="stat-label">用时</span>
            <span className="stat-value stat-value--mono" data-testid="hud-timer">
              {formatDuration(elapsedMs)}
            </span>
          </div>
          <div className="stat-chip stat-chip--muted">
            <span className="stat-label">最佳</span>
            <span className="stat-value stat-value--mono">
              {bestTimeMs !== null ? formatDuration(bestTimeMs) : '--'}
            </span>
          </div>
          {streak >= 2 && (
            <div className="stat-chip stat-chip--streak" data-testid="hud-streak">
              <span className="stat-label">连击</span>
              <span className="stat-value">{streak}</span>
            </div>
          )}
        </div>

        <div className="hud-actions">
          <button
            type="button"
            className="action-btn"
            onClick={onTriggerHint}
            disabled={!canHint}
            title="高亮当前相同图案（使用提示不刷新纯手打最佳用时）"
          >
            提示
          </button>
          <button
            type="button"
            className="action-btn"
            onClick={onTogglePause}
            disabled={!canPause}
            title={paused ? '继续游戏' : '暂停并翻扣牌面'}
          >
            {paused ? '继续' : '暂停'}
          </button>
          <button
            type="button"
            className={`action-btn ${muted ? 'action-btn--muted' : ''}`}
            onClick={onToggleMute}
            title={muted ? '开启纸牌音效' : '静音'}
            aria-pressed={muted}
          >
            {muted ? '已静音' : '音效开'}
          </button>
          <button type="button" className="action-btn action-btn--primary" onClick={onRestart}>
            重开
          </button>
        </div>
      </div>
    </header>
  );
};
