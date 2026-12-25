import "@fontsource-variable/saira/wdth.css"; // B16c: the game's one typeface (OFL), bundled: no font CDN
import * as THREE from "three";
import {
  MAPS,
  MAP_IDS,
  cleanMapId,
  type MapId,
  BoxGrid,
  MATCH,
  INTERP,
  PING,
  SnapClock,
  MAP_EVENT,
  MAP_EVENT_KINDS,
  inVentZone,
  LOUD_STEP_SPEED,
  PLAYER,
  TICK_DT,
  WEAPONS,
  currentSpread,
  matchAwards,
  CHARACTERS,
  CHARACTER_IDS,
  playerScore,
  eyeHeight,
  newMoveState,
  reloadTime,
  trace,
  zoneAt,
  type BotLevel,
  type AABB,
  type LocalMode,
  type MapEvent,
  type MapEventKind,
  type MatchSnap,
  type MoveState,
  PHANTOM,
  SCAN,
  cleanCharacter,
  cleanPrimary,
  BTN_COMBAT,
  fSlot,
  type CharacterId,
  type WeaponId,
  type PhantomSnap,
  type OwnSnap,
  type PlayerSnap,
  type BodySnap as WireBody,
  type RosterEntry,
  bodyPose,
  chOf,
  type ScoreRow,
  type ServerMsg,
  type SimEvent,
  type SoundEvent,
  type Shot,
  type Target,
  type TargetSnap,
} from "@echo/shared";
import { Sfx } from "./audio/sfx";
import { LocalPlayer } from "./game/localPlayer";
import { Input } from "./input/input";
import { LocalTransport, ReconnectingSocket, type Transport } from "./net/transport";
import { DummyView, WorldFx } from "./render/fx";
import { buildMapMeshes, type Quality } from "./render/mapMesh";
import { PropView } from "./render/props";
import { Atmosphere, SUN_DIR } from "./render/atmosphere";
import { Post } from "./render/post";
import { AutoQuality, QUALITY, initialQuality } from "./render/quality";
import { bindingsFor, keyLabel, primaryKey, loadSettings, saveSettings, verticalFov, type Settings } from "./game/settings";
import { SettingsPanel } from "./ui/settingsPanel";
import { addXp, isUnlocked, levelOf, loadProgress, saveProgress, saveStore, UNLOCK_LEVEL, XP } from "./game/progress";
import { applyMatch, dailyToday, localDay, rankOf, viewDaily } from "./game/career";
import { Tutorial, ZERO_FACTS, markTutorialSeen, tutorialSeen, tutorialUrl, type TutFacts } from "./game/tutorial";
import { TutorialHud } from "./ui/tutorialHud";
import type { Action } from "./input/input";
import { SHAKE, Shake } from "./render/shake";
import { menuPose, menuShotsFor } from "./render/menuCam";
import { Showcase } from "./render/showcase";
import { EchoFx } from "./render/echoFx";
import { OperativeView, type BodySnap } from "./render/operatives";
import { Viewmodel, type GunCue } from "./render/viewmodel";
import { SCOPE_UP } from "./render/armsAnim";
import { GUN_PACKS } from "./render/gunpacks";
import { MagDrops } from "./render/drops";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { CHARACTER_FILES, OPERATOR_FILES, loadModel, modelStats } from "./render/models";
import { ObjectiveView } from "./render/objective";
import { EventView } from "./render/events";
import { Hud } from "./ui/hud";
import { MatchHud, SQUAD_NAMES, type MarkerIn, type XpView } from "./ui/matchHud";
import { Scoreboard, type BoardRow } from "./ui/scoreboard";

/**
 * B14a: the map. A skirmish plays ?map= or the menu's last pick (localStorage echo.map); training and the range are
 * built round the Blacksite's dummies. B14c online: that is the map a room this page opens starts on; a room on
 * another map (quick play rotates every match) makes the page reload into it (welcome `map`).
 */
const bootParams = new URLSearchParams(location.search);
const skirmishPage = !["range", "tutorial"].includes(bootParams.get("mode") ?? "");
const offlineSkirmish = skirmishPage && !["server", "online", "room"].some((k) => bootParams.has(k));
const storedMap = (): string | null => {
  try {
    return localStorage.getItem("echo.map");
  } catch {
    return null;
  }
};
const mapId: MapId = skirmishPage ? cleanMapId(bootParams.get("map") ?? storedMap()) : "blacksite";
const map = MAPS[mapId];
/** B14a: DEAD CITY is a sunlit desert town; the Blacksite a facility at night. */
const desert = map.theme === "desert";
/**
 * Daylight: DEAD CITY always; the Blacksite in the morning for the range and training (to see the guns and learn the
 * controls), at night in matches. `?time=day|night` overrides it (Blacksite only: the desert has no night look).
 */
const timeParam = bootParams.get("time");
const morning = !desert && (timeParam === "day" || (timeParam !== "night" && ["range", "tutorial"].includes(bootParams.get("mode") ?? "")));
const daylight = desert || morning;
const menuShots = menuShotsFor(mapId);
/** B14a: where each map's events happen, for the banners and the feed. */
const PLACE = desert
  ? { surge: "THE PLAZA", vent: "THE CISTERNS", ventShort: "CISTERNS", ventLong: "THE CISTERNS", ventAre: "ARE" }
  : { surge: "THE REACTOR", vent: "THE TUNNELS", ventShort: "TUNNELS", ventLong: "THE MAINTENANCE TUNNELS", ventAre: "ARE" };
// The client predicts against the same collision data as the authority: the map, plus the Lockdown doors
// (in the same order as the World's grid, off until sealed).
const grid = new BoxGrid([...map.boxes, ...map.doors.map((d) => d.box)]);
for (let i = 0; i < map.doors.length; i++) grid.setActive(map.boxes.length + i, false);
/** What bullets, sounds and the spectator camera trace against: the map, plus any sealed doors. */
let solids: readonly AABB[] = map.boxes;
let sealedKey = "";

// ---------------------------------------------------------------- renderer + scene
const app = document.getElementById("app")!;
/** B16a: graphics quality (render/quality.ts): "high" = PBR + post-processing, "low" = the pre-B16a look. */
const startQuality = initialQuality(new URLSearchParams(location.search));
let quality: Quality = startQuality.quality;
/** B16b: render-only screen shake (render/shake.ts); `?shake=0` turns it off. */
const shakeOff = new URLSearchParams(location.search).get("shake") === "0"; // tests and screenshots: off whatever the settings say
const shake = new Shake(!shakeOff);
// High smooths edges in post (SMAA); the hardware MSAA is only worth it without post
const renderer = new THREE.WebGLRenderer({ antialias: quality === "low", powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.autoClear = false;
renderer.info.autoReset = false; // two passes per frame (world + weapon): count both
app.append(renderer.domElement);

const scene = new THREE.Scene();
const SKY = desert ? 0xdcc39a : morning ? 0xc4d3e0 : 0x0a0f15;
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 25, 95);

const hemi = new THREE.HemisphereLight(0xaec3dc, 0x3a3328, 2.4);
scene.add(hemi);
const moon = new THREE.DirectionalLight(desert ? 0xffe4bc : morning ? 0xfff0dc : 0xc4d2ff, 1.4); // the desert's sun
if (daylight) moon.position.set(SUN_DIR[0] * 50, SUN_DIR[1] * 50, SUN_DIR[2] * 50);
else moon.position.set(-20, 40, 10);
scene.add(moon);
const points: THREE.PointLight[] = [];
for (const l of map.lights.slice(0, 6)) {
  const p = new THREE.PointLight(l.color, l.intensity, l.distance, 1.4);
  p.position.set(l.x, l.y, l.z);
  scene.add(p);
  points.push(p);
}
const mapMeshes = buildMapMeshes(map);
scene.add(mapMeshes.group);
// B14b: the user's props in place of their boxes (DEAD CITY), each once its model is in
const propView = map.boxes.some((b) => b.prop) ? new PropView(map, (m) => mapMeshes.hideProp(m)) : null;
if (propView) scene.add(propView.group);
/**
 * B16a lighting. "High": a dark night facility (GDD §13): little ambient, pools of lamp light with real falloff,
 * a cool moon over the yards, a dim reflection environment for floors and steel. "Low": the original values.
 */
const LIGHT = desert
  ? {
      // B14a: a hazy desert noon: a warm sky fill, sand bouncing light up, a hard sun; lamps only matter indoors
      high: { hemi: 0.9, hemiSky: 0xfff0d6, hemiGround: 0x8f6c44, moon: 1.7, lamp: 1.6, decay: 2, fog: 0xd8bd92, fogNear: 35, fogFar: 150 },
      low: { hemi: 2.0, hemiSky: 0xfff0d6, hemiGround: 0x8f6c44, moon: 1.8, lamp: 0.5, decay: 1.4, fog: SKY, fogNear: 40, fogFar: 160 },
    }
  : morning
    ? {
        // a clear morning over the yards: a cool sky fill, a warm low sun, lamps still lit indoors
        high: { hemi: 1.0, hemiSky: 0xe4edf6, hemiGround: 0x6a6256, moon: 1.9, lamp: 2, decay: 2, fog: 0xc4d3e0, fogNear: 40, fogFar: 160 },
        low: { hemi: 2.4, hemiSky: 0xe4edf6, hemiGround: 0x6a6256, moon: 1.8, lamp: 0.6, decay: 1.4, fog: SKY, fogNear: 40, fogFar: 160 },
      }
    : {
      high: { hemi: 0.22, hemiSky: 0x6f86a6, hemiGround: 0x15130f, moon: 0.45, lamp: 6, decay: 2, fog: 0x081016, fogNear: 10, fogFar: 70 },
      low: { hemi: 2.4, hemiSky: 0xaec3dc, hemiGround: 0x3a3328, moon: 1.4, lamp: 1, decay: 1.4, fog: SKY, fogNear: 25, fogFar: 95 },
    };
/** A small dark room with a few coloured light panels, prefiltered: what floors and steel reflect (B16a). */
function makeEnvironment(): THREE.Texture {
  const pm = new THREE.PMREMGenerator(renderer);
  const env = new THREE.Scene();
  // B14a: in the desert the reflections are of a bright sky and warm sand, not a dark room
  env.add(new THREE.Mesh(new THREE.BoxGeometry(20, 8, 20), new THREE.MeshBasicMaterial({ color: desert ? 0x6e5a42 : morning ? 0x56606a : 0x0c1117, side: THREE.BackSide })));
  const panel = (x: number, y: number, z: number, w: number, h: number, d: number, color: number, k: number): void => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k) }));
    m.position.set(x, y, z);
    env.add(m);
  };
  panel(0, 3.9, 0, 7, 0.15, 2, 0xdfe8ff, 5); // ceiling lamps
  panel(-5, 3.9, 6, 4, 0.15, 1, 0xffe2c4, 4);
  panel(-9.9, 1.8, 3, 0.15, 2.2, 6, 0xffb36b, 1.6); // warm wall glow
  panel(9.9, 1.2, -4, 0.15, 0.4, 8, 0x2fe6d0, 2.2); // teal strip
  if (daylight) panel(0, 3.95, 0, 20, 0.1, 20, desert ? 0xd8d4c8 : 0xdce6f0, 0.7); // the open sky
  const tex = pm.fromScene(env, 0.03).texture;
  pm.dispose();
  return tex;
}
let environment: THREE.Texture | null = null; // built the first time High is shown (like the High map mesh)
/** Sky, shafts, dust, yard lamps: built the first time High is shown (Low never shows them). */
let atmosphere: Atmosphere | null = null;
/** Point sprites (dust, B16b particles) are sized in metres: follow the viewport and the field of view. */
function sizePoints(fov: number): void {
  atmosphere?.setViewportHeight(window.innerHeight * renderer.getPixelRatio(), fov);
  fx.setViewportHeight(window.innerHeight * renderer.getPixelRatio(), fov); // B16b particles: same sizing
}
function applyLook(q: Quality): void {
  const L = LIGHT[q];
  hemi.intensity = L.hemi;
  hemi.color.setHex(L.hemiSky);
  hemi.groundColor.setHex(L.hemiGround);
  moon.intensity = L.moon;
  points.forEach((p, i) => {
    p.intensity = map.lights[i]!.intensity * L.lamp;
    p.decay = L.decay;
  });
  const fog = scene.fog as THREE.Fog;
  fog.color.setHex(L.fog);
  fog.near = L.fogNear;
  fog.far = L.fogFar;
  scene.environment = q === "high" ? (environment ??= makeEnvironment()) : null;
  mapMeshes.setQuality(q);
  propView?.setQuality(q); // B14b
  if (q === "high") atmosphere ??= new Atmosphere(map, scene, daylight); // its point size is set by the callers (they know the camera)
  if (atmosphere) atmosphere.group.visible = q === "high";
  // post-processing tone-maps "high" itself; "low" keeps the renderer's
  renderer.toneMapping = q === "high" ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = q === "high" ? 1 : 1.5;
}
applyLook(quality);
/** What the lamps were at load: the atmosphere follows the Power Failure's changes relative to this. */
const lampBase = points.map((p) => p.intensity);
/** Colours of lamps past the 6 real point lights (no allocation per frame). */
const lampColor = map.lights.map((l) => new THREE.Color(l.color));

/** Vertical FOV at rest (B9a: from the settings' horizontal FOV at 16:9; 80° until they load). */
let baseFov = 80;
const camera = new THREE.PerspectiveCamera(baseFov, window.innerWidth / window.innerHeight, 0.05, 200);
camera.rotation.order = "YXZ";
scene.add(camera);

const viewmodel = new Viewmodel(daylight);
viewmodel.resize(camera.aspect);
// B16e: something for the guns' metal to reflect (the rifle pack: "without an environment map it looks black"),
// a neutral studio room, prefiltered once; the world keeps its own (High) or none (Low)
{
  const pm = new THREE.PMREMGenerator(renderer);
  viewmodel.setEnvironment(pm.fromScene(new RoomEnvironment(), 0.04).texture);
  pm.dispose();
}
/** B10b: your operator turning beside the menu, in the viewmodel's scene and lights. */
const showcase = new Showcase(viewmodel.scene, viewmodel.camera);
/** B16e: magazines dropped by your reloads, lying on the floor. */
const magDrops = new MagDrops(scene);
const fx = new WorldFx(scene);
const dummyView = new DummyView(scene);
const operatives = new OperativeView(scene);
// B10b: the user's operator outfits and the light rifle in their hands, fetched while the menu is up (LESSONS 62)
for (const f of OPERATOR_FILES) void loadModel(f);
const echoFx = new EchoFx(scene);
const objectiveView = new ObjectiveView(scene, map);
const eventView = new EventView(scene, camera, map, { hemi, moon, points, fog: scene.fog as THREE.Fog, background: scene.background as THREE.Color });
let post: Post | null = quality === "high" ? new Post(renderer, scene, camera, viewmodel.scene, viewmodel.camera) : null;
eventView.flashScale = quality === "high" ? 0.4 : 1;
sizePoints(camera.fov);
/** "high" → "low" once, if this machine can't hold the frame rate (not when ?quality= forced it). */
function setQuality(q: Quality): void {
  if (q === quality) return;
  quality = q;
  applyLook(q);
  sizePoints(camera.fov);
  eventView.rebase();
  eventView.flashScale = q === "high" ? 0.4 : 1;
  if (q === "low") {
    post?.dispose();
    post = null;
  } else post ??= new Post(renderer, scene, camera, viewmodel.scene, viewmodel.camera);
  lampBase.splice(0, lampBase.length, ...points.map((p) => p.intensity));
  settingsPanel?.setQuality(q);
}
const autoQuality = new AutoQuality(() => setQuality("low"), !startQuality.forced && quality === "high");
const sfx = new Sfx();
// B16e/B16f: the gun packs' recordings (synthesized sounds until they decode): every gun's shot now, since other
// players fire them too; a gun's other sounds when it is first in your loadout (Viewmodel.need)
for (const p of Object.values(GUN_PACKS)) sfx.loadSamples(p.dir, ["shot"]);
viewmodel.onNeed = (id) => {
  sfx.loadSamples(GUN_PACKS[id].dir, GUN_PACKS[id].sounds);
  if (id === "longline") hud.preloadScope(); // B16f: the pack's scope image
};

/** B16e: a timed moment in a gun's clips: its recorded sound (the drawn one if it isn't ready), or the old magazine falling out. */
function gunCue(cue: GunCue): void {
  const pack = GUN_PACKS[cue.gun];
  if (cue.what === "mag-drop") {
    if (!pack.magModel) return;
    const at = camera.localToWorld(tmpA.set(0.1, -0.32, -0.3));
    const floor = trace(solids, [], -1, at.x, at.y, at.z, 0, -1, 0, 6);
    const v = me ? tmpB.set(me.move.vx, 0, me.move.vz).multiplyScalar(0.6) : tmpB.set(0, 0, 0);
    v.y = -0.5;
    magDrops.drop(pack.magModel, at, v, floor ? floor.y : at.y - 1.5, input.yaw);
    return;
  }
  const landing = cue.what === pack.landSound;
  if (sfx.sample(`${pack.dir}/${cue.what}`, landing ? 0.5 + Math.random() * 0.3 : 1, landing ? 0.9 + Math.random() * 0.25 : 1)) return;
  if (cue.what === "magazine-out") sfx.magOut();
  else if (cue.what === "magazine-in") sfx.magIn();
  else if (cue.what === "shell-in") sfx.shell();
  else if (cue.what === "empty-click") sfx.dry();
}
viewmodel.onCue = gunCue;

window.addEventListener("resize", () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  post?.setSize(window.innerWidth, window.innerHeight);
  sizePoints(camera.fov);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  viewmodel.resize(camera.aspect);
});

// ---------------------------------------------------------------- input + HUD
const input = new Input(renderer.domElement);
let active = false;
/** B16c: until the first click the menu backdrop is the live match through a drifting camera (render/menuCam.ts). */
let menuCamOn = true;
let menuT = 0;
const menuStill = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
/**
 * B9a: on the menu you only watch: no operative of yours is in the match, so nothing can kill you before you
 * click. The first click sends `enter` and you take a [BOT]'s seat in your squad, fresh at the squad spawn.
 */
let watching = true;
/** After this long without a running match the menu says so (the slowest smoke machine starts in about 8 s). */
const START_ALERT_MS = 20000;
/** A "not started yet" line is up: the first snapshot takes it down. */
let startAlert = false;
function enterGame(): void {
  // nothing to enter yet (still starting, or it never will): keep the menu and say why, never a silent empty town
  if (!running() || disconnected) {
    if (!disconnected) {
      hud.setAlert("STARTING THE MATCH… click again in a moment.");
      startAlert = true;
    }
    return;
  }
  if (watching) {
    watching = false;
    transport.send({ t: "enter", character: picked, primary: pickedPrimary });
  }
  active = true;
  menuCamOn = false;
  hud.setMenuBackdrop(false, 0);
  hud.showOverlay(false);
  sfx.unlock();
  input.requestLock();
}
const hud = new Hud(document.body, enterGame);
/** B10a: the character picked on the menu (this browser remembers it). Training always uses the standard kit. */
const CHAR_KEY = "echo.character";
// B13a: progression (game/progress.ts): XP and levels; GHOST, SPECTRE and WRAITH open at levels 2, 4 and 6
const progressStore = saveStore(window as unknown as Parameters<typeof saveStore>[0]);
let progress = loadProgress(progressStore);
const myLevel = (): number => levelOf(progress.xp).level;
const lockedAt = (c: CharacterId): number => (isUnlocked(myLevel(), c) ? 0 : UNLOCK_LEVEL[c]);
function showProgress(): void {
  const l = levelOf(progress.xp);
  hud.setProgress(l.level, l.into, l.need, lockedAt);
  // B13b: mastery badges on the loadout, and today's challenges (a new day shows a fresh three)
  hud.setMastery((w) => rankOf(progress.mastery[w] ?? 0));
  hud.setDaily(viewDaily(dailyToday(progress.daily, localDay(new Date()))));
}
/** B13b: this match's kills by you, per gun (from kill events; reset when a new match starts). */
let myKills = { heads: 0, weaponKills: {} as Partial<Record<WeaponId, number>>, weaponHeads: {} as Partial<Record<WeaponId, number>> };
let picked: CharacterId = cleanCharacter(localStorage.getItem(CHAR_KEY));
if (lockedAt(picked)) picked = "operative"; // a pick saved before B13a, or a save that was reset
hud.mountCharacters(picked, (c) => {
  if (lockedAt(c)) {
    hud.showLocked(c, lockedAt(c));
    return;
  }
  picked = c;
  localStorage.setItem(CHAR_KEY, c);
  transport.send({ t: "char", character: c });
  hud.setCharacter(picked, mySnap?.own?.character ?? null);
  viewmodel.needArms(c); // B16h: its arms, before its next life
});
/** B11a: the primary picked on the loadout row (this browser remembers it). */
const PRIMARY_KEY = "echo.primary";
let pickedPrimary: WeaponId = cleanPrimary(localStorage.getItem(PRIMARY_KEY));
// B16f: fetch the guns you will spawn with while the menu is up (loading them on the first frames of play stalls
// a slow machine for about a second); the others load when they first reach your hands
const preloadGuns = (): void => {
  viewmodel.need(mode === "tutorial" ? "carbine" : pickedPrimary);
  viewmodel.need("sidewinder");
  viewmodel.needArms(picked); // B16h: the arms you will wear (the guns' arm clips come with need)
};
hud.mountLoadout(pickedPrimary, (w) => {
  pickedPrimary = w;
  preloadGuns();
  localStorage.setItem(PRIMARY_KEY, w);
  transport.send({ t: "loadout", primary: w });
  hud.setLoadout(pickedPrimary, mySnap?.own?.gun.loadout[0] ?? null);
});
showProgress(); // B13a/b: after both card rows exist (level locks, mastery badges, today's challenges)
/** "Play again" (one click): the worker starts a fresh match, and the same click locks the mouse again. */
const matchHud = new MatchHud(hud.root, () => {
  join();
  enterGame();
});
const scoreboard = new Scoreboard(hud.root, map.name);

// ---------------------------------------------------------------- B9a settings (game/settings.ts), applied live
const store = ((): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null; // blocked in some embeds: settings still work for this visit
  }
})();
function applySettings(s: Settings): void {
  input.sensitivity = 0.0022 * s.sens;
  input.invertY = s.invertY;
  input.setBindings(bindingsFor(s.keys));
  baseFov = verticalFov(s.fov);
  sfx.setVolume(s.volume);
  shake.enabled = s.shake && !shakeOff;
  if (!shake.enabled) shake.trauma = 0;
  hud.setCrosshairStyle(s);
  hud.setKeyLabels((a) => (s.keys[a] ? keyLabel(s.keys[a]!) : ""));
}
let settingsPanel: SettingsPanel | null = null;
settingsPanel = new SettingsPanel(
  loadSettings(store),
  quality,
  (s) => {
    applySettings(s);
    saveSettings(store, s);
  },
  (q) => {
    setQuality(q);
    try {
      store?.setItem(QUALITY.storageKey, q); // the same key the automatic drop writes (render/quality.ts)
    } catch {
      /* not remembered */
    }
  },
  () => hud.settingsClosed(),
);
hud.mountSettings(settingsPanel);
// B14a: the map row (offline skirmish only): a pick is remembered and reloads into that map. B14c: online there is
// none (the page joins on load); a private room (?room=new) opens on that remembered pick or ?map=, quick play rotates.
const MAP_BLURB: Record<MapId, string> = { blacksite: "Night facility · two floors", deadcity: "Desert town · roofs + cisterns" };
hud.setMap(
  map.name,
  offlineSkirmish ? MAP_IDS.map((id) => ({ id, name: MAPS[id].name, blurb: MAP_BLURB[id] })) : [],
  mapId,
  (id) => {
    try {
      localStorage.setItem("echo.map", id);
    } catch {
      /* private mode: the URL still carries it */
    }
    const u = new URL(location.href);
    u.searchParams.set("map", id);
    location.assign(u.toString());
  },
);
applySettings(settingsPanel.settings);
const params = new URLSearchParams(location.search);
const modeParam = params.get("mode");
const mode: LocalMode = modeParam === "range" || modeParam === "tutorial" ? modeParam : "skirmish";
/**
 * Online (B7a): ?server=ws://host:port plays on that server; B8c: ?online plays on the server this page came from
 * (a deployed server serves the client too). Without either the match runs in a worker on this machine.
 */
const sameHost = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}`;
const serverUrl = mode !== "skirmish" ? null : params.get("server") ?? (params.has("online") || params.has("room") ? sameHost : null);
/**
 * B8c rooms (online): ?room=new opens a private room (its code goes into the address bar: that link is the invite),
 * ?room=ABCD joins that room; without it, quick play puts you in the fullest public match with a free seat.
 */
let roomParam: string | undefined = params.get("room")?.trim() || undefined;
/** B14c: a page that reloaded into its room's new map goes back to that room (quick play would pick any). */
const rejoinKey = "echo.rejoin";
if (!roomParam) {
  roomParam = sessionStorage.getItem(rejoinKey) ?? undefined;
}
sessionStorage.removeItem(rejoinKey);
const playerName = params.get("name") ?? "Operative";
/** Bot difficulty for the skirmish: ?bots=easy|normal|hard (a settings menu comes in B9). */
const botLevel: BotLevel = (["easy", "normal", "hard"] as const).find((l) => l === params.get("bots")) ?? "normal";
/** Playtesting: ?event=power|lockdown|alarm forces that map event about 25 s in (normally one random event at 3:00). */
const forcedEvent: MapEventKind | undefined = MAP_EVENT_KINDS.find((k) => k === params.get("event"));
/**
 * Lag simulator (B7c): ?lag=<round trip ms>&jitter=<± ms each way>&loss=<%>. The authority applies it (the worker,
 * or a server started with ECHO_DEV=1), so it hits the browser the way a real network does.
 */
const num = (k: string, max: number): number => Math.max(0, Math.min(max, Number(params.get(k)) || 0));
const lagSim = { lag: num("lag", 1000), jitter: num("jitter", 300), loss: num("loss", 50) };
const lagged = lagSim.lag > 0 || lagSim.jitter > 0 || lagSim.loss > 0;
/** B8b: this tab's seat token for this server (sessionStorage: it survives a reload, not a new tab). */
const seatKey = `echo.seat:${serverUrl ?? ""}`;
const seatToken = (): string | null => (serverUrl ? sessionStorage.getItem(seatKey) : null);
function join(): void {
  const token = seatToken();
  transport.send({
    t: "join",
    ...(watching ? { watch: true } : {}),
    name: playerName,
    mode,
    bots: botLevel,
    character: picked,
    primary: pickedPrimary,
    ...(mode === "skirmish" ? { map: mapId } : {}),
    ...(forcedEvent ? { event: forcedEvent } : {}),
    ...(lagged ? { lag: lagSim } : {}),
    ...(token ? { token } : {}),
    ...(serverUrl && roomParam ? { room: roomParam } : {}),
  });
}
hud.setBuildNote(
  (serverUrl ? `ONLINE on ${serverUrl}: real players are named, every bot carries [BOT]. ` : "") +
  (mode === "tutorial"
    ? "Training: six short steps, each finished by doing it: move, shoot a dummy, move quietly, drop a Phantom, Scan Pulse, then take a Data Core to the amber terminal. Nobody shoots back. Esc pauses: skip a step or leave from there."
    : mode === "range"
    ? "Practice range: orange dummies around the facility, nobody shoots back. (Remove ?mode=range for the skirmish.)"
    : `${map.name}: you + a [BOT] teammate vs 3 [BOT] duos, bots on ${botLevel.toUpperCase()} (?bots=easy|normal|hard). Hold E on a Data Core for 1.5 s, carry it (slower, no sprint, and it hums every 2 s, so others hear you) to the active extraction terminal (amber ring) and stay 4 s; an enemy within 4 m pauses the upload. The terminal moves every 90 s. At 3:00 left one MAP EVENT hits: a Power Failure (lights out, flashlights on; not in daylight DEAD CITY), a Lockdown (2 doors seal), an Alarm Sweep (anyone running is pinged to everyone: walk or crouch), a Core Surge (a bonus core) or a Vent Purge (gas in one area). Force one with ?event=power|lockdown|alarm|surge|vent. Maps: ?map=blacksite|deadcity or the menu's map row. Hold Tab for the scoreboard; the match ends with award cards. First squad to ${MATCH.scoreToWin} extractions, or the most after 7 minutes, wins. Bots hear you: gunshots and running steps draw them in. Each bot has a personality (aggressive, defensive, patient, opportunist, chaotic), takes cover, fakes retreats with Phantom and uses Scan Pulse. Walk (Z) or crouch to move quietly (4 m footsteps instead of 18 m). Practice range: add ?mode=range to the URL.`),
);
input.onLockChange = (locked) => {
  if (!locked) {
    active = false;
    // after the match the results panel is the menu; after training, its finish card (B9b)
    if (!match?.over && !tutorialHud?.finishShown) hud.showOverlay(true, true);
  }
};

// ---------------------------------------------------------------- connect to the authority (worker offline)
const transport: Transport = serverUrl ? new ReconnectingSocket(serverUrl) : new LocalTransport();
const socket = transport instanceof ReconnectingSocket ? transport : null;
socket?.onReopen(() => join()); // B8b: a new connection after a drop: ask for the seat back
/** Others are drawn this far in the past (B7c): 100 ms over a network, 50 ms offline (no lag compensation until B8). */
const interpMs = serverUrl || lagged ? INTERP.onlineMs : INTERP.offlineMs;
const snapClock = new SnapClock();
/** The tick other bodies are drawn at, for a frame time. */
const renderTick = (now: number): number => (snapClock.ready ? snapClock.renderTick(now, interpMs) : lastServerTick);
operatives.clock = renderTick;
/** Round trip in ms, smoothed (null until the first pong). */
let pingMs: number | null = null;
let pingLast = 0;
let pongs = 0;
let disconnected = "";
let resumes = 0;
let othersPrivate = 0;
let roomCode = "";
let roomPrivate = false;
transport.onClose((reason) => {
  disconnected = reason;
  active = false;
  document.exitPointerLock?.();
  hud.setAlert(transport.kind === "local" ? `COULD NOT START: ${reason}. Reload the page (Ctrl+Shift+R, or Cmd+Shift+R on a Mac).` : `DISCONNECTED: ${reason}. Reload the page to join again.`);
  hud.showOverlay(true, false);
});
/** The match is running here: a welcome and a snapshot came (a click before that has nothing to enter). */
const running = (): boolean => welcomed && lastServerTick > 0;
// if nothing runs after a while, say so (a worker that never loads raises no error in every browser)
setTimeout(() => {
  if (!running() && !disconnected) startAlert = true;
  if (!running() && !disconnected) hud.setAlert(`THE GAME HAS NOT STARTED YET. If this stays, reload the page (Ctrl+Shift+R, or Cmd+Shift+R on a Mac).`);
}, START_ALERT_MS);
let me: LocalPlayer | null = null;
let myId = 0;
/** B14a: the map the authority says this match is on (its welcome). */
let welcomeMap = "";
/** A welcome came already: the next one (Play again, a watcher's new match, a resume) starts from a clean slate. */
let welcomed = false;
let lastServerTick = 0;
let targets: TargetSnap[] = [];
let hitsShown = 0;
/** My own snapshot: always has the private part (B7a). */
/** A player as the client keeps it: this tick's state plus the roster entry (names come in a slow lane, B7b). */
type Player = PlayerSnap & RosterEntry;
type MySnap = Player & { own: OwnSnap; move: MoveState };
/** Match state with the last stats received (they only come when they change, B7b). */
type MatchState = MatchSnap & { stats: NonNullable<MatchSnap["stats"]> };
const roster = new Map<number, RosterEntry>();
let mySnap: MySnap | null = null;
/** B10a: the kit last shown on the picker (it changes at a respawn after a pick). */
let shownChar: CharacterId | null = null;
/** B11a: the Longline's scope is up (the reticle covers the screen). */
let scoped = false;
/** B11a: the primary last shown on the loadout row. */
let shownPrimary: WeaponId | null = null;
/** B11a: T (swap primary) only on the practice range, as the sim has it (it ignores T in a match). */
const tMask = mode === "range" ? ~0 : ~BTN_COMBAT.CYCLE_PRIMARY;
const names = new Map<number, string>();
/** Bot personalities by id (B5b), for the death screen. */
const styles = new Map<number, string>();
let players: Player[] = [];
let phantoms: PhantomSnap[] = [];
/** Enemies and enemy phantoms, anonymous (B7b): nothing here says which is which. */
let enemyBodies: WireBody[] = [];
/** Where the last shot that hit me came from (B7b death cam: the killer is an anonymous body). */
let lastHitFrom: { x: number; z: number } | null = null;
let killerKey = 0;
let ripplesSeen = 0;
let scanMarks = 0;
let phantomsUsed = 0;
let deaths = 0;
let respawns = 0;
let damageTaken = 0;
let killsSeen = 0;
let deathPos = { x: 0, y: 0, z: 0 };
/** BLACKSITE match state from the last snapshot (null in the practice range). */
let match: MatchState | null = null;
let matchesPlayed = 0;
const coreEvents: Record<string, number> = { spawn: 0, pickup: 0, drop: 0, extract: 0, warn: 0, move: 0 };
const coreLog: string[] = [];
const remoteFrom = new THREE.Vector3();
const remoteTo = new THREE.Vector3();

/**
 * B14c: this page is built on one map; the room's match is on another (quick play rotates every match). Reload into
 * it: the seat token (sessionStorage) gets the seat back, a watcher comes back to the same room by its code. If the
 * first welcome after such a reload still names another map, stop and say so (no reload loop); a later welcome is a
 * new match and may rotate again (a time window wrongly blocked two quick rotations in a row).
 */
const reloadedForMap = sessionStorage.getItem("echo.mapReload") !== null;
sessionStorage.removeItem("echo.mapReload");
let mapReloading = false;
function reloadInto(id: MapId, room: string | undefined): void {
  if (mapReloading) return;
  if (reloadedForMap && !welcomed) {
    hud.setAlert(`THIS ROOM IS ON ${MAPS[id].name}: RELOAD THE PAGE`);
    return;
  }
  mapReloading = true;
  sessionStorage.setItem("echo.mapReload", id);
  if (room) sessionStorage.setItem(rejoinKey, room);
  hud.setAlert(`NEXT MATCH: ${MAPS[id].name}. LOADING…`);
  const u = new URL(location.href);
  u.searchParams.set("map", id);
  location.replace(u.toString());
}

transport.onMessage((msg: ServerMsg) => {
  if (msg.t === "welcome") {
    welcomeMap = msg.mapName;
    if (msg.token) sessionStorage.setItem(seatKey, msg.token);
    if (serverUrl && msg.map && msg.map !== mapId && MAP_IDS.includes(msg.map)) {
      reloadInto(msg.map, msg.room);
      return;
    }
    if (msg.room) {
      roomCode = msg.room;
      roomPrivate = msg.private === true;
      if (roomPrivate) {
        // ?room=new must not open another room on a reconnect: from now on this tab means this room
        roomParam = msg.room;
        const u = new URL(location.href);
        u.searchParams.delete("online");
        u.searchParams.set("room", msg.room);
        history.replaceState(null, "", u);
      }
      // the invite carries only where to play: not this player's name or test settings (the map saves a reload)
      const invite = new URL(location.origin + location.pathname);
      if (params.get("server")) invite.searchParams.set("server", params.get("server")!);
      invite.searchParams.set("room", msg.room);
      if (msg.map) invite.searchParams.set("map", msg.map);
      const next = msg.nextMap ? ` · next match ${MAPS[cleanMapId(msg.nextMap)].name}` : "";
      hud.setRoom(roomPrivate ? `PRIVATE ROOM ${msg.room} · ${map.name} · invite: ${invite.href}` : `QUICK PLAY · room ${msg.room} · ${map.name}${next}`);
    }
    if (msg.resumed) resumes++;
    if (welcomed && !msg.entered) {
      // a new match (Play again): forget the old one, the next snapshot sets everything up again
      me = null;
      mySnap = null;
      match = null;
      matchHud.setResults(null);
      applyEvent(null);
      pingMarks.length = 0;
      operatives.clear();
      snapClock.reset(); // the new match's ticks start again at 0
      phantoms = [];
      enemyBodies = [];
      lastHitFrom = null;
      killerKey = 0;
    }
    myId = msg.id;
    if (myId) watching = false; // seated, or a seat given back on a reload (B8b): the click only resumes
    welcomed = true;
    if (!msg.resumed && !msg.watching) matchesPlayed++;
    if (!msg.resumed) myKills = { heads: 0, weaponKills: {}, weaponHeads: {} };
  } else if (msg.t === "pong") {
    const rtt = performance.now() - msg.t0;
    pingMs = pingMs === null ? rtt : pingMs + (rtt - pingMs) * PING.smooth;
    pongs++;
  } else if (msg.t === "snapshot") {
    const now = performance.now();
    lastServerTick = msg.tick;
    snapClock.observe(msg.tick, now);
    if (startAlert && welcomed) {
      startAlert = false;
      hud.setAlert("");
    }
    targets = msg.targets;
    if (msg.roster) {
      roster.clear();
      for (const r of msg.roster) roster.set(r.id, r);
    }
    players = msg.players.map((p) => ({ ...(roster.get(p.id) ?? { id: p.id, name: "?", isBot: false }), ...p }));
    phantoms = msg.phantoms;
    enemyBodies = msg.bodies;
    match = msg.match ? { ...msg.match, stats: msg.match.stats ?? match?.stats ?? [] } : null;
    objectiveView.sync(match);
    applyEvent(match?.event ?? null);
    dummyView.sync(targets);
    for (const p of players) {
      names.set(p.id, p.name);
      if (p.style) styles.set(p.id, p.style);
    }
    // B7a check: only my own entry may carry a private part (counted for the online smoke test)
    if (msg.players.some((p) => p.own && p.id !== myId)) othersPrivate++;
    const found = players.find((p) => p.id === myId);
    if (!found?.own || !found.move) {
      // B9a watcher (the menu): every operative comes as an anonymous body; the menu camera shows them at work
      if (!myId) operatives.sync(msg.bodies.map((b) => ({ id: b.k, name: "", squad: b.squad, alive: b.alive, move: bodyPose(b), ch: chOf(b.ch) })), 0, -1, msg.tick);
      return;
    }
    const snap = found as MySnap;
    viewmodel.character = chOf(found.ch); // B16h: your arms are your character's (the sim's word, not the menu's)
    // Phantoms are drawn exactly like players. Teammates' (and your own) get a PHANTOM name tag; enemies are
    // anonymous bodies under their per-viewer key (B7b), real or not.
    const bodies: BodySnap[] = [
      ...players.flatMap((p) => (p.move ? [{ id: p.id, name: p.name, squad: p.squad, alive: p.alive, move: p.move, ch: chOf(p.ch) }] : [])),
      ...msg.bodies.map((b) => ({ id: b.k, name: "", squad: b.squad, alive: b.alive, move: bodyPose(b), ch: chOf(b.ch) })),
      ...msg.phantoms.map((ph) => ({
        id: ph.id,
        name: ph.owner === myId ? "YOUR PHANTOM" : `${names.get(ph.owner) ?? "?"} · PHANTOM`,
        squad: ph.squad,
        alive: true,
        move: { x: ph.x, y: ph.y, z: ph.z, yaw: ph.yaw, pitch: ph.pitch, crouched: ph.crouched, carrying: ph.carrying, sliding: ph.sliding },
        ch: chOf(ph.ch),
      })),
    ];
    operatives.sync(bodies, myId, snap.squad, msg.tick);
    if (mySnap && snap.own.phantomCharges < mySnap.own.phantomCharges) {
      phantomsUsed++;
      sfx.phantom();
    }
    const wasAlive = mySnap ? mySnap.alive : true;
    mySnap = snap;
    if (!me) {
      me = new LocalPlayer(snap, grid, myId);
      input.yaw = snap.move.yaw;
      input.pitch = 0;
    } else if (snap.alive && !wasAlive) {
      // respawned: take the new position as is, look where the spawn faces
      me.reset(snap);
      input.yaw = snap.move.yaw;
      input.pitch = 0;
      lastHitFrom = null;
      respawns++;
      sfx.spawn();
    } else if (snap.alive) {
      me.reconcile(snap);
    } else if (wasAlive) {
      deathPos = { x: me.move.x, y: me.move.y + eyeHeight(me.move), z: me.move.z };
      // the death cam looks at whoever stands nearest to where the killing shot came from
      killerKey = lastHitFrom ? operatives.nearest(lastHitFrom.x, lastHitFrom.z, snap.squad, now) : 0;
    }
    for (const ev of msg.events) {
      if (ev.e === "hit") {
        // Hit confirmation comes from the authority (never predicted): the marker means a real hit.
        // B16b: the confirmed hit point bursts for everyone who sees the hit (kills and heads bigger)
        fx.hitBurst(tmpH.set(ev.x, ev.y, ev.z), tmpS.set(ev.sx, ev.y, ev.sz), ev.head, ev.kill);
        if (ev.shooter === myId) {
          hitsShown++;
          if (ev.kind === "dummy") {
            dummyView.flash(ev.target, ev.head);
            tutFacts.dummyHits++;
          }
          else operatives.flashAt(ev.target, ev.x, ev.z, ev.head, now);
          hud.showHit(ev.kill ? "kill" : ev.head ? "head" : "hit");
          if (ev.kill) sfx.kill();
          else if (ev.head) sfx.headshot();
          else sfx.hit();
        } else if (ev.target === myId) {
          damageTaken += ev.dmg;
          lastHitFrom = { x: ev.sx, z: ev.sz };
          operatives.flashAt(ev.shooter, ev.sx, ev.sz, false, now);
          // angle from my view to the shooter: 0 = ahead, + = to the right
          const s = me.move;
          const toYaw = Math.atan2(-(ev.sx - s.x), -(ev.sz - s.z));
          let a = input.yaw - toYaw;
          while (a > Math.PI) a -= Math.PI * 2;
          while (a < -Math.PI) a += Math.PI * 2;
          hud.showDamage(a);
          shake.add(ev.dmg * SHAKE.perDamage);
          sfx.hurt();
        } else if (ev.kind === "player") {
          operatives.flashAt(ev.target, ev.x, ev.z, ev.head, now);
        }
      } else if (ev.e === "shot" && ev.shooter !== myId) {
        // other players' shots: tracer + muzzle light (the sound comes as a SoundEvent)
        remoteFrom.set(ev.o[0], ev.o[1] - 0.15, ev.o[2]);
        remoteTo.set(ev.ends[0]!, ev.ends[1]!, ev.ends[2]!);
        remoteFrom.lerp(remoteTo, Math.min(0.5, 0.6 / Math.max(remoteFrom.distanceTo(remoteTo), 0.01)));
        fx.tracer(remoteFrom, remoteTo);
        fx.muzzleFlash(remoteFrom, tmpS.copy(remoteTo).sub(remoteFrom).normalize());
        operatives.firedAt(ev.o[0], ev.o[2], now); // B10b: the shooter's model plays its shot
      } else if (ev.e === "sound") {
        playWorldSound(ev);
      } else if (ev.e === "ripple") {
        // the bullet passed through a phantom: everyone who sees it gets the tell
        ripplesSeen++;
        echoFx.ripple(new THREE.Vector3(ev.x, ev.y, ev.z));
        if (ev.shooter === myId) sfx.ripple();
      } else if (ev.e === "scan" && ev.owner === myId) {
        tutFacts.scans++;
        echoFx.scan(new THREE.Vector3(ev.x, ev.y + 1, ev.z));
        sfx.scan();
      } else if (ev.e === "scanMark" && ev.owner === myId) {
        scanMarks++;
        echoFx.mark(ev.kind, ev.x, ev.y, ev.z, ev.kind === "phantom" ? ev.id : 0, ev.kind === "step" ? 1.2 : (ev.ttl ?? SCAN.duration));
      } else if (ev.e === "core" || ev.e === "terminal") {
        coreEvents[ev.action] = (coreEvents[ev.action] ?? 0) + 1;
        if (ev.e === "core" && ev.action === "extract" && ev.player === myId) tutFacts.extractions++;
        coreLog.push(ev.e === "core" ? `${ev.action}:${ev.player === myId ? "me" : ev.player}` : `${ev.action}:t${ev.terminal}`);
        if (coreLog.length > 20) coreLog.shift();
        objectiveFeed(ev);
      } else if (ev.e === "mapEvent") {
        mapEventFeed(ev);
      } else if (ev.e === "alarmPing") {
        pingsSeen++;
        if (ev.id === myId) {
          pingedUntil = now + 1200;
          sfx.pinged();
        } else {
          pingMarks.push({ x: ev.x, y: ev.y, z: ev.z, until: now + 1500, mate: !!mySnap && ev.squad === mySnap.squad });
        }
      } else if (ev.e === "matchEnd") {
        document.exitPointerLock?.(); // free the mouse for the results panel
        sfx.kill();
      } else if (ev.e === "kill") {
        killsSeen++;
        if (ev.killer === myId && ev.victim !== myId && ev.weapon) {
          myKills.weaponKills[ev.weapon] = (myKills.weaponKills[ev.weapon] ?? 0) + 1;
          if (ev.head) {
            myKills.heads++;
            myKills.weaponHeads[ev.weapon] = (myKills.weaponHeads[ev.weapon] ?? 0) + 1;
          }
        }
        const killer = ev.killer ? (names.get(ev.killer) ?? "?") : "";
        const victim = names.get(ev.victim) ?? "?";
        hud.addKill({
          killer: killer || victim,
          victim: killer ? victim : "eliminated",
          weapon: ev.weapon ? WEAPONS[ev.weapon].name : !ev.killer && match?.event.kind === "vent" && match.event.phase === "active" ? "VENT GAS" : "",
          head: ev.head,
          mine: ev.killer === myId,
          me: ev.victim === myId,
        });
        if (ev.victim === myId) {
          deaths++;
          sfx.death();
        }
      }
    }
  }
});
join();
matchHud.setVisible(mode !== "range"); // training shows the objective too (B9b), not the score bar (CSS)

// ---------------------------------------------------------------- B9b training (game/tutorial.ts)
const tutorial = mode === "tutorial" ? new Tutorial() : null;
preloadGuns();
const tutorialHud = tutorial
  ? new TutorialHud(
      hud.root,
      () => location.assign(tutorialUrl(location.href, false)),
      () => location.reload(),
    )
  : null;
/** What the training steps count (totals; each step looks at the change since it began). */
const tutFacts: TutFacts = { ...ZERO_FACTS };
hud.setTraining({
  inTraining: !!tutorial,
  seen: tutorialSeen(store),
  onTrain: () => location.assign(tutorialUrl(location.href, !tutorial)),
  onSkip: () => tutorial?.skip(performance.now()),
});
/** The player's key for an action, for the training's instructions. */
const keyName = (a: Action): string => keyLabel(primaryKey(settingsPanel!.settings.keys, a));
function updateTutorial(now: number, dt: number, speed: number, sprinting: boolean): void {
  if (!tutorial || !tutorialHud || !me || !mySnap) return;
  if (active && mySnap.alive) {
    tutFacts.walked += speed * dt;
    if (sprinting) tutFacts.sprinted += speed * dt;
    if (speed > 0.5 && speed <= LOUD_STEP_SPEED) tutFacts.quiet += speed * dt; // walk or crouch: 4 m steps
  }
  tutFacts.phantoms = phantomsUsed;
  tutFacts.carrying = !!match?.cores.some((c) => c.state === "carried" && c.carrier === myId);
  const wasFinished = tutorial.finished;
  if (tutorial.update({ ...tutFacts }, now)) sfx.spawn(); // a step done: a short chime
  if (tutorial.finished && !wasFinished) {
    markTutorialSeen(store);
    if (!progress.trained) {
      // B13a: the first finish gives XP once (enough to reach level 2 with one match)
      const r = addXp({ ...progress, trained: true }, XP.training);
      progress = r.progress;
      saveProgress(progressStore, progress);
      showProgress();
      tutorialHud.reward = `+${r.gain.gained} XP${r.gain.unlocked.length ? ` · UNLOCKED: ${r.gain.unlocked.map((c) => CHARACTERS[c].name).join(", ")}` : ""}.`;
    }
    document.exitPointerLock?.();
  }
  tutorialHud.update(tutorial, keyName);
}

/** Name of the core site nearest a point (a new core spawns exactly on one). */
function siteName(x: number, y: number, z: number): string {
  let best = map.coreSites[0]!;
  for (const c of map.coreSites) if (Math.hypot(c.x - x, c.y - y, c.z - z) < Math.hypot(best.x - x, best.y - y, best.z - z)) best = c;
  return best.name ?? "a core site";
}

function objectiveFeed(ev: Extract<SimEvent, { e: "core" } | { e: "terminal" }>): void {
  if (ev.e === "terminal") {
    if (ev.action === "move") {
      matchHud.addFeed(`EXTRACTION MOVED TO ${(map.terminals[ev.terminal]?.name ?? "?").toUpperCase()}`, -1, false);
      sfx.scan();
    }
    return;
  }
  const who = ev.player === myId ? "YOU" : (names.get(ev.player) ?? "?");
  const mine = mySnap ? ev.squad === mySnap.squad : false;
  const surge = map.surgeSite;
  if (ev.action === "spawn" && surge && Math.hypot(ev.x - surge.x, ev.z - surge.z) < 0.1) matchHud.addFeed(`BONUS CORE IN ${PLACE.surge}`, -1, false);
  else if (ev.action === "spawn") matchHud.addFeed(`NEW CORE AT ${siteName(ev.x, ev.y, ev.z).toUpperCase()}`, -1, false);
  else if (ev.action === "expire") matchHud.addFeed("THE BONUS CORE FADED", -1, false);
  else if (ev.action === "pickup") matchHud.addFeed(`${who} TOOK A CORE`, ev.squad, mine);
  else if (ev.action === "drop") matchHud.addFeed(`${who} DROPPED A CORE`, ev.squad, mine);
  else {
    matchHud.addFeed(`${who} EXTRACTED: +1 ${SQUAD_NAMES[ev.squad] ?? ""}`, ev.squad, mine);
    if (mine) sfx.kill();
  }
}

// ---------------------------------------------------------------- map events (B6b, GDD §7)
const EVENT_NAME: Record<MapEventKind, string> = { power: "POWER FAILURE", lockdown: "LOCKDOWN", alarm: "ALARM SWEEP", surge: "CORE SURGE", vent: "VENT PURGE" };
const EVENT_END: Record<MapEventKind, string> = { power: "POWER RESTORED", lockdown: "LOCKDOWN LIFTED: DOORS OPEN", alarm: "ALARM SWEEP OVER", surge: "CORE SURGE OVER", vent: `VENTS CLEAR: ${PLACE.ventShort} SAFE` };
/** B12 Vent Purge: my health last frame while in the gas (a drop there plays the hurt feedback). */
let ventHp = -1;
/** Whether I stand in the vent zone (the sim's own test). */
const meInVent = (): boolean => !!me && inVentZone(map, me.move.x, me.move.y + 0.5, me.move.z);
let pingsSeen = 0;
let pingedUntil = 0;
const pingMarks: { x: number; y: number; z: number; until: number; mate: boolean }[] = [];
let powerOff = false;

/** The event's effect on this client: sealed doors (collision, traces, slabs) and the power (lights, flashlights). */
function applyEvent(ev: MapEvent | null): void {
  const sealed = ev && ev.kind === "lockdown" && ev.phase === "active" ? ev.doors : [];
  const key = sealed.join(",");
  if (key !== sealedKey) {
    sealedKey = key;
    for (let i = 0; i < map.doors.length; i++) grid.setActive(map.boxes.length + i, sealed.includes(i));
    solids = sealed.length ? [...map.boxes, ...sealed.map((i) => map.doors[i]!.box)] : map.boxes;
    eventView.setDoors(sealed);
  }
  // B12 Vent Purge: the haze, and the hurt feedback (the gas deals damage from nobody: no hit event comes)
  const venting = !!ev && ev.kind === "vent" && ev.phase === "active";
  eventView.setVent(venting);
  const hp = mySnap && mySnap.alive ? mySnap.own.hp : -1;
  if (venting && hp >= 0 && ventHp > hp && meInVent()) {
    sfx.hurt();
    shake.add((ventHp - hp) * SHAKE.perDamage);
  }
  ventHp = hp;
  powerOff = !!ev && ev.kind === "power" && ev.phase === "active";
  eventView.setPower(powerOff);
  operatives.beams = powerOff;
}

function doorNames(doors: readonly number[]): string {
  return doors.map((i) => (map.doors[i]?.name ?? "?").toUpperCase()).join(" · ");
}

function mapEventFeed(ev: Extract<SimEvent, { e: "mapEvent" }>): void {
  if (ev.action === "warn") {
    matchHud.addFeed(`WARNING: ${EVENT_NAME[ev.kind]} IN ${Math.max(1, Math.ceil(match?.event.t ?? MAP_EVENT.warn))}s`, -1, false);
    sfx.eventWarn();
  } else if (ev.action === "start") {
    matchHud.addFeed(ev.kind === "lockdown" ? `LOCKDOWN: ${doorNames(ev.doors)} SEALED` : EVENT_NAME[ev.kind], -1, false);
    if (ev.kind === "power") sfx.powerDown();
    else if (ev.kind === "lockdown") sfx.klaxon();
    else if (ev.kind === "surge") sfx.surge();
    else if (ev.kind === "vent") sfx.vent();
    else sfx.siren();
  } else {
    matchHud.addFeed(EVENT_END[ev.kind], -1, false);
    sfx.eventEnd();
  }
}

function eventBanner(ev: MapEvent, now: number): void {
  if (ev.phase !== "warn" && ev.phase !== "active") {
    matchHud.setEvent(null);
    return;
  }
  const warn = ev.phase === "warn";
  const t = Math.ceil(ev.t);
  const title = warn ? `${EVENT_NAME[ev.kind]} IN ${t}` : `${EVENT_NAME[ev.kind]} · ${t}s`;
  const gassed = ev.kind === "vent" && !warn && meInVent() && !!mySnap?.alive;
  const pinged = (ev.kind === "alarm" && !warn && now < pingedUntil) || gassed;
  const sub = {
    power: warn ? "THE LIGHTS ARE ABOUT TO GO OUT" : "LIGHTS OUT · FLASHLIGHTS GIVE EVERYONE AWAY",
    lockdown: warn ? "DOORS ARE ABOUT TO SEAL" : `SEALED: ${doorNames(ev.doors)}`,
    alarm: pinged ? "YOU WERE PINGED · WALK (Z) OR CROUCH" : warn ? "RUNNERS WILL BE PINGED TO EVERYONE" : "RUNNERS ARE PINGED TO EVERYONE · WALK OR CROUCH",
    surge: warn ? `A BONUS CORE IS ABOUT TO APPEAR IN ${PLACE.surge}` : `BONUS CORE IN ${PLACE.surge} · TAKE IT BEFORE IT FADES`,
    vent: gassed ? `YOU ARE IN THE GAS · GET OUT OF ${PLACE.vent}` : warn ? `LEAVE ${PLACE.ventLong}` : `${PLACE.ventLong} ${PLACE.ventAre} FULL OF GAS`,
  }[ev.kind];
  matchHud.setEvent({ kind: ev.kind, title, sub, warn, alert: pinged });
}

// ---------------------------------------------------------------- world sounds (B4a, GDD §4.1)
let soundEvents = 0;
let ringPings = 0;
let lastRingAngle: number | null = null;

function playWorldSound(ev: SoundEvent): void {
  soundEvents++;
  if (ev.owner === myId) return; // own sounds were already played locally (predicted)
  const l = camera.position;
  const dx = ev.x - l.x;
  const dy = ev.y + 1.0 - l.y;
  const dz = ev.z - l.z;
  const dist = Math.hypot(dx, dy, dz);
  const radius = Sfx.radius(ev);
  if (dist > radius) {
    sfx.world(ev, dist, false); // counted as culled
    return;
  }
  // muffled through walls: one ray from the ears to the source
  const r = dist > 0.5 ? trace(solids, [], -1, l.x, l.y, l.z, dx / dist, dy / dist, dz / dist, dist) : null;
  const occluded = !!r && r.t < dist - 0.3;
  if (!sfx.world(ev, dist, occluded)) return;
  if (ev.kind === "shot" || ev.kind === "hum") {
    let a = camera.rotation.y - Math.atan2(-dx, -dz);
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    hud.ringPing(a, 1 - dist / radius);
    ringPings++;
    lastRingAngle = a;
  }
}

// ---------------------------------------------------------------- local shot effects (instant, predicted)
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpN = new THREE.Vector3();
const tmpH = new THREE.Vector3();
const tmpS = new THREE.Vector3();
let shotsFired = 0;

function playShot(s: Shot): void {
  shotsFired++;
  sfx.gunshot(s.weapon);
  viewmodel.fire(s.weapon, me ? me.gun.mag[me.gun.slot]! : 1); // B16e: the last round locks the bolt, slide or pump back
  shake.add(SHAKE.fire[s.weapon] ?? 0.1);
  const muzzle = camera.localToWorld(viewmodel.muzzleCameraSpace(tmpA.set(0, 0, 0)));
  fx.muzzleLight(muzzle);
  fx.muzzleSmoke(muzzle, camera.getWorldDirection(tmpS));
  const live: Target[] = [...targets.map((t) => ({ ...t, kind: "dummy" as const })), ...operatives.targets(mySnap?.squad ?? 0, performance.now())];
  const def = WEAPONS[s.weapon];
  for (let i = 0; i < s.dirs.length; i += 3) {
    const r = trace(solids, live, myId, s.ox, s.oy, s.oz, s.dirs[i]!, s.dirs[i + 1]!, s.dirs[i + 2]!, def.range);
    tmpB.set(r.x, r.y, r.z);
    if (i === 0 || def.pellets <= 1 || i % 6 === 0) fx.tracer(muzzle, tmpB);
    if (r.t < def.range) fx.impact(tmpB, tmpN.set(r.nx, r.ny, r.nz), !!r.target);
  }
}

// ---------------------------------------------------------------- loop
let acc = 0;
let last = performance.now();
let eye = PLAYER.eyeStand;
/** B16i: the view's roll during a slide (radians, ~3°), eased; and the slide edge for its sound. */
const SLIDE_ROLL = 0.05;
let slideRoll = 0;
let wasSliding = false;
const slideLog = { cur: 0, done: [] as { ticks: number; cut: boolean }[] };
let bobPhase = 0;
let fpsAvg = 60;
let frameMsAvg = 16;
const fallback = newMoveState(0, 0, 0);
let peek: { x: number; y: number; z: number; yaw: number; pitch: number } | null = null; // debug camera for screenshots

/** Test hook (B16a): screenshots from a fixed viewpoint; null = the normal camera. */
let photoCam: { x: number; y: number; z: number; yaw: number; pitch: number } | null = null;
/** Test hook (B16b): slow the world effects down so a headless screenshot can catch a tracer. */
let fxTimeScale = 1;
let devFrame: ((now: number) => void) | null = null; // test hook, see __echo.onFrame

function frame(now: number): void {
  requestAnimationFrame(frame);
  devFrame?.(now);
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  fpsAvg += (1 / Math.max(dt, 1e-4) - fpsAvg) * 0.05;
  frameMsAvg += (dt * 1000 - frameMsAvg) * 0.05;

  if (input.pressed("debug")) hud.toggleDebug();
  if (now - pingLast >= PING.intervalMs && transport.status === "open") {
    pingLast = now;
    transport.send({ t: "ping", t0: now });
  }
  hud.setPing(serverUrl || lagged ? pingMs : null);
  hud.setNetwork(transport.status === "reconnecting" ? "CONNECTION LOST · RECONNECTING…" : null);

  // Fixed-rate input ticks: one input = one step, on both sides.
  acc += dt;
  while (acc >= TICK_DT) {
    acc -= TICK_DT;
    if (!me || (mySnap && !mySnap.alive) || match?.over) continue; // dead or match over: no inputs
    if (transport.status !== "open") continue; // B8b: reconnecting: nothing would reach the server
    const { moveX, moveZ } = active ? input.axes() : { moveX: 0, moveZ: 0 };
    // B8a: what the others look like on this screen now (never past the newest snapshot: that is drawn when the
    // buffer runs dry), so the server judges the shot against it
    const view = Math.min(renderTick(now), lastServerTick);
    const slideWas = me.move.slide;
    const { input: cmd, fx: tfx } = me.tick(moveX, moveZ, input.yaw, input.pitch, active ? input.buttons() & tMask : 0, input.slot, view);
    // test hook (B16i): each predicted slide, in ticks, and whether something (a jump) cut it short
    if (me.move.slide > 0) slideLog.cur++;
    else if (slideWas > 0) {
      slideLog.done.push({ ticks: slideLog.cur + 1, cut: slideWas > TICK_DT + 1e-6 });
      slideLog.cur = 0;
    }
    transport.send({ t: "input", input: cmd });
    for (const s of tfx.shots) playShot(s);
    // B16e: an animated gun plays its own dry fire and reload, sounds included (viewmodel cues)
    const held = me.gun.loadout[me.gun.slot];
    const animated = viewmodel.animated(held);
    if (tfx.dry) animated ? viewmodel.dryFire(held) : sfx.dry();
    if (tfx.reloadStart) {
      const left = me.gun.mag[me.gun.slot]!;
      if (animated) viewmodel.reloadStart(held, left, reloadTime(WEAPONS[held], left));
      else sfx.magOut();
    }
    if (tfx.ammoIn && !animated) (WEAPONS[held].shellReload ? sfx.shell() : sfx.magIn());
    // B16f: the shotgun's next shell (the reload goes on after one went in)
    if (tfx.ammoIn && animated && WEAPONS[held].shellReload && me.gun.reload > 0) {
      const left = me.gun.mag[me.gun.slot]!;
      viewmodel.shellIn(held, left, reloadTime(WEAPONS[held], left));
    }
    if (tfx.switched) sfx.draw();
    if (tfx.step) sfx.step(tfx.step === "quiet", true);
    if (tfx.land) sfx.land(true);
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
  // B16i: a slide tilts the view a little (eased in and out; the crouch eye already takes it low)
  const sliding = s.slide > 0;
  slideRoll += ((sliding ? SLIDE_ROLL : 0) - slideRoll) * Math.min(1, dt * 8);
  if (sliding && !wasSliding && me) sfx.slide(true);
  wasSliding = sliding;
  camera.position.set(x, y + eye + bob, z);
  camera.rotation.set(input.pitch + recoilP, input.yaw - recoilY, slideRoll);
  const dead = !!mySnap && !mySnap.alive;
  let spectating = "";
  if (dead && mySnap) {
    // Spectate the living teammate (third person, pulled in by walls), else look at the killer from where we fell.
    const mate = players.find((p) => p.id !== myId && p.squad === mySnap!.squad && p.alive);
    const v = mate ? operatives.view(mate.id, now) : null;
    if (mate && v) {
      spectating = mate.name;
      const pitch = Math.max(-0.6, Math.min(0.5, v.pitch)) - 0.12;
      const back = tmpA.set(Math.sin(v.yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(v.yaw) * Math.cos(pitch));
      const want = 2.8;
      const r = trace(solids, [], -1, v.x, v.y + 0.3, v.z, back.x, back.y, back.z, want);
      const dist = Math.max(0.3, r.t - 0.25);
      camera.position.set(v.x + back.x * dist, v.y + 0.3 + back.y * dist, v.z + back.z * dist);
      camera.rotation.set(pitch, v.yaw, 0);
    } else {
      camera.position.set(deathPos.x, deathPos.y, deathPos.z);
      const kv = killerKey ? operatives.view(killerKey, now) : null;
      if (kv) camera.lookAt(kv.x, kv.y, kv.z);
    }
    const style = styles.get(mySnap.killedBy);
    const by = mySnap.killedBy ? `by ${names.get(mySnap.killedBy) ?? "?"}${style ? ` · ${style}` : ""}` : "";
    hud.setDeath({ by, respawn: Math.max(0, mySnap.own.respawnT), spectating });
  } else {
    hud.setDeath(null);
  }
  if (peek) {
    camera.position.set(peek.x, peek.y, peek.z);
    camera.rotation.set(peek.pitch, peek.yaw, 0);
  }
  const def = gun ? WEAPONS[gun.loadout[gun.slot]] : WEAPONS.carbine;
  const zoom = 1 + (def.zoom - 1) * ads;
  input.sensScale = 1 / zoom;
  // B11a: a sniper scope (zoom over 2×) fills the screen once it's up: the gun model goes, a reticle comes
  scoped = !dead && !peek && def.zoom > 2 && ads > SCOPE_UP;
  viewmodel.scene.visible = !scoped;
  hud.setScope(scoped);
  const sprinting = speed > PLAYER.speedRun + 0.5;
  const targetFov = baseFov / zoom + (sprinting ? 6 : 0);
  if (Math.abs(camera.fov - targetFov) > 0.01) {
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 16);
    camera.updateProjectionMatrix();
  }
  shake.update(dt);
  if (!dead && !peek) {
    // B16b: drawn camera only (aim comes from input and the sim; this frame's angles were rebuilt above)
    const o = shake.offset();
    camera.rotation.x += o.pitch;
    camera.rotation.y += o.yaw;
    camera.rotation.z += o.roll;
  }
  // the menu camera also bridges the moment between the click and your operative's first snapshot (B9a)
  const menuShown = !photoCam && !peek && ((menuCamOn && hud.overlayShown) || (!me && !match?.over));
  if (menuShown) {
    menuT += dt;
    const m = menuPose(menuT, menuStill, menuShots);
    camera.position.set(m.x, m.y, m.z);
    camera.rotation.set(m.pitch, m.yaw, 0);
  }
  hud.setMenuBackdrop(menuShown, menuShown ? menuPose(menuT, menuStill, menuShots).black : 0);
  if (photoCam) {
    // test hook (B16a screenshots): a fixed viewpoint
    camera.position.set(photoCam.x, photoCam.y, photoCam.z);
    camera.rotation.set(photoCam.pitch, photoCam.yaw, 0);
  }
  camera.updateMatrixWorld();
  sfx.setListener(camera.position.x, camera.position.y, camera.position.z, camera.rotation.y, camera.rotation.x);

  if (mySnap) hud.setHealth(mySnap.own.hp, mySnap.protected);
  if (gun && !dead) {
    viewmodel.update(dt, gun, { lookDX: input.lookDX, lookDY: input.lookDY, speed, sprinting, onGround: s.onGround, bob: bobPhase, sliding: s.slide > 0 });
    const spread = currentSpread(gun, s);
    const gapPx = (Math.tan(spread) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) * (window.innerHeight / 2);
    hud.setCrosshair(gapPx, gun.ads > 0.8 && def.pellets === 1);
    const other = gun.slot === 0 ? `2 · ${WEAPONS[gun.loadout[1]].name}` : `1 · ${WEAPONS[gun.loadout[0]].name}`;
    hud.setAmmo(def.name, gun.mag[gun.slot], def.mag, gun.reserve[gun.slot], gun.reload > 0, other);
  }
  input.endFrame();
  fx.update(dt * fxTimeScale, camera);
  magDrops.update(dt);
  dummyView.update(dt);
  operatives.update(dt, now);
  echoFx.update(dt, camera, (id) => operatives.view(id, now));
  objectiveView.update(dt);
  eventView.update(dt);
  if (mySnap) {
    hud.setAbilities(mySnap.own, PHANTOM.charges, fSlot(mySnap.own.character).charges);
    if (mySnap.own.character !== shownChar) {
      shownChar = mySnap.own.character;
      hud.setCharacter(picked, shownChar);
    }
    if (mySnap.own.gun.loadout[0] !== shownPrimary) {
      shownPrimary = mySnap.own.gun.loadout[0];
      hud.setLoadout(pickedPrimary, shownPrimary);
    }
  }
  if (match && mySnap) updateMatchHud(match, mySnap, s, now);
  updateTutorial(now, dt, speed, sprinting);

  hud.setZone(dead ? zoneAt(map, camera.position.x, camera.position.y - 1.6, camera.position.z) : zoneAt(map, s.x, s.y + 0.1, s.z));
  atmosphere?.update(
    dt,
    (i) => (points[i] && lampBase[i] ? points[i].intensity / lampBase[i] : 1),
    (i) => (points[i] ? points[i].color : lampColor[i]!),
  );
  autoQuality.frame(dt * 1000, active && !document.hidden);
  renderer.info.reset();
  // the viewmodel scene carries the guns in play and the operator showcase on the menu (B10b)
  showcase.update(dt, menuShown && hud.overlayShown, picked);
  viewmodel.gunsShown = !menuShown;
  const vmPass = (!peek && !dead && !menuShown) || showcase.shown;
  if (post) {
    post.setViewmodel(vmPass);
    post.render(dt);
  } else {
    renderer.clear();
    renderer.render(scene, camera);
    renderer.clearDepth();
    if (vmPass) renderer.render(viewmodel.scene, viewmodel.camera);
  }

  if (hud.debugVisible) {
    const info = renderer.info.render;
    hud.setDebug(
      [
        `FPS ${fpsAvg.toFixed(0)}  (${frameMsAvg.toFixed(1)} ms)  quality ${quality}${startQuality.forced ? " (forced)" : ""}`,
        `draw calls ${info.calls}  tris ${info.triangles}`,
        `pos ${s.x.toFixed(2)} ${s.y.toFixed(2)} ${s.z.toFixed(2)}`,
        `speed ${speed.toFixed(2)} m/s  ${s.onGround ? "ground" : "air"}${s.crouched ? "  crouched" : ""}`,
        `zone ${zoneAt(map, s.x, s.y + 0.1, s.z) || "-"}`,
        `host ${transport.kind}  tick ${lastServerTick}  pending ${me?.pendingCount ?? 0}  corr ${(me?.lastCorrection ?? 0).toFixed(3)} m`,
        gun ? `spread ${(currentSpread(gun, s) * 1000).toFixed(1)} mrad  recoil ${(gun.recoilP * 1000).toFixed(0)}/${(gun.recoilY * 1000).toFixed(0)}  shot# ${gun.shotIndex}` : "",
        socket ? `online ${socket.status}  in ${(socket.bytesIn / 1024).toFixed(0)} KB / ${socket.messagesIn} msgs` : "offline (worker)",
        `ping ${pingMs === null ? "-" : pingMs.toFixed(0)} ms  interp ${interpMs} ms  behind ${((snapClock.ready ? snapClock.serverTick(now) - renderTick(now) : 0) * TICK_DT * 1000).toFixed(0)} ms  held ${((100 * operatives.framesHeld) / Math.max(1, operatives.framesDrawn)).toFixed(1)} %` +
          (lagged ? `  SIM lag ${lagSim.lag} ±${lagSim.jitter} loss ${lagSim.loss}%` : ""),
      ].join("\n"),
    );
  }
}
requestAnimationFrame(frame);

const proj = new THREE.Vector3();
/** World point to screen px, pinned to the screen edge when off-screen or behind (so it still points the way). */
function toScreen(x: number, y: number, z: number): { x: number; y: number } {
  const w = window.innerWidth;
  const h = window.innerHeight;
  proj.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
  const behind = proj.z > 0;
  proj.applyMatrix4(camera.projectionMatrix);
  let sx = behind ? -proj.x : proj.x;
  let sy = behind ? -proj.y : proj.y;
  // the edge box keeps clear of the score bar (top) and the health / ammo rows (bottom)
  const X = 0.86;
  const TOP = 0.8;
  const BOT = 0.5;
  if (behind || Math.abs(sx) > X || sy > TOP || sy < -BOT) {
    // push it out along its direction to the edge box; behind the camera it sits on the bottom edge
    const k = 1 / Math.max(Math.abs(sx) / X, sy > 0 ? sy / TOP : -sy / BOT, 1e-6);
    sx *= k;
    sy *= k;
    if (behind) sy = -BOT;
  }
  return { x: ((sx + 1) / 2) * w, y: ((1 - sy) / 2) * h };
}

/** Everyone's match numbers: kills and deaths from the players, the rest from the match stats (B6c). */
function scoreRows(m: MatchState): (ScoreRow & { name: string; alive: boolean })[] {
  const stats = new Map(m.stats.map((x) => [x.id, x]));
  return players.map((p) => {
    const st = stats.get(p.id);
    return {
      id: p.id,
      name: p.name,
      squad: p.squad,
      alive: p.alive,
      kills: p.kills,
      deaths: p.deaths,
      pickups: st?.pickups ?? 0,
      extractions: st?.extractions ?? 0,
      stopped: st?.stopped ?? 0,
      shots: st?.shots ?? 0,
      hits: st?.hits ?? 0,
      ghosts: st?.ghosts ?? 0,
    };
  });
}

/** B13a: the XP of the match on screen (set once, as it ends), and whether the last frame's match was over. */
let matchXpView: XpView | null = null;
let lastOver: boolean | null = null;
/** B13a: XP for a match played to its end, once, and only seen ending (a reload onto the results gives nothing). */
function awardMatch(m: MatchState, rows: ReturnType<typeof scoreRows>, squad: number): void {
  const mine = rows.find((r) => r.id === myId);
  if (!mine || tutorial) return;
  const won = m.winner === squad;
  const r = applyMatch(
    progress,
    {
      kills: mine.kills,
      pickups: mine.pickups,
      extractions: mine.extractions,
      stopped: mine.stopped,
      ghosts: mine.ghosts,
      awards: matchAwards(rows).filter((a) => a.id === myId).length,
      result: m.winner < 0 ? "draw" : won ? "win" : "loss",
      ...myKills,
    },
    localDay(new Date()),
  );
  progress = r.progress;
  saveProgress(progressStore, progress);
  showProgress();
  const g = r.report.gain;
  matchXpView = {
    total: r.report.total,
    lines: r.report.lines,
    before: g.before,
    after: g.after,
    unlocked: g.unlocked.map((c) => CHARACTERS[c].name),
    mastery: r.report.mastery.map((x) => ({ name: x.name, gained: x.gained, rank: x.after.rank, up: x.after.rank > x.before.rank, into: x.after.into, need: x.after.need })),
    daily: r.report.daily,
  };
  if (g.after.level > g.before.level || r.report.mastery.some((x) => x.after.rank > x.before.rank)) sfx.spawn();
}

function updateMatchHud(m: MatchState, snap: MySnap, s: { x: number; y: number; z: number }, now: number): void {
  matchHud.setBar(m, snap.squad);
  const rows = scoreRows(m);
  if (lastOver === false && m.over) awardMatch(m, rows, snap.squad);
  if (!m.over) matchXpView = null;
  lastOver = m.over;
  // hold Tab: the scoreboard (not over the results panel, which has the same table)
  const board: BoardRow[] = rows.map((r) => ({ ...r, score: playerScore(r), me: r.id === myId }));
  scoreboard.set(input.held("scoreboard") && !m.over ? m : null, board, snap.squad);
  eventBanner(m.event, now);
  const squadOf = (id: number): number => players.find((p) => p.id === id)?.squad ?? -1;
  const myCore = m.cores.find((c) => c.state === "carried" && c.carrier === myId);
  const term = map.terminals[m.terminal]!;
  const mateCore = m.cores.find((c) => c.state === "carried" && c.carrier !== myId && squadOf(c.carrier) === snap.squad);
  const enemyCarries = m.cores.some((c) => c.state === "carried" && squadOf(c.carrier) !== snap.squad);
  const free = m.cores.some((c) => c.state !== "carried");
  let text: string;
  if (myCore) text = `YOU HAVE A CORE · EXTRACT AT ${(term.name ?? "TERMINAL").toUpperCase()}`;
  else if (mateCore) text = `ESCORT ${names.get(mateCore.carrier) ?? "?"} TO ${(term.name ?? "TERMINAL").toUpperCase()}`;
  else if (free) text = enemyCarries ? "STOP THE ENEMY CARRIER, OR GRAB A CORE" : "GRAB A DATA CORE";
  else text = enemyCarries ? `STOP THE ENEMY CARRIER · THEY NEED ${(term.name ?? "TERMINAL").toUpperCase()}` : "NEXT CORE SOON";
  const next = m.nextTerminal >= 0 ? map.terminals[m.nextTerminal] : null;
  matchHud.setObjective(text, next ? `TERMINAL MOVES TO ${(next.name ?? "?").toUpperCase()} IN ${Math.ceil(m.terminalT)}s` : "");

  // pickup / upload progress, and the hold-E prompt
  if (snap.own.pickupT > 0) matchHud.setProgress({ label: "PICKING UP CORE", frac: snap.own.pickupT / MATCH.pickupTime, bad: false });
  else if (myCore && (myCore.upload > 0 || myCore.contested)) matchHud.setProgress({ label: myCore.contested ? "CONTESTED: ENEMY NEARBY" : "UPLOADING", frac: myCore.upload / MATCH.uploadTime, bad: myCore.contested });
  else matchHud.setProgress(null);
  const nearCore = !myCore && snap.alive && m.cores.some((c) => c.state !== "carried" && Math.hypot(c.x - s.x, c.z - s.z) < MATCH.pickupRadius && Math.abs(c.y - s.y) < 1.5);
  matchHud.setPrompt(nearCore && snap.own.pickupT === 0 && !m.over ? "HOLD TO PICK UP THE CORE" : "");

  // markers: cores on the floor, the active terminal (and the next one once announced), a teammate carrying.
  // An ENEMY carrier gets no marker: the core hum is how you track them (GDD §3).
  const eye = camera.position;
  const list: MarkerIn[] = [];
  const add = (kind: MarkerIn["kind"], label: string, x: number, y: number, z: number): void => {
    const dist = Math.hypot(x - eye.x, y - eye.y, z - eye.z);
    if (dist < 3.5 && kind !== "mate") return; // standing on it: the bar / prompt says the rest
    const p = toScreen(x, y, z);
    list.push({ kind, label, x: p.x, y: p.y, dist });
  };
  if (!m.over) {
    for (const c of m.cores) if (c.state !== "carried") add("core", c.state === "dropped" ? "DROPPED CORE" : c.bonus ? "BONUS CORE" : "CORE", c.x, c.y + 1.3, c.z);
    add("terminal", myCore ? "EXTRACT" : "TERMINAL", term.x, term.y + 2, term.z);
    if (next) add("next", "NEXT", next.x, next.y + 2, next.z);
    if (mateCore) {
      const v = operatives.view(mateCore.carrier, now);
      if (v) add("mate", "ESCORT", v.x, v.y + 0.6, v.z);
    }
    // Alarm Sweep pings (1.5 s each): where somebody ran
    for (let i = pingMarks.length - 1; i >= 0; i--) if (pingMarks[i]!.until < now) pingMarks.splice(i, 1);
    for (const pm of pingMarks) add("ping", pm.mate ? "ALLY PING" : "PING", pm.x, pm.y + 1.6, pm.z);
  }
  matchHud.setMarkers(list);

  if (m.over) {
    matchHud.setResults({
      winner: m.winner,
      mySquad: snap.squad,
      scores: m.scores,
      rows: rows.map((r) => ({ name: r.name, squad: r.squad, score: playerScore(r), kills: r.kills, deaths: r.deaths, pickups: r.pickups, extractions: r.extractions, stopped: r.stopped, me: r.id === myId })),
      awards: matchAwards(rows).map((a) => {
        const r = rows.find((x) => x.id === a.id);
        return { key: a.key, name: r?.name ?? "", squad: r?.squad ?? -1, value: a.value, me: a.id === myId };
      }),
      xp: matchXpView,
    });
  }
}

// Test/debug hook for the headless smoke test (scripts/smoke.cjs). Read-only except the debug camera.
(window as unknown as { __echo: unknown }).__echo = {
  /** The match is on screen (B9a: from the menu too, where you only watch). */
  get ready() {
    return me !== null || (welcomed && lastServerTick > 0);
  },
  /** B9a: you hold a seat and your operative is here (after the first click). */
  get playing() {
    return me !== null;
  },
  /** B16b: combat effects in flight (tracers, particles, bursts, casings). */
  fx: () => ({ ...fx.stats, casings: viewmodel.casingsOut, shotFrames: viewmodel.shotFrames, flashFrames: viewmodel.flashFrames }),
  /** B16a: the look in use (quality, baked map size, shafts). */
  look: () => ({ quality, mapVertices: mapMeshes.stats.vertices, bakeMs: mapMeshes.stats.bakeMs, shafts: atmosphere?.shaftCount ?? 0, sconces: atmosphere?.sconceCount ?? 0, post: post !== null }),
  state: () => (me ? { ...me.move, correction: me.lastCorrection, zone: zoneAt(map, me.move.x, me.move.y + 0.1, me.move.z) } : null),
  gun: () => (me ? structuredClone(me.gun) : null),
  combat: () => ({
    shotsFired,
    hitsShown,
    targets: targets.map((t) => ({ id: t.id, hp: t.hp, alive: t.alive })),
    me: mySnap ? { hp: mySnap.own.hp, alive: mySnap.alive, respawnT: mySnap.own.respawnT, squad: mySnap.squad, protected: mySnap.protected, kills: mySnap.kills, deaths: mySnap.deaths } : null,
    // enemies have no position here (B7b): theirs is in `bodies`, anonymous
    players: players.map((p) => ({ id: p.id, name: p.name, squad: p.squad, isBot: p.isBot, style: p.style ?? null, alive: p.alive, x: p.move?.x ?? null, z: p.move?.z ?? null })),
    bodies: enemyBodies.map((b) => ({ k: b.k, squad: b.squad, alive: b.alive, x: bodyPose(b).x, z: bodyPose(b).z, keys: Object.keys(b).sort().join(",") })),
    deaths,
    respawns,
    damageTaken,
    killsSeen,
    killfeedRows: hud.killfeedCount,
    deathScreen: !document.querySelector<HTMLElement>(".death")!.hidden,
    spectating: document.querySelector(".death .spec")?.textContent ?? "",
  }),
  /** Offline worker only: kill the local player (tests the death → spectate → respawn path). */
  devDie: () => transport.send({ t: "dev", cmd: "die" }),
  abilities: () => ({
    phantomCharges: mySnap?.own.phantomCharges ?? 0,
    scanCharges: mySnap?.own.scanCharges ?? 0,
    scanT: mySnap?.own.scanT ?? 0,
    phantomsUsed,
    phantoms: phantoms.map((p) => ({ id: p.id, owner: p.owner, x: p.x, y: p.y, z: p.z })),
    ripplesSeen,
    ripplesShown: echoFx.ripplesShown,
    scanMarks,
    marksActive: echoFx.activeMarks,
  }),
  match: () =>
    match
      ? {
          timeLeft: match.timeLeft,
          scores: [...match.scores],
          over: match.over,
          winner: match.winner,
          terminal: match.terminal,
          cores: match.cores.map((c) => ({ ...c })),
          pickupT: mySnap?.own.pickupT ?? 0,
          carrying: me?.move.carrying ?? false,
          coreEvents: { ...coreEvents },
          coreLog: [...coreLog],
          matchesPlayed,
          coresShown: objectiveView.coresShown,
          markers: matchHud.markerCount,
          markerLabels: [...document.querySelectorAll<HTMLElement>(".mk")].filter((e) => !e.hidden).map((e) => e.textContent ?? ""),
          ventShown: eventView.ventShown,
          feedText: document.querySelector(".mfeed")?.textContent ?? "",
          feedRows: matchHud.feedCount,
          objective: document.querySelector(".mobj")?.textContent ?? "",
          bar: document.querySelector(".mbar")?.textContent ?? "",
          progress: document.querySelector<HTMLElement>(".mprog")?.hidden === false ? (document.querySelector(".mprog")?.textContent ?? "") : "",
          prompt: document.querySelector(".mprompt")?.textContent ?? "",
          results: matchHud.resultsVisible,
          awards: matchHud.awardsText,
          scoreboard: scoreboard.visible,
          boardRows: scoreboard.rowCount,
          boardOrder: scoreboard.order,
          stats: match.stats.map((x) => ({ ...x })),
          event: { ...match.event, doors: [...match.event.doors] },
          darkness: eventView.darkness,
          flashlight: eventView.flashlight.intensity,
          beams: operatives.beamsShown,
          doorsShown: eventView.doorsShown,
          solids: solids.length,
          pingsSeen,
          pingMarkers: pingMarks.length,
          banner: matchHud.eventText,
          overlay: !document.querySelector<HTMLElement>(".overlay")!.hidden,
        }
      : null,
  /** Offline worker only: teleport the local player (the smoke test walks onto a core and a terminal). */
  devTeleport: (x: number, y: number, z: number) => transport.send({ t: "dev", cmd: "teleport", x, y, z }),
  /** Offline worker only: long spawn protection, so a smoke test standing on a core isn't shot by hard bots. */
  devShield: () => transport.send({ t: "dev", cmd: "shield" }),
  /** Dev server only: bots stand still and hold fire (a browser test of hit registration can't be shot dead). */
  devHoldBots: (on: boolean) => transport.send({ t: "dev", cmd: "holdBots", on }),
  /** Online only (B8b): drop the connection as a network failure would; the client reconnects by itself. */
  devDrop: () => socket?.dropForTest(),
  devPhoto: (cam: { x: number; y: number; z: number; yaw: number; pitch: number } | null) => {
    photoCam = cam;
  },
  devQuality: (q: Quality) => setQuality(q),
  /** B16c: jump the menu camera to a time (headless frames are too slow to wait for a shot). */
  devMenuTime: (t: number) => {
    menuT = t;
  },
  /** B9a: the settings in force, and what they did to the game (sensitivity, FOV, shake, the crosshair). */
  /** B16d: the user's models: asked for, loaded, failed, and which guns and objectives now draw them. */
  models: () => ({ ...modelStats, props: propView ? { drawn: [...propView.drawn], copies: propView.copies, boxesHidden: mapMeshes.stats.propsHidden } : null, realGuns: viewmodel.realGuns, terminals: objectiveView.terminalModels, cores: objectiveView.coreModels, coresShown: objectiveView.coresShown, doors: eventView.doorModels }),
  /** B11a: the loadout pick, the gun you hold, the scope. */
  weapon: () => ({ picked: pickedPrimary, primary: mySnap?.own.gun.loadout[0] ?? null, held: mySnap ? mySnap.own.gun.loadout[mySnap.own.gun.slot] : null, ads: mySnap?.own.gun.ads ?? 0, scoped, scopeShown: hud.scopeShown, scopeImage: hud.scopeImage, gunDrawn: viewmodel.scene.visible, fov: camera.fov }),
  /** B10a: the pick, and the kit the sim says you have now. */
  character: () => ({ picked, own: mySnap?.own.character ?? null, silentT: mySnap?.own.silentT ?? 0, peelable: mySnap?.own.peelable ?? false, scanCharges: mySnap?.own.scanCharges ?? 0 }),
  settings: () => ({ ...settingsPanel!.settings, applied: { sensitivity: input.sensitivity, invertY: input.invertY, baseFov, shake: shake.enabled, volume: sfx.volume, quality, open: hud.settingsOpen } }),
  menu: () => ({ on: menuCamOn && hud.overlayShown, t: menuT, shot: menuPose(menuT, false, menuShots).shot }),
  /** B9b: the training's progress (null outside training). */
  /** B13a: the save, the level, which characters are open, and the last match's XP strip. */
  progress: () => {
    const l = levelOf(progress.xp);
    return {
      ...progress,
      ...l,
      open: CHARACTER_IDS.filter((c) => !lockedAt(c)),
      picked,
      last: matchXpView,
      xpText: matchHud.xpText,
      chip: document.querySelector(".lvl")?.textContent ?? "",
      today: localDay(new Date()),
      dailyText: document.querySelector(".daily")?.textContent ?? "",
      badges: [...document.querySelectorAll<HTMLElement>(".loads .ch")].map((c) => `${c.dataset.w}:${c.querySelector(".ms")?.textContent ?? ""}`),
      myKills: JSON.parse(JSON.stringify(myKills)),
    };
  },
  /** Offline only (B13b): the nearest enemy dies as if you shot them with the gun in your hands. */
  devFrag: (head: boolean) => transport.send({ t: "dev", cmd: "frag", head }),
  tutorial: () => (tutorial ? { step: tutorial.step?.id ?? null, index: tutorial.index, ok: tutorial.doneAt >= 0, finished: tutorial.finished, skipped: tutorial.skipped.size, facts: { ...tutFacts }, finish: tutorialHud!.finishShown, banner: document.querySelector(".tut")?.textContent ?? "" } : null),
  devTutorialSkip: () => tutorial?.skip(performance.now()),
  /** B9a: who holds a seat: my id (0 while watching from the menu), the humans in the roster and the bodies drawn. */
  seat: () => ({ myId, watching, humans: players.filter((p) => !p.isBot).length, players: players.length, drawn: operatives.count }),
  devFxTime: (k: number) => {
    fxTimeScale = k;
  },
  /**
   * Test hook (B8a): call `cb(now)` at the start of every frame, before this frame's inputs are made, so a test can
   * aim at what this frame draws (`drawnAt(now)`); null removes it.
   */
  onFrame: (cb: ((now: number) => void) | null) => {
    devFrame = cb;
  },
  drawnAt: (now: number) => operatives.drawn(now),
  /** Offline worker only: end the match now (tests the results panel and Play again). */
  devEndMatch: () => transport.send({ t: "dev", cmd: "endMatch" }),
  /** B14a: the map chosen here, the one the authority runs, the menu's map row. */
  map: () => ({
    id: mapId,
    name: map.name,
    theme: map.theme ?? "facility",
    daylight,
    welcome: welcomeMap,
    kicker: document.querySelector(".kicker .km")?.textContent ?? "",
    enter: document.querySelector(".play .pl")?.textContent ?? "",
    row: [...document.querySelectorAll<HTMLElement>(".maps .mp")].map((b) => `${b.dataset.id}${b.classList.contains("on") ? "*" : ""}`),
    rowShown: !document.querySelector<HTMLElement>(".maps")!.hidden,
    board: document.querySelector(".board .bh span")?.textContent ?? "",
  }),
  /** Offline worker only: start a map event in 1 s (the 1 s warning first). */
  devEvent: (kind: MapEventKind) => transport.send({ t: "dev", cmd: "event", kind }),
  /** Would the local player's collision stop them inside door i? (client grid, same data the prediction uses) */
  doorBlocks: (i: number) => {
    const b = map.doors[i]!.box;
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    return grid.anyOverlap({ minX: cx - 0.1, minY: 0.5 + b.minY, minZ: cz - 0.1, maxX: cx + 0.1, maxY: 1 + b.minY, maxZ: cz + 0.1 });
  },
  doorCenter: (i: number) => {
    const b = map.doors[i]!.box;
    return { x: (b.minX + b.maxX) / 2, y: b.minY, z: (b.minZ + b.maxZ) / 2, name: map.doors[i]!.name, thinX: b.maxX - b.minX < b.maxZ - b.minZ };
  },
  terminalPos: () => (match ? map.terminals[match.terminal] : null),
  playAgain: () => (document.querySelector(".results .again") as HTMLButtonElement | null)?.click(),
  net: () => ({
    kind: transport.kind,
    status: transport.status,
    disconnected,
    reconnects: socket ? socket.reconnects : 0,
    resumes,
    room: roomCode,
    roomPrivate,
    bytesIn: socket ? socket.bytesIn : 0,
    messagesIn: socket ? socket.messagesIn : 0,
    myId,
    othersPrivate,
    correction: me?.lastCorrection ?? 0,
    pending: me?.pendingCount ?? 0,
    // B7c
    ping: pingMs,
    pongs,
    pingShown: !document.querySelector<HTMLElement>(".ping")!.hidden ? document.querySelector(".ping")!.textContent : "",
    interpMs,
    lag: lagged ? lagSim : null,
    framesDrawn: operatives.framesDrawn,
    framesHeld: operatives.framesHeld,
    ...((t: number) => ({ t, drawn: operatives.drawn(t) }))(performance.now()),
  }),
  audio: () => ({ ctx: sfx.state, ...sfx.stats, soundEvents, ringPings, lastRingAngle, ringVisible: hud.ringCount, samples: sfx.sampleStats }),
  /** B16e/B16f: the gun packs: which guns are animated, clips played per gun, flash images in use, magazines dropped and lying about. */
  operators: () => ({ showcase: showcase.shown, showcaseLook: showcase.look, rigs: operatives.rigs(), files: OPERATOR_FILES.map((f) => [f, modelStats.loaded.includes(f)]), characters: CHARACTER_FILES.map((f) => [f, modelStats.requested.includes(f), modelStats.loaded.includes(f)]) }),
  guns: () => ({
    animated: (Object.keys(WEAPONS) as WeaponId[]).filter((id) => viewmodel.animated(id)),
    clips: JSON.parse(JSON.stringify(viewmodel.clipsPlayed)) as Record<string, Record<string, number>>,
    flashImages: viewmodel.flashImages, magsDropped: magDrops.dropped, magsLying: magDrops.count,
    arms: viewmodel.armsInfo(), // B16h
    /** Start (true) or read and stop (false) the viewmodel's per-frame trace. */
    trace: (on: boolean) => {
      const t = viewmodel.trace;
      viewmodel.trace = on ? [] : null;
      return t;
    },
  }),
  slides: () => structuredClone(slideLog.done),
  camera: () => ({ x: camera.position.x, y: camera.position.y, z: camera.position.z, yaw: camera.rotation.y, pitch: camera.rotation.x, roll: camera.rotation.z, fov: camera.fov }),
  perf: () => ({ fps: fpsAvg, drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
  peek: (x: number, y: number, z: number, yaw: number, pitch = 0) => {
    peek = { x, y, z, yaw, pitch };
  },
  setLook: (yaw: number, pitch: number) => {
    input.yaw = yaw;
    input.pitch = pitch;
  },
};
