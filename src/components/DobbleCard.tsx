import React, { useRef } from 'react';
import { SYMBOL_ASSETS } from '../assets/symbols';
import type { CardLayout } from '../engine/layout';
import { hitTestCard, type HitTestResult } from '../engine/hitTest';

export interface DebugTapMarker {
  nx: number;
  ny: number;
  kind: HitTestResult['kind'];
  cardSide: 'hand' | 'deck';
}

export interface DobbleCardProps {
  side: 'hand' | 'deck';
  label: string;
  stackDepth: number;
  layout: CardLayout | null;
  symbolMap: readonly number[];
  targetSymbolId: number | null;
  roundId: number;
  faceDown: boolean;
  disabled: boolean;
  hintSymbolId: number | null;
  matchedFlashSymbolId: number | null;
  wrongSymbolId: number | null;
  shaking: boolean;
  cooldownProgress: number; // 0..1 (0 = inactive, >0 = remaining ratio)
  cooldownMsLeft: number;
  slapAnimKey: number;
  debugMode: boolean;
  debugTap: DebugTapMarker | null;
  onCardPointerTap: (result: HitTestResult, meta: { side: 'hand' | 'deck'; roundId: number; nx: number; ny: number }) => void;
}

export const DobbleCard: React.FC<DobbleCardProps> = ({
  side,
  label,
  stackDepth,
  layout,
  symbolMap,
  targetSymbolId,
  roundId,
  faceDown,
  disabled,
  hintSymbolId,
  matchedFlashSymbolId,
  wrongSymbolId,
  shaking,
  cooldownProgress,
  cooldownMsLeft,
  slapAnimKey,
  debugMode,
  debugTap,
  onCardPointerTap,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const activePointerRef = useRef<number | null>(null);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || faceDown || !layout || targetSymbolId === null) return;
    // Only primary mouse button or touch/pen
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // Single-pointer exclusivity prevents multi-finger simultaneous guessing on touchscreens
    if (activePointerRef.current !== null && activePointerRef.current !== e.pointerId) return;

    activePointerRef.current = e.pointerId;
    const el = containerRef.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const radiusPx = rect.width / 2;
    if (radiusPx <= 0) return;

    const nx = (e.clientX - cx) / radiusPx;
    const ny = (e.clientY - cy) / radiusPx;

    const result = hitTestCard({
      nx,
      ny,
      layout,
      targetSymbolId,
      cardRadiusPx: radiusPx,
    });

    onCardPointerTap(result, { side, roundId, nx, ny });
  };

  const clearPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerRef.current === e.pointerId) {
      activePointerRef.current = null;
    }
  };

  // Visual physical cardstock thickness beneath the top card (capped cleanly for aesthetics)
  const visibleLayers = Math.min(7, Math.max(0, Math.ceil(stackDepth / 7)));
  const stackOffsetPx = Math.min(12, Math.max(0, stackDepth * 0.22));

  // Circular cooldown ring geometry (SVG viewBox -100..100, radius 96)
  const ringCircumference = 2 * Math.PI * 96;
  const ringDashOffset = ringCircumference * (1 - cooldownProgress);

  return (
    <div className={`card-slot card-slot--${side}`}>
      <div className="card-slot-header">
        <span className="card-slot-label">{label}</span>
        <span className="card-slot-count">{stackDepth} 张</span>
      </div>

      <div className="card-stack-stage">
        {/* Physical stacked cardstock shadow & edge layers */}
        {visibleLayers > 0 && (
          <div
            className="card-stack-base"
            style={{
              transform: `translateY(${stackOffsetPx.toFixed(1)}px)`,
              boxShadow: Array.from({ length: visibleLayers }, (_, i) => {
                const y = (i + 1) * 1.8;
                const tone = i % 2 === 0 ? '#dfd2b8' : '#cbbca0';
                return `0 ${y.toFixed(1)}px 0 ${tone}`;
              })
                .concat(['0 18px 34px rgba(6, 18, 14, 0.55)'])
                .join(', '),
            }}
            aria-hidden="true"
          />
        )}

        <div
          ref={containerRef}
          key={`${side}-${slapAnimKey}`}
          className={[
            'dobble-card',
            side === 'hand' && slapAnimKey > 0 ? 'dobble-card--slap-in' : '',
            side === 'deck' && slapAnimKey > 0 ? 'dobble-card--reveal' : '',
            shaking ? 'dobble-card--shake' : '',
            cooldownProgress > 0 ? 'dobble-card--cooldown' : '',
            faceDown ? 'dobble-card--facedown' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          onPointerDown={handlePointerDown}
          onPointerUp={clearPointer}
          onPointerCancel={clearPointer}
          role="group"
          aria-label={label}
          data-testid={`dobble-card-${side}`}
        >
          <svg className="dobble-card-svg" viewBox="-100 -100 200 200" aria-hidden="true">
            <defs>
              <radialGradient id={`paper-${side}`} cx="38%" cy="32%" r="72%">
                <stop offset="0%" stopColor="#fffdf8" />
                <stop offset="68%" stopColor="#fbf4e6" />
                <stop offset="100%" stopColor="#efe4ce" />
              </radialGradient>
              <radialGradient id={`back-${side}`} cx="50%" cy="42%" r="65%">
                <stop offset="0%" stopColor="#285042" />
                <stop offset="100%" stopColor="#173128" />
              </radialGradient>
              <filter id={`ink-shadow-${side}`} x="-12%" y="-12%" width="124%" height="124%">
                <feDropShadow dx="0" dy="1.2" stdDeviation="0.9" floodColor="#2c2214" floodOpacity="0.12" />
              </filter>
            </defs>

            {faceDown || !layout ? (
              <g>
                <circle cx="0" cy="0" r="98" fill={`url(#back-${side})`} stroke="#d8c39b" strokeWidth="3.5" />
                <circle cx="0" cy="0" r="87" fill="none" stroke="rgba(216,195,155,0.42)" strokeWidth="1.2" strokeDasharray="4 4" />
                <circle cx="0" cy="0" r="56" fill="none" stroke="rgba(216,195,155,0.28)" strokeWidth="1" />
                <text
                  x="0"
                  y="6"
                  textAnchor="middle"
                  fill="#e6d5b2"
                  fontSize="18"
                  fontWeight="700"
                  letterSpacing="4"
                  fontFamily="Georgia, serif"
                >
                  DOBBLE
                </text>
              </g>
            ) : (
              <g>
                {/* Heavy ivory cardstock base + subtle rim rings */}
                <circle cx="0" cy="0" r="98.5" fill={`url(#paper-${side})`} stroke="#d9cab0" strokeWidth="2.2" />
                <circle cx="0" cy="0" r="93" fill="none" stroke="#e4d8c1" strokeWidth="1" />

                {/* Symbols placed via normalized unit-circle coordinates */}
                {layout.symbols.map((placed) => {
                  const visualIdx = symbolMap[placed.symbolId] ?? placed.symbolId;
                  const asset = SYMBOL_ASSETS[visualIdx % SYMBOL_ASSETS.length]!;
                  const cx = placed.x * 100;
                  const cy = placed.y * 100;
                  const r = placed.radius * 100;
                  // Phosphor icons use 256x256 viewBox -> fit icon tightly inside circle of radius r
                  const scale = (r * 1.88) / 256;
                  const isHint = hintSymbolId === placed.symbolId;
                  const isMatched = matchedFlashSymbolId === placed.symbolId;
                  const isWrong = wrongSymbolId === placed.symbolId;

                  return (
                    <g
                      key={placed.symbolId}
                      transform={`translate(${cx.toFixed(2)}, ${cy.toFixed(2)})`}
                      data-symbol-id={placed.symbolId}
                      data-symbol-name={asset.name}
                    >
                      {isHint && (
                        <circle
                          cx="0"
                          cy="0"
                          r={r * 1.12}
                          fill="rgba(229, 169, 44, 0.22)"
                          stroke="#e5a92c"
                          strokeWidth="3"
                          className="symbol-hint-ring"
                        />
                      )}

                      {isMatched && (
                        <circle
                          cx="0"
                          cy="0"
                          r={r * 1.15}
                          fill="rgba(46, 160, 96, 0.22)"
                          stroke="#2ea060"
                          strokeWidth="3.2"
                        />
                      )}

                      {isWrong && (
                        <circle
                          cx="0"
                          cy="0"
                          r={r * 1.08}
                          fill="rgba(196, 62, 55, 0.16)"
                          stroke="#c43e37"
                          strokeWidth="2.6"
                        />
                      )}

                      <g
                        transform={`rotate(${placed.rotationDeg}) scale(${scale.toFixed(4)}) translate(-128, -128)`}
                        fill={asset.color}
                        opacity={isWrong ? 0.42 : 1}
                        filter={`url(#ink-shadow-${side})`}
                      >
                        {asset.paths.map((d, idx) => (
                          <path key={idx} d={d} />
                        ))}
                      </g>

                      {debugMode && (
                        <circle
                          cx="0"
                          cy="0"
                          r={r}
                          fill="none"
                          stroke={placed.symbolId === targetSymbolId ? '#22c55e' : 'rgba(59,130,246,0.55)'}
                          strokeWidth={placed.symbolId === targetSymbolId ? '2.2' : '1'}
                          strokeDasharray={placed.symbolId === targetSymbolId ? undefined : '3 2'}
                        />
                      )}
                    </g>
                  );
                })}

                {/* Debug safe inner circle and last tap marker */}
                {debugMode && (
                  <g>
                    <circle
                      cx="0"
                      cy="0"
                      r={layout.safeRadius * 100}
                      fill="none"
                      stroke="rgba(245, 158, 11, 0.55)"
                      strokeWidth="1"
                      strokeDasharray="4 4"
                    />
                    {debugTap && debugTap.cardSide === side && (
                      <g transform={`translate(${(debugTap.nx * 100).toFixed(1)}, ${(debugTap.ny * 100).toFixed(1)})`}>
                        <line
                          x1="-5"
                          y1="0"
                          x2="5"
                          y2="0"
                          stroke={
                            debugTap.kind === 'HIT_MATCH'
                              ? '#16a34a'
                              : debugTap.kind === 'HIT_WRONG_SYMBOL'
                                ? '#dc2626'
                                : '#64748b'
                          }
                          strokeWidth="2"
                        />
                        <line
                          x1="0"
                          y1="-5"
                          x2="0"
                          y2="5"
                          stroke={
                            debugTap.kind === 'HIT_MATCH'
                              ? '#16a34a'
                              : debugTap.kind === 'HIT_WRONG_SYMBOL'
                                ? '#dc2626'
                                : '#64748b'
                          }
                          strokeWidth="2"
                        />
                      </g>
                    )}
                  </g>
                )}

                {/* Cooldown rim indicator */}
                {cooldownProgress > 0 && (
                  <g>
                    <circle cx="0" cy="0" r="98" fill="rgba(45, 25, 22, 0.08)" />
                    <circle
                      cx="0"
                      cy="0"
                      r="96"
                      fill="none"
                      stroke="#c43e37"
                      strokeWidth="4.2"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringDashOffset}
                      transform="rotate(-90)"
                    />
                  </g>
                )}
              </g>
            )}
          </svg>

          {cooldownProgress > 0 && cooldownMsLeft > 450 && (
            <div className="cooldown-pill" aria-live="polite">
              稍等 {(cooldownMsLeft / 1000).toFixed(1)}s
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
