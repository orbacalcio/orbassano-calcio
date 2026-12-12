import type { SanityClient } from "@sanity/client";
import {
  LND_SOURCES,
  describeComunicato,
  listComunicati,
  seasonSlug,
  type ComunicatoRef,
} from "./comunicati";
import { clubMatches, isOrbassano, type ClubNames } from "./names";
import {
  findProgrammaPdfs,
  parseProgrammaPdf,
  type LndFixture,
  type LndVenue,
} from "./programma";

/**
 * Sync orari: allegati "programma gare" / "variazioni" dei comunicati
 * LND → data e ora delle partite in Sanity.
 *
 * Come il sync risultati non crea partite: per ogni riga con Orbassano
 * cerca la partita già in calendario (avversario, casa/trasferta,
 * categoria, giornata, data vicina) e, se data o ora ufficiali sono
 * diverse da quelle sul sito, le aggiorna. Il comunicato più recente
 * vince (una variazione pubblicata dopo il programma lo sostituisce).
 * Righe ambigue o senza partita corrispondente finiscono nel report,
 * mai indovinate. Partite già giocate, annullate, con avversario da
 * definire o con "Orario fissato a mano" (lockSchedule) non vengono
 * toccate.
 *
 * Usato dalla route cron /api/cron/lnd-orari e dallo script locale
 * scripts/sync-orari-lnd.ts.
 */

const DAY_MS = 86_400_000;
/** Comunicati letti: il programma esce ~10 giorni prima della gara. */
const LOOKBACK_DAYS = 12;
/** Finestra partite considerate (recuperi compresi). */
const MATCH_PAST_DAYS = 45;
const MATCH_FUTURE_DAYS = 60;
/** Distanza massima fra data in calendario e data (originaria) LND. */
const DATE_TOLERANCE_DAYS = 10;
/** Righe non abbinate segnalate solo se il CU è recente (evita doppioni). */
const UNMATCHED_REPORT_DAYS = 2;
const FETCH_CONCURRENCY = 3;

export type LndSchedule = {
  comunicato: string;
  pdfUrl: string;
  previousDate: string;
  syncedAt: string;
};

export type ScheduleMatch = {
  _id: string;
  date: string;
  home: boolean | null;
  matchday: number | null;
  status: string | null;
  isOpponentTbd: boolean | null;
  isDateTbd: boolean | null;
  venue: string | null;
  venueAddress: string | null;
  team: string | null;
  opponentClub: (ClubNames & { shortName?: string | null }) | null;
};

export type ScheduleChange = {
  match: ScheduleMatch;
  fixture: LndFixture;
  /** Nuova data/ora (ISO con offset di Roma); null se invariata. */
  newDate: string | null;
  /** Nuovo campo; null se invariato o non indicato dai comunicati. */
  newVenue: LndVenue | null;
};

export type OrariReport = {
  ranAt: string;
  applied: boolean;
  documentiLetti: string[];
  changed: ScheduleChange[];
  verified: number;
  unmatched: LndFixture[];
  ambiguous: { fixture: LndFixture; reason: string }[];
  errors: string[];
};

// ------------------------------------------------------------ date utils
const ROME_PARTS = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Rome",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const ROME_OFFSET = new Intl.DateTimeFormat("en-US", {
  timeZone: "Europe/Rome",
  timeZoneName: "shortOffset",
});

/** { date: YYYY-MM-DD, time: HH:MM } nel fuso di Roma. */
export function romeDateTime(iso: string): { date: string; time: string } {
  const parts = ROME_PARTS.formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}`,
  };
}

/** "2026-12-20" + "14:30" (ora di Roma) → "2026-12-20T14:30:00+01:00". */
export function romeLocalToIso(date: string, time: string): string {
  // Offset calcolato a mezzogiorno UTC del giorno: i cambi d'ora sono
  // alle 2-3 di notte, nessuna partita cade in quella finestra.
  const noon = new Date(`${date}T12:00:00Z`);
  const name = ROME_OFFSET.formatToParts(noon).find((p) => p.type === "timeZoneName")?.value ?? "GMT+1";
  const m = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(name);
  const sign = m?.[1] ?? "+";
  const hh = (m?.[2] ?? "1").padStart(2, "0");
  const mm = m?.[3] ?? "00";
  return `${date}T${time}:00${sign}${hh}:${mm}`;
}

function dayDiff(a: string, b: string): number {
  return Math.round(
    Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / DAY_MS,
  );
}

function addDays(isoDate: string, days: number): string {
  return new Date(Date.parse(`${isoDate}T12:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

// --------------------------------------------------------------- sanity
const MATCHES_QUERY = `*[_type == "match" && !(_id in path("drafts.**"))
  && dateTime(date) >= dateTime($from) && dateTime(date) <= dateTime($to)
  && status in ["scheduled", "postponed"] && lockSchedule != true]{
  _id, date, home, matchday, status, isOpponentTbd, isDateTbd, venue, venueAddress,
  "team": team->name,
  "opponentClub": opponent->club->{name, shortName}
} | order(date asc)`;

/** Chiave categoria della nostra squadra dal nome ("Allievi Under 17" → u17). */
function teamCategoryKey(teamName: string | null): string | null {
  if (!teamName) return null;
  const u = /under\s*(\d{2})/i.exec(teamName);
  if (u?.[1]) return `u${u[1]}`;
  if (/prima squadra/i.test(teamName)) return "prima";
  return null;
}

// ------------------------------------------------------------- matching
type Resolution =
  | { kind: "match"; match: ScheduleMatch }
  | { kind: "none" }
  | { kind: "ambiguous"; reason: string };

function resolveFixture(f: LndFixture, matches: ScheduleMatch[]): Resolution {
  const ourHome = isOrbassano(f.home);
  const opponent = ourHome ? f.away : f.home;
  const refDate = f.origDate ?? f.date;
  const scored = matches
    .filter(
      (m) =>
        !m.isOpponentTbd &&
        m.home === ourHome &&
        clubMatches(opponent, m.opponentClub) &&
        (f.category === null || teamCategoryKey(m.team) === f.category),
    )
    .map((m) => {
      const d = romeDateTime(m.date).date;
      const g =
        f.giornata === null || typeof m.matchday !== "number"
          ? null
          : f.fase === "R"
            ? m.matchday === f.giornata || m.matchday > f.giornata
            : m.matchday === f.giornata;
      return { m, g, dist: dayDiff(d, refDate) };
    })
    // Vicina alla data LND, oppure stessa giornata (recupero lontano).
    .filter((s) => s.g !== false && (s.dist <= DATE_TOLERANCE_DAYS || s.g === true));

  if (!scored.length) return { kind: "none" };
  if (scored.length === 1 && scored[0]) return { kind: "match", match: scored[0].m };
  const strong = scored.filter((s) => s.g === true && s.dist <= DATE_TOLERANCE_DAYS);
  if (strong.length === 1 && strong[0]) return { kind: "match", match: strong[0].m };
  return {
    kind: "ambiguous",
    reason: `corrisponde a ${scored.length} partite in calendario (${scored
      .map((s) => `${s.m.team ?? "?"} ${romeDateTime(s.m.date).date}`)
      .join(", ")})`,
  };
}

/** Ordine di precedenza: comunicato più recente, poi variazione su programma. */
function precedence(f: LndFixture): string {
  return `${f.pdf.ref.date}|${String(f.pdf.ref.number).padStart(4, "0")}|${f.kind === "variazione" ? 1 : 0}`;
}

export function planOrari(
  matches: ScheduleMatch[],
  fixtures: LndFixture[],
  now: Date,
): Pick<OrariReport, "changed" | "verified" | "unmatched" | "ambiguous"> {
  const today = romeDateTime(now.toISOString()).date;
  const byMatch = new Map<string, LndFixture[]>();
  const unmatched: LndFixture[] = [];
  const ambiguous: { fixture: LndFixture; reason: string }[] = [];
  const recent = (f: LndFixture) => dayDiff(f.pdf.ref.date, today) < UNMATCHED_REPORT_DAYS;

  for (const f of fixtures) {
    if (f.date < today) continue; // gare già passate: non si toccano
    const r = resolveFixture(f, matches);
    if (r.kind === "match") {
      byMatch.set(r.match._id, [...(byMatch.get(r.match._id) ?? []), f]);
    } else if (recent(f)) {
      if (r.kind === "ambiguous") ambiguous.push({ fixture: f, reason: r.reason });
      else unmatched.push(f);
    }
  }

  const changed: ScheduleChange[] = [];
  let verified = 0;
  const byId = new Map(matches.map((m) => [m._id, m]));
  for (const [id, fs] of byMatch) {
    const match = byId.get(id);
    if (!match) continue;
    const sorted = [...fs].sort((a, b) => precedence(b).localeCompare(precedence(a)));
    const latest = sorted[0];
    if (!latest) continue;
    // Due righe dello stesso documento più recente con dati diversi:
    // non si sceglie a caso.
    const sameDoc = sorted.filter(
      (f) => f.pdf.pdfUrl === latest.pdf.pdfUrl && (f.date !== latest.date || f.time !== latest.time),
    );
    if (sameDoc.length) {
      ambiguous.push({
        fixture: latest,
        reason: `lo stesso documento riporta date/orari diversi per ${match.team ?? "?"}`,
      });
      continue;
    }
    const current = romeDateTime(match.date);
    const time = latest.time ?? current.time;
    const differs = latest.date !== current.date || time !== current.time;
    // Partita "da definire" o rinviata: va sbloccata anche se data e ora
    // coincidono, ma solo con un orario esplicito nel documento.
    const unlock = (match.isDateTbd === true || match.status === "postponed") && latest.time !== null;
    const dateChange = differs || unlock;
    // Campo: dal documento più recente che lo indica (una variazione di
    // solo orario non lo riporta e vale quello del programma).
    const venueFix = sorted.find((f) => f.venue !== null);
    const venue = venueFix?.venue ?? null;
    const venueChange =
      venue !== null &&
      (venue.name !== (match.venue ?? "") || (venue.address ?? "") !== (match.venueAddress ?? ""));
    if (!dateChange && !venueChange) {
      verified++;
      continue;
    }
    const newDate = dateChange ? romeLocalToIso(latest.date, time) : null;
    // Mai toccare una partita già iniziata, né spostarla a un orario già
    // passato: la si segnala e basta (il dato ufficiale arriverebbe
    // comunque troppo tardi per essere utile).
    if (Date.parse(match.date) <= now.getTime() || (newDate && Date.parse(newDate) <= now.getTime())) {
      if (newDate) {
        ambiguous.push({
          fixture: latest,
          reason: `orario ufficiale ${latest.date} ${time} diverso dal sito, ma la partita è già iniziata o l'orario è passato: non modificata`,
        });
      }
      continue;
    }
    changed.push({ match, fixture: latest, newDate, newVenue: venueChange ? venue : null });
  }
  return { changed, verified, unmatched, ambiguous };
}

// ----------------------------------------------------------------- fetch
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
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

async function collectFixtures(
  now: Date,
  errors: string[],
): Promise<{ fixtures: LndFixture[]; letti: string[] }> {
  const today = romeDateTime(now.toISOString()).date;
  const since = addDays(today, -LOOKBACK_DAYS);
  const refs: ComunicatoRef[] = [];
  for (const source of LND_SOURCES) {
    try {
      refs.push(...(await listComunicati(source, seasonSlug(now), since)));
    } catch (e) {
      errors.push(`Elenco comunicati ${source.label}: ${(e as Error).message}`);
    }
  }
  const pdfLists = await mapLimit(refs, FETCH_CONCURRENCY, async (ref) => {
    try {
      return await findProgrammaPdfs(ref);
    } catch (e) {
      errors.push(`${describeComunicato(ref)}: ${(e as Error).message}`);
      return [];
    }
  });
  // Lo stesso allegato può essere linkato da più post: una sola lettura.
  const pdfs = [...new Map(pdfLists.flat().map((p) => [p.pdfUrl, p])).values()];
  const letti: string[] = [];
  const perPdf = await mapLimit(pdfs, FETCH_CONCURRENCY, async (pdf) => {
    try {
      const rows = await parseProgrammaPdf(pdf);
      letti.push(`${describeComunicato(pdf.ref)} · ${pdf.file}`);
      return rows;
    } catch (e) {
      errors.push(`${pdf.file}: ${(e as Error).message}`);
      return [];
    }
  });
  return { fixtures: perPdf.flat(), letti: letti.sort() };
}

// ----------------------------------------------------------------- apply
async function applyChanges(client: SanityClient, changes: ScheduleChange[], ranAt: string): Promise<void> {
  if (!changes.length) return;
  const ops = changes.map(({ match, fixture, newDate, newVenue }) => {
    const set: Record<string, unknown> = {
      lndSchedule: {
        comunicato: describeComunicato(fixture.pdf.ref),
        pdfUrl: fixture.pdf.pdfUrl,
        previousDate: match.date,
        syncedAt: ranAt,
      } satisfies LndSchedule,
    };
    if (newDate) {
      set.date = newDate;
      set.isDateTbd = false;
      // Rinviata con nuova data ufficiale: torna in programma.
      if (match.status === "postponed") set.status = "scheduled";
    }
    if (newVenue) {
      set.venue = newVenue.name;
      set.venueAddress = newVenue.address ?? "";
    }
    return { id: match._id, set };
  });
  // Bozze aperte in Studio: aggiornate anche loro, altrimenti alla
  // pubblicazione riporterebbero il vecchio orario.
  const draftIds = await client.fetch<string[]>(`*[_id in $ids]._id`, {
    ids: ops.map((o) => `drafts.${o.id}`),
  });
  const drafts = new Set(draftIds);
  const tx = client.transaction();
  for (const op of ops) {
    tx.patch(op.id, (p) => p.set(op.set));
    if (drafts.has(`drafts.${op.id}`)) tx.patch(`drafts.${op.id}`, (p) => p.set(op.set));
  }
  await tx.commit({ autoGenerateArrayKeys: true });
}

// ------------------------------------------------------------------ main
export async function runOrariSync(opts: {
  client: SanityClient;
  apply: boolean;
  now?: Date;
}): Promise<OrariReport> {
  const now = opts.now ?? new Date();
  const ranAt = now.toISOString();
  const report: OrariReport = {
    ranAt,
    applied: false,
    documentiLetti: [],
    changed: [],
    verified: 0,
    unmatched: [],
    ambiguous: [],
    errors: [],
  };
  const matches = await opts.client.fetch<ScheduleMatch[]>(MATCHES_QUERY, {
    from: new Date(now.getTime() - MATCH_PAST_DAYS * DAY_MS).toISOString(),
    to: new Date(now.getTime() + MATCH_FUTURE_DAYS * DAY_MS).toISOString(),
  });
  const { fixtures, letti } = await collectFixtures(now, report.errors);
  report.documentiLetti = letti;
  Object.assign(report, planOrari(matches, fixtures, now));
  if (opts.apply) {
    await applyChanges(opts.client, report.changed, ranAt);
    report.applied = true;
  }
  return report;
}

// ---------------------------------------------------------------- report
function itDateTime(iso: string): string {
  const { date, time } = romeDateTime(iso);
  const [y, m, d] = date.split("-");
  return `${d}/${m}/${y} ${time}`;
}

function changeSummary(c: ScheduleChange): string {
  const parts: string[] = [];
  if (c.newDate) parts.push(`orario ${itDateTime(c.match.date)} → ${itDateTime(c.newDate)}`);
  if (c.newVenue) {
    parts.push(`campo → ${c.newVenue.name}${c.newVenue.address ? `, ${c.newVenue.address}` : ""}`);
  }
  return parts.join(" · ");
}

function fixtureLabel(f: LndFixture): string {
  return `${f.home} – ${f.away}`;
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function shouldNotifyOrari(r: OrariReport): boolean {
  return r.changed.length > 0 || r.unmatched.length > 0 || r.ambiguous.length > 0;
}

export function orariSubject(r: OrariReport): string {
  if (r.changed.length) {
    return `Orari e campi LND: ${r.changed.length} ${r.changed.length === 1 ? "partita aggiornata" : "partite aggiornate"}`;
  }
  return "Orari e campi LND: righe da controllare";
}

export function renderOrariText(r: OrariReport): string {
  const out: string[] = [];
  out.push(`Sync orari LND · ${r.ranAt}${r.applied ? "" : " · ANTEPRIMA (nessuna scrittura)"}`);
  out.push(`Documenti letti: ${r.documentiLetti.length} · orari già corretti: ${r.verified}`);
  if (r.changed.length) {
    out.push("", "AGGIORNATE:");
    for (const c of r.changed) {
      out.push(`- ${c.match.team ?? "?"} · ${fixtureLabel(c.fixture)}: ${changeSummary(c)} (${describeComunicato(c.fixture.pdf.ref)}, ${c.fixture.pdf.file})`);
    }
  }
  if (r.ambiguous.length) {
    out.push("", "DA CONTROLLARE (ambigue):");
    for (const a of r.ambiguous) out.push(`- ${a.fixture.raw}: ${a.reason} (${a.fixture.pdf.file})`);
  }
  if (r.unmatched.length) {
    out.push("", "NON TROVATE IN CALENDARIO:");
    for (const f of r.unmatched) out.push(`- ${f.raw} [${f.category ?? "categoria ?"}] (${f.pdf.file})`);
  }
  if (r.errors.length) {
    out.push("", "ERRORI:");
    for (const e of r.errors) out.push(`- ${e}`);
  }
  return out.join("\n");
}

export function renderOrariHtml(r: OrariReport): string {
  const section = (title: string, rows: string[]) =>
    rows.length
      ? `<h3 style="margin:24px 0 8px;font-size:16px;">${esc(title)}</h3><ul style="margin:0;padding-left:18px;line-height:1.6;">${rows
          .map((x) => `<li>${x}</li>`)
          .join("")}</ul>`
      : "";
  const link = (f: LndFixture) =>
    `<a href="${esc(f.pdf.pdfUrl)}" style="color:#1d4ed8;">${esc(describeComunicato(f.pdf.ref))}</a>`;
  return [
    section(
      "Partite aggiornate sul sito",
      r.changed.map(
        (c) =>
          `<strong>${esc(c.match.team ?? "?")}</strong> · ${esc(fixtureLabel(c.fixture))}<br>${esc(changeSummary(c))} · ${link(c.fixture)}`,
      ),
    ),
    section(
      "Da controllare a mano",
      r.ambiguous.map((a) => `${esc(a.fixture.raw)}: ${esc(a.reason)} · ${link(a.fixture)}`),
    ),
    section(
      "Nel comunicato ma non trovate in calendario",
      r.unmatched.map((f) => `${esc(f.raw)} · ${link(f)}`),
    ),
    section("Errori di lettura", r.errors.map(esc)),
  ].join("");
}
