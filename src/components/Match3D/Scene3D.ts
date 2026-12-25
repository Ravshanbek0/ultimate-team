import {
  AmbientLight,
  BoxGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CircleGeometry,
  Color,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  RepeatWrapping,
  RingGeometry,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
  WebGLRenderer,
} from "three";
import type { RenderFrame } from "../../engine/arcadeSnapshot";
import { GOAL_Y_MAX, GOAL_Y_MIN, PITCH_H, PITCH_W } from "../../engine/pitchLayout";

/**
 * A 3D view of a football match for the phone: stadium, pitch, 22 low-poly players and a ball, a broadcast camera
 * that follows the ball. It only draws what it is given (`RenderFrame` / positions); it has no game logic. Pitch
 * coordinates map to the world as x -> X (along the pitch), y -> Z (across it), up is Y; `mirrored` turns the
 * view around by 180 degrees (the second player of an online match sees his own team attack to the right).
 */

export interface RosterEntry {
  /** Same order as `RenderFrame.bodies`. */
  side: "A" | "B";
  number: number;
  keeper: boolean;
  /** Short label shown over the player the user moves. */
  name: string;
}

export interface SceneOptions {
  /** Which side's colours are "mine" (blue); the other side is red. */
  mineSide: "A" | "B";
  mirrored: boolean;
  roster: RosterEntry[];
}

export type CameraMode = "follow" | "wide";

const KIT_MINE = { shirt: 0x2f6df0, shorts: 0xf5f7fb, keeper: 0x16c7d9 };
const KIT_THEIRS = { shirt: 0xe23a3a, shorts: 0x1c2230, keeper: 0xf0a020 };
const SKIN = [0xf1c9a5, 0xd9a47a, 0xa8714a, 0x6b4328];
const SCALE = 0.9; // players are drawn somewhat larger than life so they read on a phone, but small enough that the pitch feels wide

function pitchTexture(): CanvasTexture {
  const w = 2048;
  const h = Math.round((w * PITCH_H) / PITCH_W);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  const k = w / PITCH_W;
  const stripes = 12;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? "#1d7a45" : "#19703f";
    ctx.fillRect((PITCH_W / stripes) * i * k, 0, (PITCH_W / stripes) * k + 1, h);
  }
  ctx.strokeStyle = "rgba(255,255,255,0.92)";
  ctx.lineWidth = 0.32 * k;
  const X = (x: number) => x * k;
  const Y = (y: number) => y * k;
  ctx.strokeRect(X(0.2), Y(0.2), X(PITCH_W - 0.4), Y(PITCH_H - 0.4));
  ctx.beginPath();
  ctx.moveTo(X(PITCH_W / 2), Y(0));
  ctx.lineTo(X(PITCH_W / 2), Y(PITCH_H));
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(X(PITCH_W / 2), Y(PITCH_H / 2), 8 * k, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.beginPath();
  ctx.arc(X(PITCH_W / 2), Y(PITCH_H / 2), 0.5 * k, 0, Math.PI * 2);
  ctx.fill();
  for (const left of [true, false]) {
    const bx = left ? 0 : PITCH_W - 16;
    ctx.strokeRect(X(bx), Y(PITCH_H / 2 - 16), 16 * k, 32 * k);
    const sx = left ? 0 : PITCH_W - 6;
    ctx.strokeRect(X(sx), Y(PITCH_H / 2 - 8), 6 * k, 16 * k);
    ctx.beginPath();
    ctx.arc(X(left ? 11 : PITCH_W - 11), Y(PITCH_H / 2), 0.45 * k, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function crowdTexture(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#1b2233";
  ctx.fillRect(0, 0, 512, 128);
  const colors = ["#e23a3a", "#2f6df0", "#f5f7fb", "#f0c020", "#2a3350", "#394467"];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 1400; i++) {
    ctx.fillStyle = colors[Math.floor(rnd() * colors.length)];
    ctx.fillRect(rnd() * 512, rnd() * 128, 3, 4);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = RepeatWrapping;
  t.repeat.set(4, 1);
  return t;
}

function numberSprite(label: string, color = "#ffffff"): Sprite {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext("2d")!;
  ctx.font = "700 44px Inter Variable, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 8;
  ctx.strokeStyle = "rgba(0,0,0,0.65)";
  ctx.strokeText(label, 64, 34);
  ctx.fillStyle = color;
  ctx.fillText(label, 64, 34);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  const s = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  s.scale.set(2.5, 1.25, 1);
  s.renderOrder = 10;
  return s;
}

interface PlayerRig {
  group: Group;
  legL: Mesh;
  legR: Mesh;
  armL: Mesh;
  armR: Mesh;
  ring: Mesh;
  ringCone: Mesh;
  label: Sprite | null;
  facing: number;
  phase: number;
  keeper: boolean;
}

export class Scene3D {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(42, 1, 0.5, 400);
  private rigs: PlayerRig[] = [];
  private ball: Mesh;
  private ballShadow: Mesh;
  private contestRings: Mesh[] = [];
  private pitchTex: CanvasTexture;
  private crowdTex: CanvasTexture;
  private camX = 0;
  private camZ = 0;
  private time = 0;
  private opts: SceneOptions;
  private labelCache = new Map<string, Sprite>();
  private width = 1;
  private height = 1;
  mode: CameraMode = "follow";

  constructor(canvas: HTMLCanvasElement, opts: SceneOptions) {
    this.opts = opts;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x0b1220);
    this.scene.background = new Color(0x0b1220);
    this.scene.fog = new Fog(0x0b1220, 120, 260);

    this.scene.add(new HemisphereLight(0xdfeaff, 0x1b3a26, 1.15));
    this.scene.add(new AmbientLight(0xffffff, 0.25));
    const sun = new DirectionalLight(0xffffff, 1.0);
    sun.position.set(-30, 60, 40);
    this.scene.add(sun);

    this.pitchTex = pitchTexture();
    const pitch = new Mesh(new PlaneGeometry(PITCH_W, PITCH_H), new MeshBasicMaterial({ map: this.pitchTex }));
    pitch.rotation.x = -Math.PI / 2;
    this.scene.add(pitch);
    const apron = new Mesh(new PlaneGeometry(PITCH_W + 22, PITCH_H + 18), new MeshBasicMaterial({ color: 0x145c33 }));
    apron.rotation.x = -Math.PI / 2;
    apron.position.y = -0.03;
    this.scene.add(apron);

    this.crowdTex = crowdTexture();
    this.buildStands();
    this.buildGoals();

    this.ball = new Mesh(new SphereGeometry(0.5, 16, 12), new MeshLambertMaterial({ color: 0xfafafa }));
    this.scene.add(this.ball);
    this.ballShadow = new Mesh(new CircleGeometry(0.55, 16), new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 }));
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.scene.add(this.ballShadow);

    opts.roster.forEach((r, i) => this.rigs.push(this.makePlayer(r, i)));
    for (let i = 0; i < 6; i++) {
      const ring = new Mesh(new RingGeometry(1.5, 1.9, 24), new MeshBasicMaterial({ color: 0xff8a3d, transparent: true, opacity: 0.9 }));
      ring.rotation.x = -Math.PI / 2;
      ring.visible = false;
      this.scene.add(ring);
      this.contestRings.push(ring);
    }
  }

  private world(px: number, py: number): { x: number; z: number } {
    const m = this.opts.mirrored ? -1 : 1;
    return { x: (px - PITCH_W / 2) * m, z: (py - PITCH_H / 2) * m };
  }

  private buildStands(): void {
    const mat = new MeshLambertMaterial({ map: this.crowdTex });
    const wallMat = new MeshLambertMaterial({ color: 0x232b3f });
    const addStand = (w: number, x: number, z: number, rotY: number, tilt: number) => {
      const g = new Group();
      const slope = new Mesh(new PlaneGeometry(w, 10), mat);
      slope.position.set(0, 4.6, 0);
      slope.rotation.x = -tilt;
      g.add(slope);
      const wall = new Mesh(new BoxGeometry(w, 2.2, 0.6), wallMat);
      wall.position.set(0, 1.1, 3);
      g.add(wall);
      g.position.set(x, 0, z);
      g.rotation.y = rotY;
      this.scene.add(g);
    };
    addStand(PITCH_W + 22, 0, -(PITCH_H / 2 + 7), 0, 0.8);
    addStand(PITCH_W + 22, 0, PITCH_H / 2 + 7, Math.PI, 0.8);
    addStand(PITCH_H + 18, -(PITCH_W / 2 + 8), 0, Math.PI / 2, 0.8);
    addStand(PITCH_H + 18, PITCH_W / 2 + 8, 0, -Math.PI / 2, 0.8);
  }

  private buildGoals(): void {
    const post = new MeshLambertMaterial({ color: 0xf4f6fa });
    const net = new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22 });
    const gw = GOAL_Y_MAX - GOAL_Y_MIN;
    for (const dir of [-1, 1]) {
      const g = new Group();
      const x = (PITCH_W / 2) * dir;
      const bar = new Mesh(new BoxGeometry(0.3, 0.3, gw), post);
      bar.position.set(0, 2.5, 0);
      g.add(bar);
      for (const s of [-1, 1]) {
        const p = new Mesh(new BoxGeometry(0.3, 2.5, 0.3), post);
        p.position.set(0, 1.25, (gw / 2) * s);
        g.add(p);
      }
      const back = new Mesh(new PlaneGeometry(gw, 2.5), net);
      back.rotation.y = Math.PI / 2;
      back.position.set(2.4 * dir, 1.25, 0);
      g.add(back);
      const top = new Mesh(new PlaneGeometry(2.4, gw), net);
      top.rotation.x = -Math.PI / 2;
      top.position.set(1.2 * dir, 2.5, 0);
      g.add(top);
      g.position.set(x, 0, 0);
      this.scene.add(g);
    }
  }

  private makePlayer(r: RosterEntry, index: number): PlayerRig {
    const mine = r.side === this.opts.mineSide;
    const kit = mine ? KIT_MINE : KIT_THEIRS;
    const shirtColor = r.keeper ? kit.keeper : kit.shirt;
    const skin = SKIN[index % SKIN.length];
    const g = new Group();
    const body = new Mesh(new CapsuleGeometry(0.62, 0.95, 4, 10), new MeshLambertMaterial({ color: shirtColor }));
    body.position.y = 1.85;
    g.add(body);
    const head = new Mesh(new SphereGeometry(0.42, 12, 10), new MeshLambertMaterial({ color: skin }));
    head.position.y = 3.05;
    g.add(head);
    const shorts = new Mesh(new BoxGeometry(0.95, 0.55, 0.62), new MeshLambertMaterial({ color: r.keeper ? 0x222222 : kit.shorts }));
    shorts.position.y = 1.2;
    g.add(shorts);
    const legMat = new MeshLambertMaterial({ color: skin });
    const mkLeg = (z: number) => {
      const l = new Mesh(new BoxGeometry(0.34, 1.0, 0.34), legMat);
      l.geometry.translate(0, -0.5, 0);
      l.position.set(0, 0.95, z);
      g.add(l);
      return l;
    };
    const legL = mkLeg(-0.26);
    const legR = mkLeg(0.26);
    const mkArm = (z: number) => {
      const a = new Mesh(new BoxGeometry(0.26, 0.85, 0.26), new MeshLambertMaterial({ color: shirtColor }));
      a.geometry.translate(0, -0.42, 0);
      a.position.set(0, 2.45, z);
      g.add(a);
      return a;
    };
    const armL = mkArm(-0.82);
    const armR = mkArm(0.82);
    g.scale.setScalar(SCALE);
    const shadow = new Mesh(new CircleGeometry(1.0, 14), new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3 }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;
    g.add(shadow);
    const ring = new Mesh(new RingGeometry(1.35, 1.75, 28), new MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.95, side: 2 }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    ring.visible = false;
    g.add(ring);
    const cone = new Mesh(new CircleGeometry(0.5, 3), new MeshBasicMaterial({ color: 0xffe066 }));
    cone.rotation.x = Math.PI;
    cone.position.y = 4.6;
    cone.visible = false;
    g.add(cone);
    const num = numberSprite(String(r.number));
    num.position.y = 3.9;
    g.add(num);
    this.scene.add(g);
    return { group: g, legL, legR, armL, armR, ring, ringCone: cone, label: null, facing: r.side === "A" ? 0 : Math.PI, phase: index * 0.7, keeper: r.keeper };
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }

  /** Draws one frame. `dt` is the seconds since the last one. */
  render(frame: RenderFrame, dt: number): void {
    this.time += dt;
    const { bodies } = frame;
    const driven = new Set(frame.controlled.filter((i) => i >= 0 && i === i));
    for (let i = 0; i < this.rigs.length; i++) {
      const rig = this.rigs[i];
      const b = bodies[i];
      if (!b) continue;
      const w = this.world(b.x, b.y);
      rig.group.position.set(w.x, 0, w.z);
      const fx = this.opts.mirrored ? -b.fx : b.fx;
      const fy = this.opts.mirrored ? -b.fy : b.fy;
      // facing: the player's local +X is "forward"; rotate about Y so it points along (fx, fy) in the XZ plane
      const target = Math.atan2(-fy, fx);
      let d = target - rig.facing;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      rig.facing += d * Math.min(1, dt * 12);
      rig.group.rotation.y = rig.facing;
      const run = Math.min(1, b.v / 8);
      rig.phase += dt * (4 + b.v * 1.3);
      const swing = Math.sin(rig.phase) * 0.9 * run;
      rig.legL.rotation.z = swing;
      rig.legR.rotation.z = -swing;
      rig.armL.rotation.z = -swing * 0.8;
      rig.armR.rotation.z = swing * 0.8;
      rig.group.children[0].rotation.z = -0.12 * run;
      const isDriven = driven.has(i);
      rig.ring.visible = isDriven;
      rig.ringCone.visible = isDriven;
      if (isDriven) {
        rig.ring.rotation.z += dt * 2;
        rig.ringCone.position.y = 4.9 + Math.sin(this.time * 6) * 0.25;
      }
    }

    const bw = this.world(frame.ball.x, frame.ball.y);
    this.ball.position.set(bw.x, 0.6 + Math.max(0, frame.ball.h - 0.3), bw.z);
    this.ball.rotation.z -= dt * 8;
    this.ballShadow.position.set(bw.x, 0.05, bw.z);
    this.ballShadow.scale.setScalar(1 / (1 + Math.max(0, frame.ball.h - 0.3) * 0.3));

    this.contestRings.forEach((r) => (r.visible = false));
    if (frame.contest) {
      const ids = [...frame.contest.ids, frame.contest.foeId].filter((i) => i >= 0);
      ids.slice(0, this.contestRings.length).forEach((idx, k) => {
        const b = bodies[idx];
        if (!b) return;
        const w = this.world(b.x, b.y);
        this.contestRings[k].position.set(w.x, 0.08, w.z);
        this.contestRings[k].visible = true;
      });
    }

    this.updateCamera(bw.x, bw.z, dt);
    this.renderer.render(this.scene, this.camera);
  }

  private updateCamera(bx: number, bz: number, dt: number): void {
    const portrait = this.camera.aspect < 1;
    if (this.mode === "wide") {
      const dist = portrait ? 118 : 86;
      this.camera.fov = 42;
      this.camera.position.set(0, dist * 0.62, dist * 0.82);
      this.camera.lookAt(0, 0, 2);
      this.camera.updateProjectionMatrix();
      return;
    }
    const k = 1 - Math.exp(-dt * 3.2);
    const aheadK = 0.0;
    this.camX += (bx - this.camX) * k + aheadK;
    this.camZ += (bz * 0.35 - this.camZ) * k;
    const halfWidth = portrait ? 20 : 36;
    const x = Math.max(-PITCH_W / 2 + halfWidth - 8, Math.min(PITCH_W / 2 - halfWidth + 8, this.camX));
    const height = portrait ? 33 : 28;
    const back = portrait ? 42 : 38;
    this.camera.fov = portrait ? 56 : 46;
    this.camera.position.set(x, height, back + this.camZ * 0.4);
    this.camera.lookAt(x, 0, this.camZ * 0.6 - 2);
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.scene.traverse((o) => {
      const m = o as Mesh;
      m.geometry?.dispose?.();
      const mat = m.material as { dispose?: () => void; map?: { dispose: () => void } } | undefined;
      mat?.map?.dispose();
      mat?.dispose?.();
    });
    this.pitchTex.dispose();
    this.crowdTex.dispose();
    this.labelCache.clear();
    this.renderer.dispose();
  }
}

/** Is WebGL available? (If not, the screens fall back to the flat 2D drawing.) */
export function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}
