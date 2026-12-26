import { BOT_STYLES, TEAMS, TEAM_MAX, type BotLevel, type WeaponId } from "../constants.js";
import type { SimPlayer, World } from "./world.js";

/** Placeholder bot names (original, not from any game). The World adds the `[BOT]` tag. */
export const BOT_NAMES = ["Kestrel", "Moth", "Rook", "Vane", "Sable", "Quill"];

/**
 * Add one bot to a team (B7a: shared by the offline worker and the server). It takes the first name nobody is
 * using, and the personalities go round in order so every style plays.
 */
export function addRosterBot(world: World, squad: number, level: BotLevel): SimPlayer {
  const { name, style } = nextBot(world);
  return world.addBot(name, squad, level, style);
}

/** B8b: a bot takes over a leaver's operative where it is (World.handToBot), with the next roster name. */
export function handToRosterBot(world: World, id: number, level: BotLevel): SimPlayer | null {
  const { name, style } = nextBot(world);
  return world.handToBot(id, name, level, style);
}

function nextBot(world: World): { name: string; style: (typeof BOT_STYLES)[number] } {
  const used = new Set([...world.players.values()].filter((p) => p.isBot).map((p) => p.name));
  const bots = [...world.players.values()].filter((p) => p.isBot).length;
  const name = BOT_NAMES.find((n) => !used.has(`[BOT] ${n}`)) ?? `Unit ${bots + 1}`;
  return { name, style: BOT_STYLES[bots % BOT_STYLES.length]! };
}

/** Fill both teams up to `size` (default TEAM_MAX: 3v3) with bots, team by team. */
export function fillWithBots(world: World, level: BotLevel, size: number = TEAM_MAX): void {
  for (let team = 0; team < TEAMS; team++) {
    const have = [...world.players.values()].filter((p) => p.squad === team).length;
    for (let k = have; k < size; k++) addRosterBot(world, team, level);
  }
}

/**
 * Seat a human in a team (B8b rule, shared by the server and, B9a, the offline worker): a [BOT] there makes
 * room, a dead one first. The human starts at the team's spawn, protected, like any new operative.
 */
export function seatHuman(world: World, name: string, squad: number, primary: WeaponId = "carbine"): SimPlayer {
  const bots = [...world.players.values()].filter((p) => p.isBot && p.squad === squad);
  const bot = bots.sort((a, b) => Number(a.alive) - Number(b.alive))[0];
  if (bot) world.removePlayer(bot.id);
  return world.addPlayer(name, squad, false, primary);
}

/** Display names for humans: printable, at most 16 characters, and never posing as a bot. */
export function cleanName(raw: unknown): string {
  const s = (typeof raw === "string" ? raw : "").replace(/[\u0000-\u001f\u007f-\u009f]/g, "").replace(/\[\s*bot\s*\]/gi, "").trim().slice(0, 16);
  return s || "Operative";
}
