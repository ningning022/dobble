import { describe, expect, it } from 'vitest';
import { INK_PALETTE, SYMBOL_ASSETS } from '../assets/symbols';
import {
  assertValidDeck,
  dealDeck,
  findCommonSymbol,
  generateProjectivePlane,
  maxCardsForOrder,
  type PrimeOrder,
} from './deck';

describe('Finite Projective Plane PG(2, q) deck engine', () => {
  const primes: PrimeOrder[] = [2, 3, 5, 7];

  for (const q of primes) {
    it(`generates an exact valid projective plane for prime q=${q}`, () => {
      const deck = generateProjectivePlane(q);
      expect(deck.length).toBe(maxCardsForOrder(q));
      expect(() => assertValidDeck(deck, q)).not.toThrow();
    });
  }

  it('rejects non-prime orders (e.g. q=4, q=6)', () => {
    expect(() => generateProjectivePlane(4 as PrimeOrder)).toThrow(/Unsupported/);
    expect(() => generateProjectivePlane(6 as PrimeOrder)).toThrow(/Unsupported/);
  });

  it('deals deterministic shuffled subsets that preserve the 1-common-symbol invariant', () => {
    const dealA = dealDeck({ orderQ: 7, deckSize: 55, seed: 20261209 });
    const dealB = dealDeck({ orderQ: 7, deckSize: 55, seed: 20261209 });

    expect(dealA.cards).toEqual(dealB.cards);
    expect(dealA.symbolMap).toEqual(dealB.symbolMap);
    expect(dealA.cards.length).toBe(55);
    expect(() => assertValidDeck(dealA.cards, 7)).not.toThrow();

    // Verify quick 15-card subset and tutorial 13-card deck
    const quick = dealDeck({ orderQ: 7, deckSize: 15, seed: 42 });
    expect(quick.cards.length).toBe(15);
    expect(() => assertValidDeck(quick.cards, 7)).not.toThrow();

    const tutorial = dealDeck({ orderQ: 3, deckSize: 13, seed: 99 });
    expect(tutorial.cards.length).toBe(13);
    expect(() => assertValidDeck(tutorial.cards, 3)).not.toThrow();
  });

  it('shuffles symbol positions inside cards so symbol 0 does not stay pinned at index 0', () => {
    const dealt = dealDeck({ orderQ: 7, deckSize: 57, seed: 777 });
    const positionsOfZero: number[] = [];
    for (const card of dealt.cards) {
      const idx = card.indexOf(0);
      if (idx !== -1) positionsOfZero.push(idx);
    }
    // Symbol 0 appears on q+1 = 8 cards and should occupy multiple distinct slot indices
    expect(positionsOfZero.length).toBe(8);
    expect(new Set(positionsOfZero).size).toBeGreaterThan(2);
  });

  it('finds the unique matching symbol between any two cards', () => {
    const dealt = dealDeck({ orderQ: 7, deckSize: 55, seed: 12345 });
    for (let i = 0; i < dealt.cards.length - 1; i += 1) {
      const common = findCommonSymbol(dealt.cards[i]!, dealt.cards[i + 1]!);
      expect(dealt.cards[i]).toContain(common);
      expect(dealt.cards[i + 1]).toContain(common);
    }
  });
});

describe('57 curated symbol assets integrity', () => {
  it('contains 57 unique icons balanced evenly across 6 ink color buckets', () => {
    expect(SYMBOL_ASSETS.length).toBe(57);
    expect(new Set(SYMBOL_ASSETS.map((s) => s.name)).size).toBe(57);

    const counts = new Map<string, number>();
    for (const sym of SYMBOL_ASSETS) {
      expect(sym.paths.length).toBeGreaterThan(0);
      counts.set(sym.colorBucket, (counts.get(sym.colorBucket) ?? 0) + 1);
    }

    expect(counts.size).toBe(INK_PALETTE.length);
    const values = [...counts.values()];
    expect(Math.max(...values) - Math.min(...values)).toBeLessThanOrEqual(1);
  });
});
