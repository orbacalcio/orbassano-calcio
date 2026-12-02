/**
 * Normalizzazione dei nomi squadra LND e abbinamento ai `club` Sanity.
 *
 * Porting 1:1 della logica di `scripts/import-calendario-lnd.py` (norm,
 * is_orbassano, match_club): import calendari e sync risultati devono
 * riconoscere le stesse squadre allo stesso modo. Se aggiungi un alias
 * o una stopword qui, aggiungila anche nello script Python.
 */

/**
 * Parole che non distinguono un club dall'altro: vanno tolte prima del
 * confronto, altrimenti "Rosta Calcio" non aggancia "ROSTA CALCIO ASD".
 */
const STOPWORDS = new Set([
  "asd",
  "ssd",
  "acd",
  "usd",
  "calcio",
  "football",
  "club",
  "fc",
  "ac",
  "as",
  "polisportiva",
  "pol",
  "sportiva",
  "societa",
  "sport",
  "1919",
  "1920",
  "associazione",
  "dilettantistica",
]);

/**
 * Come si chiama la NOSTRA squadra nei comunicati, già normalizzato e
 * senza spazi. Confronto per UGUAGLIANZA, non per contenimento: nei
 * gironi provinciali c'è "ORATORIO ORBASSANO CALCIO", società diversa.
 */
const ORBASSANO_EXACT = new Set([
  "orbassano",
  "orbassanocalcio",
  "asdorbassanocalcio",
]);

/**
 * Abbreviazioni federali che il confronto non scioglie da solo: la
 * normalizzazione scarta le iniziali puntate, quindi "S.SECONDO A.S.D."
 * si riduce a "secondo" e non aggancia più "San Secondo".
 */
const ALIASES: Record<string, string> = {
  secondo: "san secondo",
  "sporting beiborg": "beiborg",
};

/** Nome squadra ridotto alla sola parte identificativa. */
export function norm(s: string | null | undefined): string {
  if (!s) return "";
  const plain = s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ");
  // Scarta i token di 1 carattere: le sigle puntate ("F.C.", "S.R.L.")
  // dopo la rimozione della punteggiatura si spezzano in lettere singole.
  return plain
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t))
    .join(" ");
}

export function isOrbassano(name: string): boolean {
  return ORBASSANO_EXACT.has(norm(name).replace(/ /g, ""));
}

/**
 * True se una sequenza di parole apre l'altra ("SPORTING P.R." ->
 * "Sporting Piscinese Riva") senza i falsi positivi del contenimento su
 * sottostringa ("VALLE DI SUSA" non deve agganciare "Susa Calcio").
 */
function prefixMatch(a: string, b: string): boolean {
  const ta = a.split(" ");
  const tb = b.split(" ");
  if (!ta.length || !tb.length) return false;
  const n = Math.min(ta.length, tb.length);
  for (let i = 0; i < n; i++) {
    if (ta[i] !== tb[i]) return false;
  }
  return true;
}

/** Soglia minima per il confronto a prefisso: evita collisioni di sigle corte. */
const PREFIX_MIN_LENGTH = 4;

export type ClubNames = {
  name?: string | null;
  shortName?: string | null;
};

/** True se il nome LND indica il club Sanity dato. */
export function clubMatches(lndName: string, club: ClubNames | null): boolean {
  if (!club) return false;
  let target = norm(lndName);
  if (!target) return false;
  target = ALIASES[target] ?? target;
  const fields = [norm(club.name), norm(club.shortName)].filter(Boolean);
  if (fields.includes(target)) return true;
  if (target.length < PREFIX_MIN_LENGTH) return false;
  return fields.some(
    (v) => v.length >= PREFIX_MIN_LENGTH && prefixMatch(target, v),
  );
}
