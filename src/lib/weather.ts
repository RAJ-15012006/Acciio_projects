import { getCityCenter } from "./geo";

export interface CityWeatherHint {
  city: string;
  temperatureC: number;
  condition: string;
  foodHint: string;
}

const CACHE_TTL_MS = 10 * 60 * 1000;
const weatherCache = new Map<string, { at: number; value: CityWeatherHint | null }>();

function describeWmoCode(code: number): { condition: string; foodHint: string } {
  if (code >= 61 || code === 51 || code === 53 || code === 55 || code === 80 || code === 81 || code === 82) {
    return { condition: "rainy", foodHint: "hot chai, crispy chaat, or warm comfort biryani" };
  }
  if (code >= 95) {
    return { condition: "stormy", foodHint: "warm North Indian curry, dal, or comforting khichdi" };
  }
  if (code === 45 || code === 48) {
    return { condition: "misty", foodHint: "steaming idli sambar, dosa, or hot biryani" };
  }
  if (code === 1 || code === 2 || code === 3) {
    return { condition: "cloudy", foodHint: "spicy street food, pulao, or South Indian classics" };
  }
  return { condition: "clear", foodHint: "fresh salads, cool desserts, or light South Indian bowls" };
}

export async function getCityWeatherHint(city: string): Promise<CityWeatherHint | null> {
  const key = city.trim().toLowerCase();
  const cached = weatherCache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.value;
  }

  try {
    const center = getCityCenter(city);
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${center.lat}&longitude=${center.lng}&current=temperature_2m,weather_code&timezone=Asia%2FKolkata`;
    const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) {
      weatherCache.set(key, { at: Date.now(), value: null });
      return null;
    }
    const json = (await res.json()) as {
      current?: { temperature_2m?: number; weather_code?: number };
    };
    const temp = json.current?.temperature_2m;
    const code = json.current?.weather_code;
    if (typeof temp !== "number" || typeof code !== "number") {
      weatherCache.set(key, { at: Date.now(), value: null });
      return null;
    }

    const mapped = describeWmoCode(code);
    const tempHint =
      temp >= 33
        ? "light, cooling meals or sweet desserts"
        : temp <= 20
        ? "warm, hearty curries or steaming biryani"
        : mapped.foodHint;

    const value: CityWeatherHint = {
      city,
      temperatureC: Math.round(temp),
      condition: mapped.condition,
      foodHint: tempHint,
    };
    weatherCache.set(key, { at: Date.now(), value });
    return value;
  } catch {
    weatherCache.set(key, { at: Date.now(), value: null });
    return null;
  }
}
