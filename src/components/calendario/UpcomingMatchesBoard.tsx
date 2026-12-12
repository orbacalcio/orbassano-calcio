import Link from "next/link";
import { ChevronRight, MapPin } from "lucide-react";
import { MatchDatePill } from "@/components/calendario/MatchDatePill";
import { TeamLogo } from "@/components/calendario/TeamLogo";
import { APP_TIME_ZONE } from "@/lib/date";
import { matchVenue } from "@/lib/venue";
import type { BoardEntry } from "@/lib/weekly-matches";
import type { YouthNextMatch } from "@/sanity/fetchers";

const OUR_LOGO_SRC = "/Logo_Orbassano_2K.png";
const OUR_FALLBACK_NAME = "Orbassano Calcio";

function formatKickoff(iso: string): string {
  return new Date(iso).toLocaleTimeString("it-IT", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: APP_TIME_ZONE,
  });
}

type Side = {
  name: string;
  logoSrc: string | null;
  color: string | null;
  isOurs: boolean;
};

function buildSides(match: YouthNextMatch): [Side, Side] {
  const club = match.opponent?.club ?? null;
  const ours: Side = {
    name: match.ourTeamDisplayName || OUR_FALLBACK_NAME,
    logoSrc: OUR_LOGO_SRC,
    color: null,
    isOurs: true,
  };
  const opponent: Side = {
    name: match.isOpponentTbd
      ? "Avversario da definire"
      : club?.shortName ?? club?.name ?? "Avversario da definire",
    logoSrc: match.isOpponentTbd ? null : club?.logo ?? null,
    color: club?.primaryColor ?? null,
    isOurs: false,
  };
  return match.home ? [ours, opponent] : [opponent, ours];
}

function SideRow({ side }: { side: Side }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <TeamLogo
        name={side.name}
        src={side.logoSrc}
        primaryColor={side.color}
        size={28}
        interactive={false}
      />
      <span
        className={
          side.isOurs
            ? "text-ink-hi truncate text-[15px] font-bold"
            : "text-ink-hi truncate text-[15px] font-medium"
        }
      >
        {side.name}
      </span>
    </div>
  );
}

function MatchEntryCard({ entry }: { entry: BoardEntry }) {
  const { team, match } = entry;
  const [homeSide, awaySide] = buildSides(match);
  const kickoff = match.isDateTbd ? null : formatKickoff(match.date);
  const competition = match.competition?.shortName ?? match.competition?.name;
  const venue = matchVenue(match);
  return (
    <li>
      <Link
        href={`/squadre/${team.slug}/calendario`}
        aria-label={`${team.label}: ${homeSide.name} contro ${awaySide.name}. Apri il calendario completo`}
        className="group border-border/60 bg-surface-1 hover:border-brand-gold/60 focus-visible:outline-brand-gold flex h-full overflow-hidden rounded-xl border transition-colors focus-visible:outline-2"
      >
        <MatchDatePill iso={match.date} isDateTbd={match.isDateTbd} size="md" />
        <div className="flex min-w-0 flex-1 flex-col gap-2.5 py-3 pr-2 pl-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-display text-brand-gold truncate text-base leading-none font-extrabold tracking-[0.06em] uppercase">
              {team.label}
            </span>
            <span className="text-ink-mid shrink-0 font-mono text-[10px] font-semibold tracking-[0.12em] uppercase">
              {match.home ? "In casa" : "Trasferta"}
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            <SideRow side={homeSide} />
            <SideRow side={awaySide} />
          </div>
          {(kickoff || competition) && (
            <p className="text-ink-mid truncate font-mono text-xs font-semibold tracking-wide uppercase">
              {kickoff && <span className="text-ink-hi">Ore {kickoff}</span>}
              {kickoff && competition && " · "}
              {competition}
            </p>
          )}
          {/* Campo: testo semplice (la card è già un link al calendario). */}
          {venue && (
            <p className="text-ink-mid -mt-1 flex min-w-0 items-center gap-1 text-xs">
              <MapPin size={12} className="text-brand-gold shrink-0" aria-hidden />
              <span className="truncate">{venue.name}</span>
            </p>
          )}
        </div>
        <span className="text-ink-low group-hover:text-brand-gold flex shrink-0 items-center pr-2 transition-colors">
          <ChevronRight size={20} aria-hidden />
        </span>
      </Link>
    </li>
  );
}

/**
 * Blocco "Le prossime partite" della pagina hub /calendario: una card
 * per partita (squadra + data + casa/trasferta + loghi + orario),
 * ordinate per squadra. Pensato per i link condivisi sui social ogni
 * settimana: mobile-first (colonna singola, card compatte leggibili a
 * colpo d'occhio), griglia 2/3 colonne da tablet/desktop. Ogni card
 * porta al calendario completo della squadra.
 */
export function UpcomingMatchesBoard({ entries }: { entries: BoardEntry[] }) {
  if (entries.length === 0) {
    return (
      <p className="border-border/50 bg-surface-1/40 text-ink-mid rounded-xl border border-dashed p-6 text-center text-sm leading-relaxed md:text-base">
        Nessuna partita in programma al momento. Trovi i calendari completi
        di ogni squadra qui sotto.
      </p>
    );
  }
  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {entries.map((entry) => (
        <MatchEntryCard key={entry.match._id} entry={entry} />
      ))}
    </ul>
  );
}
