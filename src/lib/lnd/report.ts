import { describeComunicato, type LndResultLine } from "./comunicati";
import { romeDate, type LndSyncReport, type SanityMatch } from "./sync";

/**
 * Report del sync risultati LND in HTML (email) e testo semplice (log,
 * script locale). Sezioni, in ordine di urgenza:
 * 1. risultati diversi da quelli inseriti a mano (da controllare);
 * 2. partite in calendario ancora senza risultato, con il motivo;
 * 3. righe dei comunicati non abbinate o ambigue;
 * 4. risultati inseriti automaticamente;
 * 5. errori di lettura del sito LND.
 */

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function itDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-");
  return `${d}/${m}/${y}`;
}

function opponentName(m: SanityMatch): string {
  return m.opponentClub?.shortName ?? m.opponentClub?.name ?? "avversario";
}

/** "Orbassano – Borgo Vittoria" con la squadra di casa a sinistra. */
function fixture(m: SanityMatch): string {
  const opp = opponentName(m);
  return m.home ? `Orbassano – ${opp}` : `${opp} – Orbassano`;
}

function score(h: number | null, a: number | null): string {
  return typeof h === "number" && typeof a === "number" ? `${h}-${a}` : "–";
}

function matchLabel(m: SanityMatch): string {
  return `${itDate(romeDate(m.date))} · ${m.team ?? "?"} · ${fixture(m)}`;
}

function lineLabel(l: LndResultLine): string {
  const g = l.giornata ? ` · girone ${l.girone ?? "?"}, ${l.giornata}ª ${l.fase === "R" ? "ritorno" : "andata"}` : "";
  return `${l.home} – ${l.away} ${score(l.scoreHome, l.scoreAway)}${g}`;
}

function cuLink(l: LndResultLine): string {
  return `<a href="${esc(l.comunicato.pdfUrl)}" style="color:#1d4ed8;">${esc(describeComunicato(l.comunicato))}</a>`;
}

type Section = { title: string; intro?: string; rows: string[]; textRows: string[] };

function buildSections(r: LndSyncReport): Section[] {
  const sections: Section[] = [];

  if (r.mismatches.length) {
    sections.push({
      title: `Risultati diversi dal comunicato (${r.mismatches.length})`,
      intro:
        "Sul sito c'è già un punteggio inserito a mano che non coincide con quello ufficiale. Non l'ho toccato: controlla e correggi da Studio se serve.",
      rows: r.mismatches.map(
        ({ match, line }) =>
          `<strong>${esc(matchLabel(match))}</strong><br>Sito: ${score(match.scoreHome, match.scoreAway)} · Comunicato: ${score(line.scoreHome, line.scoreAway)} — ${cuLink(line)}`,
      ),
      textRows: r.mismatches.map(
        ({ match, line }) =>
          `${matchLabel(match)} | sito ${score(match.scoreHome, match.scoreAway)} vs LND ${score(line.scoreHome, line.scoreAway)} | ${describeComunicato(line.comunicato)}`,
      ),
    });
  }

  if (r.notFound.length) {
    sections.push({
      title: `Partite senza risultato (${r.notFound.length})`,
      intro:
        "Partite giocate da almeno 6 giorni il cui risultato ufficiale non è ancora uscito nei comunicati LND. Puoi inserirlo a mano da Studio oppure attendere il prossimo comunicato.",
      rows: r.notFound.map(
        ({ match, reason }) =>
          `<strong>${esc(matchLabel(match))}</strong><br><span style="color:#626f8d;">${esc(reason)}</span>`,
      ),
      textRows: r.notFound.map(({ match, reason }) => `${matchLabel(match)} | ${reason}`),
    });
  }

  if (r.unmatched.length || r.ambiguous.length) {
    sections.push({
      title: `Righe del comunicato non abbinate (${r.unmatched.length + r.ambiguous.length})`,
      intro:
        "Risultati di Orbassano pubblicati negli ultimi 7 giorni che non ho potuto collegare con certezza a una partita del calendario (categoria non presente sul sito, partita mancante o dati non coerenti).",
      rows: [
        ...r.ambiguous.map(
          ({ line, reason }) =>
            `<strong>${esc(lineLabel(line))}</strong><br><span style="color:#626f8d;">${esc(reason)}</span> — ${cuLink(line)}`,
        ),
        ...r.unmatched.map(
          (l) =>
            `<strong>${esc(lineLabel(l))}</strong><br><span style="color:#626f8d;">nessuna partita corrispondente in calendario</span> — ${cuLink(l)}`,
        ),
      ],
      textRows: [
        ...r.ambiguous.map(({ line, reason }) => `${lineLabel(line)} | ${reason} | ${describeComunicato(line.comunicato)}`),
        ...r.unmatched.map((l) => `${lineLabel(l)} | nessuna partita in calendario | ${describeComunicato(l.comunicato)}`),
      ],
    });
  }

  if (r.written.length) {
    sections.push({
      title: `Risultati inseriti (${r.written.length})`,
      intro: r.applied
        ? "Pubblicati sul sito con stato \"Terminata\"."
        : "Anteprima: nessuna scrittura effettuata.",
      rows: r.written.map(
        ({ match, line }) =>
          `<strong>${esc(matchLabel(match))}</strong> &nbsp;${score(line.scoreHome, line.scoreAway)} — ${cuLink(line)}`,
      ),
      textRows: r.written.map(
        ({ match, line }) =>
          `${matchLabel(match)} | ${score(line.scoreHome, line.scoreAway)} | ${describeComunicato(line.comunicato)}`,
      ),
    });
  }

  if (r.errors.length) {
    sections.push({
      title: `Errori di lettura (${r.errors.length})`,
      intro:
        "Alcuni comunicati non sono stati letti: i risultati che contengono verranno cercati al prossimo giro.",
      rows: r.errors.map((e) => esc(e)),
      textRows: r.errors,
    });
  }
  return sections;
}

export function reportSubject(r: LndSyncReport): string {
  const parts: string[] = [];
  if (r.written.length) parts.push(`${r.written.length} inseriti`);
  if (r.mismatches.length) parts.push(`${r.mismatches.length} da controllare`);
  if (r.notFound.length) parts.push(`${r.notFound.length} senza risultato`);
  if (r.unmatched.length + r.ambiguous.length) {
    parts.push(`${r.unmatched.length + r.ambiguous.length} non abbinati`);
  }
  return `Risultati LND: ${parts.join(" · ") || "nessuna novità"}`;
}

export function renderReportHtml(r: LndSyncReport): string {
  const sections = buildSections(r);
  const body = sections
    .map(
      (s) => `<h2 style="margin:24px 0 6px;font-size:16px;color:#0A1428;">${esc(s.title)}</h2>
${s.intro ? `<p style="margin:0 0 10px;color:#3b4660;font-size:13px;">${esc(s.intro)}</p>` : ""}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
${s.rows.map((row) => `<tr><td style="padding:8px 0;border-top:1px solid #e1e6ee;font-size:13px;line-height:1.5;">${row}</td></tr>`).join("\n")}
</table>`,
    )
    .join("\n");
  const letti = r.comunicatiLetti.length
    ? `<p style="margin:24px 0 0;color:#626f8d;font-size:11px;">Comunicati letti: ${esc(r.comunicatiLetti.join(" · "))}</p>`
    : "";
  return `${body || "<p>Nessuna novità.</p>"}\n${letti}`;
}

export function renderReportText(r: LndSyncReport): string {
  if (r.skipped) return `Sync risultati LND saltato: ${r.skipped}.`;
  const out: string[] = [reportSubject(r), ""];
  for (const s of buildSections(r)) {
    out.push(`== ${s.title}`, ...s.textRows.map((t) => `  - ${t}`), "");
  }
  if (r.verified.length) {
    out.push(`== Già corretti sul sito (${r.verified.length})`);
    out.push(...r.verified.map(({ match }) => `  - ${matchLabel(match)} ${score(match.scoreHome, match.scoreAway)}`), "");
  }
  out.push(`Comunicati letti (${r.comunicatiLetti.length}): ${r.comunicatiLetti.join(" · ")}`);
  return out.join("\n");
}
