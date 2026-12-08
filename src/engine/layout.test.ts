import { describe, expect, it } from 'vitest';
import { dealDeck } from './deck';
import { hitTestCard } from './hitTest';
import { CARD_SAFE_RADIUS, computeCardLayout } from './layout';

describe('Deterministic unit-circle circular card layout', () => {
  it('produces zero pairwise overlap and stays inside safe radius across 200 classic 8-symbol cards', () => {
    const seeds = [1, 42, 999, 20261209];
    for (const seed of seeds) {
      const dealt = dealDeck({ orderQ: 7, deckSize: 55, seed });
      for (let i = 0; i < dealt.cards.length; i += 1) {
        const layout = computeCardLayout(dealt.cards[i]!, i, seed);
        expect(layout.symbols.length).toBe(8);

        for (let a = 0; a < layout.symbols.length; a += 1) {
          const symA = layout.symbols[a]!;
          const edgeDist = Math.hypot(symA.x, symA.y) + symA.radius;
          expect(edgeDist).toBeLessThanOrEqual(CARD_SAFE_RADIUS + 0.002);

          for (let b = a + 1; b < layout.symbols.length; b += 1) {
            const symB = layout.symbols[b]!;
            const dist = Math.hypot(symA.x - symB.x, symA.y - symB.y);
            expect(dist).toBeGreaterThanOrEqual(symA.radius + symB.radius - 0.002);
          }
        }
      }
    }
  });

  it('produces zero overlap and stays inside safe radius for tutorial 4-symbol cards', () => {
    const dealt = dealDeck({ orderQ: 3, deckSize: 13, seed: 31415 });
    for (let i = 0; i < dealt.cards.length; i += 1) {
      const layout = computeCardLayout(dealt.cards[i]!, i, 31415);
      expect(layout.symbols.length).toBe(4);
      for (let a = 0; a < layout.symbols.length; a += 1) {
        const symA = layout.symbols[a]!;
        expect(Math.hypot(symA.x, symA.y) + symA.radius).toBeLessThanOrEqual(CARD_SAFE_RADIUS + 0.002);
        for (let b = a + 1; b < layout.symbols.length; b += 1) {
          const symB = layout.symbols[b]!;
          expect(Math.hypot(symA.x - symB.x, symA.y - symB.y)).toBeGreaterThanOrEqual(
            symA.radius + symB.radius - 0.002,
          );
        }
      }
    }
  });

  it('is 100% deterministic for the same card and seed', () => {
    const dealt = dealDeck({ orderQ: 7, deckSize: 15, seed: 8888 });
    const a = computeCardLayout(dealt.cards[0]!, 0, 8888);
    const b = computeCardLayout(dealt.cards[0]!, 0, 8888);
    expect(a).toEqual(b);
  });
});

describe('Unit-circle geometric hit testing', () => {
  it('distinguishes HIT_MATCH, HIT_WRONG_SYMBOL, and HIT_BLANK accurately', () => {
    const dealt = dealDeck({ orderQ: 7, deckSize: 15, seed: 101 });
    const layout = computeCardLayout(dealt.cards[0]!, 0, 101);
    const target = layout.symbols[0]!;
    const wrong = layout.symbols[1]!;

    const matchRes = hitTestCard({
      nx: target.x,
      ny: target.y,
      layout,
      targetSymbolId: target.symbolId,
      cardRadiusPx: 160,
    });
    expect(matchRes.kind).toBe('HIT_MATCH');

    const wrongRes = hitTestCard({
      nx: wrong.x,
      ny: wrong.y,
      layout,
      targetSymbolId: target.symbolId,
      cardRadiusPx: 160,
    });
    expect(wrongRes.kind).toBe('HIT_WRONG_SYMBOL');

    // Outside card rim -> HIT_BLANK (no false penalty)
    const outsideRes = hitTestCard({
      nx: 1.15,
      ny: 0,
      layout,
      targetSymbolId: target.symbolId,
      cardRadiusPx: 160,
    });
    expect(outsideRes.kind).toBe('HIT_BLANK');
  });
});
