import { revalidateTag } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { renderEmailShell } from "@/lib/email-shell";
import {
  orariSubject,
  renderOrariHtml,
  renderOrariText,
  runOrariSync,
  shouldNotifyOrari,
} from "@/lib/lnd/orari";
import { sendTransactionalEmail } from "@/lib/mailer";
import { isWriteClientConfigured, sanityWriteClient } from "@/sanity/writeClient";

/**
 * Cron Vercel → sync date, orari e campi dai comunicati ufficiali LND.
 *
 * Logica in src/lib/lnd/orari.ts: legge gli allegati "programma gare",
 * "calendario gare", "variazioni" e "recuperi" (più le tabelle
 * variazioni nel testo dei comunicati) del C.R. Piemonte VdA e delle
 * delegazioni di Torino e Pinerolo, e aggiorna data/ora delle partite
 * in calendario (e il campo di gioco) quando differiscono da quelli ufficiali. Email di
 * report quando cambia qualcosa o c'è una riga da controllare.
 *
 * Pianificazione (vercel.json, UTC): 04:00 e 18:00 (a Roma 05/06 e
 * 19/20). Il sabato mattina giocano già le giovanili: le variazioni
 * pubblicate entro venerdì devono essere sul sito venerdì sera, con un
 * ultimo controllo all'alba prima delle prime partite.
 *
 * Auth: `Authorization: Bearer $CRON_SECRET` (come lnd-risultati).
 * Lancio manuale: ?dry=1 per l'anteprima senza scritture né email.
 */

export const maxDuration = 60;

/**
 * Destinatario report: SOLO LND_SYNC_NOTIFY_EMAIL (richiesta utente
 * 2026-12-12: le email orari non devono andare alla casella del club).
 * Niente fallback su CLUB_INBOX_EMAIL / info@: se manca, niente email
 * e un errore nei log.
 */
const NOTIFY_TO = process.env.LND_SYNC_NOTIFY_EMAIL?.trim() || null;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ ok: false, error: "CRON_SECRET non configurato" }, { status: 500 });
  }
  if (req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "Non autorizzato" }, { status: 401 });
  }
  const dry = req.nextUrl.searchParams.get("dry") === "1";
  if (!dry && !isWriteClientConfigured) {
    return NextResponse.json(
      { ok: false, error: "SANITY_API_WRITE_TOKEN non configurato" },
      { status: 500 },
    );
  }

  try {
    const report = await runOrariSync({ client: sanityWriteClient, apply: !dry });
    console.log(`[lnd-orari]\n${renderOrariText(report)}`);
    if (report.applied && report.changed.length) revalidateTag("match", "max");

    let emailed = false;
    if (!dry && shouldNotifyOrari(report) && !NOTIFY_TO) {
      console.error("[lnd-orari] LND_SYNC_NOTIFY_EMAIL non configurato: report non inviato");
    }
    if (!dry && shouldNotifyOrari(report) && NOTIFY_TO) {
      const subject = orariSubject(report);
      const res = await sendTransactionalEmail({
        to: NOTIFY_TO,
        subject,
        html: renderEmailShell({
          eyebrow: "Sync orari e campi LND",
          title: subject.replace(/^Orari e campi LND: /, ""),
          contentHtml: renderOrariHtml(report),
          footerNote:
            "Email automatica dal sito orbassanocalcio.com · fonte: comunicati ufficiali piemontevda.lnd.it · per bloccare una partita spunta 'Orario fissato a mano' in Studio",
        }),
        text: renderOrariText(report),
      });
      emailed = res.ok;
      if (!res.ok) console.error("[lnd-orari] email non inviata:", res.error);
    }

    return NextResponse.json({
      ok: true,
      dry,
      documenti: report.documentiLetti.length,
      changed: report.changed.length,
      verified: report.verified,
      unmatched: report.unmatched.length,
      ambiguous: report.ambiguous.length,
      errors: report.errors,
      emailed,
    });
  } catch (e) {
    console.error("[lnd-orari] errore:", e);
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}
