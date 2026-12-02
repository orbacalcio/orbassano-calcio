import { revalidateTag } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { renderEmailShell } from "@/lib/email-shell";
import {
  renderReportHtml,
  renderReportText,
  reportSubject,
} from "@/lib/lnd/report";
import { romeHour, runLndSync, shouldNotify } from "@/lib/lnd/sync";
import { sendTransactionalEmail } from "@/lib/mailer";
import { isWriteClientConfigured, sanityWriteClient } from "@/sanity/writeClient";

/**
 * Cron Vercel → sync risultati dai comunicati ufficiali LND.
 *
 * Logica in src/lib/lnd/sync.ts: legge i comunicati del C.R. Piemonte
 * VdA e delle delegazioni di Torino e Pinerolo, inserisce i risultati
 * mancanti nelle partite in calendario e manda un report email quando:
 * - ha inserito almeno un risultato, o
 * - ha trovato un punteggio del sito diverso da quello ufficiale, o
 * - è il riepilogo del mercoledì e ci sono partite in attesa di
 *   risultato ufficiale, righe non abbinate o errori.
 *
 * Pianificazione (vercel.json, orari UTC):
 * - ogni sera: giro normale;
 * - mercoledì 18:30 e 19:30 UTC con `?digest=mercoledi`: riepilogo
 *   settimanale alle 20:30 di Roma. I cron Vercel sono in UTC e Roma
 *   cambia offset con l'ora legale, quindi ci sono due cron e parte
 *   solo quello che cade nelle ore 20 di Roma (l'altro esce subito).
 *
 * Auth: Vercel manda `Authorization: Bearer $CRON_SECRET`. Senza
 * CRON_SECRET configurato la route rifiuta tutto.
 *
 * Lancio manuale (stessa auth):
 *   ?dry=1     anteprima, non scrive su Sanity e non manda email
 *   ?digest=1  forza lettura comunicati + riepilogo completo, a
 *              qualsiasi ora
 *
 * Env: CRON_SECRET, SANITY_API_WRITE_TOKEN, BREVO_API_KEY,
 * LND_SYNC_NOTIFY_EMAIL (destinatario report; default CLUB_INBOX_EMAIL,
 * poi info@orbassanocalcio.com).
 */

/** Ora di Roma in cui deve partire il riepilogo del mercoledì (20:30). */
const WEDNESDAY_DIGEST_ROME_HOUR = 20;

/** Lettura di ~20 PDF da 1-2 MB in parallelo limitato: margine ampio. */
export const maxDuration = 60;

const NOTIFY_TO =
  process.env.LND_SYNC_NOTIFY_EMAIL ??
  process.env.CLUB_INBOX_EMAIL ??
  "info@orbassanocalcio.com";

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json(
      { ok: false, error: "CRON_SECRET non configurato" },
      { status: 500 },
    );
  }
  if (req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "Non autorizzato" }, { status: 401 });
  }

  const params = req.nextUrl.searchParams;
  const dry = params.get("dry") === "1";
  const digestParam = params.get("digest");
  if (
    digestParam === "mercoledi" &&
    romeHour(new Date()) !== WEDNESDAY_DIGEST_ROME_HOUR
  ) {
    return NextResponse.json({
      ok: true,
      skipped: "cron gemello del riepilogo: non è l'ora giusta a Roma",
    });
  }
  const forceDigest = digestParam === "1" || digestParam === "mercoledi";

  if (!dry && !isWriteClientConfigured) {
    return NextResponse.json(
      { ok: false, error: "SANITY_API_WRITE_TOKEN non configurato" },
      { status: 500 },
    );
  }

  try {
    const report = await runLndSync({
      client: sanityWriteClient,
      apply: !dry,
      forceDigest,
    });
    console.log(`[lnd-risultati]\n${renderReportText(report)}`);

    // Il webhook Sanity rivalida già su ogni mutation; lo facciamo anche
    // qui per non dipendere dal webhook per i risultati.
    if (report.applied && report.written.length) {
      revalidateTag("match", "max");
    }

    let emailed = false;
    if (!dry && shouldNotify(report)) {
      const res = await sendTransactionalEmail({
        to: NOTIFY_TO,
        subject: reportSubject(report),
        html: renderEmailShell({
          eyebrow: "Sync risultati LND",
          title: reportSubject(report).replace(/^Risultati LND: /, ""),
          subtitle: report.isDigest ? "Riepilogo settimanale" : undefined,
          contentHtml: renderReportHtml(report),
          footerNote:
            "Email automatica dal sito orbassanocalcio.com · fonte: comunicati ufficiali piemontevda.lnd.it",
        }),
        text: renderReportText(report),
      });
      emailed = res.ok;
      if (!res.ok) console.error("[lnd-risultati] email non inviata:", res.error);
    }

    return NextResponse.json({
      ok: true,
      dry,
      skipped: report.skipped,
      digest: report.isDigest,
      comunicati: report.comunicatiLetti.length,
      written: report.written.length,
      verified: report.verified.length,
      mismatches: report.mismatches.length,
      notFound: report.notFound.length,
      unmatched: report.unmatched.length + report.ambiguous.length,
      errors: report.errors,
      emailed,
    });
  } catch (e) {
    console.error("[lnd-risultati] errore:", e);
    return NextResponse.json(
      { ok: false, error: (e as Error).message },
      { status: 500 },
    );
  }
}
