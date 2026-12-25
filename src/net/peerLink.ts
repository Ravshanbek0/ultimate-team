import { firebaseSignal, type RtcRole, type Signal } from "../firebase/rtcSignal";
import { decode, encode, type WireControl, type WireFast } from "./matchWire";

/**
 * A direct phone-to-phone connection (WebRTC data channels) between the two players of a room. Two channels with
 * fixed ids on both sides (so no negotiation of channels is needed): "fast" is unordered and never retransmits
 * (stale positions are worthless, a new one is already on its way), "ctl" is reliable and ordered.
 * Without a server, the connection only works when the two networks allow a direct path (STUN); a TURN relay can
 * be added through `VITE_TURN_URL`, `VITE_TURN_USER` and `VITE_TURN_PASS`.
 */

export interface PeerLink {
  sendFast: (msg: WireFast) => void;
  sendControl: (msg: WireControl) => void;
  onFast: (cb: (msg: WireFast) => void) => void;
  onControl: (cb: (msg: WireControl) => void) => void;
  onClose: (cb: () => void) => void;
  /** Milliseconds, measured by pings on the reliable channel (0 until the first answer). */
  rtt: () => number;
  close: () => void;
}

const CONNECT_TIMEOUT_MS = 20000;

function iceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];
  const env = import.meta.env as Record<string, string | undefined>;
  if (env.VITE_TURN_URL) servers.push({ urls: env.VITE_TURN_URL.split(","), username: env.VITE_TURN_USER, credential: env.VITE_TURN_PASS });
  return servers;
}

function wrap(pc: RTCPeerConnection, fast: RTCDataChannel, ctl: RTCDataChannel, cleanup: () => void): PeerLink {
  let fastCb: (m: WireFast) => void = () => {};
  let ctlCb: (m: WireControl) => void = () => {};
  const closeCbs: (() => void)[] = [];
  let rtt = 0;
  let closed = false;
  fast.onmessage = (e) => {
    const m = decode(e.data);
    if (m) fastCb(m as WireFast);
  };
  ctl.onmessage = (e) => {
    const m = decode(e.data) as WireControl | null;
    if (!m) return;
    if (m.k === "ping") {
      ctl.send(encode({ k: "pong", t: m.t }));
      return;
    }
    if (m.k === "pong") {
      rtt = Math.max(0, Date.now() - m.t);
      return;
    }
    ctlCb(m);
  };
  const ping = window.setInterval(() => {
    if (ctl.readyState === "open") ctl.send(encode({ k: "ping", t: Date.now() }));
  }, 2000);
  const shutdown = () => {
    if (closed) return;
    closed = true;
    window.clearInterval(ping);
    cleanup();
    closeCbs.forEach((cb) => cb());
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "failed" || pc.connectionState === "closed" || pc.connectionState === "disconnected") shutdown();
  };
  ctl.onclose = shutdown;
  return {
    sendFast: (m) => {
      if (fast.readyState === "open") fast.send(encode(m));
    },
    sendControl: (m) => {
      if (ctl.readyState === "open") ctl.send(encode(m));
    },
    onFast: (cb) => {
      fastCb = cb;
    },
    onControl: (cb) => {
      ctlCb = cb;
    },
    onClose: (cb) => {
      closeCbs.push(cb);
    },
    rtt: () => rtt,
    close: () => {
      if (!closed) {
        try {
          ctl.send(encode({ k: "bye" }));
        } catch {
          /* already closed */
        }
      }
      try {
        pc.close();
      } catch {
        /* ignore */
      }
      shutdown();
    },
  };
}

/** Connects to the other player of `roomId`. Resolves when both data channels are open; rejects after 20 s. */
export function connectPeer(roomId: string, role: RtcRole, hostAttempt: string): Promise<PeerLink> {
  return connectPeerWith(firebaseSignal(roomId), role, hostAttempt);
}

/** The same, over any signalling channel. */
export function connectPeerWith(signal: Signal, role: RtcRole, hostAttempt: string, timeoutMs = CONNECT_TIMEOUT_MS): Promise<PeerLink> {
  return new Promise<PeerLink>((resolve, reject) => {
    const pc = new RTCPeerConnection({ iceServers: iceServers() });
    const fast = pc.createDataChannel("fast", { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
    const ctl = pc.createDataChannel("ctl", { negotiated: true, id: 2, ordered: true });
    const unsubs: (() => void)[] = [];
    const queued: RTCIceCandidateInit[] = [];
    let remoteSet = false;
    let settled = false;
    // the host picks the attempt id; the guest learns it from the offer it answers
    let attempt: string | null = role === "host" ? hostAttempt : null;
    const stash: { c: RTCIceCandidateInit; a: string }[] = [];

    const cleanup = () => unsubs.forEach((u) => u());
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      try {
        pc.close();
      } catch {
        /* ignore */
      }
      reject(err);
    };
    const timer = window.setTimeout(() => fail(new Error("RTC_TIMEOUT")), timeoutMs);

    const addIce = (c: RTCIceCandidateInit, a: string) => {
      if (attempt === null) {
        stash.push({ c, a });
        return;
      }
      if (a !== attempt) return;
      if (remoteSet) void pc.addIceCandidate(c).catch(() => {});
      else queued.push(c);
    };
    const flush = () => {
      remoteSet = true;
      queued.splice(0).forEach((c) => void pc.addIceCandidate(c).catch(() => {}));
    };
    pc.onicecandidate = (e) => {
      if (e.candidate && attempt !== null) void signal.publishIce(role, attempt, e.candidate.toJSON()).catch(() => {});
    };
    let open = 0;
    const opened = () => {
      open += 1;
      if (open < 2 || settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(wrap(pc, fast, ctl, cleanup));
    };
    fast.onopen = opened;
    ctl.onopen = opened;
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") fail(new Error("RTC_FAILED"));
    };
    unsubs.push(signal.onRemoteIce(role, addIce));

    if (role === "host") {
      void (async () => {
        try {
          await signal.clear();
          unsubs.push(
            signal.onRemoteSdp("host", (m) => {
              if (m.attempt !== attempt || m.type !== "answer" || pc.signalingState !== "have-local-offer") return;
              void pc.setRemoteDescription({ type: "answer", sdp: m.sdp }).then(flush).catch(() => fail(new Error("RTC_FAILED")));
            }),
          );
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          await signal.publishSdp("host", { attempt: hostAttempt, sdp: offer.sdp ?? "", type: "offer" });
        } catch {
          fail(new Error("RTC_FAILED"));
        }
      })();
    } else {
      unsubs.push(
        signal.onRemoteSdp("guest", (m) => {
          if (m.type !== "offer" || pc.signalingState !== "stable" || pc.remoteDescription) return;
          attempt = m.attempt;
          const known = stash.splice(0).filter((x) => x.a === m.attempt);
          known.forEach((x) => queued.push(x.c));
          void (async () => {
            try {
              await pc.setRemoteDescription({ type: "offer", sdp: m.sdp });
              flush();
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              await signal.publishSdp("guest", { attempt: m.attempt, sdp: answer.sdp ?? "", type: "answer" });
            } catch {
              fail(new Error("RTC_FAILED"));
            }
          })();
        }),
      );
    }
  });
}
