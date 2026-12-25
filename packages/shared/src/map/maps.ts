import { BLACKSITE } from "./blacksite.js";
import { DEAD_CITY } from "./deadcity.js";
import type { GameMap } from "./types.js";

/** B14a: the maps a match can be played on, by id (URL ?map=, the menu's pick, the join message). */
export type MapId = "blacksite" | "deadcity";
export const MAP_IDS: readonly MapId[] = ["blacksite", "deadcity"];
export const MAPS: Record<MapId, GameMap> = { blacksite: BLACKSITE, deadcity: DEAD_CITY };

export function cleanMapId(v: unknown): MapId {
  return MAP_IDS.find((m) => m === v) ?? "blacksite";
}

/** B14c: the map after this one in the quick-play rotation (every match in a public room moves one on). */
export function nextMapId(id: MapId): MapId {
  return MAP_IDS[(MAP_IDS.indexOf(id) + 1) % MAP_IDS.length]!;
}
