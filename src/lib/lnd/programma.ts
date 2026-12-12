import { getDocumentProxy } from "unpdf";
import type { ComunicatoRef } from "./comunicati";
import { isOrbassano, norm } from "./names";

/**
 * Lettura degli allegati "programma" dei comunicati LND: date e orari
 * ufficiali delle partite. Tre impaginazioni diverse:
 *
 * 1. PROGRAMMA GARE delle delegazioni (Torino, Pinerolo):
 *      Squadra 1 | Squadra 2 | A/R | Data/Ora (data sopra, ora sotto) | Impianto
 *    nomi squadra interi in un solo blocco di testo.
 * 2. CALENDARIO GARE / RECUPERI del Comitato Regionale:
 *      CASA OSPITE IMPIANTO 20/12/26 14:30 15A LOCALITA INDIRIZZO
 *    una parola per blocco: le colonne si ricavano dalle coordinate.
 * 3. VARIAZIONI GARE (regionale e delegazioni):
 *      Data Gara | N° Gior. | Squadra 1 | Squadra 2 | Data Orig. | Ora Var. | Ora Orig. | Impianto
 *    le colonne vuote spariscono nel testo semplice, per questo si
 *    lavora sulle coordinate: un orario sotto "Var." è il nuovo orario.
 *
 * Il testo semplice (extractText) perde le colonne e rimescola i
 * blocchi: qui si leggono i singoli frammenti con la loro posizione
 * (x, y) e si ricostruiscono le righe della tabella.
 */

const SITE = "https://piemontevda.lnd.it";
const USER_AGENT = "Mozilla/5.0 (compatible; risultati-sync/1.0)";

export type ProgrammaPdf = {
  ref: ComunicatoRef;
  pdfUrl: string;
  file: string;
  /** PDF principale del comunicato: se ne leggono solo le tabelle
   *  "VARIAZIONI" (le delegazioni le pubblicano nel testo, non in allegato). */
  mainCu: boolean;
};

export type FixtureKind = "programma" | "variazione";

/** Campo di gioco come scritto nel comunicato, già in maiuscolo/minuscolo leggibile. */
export type LndVenue = {
  /** "Comunale \"Aldo Porta\" – Orbassano" */
  name: string;
  /** "Via Silone (ex Nazario Sauro)"; null se il documento non lo separa. */
  address: string | null;
};

export type LndFixture = {
  home: string;
  away: string;
  /** Data gara (YYYY-MM-DD), già aggiornata se la riga è una variazione. */
  date: string;
  /** Orario HH:MM; null se il documento non lo indica (variazione di sola data/campo). */
  time: string | null;
  /** Data originaria (YYYY-MM-DD) per le variazioni di data. */
  origDate: string | null;
  giornata: number | null;
  fase: "A" | "R" | null;
  /** Chiave categoria ("prima", "u19", "u17"...) dall'intestazione di sezione. */
  category: string | null;
  kind: FixtureKind;
  /** Campo; null se il documento non lo indica (es. variazione di solo orario). */
  venue: LndVenue | null;
  raw: string;
  pdf: ProgrammaPdf;
};

/** Allegati che contengono date/orari ufficiali. */
const RE_PROGRAMMA_FILE = /programma|calendario[-_ ]?gare|variazion|recuper/i;

/**
 * Allegati programma/variazioni del comunicato, più il PDF principale
 * ("Cu_n_<sorgente>_...") per le variazioni pubblicate nel testo. I
 * risultati di altre delegazioni ricopiati in allegato sono scartati.
 */
export async function findProgrammaPdfs(ref: ComunicatoRef): Promise<ProgrammaPdf[]> {
  const res = await fetch(ref.postUrl, {
    headers: { "User-Agent": USER_AGENT },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} su ${ref.postUrl}`);
  const html = await res.text();
  const urls = new Set(
    [...html.matchAll(/https:\/\/piemontevda\.lnd\.it\/wp-content\/uploads\/[^"'\s<>]+?\.pdf/gi)].map(
      (m) => m[0],
    ),
  );
  const out: ProgrammaPdf[] = [];
  for (const pdfUrl of urls) {
    if (!pdfUrl.startsWith(SITE)) continue;
    const file = decodeURIComponent(pdfUrl.split("/").pop() ?? "");
    const lower = file.toLowerCase();
    if (/^cu_\d+_/.test(lower)) {
      if (lower.startsWith(`cu_${ref.number}_${ref.source.slug}_`) && !lower.includes("risultati")) {
        out.push({ ref, pdfUrl, file, mainCu: true });
      }
      continue;
    }
    if (!RE_PROGRAMMA_FILE.test(file)) continue;
    out.push({ ref, pdfUrl, file, mainCu: false });
  }
  return out;
}

// --------------------------------------------------------- posizionale
type Item = { x: number; y: number; w: number; s: string };
type Line = { page: number; y: number; items: Item[]; text: string };

/** Tolleranza verticale per considerare due frammenti sulla stessa riga. */
const SAME_LINE_DY = 1.5;

type TextItemLike = { str?: string; transform?: number[]; width?: number };

/** Frammenti attaccati (gap < 1pt) sono pezzi della stessa parola: "1"+"2"+"/12/2026". */
const TOUCH_GAP = 1;

async function extractLines(pdfUrl: string): Promise<Line[]> {
  const res = await fetch(pdfUrl, {
    headers: { "User-Agent": USER_AGENT },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} su ${pdfUrl}`);
  const pdf = await getDocumentProxy(new Uint8Array(await res.arrayBuffer()), {
    verbosity: 0,
  });
  const lines: Line[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const items: Item[] = [];
    for (const raw of content.items as TextItemLike[]) {
      const s = raw.str?.replace(/\s+/g, " ").trim();
      const t = raw.transform;
      if (!s || !t || t.length < 6) continue;
      items.push({ x: t[4] ?? 0, y: t[5] ?? 0, w: raw.width ?? 0, s });
    }
    // Dall'alto in basso (y PDF cresce verso l'alto), poi da sinistra.
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const pageLines: Line[] = [];
    for (const it of items) {
      const last = pageLines[pageLines.length - 1];
      if (last && Math.abs(last.y - it.y) <= SAME_LINE_DY) last.items.push(it);
      else pageLines.push({ page: p, y: it.y, items: [it], text: "" });
    }
    for (const l of pageLines) {
      l.items.sort((a, b) => a.x - b.x);
      const merged: Item[] = [];
      for (const it of l.items) {
        const prev = merged[merged.length - 1];
        if (prev && prev.w > 0 && it.x - (prev.x + prev.w) < TOUCH_GAP) {
          prev.s += it.s;
          prev.w = it.x + it.w - prev.x;
        } else {
          merged.push({ ...it });
        }
      }
      l.items = merged;
      l.text = l.items.map((i) => i.s).join(" ");
    }
    lines.push(...pageLines);
  }
  return lines;
}

// ------------------------------------------------------------- utility
const RE_DATE_FULL = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
const RE_DATE_SHORT = /^(\d{1,2})\/(\d{1,2})\/(\d{2})$/;
const RE_DATE_ANY = /(\d{1,2})\/(\d{1,2})\/(\d{2,4})/;
const RE_TIME = /^(\d{1,2})[:.](\d{2})$/;
const RE_GIRONE_GIORNATA = /GIRONE\s+(\S+)\s*-\s*(\d+)\s*Giornata/i;
const RE_CATEGORY =
  /CAMPIONATO|UNDER\s*\d{2}|JUNIORES|ALLIEVI|GIOVANISS|CATEGORIA|PROMOZIONE|ECCELLENZA|COPPA/i;

function pad2(n: number | string): string {
  return String(n).padStart(2, "0");
}

function parseDate(s: string): string | null {
  const full = RE_DATE_FULL.exec(s);
  if (full?.[1] && full[2] && full[3]) return `${full[3]}-${pad2(full[2])}-${pad2(full[1])}`;
  const short = RE_DATE_SHORT.exec(s);
  if (short?.[1] && short[2] && short[3]) return `20${short[3]}-${pad2(short[2])}-${pad2(short[1])}`;
  return null;
}

function parseTime(s: string): string | null {
  const m = RE_TIME.exec(s);
  if (!m?.[1] || !m[2]) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${pad2(h)}:${pad2(min)}`;
}

/** Chiave categoria da un'intestazione di sezione. */
export function categoryKey(text: string): string | null {
  const u = /UNDER\s*(\d{2})/i.exec(text);
  if (u?.[1]) return `u${u[1]}`;
  if (/JUNIORES/i.test(text)) return "u19";
  if (/PRIMA\s+CATEGORIA/i.test(text)) return "prima";
  return null;
}

function isCategoryHeader(l: Line): boolean {
  return RE_CATEGORY.test(l.text) && !RE_DATE_ANY.test(l.text) && !/\bVar\./.test(l.text);
}

/** Divide una lista di nomi in casa/ospite sul salto orizzontale più ampio. */
function splitTeams(items: Item[]): [string, string] | null {
  if (items.length < 2) return null;
  if (items.length === 2) return [items[0]?.s ?? "", items[1]?.s ?? ""];
  let cut = 1;
  let best = -1;
  for (let i = 1; i < items.length; i++) {
    const gap = (items[i]?.x ?? 0) - (items[i - 1]?.x ?? 0);
    if (gap > best) {
      best = gap;
      cut = i;
    }
  }
  return [
    items.slice(0, cut).map((i) => i.s).join(" "),
    items.slice(cut).map((i) => i.s).join(" "),
  ];
}

const SMALL_WORDS = new Set([
  "di", "del", "della", "dello", "dei", "degli", "delle", "e", "ex", "al", "alla", "da", "in", "per",
]);

/** "COMUNALE \"ALDO PORTA\"" → "Comunale \"Aldo Porta\"". */
export function prettyCase(s: string): string {
  return s
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
    .split(" ")
    .map((w, i) => {
      if (i > 0 && SMALL_WORDS.has(w.replace(/^[("']+/, ""))) return w;
      return w.replace(/(^|['’.\-/("])([a-zà-ù])/g, (_m, p: string, c: string) => p + c.toUpperCase());
    })
    .join(" ");
}

/** Impianto con codice federale in testa ("391 COMUNALE") → senza codice. */
function stripFacilityCode(s: string): string {
  return s.replace(/^\d+\s+/, "").trim();
}

function buildVenue(name: string, town: string, address: string): LndVenue | null {
  const n = stripFacilityCode(name.replace(/\s+/g, " ").trim());
  if (!n) return null;
  const t = town.replace(/\s+/g, " ").trim();
  const a = address.replace(/\s+/g, " ").trim();
  return {
    name: t ? `${prettyCase(n)} – ${prettyCase(t)}` : prettyCase(n),
    address: a ? prettyCase(a) : null,
  };
}

/** Inizio dell'indirizzo in un testo impianto+località+indirizzo tutto attaccato. */
const RE_ADDRESS_START =
  /\b(VIA|V\.LE|VIALE|CORSO|C\.SO|PIAZZA|P\.ZZA|PIAZZALE|STRADA|STR\.|LOCALITA'?|LOC\.|BORGATA|REG\.|REGIONE|FRAZ\.?|FRAZIONE|LARGO|LUNGO)\b/;

function venueFromBlob(blob: string): LndVenue | null {
  const text = blob.replace(/\s+/g, " ").trim();
  if (!text) return null;
  const m = RE_ADDRESS_START.exec(text);
  if (m && m.index > 0) return buildVenue(text.slice(0, m.index), "", text.slice(m.index));
  return buildVenue(text, "", "");
}

/** Coppia valida solo se esattamente un lato è Orbassano. */
function orbassanoPair(home: string, away: string): boolean {
  if (!norm(home) || !norm(away)) return false;
  return isOrbassano(home) !== isOrbassano(away);
}

type SectionState = { category: string | null; giornata: number | null; fase: "A" | "R" | null };

function trackSection(l: Line, st: SectionState): boolean {
  if (isCategoryHeader(l)) {
    const key = categoryKey(l.text);
    // "GIRONE B" da solo non cambia categoria; un titolo sì.
    if (key || /CAMPIONATO|COPPA/i.test(l.text)) {
      st.category = key;
      st.giornata = null;
      st.fase = null;
    }
    const gg = RE_GIRONE_GIORNATA.exec(l.text);
    if (gg?.[2]) st.giornata = Number(gg[2]);
    return true;
  }
  const gg = RE_GIRONE_GIORNATA.exec(l.text);
  if (gg?.[2]) {
    st.giornata = Number(gg[2]);
    return true;
  }
  return false;
}

// ---------------------------------------------- 1. programma delegazioni
function parseProgrammaDelegazione(lines: Line[], pdf: ProgrammaPdf): LndFixture[] {
  const out: LndFixture[] = [];
  const st: SectionState = { category: null, giornata: null, fase: null };
  // Colonne Impianto / Località / Indirizzo dall'intestazione della
  // tabella (su una o tre righe a seconda della delegazione).
  let impX: number | null = null;
  let locX: number | null = null;
  let indX: number | null = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l) continue;
    const loc = l.items.find((it) => /^Localita/i.test(it.s));
    const ind = l.items.find((it) => /^Indirizzo/i.test(it.s));
    if (loc || ind) {
      locX = loc?.x ?? locX;
      indX = ind?.x ?? indX;
      impX = null;
    }
    for (const it of l.items) {
      if (it.s === "Impianto" && (impX === null || it.x < impX)) impX = it.x;
    }
    if (trackSection(l, st)) continue;
    if (!/ORBASSANO/i.test(l.text)) continue;
    // Ancora: colonna A/R con almeno due nomi a sinistra.
    const anchor = l.items.find(
      (it, idx) => (it.s === "A" || it.s === "R") && idx >= 2,
    );
    if (!anchor) continue;
    const teams = splitTeams(l.items.filter((it) => it.x < anchor.x));
    if (!teams || !orbassanoPair(teams[0], teams[1])) continue;
    // Data e ora stanno nella colonna subito a destra di A/R, a cavallo
    // della riga dei nomi (data sopra, ora sotto).
    let date: string | null = null;
    let time: string | null = null;
    const cols: Record<"imp" | "loc" | "ind", string[]> = { imp: [], loc: [], ind: [] };
    const colXs = (
      [
        ["imp", impX],
        ["loc", locX],
        ["ind", indX],
      ] as const
    ).filter((c): c is readonly ["imp" | "loc" | "ind", number] => c[1] !== null);
    for (let j = Math.max(0, i - 3); j <= Math.min(lines.length - 1, i + 3); j++) {
      const n = lines[j];
      // Il blocco di una partita sta a ±9pt dalla riga dei nomi; la
      // partita successiva è ad almeno ~13pt.
      if (!n || n.page !== l.page || Math.abs(n.y - l.y) > 9) continue;
      for (const it of n.items) {
        if (it.x > anchor.x && it.x <= anchor.x + 70) {
          const [d, t] = it.s.split(" ");
          date ??= parseDate(d ?? "");
          time ??= parseTime(it.s) ?? (t ? parseTime(t) : null);
          if (parseDate(d ?? "") || parseTime(it.s)) continue;
        }
        if (impX === null || it.x < impX - 30 || !colXs.length) continue;
        let best = colXs[0];
        for (const c of colXs) if (best && Math.abs(it.x - c[1]) < Math.abs(it.x - best[1])) best = c;
        if (best) cols[best[0]].push(it.s);
      }
    }
    if (!date) continue;
    out.push({
      home: teams[0],
      away: teams[1],
      date,
      time,
      origDate: null,
      giornata: st.giornata,
      fase: anchor.s === "R" ? "R" : "A",
      category: st.category,
      kind: "programma",
      venue: buildVenue(cols.imp.join(" "), cols.loc.join(" "), cols.ind.join(" ")),
      raw: `${teams[0]} - ${teams[1]} ${date} ${time ?? "--:--"}`,
      pdf,
    });
  }
  return out;
}

// ------------------------------------------- 2. calendario regionale
const COLUMN_SHARE = 0.7;

function parseCalendarioRegionale(lines: Line[], pdf: ProgrammaPdf): LndFixture[] {
  type Row = { line: Line; dateIt: Item; timeIt: Item | null; st: SectionState };
  const rows: Row[] = [];
  const st: SectionState = { category: null, giornata: null, fase: null };
  let dataX: number | null = null;
  let oraX: number | null = null;
  for (const l of lines) {
    const data = l.items.find((i) => i.s === "DATA");
    const ora = l.items.find((i) => i.s === "ORA");
    if (data && ora) {
      dataX = data.x;
      oraX = ora.x;
      continue;
    }
    if (trackSection(l, st)) continue;
    if (dataX === null || oraX === null) continue;
    const dx = dataX;
    const ox = oraX;
    const dateIt = l.items.find((i) => Math.abs(i.x - dx) <= 15 && parseDate(i.s));
    if (!dateIt) continue;
    const timeIt = l.items.find((i) => Math.abs(i.x - ox) <= 15 && parseTime(i.s)) ?? null;
    rows.push({ line: l, dateIt, timeIt, st: { ...st } });
  }
  if (!rows.length) return [];

  // Inizio colonne: le x presenti in quasi tutte le righe (casa, ospite,
  // impianto). Calcolate sull'intero documento: un girone con una sola
  // riga non basta a dedurle.
  const counts = new Map<number, number>();
  for (const r of rows) {
    const xs = new Set(
      r.line.items.filter((i) => i.x < r.dateIt.x - 5).map((i) => Math.round(i.x)),
    );
    for (const x of xs) counts.set(x, (counts.get(x) ?? 0) + 1);
  }
  const columns = [...counts]
    .filter(([, c]) => c >= rows.length * COLUMN_SHARE)
    .map(([x]) => x)
    .sort((a, b) => a - b);
  const [c0, c1, c2] = columns;
  if (c0 === undefined || c1 === undefined || c2 === undefined) {
    throw new Error(`${pdf.file}: colonne squadre non riconosciute`);
  }

  // Dopo la giornata ("15A"): località e indirizzo, colonne ricavate allo
  // stesso modo.
  const gOf = (r: Row) => r.line.items.find((i) => i.x > r.dateIt.x && /^\d{1,2}[AR]$/.test(i.s));
  const rightCounts = new Map<number, number>();
  let rowsWithG = 0;
  for (const r of rows) {
    const g = gOf(r);
    if (!g) continue;
    rowsWithG++;
    const xs = new Set(r.line.items.filter((i) => i.x > g.x).map((i) => Math.round(i.x)));
    for (const x of xs) rightCounts.set(x, (rightCounts.get(x) ?? 0) + 1);
  }
  const rightCols = [...rightCounts]
    .filter(([, c]) => c >= rowsWithG * COLUMN_SHARE)
    .map(([x]) => x)
    .sort((a, b) => a - b);
  const addrX = rightCols[1] ?? Infinity;

  const out: LndFixture[] = [];
  for (const r of rows) {
    if (!/ORBASSANO/i.test(r.line.text)) continue;
    const words = (from: number, to: number) =>
      r.line.items
        .filter((i) => Math.round(i.x) >= from && Math.round(i.x) < to)
        .map((i) => i.s)
        .join(" ");
    const home = words(c0, c1);
    const away = words(c1, c2);
    if (!orbassanoPair(home, away)) continue;
    const date = parseDate(r.dateIt.s);
    if (!date) continue;
    const time = r.timeIt ? parseTime(r.timeIt.s) : null;
    const gItem = gOf(r);
    const after = gItem ? r.line.items.filter((i) => i.x > gItem.x) : [];
    const venue = buildVenue(
      words(c2, Math.round(r.dateIt.x)),
      after.filter((i) => Math.round(i.x) < addrX).map((i) => i.s).join(" "),
      after.filter((i) => Math.round(i.x) >= addrX).map((i) => i.s).join(" "),
    );
    out.push({
      home,
      away,
      date,
      time,
      origDate: null,
      giornata: gItem ? Number(gItem.s.slice(0, -1)) : r.st.giornata,
      fase: gItem ? (gItem.s.endsWith("R") ? "R" : "A") : null,
      category: r.st.category,
      kind: "programma",
      venue,
      raw: `${home} - ${away} ${date} ${time ?? "--:--"}`,
      pdf,
    });
  }
  return out;
}

// ------------------------------------------------------- 3. variazioni
const RE_VAR_HEADER = /^(Ora\s+)?Var\.$/;
const RE_ORIG_HEADER = /^(Ora\s+)?Orig\.$/;
function parseVariazioni(lines: Line[], pdf: ProgrammaPdf): LndFixture[] {
  type Row = { line: Line; fixture: Omit<LndFixture, "venue"> | null; venueParts: Item[] };
  const rows: Row[] = [];
  /** Righe di solo impianto (vanno a capo sopra/sotto la riga della gara). */
  const venueLines: Line[] = [];
  const st: SectionState = { category: null, giornata: null, fase: null };
  let varX: number | null = null;
  let oraOrigX: number | null = null;
  for (const l of lines) {
    // Intestazione su due righe ("Ora" / "Var.") negli allegati, su una
    // riga ("Ora Var.") nel testo del comunicato.
    const v = l.items.find((i) => RE_VAR_HEADER.test(i.s));
    if (v) {
      varX = v.x;
      const right = l.items.filter((i) => RE_ORIG_HEADER.test(i.s) && i.x > v.x);
      oraOrigX = right[0]?.x ?? null;
      continue;
    }
    if (trackSection(l, st)) continue;
    // Colonna Impianto: tutto ciò che sta oltre "Ora Orig.".
    const venueFrom = (oraOrigX ?? varX ?? Infinity) + 15;
    const [first, second, ...rest] = l.items;
    const date = first ? parseDate(first.s) : null;
    const gior = second ? /^(\d{1,2})\s*([AR])$/.exec(second.s) : null;
    if (!date || !gior?.[1]) {
      if (l.items.length && l.items.every((i) => i.x >= venueFrom)) venueLines.push(l);
      continue;
    }

    const names: Item[] = [];
    const venueParts: Item[] = [];
    let origDate: string | null = null;
    let time: string | null = null;
    for (const it of rest) {
      if (it.x >= venueFrom) {
        venueParts.push(it);
        continue;
      }
      const d = parseDate(it.s);
      const t = parseTime(it.s);
      if (!d && !t && !origDate && !time) {
        names.push(it);
        continue;
      }
      if (d) {
        origDate = d;
        continue;
      }
      if (t && varX !== null) {
        const toVar = Math.abs(it.x - varX);
        const toOrig = oraOrigX === null ? Infinity : Math.abs(it.x - oraOrigX);
        if (toVar <= toOrig) time = t;
      }
    }
    const teams = splitTeams(names);
    const ours = teams !== null && /ORBASSANO/i.test(l.text) && orbassanoPair(teams[0], teams[1]);
    rows.push({
      line: l,
      venueParts,
      fixture:
        ours && teams
          ? {
              home: teams[0],
              away: teams[1],
              date,
              time,
              origDate,
              giornata: Number(gior[1]),
              fase: gior[2] === "R" ? "R" : "A",
              category: st.category,
              kind: "variazione",
              raw: `${teams[0]} - ${teams[1]} ${date} ${time ?? "orario invariato"}${origDate ? ` (era ${origDate})` : ""}`,
              pdf,
            }
          : null,
    });
  }

  // Ogni riga di solo impianto va alla gara più vicina in verticale
  // (anche se non è nostra: così non "ruba" l'impianto di un'altra).
  for (const vl of venueLines) {
    let best: Row | null = null;
    for (const r of rows) {
      if (r.line.page !== vl.page) continue;
      if (!best || Math.abs(r.line.y - vl.y) < Math.abs(best.line.y - vl.y)) best = r;
    }
    if (best && Math.abs(best.line.y - vl.y) <= 10) best.venueParts.push(...vl.items);
  }

  const out: LndFixture[] = [];
  for (const r of rows) {
    if (!r.fixture) continue;
    const blob = [...r.venueParts]
      .sort((a, b) => b.y - a.y || a.x - b.x)
      .map((i) => i.s)
      .join(" ");
    out.push({ ...r.fixture, venue: venueFromBlob(blob) });
  }
  return out;
}

/** Riconosce l'impaginazione dal contenuto e applica il parser giusto. */
export async function parseProgrammaPdf(pdf: ProgrammaPdf): Promise<LndFixture[]> {
  const lines = await extractLines(pdf.pdfUrl);
  if (lines.some((l) => l.items.some((i) => RE_VAR_HEADER.test(i.s)))) {
    return parseVariazioni(lines, pdf);
  }
  if (pdf.mainCu) return [];
  if (lines.some((l) => l.items.some((i) => i.s === "DATA") && l.items.some((i) => i.s === "ORA"))) {
    return parseCalendarioRegionale(lines, pdf);
  }
  if (lines.some((l) => /Squadra 1/i.test(l.text))) {
    return parseProgrammaDelegazione(lines, pdf);
  }
  return [];
}
