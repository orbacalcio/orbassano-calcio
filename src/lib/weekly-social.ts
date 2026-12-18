import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { getRomeDateParts } from "@/lib/date";
import {
  loadWeeklyMatches,
  nearestWeekEntries,
  type BoardEntry,
} from "@/lib/weekly-matches";

/**
 * Dati e asset condivisi dalle grafiche social settimanali generate dal
 * sito: story (/calendario/story, 1080x1920) e post feed
 * (/calendario/post, 1080x1350). Stessa selezione e stessi testi, così
 * story e post della stessa settimana dicono sempre la stessa cosa.
 *
 * Formato teaser (richiesta 2026-12-12): niente elenco partite, solo
 * quante squadre giocano e quali categorie; contro chi, a che ora e
 * dove lo dice il sito.
 */

export const SOCIAL_COLORS = {
  surface0: "#0a1428",
  surface1: "#0f1d38",
  blue: "#213f8c",
  red: "#e91f22",
  gold: "#dfb16c",
  white: "#f5f7fa",
  inkMid: "#a8b5cc",
  border: "rgba(223,177,108,0.55)",
} as const;

/** Logo ufficiale 812x1000: altezza → larghezza in proporzione. */
export function logoWidth(height: number): number {
  return Math.round((height * 812) / 1000);
}

const DAYS_LONG = ["Domenica", "Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato"];
const MONTHS_LONG = [
  "gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno",
  "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre",
];
const DAY_MS = 24 * 60 * 60 * 1000;

/** Utc-midnight del giorno italiano (per confronti fra giorni). */
function romeDayStamp(iso: string): number {
  const { year, month, day } = getRomeDateParts(iso);
  return Date.UTC(year, month, day);
}

/**
 * Eyebrow con l'intervallo: "Weekend 12–13 dicembre" se tutte le
 * partite stanno in un sabato+domenica, "Dal 15 al 20 dicembre" se in
 * 7 giorni, altrimenti "Le prossime partite".
 */
export function rangeLabel(entries: BoardEntry[]): string {
  const dated = entries.filter((e) => !e.match.isDateTbd).map((e) => e.match.date);
  if (dated.length === 0) return "Le prossime partite";
  const stamps = dated.map(romeDayStamp);
  const min = Math.min(...stamps);
  const max = Math.max(...stamps);
  if (max - min > 6 * DAY_MS) return "Le prossime partite";
  const a = new Date(min);
  const b = new Date(max);
  const monthA = MONTHS_LONG[a.getUTCMonth()] ?? "";
  const monthB = MONTHS_LONG[b.getUTCMonth()] ?? "";
  if (min === max) return `${DAYS_LONG[a.getUTCDay()] ?? ""} ${a.getUTCDate()} ${monthA}`;
  const span =
    monthA === monthB
      ? `${a.getUTCDate()}–${b.getUTCDate()} ${monthB}`
      : `${a.getUTCDate()} ${monthA} – ${b.getUTCDate()} ${monthB}`;
  const allWeekend = dated.every((iso) => {
    const wd = getRomeDateParts(iso).weekday;
    return wd === 0 || wd === 6;
  });
  if (allWeekend && max - min <= DAY_MS) return `Weekend ${span}`;
  return monthA === monthB
    ? `Dal ${a.getUTCDate()} al ${b.getUTCDate()} ${monthB}`
    : `Dal ${a.getUTCDate()} ${monthA} al ${b.getUTCDate()} ${monthB}`;
}

/** Categorie in campo, nell'ordine squadre; "×2" se giocano due volte. */
function categoryChips(entries: BoardEntry[]): string[] {
  const counts = new Map<string, number>();
  for (const e of entries) counts.set(e.team.label, (counts.get(e.team.label) ?? 0) + 1);
  return [...counts].map(([label, n]) => (n > 1 ? `${label} ×${n}` : label));
}

export type WeeklySocialData = {
  /** Partite della settimana più vicina (vedi nearestWeekEntries). */
  total: number;
  /** Squadre in campo: una squadra con due gare conta una volta sola
   *  (richiesta 2026-12-12). */
  teamsInCampo: number;
  chips: string[];
  range: string;
};

export async function loadWeeklySocialData(): Promise<WeeklySocialData> {
  const { entries: all } = await loadWeeklyMatches();
  // Solo la settimana più vicina: niente squadre che giocano dopo la sosta.
  const entries = nearestWeekEntries(all);
  return {
    total: entries.length,
    teamsInCampo: new Set(entries.map((e) => e.team.slug)).size,
    chips: categoryChips(entries),
    range: rangeLabel(entries),
  };
}

export type SocialAssets = {
  fonts: {
    name: string;
    data: Buffer;
    weight: 700 | 800 | 900;
    style: "normal";
  }[];
  logoSrc: string;
};

/** Font Big Shoulders (700/800/900) e logo in data URI per satori. */
export async function loadSocialAssets(): Promise<SocialAssets> {
  const [black, extraBold, bold, logo] = await Promise.all([
    readFile(join(process.cwd(), "font", "static", "BigShoulders-Black.ttf")),
    readFile(join(process.cwd(), "font", "static", "BigShoulders-ExtraBold.ttf")),
    readFile(join(process.cwd(), "font", "static", "BigShoulders-Bold.ttf")),
    readFile(join(process.cwd(), "public", "Logo_Orbassano_2K.png")),
  ]);
  return {
    fonts: [
      { name: "Big Shoulders", data: bold, weight: 700, style: "normal" },
      { name: "Big Shoulders", data: extraBold, weight: 800, style: "normal" },
      { name: "Big Shoulders", data: black, weight: 900, style: "normal" },
    ],
    logoSrc: `data:image/png;base64,${logo.toString("base64")}`,
  };
}
