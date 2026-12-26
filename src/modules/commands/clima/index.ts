// Previsão do tempo via Open-Meteo (API pública, sem chave).
//
// Subcomandos:
//   !clima <cidade>      → clima atual
//   !clima <cidade> -3d  → próximos 3 dias
//   !clima --help        → ajuda
import https from 'node:https';
import type { CommandModule, CommandContext } from '../contracts.js';
import { waitReply }  from '../../../utils/dialogue.js';
import { extractText } from '../../../utils/smart-input.js';

interface GeoResult { readonly name: string; readonly latitude: number; readonly longitude: number; readonly country: string; readonly admin1?: string; }
interface CurrentWeather { readonly temperature_2m: number; readonly apparent_temperature: number; readonly weathercode: number; readonly windspeed_10m: number; readonly relative_humidity_2m: number; readonly precipitation: number; }

// WMO Weather codes → emoji + description (PT-BR)
const WMO: Record<number, [string, string]> = {
  0:  ['☀️','Céu limpo'],      1:  ['🌤️','Principalmente limpo'],
  2:  ['⛅','Parcialmente nublado'], 3: ['☁️','Nublado'],
  45: ['🌫️','Nevoeiro'],      48: ['🌫️','Nevoeiro gelado'],
  51: ['🌦️','Garoa leve'],    53: ['🌦️','Garoa moderada'],  55: ['🌧️','Garoa densa'],
  61: ['🌧️','Chuva leve'],    63: ['🌧️','Chuva moderada'], 65: ['🌧️','Chuva forte'],
  71: ['🌨️','Neve leve'],     73: ['❄️','Neve moderada'],  75: ['🌨️','Neve forte'],
  80: ['🌦️','Pancadas leves'], 81: ['⛈️','Pancadas'],      82: ['⛈️','Pancadas fortes'],
  95: ['⛈️','Tempestade'],    96: ['⛈️','Tempestade c/ granizo'], 99: ['⛈️','Tempestade severa'],
};

function fetchJson<T>(url: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: 8000 }, (res) => {
      let data = '';
      res.on('data', (d: Buffer) => { data += d.toString(); });
      res.on('end', () => {
        try { resolve(JSON.parse(data) as T); }
        catch { reject(new Error('JSON inválido')); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
  });
}

async function geocode(city: string): Promise<GeoResult | null> {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=pt&format=json`;
  const data = await fetchJson<{ results?: GeoResult[] }>(url);
  return data.results?.[0] ?? null;
}

async function getWeather(lat: number, lon: number): Promise<{ current: CurrentWeather; daily: { time: string[]; temperature_2m_max: number[]; temperature_2m_min: number[]; weathercode: number[]; precipitation_sum: number[] } }> {
  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${lat}&longitude=${lon}` +
    `&current=temperature_2m,apparent_temperature,weathercode,windspeed_10m,relative_humidity_2m,precipitation` +
    `&daily=temperature_2m_max,temperature_2m_min,weathercode,precipitation_sum` +
    `&timezone=America%2FSao_Paulo&forecast_days=4`;
  return fetchJson<{
    current: CurrentWeather;
    daily: { time: string[]; temperature_2m_max: number[]; temperature_2m_min: number[]; weathercode: number[]; precipitation_sum: number[] };
  }>(url);
}

const DAYS_PT = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n, argl, sql } = ctx;

  if (argl.includes('--help')) {
    await session.reply(message, i18n.t('command.clima.help'));
    return;
  }

  const showForecast = argl.includes('-3d') || argl.includes('-forecast');

  // Extrai cidade dos args ou da mensagem citada
  const { text: rawCity } = extractText(ctx, 0);
  const city = rawCity.replace(/-3d|-forecast/gi, '').trim();

  if (city === "") {
    await session.reply(message, i18n.t('command.clima.usage'));
    return;
  }

  const waiting = await waitReply(sql, i18n);
  await session.reply(message, waiting);

  let geo: GeoResult | null;
  try {
    geo = await geocode(city);
  } catch {
    await session.reply(message, i18n.t('command.clima.error'));
    return;
  }

  if (geo == null) {
    await session.reply(message, i18n.t('command.clima.not_found', { city }));
    return;
  }

  let weather: Awaited<ReturnType<typeof getWeather>>;
  try {
    weather = await getWeather(geo.latitude, geo.longitude);
  } catch {
    await session.reply(message, i18n.t('command.clima.error'));
    return;
  }

  const cur    = weather.current;
  const [emoji, desc] = WMO[cur.weathercode] ?? ['🌡️', 'Desconhecido'];
  const loc    = [geo.name, geo.admin1, geo.country].filter(Boolean).join(', ');

  let text =
    `${emoji} *Clima em ${loc}*\n\n` +
    `🌡️ Temperatura: *${Math.round(cur.temperature_2m)}°C* (sensação *${Math.round(cur.apparent_temperature)}°C*)\n` +
    `📋 Condição: *${desc}*\n` +
    `💧 Humidade: *${cur.relative_humidity_2m}%*\n` +
    `💨 Vento: *${Math.round(cur.windspeed_10m)} km/h*\n` +
    `🌧️ Precipitação: *${cur.precipitation} mm*`;

  if (showForecast) {
    const { time, temperature_2m_max, temperature_2m_min, weathercode, precipitation_sum } = weather.daily;
    const forecastLines = time.slice(1, 4).map((t, i) => {
      const date = new Date(t + 'T12:00:00');
      const day  = DAYS_PT[date.getDay()] ?? t;
      const [e2] = WMO[weathercode[i+1]!] ?? ['🌡️'];
      return `${e2} *${day}*: ${Math.round(temperature_2m_min[i+1] ?? 0)}–${Math.round(temperature_2m_max[i+1] ?? 0)}°C | 🌧️ ${precipitation_sum[i+1]?.toFixed(1) ?? 0}mm`;
    });
    text += `\n\n📅 *Próximos 3 dias:*\n${forecastLines.join('\n')}`;
  }

  await session.reply(message, text);
}

export const meta = {
  name:        'Clima',
  aliases:     ['clima','tempo','weather','previsao','previsão'],
  description: 'Previsão do tempo por cidade. Sem necessidade de API key.',
  usage:       '!clima <cidade> [-3d para previsão de 3 dias]',
  requiredLevel: 'user' as const,
  category:    'tools',
} as const;

export default { handler, meta } satisfies CommandModule;
