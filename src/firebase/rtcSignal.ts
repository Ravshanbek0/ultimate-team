import { get, off, onChildAdded, onValue, push, ref, remove, set } from "firebase/database";
import { getFirebaseDb } from "./app";

/**
 * The signalling for a WebRTC connection between the two players of a room: the offer, the answer and the ICE
 * candidates travel through the Realtime Database at `rooms/{roomId}/rtc`, only until the phones are connected
 * (the match itself never goes through the database). Everything is tagged with an `attempt` id so a stale
 * offer from an earlier try is never used.
 */

export type RtcRole = "host" | "guest";

export interface SdpMessage {
  attempt: string;
  sdp: string;
  type: "offer" | "answer";
}

const base = (roomId: string) => `rooms/${roomId}/rtc`;

export async function clearRtc(roomId: string): Promise<void> {
  await remove(ref(getFirebaseDb(), base(roomId)));
}

export async function publishSdp(roomId: string, role: RtcRole, msg: SdpMessage): Promise<void> {
  await set(ref(getFirebaseDb(), `${base(roomId)}/${role === "host" ? "offer" : "answer"}`), msg);
}

/** Calls back with the other side's SDP (offer for the guest, answer for the host) whenever it is (re)written. */
export function onRemoteSdp(roomId: string, role: RtcRole, cb: (msg: SdpMessage) => void): () => void {
  const r = ref(getFirebaseDb(), `${base(roomId)}/${role === "host" ? "answer" : "offer"}`);
  onValue(r, (snap) => {
    const v = snap.val() as SdpMessage | null;
    if (v && typeof v.sdp === "string" && typeof v.attempt === "string") cb(v);
  });
  return () => off(r);
}

export async function publishIce(roomId: string, role: RtcRole, attempt: string, candidate: RTCIceCandidateInit): Promise<void> {
  await push(ref(getFirebaseDb(), `${base(roomId)}/ice/${role}`), {
    attempt,
    candidate: candidate.candidate ?? "",
    sdpMid: candidate.sdpMid ?? null,
    sdpMLineIndex: candidate.sdpMLineIndex ?? null,
  });
}

/** Calls back with every ICE candidate the other side publishes (including the ones already there). */
export function onRemoteIce(roomId: string, role: RtcRole, cb: (c: RTCIceCandidateInit, attempt: string) => void): () => void {
  const r = ref(getFirebaseDb(), `${base(roomId)}/ice/${role === "host" ? "guest" : "host"}`);
  onChildAdded(r, (snap) => {
    const v = snap.val() as { attempt?: string; candidate?: string; sdpMid?: string | null; sdpMLineIndex?: number | null } | null;
    if (!v || typeof v.attempt !== "string" || typeof v.candidate !== "string") return;
    cb({ candidate: v.candidate, sdpMid: v.sdpMid ?? undefined, sdpMLineIndex: v.sdpMLineIndex ?? undefined }, v.attempt);
  });
  return () => off(r);
}

/** What a connection needs from a signalling channel: the Realtime Database in the app, a plain in-memory pair in tests. */
export interface Signal {
  clear: () => Promise<void>;
  publishSdp: (role: RtcRole, msg: SdpMessage) => Promise<void>;
  onRemoteSdp: (role: RtcRole, cb: (msg: SdpMessage) => void) => () => void;
  publishIce: (role: RtcRole, attempt: string, candidate: RTCIceCandidateInit) => Promise<void>;
  onRemoteIce: (role: RtcRole, cb: (c: RTCIceCandidateInit, attempt: string) => void) => () => void;
}

export function firebaseSignal(roomId: string): Signal {
  return {
    clear: () => clearRtc(roomId),
    publishSdp: (role, msg) => publishSdp(roomId, role, msg),
    onRemoteSdp: (role, cb) => onRemoteSdp(roomId, role, cb),
    publishIce: (role, attempt, c) => publishIce(roomId, role, attempt, c),
    onRemoteIce: (role, cb) => onRemoteIce(roomId, role, cb),
  };
}

/** Reads the offer once (for the guest that arrives after the host published it). */
export async function readOffer(roomId: string): Promise<SdpMessage | null> {
  const snap = await get(ref(getFirebaseDb(), `${base(roomId)}/offer`));
  return (snap.val() as SdpMessage | null) ?? null;
}
