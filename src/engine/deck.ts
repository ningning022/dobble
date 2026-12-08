import { createPrng } from './prng';

export type PrimeOrder = 2 | 3 | 5 | 7;
export type Card = readonly number[];

const PRIME_WHITELIST: readonly PrimeOrder[] = [2, 3, 5, 7];

export function isPrimeOrder(q: number): q is PrimeOrder {
  return (PRIME_WHITELIST as readonly number[]).includes(q);
}

export function maxCardsForOrder(q: PrimeOrder): number {
  return q * q + q + 1;
}

export function symbolsPerCard(q: PrimeOrder): number {
  return q + 1;
}

/**
 * Generates the exact finite projective plane PG(2, q) for prime q.
 * Total symbols = q^2 + q + 1, total cards = q^2 + q + 1, symbols per card = q + 1.
 * Every pair of distinct cards shares strictly 1 common symbol.
 */
export function generateProjectivePlane(q: PrimeOrder): Card[] {
  if (!isPrimeOrder(q)) {
    throw new Error(`Unsupported projective plane order q=${String(q)}. Allowed primes: 2, 3, 5, 7.`);
  }

  const cards: number[][] = [];

  // 1. Line at infinity (horizon card): [0, 1, ..., q]
  const horizon: number[] = [];
  for (let i = 0; i <= q; i += 1) {
    horizon.push(i);
  }
  cards.push(horizon);

  // 2. q vertical lines passing through vanishing point 0
  for (let j = 0; j < q; j += 1) {
    const card: number[] = [0];
    for (let k = 0; k < q; k += 1) {
      card.push(q + 1 + j * q + k);
    }
    cards.push(card);
  }

  // 3. q^2 sloped lines passing through vanishing points 1..q
  for (let slope = 0; slope < q; slope += 1) {
    for (let intercept = 0; intercept < q; intercept += 1) {
      const card: number[] = [slope + 1];
      for (let col = 0; col < q; col += 1) {
        const row = (intercept + slope * col) % q;
        card.push(q + 1 + col * q + row);
      }
      cards.push(card);
    }
  }

  return cards;
}

/**
 * Exhaustive O(N^2) mathematical invariant check:
 * - Every card has strictly q + 1 unique valid symbol indices
 * - Every pair of distinct cards intersects in strictly 1 symbol
 */
export function assertValidDeck(cards: readonly Card[], q: PrimeOrder): void {
  const expectedLen = symbolsPerCard(q);
  const symbolCount = maxCardsForOrder(q);

  if (cards.length < 2) {
    throw new Error(`Deck must have at least 2 cards, got ${cards.length}.`);
  }

  const cardSets: Set<number>[] = [];
  for (let i = 0; i < cards.length; i += 1) {
    const card = cards[i]!;
    if (card.length !== expectedLen) {
      throw new Error(`Card ${i} has ${card.length} symbols, expected ${expectedLen}.`);
    }
    const set = new Set<number>();
    for (const sym of card) {
      if (!Number.isInteger(sym) || sym < 0 || sym >= symbolCount) {
        throw new Error(`Card ${i} has out-of-range symbol ${sym} for q=${q}.`);
      }
      set.add(sym);
    }
    if (set.size !== expectedLen) {
      throw new Error(`Card ${i} contains duplicate symbols.`);
    }
    cardSets.push(set);
  }

  for (let i = 0; i < cardSets.length; i += 1) {
    const setA = cardSets[i]!;
    for (let j = i + 1; j < cardSets.length; j += 1) {
      const setB = cardSets[j]!;
      let shared = 0;
      for (const sym of setA) {
        if (setB.has(sym)) shared += 1;
      }
      if (shared !== 1) {
        throw new Error(`Cards ${i} and ${j} share ${shared} symbols; expected strictly 1.`);
      }
    }
  }
}

export function findCommonSymbol(cardA: Card, cardB: Card): number {
  const setA = new Set(cardA);
  let match: number | null = null;
  for (const sym of cardB) {
    if (setA.has(sym)) {
      if (match !== null) {
        throw new Error(`Invariant violation: cards share multiple symbols (${match}, ${sym}).`);
      }
      match = sym;
    }
  }
  if (match === null) {
    throw new Error('Invariant violation: cards share zero common symbols.');
  }
  return match;
}

export interface DealDeckOptions {
  orderQ: PrimeOrder;
  deckSize?: number;
  seed: number;
  totalVisualSymbols?: number;
}

export interface DealtDeck {
  cards: readonly Card[];
  /** Maps math symbol index [0..q^2+q] -> visual symbol index [0..totalVisualSymbols-1] */
  symbolMap: readonly number[];
  seed: number;
  orderQ: PrimeOrder;
}

/**
 * Generates a shuffled Dobble deck with two-layer Fisher-Yates shuffling:
 * 1. Shuffles card order
 * 2. Shuffles symbol positions inside each card (eliminates vanishing-point position bias)
 * 3. Creates a seeded symbol map into the available visual symbol pool
 */
export function dealDeck(options: DealDeckOptions): DealtDeck {
  const { orderQ, seed, totalVisualSymbols = 57 } = options;
  const fullCount = maxCardsForOrder(orderQ);
  const requestedSize = options.deckSize ?? fullCount;

  if (requestedSize < 2 || requestedSize > fullCount) {
    throw new Error(`deckSize=${requestedSize} out of bounds [2, ${fullCount}] for q=${orderQ}.`);
  }
  if (totalVisualSymbols < fullCount) {
    throw new Error(`Theme has ${totalVisualSymbols} symbols, need at least ${fullCount} for q=${orderQ}.`);
  }

  const prng = createPrng(seed);
  const rawPlane = generateProjectivePlane(orderQ);

  // Two-layer shuffle: card order + intra-card symbol order
  const shuffledCards = prng
    .shuffle(rawPlane)
    .slice(0, requestedSize)
    .map((card) => prng.shuffle(card));

  // Seeded visual symbol mapping so smaller decks (e.g. q=3 tutorial) sample fresh symbols each run
  const visualPool = Array.from({ length: totalVisualSymbols }, (_, idx) => idx);
  const symbolMap = prng.shuffle(visualPool).slice(0, fullCount);

  return {
    cards: shuffledCards,
    symbolMap,
    seed,
    orderQ,
  };
}
