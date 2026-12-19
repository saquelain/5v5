import * as THREE from "three";
import { BLACKSITE, BoxGrid, PLAYER, TICK_DT, eyeHeight, newMoveState, zoneAt, type ServerMsg } from "@echo/shared";
import { LocalPlayer } from "./game/localPlayer";
import { Input } from "./input/input";
import { LocalTransport, type Transport } from "./net/transport";
import { buildMapMeshes } from "./render/mapMesh";
import { Hud } from "./ui/hud";

const map = BLACKSITE;
const grid = new BoxGrid(map.boxes); // the client predicts against the same collision data as the authority

// ---------------------------------------------------------------- renderer + scene
const app = document.getElementById("app")!;
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.5;
app.append(renderer.domElement);

const scene = new THREE.Scene();
const SKY = 0x0a0f15;
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 25, 95);

scene.add(new THREE.HemisphereLight(0xaec3dc, 0x3a3328, 2.4));
const moon = new THREE.DirectionalLight(0xc4d2ff, 1.4);
moon.position.set(-20, 40, 10);
scene.add(moon);
for (const l of map.lights.slice(0, 6)) {
  const p = new THREE.PointLight(l.color, l.intensity, l.distance, 1.4);
  p.position.set(l.x, l.y, l.z);
  scene.add(p);
}
scene.add(buildMapMeshes(map));

const BASE_FOV = 80;
const camera = new THREE.PerspectiveCamera(BASE_FOV, window.innerWidth / window.innerHeight, 0.05, 200);
camera.rotation.order = "YXZ";

window.addEventListener("resize", () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

// ---------------------------------------------------------------- input + HUD
const input = new Input(renderer.domElement);
let active = false;
const hud = new Hud(document.body, () => {
  active = true;
  hud.showOverlay(false);
  input.requestLock();
});
input.onLockChange = (locked) => {
  if (!locked) {
    active = false;
    hud.showOverlay(true, true);
  }
};

// ---------------------------------------------------------------- connect to the authority (worker offline)
const transport: Transport = new LocalTransport();
let me: LocalPlayer | null = null;
let myId = 0;
let lastServerTick = 0;

transport.onMessage((msg: ServerMsg) => {
  if (msg.t === "welcome") {
    myId = msg.id;
  } else if (msg.t === "snapshot") {
    lastServerTick = msg.tick;
    const snap = msg.players.find((p) => p.id === myId);
    if (!snap) return;
    if (!me) {
      me = new LocalPlayer(snap.move, grid);
      input.yaw = snap.move.yaw;
      input.pitch = 0;
    } else {
      me.reconcile(snap);
    }
  }
});
transport.send({ t: "join", name: "Operative" });

// ---------------------------------------------------------------- loop
let acc = 0;
let last = performance.now();
let eye = PLAYER.eyeStand;
let bobPhase = 0;
let fpsAvg = 60;
let frameMsAvg = 16;
const fallback = newMoveState(0, 0, 0);
let peek: { x: number; y: number; z: number; yaw: number; pitch: number } | null = null; // debug camera for screenshots

function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  fpsAvg += (1 / Math.max(dt, 1e-4) - fpsAvg) * 0.05;
  frameMsAvg += (dt * 1000 - frameMsAvg) * 0.05;

  if (input.pressed("debug")) hud.toggleDebug();

  // Fixed-rate input ticks: one input = one movement step, on both sides.
  acc += dt;
  while (acc >= TICK_DT) {
    acc -= TICK_DT;
    if (me) {
      const { moveX, moveZ } = active ? input.axes() : { moveX: 0, moveZ: 0 };
      const cmd = me.tick(moveX, moveZ, input.yaw, input.pitch, active ? input.buttons() : 0);
      transport.send({ t: "input", input: cmd });
    }
  }
  input.endFrame();

  const s = me?.state ?? fallback;
  const p = me?.prev ?? fallback;
  const a = acc / TICK_DT;
  const x = p.x + (s.x - p.x) * a;
  const y = p.y + (s.y - p.y) * a;
  const z = p.z + (s.z - p.z) * a;

  // Camera: smooth crouch, subtle bob, sprint FOV kick. Look direction is render-rate (never waits for a tick).
  eye += (eyeHeight(s) - eye) * Math.min(1, dt * 14);
  const speed = Math.hypot(s.vx, s.vz);
  if (s.onGround && speed > 0.5) bobPhase += dt * speed * 1.9;
  const bob = s.onGround ? Math.sin(bobPhase * 2) * 0.025 * Math.min(1, speed / PLAYER.speedRun) : 0;
  camera.position.set(x, y + eye + bob, z);
  camera.rotation.set(input.pitch, input.yaw, 0);
  if (peek) {
    camera.position.set(peek.x, peek.y, peek.z);
    camera.rotation.set(peek.pitch, peek.yaw, 0);
  }
  const targetFov = BASE_FOV + (speed > PLAYER.speedRun + 0.5 ? 6 : 0);
  if (Math.abs(camera.fov - targetFov) > 0.01) {
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 8);
    camera.updateProjectionMatrix();
  }

  hud.setZone(zoneAt(map, s.x, s.y + 0.1, s.z));
  renderer.render(scene, camera);

  if (hud.debugVisible) {
    const info = renderer.info.render;
    hud.setDebug(
      [
        `FPS ${fpsAvg.toFixed(0)}  (${frameMsAvg.toFixed(1)} ms)`,
        `draw calls ${info.calls}  tris ${info.triangles}`,
        `pos ${s.x.toFixed(2)} ${s.y.toFixed(2)} ${s.z.toFixed(2)}`,
        `speed ${speed.toFixed(2)} m/s  ${s.onGround ? "ground" : "air"}${s.crouched ? "  crouched" : ""}`,
        `zone ${zoneAt(map, s.x, s.y + 0.1, s.z) || "-"}`,
        `host ${transport.kind}  tick ${lastServerTick}  pending ${me?.pendingCount ?? 0}  corr ${(me?.lastCorrection ?? 0).toFixed(3)} m`,
        `ping n/a (offline)`,
      ].join("\n"),
    );
  }
}
requestAnimationFrame(frame);

// Test/debug hook for the headless smoke test (scripts/smoke.mjs). Read-only.
(window as unknown as { __echo: unknown }).__echo = {
  get ready() {
    return me !== null;
  },
  state: () => (me ? { ...me.state, correction: me.lastCorrection, zone: zoneAt(map, me.state.x, me.state.y + 0.1, me.state.z) } : null),
  perf: () => ({ fps: fpsAvg, drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
  peek: (x: number, y: number, z: number, yaw: number, pitch = 0) => {
    peek = { x, y, z, yaw, pitch };
  },
  setLook: (yaw: number, pitch: number) => {
    input.yaw = yaw;
    input.pitch = pitch;
  },
};
