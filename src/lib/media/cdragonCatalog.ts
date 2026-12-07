/**
 * Client-side Community Dragon catalog for the Media Library and AssetPickerDialog.
 *
 * No backend storage or proxy endpoints are needed: artwork loads straight from Community Dragon's
 * CDN (`cdn.communitydragon.org/latest` and `raw.communitydragon.org/latest`). Manifest fetches are
 * memoized for the page lifetime and only run when the user opens a tab that needs them.
 */

import { loadChampions, type ChampionInfo } from "../championData";
import { CDN_BASE, CDRAGON_BASE, CDRAGON_STATIC_BASE, assetUrl } from "../riot/cdragon";

export type { ChampionInfo };

export interface ChampionArtVariant {
  key: "square" | "centered" | "splash" | "portrait" | "tile";
  label: string;
  url: string;
  suggestedWidth: number | null;
}

export function championArtVariants(championId: number): ChampionArtVariant[] {
  return [
    {
      key: "square",
      label: "Square icon",
      url: `${CDN_BASE}/champion/${championId}/square`,
      suggestedWidth: 28,
    },
    {
      key: "centered",
      label: "Centered splash",
      url: `${CDN_BASE}/champion/${championId}/splash-art/centered`,
      suggestedWidth: null,
    },
    {
      key: "splash",
      label: "Full splash",
      url: `${CDN_BASE}/champion/${championId}/splash-art`,
      suggestedWidth: null,
    },
    {
      key: "portrait",
      label: "Loading portrait",
      url: `${CDN_BASE}/champion/${championId}/portrait`,
      suggestedWidth: 128,
    },
    {
      key: "tile",
      label: "Tile",
      url: `${CDN_BASE}/champion/${championId}/tile`,
      suggestedWidth: 48,
    },
  ];
}

export interface CatalogChampionAbility {
  key: "P" | "Q" | "W" | "E" | "R";
  name: string;
  url: string;
}

interface RawChampionDetail {
  passive?: { name?: string; abilityIconPath?: string };
  spells?: { spellKey?: string; name?: string; abilityIconPath?: string }[];
}

const kitCache = new Map<number, Promise<CatalogChampionAbility[]>>();

/** Loads Passive plus Q/W/E/R ability icons for one champion from `v1/champions/{id}.json`. */
export function loadChampionKit(championId: number): Promise<CatalogChampionAbility[]> {
  const existing = kitCache.get(championId);
  if (existing) return existing;

  const promise = (async () => {
    const res = await fetch(`${CDRAGON_BASE}/v1/champions/${championId}.json`);
    if (!res.ok) throw new Error(`Community Dragon ${res.status}`);
    const body = (await res.json()) as RawChampionDetail;

    const passiveUrl =
      assetUrl(body.passive?.abilityIconPath) ??
      `${CDN_BASE}/champion/${championId}/ability-icon/p`;
    const passive: CatalogChampionAbility = {
      key: "P",
      name: typeof body.passive?.name === "string" && body.passive.name ? body.passive.name : "Passive",
      url: passiveUrl,
    };

    const spells = Array.isArray(body.spells) ? body.spells : [];
    const activeKeys = ["Q", "W", "E", "R"] as const;
    const actives: CatalogChampionAbility[] = activeKeys.map((key, index) => {
      const spell = spells.find(s => s?.spellKey?.toUpperCase() === key) ?? spells[index];
      return {
        key,
        name: typeof spell?.name === "string" && spell.name ? spell.name : key,
        url: `${CDN_BASE}/champion/${championId}/ability-icon/${key.toLowerCase()}`,
      };
    });

    return [passive, ...actives];
  })();

  kitCache.set(championId, promise);
  promise.catch(() => {
    kitCache.delete(championId);
  });
  return promise;
}

export async function loadCatalogChampions(): Promise<readonly ChampionInfo[]> {
  const lookup = await loadChampions();
  return lookup.all();
}

// ---------------------------------------------------------------------- items

export interface CatalogItem {
  id: number;
  name: string;
  url: string;
  price: number;
  standardSr: boolean;
}

interface RawItem {
  id?: number;
  name?: string;
  iconPath?: string;
  inStore?: boolean;
  priceTotal?: number;
  categories?: string[];
  requiredChampion?: string;
  requiredAlly?: string;
}

let itemsPending: Promise<readonly CatalogItem[]> | null = null;

/**
 * Loads `v1/items.json`, marking active Summoner's Rift items (`standardSr: true`) deduplicated by
 * icon and name so Arena, Swarm, Ornn, and placeholder variants stay behind the "Show all" toggle.
 */
export function loadCatalogItems(): Promise<readonly CatalogItem[]> {
  if (itemsPending) return itemsPending;

  itemsPending = (async () => {
    const res = await fetch(`${CDRAGON_BASE}/v1/items.json`);
    if (!res.ok) throw new Error(`Community Dragon ${res.status}`);
    const body: unknown = await res.json();
    const rawList = Array.isArray(body) ? (body as RawItem[]) : [];

    const seenStandard = new Set<string>();
    const out: CatalogItem[] = [];

    for (const raw of rawList) {
      if (!raw || typeof raw.id !== "number" || !Number.isFinite(raw.id) || raw.id <= 0) continue;
      const name = typeof raw.name === "string" ? raw.name.trim() : "";
      if (!name || name.startsWith("<") || name.includes("Placeholder")) continue;
      const url = assetUrl(raw.iconPath);
      if (!url) continue;

      const isStandardCandidate =
        raw.id < 10_000 &&
        raw.inStore !== false &&
        !raw.requiredChampion &&
        !raw.requiredAlly;

      let standardSr = false;
      if (isStandardCandidate) {
        const dedupeKey = `${name.toLowerCase()}|${url}`;
        if (!seenStandard.has(dedupeKey)) {
          seenStandard.add(dedupeKey);
          standardSr = true;
        }
      }

      out.push({
        id: raw.id,
        name,
        url,
        price: typeof raw.priceTotal === "number" ? raw.priceTotal : 0,
        standardSr,
      });
    }

    out.sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
    return out;
  })();

  itemsPending.catch(() => {
    itemsPending = null;
  });
  return itemsPending;
}

// ---------------------------------------------------------------------- runes

export interface CatalogRuneEntry {
  id: number;
  name: string;
  url: string;
  kind: "style" | "perk";
}

export interface CatalogRuneGroup {
  id: number;
  name: string;
  icon: string | null;
  entries: CatalogRuneEntry[];
}

interface RawPerk {
  id?: number;
  name?: string;
  iconPath?: string;
}

interface RawStyle {
  id?: number;
  name?: string;
  iconPath?: string;
  slots?: { type?: string; perks?: number[] }[];
}

let runesPending: Promise<readonly CatalogRuneGroup[]> | null = null;

/** Groups runes by Style Tree (Precision, Domination, Sorcery, Resolve, Inspiration) plus Stat Shards. */
export function loadCatalogRunes(): Promise<readonly CatalogRuneGroup[]> {
  if (runesPending) return runesPending;

  runesPending = (async () => {
    const [perksRes, stylesRes] = await Promise.all([
      fetch(`${CDRAGON_BASE}/v1/perks.json`),
      fetch(`${CDRAGON_BASE}/v1/perkstyles.json`),
    ]);
    if (!perksRes.ok) throw new Error(`Community Dragon ${perksRes.status}`);
    if (!stylesRes.ok) throw new Error(`Community Dragon ${stylesRes.status}`);

    const perksRaw: unknown = await perksRes.json();
    const stylesBody: unknown = await stylesRes.json();
    const perks = Array.isArray(perksRaw) ? (perksRaw as RawPerk[]) : [];
    const stylesRaw = (stylesBody as { styles?: unknown })?.styles;
    const styles = Array.isArray(stylesRaw) ? (stylesRaw as RawStyle[]) : [];

    const perkMap = new Map<number, CatalogRuneEntry>();
    for (const p of perks) {
      if (!p || typeof p.id !== "number" || p.id <= 0) continue;
      const name = typeof p.name === "string" ? p.name.trim() : "";
      const url = assetUrl(p.iconPath);
      if (!name || !url) continue;
      perkMap.set(p.id, { id: p.id, name, url, kind: "perk" });
    }

    const assignedPerks = new Set<number>();
    const groups: CatalogRuneGroup[] = [];

    for (const style of styles) {
      if (!style || typeof style.id !== "number" || style.id <= 0) continue;
      const name = typeof style.name === "string" ? style.name.trim() : "";
      if (!name) continue;
      const styleIcon = assetUrl(style.iconPath);
      const entries: CatalogRuneEntry[] = [];
      if (styleIcon) {
        entries.push({ id: style.id, name: `${name} Tree`, url: styleIcon, kind: "style" });
      }
      const slots = Array.isArray(style.slots) ? style.slots : [];
      for (const slot of slots) {
        const ids = Array.isArray(slot.perks) ? slot.perks : [];
        for (const perkId of ids) {
          if (assignedPerks.has(perkId)) continue;
          const perk = perkMap.get(perkId);
          if (perk) {
            assignedPerks.add(perkId);
            entries.push(perk);
          }
        }
      }
      if (entries.length > 0) {
        groups.push({ id: style.id, name, icon: styleIcon, entries });
      }
    }

    const shards: CatalogRuneEntry[] = [];
    for (const [id, perk] of perkMap) {
      if (id >= 5000 && id < 5100 && !assignedPerks.has(id)) {
        shards.push(perk);
      }
    }
    if (shards.length > 0) {
      shards.sort((a, b) => a.id - b.id);
      groups.push({ id: 5000, name: "Stat Shards", icon: null, entries: shards });
    }

    return groups;
  })();

  runesPending.catch(() => {
    runesPending = null;
  });
  return runesPending;
}

// ------------------------------------------------------------ summoner spells

export interface CatalogSpell {
  id: number;
  name: string;
  url: string;
  standardSr: boolean;
}

interface RawSpell {
  id?: number;
  name?: string;
  iconPath?: string;
  gameModes?: string[];
}

const STANDARD_SR_SPELL_IDS = new Set([1, 3, 4, 6, 7, 11, 12, 14, 21]);

let spellsPending: Promise<readonly CatalogSpell[]> | null = null;

export function loadCatalogSpells(): Promise<readonly CatalogSpell[]> {
  if (spellsPending) return spellsPending;

  spellsPending = (async () => {
    const res = await fetch(`${CDRAGON_BASE}/v1/summoner-spells.json`);
    if (!res.ok) throw new Error(`Community Dragon ${res.status}`);
    const body: unknown = await res.json();
    const rawList = Array.isArray(body) ? (body as RawSpell[]) : [];

    const out: CatalogSpell[] = [];
    for (const raw of rawList) {
      if (!raw || typeof raw.id !== "number" || raw.id <= 0) continue;
      const name = typeof raw.name === "string" ? raw.name.trim() : "";
      const url = assetUrl(raw.iconPath);
      if (!name || !url) continue;

      const modes = Array.isArray(raw.gameModes) ? raw.gameModes : [];
      const standardSr =
        STANDARD_SR_SPELL_IDS.has(raw.id) &&
        (modes.length === 0 || modes.includes("CLASSIC"));

      out.push({ id: raw.id, name, url, standardSr });
    }
    out.sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
    return out;
  })();

  spellsPending.catch(() => {
    spellsPending = null;
  });
  return spellsPending;
}

// ---------------------------------------------------------- positions & ranks

export interface StaticGameAsset {
  key: string;
  name: string;
  url: string;
}

export const POSITION_ASSETS: readonly StaticGameAsset[] = [
  { key: "top", name: "Top", url: `${CDRAGON_STATIC_BASE}/svg/position-top.svg` },
  { key: "jungle", name: "Jungle", url: `${CDRAGON_STATIC_BASE}/svg/position-jungle.svg` },
  { key: "middle", name: "Mid", url: `${CDRAGON_STATIC_BASE}/svg/position-middle.svg` },
  { key: "bottom", name: "Bot", url: `${CDRAGON_STATIC_BASE}/svg/position-bottom.svg` },
  { key: "utility", name: "Support", url: `${CDRAGON_STATIC_BASE}/svg/position-utility.svg` },
];

export const RANK_CREST_ASSETS: readonly StaticGameAsset[] = [
  "iron",
  "bronze",
  "silver",
  "gold",
  "platinum",
  "emerald",
  "diamond",
  "master",
  "grandmaster",
  "challenger",
].map(tier => ({
  key: tier,
  name: tier.charAt(0).toUpperCase() + tier.slice(1),
  url: `${CDRAGON_STATIC_BASE}/images/ranked-mini-crests/${tier}.svg`,
}));
