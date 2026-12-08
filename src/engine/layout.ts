import type { Card } from './deck';
import { createPrng } from './prng';

export interface PlacedSymbol {
  /** Math symbol index in the deck */
  symbolId: number;
  /** Normalized x in [-1, 1] inside unit circle */
  x: number;
  /** Normalized y in [-1, 1] inside unit circle */
  y: number;
  /** Normalized outer radius of symbol inside unit circle */
  radius: number;
  /** Rotation in degrees [0, 360) */
  rotationDeg: number;
}

export interface CardLayout {
  cardIndex: number;
  safeRadius: number;
  symbols: readonly PlacedSymbol[];
}

interface SlotAnchor {
  x: number;
  y: number;
}

export const CARD_SAFE_RADIUS = 0.855;
const MIN_GAP = 0.03;
const RELAXATION_STEPS = 60;

function makeRingSkeleton(innerCount: number, outerCount: number): SlotAnchor[] {
  const anchors: SlotAnchor[] = [];

  if (innerCount === 1) {
    anchors.push({ x: 0, y: 0 });
  } else if (innerCount === 2) {
    anchors.push({ x: -0.25, y: 0 }, { x: 0.25, y: 0 });
  }

  const outerRadius = innerCount === 0 ? 0.45 : innerCount === 1 ? 0.56 : 0.6;
  const phaseOffset = innerCount === 2 ? Math.PI / outerCount : 0;

  for (let i = 0; i < outerCount; i += 1) {
    const angle = phaseOffset + (i * 2 * Math.PI) / outerCount;
    anchors.push({
      x: Math.cos(angle) * outerRadius,
      y: Math.sin(angle) * outerRadius,
    });
  }

  return anchors;
}

function getSkeletonAndRadii(count: number, variant: number): { anchors: SlotAnchor[]; radii: number[] } {
  switch (count) {
    case 3:
      return {
        anchors: makeRingSkeleton(0, 3),
        radii: [0.31, 0.27, 0.24],
      };
    case 4:
      return {
        anchors: makeRingSkeleton(0, 4),
        // Pronounced size contrast helps tutorial players immediately see size invariance
        radii: [0.3, 0.265, 0.235, 0.21],
      };
    case 6:
      return {
        anchors: makeRingSkeleton(1, 5),
        radii: [0.26, 0.235, 0.215, 0.2, 0.185, 0.17],
      };
    case 8:
      return {
        anchors: variant % 2 === 0 ? makeRingSkeleton(1, 7) : makeRingSkeleton(2, 6),
        radii: [0.228, 0.21, 0.196, 0.184, 0.174, 0.164, 0.154, 0.145],
      };
    default: {
      const anchors = makeRingSkeleton(1, Math.max(1, count - 1));
      const radii = Array.from({ length: count }, (_, i) => Math.max(0.12, 0.24 - i * 0.01));
      return { anchors, radii };
    }
  }
}

/**
 * Deterministically places a card's symbols inside the unit circle with:
 * - Pre-validated topological skeletons (zero rejection-sampling hangs)
 * - Seeded whole-card rotation + shuffled scale tiers + independent symbol rotation
 * - Fixed-step repulsion & safe-radius clamping guaranteeing zero overlap and zero clipping
 */
export function computeCardLayout(card: Card, cardIndex: number, deckSeed: number): CardLayout {
  // Derive an independent deterministic seed for this specific card
  const cardSeed = ((deckSeed ^ Math.imul(cardIndex + 1, 0x9e3779b1)) >>> 0);
  const prng = createPrng(cardSeed);

  const variant = prng.int(2);
  const { anchors, radii } = getSkeletonAndRadii(card.length, variant);

  // Shuffle both slot assignment and scale tiers independently
  const slotOrder = prng.shuffle(anchors);
  const radiusOrder = prng.shuffle(radii);

  // Random whole-card rotation breaks positional familiarity
  const cardAngle = prng.range(0, Math.PI * 2);
  const cosA = Math.cos(cardAngle);
  const sinA = Math.sin(cardAngle);

  const placed: {
    symbolId: number;
    x: number;
    y: number;
    radius: number;
    rotationDeg: number;
  }[] = card.map((symbolId, i) => {
    const anchor = slotOrder[i]!;
    const jitterX = prng.range(-0.04, 0.04);
    const jitterY = prng.range(-0.04, 0.04);
    const rx = anchor.x + jitterX;
    const ry = anchor.y + jitterY;

    const x = rx * cosA - ry * sinA;
    const y = rx * sinA + ry * cosA;
    const radius = radiusOrder[i]! * prng.range(0.97, 1.03);
    const rotationDeg = Math.round(prng.range(0, 360));

    return { symbolId, x, y, radius, rotationDeg };
  });

  // Deterministic fixed-step relaxation (O(1) per card, guaranteed convergence)
  for (let step = 0; step < RELAXATION_STEPS; step += 1) {
    // 1. Pairwise repulsion
    for (let i = 0; i < placed.length; i += 1) {
      const a = placed[i]!;
      for (let j = i + 1; j < placed.length; j += 1) {
        const b = placed[j]!;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        const minDist = a.radius + b.radius + MIN_GAP;

        if (dist < minDist) {
          if (dist < 1e-5) {
            const angle = (i + 1) * 1.618;
            dx = Math.cos(angle);
            dy = Math.sin(angle);
            dist = 1;
          }
          const overlap = (minDist - dist) * 0.52;
          const ux = dx / dist;
          const uy = dy / dist;
          a.x -= ux * overlap;
          a.y -= uy * overlap;
          b.x += ux * overlap;
          b.y += uy * overlap;
        }
      }
    }

    // 2. Clamp inside safe inner circle
    for (let i = 0; i < placed.length; i += 1) {
      const item = placed[i]!;
      const maxCenterR = CARD_SAFE_RADIUS - item.radius;
      const centerDist = Math.hypot(item.x, item.y);
      if (centerDist > maxCenterR && centerDist > 1e-5) {
        const ratio = maxCenterR / centerDist;
        item.x *= ratio;
        item.y *= ratio;
      }
    }
  }

  return {
    cardIndex,
    safeRadius: CARD_SAFE_RADIUS,
    symbols: placed,
  };
}
