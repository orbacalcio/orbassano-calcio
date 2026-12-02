/**
 * Sync risultati dai comunicati LND, lanciato a mano.
 *
 * Stessa logica del cron /api/cron/lnd-risultati (src/lib/lnd/sync.ts),
 * utile per un'anteprima o per recuperare risultati senza aspettare il
 * giro serale.
 *
 * Uso:
 *   pnpm sync-risultati              # anteprima, non scrive nulla
 *   pnpm sync-risultati --apply      # scrive su Sanity
 *   pnpm sync-risultati --digest     # legge i comunicati anche se non
 *                                    # ci sono partite in sospeso
 *
 * Richiede in .env.local: NEXT_PUBLIC_SANITY_PROJECT_ID,
 * NEXT_PUBLIC_SANITY_DATASET, SANITY_API_READ_TOKEN e (con --apply)
 * SANITY_API_WRITE_TOKEN. Non invia email: il report esce a video.
 */
import { createClient } from "@sanity/client";
import { runLndSync } from "../src/lib/lnd/sync";
import { renderReportText } from "../src/lib/lnd/report";

const apply = process.argv.includes("--apply");
const forceDigest = process.argv.includes("--digest");

const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID;
const dataset = process.env.NEXT_PUBLIC_SANITY_DATASET;
const token = apply
  ? process.env.SANITY_API_WRITE_TOKEN
  : process.env.SANITY_API_READ_TOKEN;

if (!projectId || !dataset || !token) {
  console.error(
    `ERRORE: servono NEXT_PUBLIC_SANITY_PROJECT_ID, NEXT_PUBLIC_SANITY_DATASET e ${apply ? "SANITY_API_WRITE_TOKEN" : "SANITY_API_READ_TOKEN"} in .env.local`,
  );
  process.exit(1);
}

const client = createClient({
  projectId,
  dataset,
  token,
  apiVersion: "2024-01-01",
  useCdn: false,
  perspective: "raw",
});

async function main() {
  const report = await runLndSync({ client, apply, forceDigest });
  console.log(renderReportText(report));
  if (!apply && report.written.length) {
    console.log(
      "\nAnteprima: nessuna scrittura. Rilancia con --apply per pubblicare.",
    );
  }
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
