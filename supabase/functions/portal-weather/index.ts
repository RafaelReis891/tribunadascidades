const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "apikey, authorization, content-type, x-client-info",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
};

type Forecast = {
    time: string;
    data: {
        instant: { details: { air_temperature: number } };
        next_1_hours?: { summary: { symbol_code: string } };
        next_6_hours?: { summary: { symbol_code: string } };
    };
};

type Weather = {
    current: { temp: number; symbol: string };
    outlook: Array<{ time: string; temp: number; symbol: string }>;
};

let cache: { key: string; expires: number; result: Weather } | undefined;
let pending: { key: string; result: Promise<Weather> } | undefined;

function point(entry: Forecast) {
    return {
        time: entry.time,
        temp: Math.round(entry.data.instant.details.air_temperature),
        symbol: entry.data.next_1_hours?.summary.symbol_code || entry.data.next_6_hours?.summary.symbol_code || "",
    };
}

async function getForecast(latitude: number, longitude: number, contact: string, key: string) {
    const url = new URL("https://api.met.no/weatherapi/locationforecast/2.0/compact");
    url.search = new URLSearchParams({ lat: latitude.toFixed(4), lon: longitude.toFixed(4) }).toString();
    const response = await fetch(url, {
        headers: { "User-Agent": contact },
        signal: AbortSignal.timeout(6500),
    });
    if (!response.ok) throw new Error("MET Norway HTTP " + response.status);
    const raw = await response.json();
    const entries: Forecast[] = raw.properties.timeseries;
    if (!entries.length) throw new Error("Previsão vazia");
    const current = point(entries[0]);
    const outlook = [6, 12, 24].flatMap(hours => {
        const target = Date.parse(current.time) + hours * 3600000;
        const entry = entries.find(item => Date.parse(item.time) >= target);
        return entry ? [point(entry)] : [];
    });
    const result = { current, outlook };
    const expires = Date.parse(response.headers.get("expires") || "");
    cache = { key, expires: expires > Date.now() ? expires : Date.now() + 30 * 60000, result };
    return result;
}

Deno.serve(async request => {
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (request.method !== "GET") return Response.json({ error: "Método inválido" }, { status: 405, headers: cors });
    try {
        const contact = Deno.env.get("PORTAL_WEATHER_USER_AGENT");
        if (!contact) throw new Error("PORTAL_WEATHER_USER_AGENT ausente");
        const api = Deno.env.get("SUPABASE_URL");
        const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
        if (!api || !anonKey) throw new Error("Supabase indisponível");
        const config = await fetch(api + "/rest/v1/portal_settings?id=eq.1&select=weather_city,weather_lat,weather_lon", {
            headers: { apikey: anonKey, Authorization: "Bearer " + anonKey },
            signal: AbortSignal.timeout(4500),
        });
        if (!config.ok) throw new Error("Configurações indisponíveis");
        const [settings] = await config.json();
        if (!settings?.weather_city || settings.weather_lat == null || settings.weather_lon == null) {
            return Response.json({ error: "Cidade não configurada" }, { status: 404, headers: cors });
        }
        const lat = Number(settings.weather_lat);
        const lon = Number(settings.weather_lon);
        const key = lat + "," + lon;
        let result: Weather;
        if (cache?.key === key && cache.expires > Date.now()) result = cache.result;
        else {
            const job = pending?.key === key ? pending : { key, result: getForecast(lat, lon, contact, key) };
            pending = job;
            try { result = await job.result; }
            finally { if (pending === job) pending = undefined; }
        }
        return Response.json({ ...result, city: settings.weather_city, coordinates: key }, {
            headers: { ...cors, "Cache-Control": "public, max-age=300" },
        });
    } catch (error) {
        console.error("portal-weather:", error);
        return Response.json({ error: "Previsão indisponível" }, { status: 503, headers: cors });
    }
});
