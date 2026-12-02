import { extractText, getDocumentProxy } from "unpdf";
import { isOrbassano, norm } from "./names";

/**
 * Lettura dei comunicati ufficiali LND Piemonte VdA (piemontevda.lnd.it).
 *
 * Ogni comunicato è un post WordPress (`/cu_<n>_<sorgente>_<g>_<m>_<aaaa>/`)
 * che linka il PDF principale `Cu_<n>_<sorgente>_<...>.pdf` più allegati
 * (programmi gare, variazioni, circolari). I risultati stanno solo nel
 * PDF principale, nella sezione "RISULTATI", in righe del tipo:
 *
 *   GIRONE D - 11 Giornata - A
 *   ORBASSANO CALCIO - BORGO VITTORIA CIT TURIN 1 - 3
 *   (1) CAPRIE GREEN CLUB CSA - ORBASSANO CALCIO 1 - 3
 *   (1) - disputata il 21/11/2026
 *
 * Attenzione: nel testo estratto l'ordine dei blocchi è rimescolato
 * rispetto all'impaginazione. L'intestazione "CAMPIONATO ..." finisce
 * spesso lontano dai suoi risultati, quindi NON identifica la categoria.
 * Restano affidabili la riga "GIRONE - Giornata" (sempre attaccata al
 * suo blocco) e le note "(n) - disputata il". La data "GARE DEL" è solo
 * un indizio. L'abbinamento alla squadra si fa in sync.ts, partendo
 * dalle partite già in calendario su Sanity.
 */

const SITE = "https://piemontevda.lnd.it";

/** UA generico: il sito risponde anche senza, ma un UA vuoto è scortese. */
const USER_AGENT = "Mozilla/5.0 (compatible; risultati-sync/1.0)";

export type LndSource = {
  /** Segmento usato negli URL dei post e nei nomi dei PDF. */
  slug: string;
  label: string;
  /** Slug della pagina elenco comunicati, senza la stagione. */
  listPrefix: string;
};

/**
 * Comitato regionale (Prima Squadra, U19 regionale, coppe) + le due
 * delegazioni dove giocano le giovanili provinciali (Torino: U14-U17;
 * Pinerolo: U19 provinciale). Una squadra in un'altra delegazione va
 * aggiunta qui.
 */
export const LND_SOURCES: readonly LndSource[] = [
  {
    slug: "piemontevda",
    label: "C.R. Piemonte VdA",
    listPrefix: "comunicati-ufficiali-piemonte-valle-daosta",
  },
  {
    slug: "torino",
    label: "Delegazione di Torino",
    listPrefix: "comunicati-ufficiali-d-p-torino",
  },
  {
    slug: "pinerolo",
    label: "Delegazione di Pinerolo",
    listPrefix: "comunicati-ufficiali-d-d-pinerolo",
  },
];

/** Mese (0-based) in cui parte la stagione sportiva: 1 luglio. */
const SEASON_START_MONTH = 6;

/** "2026-2027" per una data tra il 1/7/2026 e il 30/6/2027. */
export function seasonSlug(date: Date): string {
  const y = date.getUTCFullYear();
  const start = date.getUTCMonth() >= SEASON_START_MONTH ? y : y - 1;
  return `${start}-${start + 1}`;
}

export type ComunicatoRef = {
  source: LndSource;
  number: number;
  /** Data di pubblicazione, YYYY-MM-DD. */
  date: string;
  postUrl: string;
};

export type ComunicatoPdf = ComunicatoRef & { pdfUrl: string };

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} su ${url}`);
  return res.text();
}

function pad2(n: number | string): string {
  return String(n).padStart(2, "0");
}

/** Comunicati della sorgente pubblicati dal giorno `since` (YYYY-MM-DD). */
export async function listComunicati(
  source: LndSource,
  season: string,
  since: string,
): Promise<ComunicatoRef[]> {
  const listUrl = `${SITE}/${source.listPrefix}-${season}/`;
  const html = await fetchText(listUrl);
  const re = new RegExp(
    `${SITE.replace(/[.]/g, "\\.")}/cu_(\\d+)_${source.slug}_(\\d{1,2})_(\\d{1,2})_(\\d{4})(?:-\\d+)?/`,
    "gi",
  );
  const byUrl = new Map<string, ComunicatoRef>();
  for (const m of html.matchAll(re)) {
    const [postUrl, num, d, mo, y] = m;
    if (!postUrl || !num || !d || !mo || !y) continue;
    const date = `${y}-${pad2(mo)}-${pad2(d)}`;
    if (date < since) continue;
    byUrl.set(postUrl.toLowerCase(), {
      source,
      number: Number(num),
      date,
      postUrl,
    });
  }
  return [...byUrl.values()].sort((a, b) => b.number - a.number);
}

/**
 * PDF principale del comunicato. Gli allegati hanno nomi diversi
 * ("36TO_Programma-gare...", "CRPVA_Deroghe...") e vengono scartati;
 * scartati anche i risultati di altre delegazioni ricopiati in allegato
 * ("Cu_36_torino_..._Risultati_Giustiziasportiva.pdf" nel post di
 * Pinerolo), che sono doppioni.
 */
export async function findComunicatoPdf(
  ref: ComunicatoRef,
): Promise<ComunicatoPdf | null> {
  const html = await fetchText(ref.postUrl);
  const links = [
    ...html.matchAll(
      /https:\/\/piemontevda\.lnd\.it\/wp-content\/uploads\/[^"'\s<>]+?\.pdf/gi,
    ),
  ].map((m) => m[0]);
  const prefix = `cu_${ref.number}_${ref.source.slug}_`;
  const main = links.find((u) => {
    const file = decodeURIComponent(u.split("/").pop() ?? "").toLowerCase();
    return file.startsWith(prefix) && !file.includes("risultati");
  });
  return main ? { ...ref, pdfUrl: main } : null;
}

export async function downloadPdfText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} su ${url}`);
  // verbosity 0 = solo errori: i PDF LND generano centinaia di warning
  // innocui sui font TrueType ("TT: undefined function") che
  // intaserebbero i log di Vercel.
  const pdf = await getDocumentProxy(new Uint8Array(await res.arrayBuffer()), {
    verbosity: 0,
  });
  const { text } = await extractText(pdf, { mergePages: true });
  return text;
}

export type LndResultLine = {
  home: string;
  away: string;
  /** null se la gara è in attesa di omologa (es. "Del. GS"). */
  scoreHome: number | null;
  scoreAway: number | null;
  girone: string | null;
  giornata: number | null;
  fase: "A" | "R" | null;
  /** Data gara (YYYY-MM-DD): dalla nota "disputata il" o dal contesto "GARE DEL". */
  garaDate: string | null;
  /** True se la data viene da una nota "disputata il" (affidabile). */
  garaDateExact: boolean;
  raw: string;
  comunicato: ComunicatoPdf;
};

const RE_GARE_DEL = /GARE DEL\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/i;
const RE_GIRONE = /^GIRONE\s+(\S+)\s+-\s+(\d+)\s+Giornata\s+-\s+([AR])\b/i;
const RE_DISPUTATA =
  /^\((\d+)\)\s*-\s*disputata il\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/i;
const RE_MARKER = /^\((\d+)\)\s*/;
const RE_SCORE = /^(.+?)\s+-\s+(.+?)\s+(\d{1,2})\s+-\s+(\d{1,2})\s*(?:\S.*)?$/;
/** Gara giocata ma risultato non ancora omologato dal Giudice Sportivo. */
const RE_PENDING = /\s+Del\.?\s*G\.?\s*S\.?\s*$/i;

function toIsoDate(d: string, m: string, y: string): string {
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

type ParsedPair = {
  marker: string | null;
  home: string;
  away: string;
  scoreHome: number | null;
  scoreAway: number | null;
};

/**
 * Riga "CASA - OSPITE g - g" (o "... Del. GS") con Orbassano esattamente
 * da un lato e due nomi riconoscibili. null per tutto il resto.
 */
function parsePair(line: string): ParsedPair | null {
  if (!/ORBASSANO/i.test(line)) return null;
  const markerMatch = RE_MARKER.exec(line);
  const body = markerMatch ? line.slice(markerMatch[0].length) : line;

  let home: string | undefined;
  let away: string | undefined;
  let scoreHome: number | null = null;
  let scoreAway: number | null = null;

  const sc = RE_SCORE.exec(body);
  if (sc?.[1] && sc[2] && sc[3] && sc[4]) {
    home = sc[1];
    away = sc[2];
    scoreHome = Number(sc[3]);
    scoreAway = Number(sc[4]);
  } else if (RE_PENDING.test(body)) {
    const [h, ...rest] = body.replace(RE_PENDING, "").split(" - ");
    home = h;
    away = rest.join(" - ");
  }
  if (!home || !away) return null;
  // Un frammento come "CALCIO" (resto di un nome andato a capo) si
  // normalizza a stringa vuota: non è un nome squadra.
  if (!norm(home) || !norm(away)) return null;
  // Esattamente uno dei due lati deve essere Orbassano.
  if (isOrbassano(home) === isOrbassano(away)) return null;
  return {
    marker: markerMatch?.[1] ?? null,
    home: home.trim(),
    away: away.trim(),
    scoreHome,
    scoreAway,
  };
}

/** La riga chiude un risultato (punteggio o "Del. GS" in fondo). */
const RE_ENDS_RESULT = /(?:\s\d{1,2}\s+-\s+\d{1,2}|Del\.?\s*G\.?\s*S\.?)\s*$/i;

/**
 * Righe risultato in cui compare Orbassano (come squadra, non come
 * "Oratorio Orbassano"). Le altre righe vengono ignorate subito.
 *
 * I nomi lunghi vanno a capo nel PDF:
 *   "(1) ORBASSANO CALCIO - ORATORIO ORBASSANO" + "CALCIO 3 - 2"
 *   "(2) ORATORIO ORBASSANO" + "CALCIO - ORBASSANO CALCIO 5 - 1"
 * Una riga che da sola non è un risultato viene unita alla successiva
 * se questa chiude un risultato e l'unione produce una coppia valida.
 */
export function parseOrbassanoResults(
  text: string,
  comunicato: ComunicatoPdf,
): LndResultLine[] {
  const out: LndResultLine[] = [];
  let garaDate: string | null = null;
  let girone: string | null = null;
  let giornata: number | null = null;
  let fase: "A" | "R" | null = null;
  // Righe del blocco corrente con marcatore "(n)": la nota "disputata
  // il" arriva DOPO il blocco e va riportata sulle righe marcate.
  let marked: { marker: string; line: LndResultLine }[] = [];

  const lines = text
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";

    const gd = RE_GARE_DEL.exec(line);
    if (gd?.[1] && gd[2] && gd[3]) {
      garaDate = toIsoDate(gd[1], gd[2], gd[3]);
      continue;
    }
    const gi = RE_GIRONE.exec(line);
    if (gi?.[1] && gi[2] && gi[3]) {
      girone = gi[1];
      giornata = Number(gi[2]);
      fase = gi[3].toUpperCase() === "R" ? "R" : "A";
      marked = [];
      continue;
    }
    const dis = RE_DISPUTATA.exec(line);
    if (dis?.[1] && dis[2] && dis[3] && dis[4]) {
      const exact = toIsoDate(dis[2], dis[3], dis[4]);
      for (const m of marked) {
        if (m.marker === dis[1]) {
          m.line.garaDate = exact;
          m.line.garaDateExact = true;
        }
      }
      continue;
    }
    let raw = line;
    let pair: ParsedPair | null = null;
    const next = lines[i + 1];
    if (!RE_ENDS_RESULT.test(line) && next && RE_ENDS_RESULT.test(next)) {
      const joined = `${line} ${next}`;
      pair = parsePair(joined);
      if (pair) {
        raw = joined;
        i++; // la riga successiva è stata consumata
      }
    }
    pair ??= parsePair(line);
    if (!pair) continue;

    const result: LndResultLine = {
      home: pair.home,
      away: pair.away,
      scoreHome: pair.scoreHome,
      scoreAway: pair.scoreAway,
      girone,
      giornata,
      fase,
      garaDate,
      garaDateExact: false,
      raw,
      comunicato,
    };
    out.push(result);
    if (pair.marker) marked.push({ marker: pair.marker, line: result });
  }
  return out;
}

/**
 * Stessa riga ripetuta in più comunicati (es. risultati della
 * delegazione ricopiati in un altro CU): ne tiene una sola, quella del
 * comunicato più recente.
 *
 * Il punteggio fa parte della chiave: due categorie diverse (U16 e U17)
 * possono avere nello stesso comunicato la stessa coppia, lo stesso
 * girone e la stessa giornata, e senza punteggio una delle due
 * sparirebbe. Il rovescio: una correzione di risultato produce due
 * righe per la stessa gara, e sync.ts la segnala come ambigua invece
 * di scegliere.
 */
export function dedupeResults(lines: LndResultLine[]): LndResultLine[] {
  const byKey = new Map<string, LndResultLine>();
  for (const l of lines) {
    const key = [
      norm(l.home),
      norm(l.away),
      l.girone ?? "",
      l.giornata ?? "",
      l.fase ?? "",
      l.scoreHome ?? "x",
      l.scoreAway ?? "x",
    ].join("|");
    const prev = byKey.get(key);
    if (!prev || l.comunicato.date > prev.comunicato.date) byKey.set(key, l);
  }
  return [...byKey.values()];
}

/** "CU n. 36 – Delegazione di Torino del 26/11/2026" */
export function describeComunicato(c: ComunicatoRef): string {
  const [y, m, d] = c.date.split("-");
  return `CU n. ${c.number} – ${c.source.label} del ${d}/${m}/${y}`;
}
