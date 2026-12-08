import React from 'react';
import { getModeConfig, type ModeId } from '../engine/gameMachine';
import { formatDuration } from './TopBar';

export interface VictoryModalProps {
  modeId: ModeId;
  elapsedMs: number;
  bestTimeMs: number | null;
  isNewBestTime: boolean;
  totalMatches: number;
  mistakes: number;
  maxStreak: number;
  hintsUsed: number;
  assisted: boolean;
  onReplay: () => void;
  onSwitchMode: (modeId: ModeId) => void;
}

export const VictoryModal: React.FC<VictoryModalProps> = ({
  modeId,
  elapsedMs,
  bestTimeMs,
  isNewBestTime,
  totalMatches,
  mistakes,
  maxStreak,
  hintsUsed,
  assisted,
  onReplay,
  onSwitchMode,
}) => {
  const mode = getModeConfig(modeId);
  const attempts = totalMatches + mistakes;
  const accuracy = attempts > 0 ? Math.round((totalMatches / attempts) * 100) : 100;
  const avgPerCard = totalMatches > 0 ? (elapsedMs / 1000 / totalMatches).toFixed(2) : '0.00';

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="victory-title">
      <div className="victory-card">
        <div className="victory-eyebrow">{mode.label} · 牌堆已清空</div>
        <h2 id="victory-title" className="victory-title">
          {formatDuration(elapsedMs)}
        </h2>

        <div className="victory-badges">
          {isNewBestTime && <span className="badge badge--gold">刷新个人最佳</span>}
          {assisted && <span className="badge badge--warn">辅助通关（使用了 {hintsUsed} 次提示，不计入纯手打纪录）</span>}
          {!assisted && mistakes === 0 && <span className="badge badge--green">零失误通关</span>}
        </div>

        <div className="victory-grid">
          <div className="victory-stat">
            <span className="victory-stat-label">平均每张</span>
            <span className="victory-stat-val">{avgPerCard}s</span>
          </div>
          <div className="victory-stat">
            <span className="victory-stat-label">最高连击</span>
            <span className="victory-stat-val">{maxStreak}</span>
          </div>
          <div className="victory-stat">
            <span className="victory-stat-label">准确率</span>
            <span className="victory-stat-val">{accuracy}%</span>
          </div>
          <div className="victory-stat">
            <span className="victory-stat-label">纯手打最佳</span>
            <span className="victory-stat-val">{bestTimeMs !== null ? formatDuration(bestTimeMs) : '--'}</span>
          </div>
        </div>

        <div className="victory-actions">
          <button type="button" className="btn btn--primary" onClick={onReplay}>
            再来一局
          </button>
          {modeId === 'tutorial' ? (
            <button type="button" className="btn btn--secondary" onClick={() => onSwitchMode('classic')}>
              进入经典 55 张
            </button>
          ) : modeId === 'quick' ? (
            <button type="button" className="btn btn--secondary" onClick={() => onSwitchMode('classic')}>
              挑战完整 55 张
            </button>
          ) : (
            <button type="button" className="btn btn--secondary" onClick={() => onSwitchMode('quick')}>
              来一把 15 张快局
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
