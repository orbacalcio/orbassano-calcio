import { sanityClient } from "./client";
import {
  activeFacilitySlugsQuery,
  activePartnersCountQuery,
  activeTeamSlugsQuery,
  allActiveSponsorsQuery,
  allNewsQuery,
  allNewsSlugsQuery,
  allPlayersForSitemapQuery,
  allTeamSlugsQuery,
  clubOfficialsQuery,
  facilitiesQuery,
  galleriesPaginatedQuery,
  galleriesTotalCountQuery,
  galleryBySlugQuery,
  latestGalleryQuery,
  allGallerySlugsQuery,
  lastMatchesByTeamSlugsQuery,
  upcomingMatchesByTeamSlugsQuery,
  mainSponsorsQuery,
  technicalStaffQuery,
  matchesBySettoreGiovanileQuery,
  matchesByTeamSlugQuery,
  nextMatchesByTeamSlugsQuery,
  newsBySlugQuery,
  openDaysQuery,
  playerBySlugQuery,
  riferimentiOperativiQuery,
  scuolaCalcioHomeQuery,
  scuolaCalcioInformazioniQuery,
  scuolaCalcioIscrivitiQuery,
  scuolaCalcioProgrammaQuery,
  settingsQuery,
  archivePastMatchesByTeamQuery,
  settoreGiovanileSeasonsQuery,
  teamBySlugQuery,
  teamSeasonsListQuery,
  teamsByCategoryQuery,
  teamsListQuery,
  timelineEventsQuery,
  tournamentsQuery,
  trasparenza5x1000Query,
} from "./queries";
import type { PortableTextBlock } from "@portabletext/react";

/**
 * Helper di fetch riusabili. Vivono in moduli server-only (lato AppShell
 * e pagine app/). Quando i tag matchano un webhook revalidate, Next 16
 * ricarica i tag e questi helper restituiscono dati freschi al prossimo
 * render del shell.
 */

export type MainSponsor = {
  _id: string;
  name: string;
  website: string | null;
  logo: string | null;
  logoMonochrome: string | null;
};

export async function fetchMainSponsors(): Promise<MainSponsor[]> {
  try {
    const data = await sanityClient.fetch(
      mainSponsorsQuery,
      {},
      { next: { tags: ["sponsor"] } },
    );
    return (data ?? []) as MainSponsor[];
  } catch {
    return [];
  }
}

// ---------- Staff tecnico club-wide -------------------------------------------------

export type TechnicalStaffTier =
  | "1-direzione"
  | "2-allenatori"
  | "3-preparatori"
  | "4-medico"
  | "5-logistica";

export type TechnicalStaffMember = {
  _id: string;
  name: string;
  role: string;
  tier: TechnicalStaffTier | null;
};

export async function fetchTechnicalStaff(): Promise<TechnicalStaffMember[]> {
  try {
    const data = await sanityClient.fetch(
      technicalStaffQuery,
      {},
      { next: { tags: ["technicalStaff"] } },
    );
    return (data ?? []) as TechnicalStaffMember[];
  } catch {
    return [];
  }
}

// ---------- Squadre ------------------------------------------------------------------

export type TeamCategory =
  | "Prima Squadra"
  | "Juniores"
  | "Settore Giovanile"
  | "Scuola Calcio";

export type TeamSummary = {
  _id: string;
  name: string;
  slug: string;
  category: TeamCategory;
  subcategory: string | null;
  season: string | null;
  league: string | null;
  group: string | null;
  heroImage: string | null;
  /** LQIP base64 (data:image/jpeg;base64,...) per blur placeholder. */
  heroImageLqip: string | null;
  playerCount: number;
};

export type StaffMember = {
  role: string;
  name: string;
  photo: string | null;
  photoLqip: string | null;
};

export type PlayerSummary = {
  _id: string;
  firstName: string;
  lastName: string;
  slug: string;
  birthYear: number | null;
  shirtNumber: number | null;
  role: string | null;
  foot: string | null;
  nationality: string | null;
  isCaptain: boolean | null;
  photo: string | null;
  photoLqip: string | null;
};

export type TeamDetail = {
  _id: string;
  name: string;
  /** Nome usato nelle MatchCard (homepage strip + pagina calendario).
   *  Default 'Orbassano Calcio' se vuoto. */
  displayName: string | null;
  slug: string;
  category: TeamCategory;
  subcategory: string | null;
  season: string | null;
  league: string | null;
  group: string | null;
  description: PortableTextBlock[] | null;
  heroImage: string | null;
  heroImageLqip: string | null;
  staff: StaffMember[] | null;
  players: PlayerSummary[];
};

export async function fetchTeamsList(): Promise<TeamSummary[]> {
  try {
    const data = await sanityClient.fetch(
      teamsListQuery,
      {},
      { next: { tags: ["team"] } },
    );
    return (data ?? []) as TeamSummary[];
  } catch (err) {
    console.error("[fetchTeamsList]", err);
    return [];
  }
}

export async function fetchTeamsByCategory(
  category: TeamCategory,
): Promise<TeamSummary[]> {
  try {
    const data = await sanityClient.fetch(
      teamsByCategoryQuery,
      { category },
      { next: { tags: ["team"] } },
    );
    return (data ?? []) as TeamSummary[];
  } catch (err) {
    console.error("[fetchTeamsByCategory]", err);
    return [];
  }
}

export async function fetchTeamBySlug(
  slug: string,
): Promise<TeamDetail | null> {
  try {
    const data = await sanityClient.fetch(
      teamBySlugQuery,
      { slug },
      { next: { tags: ["team", "player"] } },
    );
    return (data ?? null) as TeamDetail | null;
  } catch (err) {
    console.error("[fetchTeamBySlug]", { slug }, err);
    return null;
  }
}

// ---------- Giocatori ----------------------------------------------------------------

export type PlayerStats = {
  appearances?: number | null;
  goals?: number | null;
  assists?: number | null;
  yellowCards?: number | null;
  redCards?: number | null;
};

export type PlayerDetail = {
  _id: string;
  firstName: string;
  lastName: string;
  slug: string;
  birthYear: number | null;
  shirtNumber: number | null;
  role: string | null;
  foot: string | null;
  nationality: string | null;
  isCaptain: boolean | null;
  photo: string | null;
  photoLqip: string | null;
  photoAction: string | null;
  photoActionLqip: string | null;
  bio: PortableTextBlock[] | null;
  stats: PlayerStats | null;
  team: {
    _id: string;
    name: string;
    slug: string;
    category: TeamCategory;
    subcategory: string | null;
    season: string | null;
    league: string | null;
    group: string | null;
  } | null;
};

export async function fetchPlayerBySlug(
  slug: string,
): Promise<PlayerDetail | null> {
  try {
    const data = await sanityClient.fetch(
      playerBySlugQuery,
      { slug },
      { next: { tags: ["player"] } },
    );
    return (data ?? null) as PlayerDetail | null;
  } catch (err) {
    console.error("[fetchPlayerBySlug]", { slug }, err);
    return null;
  }
}

// ---------- Societa: timeline, organigramma, impianti -------------------------------

export type TimelineCategory =
  | "Fondazione"
  | "Promozione"
  | "Retrocessione"
  | "Trofeo"
  | "Fusione"
  | "Rifondazione"
  | "Storico";

export type TimelineEvent = {
  _id: string;
  year: number;
  /** Anno di fine periodo pluri-annuale (es. 1985-1992). Mutualmente
   *  esclusivo con `season`. Quando popolato, il display mostra il
   *  range `year - yearEnd` invece del solo `year`. */
  yearEnd: number | null;
  season: string | null;
  /** Override manuale dell'ordinamento. Quando valorizzato, sostituisce
   *  l'effective year calcolato dalla logica automatica. Permette
   *  posizionamento fine (decimale ammesso, es. 1991.5). */
  manualOrder: number | null;
  title: string;
  category: TimelineCategory | null;
  isHighlight: boolean | null;
  description: PortableTextBlock[] | null;
  /** URL esterno di approfondimento (Wikipedia, La Stampa, video).
   *  Render in card come bottone "Approfondisci" target=_blank. */
  externalLink: string | null;
  image: string | null;
  imageLqip: string | null;
};

/**
 * Anno effettivo per l'ordinamento timeline. Quattro casi (in ordine
 * di priorita'):
 *
 *  0) Evento con `manualOrder` (OVERRIDE manuale dell'admin):
 *     effective year = manualOrder. Decimali ammessi (es. 1991.5) per
 *     forzare posizioni intermedie senza toccare gli altri eventi.
 *
 *  1) Evento con `yearEnd` (PERIODO pluri-annuale, es. 1985-1992):
 *     effective year = yearEnd. Il periodo si chiude in quell'anno.
 *
 *  2) Evento con `season` (singola stagione, es. 2005-2006):
 *     effective year = secondo anno della stagione.
 *
 *  3) Evento PURO: effective year = year.
 *
 * Tie-breaker a parita' di effective year applicato in fetchTimelineEvents
 * (stagione > periodo > puro). manualOrder bypassa anche il tie-breaker
 * se due eventi hanno valori manualOrder diversi.
 */
function effectiveTimelineYear(event: TimelineEvent): number {
  if (typeof event.manualOrder === "number") return event.manualOrder;
  if (typeof event.yearEnd === "number") return event.yearEnd;
  if (event.season) {
    const matches = Array.from(event.season.matchAll(/(\d{4})/g));
    const endStr = matches[1]?.[1] ?? matches[0]?.[1];
    const parsed = endStr ? parseInt(endStr, 10) : Number.NaN;
    if (!Number.isNaN(parsed)) return parsed;
  }
  return event.year;
}

/**
 * Priorita' tie-breaker a parita' di effective year. Valore piu' BASSO
 * = posizione piu' alta nella lista. Logica cronologica:
 *
 *  0 = stagione (finisce a maggio/giugno dell'anno X)
 *  1 = periodo  (finisce piu' avanti nell'anno X, es. fine stagione del
 *                periodo + transizione estiva)
 *  2 = evento puro (luglio/agosto/oltre dell'anno X)
 *
 * Es. year=1992 con: stagione 1991-1992, periodo 1985-1992, evento puro
 * "Cambio denominazione 1992" -> ordine 1) stagione, 2) periodo,
 * 3) evento puro.
 */
function tieBreakerPriority(event: TimelineEvent): number {
  if (event.season) return 0;
  if (typeof event.yearEnd === "number") return 1;
  return 2;
}

export async function fetchTimelineEvents(): Promise<TimelineEvent[]> {
  try {
    const data = await sanityClient.fetch(
      timelineEventsQuery,
      {},
      { next: { tags: ["timelineEvent"] } },
    );
    const items = (data ?? []) as TimelineEvent[];
    // Re-sort lato server come safety net (vedi commento su
    // effectiveTimelineYear). Con dati corretti dalla migration
    // 11/05/2026 e validation di schema, questo passaggio e' un
    // no-op rispetto al sort GROQ `order(year asc)`.
    return [...items]
      .map((event, originalIndex) => ({ event, originalIndex }))
      .sort((a, b) => {
        const ay = effectiveTimelineYear(a.event);
        const by = effectiveTimelineYear(b.event);
        if (ay !== by) return ay - by;
        // Tie-breaker 3 livelli: stagione (0) < periodo (1) < puro (2).
        // Vedi commento su tieBreakerPriority per la logica cronologica.
        const ap = tieBreakerPriority(a.event);
        const bp = tieBreakerPriority(b.event);
        if (ap !== bp) return ap - bp;
        return a.originalIndex - b.originalIndex;
      })
      .map(({ event }) => event);
  } catch (err) {
    console.error("[fetchTimelineEvents]", err);
    return [];
  }
}

export type ClubOfficial = {
  _id: string;
  role: string;
  fullName: string;
  title: string | null;
};

export async function fetchClubOfficials(): Promise<ClubOfficial[]> {
  try {
    const data = await sanityClient.fetch(
      clubOfficialsQuery,
      {},
      { next: { tags: ["clubOfficial"] } },
    );
    return (data ?? []) as ClubOfficial[];
  } catch (err) {
    console.error("[fetchClubOfficials]", err);
    return [];
  }
}

export type FacilityImage = {
  url: string | null;
  lqip: string | null;
  alt: string | null;
};

export type Facility = {
  _id: string;
  name: string;
  eyebrow: string | null;
  slug: string | null;
  address: string | null;
  mapsUrl: string | null;
  description: PortableTextBlock[] | null;
  fields: string[] | null;
  gallery: FacilityImage[] | null;
};

export async function fetchFacilities(): Promise<Facility[]> {
  try {
    const data = await sanityClient.fetch(
      facilitiesQuery,
      {},
      { next: { tags: ["facility"] } },
    );
    return (data ?? []) as Facility[];
  } catch (err) {
    console.error("[fetchFacilities]", err);
    return [];
  }
}

// ---------- News --------------------------------------------------------------------

export type NewsCategory =
  | "Prima Squadra"
  | "Settore Giovanile"
  | "Scuola Calcio"
  | "Società"
  | "Sponsor";

export type NewsSummary = {
  _id: string;
  title: string;
  slug: { current: string } | null;
  category: NewsCategory | null;
  publishedAt: string | null;
  excerpt: string | null;
  cover: string | null;
  coverLqip: string | null;
  isPinned: boolean | null;
  author?: string | null;
};

export type NewsGalleryImage = {
  url: string | null;
  lqip: string | null;
  width: number | null;
  height: number | null;
  alt: string | null;
  caption: string | null;
};

export type NewsVideoAsset = {
  public_id: string | null;
  secure_url: string | null;
  format: string | null;
  width: number | null;
  height: number | null;
  resource_type: string | null;
  duration: number | null;
};

export type NewsDetail = {
  _id: string;
  title: string;
  slug: string;
  category: NewsCategory | null;
  publishedAt: string | null;
  excerpt: string | null;
  cover: string | null;
  coverLqip: string | null;
  body: PortableTextBlock[] | null;
  video: NewsVideoAsset | null;
  gallery: NewsGalleryImage[] | null;
  author: string | null;
  isPinned: boolean | null;
  originalArticleUrl: string | null;
};

export async function fetchAllNews(): Promise<NewsSummary[]> {
  try {
    const data = await sanityClient.fetch(
      allNewsQuery,
      {},
      { next: { tags: ["news"] } },
    );
    return (data ?? []) as NewsSummary[];
  } catch (err) {
    console.error("[fetchAllNews]", err);
    return [];
  }
}

export async function fetchNewsBySlug(
  slug: string,
): Promise<NewsDetail | null> {
  try {
    const data = await sanityClient.fetch(
      newsBySlugQuery,
      { slug },
      { next: { tags: ["news"] } },
    );
    return (data ?? null) as NewsDetail | null;
  } catch (err) {
    console.error("[fetchNewsBySlug]", { slug }, err);
    return null;
  }
}

export async function fetchAllNewsSlugs(): Promise<string[]> {
  try {
    const data = await sanityClient.fetch(
      allNewsSlugsQuery,
      {},
      { next: { tags: ["news"] } },
    );
    return ((data ?? []) as Array<{ slug: string }>)
      .map((s) => s.slug)
      .filter(Boolean);
  } catch (err) {
    console.error("[fetchAllNewsSlugs]", err);
    return [];
  }
}

export async function fetchAllTeamSlugs(): Promise<string[]> {
  try {
    const data = await sanityClient.fetch(
      allTeamSlugsQuery,
      {},
      { next: { tags: ["team"] } },
    );
    return ((data ?? []) as Array<{ slug: string }>)
      .map((s) => s.slug)
      .filter(Boolean);
  } catch (err) {
    console.error("[fetchAllTeamSlugs]", err);
    return [];
  }
}

export type PlayerSitemapEntry = {
  slug: string;
  teamSlug: string;
  _updatedAt: string;
};

export async function fetchAllPlayersForSitemap(): Promise<
  PlayerSitemapEntry[]
> {
  try {
    const data = await sanityClient.fetch(
      allPlayersForSitemapQuery,
      {},
      { next: { tags: ["player", "team"] } },
    );
    return (data ?? []) as PlayerSitemapEntry[];
  } catch (err) {
    console.error("[fetchAllPlayersForSitemap]", err);
    return [];
  }
}

// ---------- Sponsor (hub /sponsor + /sponsor/partner) -------------------------------

export type SponsorTier = "Main Sponsor" | "Official Sponsor" | "Corporate Partner";

export type SponsorSummary = {
  _id: string;
  name: string;
  website: string | null;
  logo: string | null;
  description: string | null;
};

export type PartnerSummary = SponsorSummary & {
  partnerBenefit: string | null;
  partnerBrochure: string | null;
};

export type ActiveSponsorsBundle = {
  main: SponsorSummary[];
  official: SponsorSummary[];
  partners: PartnerSummary[];
};

export async function fetchActiveSponsors(): Promise<ActiveSponsorsBundle> {
  try {
    const data = await sanityClient.fetch(
      allActiveSponsorsQuery,
      {},
      { next: { tags: ["sponsor"] } },
    );
    const result = (data ?? {}) as Partial<ActiveSponsorsBundle>;
    return {
      main: result.main ?? [],
      official: result.official ?? [],
      partners: result.partners ?? [],
    };
  } catch (err) {
    console.error("[fetchActiveSponsors]", err);
    return { main: [], official: [], partners: [] };
  }
}

/**
 * Slug delle squadre attive. Usato da drawer / footer / mappa per
 * nascondere link verso squadre disattivate (es. Scuola Calcio in
 * stand-by). Array invece di Set perche' va serializzato come prop
 * server → client (Set non e' serializzabile da Next).
 */
export async function fetchActiveTeamSlugs(): Promise<string[]> {
  try {
    const data = await sanityClient.fetch(
      activeTeamSlugsQuery,
      {},
      { next: { tags: ["team"] } },
    );
    return (data ?? []) as string[];
  } catch {
    return [];
  }
}

/**
 * Slug degli impianti attivi. Usato da impianti page per decidere
 * visibilita' di sezioni editorial (es. "Il Mazzola e i campioni"
 * CTA dipende dal Mazzola facility attivo).
 */
export async function fetchActiveFacilitySlugs(): Promise<string[]> {
  try {
    const data = await sanityClient.fetch(
      activeFacilitySlugsQuery,
      {},
      { next: { tags: ["facility"] } },
    );
    return (data ?? []) as string[];
  } catch {
    return [];
  }
}

/**
 * Helper leggero: ritorna true se esistono Corporate Partner attivi.
 * Usato da footer / sitemap / mappa-del-sito / pagina partner per
 * nascondere link e sezioni quando non c'è nulla da mostrare. Cache
 * tag "sponsor" in modo che il webhook revalidate aggiorni anche
 * questa info.
 */
export async function fetchHasActivePartners(): Promise<boolean> {
  try {
    const count = await sanityClient.fetch(
      activePartnersCountQuery,
      {},
      { next: { tags: ["sponsor"] } },
    );
    return typeof count === "number" && count > 0;
  } catch {
    return false;
  }
}

// ---------- Settings: storyNumbers (homepage) ---------------------------------------

export type StoryNumberItem = {
  value: number;
  prefix: string | null;
  suffix: string | null;
  label: string;
  caption: string | null;
};

export type StoryNumbersContent = {
  eyebrow: string | null;
  title: string | null;
  items: StoryNumberItem[];
};

export async function fetchStoryNumbers(): Promise<StoryNumbersContent> {
  try {
    const data = await sanityClient.fetch(
      settingsQuery,
      {},
      { next: { tags: ["settings"] } },
    );
    const settings = (data ?? {}) as {
      storyNumbersEyebrow?: string | null;
      storyNumbersTitle?: string | null;
      storyNumbersItems?: StoryNumberItem[] | null;
    };
    return {
      eyebrow: settings.storyNumbersEyebrow ?? null,
      title: settings.storyNumbersTitle ?? null,
      items: settings.storyNumbersItems ?? [],
    };
  } catch (err) {
    console.error("[fetchStoryNumbers]", err);
    return { eyebrow: null, title: null, items: [] };
  }
}

// ---------- Governance: Riferimenti operativi (Codice Etico All. B) ----------

export type DirettivoMember = {
  ruolo:
    | "Presidente"
    | "Vice-Presidente"
    | "Segretario"
    | "Tesoriere"
    | "Consigliere"
    | null;
  nome: string | null;
  email: string | null;
  delega: string | null;
};

export type RuoloOperativo = {
  nome: string | null;
  email: string | null;
};

export type SafeguardingResponsabile = RuoloOperativo & {
  inCarica: boolean | null;
  telefono: string | null;
};

export type CodiceEticoArchivioEntry = {
  versione: string | null;
  approvatoIl: string | null;
  sostituitoIl: string | null;
  pdf: string | null;
  note: string | null;
};

export type RiferimentiOperativi = {
  sedeLegale: string | null;
  codiceFiscale: string | null;
  partitaIva: string | null;
  affiliazioneFigc: string | null;
  emailSegreteria: string | null;
  direttivo: DirettivoMember[] | null;
  responsabileSafeguarding: SafeguardingResponsabile | null;
  referenteData: RuoloOperativo | null;
  responsabileGiovanile: RuoloOperativo | null;
  responsabilePrimaSquadra: RuoloOperativo | null;
  emailSegnalazioni: string | null;
  codiceEticoVersione: string | null;
  codiceEticoApprovatoIl: string | null;
  codiceEticoInVigoreDal: string | null;
  codiceEticoPdfUrl: string | null;
  codiceEticoArchivio: CodiceEticoArchivioEntry[] | null;
  ultimoAggiornamento: string | null;
};

export async function fetchRiferimentiOperativi(): Promise<RiferimentiOperativi | null> {
  try {
    const data = await sanityClient.fetch(
      riferimentiOperativiQuery,
      {},
      { next: { tags: ["riferimentiOperativi"] } },
    );
    return (data ?? null) as RiferimentiOperativi | null;
  } catch (err) {
    console.error("[fetchRiferimentiOperativi]", err);
    return null;
  }
}

// ---------- Governance: Rendicontazione 5x1000 -------------------------------

export type DestinazioneVoce = {
  voce: string | null;
  importo: number | null;
  descrizione: string | null;
};

export type Trasparenza5x1000Year = {
  _id: string;
  anno: number;
  importoRicevuto: number | null;
  numeroFirme: number | null;
  destinazione: DestinazioneVoce[] | null;
  documentazione: Array<{ url: string | null }> | null;
  note: string | null;
};

export async function fetchTrasparenza5x1000(): Promise<Trasparenza5x1000Year[]> {
  try {
    const data = await sanityClient.fetch(
      trasparenza5x1000Query,
      {},
      { next: { tags: ["trasparenza5x1000"] } },
    );
    return (data ?? []) as Trasparenza5x1000Year[];
  } catch (err) {
    console.error("[fetchTrasparenza5x1000]", err);
    return [];
  }
}

// ---------- Calendario / risultati partite (m5b) -----------------------------

export type MatchStatus =
  | "scheduled"
  | "live"
  | "finished"
  | "postponed"
  | "cancelled";

export type MatchCompetitionCategory =
  | "championship"
  | "cup"
  | "tournament"
  | "playoff"
  | "friendly";

export type MatchCompetition = {
  slug: string | null;
  shortName: string | null;
  name: string | null;
  season: string | null;
  group: string | null;
  category: MatchCompetitionCategory | null;
  defaultReportLink: string | null;
  externalRankingUrl: string | null;
  externalStatisticheUrl: string | null;
  logo: string | null;
};

export type MatchOpponentClub = {
  _id: string;
  name: string | null;
  shortName: string | null;
  slug: string | null;
  logo: string | null;
  websiteUrl: string | null;
  tuttocampoUrl: string | null;
  primaryColor: string | null;
};

export type MatchSummary = {
  _id: string;
  date: string;
  matchday: number | null;
  home: boolean;
  venue: string | null;
  /** Indirizzo campo (sync LND); assente nelle query che non lo proiettano. */
  venueAddress?: string | null;
  status: MatchStatus | null;
  scoreHome: number | null;
  scoreAway: number | null;
  reportLink: string | null;
  highlightsUrl: string | null;
  isOpponentTbd: boolean | null;
  isClosedDoors: boolean | null;
  isDateTbd: boolean | null;
  notes: string | null;
  /** Nome della NOSTRA squadra come va mostrato nella MatchCard
   *  (di solito 'Orbassano Calcio', vedi team.displayName). Null
   *  se la query non lo proietta — fallback a 'Orbassano Calcio'
   *  lato consumer. */
  ourTeamDisplayName: string | null;
  competition: MatchCompetition | null;
  opponent: { club: MatchOpponentClub | null } | null;
};

/**
 * Estende MatchSummary con teamSlug + teamName + teamDisplayName, per
 * le viste aggregate multi-team (es. calendario Settore Giovanile che
 * combina U14/U15/U16/U17). I match con teamSlug diverso vengono
 * renderizzati con badge squadra (es. "Allievi U17") accanto a
 * data/avversario; teamDisplayName e' il nome esteso usato come
 * "ourTeamName" nei loghi home/away.
 */
export type MatchAggregated = MatchSummary & {
  teamSlug: string;
  teamName: string;
  teamDisplayName: string | null;
};

/**
 * Tutte le partite di una squadra in una stagione, ordinate per data
 * ascendente. La pagina /squadre/[slug]/calendario filtra poi
 * client-side per tab (Prossime / Risultati / Tutte) + competition.
 *
 * @param slug    slug della squadra Orbassano (es. "prima-squadra")
 * @param season  stringa stagione (es. "2026/2027"). Da team.season
 *                con fallback a settings.currentSeason.
 */
/**
 * Lista stagioni disponibili per una squadra (distinct su
 * competition.season). Ordinate desc — la prima e' la piu' recente.
 * Vuoto se la squadra non ha competition.
 */
export async function fetchTeamSeasons(slug: string): Promise<string[]> {
  try {
    const data = await sanityClient.fetch(
      teamSeasonsListQuery,
      { slug },
      { next: { tags: ["competition"] } },
    );
    return Array.isArray(data) ? (data as string[]) : [];
  } catch (err) {
    console.error("[fetchTeamSeasons]", { slug }, err);
    return [];
  }
}

/**
 * Stagioni distinct per cui esistono competition di una squadra del
 * Settore Giovanile (qualsiasi). Ordinate desc. Usato dalla pagina
 * aggregata /squadre/settore-giovanile/calendario per costruire il
 * pill switcher stagioni.
 */
export async function fetchSettoreGiovanileSeasons(): Promise<string[]> {
  try {
    const data = await sanityClient.fetch(
      settoreGiovanileSeasonsQuery,
      {},
      { next: { tags: ["competition"] } },
    );
    return Array.isArray(data) ? (data as string[]) : [];
  } catch (err) {
    console.error("[fetchSettoreGiovanileSeasons]", err);
    return [];
  }
}

/**
 * Match aggregati di tutte le squadre del Settore Giovanile, ordinati
 * per data ascendente. Ogni match porta teamSlug+teamName per il
 * badge squadra nella vista combinata (/squadre/settore-giovanile/calendario).
 */
export async function fetchMatchesBySettoreGiovanile(
  season: string,
): Promise<MatchAggregated[]> {
  try {
    const data = await sanityClient.fetch(
      matchesBySettoreGiovanileQuery,
      { season },
      { next: { tags: ["match"] } },
    );
    return (data ?? []) as MatchAggregated[];
  } catch (err) {
    console.error("[fetchMatchesBySettoreGiovanile]", { season }, err);
    return [];
  }
}

export async function fetchMatchesByTeam(
  slug: string,
  season: string,
): Promise<MatchSummary[]> {
  try {
    const data = await sanityClient.fetch(
      matchesByTeamSlugQuery,
      { slug, season },
      { next: { tags: ["match"] } },
    );
    return (data ?? []) as MatchSummary[];
  } catch (err) {
    console.error("[fetchMatchesByTeam]", { slug, season }, err);
    return [];
  }
}

// ---------- Archivio stagioni passate (hub /archivio) -----------------------

/**
 * Voce dell'archivio: una squadra che ha disputato una specifica
 * competizione in una stagione != quella corrente. Una riga per
 * (season, teamSlug, competitionSlug) — split per competizione, cosi'
 * una stagione con Campionato + Coppa Italia genera 2 card distinte
 * con record V/N/P specifico per ciascuna (richiesta utente 2026-05-18).
 *
 * matchCount conta solo match "chiusi" (finished/cancelled).
 * wins/draws/losses sono calcolati SOLO sui match finished con score
 * valido (cancelled e finished senza score vengono esclusi dal record
 * V/N/P ma restano nel matchCount totale).
 */
export type ArchiveTeamSeasonEntry = {
  season: string;
  teamSlug: string;
  teamName: string;
  teamCategory: string;
  competitionSlug: string;
  competitionName: string;
  competitionFullName: string;
  matchCount: number;
  wins: number;
  draws: number;
  losses: number;
};

type RawArchiveRow = {
  season: string;
  teamSlug: string;
  teamName: string;
  teamCategory: string | null;
  competitionSlug: string;
  competitionName: string | null;
  competitionFullName: string | null;
  status: MatchStatus | null;
  home: boolean | null;
  scoreHome: number | null;
  scoreAway: number | null;
};

/**
 * Lista deduplicata di (season, team) per il hub /archivio. Solo stagioni
 * diverse dalla `currentSeason`. Dedup + count + record V/N/P avvengono
 * in JS: la query GROQ restituisce una riga per match (filtrato per
 * status), poi raggruppiamo per chiave composta `season::teamSlug`.
 *
 * Calcolo record:
 *   - V (vittoria): match.finished + (home ? scoreHome > scoreAway : scoreAway > scoreHome)
 *   - N (pareggio): match.finished + scoreHome === scoreAway
 *   - P (sconfitta): match.finished + (home ? scoreHome < scoreAway : scoreAway < scoreHome)
 *   - cancelled o finished senza score → niente record (ma conta in matchCount)
 */
export async function fetchArchiveTeamSeasons(
  currentSeason: string,
): Promise<ArchiveTeamSeasonEntry[]> {
  try {
    const rows = (await sanityClient.fetch(
      archivePastMatchesByTeamQuery,
      { currentSeason },
      { next: { tags: ["match", "competition"] } },
    )) as RawArchiveRow[];

    const counts = new Map<string, ArchiveTeamSeasonEntry>();
    for (const r of rows) {
      // Conta solo match storicamente "chiusi". scheduled/postponed di
      // stagioni passate sono dati incompleti, niente badge per quelli.
      if (r.status !== "finished" && r.status !== "cancelled") continue;
      // Chiave triplicata: split per competizione (es. Campionato +
      // Coppa Italia in stessa stagione → 2 card distinte).
      const key = `${r.season}::${r.teamSlug}::${r.competitionSlug}`;
      let entry = counts.get(key);
      if (!entry) {
        entry = {
          season: r.season,
          teamSlug: r.teamSlug,
          teamName: r.teamName,
          teamCategory: r.teamCategory ?? "—",
          competitionSlug: r.competitionSlug,
          competitionName: r.competitionName ?? r.competitionFullName ?? "—",
          competitionFullName:
            r.competitionFullName ?? r.competitionName ?? "—",
          matchCount: 0,
          wins: 0,
          draws: 0,
          losses: 0,
        };
        counts.set(key, entry);
      }
      entry.matchCount += 1;

      // V/N/P: solo finished con entrambi gli score numerici. Cancelled
      // e finished senza score contano in matchCount ma non in record.
      if (
        r.status === "finished" &&
        typeof r.scoreHome === "number" &&
        typeof r.scoreAway === "number"
      ) {
        const ourScore = r.home ? r.scoreHome : r.scoreAway;
        const oppScore = r.home ? r.scoreAway : r.scoreHome;
        if (ourScore > oppScore) entry.wins += 1;
        else if (ourScore < oppScore) entry.losses += 1;
        else entry.draws += 1;
      }
    }
    return Array.from(counts.values());
  } catch (err) {
    console.error("[fetchArchiveTeamSeasons]", { currentSeason }, err);
    return [];
  }
}

// ---------- Gallery (album foto) ---------------------------------------------

export type GalleryCategory =
  | "match"
  | "training"
  | "event"
  | "youth"
  | "team"
  | "archive";

export type SanityImageRef = {
  _type?: "image";
  asset?: { _ref?: string; _type?: string };
  hotspot?: { x: number; y: number; height: number; width: number } | null;
  crop?: {
    top: number;
    bottom: number;
    left: number;
    right: number;
  } | null;
};

export type GalleryCard = {
  _id: string;
  title: string;
  slug: string;
  uploadedAt: string;
  category: GalleryCategory | null;
  coverImage: SanityImageRef | null;
  coverAlt: string | null;
  isFeatured: boolean | null;
  imagesCount: number;
};

export type GalleryImageItem = SanityImageRef & {
  _key: string;
  alt: string | null;
  caption: string | null;
  width: number | null;
  height: number | null;
  lqip: string | null;
  exifDateTime: string | null;
  assetCreatedAt: string | null;
};

/**
 * Immagine Cloudinary su un album: subset del payload Cloudinary
 * widget che ci interessa per il rendering.
 * - public_id: identifier univoco (es. 'orbassano/match-2024-12-08/IMG_2845')
 * - secure_url: URL diretto al CDN Cloudinary
 * - width/height: dimensioni native (per next/image aspect ratio)
 * - format: estensione originale (jpg, png, webp...)
 * - createdAt: data di upload Cloudinary (fallback se EXIF manca)
 * - context: Cloudinary custom metadata, possiamo metterci alt/caption
 *   via il widget upload.
 */
export type CloudinaryImageItem = {
  _key: string;
  public_id: string;
  secure_url: string;
  width: number | null;
  height: number | null;
  format: string | null;
  createdAt: string | null;
  context: { custom?: { alt?: string; caption?: string } } | null;
};

export type GalleryDetail = {
  _id: string;
  title: string;
  slug: string;
  uploadedAt: string;
  category: GalleryCategory | null;
  coverImage: SanityImageRef | null;
  coverAlt: string | null;
  /** Foto su storage Sanity (legacy, pre-migrazione Cloudinary). */
  images: GalleryImageItem[] | null;
  /** Foto su storage Cloudinary (nuova default). */
  cloudinaryImages: CloudinaryImageItem[] | null;
};

/**
 * Index gallerie paginato: 20 alla volta per default (offset 0/20/40...).
 * Usato sia dal server (pagina /gallery initial batch) sia dal
 * Server Action `loadMoreGalleries` per i batch successivi.
 */
export async function fetchGalleries(
  offset = 0,
  limit = 20,
): Promise<GalleryCard[]> {
  try {
    const data = await sanityClient.fetch(
      galleriesPaginatedQuery,
      { start: offset, end: offset + limit },
      { next: { tags: ["gallery"] } },
    );
    return (data ?? []) as GalleryCard[];
  } catch (err) {
    console.error("[fetchGalleries]", { offset, limit }, err);
    return [];
  }
}

export async function fetchGalleriesTotalCount(): Promise<number> {
  try {
    const data = await sanityClient.fetch(
      galleriesTotalCountQuery,
      {},
      { next: { tags: ["gallery"] } },
    );
    return typeof data === "number" ? data : 0;
  } catch (err) {
    console.error("[fetchGalleriesTotalCount]", err);
    return 0;
  }
}

export async function fetchGalleryBySlug(
  slug: string,
): Promise<GalleryDetail | null> {
  try {
    const data = await sanityClient.fetch(
      galleryBySlugQuery,
      { slug },
      { next: { tags: ["gallery"] } },
    );
    return (data ?? null) as GalleryDetail | null;
  } catch (err) {
    console.error("[fetchGalleryBySlug]", { slug }, err);
    return null;
  }
}

/** Ultimo album caricato (subset di GalleryDetail per la home). */
export type LatestGallery = Pick<
  GalleryDetail,
  "_id" | "title" | "slug" | "uploadedAt" | "images" | "cloudinaryImages"
>;

export async function fetchLatestGallery(): Promise<LatestGallery | null> {
  try {
    const data = await sanityClient.fetch(
      latestGalleryQuery,
      {},
      { next: { tags: ["gallery"] } },
    );
    return (data ?? null) as LatestGallery | null;
  } catch (err) {
    console.error("[fetchLatestGallery]", err);
    return null;
  }
}

export async function fetchAllGallerySlugs(): Promise<string[]> {
  try {
    const data = await sanityClient.fetch(
      allGallerySlugsQuery,
      {},
      { next: { tags: ["gallery"] } },
    );
    return (data ?? []) as string[];
  } catch (err) {
    console.error("[fetchAllGallerySlugs]", err);
    return [];
  }
}

// ---------- Strip homepage: prossime partite per team slug -------------------

/**
 * Payload alleggerito (vs MatchSummary): solo i campi che servono alla
 * mini-strip Settore Giovanile in homepage. Score/reportLink esclusi
 * (sempre scheduled), riportiamo invece teamSlug per raggruppare lato
 * server.
 */
export type YouthNextMatch = {
  _id: string;
  date: string;
  home: boolean;
  isOpponentTbd: boolean | null;
  isDateTbd: boolean | null;
  teamSlug: string | null;
  /** Campo e indirizzo: proiettati solo da upcomingMatchesByTeamSlugsQuery. */
  venue?: string | null;
  venueAddress?: string | null;
  /** team.displayName per il nome mostrato accanto al logo Orbassano
   *  (default "Orbassano Calcio" lato consumer se null). */
  ourTeamDisplayName: string | null;
  competition: {
    shortName: string | null;
    name: string | null;
    group: string | null;
    season: string | null;
    defaultReportLink: string | null;
    externalRankingUrl: string | null;
    externalStatisticheUrl: string | null;
  } | null;
  opponent: { club: MatchOpponentClub | null } | null;
};

/**
 * Per ognuno degli slug richiesti ritorna la PROSSIMA partita scheduled
 * (data > now), o null se nessuna in calendario. Mantiene l'ordine
 * degli slug passati.
 */
export async function fetchNextMatchesByTeamSlugs(
  slugs: string[],
): Promise<Array<{ slug: string; match: YouthNextMatch | null }>> {
  if (slugs.length === 0) return [];
  try {
    const data = (await sanityClient.fetch(
      nextMatchesByTeamSlugsQuery,
      { slugs },
      { next: { tags: ["match"] } },
    )) as YouthNextMatch[];
    return slugs.map((slug) => ({
      slug,
      match: data.find((m) => m.teamSlug === slug) ?? null,
    }));
  } catch (err) {
    console.error("[fetchNextMatchesByTeamSlugs]", { slugs }, err);
    return slugs.map((slug) => ({ slug, match: null }));
  }
}

/**
 * Tutte le partite scheduled degli slug richiesti con data > fromIso,
 * in ordine cronologico. La selezione "prossima + stessa settimana" la
 * fa il consumer (pagina /calendario). `revalidate` esplicito: la
 * finestra temporale scorre anche senza modifiche ai documenti match,
 * quindi non basta l'invalidazione via tag.
 */
export async function fetchUpcomingMatchesByTeamSlugs(
  slugs: string[],
  fromIso: string,
  revalidateSeconds: number,
): Promise<YouthNextMatch[]> {
  if (slugs.length === 0) return [];
  try {
    const data = (await sanityClient.fetch(
      upcomingMatchesByTeamSlugsQuery,
      { slugs, from: fromIso },
      { next: { tags: ["match"], revalidate: revalidateSeconds } },
    )) as YouthNextMatch[] | null;
    return data ?? [];
  } catch (err) {
    console.error("[fetchUpcomingMatchesByTeamSlugs]", { slugs }, err);
    return [];
  }
}

/**
 * Per ognuno degli slug richiesti ritorna l'ULTIMA partita finished
 * (ordinata per data desc), o null se nessuna giocata in archivio.
 * Estende YouthNextMatch con scoreHome/scoreAway/reportLink per
 * renderizzare il tag risultato V/X/P sulla card homepage.
 */
export type YouthLastMatch = YouthNextMatch & {
  scoreHome: number | null;
  scoreAway: number | null;
  reportLink: string | null;
};

export async function fetchLastMatchesByTeamSlugs(
  slugs: string[],
): Promise<Array<{ slug: string; match: YouthLastMatch | null }>> {
  if (slugs.length === 0) return [];
  try {
    const data = (await sanityClient.fetch(
      lastMatchesByTeamSlugsQuery,
      { slugs },
      { next: { tags: ["match"] } },
    )) as YouthLastMatch[];
    return slugs.map((slug) => ({
      slug,
      match: data.find((m) => m.teamSlug === slug) ?? null,
    }));
  } catch (err) {
    console.error("[fetchLastMatchesByTeamSlugs]", { slugs }, err);
    return slugs.map((slug) => ({ slug, match: null }));
  }
}

// ===== Settore Giovanile: Open Days + Tornei =================================

export type OpenDaySession = {
  date: string;
  endTime: string | null;
};

export type OpenDayEntry = {
  _id: string;
  title: string;
  categories: string[];
  season: string;
  sessions: OpenDaySession[];
  venue: string;
  mapsUrl: string | null;
  notes: string | null;
  downloadModuleUrl: string | null;
};

export type TournamentEntry = {
  _id: string;
  title: string;
  category: string;
  season: string;
  date: string;
  endDate: string | null;
  venue: string;
  format: string | null;
  prize: string | null;
  participatingTeams: string | null;
  notes: string | null;
  registrationUrl: string | null;
};

/**
 * Fetch tutte le sessioni di Summer Camp attive (isActive!=false). Ogni
 * record porta categorie multiple + sessioni multiple: il raggruppamento
 * per categoria e l'ordinamento per data vivono nella pagina. Cache tag
 * "openDay" (id schema invariato) → invalidato dal webhook Sanity.
 */
export async function fetchOpenDays(): Promise<OpenDayEntry[]> {
  try {
    const data = await sanityClient.fetch(
      openDaysQuery,
      {},
      { next: { tags: ["openDay"] } },
    );
    return (data ?? []) as OpenDayEntry[];
  } catch (err) {
    console.error("[fetchOpenDays]", err);
    return [];
  }
}

/**
 * Fetch tutti i Tornei attivi, ordinati per categoria+data.
 */
export async function fetchTournaments(): Promise<TournamentEntry[]> {
  try {
    const data = await sanityClient.fetch(
      tournamentsQuery,
      {},
      { next: { tags: ["tournament"] } },
    );
    return (data ?? []) as TournamentEntry[];
  } catch (err) {
    console.error("[fetchTournaments]", err);
    return [];
  }
}

// ════════════════════════════════════════════════════════════════════
// SCUOLA CALCIO — 4 fetcher per le 4 pagine della sezione
// ════════════════════════════════════════════════════════════════════
// Tutti i dati vivono nel singleton `settings` (vedi
// src/sanity/schemaTypes/settings.ts, fieldset scuolaCalcio*).
// Cache tag uniforme "settings" — il webhook /api/revalidate
// invalida tutto quando il singleton viene salvato.
// NB: PortableTextBlock e' gia' importato sopra (in cima al file).

export type UspCard = {
  number: string;
  title: string;
  description: string;
};

export type FaqItem = {
  question: string;
  answer: string;
};

export type ScuolaCalcioHomeData = {
  heroImage: string | null;
  heroImageLqip: string | null;
  scHeroEyebrow: string | null;
  scHeroTitle: string | null;
  scIntroBlocks: PortableTextBlock[] | null;
  uspCards: UspCard[];
  hubBox1Image: string | null;
  hubBox2Image: string | null;
  hubBox3Image: string | null;
  hubBox4Image: string | null;
  faq: FaqItem[];
};

export async function fetchScuolaCalcioHome(): Promise<ScuolaCalcioHomeData> {
  const empty: ScuolaCalcioHomeData = {
    heroImage: null,
    heroImageLqip: null,
    scHeroEyebrow: null,
    scHeroTitle: null,
    scIntroBlocks: null,
    uspCards: [],
    hubBox1Image: null,
    hubBox2Image: null,
    hubBox3Image: null,
    hubBox4Image: null,
    faq: [],
  };
  try {
    const data = await sanityClient.fetch(
      scuolaCalcioHomeQuery,
      {},
      { next: { tags: ["academyHome"] } },
    );
    if (!data) return empty;
    return {
      heroImage: data.heroImage ?? null,
      heroImageLqip: data.heroImageLqip ?? null,
      scHeroEyebrow: data.scHeroEyebrow ?? null,
      scHeroTitle: data.scHeroTitle ?? null,
      scIntroBlocks: (data.scIntroBlocks as PortableTextBlock[] | null) ?? null,
      uspCards: (data.uspCards ?? []) as UspCard[],
      hubBox1Image: data.hubBox1Image ?? null,
      hubBox2Image: data.hubBox2Image ?? null,
      hubBox3Image: data.hubBox3Image ?? null,
      hubBox4Image: data.hubBox4Image ?? null,
      faq: (data.faq ?? []) as FaqItem[],
    };
  } catch (err) {
    console.error("[fetchScuolaCalcioHome]", err);
    return empty;
  }
}

export type ScuolaCalcioIscrivitiData = {
  scIscrIntro: PortableTextBlock[] | null;
  scIscrQuotaAnnuale: number | null;
  scIscrQuotaIscrizione: number | null;
  scIscrPaymentNote: string | null;
  moduleFileUrl: string | null;
  scIscrIban: string | null;
  scIscrContactEmail: string | null;
  scIscrContactPhone: string | null;
  scIscrEnableOnlineForm: boolean;
};

export async function fetchScuolaCalcioIscriviti(): Promise<ScuolaCalcioIscrivitiData> {
  const empty: ScuolaCalcioIscrivitiData = {
    scIscrIntro: null,
    scIscrQuotaAnnuale: null,
    scIscrQuotaIscrizione: null,
    scIscrPaymentNote: null,
    moduleFileUrl: null,
    scIscrIban: null,
    scIscrContactEmail: null,
    scIscrContactPhone: null,
    scIscrEnableOnlineForm: false,
  };
  try {
    const data = await sanityClient.fetch(
      scuolaCalcioIscrivitiQuery,
      {},
      { next: { tags: ["academyIscriviti"] } },
    );
    if (!data) return empty;
    return {
      scIscrIntro: (data.scIscrIntro as PortableTextBlock[] | null) ?? null,
      scIscrQuotaAnnuale: data.scIscrQuotaAnnuale ?? null,
      scIscrQuotaIscrizione: data.scIscrQuotaIscrizione ?? null,
      scIscrPaymentNote: data.scIscrPaymentNote ?? null,
      moduleFileUrl: data.moduleFileUrl ?? null,
      scIscrIban: data.scIscrIban ?? null,
      scIscrContactEmail: data.scIscrContactEmail ?? null,
      scIscrContactPhone: data.scIscrContactPhone ?? null,
      scIscrEnableOnlineForm: data.scIscrEnableOnlineForm === true,
    };
  } catch (err) {
    console.error("[fetchScuolaCalcioIscriviti]", err);
    return empty;
  }
}

export type ScuolaCalcioTimelineSlot = {
  day: string;
  startTime: string | null;
  endTime: string | null;
  activity: string | null;
  ageGroup: string | null;
};

export type ScuolaCalcioFascia = {
  label: string;
  ageRange: string;
  focus: PortableTextBlock[] | null;
  image: string | null;
  imageLqip: string | null;
  order: number | null;
};

export type ScuolaCalcioCoach = {
  name: string;
  role: string;
  qualifications: string | null;
  photo: string | null;
  photoLqip: string | null;
  bio: string | null;
  order: number | null;
};

export type ScuolaCalcioProgrammaData = {
  timeline: ScuolaCalcioTimelineSlot[];
  fasce: ScuolaCalcioFascia[];
  staff: ScuolaCalcioCoach[];
};

export async function fetchScuolaCalcioProgramma(): Promise<ScuolaCalcioProgrammaData> {
  const empty: ScuolaCalcioProgrammaData = {
    timeline: [],
    fasce: [],
    staff: [],
  };
  try {
    const data = await sanityClient.fetch(
      scuolaCalcioProgrammaQuery,
      {},
      { next: { tags: ["academyProgramma"] } },
    );
    if (!data) return empty;
    return {
      timeline: (data.timeline ?? []) as ScuolaCalcioTimelineSlot[],
      fasce: (data.fasce ?? []) as ScuolaCalcioFascia[],
      staff: (data.staff ?? []) as ScuolaCalcioCoach[],
    };
  } catch (err) {
    console.error("[fetchScuolaCalcioProgramma]", err);
    return empty;
  }
}

export type PriceRow = { label: string; value: string };

export type DiscountRow = {
  label: string;
  value: string;
  condition: string | null;
};

export type PaymentRow = {
  milestone: string;
  deadline: string | null;
  amount: string;
  note: string | null;
};

export type ScuolaCalcioInformazioniData = {
  scInfoHeroPitch: string | null;
  scInfoAgeRange: string | null;
  scInfoMaxGroup: number | null;
  scInfoVenueName: string | null;
  scInfoVenueAddress: string | null;
  scInfoMapsUrl: string | null;
  included: string[];
  priceTable: PriceRow[];
  discounts: DiscountRow[];
  payments: PaymentRow[];
  scInfoCancellation: string | null;
  scInfoContactEmail: string | null;
  scInfoContactPhone: string | null;
  faq: FaqItem[];
};

export async function fetchScuolaCalcioInformazioni(): Promise<ScuolaCalcioInformazioniData> {
  const empty: ScuolaCalcioInformazioniData = {
    scInfoHeroPitch: null,
    scInfoAgeRange: null,
    scInfoMaxGroup: null,
    scInfoVenueName: null,
    scInfoVenueAddress: null,
    scInfoMapsUrl: null,
    included: [],
    priceTable: [],
    discounts: [],
    payments: [],
    scInfoCancellation: null,
    scInfoContactEmail: null,
    scInfoContactPhone: null,
    faq: [],
  };
  try {
    const data = await sanityClient.fetch(
      scuolaCalcioInformazioniQuery,
      {},
      { next: { tags: ["academyInformazioni"] } },
    );
    if (!data) return empty;
    return {
      scInfoHeroPitch: data.scInfoHeroPitch ?? null,
      scInfoAgeRange: data.scInfoAgeRange ?? null,
      scInfoMaxGroup: data.scInfoMaxGroup ?? null,
      scInfoVenueName: data.scInfoVenueName ?? null,
      scInfoVenueAddress: data.scInfoVenueAddress ?? null,
      scInfoMapsUrl: data.scInfoMapsUrl ?? null,
      included: (data.included ?? []) as string[],
      priceTable: (data.priceTable ?? []) as PriceRow[],
      discounts: (data.discounts ?? []) as DiscountRow[],
      payments: (data.payments ?? []) as PaymentRow[],
      scInfoCancellation: data.scInfoCancellation ?? null,
      scInfoContactEmail: data.scInfoContactEmail ?? null,
      scInfoContactPhone: data.scInfoContactPhone ?? null,
      faq: (data.faq ?? []) as FaqItem[],
    };
  } catch (err) {
    console.error("[fetchScuolaCalcioInformazioni]", err);
    return empty;
  }
}
