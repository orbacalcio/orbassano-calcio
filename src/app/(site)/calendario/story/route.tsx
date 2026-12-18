import { ImageResponse } from "next/og";
import {
  SOCIAL_COLORS as C,
  loadSocialAssets,
  loadWeeklySocialData,
  logoWidth,
} from "@/lib/weekly-social";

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
const LOGO_H = 270;
const LOGO_W = logoWidth(LOGO_H);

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
  const [{ total, teamsInCampo, chips, range }, { fonts, logoSrc }] =
    await Promise.all([loadWeeklySocialData(), loadSocialAssets()]);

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
              {range}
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
      fonts,
      headers: {
        "X-Robots-Tag": "noindex",
        "Content-Disposition": 'inline; filename="orbassano-prossime-partite.png"',
      },
    },
  );
}
