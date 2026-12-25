import { describe, expect, it } from "vitest";
import { InputSender, RemoteInput, SnapshotBuffer, decode, encode } from "./matchWire";
import type { Snapshot } from "../engine/arcadeSnapshot";

function snap(n: number, x: number): Snapshot {
  return { n, t: n / 30, ph: "play", h: 1, s: [0, 0], b: [x, 10, -1, 0, 0], p: [x, 10, 1, 0, 5, x + 1, 20, 1, 0, 0], c: [0, 1], ct: null, cd: 0, ev: null };
}

describe("RemoteInput", () => {
  it("delivers each press exactly once, even if the packet is repeated", () => {
    const r = new RemoteInput();
    const s = new InputSender();
    s.press("shoot");
    const p = s.packet(0.5, -0.5);
    r.receive(p, 0);
    expect(r.take(10)).toMatchObject({ dx: 0.5, dy: -0.5, shoot: true, pass: false });
    r.receive(p, 20); // duplicate / late: ignored
    expect(r.take(30).shoot).toBe(false);
    s.press("pass");
    r.receive(s.packet(0, 0), 40);
    expect(r.take(50).pass).toBe(true);
    expect(r.take(60).pass).toBe(false);
  });

  it("a press is not lost when the packet carrying it is dropped (counters, not events)", () => {
    const r = new RemoteInput();
    const s = new InputSender();
    s.press("contest");
    s.packet(0, 0); // lost on the way
    r.receive(s.packet(0, 0), 100);
    expect(r.take(110).contest).toBe(true);
  });

  it("releases the stick when the guest has gone quiet", () => {
    const r = new RemoteInput();
    const s = new InputSender();
    r.receive(s.packet(1, 0), 0);
    expect(r.take(100).dx).toBe(1);
    expect(r.take(1000).dx).toBe(0);
  });

  it("ignores out-of-range and non-finite values", () => {
    const r = new RemoteInput();
    r.receive({ k: "in", seq: 1, dx: 50, dy: Number.NaN, pass: 0, shoot: 0, sw: 0, contest: 0 }, 0);
    expect(r.take(5)).toMatchObject({ dx: 1, dy: 0 });
  });
});

describe("wire format and snapshot buffer", () => {
  it("round-trips messages and ignores garbage", () => {
    expect(decode(encode({ k: "ping", t: 5 }))).toEqual({ k: "ping", t: 5 });
    expect(decode("not json")).toBeNull();
    expect(decode(42)).toBeNull();
  });

  it("draws between snapshots and survives a missing one", () => {
    const b = new SnapshotBuffer();
    expect(b.frame(0.033)).toBeNull();
    for (const n of [1, 2, 4, 5, 6, 7, 8]) b.push(snap(n, n * 2)); // step 3 never arrived
    let f = null;
    for (let i = 0; i < 4; i++) f = b.frame(1 / 30);
    expect(f).not.toBeNull();
    expect(f!.bodies).toHaveLength(2);
    expect(f!.ball.x).toBeGreaterThan(0);
    expect(f!.ball.x).toBeLessThanOrEqual(16);
    expect(b.latest()!.n).toBe(8);
  });
});
