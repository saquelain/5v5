import { HEAR_MARGIN, PLAYER, type CharacterId } from "../constants.js";
import { soundRadius } from "../sim/sound.js";
import type { SimEvent, SoundEvent, World } from "../sim/world.js";
import { BODY_ANG, BODY_KEY_BASE, BODY_POS, chIndex, snapMatch, snapPhantom, snapPlayer, type BodySnap, type RosterEntry, type ServerMsg } from "./protocol.js";

export type SnapshotMsg = Extract<ServerMsg, { t: "snapshot" }>;

/**
 * What one viewer's client already has (B7b), kept from snapshot to snapshot:
 * - anonymous body keys, so the client can follow a body. Keys are random, so they say nothing about player or
 *   phantom ids. When an enemy's phantom appears, the owner gets a NEW key too: two fresh keys at once, and
 *   nothing says which one is real.
 * - the roster and match stats last sent: they go out again only when they change (the slow lane).
 * Not part of the sim (it may use Math.random): the server keeps one per member, the worker one per match.
 * A new match or connection = a new ViewState (the client then gets everything again).
 */
export class ViewState {
  roster = "";
  stats = "";
  private readonly keys = new Map<string, number>();
  private readonly used = new Set<number>();
  constructor(private readonly rng: () => number = Math.random) {}

  key(src: string): number {
    let k = this.keys.get(src);
    if (k === undefined) {
      do k = BODY_KEY_BASE + Math.floor(this.rng() * BODY_KEY_BASE);
      while (this.used.has(k));
      this.keys.set(src, k);
      this.used.add(k);
    }
    return k;
  }

  has(src: string): boolean {
    return this.keys.has(src);
  }

  forget(src: string): void {
    const k = this.keys.get(src);
    if (k === undefined) return;
    this.keys.delete(src);
    this.used.delete(k);
  }

  /** Drop the keys of bodies that are gone. */
  keep(live: ReadonlySet<string>): void {
    for (const src of [...this.keys.keys()]) if (!live.has(src)) this.forget(src);
  }

  /** The key a source has now, if any (for events that point at a body). */
  peek(src: string): number | undefined {
    return this.keys.get(src);
  }
}

/**
 * What one viewer may see of an event (B7a, B7b): null = not for them. Scan Pulse and its marks go to their
 * owner only. Ids that would tie an ENEMY (or an enemy phantom) to a body become -1, so events can't be used
 * to tell a phantom from its owner: a phantom's replayed sounds and fake tracers carry its owner's id in the
 * sim. Kill and core events keep their ids (the killfeed shows them anyway). A scan mark on an enemy phantom
 * points at its body key, so the scanner's mark can follow it.
 * Sounds beyond hearing range are dropped in snapshotFor (B8b), where positions are known.
 */
export function eventFor(e: SimEvent, viewer: number, squadOf: (id: number) => number, keys: ViewState): SimEvent | null {
  const mySquad = squadOf(viewer);
  const friend = (id: number): number => (id > 0 && squadOf(id) === mySquad ? id : -1);
  switch (e.e) {
    case "scan":
      return e.owner === viewer ? e : null;
    case "scanMark":
      if (e.owner !== viewer) return null;
      if (e.kind === "phantom") {
        const k = keys.peek(`ph:${e.id}`);
        return { ...e, id: k ?? e.id }; // an own-squad phantom keeps its id (no key)
      }
      return { ...e, id: -1 };
    case "sound":
      return e.owner === viewer ? e : { ...e, owner: -1 };
    case "shot":
      return e.shooter === viewer ? e : { ...e, shooter: -1 };
    case "hit":
      return { ...e, shooter: friend(e.shooter), target: e.kind === "dummy" ? e.target : friend(e.target) };
    case "ripple":
      return { ...e, shooter: friend(e.shooter), phantom: -1 };
    case "alarmPing":
      return e.id === viewer ? e : { ...e, id: -1 };
    default:
      return e;
  }
}

/**
 * The snapshot one viewer gets (B7a, B7b): every player's public part, positions of the viewer's squad,
 * enemies and enemy phantoms as one anonymous `bodies` list, own-squad phantoms, the viewer's private part,
 * and only the events meant for them. The offline worker and the server both build snapshots here, so they
 * can't drift. `events` = this tick's drained events (drain once, then build one snapshot per viewer).
 * It references live sim state: encode / postMessage it before the next step.
 */
/**
 * Where a viewer listens from (B8b): their own head, and while they are dead also every living squadmate's
 * (the death screen spectates one of them).
 */
function earsOf(world: World, viewer: number): { x: number; y: number; z: number }[] {
  const me = world.players.get(viewer);
  if (!me) return [];
  const at = (p: { move: { x: number; y: number; z: number } }) => ({ x: p.move.x, y: p.move.y + PLAYER.eyeStand, z: p.move.z });
  const ears = [at(me)];
  if (!me.alive) for (const p of world.players.values()) if (p !== me && p.alive && p.squad === me.squad) ears.push(at(p));
  return ears;
}

/** Whether a viewer is sent this sound (B8b): within its radius + margin of where they listen, theirs too. */
function hears(ears: { x: number; y: number; z: number }[], e: SoundEvent): boolean {
  const r = soundRadius(e) + HEAR_MARGIN;
  return ears.some((l) => Math.hypot(e.x - l.x, e.y + 1.0 - l.y, e.z - l.z) <= r); // the client's own test, with slack
}

/** A pose, quantized for the wire (B7b): cm and 1/10000 rad integers, yaw in [0, 2π). */
function quantize(k: number, squad: number, alive: boolean, m: { x: number; y: number; z: number; yaw: number; pitch: number; crouched: boolean; carrying: boolean; slide?: number; sliding?: boolean }, character: CharacterId): BodySnap {
  const TAU = Math.PI * 2;
  const yaw = ((m.yaw % TAU) + TAU) % TAU;
  return {
    k,
    squad,
    alive,
    x: Math.round(m.x * BODY_POS),
    y: Math.round(m.y * BODY_POS),
    z: Math.round(m.z * BODY_POS),
    yaw: Math.round(yaw * BODY_ANG) % Math.round(TAU * BODY_ANG),
    pitch: Math.round(m.pitch * BODY_ANG),
    crouched: m.crouched,
    carrying: m.carrying,
    sliding: m.sliding ?? (m.slide ?? 0) > 0, // B16i: a player's MoveState has `slide`, a phantom's pose `sliding`
    ch: chIndex(character),
  };
}

export function snapshotFor(world: World, viewer: number, events: readonly SimEvent[], keys: ViewState): SnapshotMsg {
  const m = world.match;
  const mySquad = world.players.get(viewer)?.squad ?? -1;
  const live = new Set<string>();
  const bodies: BodySnap[] = [];
  // a new enemy phantom re-keys its owner first: both keys are new in the same snapshot
  for (const ph of world.phantoms) if (ph.squad !== mySquad && !keys.has(`ph:${ph.id}`)) keys.forget(`p:${ph.owner}`);
  for (const p of world.players.values()) {
    if (p.squad === mySquad) continue;
    const src = `p:${p.id}`;
    live.add(src);
    bodies.push(quantize(keys.key(src), p.squad, p.alive, p.move, p.abil.character));
  }
  for (const ph of world.phantoms) {
    if (ph.squad === mySquad) continue;
    const src = `ph:${ph.id}`;
    live.add(src);
    bodies.push(quantize(keys.key(src), ph.squad, true, ph.move, ph.character));
  }
  keys.keep(live);
  bodies.sort((a, b) => a.k - b.k); // list order says nothing either
  const match = m ? snapMatch(m) : null;
  if (match) {
    for (const c of match.cores) {
      if (c.state === "carried" && (world.players.get(c.carrier)?.squad ?? -1) !== mySquad) c.x = c.y = c.z = 0;
    }
    // slow lane: stats only change on a kill, pickup, shot...; send them when they do
    const st = JSON.stringify(match.stats);
    if (st === keys.stats) delete match.stats;
    else keys.stats = st;
  }
  const rosterNow: RosterEntry[] = [...world.players.values()].map((p) => (p.style ? { id: p.id, name: p.name, isBot: p.isBot, style: p.style } : { id: p.id, name: p.name, isBot: p.isBot }));
  const rs = JSON.stringify(rosterNow);
  const roster = rs === keys.roster ? undefined : rosterNow;
  keys.roster = rs;
  const squadOf = (id: number): number => world.players.get(id)?.squad ?? -2;
  const ears = earsOf(world, viewer);
  const out: SimEvent[] = [];
  for (const e of events) {
    if (e.e === "sound" && !hears(ears, e)) continue; // B8b: a hacked client can't hear the whole map
    const v = eventFor(e, viewer, squadOf, keys);
    if (v) out.push(v);
  }
  return {
    t: "snapshot",
    tick: world.tick,
    ...(roster ? { roster } : {}),
    players: [...world.players.values()].map((p) => snapPlayer(p, m, p.id === viewer, p.squad === mySquad)),
    bodies,
    phantoms: world.phantoms.filter((ph) => ph.squad === mySquad).map(snapPhantom),
    targets: world.dummies.map((d) => ({ id: d.id, x: d.x, y: d.y, z: d.z, crouched: d.crouched, alive: d.alive, hp: d.hp })),
    match,
    events: out,
  };
}
