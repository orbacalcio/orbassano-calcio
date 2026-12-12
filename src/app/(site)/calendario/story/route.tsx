import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { getRomeDateParts } from "@/lib/date";
import { loadWeeklyMatches, type BoardEntry } from "@/lib/weekly-matches";

/**
 * Story Instagram / Facebook (1080x1920) con le prossime partite della
 * settimana, generata dagli stessi dati del blocco in testa a
 * /calendario. Uso: ogni settimana si apre /calendario/story, si salva
 * l'immagine, la si pubblica come story e si aggiunge lo sticker Link
 * verso orbassanocalcio.com/calendario nello spazio libero sotto la
 * call to action.
 *
 * Scelta editoriale "teaser": la story mostra squadra, giorno,
 * avversario e casa/trasferta ma NON orari e campi, che sono il motivo
 * per toccare il link e arrivare sul sito.
 *
 * Zone di sicurezza IG/FB: i primi ~250px (barra profilo) e gli ultimi
 * ~340px (barra risposta) restano senza contenuti informativi.
 */

// Allineato a WEEKLY_MATCHES_REVALIDATE (segment config deve essere un
// letterale analizzabile staticamente).
export const revalidate = 1800;

const WIDTH = 1080;
const HEIGHT = 1920;
const SIDE = 72;
const ROWS_TOP = 680;
const ROWS_BOTTOM = 1340;
const ROW_GAP = 12;
const MAX_ROWS = 9;

const C = {
  surface0: "#0a1428",
  surface1: "#0f1d38",
  blue: "#213f8c",
  red: "#e91f22",
  gold: "#dfb16c",
  white: "#f5f7fa",
  inkMid: "#a8b5cc",
  border: "rgba(168,181,204,0.22)",
};

const DAYS = ["DOM", "LUN", "MAR", "MER", "GIO", "VEN", "SAB"];
const DAYS_LONG = ["Domenica", "Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato"];
const MONTHS_SHORT = ["GEN", "FEB", "MAR", "APR", "MAG", "GIU", "LUG", "AGO", "SET", "OTT", "NOV", "DIC"];
const MONTHS_LONG = [
  "gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno",
  "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre",
];
const DAY_MS = 24 * 60 * 60 * 1000;


/**
 * Logo avversario come data URI PNG. Le URL Sanity passano dalla image
 * pipeline (fm=png: satori non legge WebP). Se il download fallisce il
 * logo diventa null e la riga mostra il monogramma: un logo rotto non
 * deve far fallire l'intera immagine.
 */
async function fetchLogoDataUri(url: string | null | undefined): Promise<string | null> {
  if (!url) return null;
  try {
    const src = url.includes("cdn.sanity.io")
      ? `${url}${url.includes("?") ? "&" : "?"}w=160&h=160&fit=max&fm=png`
      : url;
    const res = await fetch(src, { next: { revalidate: 86400 } });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "";
    if (!/image\/(png|jpe?g)/.test(type)) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:${type};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

function monogram(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "") + (words[1]?.[0] ?? "")).toUpperCase() || "—";
}

/** Utc-midnight del giorno italiano (per confronti fra giorni). */
function romeDayStamp(iso: string): number {
  const { year, month, day } = getRomeDateParts(iso);
  return Date.UTC(year, month, day);
}

/**
 * Eyebrow con l'intervallo date: "Weekend 12–13 dicembre" se tutte le
 * partite sono fra sabato e domenica consecutivi, "Dal 15 al 20
 * dicembre" se stanno in 7 giorni, altrimenti un'etichetta generica
 * (es. sosta natalizia con alcune squadre gia' a gennaio).
 */
function rangeLabel(entries: BoardEntry[]): string {
  const dated = entries.filter((e) => !e.match.isDateTbd).map((e) => e.match.date);
  if (dated.length === 0) return "Il programma rossoblù";
  const stamps = dated.map(romeDayStamp);
  const min = Math.min(...stamps);
  const max = Math.max(...stamps);
  if (max - min > 6 * DAY_MS) return "Il programma rossoblù";
  const a = new Date(min);
  const b = new Date(max);
  const dayA = a.getUTCDate();
  const dayB = b.getUTCDate();
  const monthA = MONTHS_LONG[a.getUTCMonth()] ?? "";
  const monthB = MONTHS_LONG[b.getUTCMonth()] ?? "";
  const allWeekend = dated.every((iso) => {
    const wd = getRomeDateParts(iso).weekday;
    return wd === 0 || wd === 6;
  });
  if (min === max) return `${DAYS_LONG[a.getUTCDay()] ?? ""} ${dayA} ${monthA}`;
  const span = monthA === monthB ? `${dayA}–${dayB} ${monthB}` : `${dayA} ${monthA} – ${dayB} ${monthB}`;
  if (allWeekend && max - min <= DAY_MS) return `Weekend ${span}`;
  return monthA === monthB
    ? `Dal ${dayA} al ${dayB} ${monthB}`
    : `Dal ${dayA} ${monthA} al ${dayB} ${monthB}`;
}

type Row = {
  key: string;
  team: string;
  opponent: string;
  logo: string | null;
  home: boolean;
  tbd: boolean;
  dow: string;
  day: string;
  month: string;
};

function DateBlock({ row, height }: { row: Row; height: number }) {
  const big = Math.round(Math.min(64, height * 0.46));
  const small = Math.round(Math.min(22, height * 0.17));
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        width: Math.round(height * 1.05),
        height: "100%",
        backgroundColor: C.blue,
        borderLeft: `6px solid ${C.gold}`,
        color: C.white,
        gap: 2,
      }}
    >
      {row.tbd ? (
        <div style={{ display: "flex", fontSize: big * 0.7, fontWeight: 900 }}>TBD</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
          <div style={{ display: "flex", fontSize: small, fontWeight: 700, color: C.inkMid, letterSpacing: 2 }}>
            {row.dow}
          </div>
          <div style={{ display: "flex", fontSize: big, fontWeight: 900, lineHeight: 1 }}>{row.day}</div>
          <div style={{ display: "flex", fontSize: small, fontWeight: 700, color: C.inkMid, letterSpacing: 2 }}>
            {row.month}
          </div>
        </div>
      )}
    </div>
  );
}

function MatchRow({ row, height }: { row: Row; height: number }) {
  const logoBox = Math.round(Math.min(96, height * 0.66));
  const teamSize = Math.round(Math.min(40, height * 0.3));
  const oppSize = Math.round(Math.min(50, height * 0.37));
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        height,
        backgroundColor: C.surface1,
        border: `2px solid ${C.border}`,
        borderRadius: 18,
        overflow: "hidden",
      }}
    >
      <DateBlock row={row} height={height} />
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          flexGrow: 1,
          paddingLeft: 28,
          paddingRight: 16,
          gap: 4,
          minWidth: 0,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ display: "flex", color: C.gold, fontSize: teamSize, fontWeight: 800, letterSpacing: 2, textTransform: "uppercase" }}>
            {row.team}
          </div>
          <div
            style={{
              display: "flex",
              fontSize: Math.round(teamSize * 0.55),
              fontWeight: 800,
              letterSpacing: 2,
              padding: "3px 10px",
              borderRadius: 6,
              color: row.home ? C.surface0 : C.white,
              backgroundColor: row.home ? C.gold : "transparent",
              border: row.home ? `2px solid ${C.gold}` : `2px solid ${C.inkMid}`,
            }}
          >
            {row.home ? "IN CASA" : "TRASFERTA"}
          </div>
        </div>
        <div style={{ display: "flex", color: C.white, fontSize: oppSize, fontWeight: 800, textTransform: "uppercase", lineHeight: 1.05 }}>
          vs {row.opponent}
        </div>
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: logoBox,
          height: logoBox,
          marginRight: 24,
          borderRadius: 14,
          backgroundColor: C.white,
          flexShrink: 0,
        }}
      >
        {row.logo ? (
          // eslint-disable-next-line @next/next/no-img-element -- satori richiede <img>
          <img src={row.logo} alt="" width={logoBox - 16} height={logoBox - 16} style={{ objectFit: "contain" }} />
        ) : (
          <div style={{ display: "flex", color: C.surface0, fontSize: logoBox * 0.36, fontWeight: 900 }}>
            {monogram(row.opponent)}
          </div>
        )}
      </div>
    </div>
  );
}

export async function GET() {
  const [{ entries }, black, extraBold, bold, ourLogo] = await Promise.all([
    loadWeeklyMatches(),
    readFile(join(process.cwd(), "font", "static", "BigShoulders-Black.ttf")),
    readFile(join(process.cwd(), "font", "static", "BigShoulders-ExtraBold.ttf")),
    readFile(join(process.cwd(), "font", "static", "BigShoulders-Bold.ttf")),
    readFile(join(process.cwd(), "public", "Logo_Orbassano_2K.png")),
  ]);

  const shown = entries.slice(0, MAX_ROWS);
  const hidden = entries.length - shown.length;
  const rows: Row[] = await Promise.all(
    shown.map(async (e, i) => {
      const club = e.match.opponent?.club ?? null;
      const tbdOpponent = Boolean(e.match.isOpponentTbd) || !club;
      const parts = getRomeDateParts(e.match.date);
      return {
        key: `${e.match._id}-${i}`,
        team: e.team.label,
        opponent: tbdOpponent ? "Da definire" : club.shortName ?? club.name ?? "Da definire",
        logo: tbdOpponent ? null : await fetchLogoDataUri(club.logo),
        home: e.match.home,
        tbd: Boolean(e.match.isDateTbd),
        dow: DAYS[parts.weekday] ?? "",
        day: String(parts.day).padStart(2, "0"),
        month: MONTHS_SHORT[parts.month] ?? "",
      };
    }),
  );

  const slots = Math.max(rows.length, 5);
  const rowHeight = Math.min(
    150,
    Math.floor((ROWS_BOTTOM - ROWS_TOP - (slots - 1) * ROW_GAP) / slots),
  );
  const logoSrc = `data:image/png;base64,${ourLogo.toString("base64")}`;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          position: "relative",
          backgroundColor: C.surface0,
          backgroundImage:
            "radial-gradient(circle at 50% 22%, rgba(33,63,140,0.55) 0%, transparent 55%), radial-gradient(circle at 85% 95%, rgba(233,31,34,0.22) 0%, transparent 45%)",
          fontFamily: "Big Shoulders",
          color: C.white,
        }}
      >
        {/* Testata: logo + eyebrow */}
        <div style={{ position: "absolute", top: 250, left: SIDE, right: SIDE, display: "flex", alignItems: "center", gap: 28 }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- satori richiede <img> */}
          <img src={logoSrc} alt="" width={89} height={110} />
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", fontSize: 30, fontWeight: 700, letterSpacing: 7, color: C.inkMid, textTransform: "uppercase" }}>
              Orbassano Calcio
            </div>
            <div style={{ display: "flex", fontSize: 40, fontWeight: 800, letterSpacing: 5, color: C.gold, textTransform: "uppercase" }}>
              {rangeLabel(shown)}
            </div>
          </div>
        </div>

        {/* Titolo */}
        <div
          style={{
            position: "absolute",
            top: 395,
            left: SIDE,
            right: SIDE,
            display: "flex",
            flexDirection: "column",
            fontSize: 132,
            fontWeight: 900,
            lineHeight: 0.9,
            textTransform: "uppercase",
          }}
        >
          <div style={{ display: "flex" }}>Le prossime</div>
          <div style={{ display: "flex" }}>partite</div>
        </div>

        {/* Partite */}
        <div
          style={{
            position: "absolute",
            top: ROWS_TOP,
            left: SIDE,
            right: SIDE,
            display: "flex",
            flexDirection: "column",
            gap: ROW_GAP,
          }}
        >
          {rows.length === 0 ? (
            <div style={{ display: "flex", fontSize: 48, fontWeight: 700, color: C.inkMid, textTransform: "uppercase" }}>
              Settimana di sosta
            </div>
          ) : (
            rows.map((row) => <MatchRow key={row.key} row={row} height={rowHeight} />)
          )}
          {hidden > 0 && (
            <div style={{ display: "flex", fontSize: 32, fontWeight: 800, color: C.gold, textTransform: "uppercase", letterSpacing: 3 }}>
              + {hidden} {hidden === 1 ? "altra partita" : "altre partite"} sul sito
            </div>
          )}
        </div>

        {/* Call to action: lo sticker Link va posizionato subito sotto,
            nella fascia libera 1450-1580 */}
        <div
          style={{
            position: "absolute",
            top: 1370,
            left: SIDE,
            right: SIDE,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 4,
          }}
        >
          <div style={{ display: "flex", fontSize: 44, fontWeight: 900, letterSpacing: 3, textTransform: "uppercase" }}>
            Orari e campi sul sito
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 30, fontWeight: 800, letterSpacing: 4, color: C.gold, textTransform: "uppercase" }}>
            Tocca il link
            <svg width="26" height="30" viewBox="0 0 26 30" fill="none">
              <path d="M13 2v24M3 17l10 10 10-10" stroke={C.gold} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        </div>

        {/* Firma: zona coperta dalla barra risposta, solo decorativa */}
        <div
          style={{
            position: "absolute",
            bottom: 150,
            left: 0,
            right: 0,
            display: "flex",
            justifyContent: "center",
            fontSize: 120,
            fontWeight: 900,
            letterSpacing: 2,
            textTransform: "uppercase",
          }}
        >
          <span style={{ color: C.red }}>Never</span>
          <span style={{ color: C.blue, marginLeft: 28, marginRight: 28 }}>give</span>
          <span style={{ color: C.red }}>up</span>
        </div>
      </div>
    ),
    {
      width: WIDTH,
      height: HEIGHT,
      fonts: [
        { name: "Big Shoulders", data: bold, weight: 700, style: "normal" },
        { name: "Big Shoulders", data: extraBold, weight: 800, style: "normal" },
        { name: "Big Shoulders", data: black, weight: 900, style: "normal" },
      ],
      headers: {
        "X-Robots-Tag": "noindex",
        "Content-Disposition": 'inline; filename="orbassano-prossime-partite.png"',
      },
    },
  );
}
