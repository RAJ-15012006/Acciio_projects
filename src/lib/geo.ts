export interface CityCenter {
  city: string;
  lat: number;
  lng: number;
  defaultAddress: string;
}

export const SUPPORTED_CITIES: CityCenter[] = [
  {
    city: "Bengaluru",
    lat: 12.9716,
    lng: 77.5946,
    defaultAddress: "100 Feet Road, Indiranagar, Bengaluru",
  },
  {
    city: "Mumbai",
    lat: 19.076,
    lng: 72.8777,
    defaultAddress: "Pali Hill, Bandra West, Mumbai",
  },
  {
    city: "Delhi",
    lat: 28.6139,
    lng: 77.209,
    defaultAddress: "Block B, Connaught Place, New Delhi",
  },
  {
    city: "Hyderabad",
    lat: 17.385,
    lng: 78.4867,
    defaultAddress: "Road No. 36, Jubilee Hills, Hyderabad",
  },
  {
    city: "Chennai",
    lat: 13.0827,
    lng: 80.2707,
    defaultAddress: "Usman Road, T. Nagar, Chennai",
  },
  {
    city: "Pune",
    lat: 18.5204,
    lng: 73.8567,
    defaultAddress: "Lane 7, Koregaon Park, Pune",
  },
];

export function normalizeCity(city?: string): string {
  if (!city) return "Bengaluru";
  const lower = city.trim().toLowerCase();
  const match = SUPPORTED_CITIES.find(
    (c) =>
      c.city.toLowerCase() === lower ||
      (lower === "bangalore" && c.city === "Bengaluru") ||
      (lower === "new delhi" && c.city === "Delhi")
  );
  return match ? match.city : city.trim();
}

export function getCityCenter(city?: string): CityCenter {
  const normalized = normalizeCity(city);
  return (
    SUPPORTED_CITIES.find((c) => c.city.toLowerCase() === normalized.toLowerCase()) ??
    SUPPORTED_CITIES[0]
  );
}

/** Haversine distance in kilometers between two coordinates. */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Compute delivery travel time in minutes from distance, plus prep time for total ETA.
 * Uses realistic urban delivery speed (~25 km/h + 4 min pickup/handoff buffer).
 */
export function computeTravelMinutes(
  userLat: number,
  userLng: number,
  restLat: number,
  restLng: number
): number {
  const km = haversineKm(userLat, userLng, restLat, restLng);
  return Math.max(5, Math.min(28, Math.round(km * 1.6 + 4)));
}

export function computeDeliveryEtaMinutes(
  prepMinutes: number,
  userLat: number,
  userLng: number,
  restLat: number,
  restLng: number
): number {
  return prepMinutes + computeTravelMinutes(userLat, userLng, restLat, restLng);
}
