import type { CardLayout } from './layout';

export type HitTestResult =
  | { kind: 'HIT_MATCH'; symbolId: number; distance: number }
  | { kind: 'HIT_WRONG_SYMBOL'; symbolId: number; distance: number }
  | { kind: 'HIT_BLANK' };

export interface HitTestOptions {
  /** Normalized x in [-1, 1] relative to card center */
  nx: number;
  /** Normalized y in [-1, 1] relative to card center */
  ny: number;
  layout: CardLayout;
  targetSymbolId: number;
  /** Rendered card radius in CSS pixels for enforcing mobile touch-target floor */
  cardRadiusPx?: number;
}

const MIN_TOUCH_RADIUS_PX = 22; // 44px diameter minimum touch target

/**
 * Pure geometric unit-circle hit-testing.
 * Bypasses rotated rectangular DOM bounding boxes to prevent false-positive wrong taps,
 * and silently ignores pure blank-space clicks (HIT_BLANK).
 */
export function hitTestCard(options: HitTestOptions): HitTestResult {
  const { nx, ny, layout, targetSymbolId, cardRadiusPx } = options;

  // Outside circular card edge
  if (Math.hypot(nx, ny) > 1.02) {
    return { kind: 'HIT_BLANK' };
  }

  const minNormalizedHitRadius = cardRadiusPx && cardRadiusPx > 0
    ? Math.min(MIN_TOUCH_RADIUS_PX / cardRadiusPx, 0.23)
    : 0.17;

  let bestSymbolId: number | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const sym of layout.symbols) {
    const dist = Math.hypot(nx - sym.x, ny - sym.y);
    const effectiveRadius = Math.max(sym.radius * 1.14, minNormalizedHitRadius);

    if (dist <= effectiveRadius) {
      // Nearest-neighbor resolution weighted by symbol radius
      const normalizedScore = dist / sym.radius;
      if (normalizedScore < bestScore) {
        bestScore = normalizedScore;
        bestSymbolId = sym.symbolId;
        bestDistance = dist;
      }
    }
  }

  if (bestSymbolId === null) {
    return { kind: 'HIT_BLANK' };
  }

  if (bestSymbolId === targetSymbolId) {
    return { kind: 'HIT_MATCH', symbolId: bestSymbolId, distance: bestDistance };
  }

  return { kind: 'HIT_WRONG_SYMBOL', symbolId: bestSymbolId, distance: bestDistance };
}
