import { BOT_STYLES, SQUADS, SQUAD_SIZE, type BotLevel } from "../constants.js";
import type { SimPlayer, World } from "./world.js";

/** Placeholder bot names (original, not from any game). The World adds the `[BOT]` tag. */
export const BOT_NAMES = ["Kestrel", "Moth", "Rook", "Vane", "Sable", "Quill", "Ember", "Flint"];

/**
 * Add one bot to a squad (B7a: shared by the offline worker and the server). It takes the first name nobody is
 * using, and the personalities go round in order so every style plays.
 */
export function addRosterBot(world: World, squad: number, level: BotLevel): SimPlayer {
  const used = new Set([...world.players.values()].filter((p) => p.isBot).map((p) => p.name));
  const bots = [...world.players.values()].filter((p) => p.isBot).length;
  const name = BOT_NAMES.find((n) => !used.has(`[BOT] ${n}`)) ?? `Unit ${bots + 1}`;
  return world.addBot(name, squad, level, BOT_STYLES[bots % BOT_STYLES.length]);
}

/** Fill every squad up to SQUAD_SIZE with bots, squad by squad. */
export function fillWithBots(world: World, level: BotLevel): void {
  for (let squad = 0; squad < SQUADS; squad++) {
    const have = [...world.players.values()].filter((p) => p.squad === squad).length;
    for (let k = have; k < SQUAD_SIZE; k++) addRosterBot(world, squad, level);
  }
}

/** Display names for humans: printable, at most 16 characters, and never posing as a bot. */
export function cleanName(raw: unknown): string {
  const s = (typeof raw === "string" ? raw : "").replace(/[\u0000-\u001f\u007f-\u009f]/g, "").replace(/\[\s*bot\s*\]/gi, "").trim().slice(0, 16);
  return s || "Operative";
}
