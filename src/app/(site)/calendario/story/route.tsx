import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { getRomeDateParts } from "@/lib/date";
import {
  loadWeeklyMatches,
  nearestWeekEntries,
  type BoardEntry,
} from "@/lib/weekly-matches";

/**
 * Story Instagram / Facebook (1080x1920) per portare i follower su
 * /calendario. Uso: ogni settimana si apre /calendario/story, si salva
 * l'immagine, la si pubblica come story e si aggiunge lo sticker Link
 * verso orbassanocalcio.com/calendario nella fascia libera sotto la
 * call to action (~1330-1650px: spazio anche per uno sticker
 * ingrandito, richiesta 2026-12-12).
 *
 * Formato "acchiappa click" (richiesta 2026-12-12): la story NON elenca
 * le partite. Mostra solo quante squadre giocano, quali categorie scendono in
 * campo e le domande a cui risponde il sito (contro chi, a che ora,
 * dove): l'unico modo per saperlo è toccare il link. Dati dallo stesso
 * blocco in testa a /calendario (lib/weekly-matches).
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
// Logo ufficiale 812x1000: proporzioni rispettate.
const LOGO_H = 270;
const LOGO_W = Math.round((LOGO_H * 812) / 1000);

const C = {
  surface0: "#0a1428",
  surface1: "#0f1d38",
  blue: "#213f8c",
  red: "#e91f22",
  gold: "#dfb16c",
  white: "#f5f7fa",
  inkMid: "#a8b5cc",
  border: "rgba(223,177,108,0.55)",
};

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
 * 7 giorni, altrimenti "Le prossime partite" (es. sosta natalizia con
 * alcune squadre già a gennaio).
 */
function rangeLabel(entries: BoardEntry[]): string {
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

function ArrowDown() {
  return (
    <svg width="30" height="36" viewBox="0 0 26 30" fill="none">
      <path
        d="M13 2v24M3 17l10 10 10-10"
        stroke={C.gold}
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export async function GET() {
  const [{ entries: allEntries }, black, extraBold, bold, ourLogo] = await Promise.all([
    loadWeeklyMatches(),
    readFile(join(process.cwd(), "font", "static", "BigShoulders-Black.ttf")),
    readFile(join(process.cwd(), "font", "static", "BigShoulders-ExtraBold.ttf")),
    readFile(join(process.cwd(), "font", "static", "BigShoulders-Bold.ttf")),
    readFile(join(process.cwd(), "public", "Logo_Orbassano_2K.png")),
  ]);

  // Solo la settimana più vicina (vedi nearestWeekEntries): niente
  // squadre che giocano dopo la sosta.
  const entries = nearestWeekEntries(allEntries);
  const total = entries.length;
  const chips = categoryChips(entries);
  // Il numerone conta le SQUADRE in campo (richiesta 2026-12-12), non le
  // partite: una squadra con due gare in settimana conta una volta sola.
  const teamsInCampo = new Set(entries.map((e) => e.team.slug)).size;
  const logoSrc = `data:image/png;base64,${ourLogo.toString("base64")}`;
  const bigNumber = String(teamsInCampo);
  // Una cifra: gigante. Due cifre: più piccolo per stare accanto al testo.
  const numberSize = bigNumber.length > 1 ? 340 : 440;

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
            "radial-gradient(circle at 30% 34%, rgba(33,63,140,0.7) 0%, transparent 52%), radial-gradient(circle at 90% 92%, rgba(233,31,34,0.28) 0%, transparent 45%)",
          fontFamily: "Big Shoulders",
          color: C.white,
        }}
      >
        {/* Testata */}
        <div style={{ position: "absolute", top: 250, left: SIDE, right: SIDE, display: "flex", alignItems: "center" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", fontSize: 30, fontWeight: 700, letterSpacing: 7, color: C.inkMid, textTransform: "uppercase" }}>
              Orbassano Calcio
            </div>
            <div style={{ display: "flex", fontSize: 42, fontWeight: 800, letterSpacing: 5, color: C.gold, textTransform: "uppercase" }}>
              {rangeLabel(entries)}
            </div>
          </div>
        </div>

        {total > 0 ? (
          <div style={{ position: "absolute", top: 380, left: SIDE, right: SIDE, display: "flex", flexDirection: "column" }}>
            {/* Numerone */}
            <div style={{ display: "flex", alignItems: "center", gap: 36, marginLeft: -10 }}>
              <div style={{ display: "flex", fontSize: numberSize, fontWeight: 900, lineHeight: 0.8 }}>
                {bigNumber}
              </div>
              <div style={{ display: "flex", flexDirection: "column", textTransform: "uppercase" }}>
                <div style={{ display: "flex", fontSize: 112, fontWeight: 900, lineHeight: 0.9 }}>
                  {teamsInCampo === 1 ? "Squadra" : "Squadre"}
                </div>
                <div style={{ display: "flex", fontSize: 112, fontWeight: 900, lineHeight: 0.9, color: C.red, marginTop: 18 }}>
                  In campo
                </div>
              </div>
            </div>

            {/* Categorie in campo, senza avversari */}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 40 }}>
              {chips.map((chip) => (
                <div
                  key={chip}
                  style={{
                    display: "flex",
                    padding: "10px 20px",
                    borderRadius: 999,
                    border: `3px solid ${C.border}`,
                    backgroundColor: C.surface1,
                    fontSize: 33,
                    fontWeight: 800,
                    letterSpacing: 2,
                    textTransform: "uppercase",
                  }}
                >
                  {chip}
                </div>
              ))}
            </div>

            {/* Le domande (la risposta è sul sito) + logo grande a destra */}
            <div style={{ display: "flex", alignItems: "center", marginTop: 36 }}>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                fontSize: 80,
                fontWeight: 900,
                lineHeight: 1,
                textTransform: "uppercase",
              }}
            >
              <div style={{ display: "flex" }}>
                Contro chi<span style={{ color: C.gold }}>?</span>
              </div>
              <div style={{ display: "flex" }}>
                A che ora<span style={{ color: C.gold }}>?</span>
              </div>
              <div style={{ display: "flex" }}>
                Dove<span style={{ color: C.gold }}>?</span>
              </div>
            </div>
            {/* Logo centrato nello spazio a destra delle domande (non
                attaccato al bordo: lasciava un buco al centro) */}
            <div style={{ display: "flex", flexGrow: 1, justifyContent: "center" }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- satori richiede <img> */}
              <img src={logoSrc} alt="" width={LOGO_W} height={LOGO_H} />
            </div>
            </div>

            {/* Call to action: sotto resta la fascia libera per lo sticker Link */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 18,
                marginTop: 44,
                fontSize: 50,
                fontWeight: 900,
                letterSpacing: 4,
                color: C.gold,
                textTransform: "uppercase",
              }}
            >
              Scoprilo sul sito
              <ArrowDown />
            </div>
          </div>
        ) : (
          <div
            style={{
              position: "absolute",
              top: 460,
              left: SIDE,
              right: SIDE,
              display: "flex",
              flexDirection: "column",
              fontSize: 150,
              fontWeight: 900,
              lineHeight: 0.9,
              textTransform: "uppercase",
            }}
          >
            <div style={{ display: "flex" }}>Settimana</div>
            <div style={{ display: "flex", color: C.red }}>di sosta</div>
          </div>
        )}

        {/* Firma: zona coperta dalla barra risposta, solo decorativa */}
        <div
          style={{
            position: "absolute",
            bottom: 100,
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
