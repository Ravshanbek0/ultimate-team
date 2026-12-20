import { describe, expect, it } from "vitest";
import { createRng, hashSeed, mulberry32, shuffleInPlace, weightedPick } from "./rng";

describe("hashSeed", () => {
  it("is deterministic for the same string", () => {
    expect(hashSeed("hello")).toBe(hashSeed("hello"));
  });

  it("differs for different strings", () => {
    expect(hashSeed("hello")).not.toBe(hashSeed("world"));
  });
});

describe("mulberry32", () => {
  it("produces the same stream for the same seed", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const seqA = Array.from({ length: 20 }, () => a());
    const seqB = Array.from({ length: 20 }, () => b());
    expect(seqA).toEqual(seqB);
  });

  it("produces values in [0, 1)", () => {
    const rng = mulberry32(7);
    for (let i = 0; i < 1000; i++) {
      const v = rng();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe("createRng", () => {
  it("is deterministic for a given seed string", () => {
    const a = createRng("daily-2026-01-01");
    const b = createRng("daily-2026-01-01");
    expect(a()).toBe(b());
    expect(a()).toBe(b());
  });

  it("differs for different seed strings", () => {
    const a = createRng("seed-a");
    const b = createRng("seed-b");
    expect(a()).not.toBe(b());
  });
});

describe("shuffleInPlace", () => {
  it("keeps the same elements, possibly reordered", () => {
    const rng = createRng("shuffle-test");
    const items = [1, 2, 3, 4, 5, 6, 7, 8];
    const shuffled = shuffleInPlace(rng, [...items]);
    expect(shuffled.slice().sort((a, b) => a - b)).toEqual(items);
  });

  it("is deterministic for the same seed", () => {
    const a = shuffleInPlace(createRng("fixed"), [1, 2, 3, 4, 5]);
    const b = shuffleInPlace(createRng("fixed"), [1, 2, 3, 4, 5]);
    expect(a).toEqual(b);
  });
});

describe("weightedPick", () => {
  it("always picks the only nonzero-weight index", () => {
    const rng = createRng("weighted");
    for (let i = 0; i < 50; i++) {
      expect(weightedPick(rng, [0, 0, 5, 0])).toBe(2);
    }
  });

  it("distributes roughly by weight over many picks", () => {
    const rng = createRng("weighted-distribution");
    const counts = [0, 0];
    for (let i = 0; i < 10000; i++) {
      counts[weightedPick(rng, [1, 3])]++;
    }
    const ratio = counts[1] / counts[0];
    expect(ratio).toBeGreaterThan(2);
    expect(ratio).toBeLessThan(4);
  });
});
