import { describe, expect, it } from "vitest";
import { sha256Hex } from "./sha256";

describe("sha256Hex", () => {
  it("matches the published test vectors", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("agrees with the platform's own implementation, including multi-block and non-ASCII input", async () => {
    const samples = ["a".repeat(55), "a".repeat(56), "a".repeat(64), "x".repeat(1000), "42:3:A:L:deadbeef", "o'yin — ⚽ gol"];
    for (const s of samples) {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
      const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
      expect(sha256Hex(s)).toBe(hex);
    }
  });
});
