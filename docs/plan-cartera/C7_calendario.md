# C7 · Calendario: earnings y reuniones de la Fed

**Branch:** `feat/cartera-c7-calendario`
**Tamaño:** M
**Objetivo:** una vista **Calendario** en Cartera con las fechas que importan para la cartera (borrador §4.4):
- **Earnings** (presentación de resultados) de los activos del catálogo, traídos de Finnhub con **una sola consulta** para los próximos 90 días.
- **Reuniones de la Fed (FOMC)**, leídas de la **página oficial** de la Fed con un botón y confirmación del usuario, con **carga manual** de respaldo (D16).
- Horarios en **hora de Buenos Aires**.

**Fuera de alcance:** notificaciones o recordatorios (Telegram), eventos personalizados, dividendos, earnings de mercados fuera de EE.UU., otros eventos macro (CPI, empleo).

---

## Prerrequisitos (verificar antes de T1; si algo falla, detenerse y avisar)
- [ ] C6 mergeada en `main` (existe `server/routes/carteraPortfolio.js`).
- [ ] No existe la tabla `cartera_events`.
- [ ] `FINNHUB_API_KEY` configurada por el usuario (C1). La lectura de la página de la Fed no necesita key.

## Contexto a leer
- `AGENTS.md` (§7: llamadas salientes permitidas, incluida `www.federalreserve.gov`), `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md`
- `docs/plan-cartera/01_DECISIONES_Y_MODELO.md` §5 (D15, D16) y §6.3
- `server/services/marketData/finnhub.js`, `server/services/marketData/providerError.js`
- `server/services/carteraRefresh.js` (`recordApiCall`), `server/services/carteraQueries.js` (`loadCarteraPositions`)
- `client/src/components/cartera/CarteraView.jsx`, `labels.js`, `client/src/services/api.js`

## Archivos permitidos
| Archivo | Acción |
|---|---|
| `docs/plan-cartera/C7_spike.md` | CREAR |
| `server/db.js` | MODIFICAR (solo agregar la tabla al bloque de Cartera) |
| `server/routes/settings.js` | MODIFICAR (solo `PATRIMONIO_TABLES` y `version`) |
| `server/services/carteraCalendar.js` | CREAR |
| `server/services/carteraCalendar.test.js` | CREAR |
| `server/services/marketData/finnhub.js` | MODIFICAR (solo agregar `getEarningsCalendar`) |
| `server/services/marketData/federalReserve.js` | CREAR |
| `server/services/carteraCalendarService.js` | CREAR |
| `server/routes/carteraCalendar.js` | CREAR |
| `server/routes/carteraCalendar.test.js` | CREAR |
| `server/index.js` | MODIFICAR (solo registrar el router) |
| `client/src/services/api.js` | MODIFICAR (solo agregar funciones al final) |
| `client/src/components/cartera/labels.js` | MODIFICAR (solo agregar etiquetas y helpers de fecha) |
| `client/src/components/cartera/CarteraView.jsx` | MODIFICAR (quinta vista) |
| `client/src/components/cartera/CalendarView.jsx` | CREAR |
| `client/src/components/cartera/modals/FedImportModal.jsx` | CREAR |
| `client/src/components/cartera/modals/FedManualModal.jsx` | CREAR |
| `PROJECT_INDEX.md` | MODIFICAR |

## NO hacer
- No llamar a Finnhub por activo: el calendario de earnings se pide **una vez** para toda la ventana y se filtra por los tickers del catálogo.
- No guardar fechas de la Fed sin que el usuario confirme la vista previa.
- No pedir a la Fed nada más que la página pública del calendario (sin parámetros).
- No agregar dependencias (el HTML se lee con una expresión regular sobre la estructura verificada; no se agrega un parser de HTML).
- No tocar el módulo viejo, Cuentas ni `analytics.js`. No usar íconos fuera de la lista de AGENTS.md §8.

---

## T1 · Lógica pura (`server/services/carteraCalendar.js`)
Crear con **exactamente** este contenido (probado al escribir el plan contra la página real de la Fed):
```js
// Pure helpers for the Cartera calendar (no db, no network).

export const EARNINGS_HINTS = ['bmo', 'amc', 'dmh'];
// Usual release time of FOMC statements (verified on an official statement: "For release at 2:00 p.m.").
export const FOMC_STATEMENT_TIME_NY = '14:00';

const MONTHS = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10,
  nov: 11, november: 11, dec: 12, december: 12
};

const pad = (n) => String(n).padStart(2, '0');

function isoDate(year, month, day) {
  const d = `${year}-${pad(month)}-${pad(day)}`;
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d ? d : null;
}

// One meeting from the page texts: year '2026', month 'January' or 'Apr/May', date '27-28', '17-18*' or '30-1'.
// Returns { start, end, has_projections } or null (e.g. '22 (notation vote)' is not a scheduled meeting).
export function parseFomcMeeting(year, monthText, dateText) {
  const date = String(dateText || '').trim();
  if (!/^\d{1,2}(-\d{1,2})?\*?$/.test(date)) return null;
  const months = String(monthText || '').toLowerCase().split('/').map((m) => MONTHS[m.trim()]);
  if (months.length === 0 || months.some((m) => !m)) return null;
  const [startDay, endDay] = date.replace('*', '').split('-').map(Number);
  const startMonth = months[0];
  const endMonth = months[months.length - 1];
  const startYear = Number(year);
  const endYear = endMonth < startMonth ? startYear + 1 : startYear;
  const start = isoDate(startYear, startMonth, startDay);
  const end = isoDate(endYear, endMonth, endDay ?? startDay);
  if (!start || !end || end < start) return null;
  return { start, end, has_projections: date.endsWith('*') };
}

// Scheduled meetings found in the official FOMC calendar page
// (https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm), sorted by date.
export function parseFomcCalendar(html) {
  const re = /<h4>\s*<a[^>]*>\s*(\d{4}) FOMC Meetings\s*<\/a>\s*<\/h4>|fomc-meeting__month[^>]*>\s*<strong>([^<]+)<\/strong>|fomc-meeting__date[^>]*>([^<]+)</g;
  const meetings = [];
  let year = null;
  let month = null;
  let m;
  while ((m = re.exec(String(html || ''))) !== null) {
    if (m[1]) year = m[1];
    else if (m[2]) month = m[2].trim();
    else if (m[3] && year && month) {
      const meeting = parseFomcMeeting(year, month, m[3]);
      if (meeting) meetings.push(meeting);
    }
  }
  return meetings.sort((a, b) => (a.start < b.start ? -1 : 1));
}

// Converts a New York wall-clock time on a date to a UTC ISO string (handles daylight saving time).
export function nyTimeToUtcIso(date, time) {
  const [h, min] = time.split(':').map(Number);
  const guess = Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)), h, min);
  const offsetMinutes = (ts) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York', hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
    }).formatToParts(new Date(ts));
    const get = (type) => Number(parts.find((p) => p.type === type).value);
    return (Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute')) - ts) / 60000;
  };
  return new Date(guess - offsetMinutes(guess) * 60000).toISOString();
}

// Earnings rows from a Finnhub /calendar/earnings response, only for the given tickers.
export function normalizeEarnings(body, tickers) {
  const wanted = new Set(tickers);
  const list = Array.isArray(body?.earningsCalendar) ? body.earningsCalendar : [];
  return list
    .filter((e) => e && wanted.has(e.symbol) && typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date))
    .map((e) => ({
      symbol: e.symbol,
      date: e.date,
      hour: EARNINGS_HINTS.includes(e.hour) ? e.hour : null,
      fiscal_period: Number.isInteger(e.quarter) && Number.isInteger(e.year) ? `Q${e.quarter} ${e.year}` : null,
      eps_estimate: Number.isFinite(e.epsEstimate) ? e.epsEstimate : null,
      revenue_estimate: Number.isFinite(e.revenueEstimate) ? e.revenueEstimate : null
    }));
}
```

Crear `server/services/carteraCalendar.test.js` con **exactamente** este contenido (HTML con la misma estructura que la página oficial, con años inventados):
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFomcMeeting, parseFomcCalendar, nyTimeToUtcIso, normalizeEarnings } from './carteraCalendar.js';

// Same markup shape as the official FOMC calendar page; the years are invented (2030-2031).
const HTML = `
<div class="panel panel-default"><div class="panel-heading"><h4><a id="1">2030 FOMC Meetings</a></h4></div>
  <div class="row fomc-meeting">
    <div class="fomc-meeting__month col-xs-5"><strong>January</strong></div>
    <div class="fomc-meeting__date col-xs-4">29-30</div>
  </div>
  <div class="fomc-meeting--shaded row fomc-meeting">
    <div class="fomc-meeting--shaded fomc-meeting__month col-xs-5"><strong>Apr/May</strong></div>
    <div class="fomc-meeting__date col-xs-4">30-1*</div>
  </div>
  <div class="row fomc-meeting">
    <div class="fomc-meeting__month col-xs-5"><strong>August</strong></div>
    <div class="fomc-meeting__date col-xs-4">22 (notation vote)</div>
  </div>
</div>
<div class="panel panel-default"><div class="panel-heading"><h4><a id="2">2031 FOMC Meetings</a></h4></div>
  <div class="row fomc-meeting">
    <div class="fomc-meeting__month col-xs-5"><strong>March</strong></div>
    <div class="fomc-meeting__date col-xs-4">18-19*</div>
  </div>
</div>`;

test('parseFomcCalendar reads years, cross-month meetings and projections; skips notation votes', () => {
  assert.deepEqual(parseFomcCalendar(HTML), [
    { start: '2030-01-29', end: '2030-01-30', has_projections: false },
    { start: '2030-04-30', end: '2030-05-01', has_projections: true },
    { start: '2031-03-18', end: '2031-03-19', has_projections: true }
  ]);
  assert.deepEqual(parseFomcCalendar('<html></html>'), []);
});

test('parseFomcMeeting handles year changes and invalid dates', () => {
  assert.deepEqual(parseFomcMeeting('2030', 'Dec/Jan', '31-1'), { start: '2030-12-31', end: '2031-01-01', has_projections: false });
  assert.equal(parseFomcMeeting('2030', 'February', '30-31'), null);
  assert.equal(parseFomcMeeting('2030', 'Foo', '1-2'), null);
});

test('nyTimeToUtcIso follows US daylight saving time', () => {
  assert.equal(nyTimeToUtcIso('2030-01-30', '14:00'), '2030-01-30T19:00:00.000Z'); // EST, UTC-5
  assert.equal(nyTimeToUtcIso('2030-07-31', '14:00'), '2030-07-31T18:00:00.000Z'); // EDT, UTC-4
});

test('normalizeEarnings keeps the wanted tickers and valid fields', () => {
  const body = { earningsCalendar: [
    { symbol: 'ZZA', date: '2030-10-30', hour: 'amc', quarter: 3, year: 2030, epsEstimate: 1.5, revenueEstimate: 1000 },
    { symbol: 'OTHER', date: '2030-10-30', hour: 'bmo' },
    { symbol: 'ZZB', date: 'bad', hour: 'bmo' },
    { symbol: 'ZZB', date: '2030-11-02', hour: '', quarter: null, year: 2030 }
  ] };
  assert.deepEqual(normalizeEarnings(body, ['ZZA', 'ZZB']), [
    { symbol: 'ZZA', date: '2030-10-30', hour: 'amc', fiscal_period: 'Q3 2030', eps_estimate: 1.5, revenue_estimate: 1000 },
    { symbol: 'ZZB', date: '2030-11-02', hour: null, fiscal_period: null, eps_estimate: null, revenue_estimate: null }
  ]);
  assert.deepEqual(normalizeEarnings({}, ['ZZA']), []);
});
```
**Check:** `npm test` → +4 tests.
**Commit:** `feat(cartera-c7): T1 lectura del calendario FOMC y earnings`

---

## T2 · Spike
Verificado al escribir el plan (2026-10-15):
- **Finnhub** (especificación oficial `https://finnhub.io/static/swagger.json`): `GET /calendar/earnings` con `from`, `to`, `symbol` (opcional) e `international`. El plan gratuito dice "1 month of historical earnings and new updates". La respuesta es `{ earningsCalendar: [{ symbol, date, hour, year, quarter, epsEstimate, epsActual, revenueEstimate, revenueActual }] }`, donde `hour` es `bmo` (antes de la apertura), `amc` (después del cierre) o `dmh` (durante la rueda).
- **Fed** (`https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm`, leída con `fetch` de Node sin cabeceras especiales: respondió 200): cada año es un `<h4><a …>AAAA FOMC Meetings</a></h4>`. Cada reunión tiene un `<div class="… fomc-meeting__month …"><strong>Mes</strong></div>` (el mes completo o `Apr/May` si cruza de mes) y un `<div class="fomc-meeting__date …">27-28</div>`. El `*` marca las reuniones con proyecciones, y entradas como `22 (notation vote)` no son reuniones programadas. El parser de T1, probado sobre la página real, encontró 56 reuniones entre 2021 y 2027; la de 2027 figura como tentativa.
- **Hora del comunicado:** un comunicado oficial (`/newsevents/pressreleases/monetary20260128a.htm`) dice "For release at 2:00 p.m. EST". El plan usa 14:00 de Nueva York como hora **habitual** del anuncio.

Pasos del agente (sin pegar la key ni respuestas completas):
1. Con la key en `.env`, pedir el calendario de 90 días y contar filas y campos (sin imprimir datos):
   ```powershell
   $fh = (Select-String -Path .env -Pattern '^FINNHUB_API_KEY=(.+)$').Matches[0].Groups[1].Value
   $from = (Get-Date).ToString('yyyy-MM-dd'); $to = (Get-Date).AddDays(90).ToString('yyyy-MM-dd')
   $r = Invoke-RestMethod "https://finnhub.io/api/v1/calendar/earnings?from=$from&to=$to&token=$fh"
   "filas: " + $r.earningsCalendar.Count
   "campos: " + (($r.earningsCalendar | Select-Object -First 1 | Get-Member -MemberType NoteProperty).Name -join ',')
   "horas: " + (($r.earningsCalendar | Group-Object hour | ForEach-Object { $_.Name + '=' + $_.Count }) -join ' ')
   Remove-Variable fh
   ```
2. Volver a correr el parser sobre la página real de la Fed y anotar cuántas reuniones futuras devuelve:
   `node -e "import('./server/services/carteraCalendar.js').then(async m=>{const h=await (await fetch('https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm')).text();const r=m.parseFomcCalendar(h);console.log(r.length, r.filter(x=>x.end>=new Date().toISOString().slice(0,10)).length)})"`.
3. Crear `docs/plan-cartera/C7_spike.md` con: cantidad de filas, campos, valores de `hour`, si la respuesta sin `symbol` trae todo el mercado (más de 100 filas) y el resultado del paso 2.

**Reglas de corte** (detenerse y avisar):
- `/calendar/earnings` responde 401/403 con la key gratuita, o no trae fechas futuras.
- La consulta sin `symbol` trae solo unos pocos activos (en ese caso habría que consultar por símbolo, con más llamadas: lo decide el usuario).
- El parser de T1 devuelve 0 reuniones sobre la página real (cambió el HTML).

**Commit:** `docs(cartera-c7): T2 resultado del spike del calendario`

---

## T3 · Tabla, backup y clientes externos
### 3.1 `server/db.js`
Dentro del `db.exec` del bloque de Cartera, **después** de la tabla `cartera_llm_suggestions` (C5) y su índice, agregar **exactamente**:
```sql
    CREATE TABLE IF NOT EXISTS cartera_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      asset_id INTEGER,
      title TEXT NOT NULL,
      event_date TEXT NOT NULL,
      event_time_utc TEXT,
      time_hint TEXT,
      fiscal_period TEXT,
      eps_estimate REAL,
      revenue_estimate REAL,
      has_projections INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL,
      external_key TEXT UNIQUE,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (asset_id) REFERENCES cartera_assets(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_cartera_events_date ON cartera_events(event_date);
```
`event_type` (`'earnings'`, `'fed'`), `time_hint` (`'bmo'`, `'amc'`, `'dmh'`) y `source` (`'finnhub'`, `'federalreserve'`, `'manual'`) se validan en código, sin `CHECK`. `event_date` es la fecha del evento (para la Fed, el **día del anuncio**, segundo día de la reunión). `external_key` evita duplicados: `earnings:<TICKER>:<fecha>` y `fed:<fecha>`.

### 3.2 `server/routes/settings.js`
1. Agregar `'cartera_events'` al final de `PATRIMONIO_TABLES`.
2. `version: '1.10'` → `version: '1.11'`.

### 3.3 `finnhub.js`: agregar al final, **exacto**
```js
// Earnings calendar for a date window (all US symbols; filter afterwards). Returns the raw body.
export async function getEarningsCalendar(from, to) {
  return finnhubGet('/calendar/earnings', { from, to });
}
```

### 3.4 `server/services/marketData/federalReserve.js` (exacto)
```js
import { ProviderError } from './providerError.js';

// Official FOMC calendar page. Public, no key, no parameters: nothing about the user is sent.
export const FOMC_CALENDAR_URL = 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm';
const TIMEOUT_MS = 15000;

export async function fetchFomcCalendarHtml() {
  let res;
  try {
    res = await fetch(FOMC_CALENDAR_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    throw new ProviderError(`La página de la Fed no respondió (${err.name}).`);
  }
  if (!res.ok) throw new ProviderError(`La página de la Fed respondió con error ${res.status}.`, res.status);
  return res.text();
}
```

**Checks:** `npm test` verde; `GET /api/settings/backup` → `version: '1.11'` con `cartera_events: []`.
**Commit:** `feat(cartera-c7): T3 tabla de eventos y clientes del calendario`

---

## T4 · Servicio (`server/services/carteraCalendarService.js`)
Implementación de referencia (copiar tal cual):
```js
import { db, withTransaction } from '../db.js';
import { todayISO, isValidDate } from '../utils/validation.js';
import { hasFinnhubKey, getEarningsCalendar } from './marketData/finnhub.js';
import { fetchFomcCalendarHtml } from './marketData/federalReserve.js';
import { ProviderError } from './marketData/providerError.js';
import { recordApiCall } from './carteraRefresh.js';
import { loadCarteraPositions } from './carteraQueries.js';
import { normalizeEarnings, parseFomcCalendar, nyTimeToUtcIso, FOMC_STATEMENT_TIME_NY } from './carteraCalendar.js';

export const EARNINGS_DAYS_BACK = 7;
export const EARNINGS_DAYS_AHEAD = 90;
export const EARNINGS_TTL_HOURS = 12;

export class CalendarError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

export function lastEarningsRefresh() {
  return db.prepare(`
    SELECT MAX(called_at) AS at FROM cartera_api_calls
    WHERE provider = 'finnhub' AND endpoint = 'calendar/earnings' AND status = 'ok'
  `).get().at || null;
}

function earningsAreFresh() {
  const at = lastEarningsRefresh();
  return Boolean(at) && Date.now() - Date.parse(`${at.replace(' ', 'T')}Z`) < EARNINGS_TTL_HOURS * 3600000;
}

// One Finnhub call for the whole window; replaces the Finnhub earnings of that window.
// Returns { refreshed, events, warnings }.
export async function refreshEarnings({ force = false } = {}) {
  if (!force && earningsAreFresh()) return { refreshed: false, events: 0, warnings: [] };
  if (!hasFinnhubKey()) {
    return { refreshed: false, events: 0, warnings: ['No hay clave de Finnhub configurada (FINNHUB_API_KEY en .env): no se actualizan los earnings.'] };
  }
  const assets = db.prepare(`
    SELECT a.id, a.name, l.ticker FROM cartera_assets a
    JOIN cartera_listings l ON l.asset_id = a.id AND l.is_primary = 1 AND l.exchange = 'US'
    WHERE a.is_active = 1 AND a.asset_class IN ('stock', 'etf')
  `).all();
  if (assets.length === 0) return { refreshed: false, events: 0, warnings: [] };

  const from = addDays(todayISO(), -EARNINGS_DAYS_BACK);
  const to = addDays(todayISO(), EARNINGS_DAYS_AHEAD);
  let body;
  try {
    body = await getEarningsCalendar(from, to);
    recordApiCall('finnhub', 'calendar/earnings', null, 'ok');
  } catch (err) {
    recordApiCall('finnhub', 'calendar/earnings', null, err instanceof ProviderError && err.status === 429 ? 'limit' : 'error');
    if (err instanceof ProviderError) return { refreshed: false, events: 0, warnings: [err.message] };
    throw err;
  }

  const byTicker = new Map(assets.map((a) => [a.ticker, a]));
  const rows = normalizeEarnings(body, [...byTicker.keys()]);
  withTransaction(() => {
    db.prepare(`
      DELETE FROM cartera_events WHERE event_type = 'earnings' AND source = 'finnhub' AND event_date BETWEEN ? AND ?
    `).run(from, to);
    const insert = db.prepare(`
      INSERT INTO cartera_events
        (event_type, asset_id, title, event_date, time_hint, fiscal_period, eps_estimate, revenue_estimate, source, external_key)
      VALUES ('earnings', ?, ?, ?, ?, ?, ?, ?, 'finnhub', ?)
      ON CONFLICT(external_key) DO UPDATE SET
        time_hint = excluded.time_hint, fiscal_period = excluded.fiscal_period, eps_estimate = excluded.eps_estimate,
        revenue_estimate = excluded.revenue_estimate, updated_at = datetime('now')
    `);
    for (const r of rows) {
      const asset = byTicker.get(r.symbol);
      insert.run(asset.id, `Resultados de ${r.symbol}`, r.date, r.hour, r.fiscal_period, r.eps_estimate, r.revenue_estimate,
        `earnings:${r.symbol}:${r.date}`);
    }
  });
  return { refreshed: true, events: rows.length, warnings: [] };
}

function fedRow(meeting) {
  return {
    event_date: meeting.end,
    meeting_start: meeting.start,
    has_projections: meeting.has_projections,
    event_time_utc: nyTimeToUtcIso(meeting.end, FOMC_STATEMENT_TIME_NY),
    external_key: `fed:${meeting.end}`
  };
}

// Future meetings from the official page, marked as new or already saved. Nothing is stored here.
export async function previewFedMeetings() {
  let html;
  try {
    html = await fetchFomcCalendarHtml();
  } catch (err) {
    if (err instanceof ProviderError) throw new CalendarError(`${err.message} Podés cargar las fechas a mano.`, 400);
    throw err;
  }
  const today = todayISO();
  const meetings = parseFomcCalendar(html).filter((m) => m.end >= today).map(fedRow);
  if (meetings.length === 0) {
    throw new CalendarError('No se encontraron reuniones futuras en la página de la Fed (puede haber cambiado su formato). Cargalas a mano.', 400);
  }
  const exists = db.prepare('SELECT 1 FROM cartera_events WHERE external_key = ?');
  return meetings.map((m) => ({ ...m, status: exists.get(m.external_key) ? 'existing' : 'new' }));
}

// Re-reads the official page (does not trust the browser) and stores the new meetings.
export async function saveFedMeetings() {
  const preview = await previewFedMeetings();
  const toSave = preview.filter((m) => m.status === 'new');
  withTransaction(() => {
    const insert = db.prepare(`
      INSERT INTO cartera_events (event_type, title, event_date, event_time_utc, has_projections, source, external_key)
      VALUES ('fed', 'Decisión de tasas de la Fed (FOMC)', ?, ?, ?, 'federalreserve', ?)
    `);
    for (const m of toSave) insert.run(m.event_date, m.event_time_utc, m.has_projections ? 1 : 0, m.external_key);
  });
  return { saved: toSave.length, skipped: preview.length - toSave.length };
}

// Manual fallback (D16): one FOMC decision day.
export function addManualFedMeeting({ date, has_projections }) {
  if (!isValidDate(date)) throw new CalendarError('Fecha inválida.', 400);
  const key = `fed:${date}`;
  if (db.prepare('SELECT 1 FROM cartera_events WHERE external_key = ?').get(key)) {
    throw new CalendarError('Ya hay una reunión de la Fed cargada en esa fecha.', 409);
  }
  const info = db.prepare(`
    INSERT INTO cartera_events (event_type, title, event_date, event_time_utc, has_projections, source, external_key)
    VALUES ('fed', 'Decisión de tasas de la Fed (FOMC)', ?, ?, ?, 'manual', ?)
  `).run(date, nyTimeToUtcIso(date, FOMC_STATEMENT_TIME_NY), has_projections ? 1 : 0, key);
  return Number(info.lastInsertRowid);
}

// Events in a window, with the asset ticker and whether the user holds it.
export function listEvents({ from = todayISO(), to = addDays(todayISO(), EARNINGS_DAYS_AHEAD) } = {}) {
  const held = new Set(loadCarteraPositions({ includeClosed: false }).map((p) => p.asset_id));
  return db.prepare(`
    SELECT e.*, a.name AS asset_name,
      (SELECT l.ticker FROM cartera_listings l WHERE l.asset_id = e.asset_id ORDER BY l.is_primary DESC, l.id ASC LIMIT 1) AS ticker
    FROM cartera_events e LEFT JOIN cartera_assets a ON a.id = e.asset_id
    WHERE e.event_date BETWEEN ? AND ?
    ORDER BY e.event_date ASC, e.event_type ASC, e.id ASC
  `).all(from, to).map((e) => ({ ...e, has_projections: e.has_projections === 1, in_portfolio: e.asset_id ? held.has(e.asset_id) : false }));
}
```

**Check:** `npm test` verde.
**Commit:** `feat(cartera-c7): T4 servicio del calendario`

---

## T5 · Router (`server/routes/carteraCalendar.js`) y registro
Montado en `/api/cartera/calendar`. Mismas convenciones que C1; `CalendarError` responde con su `status`.

| Método y ruta | Entrada | Respuesta OK | Errores |
|---|---|---|---|
| `GET /` | `?from=&to=` (opcionales, `YYYY-MM-DD`; máximo 366 días entre ambas) | `data: { events: listEvents(...), earnings_refreshed_at: lastEarningsRefresh() }` | 400 fechas inválidas |
| `POST /earnings/refresh` | `{ force?: bool }` | `data: { refreshed, events }`, `warnings` | — |
| `GET /fed/preview` | — | `data: previewFedMeetings()` | 400 si la página no responde o no se pudo leer |
| `POST /fed/confirm` | — | 201, `data: { saved, skipped }` | 400 como arriba |
| `POST /fed/manual` | `{ date, has_projections? }` | 201, `data: { id }` | 400, 409 |
| `DELETE /events/:id` | — | `data: { id }` | 404 |

En `server/index.js`:
1. Debajo de `import carteraPortfolioRouter from './routes/carteraPortfolio.js';`: `import carteraCalendarRouter from './routes/carteraCalendar.js';`
2. **Antes** de `app.use('/api/cartera/portfolio', carteraPortfolioRouter);`: `app.use('/api/cartera/calendar', carteraCalendarRouter);`

**Check:** `Invoke-RestMethod http://127.0.0.1:3001/api/cartera/calendar` → `success: True`.
**Commit:** `feat(cartera-c7): T5 endpoints del calendario`

---

## T6 · Tests HTTP (`server/routes/carteraCalendar.test.js`)
Montar `carteraCalendarRouter` en `/api/cartera/calendar`. **Sin red**: borrar `process.env.FINNHUB_API_KEY` al inicio, y **no** llamar a `/fed/preview` ni a `/fed/confirm` (usan internet). Esos dos se prueban en la verificación manual. Datos inventados; limpieza en `finally`.

Casos obligatorios:
1. **Manual:** `POST /fed/manual` `{ date: <hoy + 10 días>, has_projections: true }` → 201; repetir → 409; `date: '2030-02-30'` → 400.
2. **Listado:** `GET /` trae ese evento con `event_type: 'fed'`, `has_projections: true` y `event_time_utc` = `nyTimeToUtcIso(fecha, '14:00')`; con `from` posterior a la fecha, no aparece; `from=bad` → 400; un rango de más de 366 días → 400.
3. **Earnings sin key:** `POST /earnings/refresh` `{ force: true }` → 200, `refreshed: false` y `warnings` menciona "FINNHUB_API_KEY" (o `warnings` vacío si no hay activos en el catálogo: crear antes un activo manual `ZZC1` para que sí aparezca el aviso).
4. **Earnings guardados:** insertar con `db` un evento `earnings` para el activo `ZZC1` → `GET /` lo trae con `ticker: 'ZZC1'` e `in_portfolio: false`.
5. **Borrar:** `DELETE /events/:id` → 200; repetir → 404.

**Check:** `npm test` verde.
**Commit:** `test(cartera-c7): T6 tests HTTP del calendario`

---

## T7 · Frontend
### 7.1 `client/src/services/api.js`: agregar al final
```js
// ---------------- Cartera: calendar (C7) ----------------
export async function fetchCarteraCalendar(params = {}) {
  const res = await fetch(`${API_BASE}/cartera/calendar${buildQuery(params)}`);
  return res.json();
}
export const refreshCarteraEarnings = (data = {}) => sendJson('POST', `${API_BASE}/cartera/calendar/earnings/refresh`, data);
export async function previewFedCalendar() {
  const res = await fetch(`${API_BASE}/cartera/calendar/fed/preview`);
  return res.json();
}
export const confirmFedCalendar = () => sendJson('POST', `${API_BASE}/cartera/calendar/fed/confirm`);
export const addManualFedMeeting = (data) => sendJson('POST', `${API_BASE}/cartera/calendar/fed/manual`, data);
export const deleteCarteraEvent = (id) => sendJson('DELETE', `${API_BASE}/cartera/calendar/events/${id}`);
```

### 7.2 `labels.js`: agregar al final, **exacto**
```js
export const EARNINGS_HINT_LABELS = { bmo: 'Antes de la apertura', amc: 'Después del cierre', dmh: 'Durante la rueda' };
export const BA_TIMEZONE = 'America/Argentina/Buenos_Aires';

// '15:00' in Buenos Aires time from a UTC ISO string.
export const baTime = (iso) => new Date(iso).toLocaleTimeString('es-AR', { timeZone: BA_TIMEZONE, hour: '2-digit', minute: '2-digit' });

// 'lunes 27 de octubre' from 'YYYY-MM-DD' (the date itself, no timezone shift).
export const longDate = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString('es-AR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
```

### 7.3 `CarteraView.jsx`
Agregar `{ value: 'calendar', label: 'Calendario' }` al final del `SegmentedControl` y renderizar `<CalendarView reloadToken={reloadToken} />`.

### 7.4 `CalendarView.jsx`
- Al montar: `refreshCarteraEarnings({})` (el backend no consulta si los datos tienen menos de 12 h) y después `fetchCarteraCalendar()`. `warnings` en `WarningBox`.
- **Botonera:** "Actualizar earnings" (`secondaryButtonClass`, ícono `RotateCcw`; `refreshCarteraEarnings({ force: true })`), "Traer fechas de la Fed" (`secondaryButtonClass`, ícono `Landmark`; abre `FedImportModal`), "Cargar reunión a mano" (`secondaryButtonClass`, ícono `Plus`; abre `FedManualModal`).
- Debajo, en `text-xs text-slate-500`: "Earnings actualizados {ageLabel(earnings_refreshed_at)} · próximos 90 días · horarios en hora de Buenos Aires".
- **Filtro** (`SegmentedControl`): Todos / Mis posiciones (earnings con `in_portfolio`, más la Fed) / Solo Fed.
- **Lista agrupada por día** (`longDate(event_date)` como encabezado, en mayúscula inicial). Cada evento en una fila de tarjeta:
  - **Earnings:** ícono `BarChart3`, "Resultados de {ticker}" + `asset_name` en `text-xs text-slate-500`, `EARNINGS_HINT_LABELS[time_hint]` (o "Horario a confirmar"), `fiscal_period` y, si hay, "EPS estimado {formatDecimal(eps_estimate, 2)}". Si `in_portfolio`, etiqueta "En cartera" (`bg-emerald-500/10 text-emerald-300`).
  - **Fed:** ícono `Landmark`, "Decisión de tasas de la Fed (FOMC)", "Anuncio {baTime(event_time_utc)} (hora de Buenos Aires)", y "Con proyecciones económicas" si `has_projections`. Origen en `text-[10px] text-slate-500`: "Fuente: federalreserve.gov" o "Cargada a mano".
  - Botón `Trash2` por evento con `window.confirm('¿Quitar este evento del calendario?')`.
- **Vacío:** "No hay eventos en los próximos 90 días. Actualizá los earnings o traé las fechas de la Fed."

### 7.5 `modals/FedImportModal.jsx` (título "Fechas de la Fed")
- Al abrir: `previewFedCalendar()` con `Loader2`. Error → `ErrorBox` + texto "Podés cargar las fechas a mano." y botón "Cargar a mano" (cierra este modal y abre `FedManualModal`).
- Lista de reuniones futuras: `longDate(event_date)` (día del anuncio), "Reunión del {formatDate(meeting_start)} al {formatDate(event_date)}", "Con proyecciones" si corresponde, y estado "Nueva" (emerald) o "Ya cargada" (slate).
- Texto en `text-xs text-slate-500`: "Fuente: página oficial de la Reserva Federal (federalreserve.gov). Las reuniones del año próximo pueden ser tentativas."
- Botones: "Cancelar" y "Guardar {n} reuniones nuevas" (deshabilitado si no hay nuevas). Al confirmar, muestra "Se guardaron {saved} reuniones." y "Entendido" cierra y refresca.

### 7.6 `modals/FedManualModal.jsx` (título "Cargar reunión de la Fed")
Campos: "Día del anuncio" (`type="date"`) y checkbox "Con proyecciones económicas". Nota: "El anuncio suele ser a las 14:00 de Nueva York." Botones "Cancelar" y "Guardar"; error del backend en `ErrorBox`.

**Checks:** `npm run build` y `npm --prefix client run lint` sin errores nuevos.
**Commit:** `feat(cartera-c7): T7 vista Calendario`

---

## T8 · Documentación (`PROJECT_INDEX.md`)
- Árbol: `carteraCalendar.js` (+ test), `carteraCalendarService.js`, `marketData/federalReserve.js`, `routes/carteraCalendar.js` (+ test), `CalendarView.jsx`, `FedImportModal.jsx`, `FedManualModal.jsx`.
- Sección 2: tabla `cartera_events`.
- Sección 3: endpoints de `carteraCalendar.js`.
- Sección 3.G: backup `version 1.11`.
- Llamadas salientes: `finnhub.io/api/v1/calendar/earnings` (una vez cada 12 h como máximo) y la página del calendario FOMC de `www.federalreserve.gov` (solo con el botón).
- Actualizar "Última actualización".

**Commit:** `docs(cartera-c7): actualizar PROJECT_INDEX`

---

## Verificación manual de la fase
Con backup previo: `Copy-Item data\finanzas.db data\finanzas.pre-c7.db`.

- [ ] `npm test` → todo verde. `npm run build` OK. Lint sin errores nuevos.
- [ ] Cartera → Calendario: con activos de EE.UU. en el catálogo, aparecen sus próximos earnings con el horario aproximado; los que están en cartera tienen "En cartera".
- [ ] Volver a abrir la vista antes de 12 h no consulta a Finnhub de nuevo (no se agrega una fila `calendar/earnings` en `cartera_api_calls`); "Actualizar earnings" sí.
- [ ] "Traer fechas de la Fed" muestra las próximas reuniones (coinciden con la página oficial); "Guardar" las agrega; repetir muestra todas como "Ya cargadas".
- [ ] El horario de la Fed se ve en hora de Buenos Aires (15:00 en invierno de EE.UU. y 16:00 en verano de EE.UU., si no cambian los husos).
- [ ] "Cargar reunión a mano" funciona; cargar la misma fecha dos veces da error.
- [ ] Quitar un evento funciona.
- [ ] El resto de la app sigue igual.
- [ ] Al terminar, ofrecer restaurar `data\finanzas.pre-c7.db`.

---

## Diferencias con `01_DECISIONES_Y_MODELO.md` §4.2
| Cambio | Motivo |
|---|---|
| Sin `event_type = 'custom'` | El borrador pide earnings y Fed; los eventos propios serían alcance extra. Al no haber `CHECK`, se pueden sumar después sin rehacer la tabla. |
| Columnas nuevas `fiscal_period`, `eps_estimate`, `revenue_estimate`, `has_projections`, `updated_at` | Datos que trae Finnhub y que muestra la Fed (reuniones con proyecciones). |
| `source = 'federalreserve'` además de `'finnhub'` y `'manual'` | D16 (b): lectura de la página oficial. |
| Earnings de Finnhub, no de Alpha Vantage | Una consulta de Finnhub no gasta el presupuesto diario de Alpha Vantage (20 consultas, reservado para fundamentales). |

## Qué queda fuera de C0-C8
- Recordatorios por Telegram de earnings o de la Fed (el bot ya tiene un programador de avisos: sería una fase nueva).
- Eventos personalizados y otros datos macro.
