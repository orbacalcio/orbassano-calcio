/**
 * Campo di gioco di una partita: testo da mostrare e link a Google Maps.
 *
 * Il campo arriva in automatico dal sync con i comunicati LND
 * (match.venue / match.venueAddress). Se manca, per le partite in casa
 * vale il default dello schema: Centro Sportivo Aldo Porta.
 */
const HOME_DEFAULT_VENUE = "Centro Sportivo Aldo Porta";
const HOME_DEFAULT_ADDRESS = "Via Silone, Orbassano";

export type VenueInfo = {
  /** Solo il nome del campo (card strette). */
  name: string;
  /** Nome + indirizzo. */
  label: string;
  mapsUrl: string;
};

export function matchVenue(match: {
  home: boolean | null;
  venue?: string | null;
  venueAddress?: string | null;
}): VenueInfo | null {
  const venue = match.venue?.trim() || (match.home ? HOME_DEFAULT_VENUE : "");
  if (!venue) return null;
  const address =
    match.venueAddress?.trim() || (!match.venue?.trim() && match.home ? HOME_DEFAULT_ADDRESS : "");
  const query = [venue.replace(/"/g, ""), address].filter(Boolean).join(", ");
  return {
    name: venue,
    label: address ? `${venue} · ${address}` : venue,
    mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`,
  };
}
