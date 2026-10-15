# C5 · Calls sugeridos por LLM

**Branch:** `feat/cartera-c5-llm`
**Tamaño:** M
**Objetivo:** que una LLM (Gemini por defecto, D13) **sugiera** el call de un activo (`BUY`, `HOLD`, `HOLD → ROTAR`, `SELL`) con una lectura corta y su justificación, a partir de sus datos públicos y del **marco de análisis** del usuario. La sugerencia se guarda **aparte** del call propio, con fecha, proveedor y modelo, y el usuario la **acepta**, la **cambia** o la **descarta**.

Reglas (borrador §4.5b, D13, D14):
- Se pide **a mano**: por activo (botón) o en lote (hasta 10 activos por vez). Nunca automático al abrir la pestaña.
- **Privacidad:** a la LLM solo le llegan datos públicos del activo (ticker, nombre, clase, sector, precio y fundamentales) y el marco de análisis. **Nunca** cantidades, costos, cuentas, posiciones, pesos, ISIN, notas ni la tesis del usuario. Se guarda exactamente lo que se envió (`input_json`) para poder auditarlo.
- **HOLD → ROTAR** solo si una **candidata** de las watchlists es claramente mejor (D14). Las candidatas se envían con los mismos datos públicos.
- El marco de análisis es **editable** por el usuario y tiene un texto por defecto (basado en el dashboard de referencia: "capital-light, ROIC alto, UCITS cuando hay dividendos").
- Siempre se muestra el aviso: **"Sugerencia generada por IA. No es una recomendación de inversión."**

**Fuera de alcance:** opt-in para enviar pesos de cartera (D14 lo deja como opción futura), resumen de earnings, explicación de cambios de call, pedidos por Telegram, otros proveedores de LLM (la interfaz queda lista, pero solo se implementa Gemini).

---

## Prerrequisitos (verificar antes de T1; si algo falla, detenerse y avisar)
- [ ] C4 mergeada en `main` (existe `server/routes/carteraImport.js`). C2 aporta los fundamentales que usa esta fase.
- [ ] No existe la tabla `cartera_llm_suggestions`.
- [ ] `@google/genai` está en `package.json` (dependencia existente; **no** se agrega ninguna nueva).
- [ ] **El usuario** tiene una API key de Gemini cargada en Configuración (`settings.gemini_api_key`) o en `.env` (`GEMINI_API_KEY`). El agente no la lee, no la imprime ni la edita.

## Contexto a leer
- `AGENTS.md`, `docs/plan-cartera/00_FLUJO_DE_TRABAJO.md`
- `docs/plan-cartera/00_BORRADOR_IDEAS.md` §4.5 y §4.5b, `docs/plan-cartera/01_DECISIONES_Y_MODELO.md` §4.2 (`cartera_llm_suggestions`) y §5 (D13, D14)
- `server/services/geminiParser.js` y `server/routes/import.js` (líneas 300-360): cómo el repo resuelve la key (`gemini_api_key` → `GEMINI_API_KEY` → `GOOGLE_API_KEY`) y el modelo (`settings.gemini_model`)
- `server/services/accountQueries.js` (`getSetting`), `server/services/carteraQueries.js`, `server/services/carteraCatalog.js`
- `client/src/components/cartera/CatalogView.jsx`, `modals/AssetModal.jsx`, `labels.js`, `client/src/services/api.js`

## Archivos permitidos
| Archivo | Acción |
|---|---|
| `docs/plan-cartera/C5_spike.md` | CREAR |
| `server/db.js` | MODIFICAR (solo agregar la tabla al bloque de Cartera) |
| `server/routes/settings.js` | MODIFICAR (solo `PATRIMONIO_TABLES` y `version`) |
| `server/services/carteraLlm.js` | CREAR |
| `server/services/carteraLlm.test.js` | CREAR |
| `server/services/llm/geminiProvider.js` | CREAR |
| `server/services/llm/llmProvider.js` | CREAR |
| `server/services/carteraLlmService.js` | CREAR |
| `server/services/carteraQueries.js` | MODIFICAR (agregar la sugerencia pendiente a cada activo) |
| `server/routes/carteraLlm.js` | CREAR |
| `server/routes/carteraLlm.test.js` | CREAR |
| `server/index.js` | MODIFICAR (solo registrar el router) |
| `client/src/services/api.js` | MODIFICAR (solo agregar funciones al final) |
| `client/src/components/cartera/labels.js` | MODIFICAR (solo agregar etiquetas y el aviso) |
| `client/src/components/cartera/CatalogView.jsx` | MODIFICAR (columna de call con la sugerencia, botones de IA) |
| `client/src/components/cartera/modals/AssetModal.jsx` | MODIFICAR (sección "Sugerencia de la IA") |
| `client/src/components/cartera/modals/LlmFrameworkModal.jsx` | CREAR |
| `PROJECT_INDEX.md` | MODIFICAR |

## NO hacer
- No tocar `geminiParser.js`, `import.js` ni la pantalla de Configuración (no se refactoriza la resolución de key/modelo existente; se replica en `geminiProvider.js`).
- No enviar a la LLM nada fuera de `publicAssetSnapshot` (T2). No agregar la tesis, las notas, el ISIN ni datos de posiciones "para dar contexto".
- No loguear prompts, respuestas ni la key.
- No llamar a la LLM al abrir la pestaña ni en segundo plano.
- No cambiar `my_call` sin una acción explícita del usuario ("Aceptar" o "Usar otro call").
- No agregar dependencias. No usar íconos fuera de la lista de AGENTS.md §8.

---

## T1 · Tabla y backup
### 1.1 `server/db.js`
Dentro del `db.exec` del bloque de Cartera, **después** de la tabla `cartera_import_batches` (C4), agregar **exactamente**:
```sql
    CREATE TABLE IF NOT EXISTS cartera_llm_suggestions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id INTEGER NOT NULL,
      suggested_call TEXT NOT NULL CHECK(suggested_call IN ('BUY', 'HOLD', 'HOLD_ROTATE', 'SELL')),
      confidence TEXT,
      summary TEXT NOT NULL,
      rationale TEXT,
      rotate_to_ticker TEXT,
      input_json TEXT NOT NULL,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      prompt_version TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'accepted', 'edited', 'dismissed')),
      decided_call TEXT,
      decided_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (asset_id) REFERENCES cartera_assets(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_cartera_llm_suggestions_asset ON cartera_llm_suggestions(asset_id, created_at);
```
Los dos `CHECK` cubren conjuntos cerrados (los mismos calls que `cartera_assets.my_call` y los 4 estados de una sugerencia). `provider` y `confidence` se validan en código.

### 1.2 `server/routes/settings.js`
1. Agregar `'cartera_llm_suggestions'` al final de `PATRIMONIO_TABLES`.
2. `version: '1.9'` → `version: '1.10'`.

El marco de análisis se guarda en la tabla `settings` existente (clave `cartera_llm_framework`), que ya entra en el backup.

**Checks:** `npm test` verde; `GET /api/settings/backup` → `version: '1.10'` con `cartera_llm_suggestions: []`.
**Commit:** `feat(cartera-c5): T1 tabla de sugerencias de la IA`

---

## T2 · Lógica pura (`server/services/carteraLlm.js`)
Crear con **exactamente** este contenido (probado al escribir el plan):
```js
// Pure helpers for LLM call suggestions (no db, no network).
// Privacy: only public data of the asset goes to the model. Never quantities, costs, accounts or the user's notes.

export const LLM_CALLS = ['BUY', 'HOLD', 'HOLD_ROTATE', 'SELL'];
export const LLM_CONFIDENCE = ['low', 'medium', 'high'];
export const PROMPT_VERSION = 'c5-v1';
export const MAX_CANDIDATES = 10;

export const DEFAULT_FRAMEWORK = [
  'Priorizo negocios capital-light con ROIC alto y sostenido, márgenes altos y buena generación de caja (FCF yield).',
  'Valoro que la valuación sea razonable (PE forward y PEG) frente a la calidad del negocio.',
  'Tomo el consenso y el precio objetivo de los analistas como una referencia más, no como decisión.',
  'Para activos que pagan dividendos prefiero versiones UCITS cuando existen, por eficiencia impositiva.',
  'Si un activo es bueno pero hay una candidata claramente mejor según este marco, sugerí mantener y rotar.'
].join('\n');

// JSON schema of the model answer (Gemini structured output, JSON Schema subset).
export const SUGGESTION_SCHEMA = {
  type: 'object',
  properties: {
    call: { type: 'string', enum: LLM_CALLS },
    confidence: { type: 'string', enum: LLM_CONFIDENCE },
    summary: { type: 'string' },
    rationale: { type: 'string' },
    rotate_to: { type: 'string' }
  },
  required: ['call', 'confidence', 'summary', 'rationale', 'rotate_to']
};

const round4 = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 10000) / 10000);

// Public snapshot of one catalog asset (shape of listCarteraAssets). Whitelisted fields only.
export function publicAssetSnapshot(asset) {
  const primary = (asset.listings || []).find((l) => l.is_primary === 1) || (asset.listings || [])[0] || null;
  const f = asset.fundamentals || {};
  return {
    ticker: primary ? primary.ticker : null,
    name: asset.name,
    asset_class: asset.asset_class,
    sector: asset.sector ?? null,
    industry: asset.industry ?? null,
    currency: primary ? primary.currency : null,
    price: asset.price ? round4(asset.price.price) : null,
    price_date: asset.price ? String(asset.price.as_of).slice(0, 10) : null,
    pe_forward: round4(f.pe_forward),
    peg: round4(f.peg),
    roe: round4(f.roe),
    roic: round4(f.roic),
    gross_margin: round4(f.gross_margin),
    operating_margin: round4(f.operating_margin),
    net_margin: round4(f.net_margin),
    fcf_yield: round4(f.fcf_yield),
    analyst_target: round4(f.analyst_target),
    upside: round4(f.upside),
    recommendations: f.recommendations ?? null
  };
}

// Model input: the asset plus up to MAX_CANDIDATES other assets (for HOLD_ROTATE), framework included.
export function buildLlmInput(asset, candidates, framework) {
  const target = publicAssetSnapshot(asset);
  const others = (candidates || [])
    .filter((c) => c.id !== asset.id)
    .map(publicAssetSnapshot)
    .filter((c) => c.ticker && c.ticker !== target.ticker)
    .slice(0, MAX_CANDIDATES);
  return { framework, asset: target, candidates: others };
}

export function buildPrompt(input) {
  return [
    'Sos un analista de acciones. Proponé un "call" para el ACTIVO según el MARCO DE ANÁLISIS del usuario y los datos provistos.',
    'Reglas:',
    '- Usá solo los datos provistos. Si faltan datos clave, decilo en "rationale" y preferí HOLD.',
    '- Calls posibles: BUY, HOLD, HOLD_ROTATE (mantener pero rotar a una de las CANDIDATAS) y SELL.',
    '- HOLD_ROTATE solo si una candidata es claramente mejor según el marco; en "rotate_to" poné su ticker exacto. En otro caso, "rotate_to" es "" (vacío).',
    '- "summary": lectura de una o dos oraciones. "rationale": justificación breve citando los datos usados. "confidence": low, medium o high.',
    '- Los ratios están expresados como fracción (0.25 = 25 %).',
    '- Respondé en castellano rioplatense.',
    '',
    'MARCO DE ANÁLISIS:',
    input.framework,
    '',
    'ACTIVO (JSON):',
    JSON.stringify(input.asset),
    '',
    'CANDIDATAS PARA ROTAR (JSON):',
    JSON.stringify(input.candidates)
  ].join('\n');
}

// Validates the model answer. Returns { ok: true, value } or { ok: false, error }.
export function parseLlmSuggestion(text, candidateTickers = []) {
  let data;
  try {
    const clean = String(text ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    data = JSON.parse(clean);
  } catch {
    return { ok: false, error: 'La respuesta del modelo no es un JSON válido.' };
  }
  if (!data || typeof data !== 'object') return { ok: false, error: 'La respuesta del modelo está vacía.' };
  if (!LLM_CALLS.includes(data.call)) return { ok: false, error: 'El modelo devolvió un call inválido.' };
  const summary = typeof data.summary === 'string' ? data.summary.trim().slice(0, 400) : '';
  if (!summary) return { ok: false, error: 'El modelo no devolvió la lectura.' };
  let rotateTo = typeof data.rotate_to === 'string' && data.rotate_to.trim() ? data.rotate_to.trim().toUpperCase() : null;
  if (data.call === 'HOLD_ROTATE') {
    if (!rotateTo || !candidateTickers.includes(rotateTo)) {
      return { ok: false, error: 'El modelo sugirió rotar a un activo que no está entre las candidatas.' };
    }
  } else {
    rotateTo = null;
  }
  return {
    ok: true,
    value: {
      call: data.call,
      confidence: LLM_CONFIDENCE.includes(data.confidence) ? data.confidence : null,
      summary,
      rationale: typeof data.rationale === 'string' ? data.rationale.trim().slice(0, 2000) : null,
      rotate_to: rotateTo
    }
  };
}
```

Crear `server/services/carteraLlm.test.js` con **exactamente** este contenido (datos inventados):
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLlmInput, buildPrompt, parseLlmSuggestion, publicAssetSnapshot, DEFAULT_FRAMEWORK } from './carteraLlm.js';

// Catalog-shaped assets with invented values, plus private fields that must never reach the model.
const asset = (id, ticker, extra = {}) => ({
  id, name: `${ticker} Corp`, asset_class: 'stock', sector: 'TECHNOLOGY', industry: 'SOFTWARE',
  isin: 'US0000000000', my_call: 'HOLD', my_thesis: 'texto privado', notes: 'nota privada',
  listings: [{ id: id * 10, ticker, exchange: 'US', currency: 'USD', is_primary: 1 }],
  price: { source: 'finnhub', price: 100.123456, currency: 'USD', as_of: '2026-10-14T20:00:00.000Z' },
  fundamentals: { pe_forward: 25.55555, roic: 0.183333, upside: 0.2, recommendations: { buy: 3 } },
  quantity: '10', cost_basis: 1000, account_id: 7,
  ...extra
});

test('publicAssetSnapshot keeps only whitelisted public fields', () => {
  const s = publicAssetSnapshot(asset(1, 'ZZA'));
  assert.deepEqual(Object.keys(s).sort(), [
    'analyst_target', 'asset_class', 'currency', 'fcf_yield', 'gross_margin', 'industry', 'name', 'net_margin',
    'operating_margin', 'pe_forward', 'peg', 'price', 'price_date', 'recommendations', 'roe', 'roic', 'sector',
    'ticker', 'upside'
  ]);
  assert.equal(s.ticker, 'ZZA');
  assert.equal(s.price, 100.1235);
  assert.equal(s.price_date, '2026-10-14');
  assert.equal(s.pe_forward, 25.5556);
});

test('buildLlmInput excludes the asset itself and private data', () => {
  const input = buildLlmInput(asset(1, 'ZZA'), [asset(1, 'ZZA'), asset(2, 'ZZB'), asset(3, 'ZZC')], DEFAULT_FRAMEWORK);
  assert.deepEqual(input.candidates.map((c) => c.ticker), ['ZZB', 'ZZC']);
  const text = buildPrompt(input);
  for (const secret of ['texto privado', 'nota privada', 'cost_basis', 'quantity', 'account_id', 'my_call', 'US0000000000']) {
    assert.equal(text.includes(secret), false, secret);
  }
  assert.match(text, /MARCO DE ANÁLISIS/);
});

test('parseLlmSuggestion validates call, texts and rotation target', () => {
  const ok = parseLlmSuggestion('```json\n{"call":"BUY","confidence":"high","summary":" Buena ","rationale":"ROIC alto","rotate_to":"ZZB"}\n```', ['ZZB']);
  assert.equal(ok.ok, true);
  assert.equal(ok.value.summary, 'Buena');
  assert.equal(ok.value.rotate_to, null);
  const rotate = parseLlmSuggestion('{"call":"HOLD_ROTATE","confidence":"medium","summary":"Rotar","rationale":"x","rotate_to":"zzb"}', ['ZZB']);
  assert.equal(rotate.value.rotate_to, 'ZZB');
  assert.equal(parseLlmSuggestion('{"call":"HOLD_ROTATE","confidence":"low","summary":"x","rationale":"x","rotate_to":"ZZQ"}', ['ZZB']).ok, false);
  assert.equal(parseLlmSuggestion('{"call":"MAYBE","summary":"x"}').ok, false);
  assert.equal(parseLlmSuggestion('no json').ok, false);
  assert.equal(parseLlmSuggestion('{"call":"SELL","summary":""}').ok, false);
});
```
**Check:** `npm test` → +3 tests.
**Commit:** `feat(cartera-c5): T2 armado del pedido y validación de la respuesta`

---

## T3 · Proveedor de LLM (`server/services/llm/`)
### 3.1 `geminiProvider.js` (exacto)
```js
import { GoogleGenAI } from '@google/genai';
import { getSetting } from '../accountQueries.js';

// Gemini provider for structured JSON answers (Interactions API: https://ai.google.dev/gemini-api/docs/structured-output).
// Same key and model settings as the receipt scanner: settings.gemini_api_key, then GEMINI_API_KEY / GOOGLE_API_KEY;
// settings.gemini_model. Never log the key, the prompt or the answer.
export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';

const clean = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

function resolveKey() {
  return clean(getSetting('gemini_api_key')) || clean(process.env.GEMINI_API_KEY) || clean(process.env.GOOGLE_API_KEY);
}

function resolveModel() {
  return clean(getSetting('gemini_model')) || DEFAULT_GEMINI_MODEL;
}

export const geminiProvider = {
  name: 'gemini',
  isConfigured: () => Boolean(resolveKey()),
  model: () => resolveModel(),
  // Returns the raw text of the answer (expected JSON). Throws on API errors.
  async generateJson({ prompt, schema }) {
    const ai = new GoogleGenAI({ apiKey: resolveKey() });
    const interaction = await ai.interactions.create({
      model: resolveModel(),
      input: prompt,
      response_format: { type: 'text', mime_type: 'application/json', schema }
    });
    return interaction.output_text || '';
  }
};
```

### 3.2 `llmProvider.js` (exacto)
```js
import { geminiProvider } from './geminiProvider.js';

// Active LLM provider (D13: Gemini by default). A provider is { name, isConfigured(), model(), generateJson({ prompt, schema }) }.
// setLlmProvider lets the HTTP tests inject a fake provider (no network); the app never calls it.
let active = geminiProvider;

export function getLlmProvider() {
  return active;
}

export function setLlmProvider(provider) {
  active = provider || geminiProvider;
}
```
### 3.3 Spike de salida estructurada con Gemini
Fuentes verificadas al escribir el plan (2026-10-15):
- Modelos (https://ai.google.dev/gemini-api/docs/models): `gemini-3.8-flash` figura como estable y es el recomendado junto a `gemini-3.5-flash-lite` para proyectos nuevos. La página no dice qué modelos están en el plan gratuito.
- Salida estructurada (https://ai.google.dev/gemini-api/docs/structured-output): con el SDK de JavaScript, `client.interactions.create({ model, input, response_format: { type: 'text', mime_type: 'application/json', schema } })`; el texto se lee en `interaction.output_text`. El schema es un subconjunto de JSON Schema y admite `enum` en strings.
- El repo ya usa `ai.interactions.create` (`geminiParser.js`) con `@google/genai` 2.24.0 instalado.

⚠️ **Inconsistencia del repo (se reporta, no se corrige):** el modelo por defecto es `gemini-3.6-flash` en `geminiParser.js` y `gemini-3.8-flash` en `import.js`. C5 usa `settings.gemini_model` si existe y, si no, `gemini-3.8-flash` (el recomendado por la doc oficial).

Pasos (el agente; la key la pone el usuario y **no** se imprime):
1. Con `carteraLlm.js` (T2) ya commiteado y los dos archivos de 3.1 y 3.2 creados, correr desde la raíz:
   ```powershell
   node -e "import('dotenv/config').then(async()=>{const {getLlmProvider}=await import('./server/services/llm/llmProvider.js');const {buildPrompt,parseLlmSuggestion,SUGGESTION_SCHEMA,DEFAULT_FRAMEWORK}=await import('./server/services/carteraLlm.js');const p=getLlmProvider();console.log('configurado:',p.isConfigured(),'modelo:',p.model());const input={framework:DEFAULT_FRAMEWORK,asset:{ticker:'ZZDEMO',name:'Demo Corp',asset_class:'stock',sector:'TECHNOLOGY',currency:'USD',price:100,roic:0.2,pe_forward:20,upside:0.1},candidates:[{ticker:'ZZALT',name:'Alt Corp',asset_class:'stock',roic:0.35,pe_forward:18,upside:0.3}]};const t0=Date.now();const text=await p.generateJson({prompt:buildPrompt(input),schema:SUGGESTION_SCHEMA});const r=parseLlmSuggestion(text,['ZZALT']);console.log('ms:',Date.now()-t0,'ok:',r.ok,'call:',r.ok?r.value.call:r.error)})"
   ```
   (Datos inventados: `ZZDEMO` y `ZZALT` no son activos reales.)
2. Crear `docs/plan-cartera/C5_spike.md` con: si quedó configurado, qué modelo usó, el tiempo, si `ok` fue `true` y el `call`. **No** pegar el texto completo de la respuesta.

**Reglas de corte** (detenerse y avisar):
- `interactions.create` rechaza `response_format` (error de parámetro) con el SDK instalado.
- La respuesta no se puede validar con `parseLlmSuggestion` en 3 intentos seguidos.
- El modelo configurado no está disponible con la key del usuario (error 403/404): el usuario decide qué modelo poner en `gemini_model`.

**Check:** el spike de 3.3 dio `ok: true`. `C5_spike.md` no contiene la key ni la respuesta completa.
**Commit:** `feat(cartera-c5): T3 proveedor Gemini detrás de una interfaz (con spike)`

---

## T4 · Servicio (`server/services/carteraLlmService.js`)
Implementación de referencia (copiar tal cual):
```js
import { db, withTransaction } from '../db.js';
import { getSetting } from './accountQueries.js';
import { getCarteraAsset, listCarteraAssets } from './carteraQueries.js';
import { getLlmProvider } from './llm/llmProvider.js';
import {
  DEFAULT_FRAMEWORK, PROMPT_VERSION, SUGGESTION_SCHEMA, LLM_CALLS, buildLlmInput, buildPrompt, parseLlmSuggestion
} from './carteraLlm.js';

export const FRAMEWORK_SETTING = 'cartera_llm_framework';
export const MAX_FRAMEWORK_LENGTH = 4000;

// Error with an HTTP status for the router.
export class LlmError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export function getFramework() {
  const saved = getSetting(FRAMEWORK_SETTING, null);
  return saved && saved.trim() ? { framework: saved, is_default: false } : { framework: DEFAULT_FRAMEWORK, is_default: true };
}

// Saves the framework; empty text restores the default (deletes the setting).
export function saveFramework(text) {
  const value = typeof text === 'string' ? text.trim() : '';
  if (value.length > MAX_FRAMEWORK_LENGTH) throw new LlmError(`El marco puede tener hasta ${MAX_FRAMEWORK_LENGTH} caracteres.`, 400);
  if (value === '') {
    db.prepare('DELETE FROM settings WHERE key = ?').run(FRAMEWORK_SETTING);
  } else {
    db.prepare(`
      INSERT INTO settings (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(FRAMEWORK_SETTING, value);
  }
  return getFramework();
}

export function getSuggestion(id) {
  return db.prepare('SELECT * FROM cartera_llm_suggestions WHERE id = ?').get(Number(id)) || null;
}

export function listSuggestions(assetId, limit = 10) {
  return db.prepare(`
    SELECT * FROM cartera_llm_suggestions WHERE asset_id = ?
    ORDER BY created_at DESC, id DESC LIMIT ?
  `).all(Number(assetId), limit);
}

// Asks the model for a call suggestion and stores it as 'pending'.
export async function requestSuggestion(assetId) {
  const provider = getLlmProvider();
  if (!provider.isConfigured()) throw new LlmError('No hay clave de Gemini configurada. Cargala en Configuración.', 400);
  const asset = getCarteraAsset(assetId);
  if (!asset) throw new LlmError('Activo no encontrado.', 404);
  if (!asset.price && !asset.fundamentals) {
    throw new LlmError('Todavía no hay datos de mercado de este activo. Actualizá la pestaña Cartera y probá de nuevo.', 400);
  }

  // Candidates for HOLD_ROTATE: active assets in any watchlist that have market data (D14).
  const candidates = listCarteraAssets({ watchlistId: 'any' }).filter((c) => c.fundamentals || c.price);
  const input = buildLlmInput(asset, candidates, getFramework().framework);
  const tickers = input.candidates.map((c) => c.ticker);

  let text;
  try {
    text = await provider.generateJson({ prompt: buildPrompt(input), schema: SUGGESTION_SCHEMA });
  } catch (err) {
    const code = Number.isInteger(err?.status) ? ` (error ${err.status})` : '';
    throw new LlmError(`No se pudo obtener la sugerencia del modelo${code}. Probá de nuevo en un rato.`, 500);
  }
  const parsed = parseLlmSuggestion(text, tickers);
  if (!parsed.ok) throw new LlmError(parsed.error, 500);

  const v = parsed.value;
  const info = db.prepare(`
    INSERT INTO cartera_llm_suggestions
      (asset_id, suggested_call, confidence, summary, rationale, rotate_to_ticker, input_json, provider, model, prompt_version)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(asset.id, v.call, v.confidence, v.summary, v.rationale, v.rotate_to, JSON.stringify(input),
    provider.name, provider.model(), PROMPT_VERSION);
  return getSuggestion(Number(info.lastInsertRowid));
}

// action: 'accept' (my_call = suggested), 'edit' (my_call = call, distinct from the suggestion), 'dismiss'.
export function decideSuggestion(id, action, call = null) {
  const suggestion = getSuggestion(id);
  if (!suggestion) throw new LlmError('Sugerencia no encontrada.', 404);
  if (suggestion.status !== 'pending') throw new LlmError('Esa sugerencia ya fue resuelta.', 409);
  if (!['accept', 'edit', 'dismiss'].includes(action)) throw new LlmError('Acción inválida.', 400);
  if (action === 'edit' && (!LLM_CALLS.includes(call) || call === suggestion.suggested_call)) {
    throw new LlmError('Elegí un call distinto del sugerido.', 400);
  }
  const status = action === 'accept' ? 'accepted' : action === 'edit' ? 'edited' : 'dismissed';
  const decidedCall = action === 'accept' ? suggestion.suggested_call : action === 'edit' ? call : null;
  withTransaction(() => {
    db.prepare(`
      UPDATE cartera_llm_suggestions SET status = ?, decided_call = ?, decided_at = datetime('now') WHERE id = ?
    `).run(status, decidedCall, suggestion.id);
    if (decidedCall) {
      db.prepare(`
        UPDATE cartera_assets SET
          my_call = ?,
          my_call_updated_at = CASE WHEN my_call IS ? THEN my_call_updated_at ELSE datetime('now') END,
          updated_at = datetime('now')
        WHERE id = ?
      `).run(decidedCall, decidedCall, suggestion.asset_id);
    }
  });
  return getSuggestion(suggestion.id);
}
```
(`my_call IS ?` compara bien también contra `NULL`; el `CASE` mantiene la fecha si el call no cambia, igual que la regla de C1.)

### 4.1 `carteraQueries.js`
En `withRelations`, agregar al objeto de cada activo `llm_suggestion`: la sugerencia **pendiente** más reciente del activo (`{ id, suggested_call, confidence, summary, rotate_to_ticker, model, created_at }`) o `null`. Implementarlo con una función `pendingSuggestionsByAsset(assetIds)` del mismo estilo que `watchlistsByAsset` (una sola consulta con `WHERE status = 'pending'`, quedándose con la de `created_at` más reciente por activo).

**Check:** `npm test` verde.
**Commit:** `feat(cartera-c5): T4 servicio de sugerencias y marco de análisis`

---

## T5 · Router (`server/routes/carteraLlm.js`) y registro
Montado en `/api/cartera/llm`. Mismas convenciones que C1. Los errores `LlmError` responden con su `status` y `{ success: false, error: err.message }`; cualquier otro error, 500.

| Método y ruta | Entrada | Respuesta OK | Errores |
|---|---|---|---|
| `GET /framework` | — | `data: { framework, is_default }` | — |
| `PUT /framework` | `{ framework }` (texto vacío = restaurar el predeterminado) | `data: { framework, is_default }` | 400 si supera 4000 caracteres |
| `GET /status` | — | `data: { configured, provider, model }` (sin la key) | — |
| `POST /assets/:id/suggest` | — | 201, `data: suggestion` | 400 sin key o sin datos de mercado, 404, 500 si el modelo falla o responde algo inválido |
| `GET /assets/:id/suggestions` | — | `data: listSuggestions(id)` (sin `input_json` para la lista; con `input_json` solo en `GET /suggestions/:id`) | 404 si el activo no existe |
| `GET /suggestions/:id` | — | `data: suggestion` con `input_json` parseado | 404 |
| `POST /suggestions/:id/decision` | `{ action: 'accept' \| 'edit' \| 'dismiss', call? }` | `data: suggestion` | 400, 404, 409 |

En `server/index.js`:
1. Debajo de `import carteraImportRouter from './routes/carteraImport.js';`: `import carteraLlmRouter from './routes/carteraLlm.js';`
2. **Antes** de `app.use('/api/cartera/import', carteraImportRouter);`: `app.use('/api/cartera/llm', carteraLlmRouter);`

**Check:** `Invoke-RestMethod http://127.0.0.1:3001/api/cartera/llm/status` → `success: True` con `configured` y `model`, **sin** la key.
**Commit:** `feat(cartera-c5): T5 endpoints de sugerencias`

---

## T6 · Tests HTTP (`server/routes/carteraLlm.test.js`)
Montar `carteraLlmRouter` en `/api/cartera/llm`, `carteraWatchlistsRouter` en `/api/cartera/watchlists` y `carteraCatalogRouter` en `/api/cartera`. **Sin red:** al inicio, `setLlmProvider(fake)` con un proveedor falso (`name: 'fake'`, `model: () => 'fake-model'`) que guarda el último `prompt` recibido y devuelve un JSON configurable; al final, `setLlmProvider(null)`. Datos inventados; limpieza en `finally` (borrar activos y watchlists, y la clave `cartera_llm_framework` si se creó).

Casos obligatorios:
1. **Sin datos de mercado:** activo manual sin precio ni fundamentales → `POST /assets/:id/suggest` → 400.
2. **Sugerencia OK:** con un precio manual insertado con `db` (`cartera_prices`, `source = 'manual'`) y el falso devolviendo `{"call":"BUY","confidence":"high","summary":"Buena","rationale":"ROIC alto","rotate_to":""}` → 201, `status: 'pending'`, `provider: 'fake'`; `GET /api/cartera/assets/:id` trae `llm_suggestion.suggested_call === 'BUY'`; el `prompt` capturado **no** contiene la tesis ni las notas del activo (cargarlas antes con `PUT /assets/:id`) ni su ISIN.
3. **Rotar:** otro activo en una watchlist (con precio manual) y el falso devolviendo `HOLD_ROTATE` hacia su ticker → 201 con `rotate_to_ticker`; hacia un ticker que no es candidato → 500 con "candidatas".
4. **Respuesta inválida:** el falso devuelve `"no json"` → 500 y no se guarda nada.
5. **Sin key:** proveedor falso con `isConfigured: () => false` → 400 "clave de Gemini".
6. **Decisiones:** `accept` → la sugerencia queda `accepted` y el activo con `my_call` = sugerido y `my_call_updated_at` no nulo; repetir → 409. Otra sugerencia: `edit` con el mismo call → 400; con otro → `edited` y `my_call` = ese call. Otra: `dismiss` → `dismissed` y `my_call` sin cambios.
7. **Marco:** `PUT /framework` con un texto → `is_default: false`; con `''` → `is_default: true`; con 4001 caracteres → 400.
8. **Status:** `GET /status` → `configured: true`, `provider: 'fake'`, y la respuesta no tiene ninguna clave que se llame `key` o `api_key`.

**Check:** `npm test` verde.
**Commit:** `test(cartera-c5): T6 tests HTTP de sugerencias`

---

## T7 · Frontend
### 7.1 `client/src/services/api.js`: agregar al final
```js
// ---------------- Cartera: LLM suggestions (C5) ----------------
export async function fetchLlmStatus() {
  const res = await fetch(`${API_BASE}/cartera/llm/status`);
  return res.json();
}
export async function fetchLlmFramework() {
  const res = await fetch(`${API_BASE}/cartera/llm/framework`);
  return res.json();
}
export const saveLlmFramework = (data) => sendJson('PUT', `${API_BASE}/cartera/llm/framework`, data);
export const requestLlmSuggestion = (assetId) => sendJson('POST', `${API_BASE}/cartera/llm/assets/${assetId}/suggest`);
export async function fetchLlmSuggestions(assetId) {
  const res = await fetch(`${API_BASE}/cartera/llm/assets/${assetId}/suggestions`);
  return res.json();
}
export async function fetchLlmSuggestion(id) {
  const res = await fetch(`${API_BASE}/cartera/llm/suggestions/${id}`);
  return res.json();
}
export const decideLlmSuggestion = (id, data) => sendJson('POST', `${API_BASE}/cartera/llm/suggestions/${id}/decision`, data);
```

### 7.2 `labels.js`: agregar al final, **exacto**
```js
export const LLM_DISCLAIMER = 'Sugerencia generada por IA. No es una recomendación de inversión.';
export const CONFIDENCE_LABELS = { low: 'Confianza baja', medium: 'Confianza media', high: 'Confianza alta' };
export const SUGGESTION_STATUS_LABELS = { pending: 'Pendiente', accepted: 'Aceptada', edited: 'Cambiada', dismissed: 'Descartada' };
export const LLM_BATCH_LIMIT = 10;
```

### 7.3 `CatalogView.jsx`
- En la columna "Call", si el activo tiene `llm_suggestion`, debajo del call propio: "IA: {callLabel(suggested_call)}" en `text-[10px]` con `callClass`, y `title` = `summary`.
- Botonera: botón "Sugerencias IA" (`secondaryButtonClass`, ícono `Target`) y botón "Marco de análisis" (`secondaryButtonClass`, ícono `Info`, abre `LlmFrameworkModal`). Si `fetchLlmStatus()` dice `configured: false`, "Sugerencias IA" queda deshabilitado con `title` "Cargá la clave de Gemini en Configuración".
- **"Sugerencias IA" (lote):** toma hasta `LLM_BATCH_LIMIT` activos activos de la lista visible que tengan `price` o `fundamentals` y **no** tengan `llm_suggestion` pendiente. Pide `window.confirm('Se van a pedir ' + n + ' sugerencias a la IA, una por activo. ¿Seguir?')`. Llama a `requestLlmSuggestion` **de a uno** (en serie), mostrando "Pidiendo sugerencias… {i} de {n}" con `Loader2`. Si una falla, se detiene, muestra el error en `ErrorBox` y conserva las anteriores. Al terminar, refresca la lista. Si no hay activos elegibles: aviso "No hay activos con datos de mercado y sin sugerencia pendiente."
- Debajo de la botonera, siempre que haya alguna sugerencia visible: `LLM_DISCLAIMER` en `text-[10px] text-slate-500`.

### 7.4 `AssetModal.jsx`: sección "Sugerencia de la IA"
Debajo de "Datos de mercado":
- Si hay sugerencia pendiente (`llm_suggestion`): call sugerido (con `callClass`), `CONFIDENCE_LABELS[confidence]`, `summary`; si `HOLD_ROTATE`, "Rotar a {rotate_to_ticker}"; "{model} · {ageLabel(created_at)}". Botón de texto "Ver justificación y datos enviados" que carga `fetchLlmSuggestion(id)` y muestra `rationale` y el `input_json` formateado (`<pre className="text-[10px] ...">`).
  - Botones: "Aceptar" (`primaryButtonClass`), "Usar otro call" (select con los otros 3 calls + "Guardar") y "Descartar". Al resolver, refresca el modal y el catálogo.
- Siempre: botón "Pedir sugerencia" (`secondaryButtonClass`, ícono `Target`; con `Loader2` mientras espera; deshabilitado sin key o sin datos de mercado). Si ya hay una pendiente, el texto es "Pedir una nueva" y la anterior queda en el historial como pendiente.
- **Historial** (`fetchLlmSuggestions(asset.id)`): últimas 5 con fecha, call sugerido, `SUGGESTION_STATUS_LABELS[status]` y, si fue cambiada, el call elegido.
- `LLM_DISCLAIMER` siempre visible en la sección (`text-[10px] text-amber-300/80`).

### 7.5 `modals/LlmFrameworkModal.jsx` (título "Marco de análisis")
- Texto de ayuda: "La IA usa este marco para sugerir calls. Escribilo como lo explicarías a un analista." 
- `<textarea>` de 10 filas con el marco (`fetchLlmFramework()`), contador "{n} / 4000".
- Si `is_default`, etiqueta "Predeterminado".
- Botones: "Restaurar el predeterminado" (guarda `''`, con `window.confirm('¿Volver al marco predeterminado?')`), "Cancelar" y "Guardar".
- Nota en `text-xs text-slate-500`: "A la IA se le envían solo datos públicos del activo y este marco. Nunca tus cantidades, costos, cuentas ni notas."

**Checks:** `npm run build` y `npm --prefix client run lint` sin errores nuevos.
**Commit:** `feat(cartera-c5): T7 sugerencias de la IA en la pestaña Cartera`

---

## T8 · Documentación (`PROJECT_INDEX.md`)
- Árbol: `carteraLlm.js` (+ test), `carteraLlmService.js`, `llm/geminiProvider.js`, `llm/llmProvider.js`, `routes/carteraLlm.js` (+ test), `modals/LlmFrameworkModal.jsx`.
- Sección 2: tabla `cartera_llm_suggestions`; setting `cartera_llm_framework` en la tabla `settings`.
- Sección 3: endpoints de `carteraLlm.js`; en `GET /api/cartera/assets`, el campo `llm_suggestion`.
- Sección 3.G: backup `version 1.10`.
- Privacidad: qué datos se envían a Gemini (`publicAssetSnapshot`) y que se guardan en `input_json`.
- Anotar la inconsistencia de modelo por defecto entre `geminiParser.js` (`gemini-3.6-flash`) e `import.js` (`gemini-3.8-flash`), sin corregirla.
- Actualizar "Última actualización".

**Commit:** `docs(cartera-c5): actualizar PROJECT_INDEX`

---

## Verificación manual de la fase
Con backup previo: `Copy-Item data\finanzas.db data\finanzas.pre-c5.db`.

- [ ] `npm test` → todo verde. `npm run build` OK. Lint sin errores nuevos.
- [ ] Con la key de Gemini: en un activo con fundamentales, "Pedir sugerencia" → aparece el call sugerido, la lectura y el modelo; "Ver justificación y datos enviados" muestra solo datos públicos (sin cantidades, costos, notas, tesis ni ISIN).
- [ ] "Aceptar" → el call propio cambia y en el historial queda "Aceptada". "Usar otro call" y "Descartar" funcionan.
- [ ] Con dos activos en una watchlist, pedir sugerencias en lote → muestra el progreso y se detiene limpio si una falla.
- [ ] Editar el marco de análisis, pedir una sugerencia nueva y ver en "datos enviados" el marco nuevo; restaurar el predeterminado.
- [ ] Sin key de Gemini, los botones quedan deshabilitados con el mensaje.
- [ ] El aviso "Sugerencia generada por IA…" se ve en el catálogo y en el activo.
- [ ] Ninguna petición del navegador sale a dominios externos (la llamada a Gemini la hace el backend).
- [ ] `GET /api/settings/backup` → `version: '1.10'`.
- [ ] El resto de la app sigue igual.
- [ ] Al terminar, ofrecer restaurar `data\finanzas.pre-c5.db`.

---

## Diferencias con `01_DECISIONES_Y_MODELO.md` §4.2
| Cambio | Motivo |
|---|---|
| `cartera_llm_suggestions` suma `confidence`, `rotate_to_ticker` y `decided_call` | La rotación necesita saber hacia qué candidata; "Usar otro call" tiene que registrar el call elegido. |
| `rotate_to_ticker` es texto, no una FK | Es una foto de lo que dijo el modelo: no se rompe si el activo candidato se borra después. |
| Marco de análisis editable en `settings.cartera_llm_framework` | El borrador lo dejaba abierto ("¿el marco es configurable por el usuario?"); editable es lo menos restrictivo y no agrega tablas. |
| Sin opt-in para enviar pesos de cartera | D14 lo permite como extensión; no hace falta para el alcance de la fase. |

## Qué queda para fases siguientes (no hacer acá)
- C6: mostrar el call propio y la sugerencia en la tabla de posiciones y en las watchlists.
- Futuro (fuera de C0-C8): resumen de earnings, explicación de cambios de call, Telegram, otros proveedores.
