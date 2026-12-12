/**
 * Sync orari dai comunicati LND (programma gare / variazioni), lanciato
 * a mano. Stessa logica del cron /api/cron/lnd-orari
 * (src/lib/lnd/orari.ts).
 *
 * Uso:
 *   pnpm sync-orari            # anteprima, non scrive nulla
 *   pnpm sync-orari --apply    # scrive su Sanity
 *
 * Richiede in .env.local: NEXT_PUBLIC_SANITY_PROJECT_ID,
 * NEXT_PUBLIC_SANITY_DATASET, SANITY_API_READ_TOKEN e (con --apply)
 * SANITY_API_WRITE_TOKEN. Non invia email: il report esce a video.
 */
import { createClient } from "@sanity/client";
import { renderOrariText, runOrariSync } from "../src/lib/lnd/orari";

const apply = process.argv.includes("--apply");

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
  const report = await runOrariSync({ client, apply });
  console.log(renderOrariText(report));
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
