import type { TravelMode } from './types';

export interface GeoCoord {
  lat: number;
  lng: number;
}

const KNOWN_CITIES: Record<string, GeoCoord> = {
  delhi: { lat: 28.6139, lng: 77.209 },
  'new delhi': { lat: 28.6139, lng: 77.209 },
  jaipur: { lat: 26.9124, lng: 75.7873 },
  ajmer: { lat: 26.4499, lng: 74.6399 },
  pushkar: { lat: 26.4897, lng: 74.5511 },
  udaipur: { lat: 24.5854, lng: 73.7125 },
  jodhpur: { lat: 26.2389, lng: 73.0243 },
  jaisalmer: { lat: 26.9157, lng: 70.9083 },
  agra: { lat: 27.1767, lng: 78.0081 },
  mumbai: { lat: 19.076, lng: 72.8777 },
  pune: { lat: 18.5204, lng: 73.8567 },
  goa: { lat: 15.2993, lng: 74.124 },
  panaji: { lat: 15.4909, lng: 73.8278 },
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  bangalore: { lat: 12.9716, lng: 77.5946 },
  hyderabad: { lat: 17.385, lng: 78.4867 },
  chennai: { lat: 13.0827, lng: 80.2707 },
  kolkata: { lat: 22.5726, lng: 88.3639 },
  patna: { lat: 25.5941, lng: 85.1376 },
  varanasi: { lat: 25.3176, lng: 82.9739 },
  manali: { lat: 32.2432, lng: 77.1892 },
  shimla: { lat: 31.1048, lng: 77.1734 },
  leh: { lat: 34.1526, lng: 77.5771 },
  rishikesh: { lat: 30.0869, lng: 78.2676 },
  kochi: { lat: 9.9312, lng: 76.2673 },
  munnar: { lat: 10.0889, lng: 77.0595 },
  gangtok: { lat: 27.3314, lng: 88.6138 },
  darjeeling: { lat: 27.041, lng: 88.2663 },
  chandigarh: { lat: 30.7333, lng: 76.7794 },
  amritsar: { lat: 31.634, lng: 74.8723 },
  london: { lat: 51.5072, lng: -0.1276 },
  paris: { lat: 48.8566, lng: 2.3522 },
  tokyo: { lat: 35.6762, lng: 139.6503 },
  kyoto: { lat: 35.0116, lng: 135.7681 },
  osaka: { lat: 34.6937, lng: 135.5023 },
  singapore: { lat: 1.3521, lng: 103.8198 },
  bangkok: { lat: 13.7563, lng: 100.5018 },
  dubai: { lat: 25.2048, lng: 55.2708 },
  'new york': { lat: 40.7128, lng: -74.006 },
  'san francisco': { lat: 37.7749, lng: -122.4194 },
};

export function lookupKnownCoordinates(placeName: string): GeoCoord | null {
  const key = placeName.trim().toLowerCase();
  if (KNOWN_CITIES[key]) return KNOWN_CITIES[key];
  for (const [city, coords] of Object.entries(KNOWN_CITIES)) {
    if (key.includes(city)) return coords;
  }
  return null;
}

export async function geocodePlaceServer(placeName: string): Promise<GeoCoord | null> {
  const local = lookupKnownCoordinates(placeName);
  if (local) return local;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(
      placeName
    )}`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'TripSplit-HackathonApp/1.0' },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as { lat?: string; lon?: string }[];
    if (Array.isArray(data) && data[0]?.lat && data[0]?.lon) {
      const lat = Number(data[0].lat);
      const lng = Number(data[0].lon);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        return { lat, lng };
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function haversineKm(a: GeoCoord, b: GeoCoord): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

const MODE_SPEED_KMH: Record<TravelMode, number> = {
  flight: 680,
  train: 72,
  car: 58,
  bus: 48,
  bike: 42,
  walking: 4.5,
};

export function estimateLegTravel(
  from: GeoCoord | null,
  to: GeoCoord | null,
  mode: TravelMode | null
): { distanceKm: number | null; durationLabel: string | null } {
  if (!from || !to || !mode) return { distanceKm: null, durationLabel: null };
  const straightKm = haversineKm(from, to);
  const detourFactor = mode === 'flight' ? 1.05 : 1.24;
  const routeKm = Math.max(1, Math.round(straightKm * detourFactor));
  const speed = MODE_SPEED_KMH[mode] ?? 55;
  const overheadHours = mode === 'flight' ? 1.5 : 0;
  const totalMinutes = Math.max(10, Math.round((routeKm / speed + overheadHours) * 60));
  const hrs = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const durationLabel = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
  return { distanceKm: routeKm, durationLabel };
}
