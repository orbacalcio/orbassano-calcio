import "server-only";
import { getRomeDateParts } from "@/lib/date";
import {
  fetchTeamsList,
  fetchUpcomingMatchesByTeamSlugs,
  type TeamSummary,
  type YouthNextMatch,
} from "@/sanity/fetchers";

/**
 * "Le prossime partite" della settimana: logica condivisa fra il blocco
 * in testa a /calendario (UpcomingMatchesBoard) e l'immagine story
 * social /calendario/story. Stessa selezione = la story e la pagina a
 * cui porta il link mostrano sempre le stesse partite.
 */

export type BoardTeam = { slug: string; label: string };

export type BoardEntry = {
  team: BoardTeam;
  match: YouthNextMatch;
};

/** Rigenerazione (secondi) di pagina e story: la finestra temporale
 *  scorre anche senza modifiche ai documenti match. */
export const WEEKLY_MATCHES_REVALIDATE = 1800;

// Una partita resta visibile fino a 3 ore dopo il fischio d'inizio (il
// link condiviso sui social non deve "perderla" mentre si gioca).
const KEEP_AFTER_KICKOFF_MS = 3 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

// Categorie con partite ufficiali (Scuola Calcio esclusa).
const MATCH_CATEGORIES = new Set(["Prima Squadra", "Juniores", "Settore Giovanile"]);

/**
 * Label "media" da docs/TERMINOLOGY.md: "Allievi U17", "Juniores U19",
 * "Prima Squadra". Il nome CMS della Juniores e' solo "Under 19".
 */
function boardLabel(team: TeamSummary): string {
  const compact = team.name.replace(/Under\s+(\d+)/i, "U$1");
  if (team.category === "Juniores" && !/juniores/i.test(compact)) {
    return `Juniores ${compact}`;
  }
  return compact;
}

/**
 * Inizio della finestra, arrotondato all'ora: chiave di cache stabile
 * per la fetch Sanity (un ISO al millisecondo la invaliderebbe sempre).
 */
function upcomingWindowStartIso(): string {
  const fromMs =
    Math.floor((Date.now() - KEEP_AFTER_KICKOFF_MS) / HOUR_MS) * HOUR_MS;
  return new Date(fromMs).toISOString();
}

/**
 * Chiave settimana (lunedi' della settimana, fuso Europe/Rome) di un
 * istante ISO. Due partite con la stessa chiave cadono nella stessa
 * settimana lun-dom.
 */
function romeWeekKey(iso: string): string {
  const { year, month, day, weekday } = getRomeDateParts(iso);
  const daysFromMonday = (weekday + 6) % 7;
  const monday = new Date(Date.UTC(year, month, day) - daysFromMonday * DAY_MS);
  return monday.toISOString().slice(0, 10);
}

/**
 * Per ogni squadra (nell'ordine passato) prende la prossima partita in
 * programma e, se nella stessa settimana ce ne sono altre (turno
 * infrasettimanale, recupero), le aggiunge tutte: le doppie vanno
 * elencate. Le partite con data TBD non contano come "stessa
 * settimana" (la data e' un segnaposto). Squadre senza partite in
 * programma restano fuori.
 */
export function selectWeeklyEntries(
  teams: BoardTeam[],
  matches: YouthNextMatch[],
): BoardEntry[] {
  const entries: BoardEntry[] = [];
  for (const team of teams) {
    const teamMatches = matches.filter((m) => m.teamSlug === team.slug);
    const first = teamMatches[0];
    if (!first) continue;
    entries.push({ team, match: first });
    if (first.isDateTbd) continue;
    const week = romeWeekKey(first.date);
    for (const m of teamMatches.slice(1)) {
      if (m.isDateTbd) continue;
      if (romeWeekKey(m.date) !== week) break;
      entries.push({ team, match: m });
    }
  }
  return entries;
}

/**
 * Solo le partite della settimana (lun-dom, Europe/Rome) più vicina.
 * Serve alla story social: il blocco di /calendario mostra la prossima
 * partita di OGNI squadra, anche se cade dopo la sosta (es. 19-20/12
 * con U17/U16/U15 già a gennaio), mentre la story deve contare solo chi
 * scende in campo questa settimana. Le partite con data TBD restano
 * fuori; se nessuna partita ha una data certa si torna l'elenco intero.
 */
export function nearestWeekEntries(entries: BoardEntry[]): BoardEntry[] {
  const dated = entries.filter((e) => !e.match.isDateTbd);
  if (dated.length === 0) return entries;
  const weeks = dated.map((e) => romeWeekKey(e.match.date)).sort();
  const nearest = weeks[0];
  return dated.filter((e) => romeWeekKey(e.match.date) === nearest);
}

/**
 * Carica squadre attive (ordinate per team.order: Prima Squadra,
 * Juniores, U17 ... U14) e partite in programma, e applica la
 * selezione settimanale. Ritorna anche la lista squadre per i consumer
 * che ne hanno bisogno (card categorie di /calendario).
 */
export async function loadWeeklyMatches(): Promise<{
  teams: TeamSummary[];
  entries: BoardEntry[];
}> {
  const teams = await fetchTeamsList();
  const boardTeams: BoardTeam[] = teams
    .filter((t) => MATCH_CATEGORIES.has(t.category))
    .map((t) => ({ slug: t.slug, label: boardLabel(t) }));
  const upcoming = await fetchUpcomingMatchesByTeamSlugs(
    boardTeams.map((t) => t.slug),
    upcomingWindowStartIso(),
    WEEKLY_MATCHES_REVALIDATE,
  );
  return { teams, entries: selectWeeklyEntries(boardTeams, upcoming) };
}
