import raw from '../data/airports.json';

export interface Airport { iata: string; lat: number; lon: number; country: string; name: string }
const table = new Map<string, Airport>((raw as [string, number, number, string, string][]).map(([iata, lat, lon, country, name]) => [iata, { iata, lat, lon, country, name }]));

export const lookupAirport = (iata: string): Airport | null => table.get(iata.trim().toUpperCase()) ?? null;

/** Great-circle distance (km), as used by Regulation 261/2004's distance bands. */
export function greatCircleKm(a: Pick<Airport, 'lat' | 'lon'>, b: Pick<Airport, 'lat' | 'lon'>): number {
  const R = 6371.0088, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const EU_MEMBER_ISO = new Set(['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE']);
/** Reg. 261 also applies in Iceland, Norway, Switzerland (via agreements) — treated separately by regime selection, not assumed here. */
