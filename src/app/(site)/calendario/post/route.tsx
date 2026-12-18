import { ImageResponse } from "next/og";
import {
  SOCIAL_COLORS as C,
  loadSocialAssets,
  loadWeeklySocialData,
  logoWidth,
} from "@/lib/weekly-social";

/**
 * Post feed Instagram / Facebook (1080x1350, 4:5) gemello della story
 * /calendario/story: stessi dati (lib/weekly-social), stesso formato
 * teaser senza elenco partite. Nel feed non c'è lo sticker Link: la
 * call to action rimanda al sito e al link in bio.
 *
 * La griglia profilo IG ritaglia il 4:5 in 3:4 (circa 34px per lato):
 * i contenuti stanno dentro SIDE=84.
 */

// Allineato a WEEKLY_MATCHES_REVALIDATE (segment config deve essere un
// letterale analizzabile staticamente).
export const revalidate = 1800;

const WIDTH = 1080;
const HEIGHT = 1350;
const SIDE = 84;
const LOGO_H = 250;
const LOGO_W = logoWidth(LOGO_H);

function BrandBar() {
  return (
    <div style={{ display: "flex", gap: 12, width: "100%" }}>
      <div style={{ display: "flex", flexGrow: 1, height: 10, backgroundColor: C.red }} />
      <div style={{ display: "flex", flexGrow: 1, height: 10, backgroundColor: C.blue }} />
    </div>
  );
}

export async function GET() {
  const [{ total, teamsInCampo, chips, range }, { fonts, logoSrc }] =
    await Promise.all([loadWeeklySocialData(), loadSocialAssets()]);

  const bigNumber = String(teamsInCampo);
  // Una cifra: gigante. Due cifre: più piccolo per stare accanto al testo.
  const numberSize = bigNumber.length > 1 ? 300 : 380;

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
            "radial-gradient(circle at 28% 36%, rgba(33,63,140,0.7) 0%, transparent 55%), radial-gradient(circle at 92% 96%, rgba(233,31,34,0.28) 0%, transparent 45%)",
          fontFamily: "Big Shoulders",
          color: C.white,
        }}
      >
        {/* Testata */}
        <div style={{ position: "absolute", top: 84, left: SIDE, right: SIDE, display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", fontSize: 30, fontWeight: 700, letterSpacing: 7, color: C.inkMid, textTransform: "uppercase" }}>
            Orbassano Calcio
          </div>
          <div style={{ display: "flex", fontSize: 44, fontWeight: 800, letterSpacing: 5, color: C.gold, textTransform: "uppercase" }}>
            {range}
          </div>
        </div>

        {total > 0 ? (
          <div style={{ position: "absolute", top: 225, left: SIDE, right: SIDE, display: "flex", flexDirection: "column" }}>
            {/* Numerone */}
            <div style={{ display: "flex", alignItems: "center", gap: 32, marginLeft: -8 }}>
              <div style={{ display: "flex", fontSize: numberSize, fontWeight: 900, lineHeight: 0.8 }}>
                {bigNumber}
              </div>
              <div style={{ display: "flex", flexDirection: "column", textTransform: "uppercase" }}>
                <div style={{ display: "flex", fontSize: 100, fontWeight: 900, lineHeight: 0.9 }}>
                  {teamsInCampo === 1 ? "Squadra" : "Squadre"}
                </div>
                <div style={{ display: "flex", fontSize: 100, fontWeight: 900, lineHeight: 0.9, color: C.red, marginTop: 14 }}>
                  In campo
                </div>
              </div>
            </div>

            {/* Categorie in campo, senza avversari */}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 36 }}>
              {chips.map((chip) => (
                <div
                  key={chip}
                  style={{
                    display: "flex",
                    padding: "9px 18px",
                    borderRadius: 999,
                    border: `3px solid ${C.border}`,
                    backgroundColor: C.surface1,
                    fontSize: 30,
                    fontWeight: 800,
                    letterSpacing: 2,
                    textTransform: "uppercase",
                  }}
                >
                  {chip}
                </div>
              ))}
            </div>

            {/* Le domande (la risposta è sul sito) + logo a destra */}
            <div style={{ display: "flex", alignItems: "center", marginTop: 34 }}>
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  fontSize: 72,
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
              <div style={{ display: "flex", flexGrow: 1, justifyContent: "center" }}>
                {/* eslint-disable-next-line @next/next/no-img-element -- satori richiede <img> */}
                <img src={logoSrc} alt="" width={LOGO_W} height={LOGO_H} />
              </div>
            </div>
          </div>
        ) : (
          <div
            style={{
              position: "absolute",
              top: 300,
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

        {/* Call to action: nel feed niente sticker, si rimanda al sito */}
        <div
          style={{
            position: "absolute",
            bottom: 64,
            left: SIDE,
            right: SIDE,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            textTransform: "uppercase",
          }}
        >
          <BrandBar />
          <div style={{ display: "flex", marginTop: 26, fontSize: 40, fontWeight: 800, letterSpacing: 4, color: C.gold }}>
            Scoprilo sul sito · link in bio
          </div>
          <div style={{ display: "flex", marginTop: 6, fontSize: 76, fontWeight: 900, letterSpacing: 1 }}>
            orbassanocalcio.com
          </div>
          <div style={{ display: "flex", marginTop: 18, fontSize: 30, fontWeight: 700, letterSpacing: 12, color: C.gold }}>
            Never give up
          </div>
        </div>
      </div>
    ),
    {
      width: WIDTH,
      height: HEIGHT,
      fonts,
      headers: {
        "X-Robots-Tag": "noindex",
        "Content-Disposition": 'inline; filename="orbassano-prossime-partite-post.png"',
      },
    },
  );
}
