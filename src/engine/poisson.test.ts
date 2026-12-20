import { describe, expect, it } from "vitest";
import { createRng } from "./rng";
import { poissonRandom } from "./poisson";

describe("poissonRandom", () => {
  it("returns non-negative integers", () => {
    const rng = createRng("poisson-nonneg");
    for (let i = 0; i < 500; i++) {
      const v = poissonRandom(rng, 1.35);
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
    }
  });

  it("averages close to lambda over many draws", () => {
    const rng = createRng("poisson-average");
    const lambda = 2.2;
    const n = 20000;
    let total = 0;
    for (let i = 0; i < n; i++) total += poissonRandom(rng, lambda);
    const mean = total / n;
    expect(mean).toBeGreaterThan(lambda - 0.1);
    expect(mean).toBeLessThan(lambda + 0.1);
  });

  it("is deterministic for the same rng seed", () => {
    const a = createRng("poisson-seed");
    const b = createRng("poisson-seed");
    const seqA = Array.from({ length: 30 }, () => poissonRandom(a, 1.5));
    const seqB = Array.from({ length: 30 }, () => poissonRandom(b, 1.5));
    expect(seqA).toEqual(seqB);
  });
});
