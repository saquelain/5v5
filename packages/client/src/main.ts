import * as THREE from "three";
import {
  BLACKSITE,
  BoxGrid,
  PLAYER,
  TICK_DT,
  WEAPONS,
  currentSpread,
  eyeHeight,
  newMoveState,
  trace,
  zoneAt,
  type ServerMsg,
  type Shot,
  type Target,
  type TargetSnap,
} from "@echo/shared";
import { Sfx } from "./audio/sfx";
import { LocalPlayer } from "./game/localPlayer";
import { Input } from "./input/input";
import { LocalTransport, type Transport } from "./net/transport";
import { DummyView, WorldFx } from "./render/fx";
import { buildMapMeshes } from "./render/mapMesh";
import { Viewmodel } from "./render/viewmodel";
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
renderer.autoClear = false;
renderer.info.autoReset = false; // two passes per frame (world + weapon): count both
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
scene.add(camera);

const viewmodel = new Viewmodel();
viewmodel.resize(camera.aspect);
const fx = new WorldFx(scene);
const dummyView = new DummyView(scene);
const sfx = new Sfx();

window.addEventListener("resize", () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  viewmodel.resize(camera.aspect);
});

// ---------------------------------------------------------------- input + HUD
const input = new Input(renderer.domElement);
let active = false;
const hud = new Hud(document.body, () => {
  active = true;
  hud.showOverlay(false);
  sfx.unlock();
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
let targets: TargetSnap[] = [];
let hitsShown = 0;

transport.onMessage((msg: ServerMsg) => {
  if (msg.t === "welcome") {
    myId = msg.id;
  } else if (msg.t === "snapshot") {
    lastServerTick = msg.tick;
    targets = msg.targets;
    dummyView.sync(targets);
    const snap = msg.players.find((p) => p.id === myId);
    if (!snap) return;
    if (!me) {
      me = new LocalPlayer(snap, grid, myId);
      input.yaw = snap.move.yaw;
      input.pitch = 0;
    } else {
      me.reconcile(snap);
    }
    // Hit confirmation comes from the authority (never predicted): the marker means a real hit.
    for (const ev of msg.events) {
      if (ev.e !== "hit" || ev.shooter !== myId) continue;
      hitsShown++;
      dummyView.flash(ev.target, ev.head);
      hud.showHit(ev.kill ? "kill" : ev.head ? "head" : "hit");
      if (ev.kill) sfx.kill();
      else if (ev.head) sfx.headshot();
      else sfx.hit();
    }
  }
});
transport.send({ t: "join", name: "Operative" });

// ---------------------------------------------------------------- local shot effects (instant, predicted)
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpN = new THREE.Vector3();
let shotsFired = 0;

function playShot(s: Shot): void {
  shotsFired++;
  sfx.gunshot(s.weapon);
  viewmodel.fire(s.weapon);
  const muzzle = camera.localToWorld(viewmodel.muzzleCameraSpace(tmpA.set(0, 0, 0)));
  fx.muzzleLight(muzzle);
  const live: Target[] = targets.map((t) => ({ ...t, kind: "dummy" as const }));
  const def = WEAPONS[s.weapon];
  for (let i = 0; i < s.dirs.length; i += 3) {
    const r = trace(map.boxes, live, myId, s.ox, s.oy, s.oz, s.dirs[i]!, s.dirs[i + 1]!, s.dirs[i + 2]!, def.range);
    tmpB.set(r.x, r.y, r.z);
    if (i === 0 || def.pellets <= 1 || i % 6 === 0) fx.tracer(muzzle, tmpB);
    if (r.t < def.range) fx.impact(tmpB, tmpN.set(r.nx, r.ny, r.nz), !!r.target);
  }
}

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

  // Fixed-rate input ticks: one input = one step, on both sides.
  acc += dt;
  while (acc >= TICK_DT) {
    acc -= TICK_DT;
    if (!me) continue;
    const { moveX, moveZ } = active ? input.axes() : { moveX: 0, moveZ: 0 };
    const { input: cmd, fx: tfx } = me.tick(moveX, moveZ, input.yaw, input.pitch, active ? input.buttons() : 0, input.slot);
    transport.send({ t: "input", input: cmd });
    for (const s of tfx.shots) playShot(s);
    if (tfx.dry) sfx.dry();
    if (tfx.reloadStart) sfx.magOut();
    if (tfx.ammoIn) (WEAPONS[me.gun.loadout[me.gun.slot]].shellReload ? sfx.shell() : sfx.magIn());
    if (tfx.switched) sfx.draw();
  }

  const s = me?.move ?? fallback;
  const p = me?.prev ?? fallback;
  const a = acc / TICK_DT;
  const x = p.x + (s.x - p.x) * a;
  const y = p.y + (s.y - p.y) * a;
  const z = p.z + (s.z - p.z) * a;

  // Camera: smooth crouch, subtle bob, recoil from the predicted gun state, ADS zoom.
  eye += (eyeHeight(s) - eye) * Math.min(1, dt * 14);
  const speed = Math.hypot(s.vx, s.vz);
  if (s.onGround && speed > 0.5) bobPhase += dt * speed * 1.9;
  const gun = me?.gun;
  const pg = me?.prevGun;
  const ads = gun ? gun.ads : 0;
  const bob = s.onGround ? Math.sin(bobPhase * 2) * 0.025 * Math.min(1, speed / PLAYER.speedRun) * (1 - ads * 0.8) : 0;
  const recoilP = gun && pg ? pg.recoilP + (gun.recoilP - pg.recoilP) * a : 0;
  const recoilY = gun && pg ? pg.recoilY + (gun.recoilY - pg.recoilY) * a : 0;
  camera.position.set(x, y + eye + bob, z);
  camera.rotation.set(input.pitch + recoilP, input.yaw - recoilY, 0);
  if (peek) {
    camera.position.set(peek.x, peek.y, peek.z);
    camera.rotation.set(peek.pitch, peek.yaw, 0);
  }
  const def = gun ? WEAPONS[gun.loadout[gun.slot]] : WEAPONS.carbine;
  const zoom = 1 + (def.zoom - 1) * ads;
  input.sensScale = 1 / zoom;
  const sprinting = speed > PLAYER.speedRun + 0.5;
  const targetFov = BASE_FOV / zoom + (sprinting ? 6 : 0);
  if (Math.abs(camera.fov - targetFov) > 0.01) {
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 16);
    camera.updateProjectionMatrix();
  }
  camera.updateMatrixWorld();

  if (gun) {
    viewmodel.update(dt, gun, { lookDX: input.lookDX, lookDY: input.lookDY, speed, sprinting, onGround: s.onGround, bob: bobPhase });
    const spread = currentSpread(gun, s);
    const gapPx = (Math.tan(spread) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) * (window.innerHeight / 2);
    hud.setCrosshair(gapPx, gun.ads > 0.8 && def.pellets === 1);
    const other = gun.slot === 0 ? `2 · ${WEAPONS[gun.loadout[1]].name}` : `1 · ${WEAPONS[gun.loadout[0]].name}`;
    hud.setAmmo(def.name, gun.mag[gun.slot], def.mag, gun.reserve[gun.slot], gun.reload > 0, other);
  }
  input.endFrame();
  fx.update(dt, camera);
  dummyView.update(dt);

  hud.setZone(zoneAt(map, s.x, s.y + 0.1, s.z));
  renderer.info.reset();
  renderer.clear();
  renderer.render(scene, camera);
  renderer.clearDepth();
  if (!peek) renderer.render(viewmodel.scene, viewmodel.camera);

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
        gun ? `spread ${(currentSpread(gun, s) * 1000).toFixed(1)} mrad  recoil ${(gun.recoilP * 1000).toFixed(0)}/${(gun.recoilY * 1000).toFixed(0)}  shot# ${gun.shotIndex}` : "",
        `ping n/a (offline)`,
      ].join("\n"),
    );
  }
}
requestAnimationFrame(frame);

// Test/debug hook for the headless smoke test (scripts/smoke.cjs). Read-only except the debug camera.
(window as unknown as { __echo: unknown }).__echo = {
  get ready() {
    return me !== null;
  },
  state: () => (me ? { ...me.move, correction: me.lastCorrection, zone: zoneAt(map, me.move.x, me.move.y + 0.1, me.move.z) } : null),
  gun: () => (me ? structuredClone(me.gun) : null),
  combat: () => ({ shotsFired, hitsShown, targets: targets.map((t) => ({ id: t.id, hp: t.hp, alive: t.alive })) }),
  perf: () => ({ fps: fpsAvg, drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
  peek: (x: number, y: number, z: number, yaw: number, pitch = 0) => {
    peek = { x, y, z, yaw, pitch };
  },
  setLook: (yaw: number, pitch: number) => {
    input.yaw = yaw;
    input.pitch = pitch;
  },
};
