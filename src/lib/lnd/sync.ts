import type { SanityClient } from "@sanity/client";
import {
  LND_SOURCES,
  dedupeResults,
  describeComunicato,
  downloadPdfText,
  findComunicatoPdf,
  listComunicati,
  parseOrbassanoResults,
  seasonSlug,
  type ComunicatoRef,
  type LndResultLine,
} from "./comunicati";
import { clubMatches, isOrbassano, type ClubNames } from "./names";

/**
 * Sync risultati: comunicati ufficiali LND → partite in Sanity.
 *
 * Non crea partite: completa quelle già in calendario. Per ogni riga
 * risultato con Orbassano cerca la partita corrispondente (avversario,
 * casa/trasferta, giornata, data) e:
 * - partita senza punteggio  → scrive punteggio + stato "Terminata";
 * - punteggio uguale          → registra solo la verifica (lndSync);
 * - punteggio diverso         → NON sovrascrive, registra il dato LND
 *                               e lo segnala nel report.
 * Le partite scadute ancora senza risultato e le righe LND non
 * abbinabili finiscono nel report, mai indovinate.
 *
 * Il modulo non importa nulla di server-only: lo usano sia la route
 * cron (/api/cron/lnd-risultati) sia lo script locale
 * scripts/sync-risultati-lnd.ts, che gli passano il proprio client.
 */

const DAY_MS = 86_400_000;
/** Oltre questa età una partita senza risultato non viene più cercata. */
const MAX_LOOKBACK_DAYS = 45;
/** Finestra minima di comunicati letti, anche senza partite in sospeso. */
const MIN_LOOKBACK_DAYS = 9;
/**
 * Giorni dopo i quali il risultato "dovrebbe" essere già uscito: gara
 * della domenica → CU del giovedì (+4), sabato → +5, più un margine.
 */
const OVERDUE_DAYS = 6;
/** Tolleranza tra data in calendario e data gara indicata dal CU. */
const DATE_TOLERANCE_DAYS = 3;
const DATE_TOLERANCE_EXACT_DAYS = 1;
/** Righe non abbinate: riportate solo se il CU è dell'ultima settimana. */
const UNMATCHED_REPORT_DAYS = 7;
/** Download in parallelo verso il sito LND: basso per non martellarlo. */
const FETCH_CONCURRENCY = 3;
/** Giorno del riepilogo settimanale (0 = domenica): venerdì, dopo i CU del giovedì. */
const DIGEST_WEEKDAY = 5;

const LND_FEDERATIONS = new Set(["figc-lnd", "figc-sgs"]);

export type LndSync = {
  comunicato: string;
  pdfUrl: string;
  scoreHome: number;
  scoreAway: number;
  syncedAt: string;
};

export type SanityMatch = {
  _id: string;
  date: string;
  home: boolean | null;
  matchday: number | null;
  status: string | null;
  scoreHome: number | null;
  scoreAway: number | null;
  isOpponentTbd: boolean | null;
  team: string | null;
  competition: string | null;
  federation: string | null;
  opponentClub: (ClubNames & { shortName?: string | null }) | null;
  lndSync: LndSync | null;
};

export type MatchedLine = { match: SanityMatch; line: LndResultLine };

export type LndSyncReport = {
  ranAt: string;
  today: string;
  isDigest: boolean;
  skipped: string | null;
  applied: boolean;
  comunicatiLetti: string[];
  written: MatchedLine[];
  verified: MatchedLine[];
  mismatches: (MatchedLine & { isNew: boolean })[];
  notFound: { match: SanityMatch; reason: string }[];
  unmatched: LndResultLine[];
  ambiguous: { line: LndResultLine; reason: string }[];
  errors: string[];
};

// ------------------------------------------------------------ date utils
const ROME_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Rome",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const ROME_WEEKDAY = new Intl.DateTimeFormat("en-US", {
  timeZone: "Europe/Rome",
  weekday: "short",
});
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** YYYY-MM-DD nel fuso di Roma. */
export function romeDate(d: Date | string): string {
  return ROME_DATE.format(typeof d === "string" ? new Date(d) : d);
}

function addDays(isoDate: string, days: number): string {
  const t = Date.parse(`${isoDate}T12:00:00Z`) + days * DAY_MS;
  return new Date(t).toISOString().slice(0, 10);
}

function dayDiff(a: string, b: string): number {
  return Math.round(
    Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) /
      DAY_MS,
  );
}

export function isDigestDay(now: Date): boolean {
  return WEEKDAYS.indexOf(ROME_WEEKDAY.format(now)) === DIGEST_WEEKDAY;
}

// --------------------------------------------------------------- sanity
const MATCHES_QUERY = `*[_type == "match" && !(_id in path("drafts.**"))
  && dateTime(date) >= dateTime($from) && dateTime(date) <= dateTime($to)]{
  _id, date, home, matchday, status, scoreHome, scoreAway, isOpponentTbd,
  "team": team->name,
  "competition": competition->shortName,
  "federation": competition->federation,
  "opponentClub": opponent->club->{name, shortName},
  lndSync
} | order(date asc)`;

async function fetchMatches(
  client: SanityClient,
  now: Date,
): Promise<SanityMatch[]> {
  return client.fetch<SanityMatch[]>(MATCHES_QUERY, {
    from: new Date(now.getTime() - (MAX_LOOKBACK_DAYS + 15) * DAY_MS).toISOString(),
    to: new Date(now.getTime() + DAY_MS).toISOString(),
  });
}

function hasScore(m: SanityMatch): boolean {
  return typeof m.scoreHome === "number" && typeof m.scoreAway === "number";
}

/** Partita che ci aspettiamo di trovare nei comunicati e che non ha ancora un risultato. */
function isAwaitingResult(m: SanityMatch, today: string): boolean {
  return (
    !hasScore(m) &&
    !m.isOpponentTbd &&
    m.status !== "cancelled" &&
    m.federation !== null &&
    LND_FEDERATIONS.has(m.federation) &&
    romeDate(m.date) <= today &&
    dayDiff(romeDate(m.date), today) <= MAX_LOOKBACK_DAYS
  );
}

// ------------------------------------------------------------- matching
/** true/false se giornata confrontabile, null se manca il dato. */
function giornataConsistent(m: SanityMatch, l: LndResultLine): boolean | null {
  if (l.giornata === null || typeof m.matchday !== "number") return null;
  if (l.fase === "R") {
    // Al ritorno la numerazione LND riparte da 1 mentre in calendario
    // la giornata può essere progressiva (coppa: 3ª di ritorno = g6).
    return m.matchday === l.giornata || m.matchday > l.giornata;
  }
  return m.matchday === l.giornata;
}

function dateConsistent(m: SanityMatch, l: LndResultLine): boolean | null {
  if (!l.garaDate) return null;
  const tolerance = l.garaDateExact
    ? DATE_TOLERANCE_EXACT_DAYS
    : DATE_TOLERANCE_DAYS;
  return dayDiff(romeDate(m.date), l.garaDate) <= tolerance;
}

type Resolution =
  | { kind: "match"; match: SanityMatch }
  | { kind: "none" }
  | { kind: "ambiguous"; reason: string };

function resolveLine(l: LndResultLine, matches: SanityMatch[]): Resolution {
  const ourHome = isOrbassano(l.home);
  const opponent = ourHome ? l.away : l.home;
  const cuDate = l.comunicato.date;
  const candidates = matches.filter((m) => {
    const d = romeDate(m.date);
    return (
      !m.isOpponentTbd &&
      m.status !== "cancelled" &&
      m.home === ourHome &&
      d <= cuDate &&
      dayDiff(d, cuDate) <= MAX_LOOKBACK_DAYS + 15 &&
      clubMatches(opponent, m.opponentClub)
    );
  });
  if (!candidates.length) return { kind: "none" };

  // Accettabile = nessun indizio contrario, e almeno uno a favore.
  const scored = candidates.map((m) => ({
    m,
    g: giornataConsistent(m, l),
    d: dateConsistent(m, l),
  }));
  const acceptable = scored.filter(
    (s) => s.g !== false && (s.g === true || s.d === true),
  );
  // Ripiego: giornata incoerente ma data esatta da nota "disputata il".
  const fallback = scored.filter(
    (s) => s.g === false && s.d === true && l.garaDateExact,
  );
  const pool = acceptable.length ? acceptable : fallback;

  if (pool.length === 1 && pool[0]) return { kind: "match", match: pool[0].m };
  if (pool.length > 1) {
    const strong = pool.filter((s) => s.g === true && s.d === true);
    if (strong.length === 1 && strong[0]) {
      return { kind: "match", match: strong[0].m };
    }
    return {
      kind: "ambiguous",
      reason: `corrisponde a ${pool.length} partite in calendario (${pool
        .map((s) => `${s.m.team ?? "?"} ${romeDate(s.m.date)}`)
        .join(", ")})`,
    };
  }
  return {
    kind: "ambiguous",
    reason: `avversario trovato in calendario (${candidates
      .map((m) => `${m.team ?? "?"} g${m.matchday ?? "?"} ${romeDate(m.date)}`)
      .join(", ")}) ma giornata/data del comunicato non coincidono`,
  };
}

function sameSync(a: LndSync | null, b: LndSync): boolean {
  return (
    !!a &&
    a.scoreHome === b.scoreHome &&
    a.scoreAway === b.scoreAway &&
    a.comunicato === b.comunicato
  );
}

function toSync(l: LndResultLine, ranAt: string): LndSync {
  return {
    comunicato: describeComunicato(l.comunicato),
    pdfUrl: l.comunicato.pdfUrl,
    scoreHome: l.scoreHome ?? 0,
    scoreAway: l.scoreAway ?? 0,
    syncedAt: ranAt,
  };
}

/** Logica pura: dato calendario + righe LND, decide cosa fare. */
export function planSync(
  matches: SanityMatch[],
  lines: LndResultLine[],
  now: Date,
): Pick<
  LndSyncReport,
  "written" | "verified" | "mismatches" | "notFound" | "unmatched" | "ambiguous"
> {
  const today = romeDate(now);
  const ranAt = now.toISOString();
  const claims = new Map<string, LndResultLine[]>();
  const pendingGs = new Map<string, LndResultLine>();
  const unmatched: LndResultLine[] = [];
  const ambiguous: { line: LndResultLine; reason: string }[] = [];
  const recent = (l: LndResultLine) =>
    dayDiff(l.comunicato.date, today) < UNMATCHED_REPORT_DAYS;

  for (const l of lines) {
    const r = resolveLine(l, matches);
    if (r.kind === "match") {
      if (l.scoreHome === null) {
        pendingGs.set(r.match._id, l);
      } else {
        claims.set(r.match._id, [...(claims.get(r.match._id) ?? []), l]);
      }
    } else if (l.scoreHome !== null && recent(l)) {
      if (r.kind === "ambiguous") ambiguous.push({ line: l, reason: r.reason });
      else unmatched.push(l);
    }
  }

  const byId = new Map(matches.map((m) => [m._id, m]));
  const written: MatchedLine[] = [];
  const verified: MatchedLine[] = [];
  const mismatches: (MatchedLine & { isNew: boolean })[] = [];
  const conflicted = new Set<string>();

  for (const [id, ls] of claims) {
    const match = byId.get(id);
    if (!match) continue;
    const distinct = new Map(ls.map((l) => [`${l.scoreHome}-${l.scoreAway}`, l]));
    if (distinct.size > 1) {
      conflicted.add(id);
      for (const l of distinct.values()) {
        ambiguous.push({
          line: l,
          reason: `più risultati diversi per la stessa partita (${match.team ?? "?"} ${romeDate(match.date)}): ${[...distinct.keys()].join(" / ")}`,
        });
      }
      continue;
    }
    const line = [...distinct.values()][0];
    if (!line) continue;
    if (!hasScore(match)) {
      written.push({ match, line });
    } else if (
      match.scoreHome === line.scoreHome &&
      match.scoreAway === line.scoreAway
    ) {
      verified.push({ match, line });
    } else {
      mismatches.push({
        match,
        line,
        isNew: !sameSync(match.lndSync, toSync(line, ranAt)),
      });
    }
  }

  const writtenIds = new Set(written.map((w) => w.match._id));
  const notFound = matches
    .filter(
      (m) =>
        isAwaitingResult(m, today) &&
        m.status !== "postponed" &&
        !writtenIds.has(m._id) &&
        dayDiff(romeDate(m.date), today) >= OVERDUE_DAYS,
    )
    .map((m) => {
      const gs = pendingGs.get(m._id);
      let reason = "nessun risultato nei comunicati letti";
      if (conflicted.has(m._id)) {
        reason = "il comunicato riporta risultati diversi tra loro";
      } else if (gs) {
        reason = `gara presente ma in attesa di omologa del Giudice Sportivo (${describeComunicato(gs.comunicato)})`;
      }
      return { match: m, reason };
    });

  return { written, verified, mismatches, notFound, unmatched, ambiguous };
}

// ----------------------------------------------------------------- fetch
async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      const item = items[i];
      if (item !== undefined) out[i] = await fn(item);
    }
  });
  await Promise.all(workers);
  return out;
}

async function collectLines(
  since: string,
  now: Date,
  errors: string[],
): Promise<{ lines: LndResultLine[]; letti: string[] }> {
  const season = seasonSlug(now);
  const refs: ComunicatoRef[] = [];
  for (const source of LND_SOURCES) {
    try {
      refs.push(...(await listComunicati(source, season, since)));
    } catch (e) {
      errors.push(`Elenco comunicati ${source.label}: ${(e as Error).message}`);
    }
  }
  const letti: string[] = [];
  const perCu = await mapLimit(refs, FETCH_CONCURRENCY, async (ref) => {
    try {
      const pdf = await findComunicatoPdf(ref);
      if (!pdf) return [];
      const text = await downloadPdfText(pdf.pdfUrl);
      letti.push(describeComunicato(ref));
      return parseOrbassanoResults(text, pdf);
    } catch (e) {
      errors.push(`${describeComunicato(ref)}: ${(e as Error).message}`);
      return [];
    }
  });
  return { lines: dedupeResults(perCu.flat()), letti: letti.sort() };
}

// ----------------------------------------------------------------- apply
async function applyPlan(
  client: SanityClient,
  plan: ReturnType<typeof planSync>,
  ranAt: string,
): Promise<void> {
  type Op = { id: string; set: Record<string, unknown> };
  const ops: Op[] = [];
  for (const { match, line } of plan.written) {
    ops.push({
      id: match._id,
      set: {
        scoreHome: line.scoreHome,
        scoreAway: line.scoreAway,
        status: "finished",
        lndSync: toSync(line, ranAt),
      },
    });
  }
  for (const { match, line } of [...plan.verified, ...plan.mismatches]) {
    const sync = toSync(line, ranAt);
    if (!sameSync(match.lndSync, sync)) {
      ops.push({ id: match._id, set: { lndSync: sync } });
    }
  }
  if (!ops.length) return;

  // Se qualcuno ha una bozza aperta in Studio, va aggiornata anche lei:
  // altrimenti alla pubblicazione la bozza senza punteggio cancellerebbe
  // il risultato appena scritto.
  const draftIds = await client.fetch<string[]>(`*[_id in $ids]._id`, {
    ids: ops.map((o) => `drafts.${o.id}`),
  });
  const drafts = new Set(draftIds);

  const tx = client.transaction();
  for (const op of ops) {
    tx.patch(op.id, (p) => p.set(op.set));
    if (drafts.has(`drafts.${op.id}`)) {
      tx.patch(`drafts.${op.id}`, (p) => p.set(op.set));
    }
  }
  await tx.commit({ autoGenerateArrayKeys: true });
}

// ------------------------------------------------------------------ main
export async function runLndSync(opts: {
  client: SanityClient;
  apply: boolean;
  now?: Date;
  /** Forza lettura comunicati e riepilogo anche fuori dal giorno digest. */
  forceDigest?: boolean;
}): Promise<LndSyncReport> {
  const now = opts.now ?? new Date();
  const today = romeDate(now);
  const ranAt = now.toISOString();
  const isDigest = opts.forceDigest === true || isDigestDay(now);
  const report: LndSyncReport = {
    ranAt,
    today,
    isDigest,
    skipped: null,
    applied: false,
    comunicatiLetti: [],
    written: [],
    verified: [],
    mismatches: [],
    notFound: [],
    unmatched: [],
    ambiguous: [],
    errors: [],
  };

  const matches = await fetchMatches(opts.client, now);
  const awaiting = matches.filter((m) => isAwaitingResult(m, today));

  // Niente da cercare e non è giorno di riepilogo: non disturbiamo il
  // sito LND scaricando PDF per niente.
  if (!awaiting.length && !isDigest) {
    report.skipped = "nessuna partita in attesa di risultato";
    return report;
  }

  const oldest = awaiting.map((m) => romeDate(m.date)).sort()[0];
  const minSince = addDays(today, -MIN_LOOKBACK_DAYS);
  const maxSince = addDays(today, -MAX_LOOKBACK_DAYS);
  let since = oldest && oldest < minSince ? oldest : minSince;
  if (since < maxSince) since = maxSince;

  const { lines, letti } = await collectLines(since, now, report.errors);
  report.comunicatiLetti = letti;

  Object.assign(report, planSync(matches, lines, now));

  if (opts.apply) {
    await applyPlan(opts.client, report, ranAt);
    report.applied = true;
  }
  return report;
}

/** True se il report merita un'email (vedi route cron). */
export function shouldNotify(r: LndSyncReport): boolean {
  if (r.skipped) return false;
  if (r.written.length || r.mismatches.some((m) => m.isNew)) return true;
  return (
    r.isDigest &&
    (r.notFound.length > 0 ||
      r.unmatched.length > 0 ||
      r.ambiguous.length > 0 ||
      r.mismatches.length > 0 ||
      r.errors.length > 0)
  );
}
