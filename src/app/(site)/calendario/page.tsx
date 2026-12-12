import type { Metadata } from "next";
import {
  UpcomingMatchesBoard,
  selectWeeklyEntries,
  type BoardTeam,
} from "@/components/calendario/UpcomingMatchesBoard";
import { SocietaHubCard } from "@/components/societa/SocietaHubCard";
import { NeverGiveUpBanner } from "@/components/squadre/NeverGiveUpBanner";
import { Container } from "@/components/ui/Container";
import { HeaderMotif } from "@/components/ui/HeaderMotif";
import { RevealOnScroll } from "@/components/ui/RevealOnScroll";
import { sanityClient } from "@/sanity/client";
import {
  fetchTeamsList,
  fetchUpcomingMatchesByTeamSlugs,
  type TeamSummary,
} from "@/sanity/fetchers";
import { settingsQuery } from "@/sanity/queries";

// Il blocco "Le prossime partite" dipende dall'ora corrente (la finestra
// scorre anche senza modifiche ai match): rigenerazione ISR ogni 30
// minuti, oltre all'invalidazione immediata via tag "match"/"team".
export const revalidate = 1800;

// Una partita resta nel blocco fino a 3 ore dopo il fischio d'inizio
// (il link condiviso sui social non deve "perderla" mentre si gioca).
const KEEP_AFTER_KICKOFF_MS = 3 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

// Categorie con partite ufficiali (Scuola Calcio esclusa).
const MATCH_CATEGORIES = new Set(["Prima Squadra", "Juniores", "Settore Giovanile"]);

/**
 * Label "media" da docs/TERMINOLOGY.md: "Allievi U17", "Juniores U19",
 * "Prima Squadra". Il nome CMS della Juniores e' solo "Under 19".
 */
function boardLabel(team: TeamSummary): string {
  const compact = team.name.replace(/Under\s+(\d+)/i, "U$1");
  if (team.category === "Juniores" && !/juniores/i.test(compact)) {
    return `Juniores ${compact}`;
  }
  return compact;
}

/**
 * Inizio della finestra "prossime partite", arrotondato all'ora: chiave
 * di cache stabile per la fetch Sanity (un ISO al millisecondo la
 * invaliderebbe a ogni render).
 */
function upcomingWindowStartIso(): string {
  const fromMs =
    Math.floor((Date.now() - KEEP_AFTER_KICKOFF_MS) / HOUR_MS) * HOUR_MS;
  return new Date(fromMs).toISOString();
}

export const metadata: Metadata = {
  alternates: { canonical: "/calendario" },
  title: "Calendari",
  description:
    "Tutti i calendari di ASD Orbassano Calcio: Prima Squadra, Juniores e Settore Giovanile (U14-U17). Scegli la squadra e accedi al calendario completo con tutte le partite di campionato e amichevoli.",
  // Reintrodotta come hub indicizzabile 2026-06-05: il drawer ora
  // espone "Panoramica" → /calendario come primo child del menu
  // Calendario, quindi la pagina e' navigation-promoted e merita
  // coerenza nei segnali SEO (indicizzabile + nel sitemap).
};

/**
 * In testa (sotto l'H1) il blocco "Le prossime partite": la prossima
 * partita di ogni squadra attiva + le eventuali altre della stessa
 * settimana (doppie elencate). Vedi UpcomingMatchesBoard.
 *
 * Pagina hub /calendario: 3 card numerate stile TeamsCards homepage
 * (numero gigante gold/40 + titolo + descrizione + CTA "Esplora" al
 * hover). Ogni card linka al rispettivo calendario:
 *  - Prima Squadra → /squadre/prima-squadra/calendario
 *  - Juniores → /squadre/juniores/calendario
 *  - Settore Giovanile → /squadre/settore-giovanile/calendario
 *    (pagina aggregata con tutti i match U14-U17 in unica lista)
 *
 * Header + 3 card sono completamente editabili da Studio: Stagione
 * corrente → Squadre → Impostazioni pagina /calendario → fieldset
 * "Pagina /calendario". Fallback hardcoded se CMS non popolato.
 */
type CalendarioCategory = "Prima Squadra" | "Juniores" | "Settore Giovanile";

type CalendarioPageSection = {
  category?: string | null;
  eyebrow?: string | null;
  title?: string | null;
  description?: string | null;
};

type CalendarioPageSettings = {
  calendarioPageEyebrow?: string | null;
  calendarioPageTitle?: string | null;
  calendarioPageSubtitle?: string | null;
  calendarioPageSections?: CalendarioPageSection[] | null;
  currentSeason?: string | null;
};

const FALLBACK_HEADER = {
  eyebrow: "Calendari",
  title: "Le prossime partite",
  subtitle:
    "Scegli una squadra per accedere al calendario completo del campionato, alle amichevoli e ai risultati. Dalla Prima Squadra al Settore Giovanile, ogni gruppo ha la sua agenda aggiornata.",
};

const CARD_SLOTS: Array<{
  number: string;
  category: CalendarioCategory;
  href: string;
  fallbackEyebrow: string;
  fallbackTitle: string;
  fallbackDescription: string;
}> = [
  {
    number: "01",
    category: "Prima Squadra",
    href: "/squadre/prima-squadra/calendario",
    fallbackEyebrow: "Calendario senior",
    fallbackTitle: "Prima Squadra",
    fallbackDescription:
      "Prima Categoria Piemonte VdA. Tutte le partite di campionato, amichevoli, risultati e tabellini ufficiali.",
  },
  {
    number: "02",
    category: "Juniores",
    href: "/squadre/juniores-u19/calendario",
    fallbackEyebrow: "Calendario Juniores",
    fallbackTitle: "Juniores U19",
    fallbackDescription:
      "Campionato Juniores Under 19. Le gare del nostro ultimo gradino prima del salto in Prima Squadra.",
  },
  {
    number: "03",
    category: "Settore Giovanile",
    href: "/squadre/settore-giovanile/calendario",
    fallbackEyebrow: "Settore Giovanile U14-U17",
    fallbackTitle: "Settore Giovanile Scolastico",
    fallbackDescription:
      "Tutti i calendari Under 17, Under 16, Under 15 e Under 14 raccolti in un'unica vista cronologica.",
  },
];

async function fetchCalendarioPageSettings(): Promise<CalendarioPageSettings> {
  try {
    const data = await sanityClient.fetch(
      settingsQuery,
      {},
      { next: { tags: ["settings"] } },
    );
    return (data ?? {}) as CalendarioPageSettings;
  } catch {
    return {};
  }
}

export default async function CalendarioPage() {
  // Le card Juniores e Settore Giovanile compaiono solo se la categoria
  // ha almeno una squadra attiva (team.isActive): una categoria non
  // iscritta quest'anno non deve avere una card che porta a un 404.
  // fetchTeamsByCategory filtra gia' isActive != false lato query.
  const [settings, teams] = await Promise.all([
    fetchCalendarioPageSettings(),
    fetchTeamsList(),
  ]);
  const juniores = teams.filter((t) => t.category === "Juniores");
  const scolastico = teams.filter((t) => t.category === "Settore Giovanile");
  // fetchTeamsList e' gia' ordinata per team.order (Prima Squadra,
  // Juniores, U17 ... U14) e filtrata isActive.
  const boardTeams: BoardTeam[] = teams
    .filter((t) => MATCH_CATEGORIES.has(t.category))
    .map((t) => ({ slug: t.slug, label: boardLabel(t) }));
  const upcoming = await fetchUpcomingMatchesByTeamSlugs(
    boardTeams.map((t) => t.slug),
    upcomingWindowStartIso(),
    revalidate,
  );
  const boardEntries = selectWeeklyEntries(boardTeams, upcoming);
  const cmsSections = settings.calendarioPageSections ?? [];
  const activeSlots = CARD_SLOTS.filter((slot) => {
    if (slot.category === "Juniores") return juniores.length > 0;
    if (slot.category === "Settore Giovanile") return scolastico.length > 0;
    return true;
  });

  const header = {
    eyebrow:
      settings.calendarioPageEyebrow?.trim() || FALLBACK_HEADER.eyebrow,
    title: settings.calendarioPageTitle?.trim() || FALLBACK_HEADER.title,
    subtitle:
      settings.calendarioPageSubtitle?.trim() || FALLBACK_HEADER.subtitle,
  };

  const cards = activeSlots.map((slot, i) => {
    const cms = cmsSections.find((c) => c.category === slot.category);
    // Juniores: link alla prima squadra attiva della categoria invece
    // dello slug fisso, cosi' se un anno manca la U19 ma c'e' la U18 la
    // card non porta a un 404.
    const href =
      slot.category === "Juniores" && juniores[0]
        ? `/squadre/${juniores[0].slug}/calendario`
        : slot.href;
    return {
      // Rinumerate dopo il filtro: senza una categoria non si vede 01, 03.
      number: String(i + 1).padStart(2, "0"),
      title: cms?.title?.trim() || slot.fallbackTitle,
      description: cms?.description?.trim() || slot.fallbackDescription,
      href,
      // L'eyebrow numerato CMS-driven NON viene mostrato nelle card
      // (SocietaHubCard mostra solo number+title+description+CTA).
      // Resta come label gestionale Studio per identificare la card.
    };
  });

  return (
    <>
      <header className="bg-surface-0 relative overflow-hidden">
        <div
          aria-hidden
          className="bg-brand-blue/15 pointer-events-none absolute top-1/2 left-1/2 h-96 w-[60rem] -translate-x-1/2 -translate-y-1/2 rounded-full blur-[140px]"
        />
        <HeaderMotif variant="pitch" />
        {/* Ordine richiesto (2026-12-12, link condiviso sui social ogni
            settimana, traffico quasi tutto da smartphone): H1 → prossime
            partite subito sotto, senza testo in mezzo → banner Never
            Give Up → descrizione → card calendari 01/02/03. Padding
            ridotto su mobile per portare le partite above the fold. */}
        <Container className="relative py-8 md:py-14 lg:py-20" size="wide">
          <div className="mb-6 flex flex-col gap-2 md:mb-8 md:gap-3">
            <span className="text-brand-gold font-display text-sm font-bold tracking-[0.2em] uppercase md:text-base">
              {header.eyebrow}
            </span>
            <h1 className="font-display text-ink-hi text-4xl leading-[0.92] font-extrabold tracking-[0.005em] uppercase sm:text-5xl md:text-6xl lg:text-7xl">
              {header.title}
            </h1>
          </div>
          <UpcomingMatchesBoard entries={boardEntries} />
        </Container>
      </header>

      {/* Banner "Never Give Up" — stesso pattern di /squadre: blob
          blu al top per continuita con l'aurora del hero, strisce
          rossoblu sul testo + hover effect. */}
      <NeverGiveUpBanner />

      <section className="bg-light-bg-0">
        <Container className="py-12 lg:py-20" size="wide">
          <p className="text-light-ink-mid mb-8 max-w-3xl text-base leading-relaxed lg:mb-10 lg:text-lg">
            {header.subtitle}
          </p>
          <RevealOnScroll>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {cards.map((card) => (
                <SocietaHubCard key={card.number} {...card} />
              ))}
            </div>
          </RevealOnScroll>
        </Container>
      </section>
    </>
  );
}
