import { useCallback, useEffect, useRef, useState } from "react";
import type { PlayCue } from "../../../engine/playSim";

/**
 * Stadium sound for the live match, synthesised with the Web Audio API (no audio files): a crowd murmur
 * that swells on chances and goals, a referee's whistle, the thump of a kick, a roar and a groan.
 * Off until the user turns it on (browsers only start audio after a tap); the choice is remembered.
 */

const STORAGE_KEY = "ultimate-xi.sound";

class StadiumSound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private crowd: GainNode | null = null;
  private noise: AudioBuffer | null = null;

  async start(): Promise<void> {
    if (typeof window === "undefined") return;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    if (!this.ctx) {
      const ctx = new Ctor();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(ctx.destination);
      const length = ctx.sampleRate * 2;
      this.noise = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      // brown-ish noise: smoother than white, closer to a distant crowd
      let last = 0;
      for (let i = 0; i < length; i++) {
        last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
        data[i] = last * 3.5;
      }
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = "bandpass";
      band.frequency.value = 520;
      band.Q.value = 0.5;
      this.crowd = ctx.createGain();
      this.crowd.gain.value = 0.05;
      src.connect(band).connect(this.crowd).connect(this.master);
      src.start();
    }
    if (this.ctx.state === "suspended") await this.ctx.resume();
  }

  stop(): void {
    void this.ctx?.suspend();
  }

  dispose(): void {
    void this.ctx?.close();
    this.ctx = null;
  }

  private swell(peak: number, up: number, down: number): void {
    if (!this.ctx || !this.crowd) return;
    const now = this.ctx.currentTime;
    const g = this.crowd.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(peak, now + up);
    g.linearRampToValueAtTime(0.05, now + up + down);
  }

  private burst(freq: number, ms: number, gain: number, type: BiquadFilterType = "lowpass"): void {
    if (!this.ctx || !this.master || !this.noise) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    const g = this.ctx.createGain();
    const now = this.ctx.currentTime;
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + ms / 1000);
    src.connect(filter).connect(g).connect(this.master);
    src.start(now, Math.random() * 1.5, ms / 1000 + 0.05);
  }

  private whistle(length: number): void {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = 2900;
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 34;
    const depth = this.ctx.createGain();
    depth.gain.value = 140;
    lfo.connect(depth).connect(osc.frequency);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.16, now + 0.03);
    g.gain.setValueAtTime(0.16, now + length - 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, now + length);
    osc.connect(g).connect(this.master);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + length + 0.05);
    lfo.stop(now + length + 0.05);
  }

  cue(cue: PlayCue): void {
    if (!this.ctx || this.ctx.state !== "running") return;
    switch (cue) {
      case "kick":
        this.burst(260, 130, 0.5);
        this.swell(0.07, 0.1, 0.5);
        break;
      case "whistle":
        this.whistle(0.45);
        break;
      case "card":
        this.whistle(0.3);
        this.swell(0.1, 0.2, 1.2);
        break;
      case "roar":
        this.swell(0.34, 0.35, 3.2);
        this.burst(900, 700, 0.25, "bandpass");
        break;
      case "groan":
        this.swell(0.13, 0.2, 1.4);
        break;
    }
  }
}

/** Sound switch and cue player for the live view. */
export function useLiveSound(): { enabled: boolean; toggle: () => void; cue: (cue: PlayCue) => void } {
  const engine = useRef<StadiumSound | null>(null);
  const [enabled, setEnabled] = useState(false);

  const ensure = useCallback((): StadiumSound => {
    if (!engine.current) engine.current = new StadiumSound();
    return engine.current;
  }, []);

  useEffect(() => {
    let wanted = false;
    try {
      wanted = window.localStorage.getItem(STORAGE_KEY) === "1";
    } catch {
      wanted = false;
    }
    let onTap: (() => void) | null = null;
    if (wanted) {
      // a remembered "on": browsers still need a tap before audio may play
      onTap = () => {
        void ensure()
          .start()
          .then(() => setEnabled(true));
      };
      window.addEventListener("pointerdown", onTap, { once: true });
    }
    return () => {
      if (onTap) window.removeEventListener("pointerdown", onTap);
      engine.current?.dispose();
      engine.current = null;
    };
  }, [ensure]);

  const toggle = useCallback(() => {
    const engineNow = ensure();
    if (enabled) {
      engineNow.stop();
      setEnabled(false);
      try {
        window.localStorage.setItem(STORAGE_KEY, "0");
      } catch {
        /* storage may be unavailable */
      }
      return;
    }
    void engineNow.start().then(() => {
      setEnabled(true);
      try {
        window.localStorage.setItem(STORAGE_KEY, "1");
      } catch {
        /* storage may be unavailable */
      }
    });
  }, [enabled, ensure]);

  const cue = useCallback(
    (c: PlayCue) => {
      if (enabled) engine.current?.cue(c);
    },
    [enabled],
  );

  return { enabled, toggle, cue };
}
