// Pure selection logic for the prize draw, kept free of the database so it
// can be reasoned about (and tested) on its own.

export interface DrawCandidate {
  id: number;
  stock: number;
  weight: number;
}

/**
 * Only prizes that can actually be handed out take part. Filtering BEFORE the
 * weighted pick is what renormalises the odds: a sold-out prize drops out of
 * the sum, so the remaining chances still add to 100% and nothing is skewed
 * by a prize that cannot be won.
 */
export function eligibleCandidates<T extends DrawCandidate>(prizes: T[]): T[] {
  return prizes.filter((p) => p.stock > 0 && p.weight > 0 && Number.isFinite(p.weight));
}

/** Uniform float in [0, 1) from the platform CSPRNG (never Math.random). */
export function secureRandom(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] / 4294967296;
}

/**
 * Weighted pick among already-eligible candidates. Returns null if there is
 * nothing to pick. `rand` is injectable for tests.
 */
export function pickWeighted<T extends DrawCandidate>(
  candidates: T[],
  rand: () => number = secureRandom,
): T | null {
  if (candidates.length === 0) return null;
  const total = candidates.reduce((sum, p) => sum + p.weight, 0);
  if (!(total > 0)) return null;
  let roll = rand() * total;
  for (const p of candidates) {
    roll -= p.weight;
    if (roll < 0) return p;
  }
  // Floating-point residue can leave roll at ~0 after the last subtraction.
  return candidates[candidates.length - 1];
}
