import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, withTransaction } from '../db.js';
import { resolveTransactionAccount } from '../utils/paymentMethods.js';
import { addMonths, getLocalDate, getLocalTime } from '../utils/dates.js';
import { insertMovement, deleteMovementsFor, getAllBalances } from '../utils/ledger.js';
import { roundMoney } from '../utils/decimal.js';
import { getOrCreateObligationsCategory } from '../utils/obligationsCategory.js';
import { deleteTransactionWithChildren } from '../utils/creditNotes.js';
import { getCardBillingPeriod } from '../routes/creditCards.js';
import { parseReceiptWithGemini, resolveKnownPaymentMethod } from './geminiParser.js';
import { transcribeAudio } from './whisperService.js';
import { notifyTransactionChange } from './eventBus.js';
import { startReminderScheduler, stopReminderScheduler } from './reminderScheduler.js';
import { calculatePacing, formatPacingTelegramMessage } from './pacingService.js';
import { getSavingsGoals, checkAndApplyReserveInvasion } from './savingsGoalsService.js';

function formatMoney(amount, currency = 'ARS') {
  try {
    if (currency === 'USD') {
      const formatted = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount || 0);
      return `US$ ${formatted}`;
    }
    return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2 }).format(amount || 0);
  } catch {
    return currency === 'USD' ? `US$ ${Number(amount || 0).toLocaleString('es-AR')}` : `$${Number(amount || 0).toLocaleString('es-AR')}`;
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.resolve(__dirname, '../../uploads');

let isRunning = false;
let isStarting = false;
let activeAbortController = null;
let activeLoopPromise = null;
let reconnectTimer = null;
let botUsername = null;
let lastError = null;
let currentOffset = 0;

function clearTelegramReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function scheduleTelegramReconnect(delayMs = 30000) {
  clearTelegramReconnectTimer();
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    startTelegramBot().catch(() => {});
  }, delayMs);
  reconnectTimer.unref?.();
}

const processedUpdateIds = new Set();
const processedMessageIds = new Set();
const MAX_TRACKED_IDS = 2000;

function trackId(set, id) {
  set.add(id);
  if (set.size > MAX_TRACKED_IDS) {
    const first = set.values().next().value;
    set.delete(first);
  }
}

function abortableSleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });
}

// Read settings from DB
export function getTelegramSettings() {
  try {
    const rows = db.prepare("SELECT key, value FROM settings WHERE key IN ('telegram_bot_token', 'telegram_chat_id', 'telegram_bot_enabled')").all();
    const map = {};
    for (const r of rows) map[r.key] = r.value;
    return {
      token: map.telegram_bot_token ? map.telegram_bot_token.trim() : (process.env.TELEGRAM_BOT_TOKEN || '').trim(),
      chatId: map.telegram_chat_id ? map.telegram_chat_id.trim() : (process.env.TELEGRAM_CHAT_ID || '').trim(),
      enabled: map.telegram_bot_enabled === '1' || process.env.TELEGRAM_BOT_ENABLED === 'true'
    };
  } catch (err) {
    return { token: '', chatId: '', enabled: false, error: err.message };
  }
}

// Call Telegram Bot API
async function callTelegram(token, method, body = {}, signal = null) {
  const url = `https://api.telegram.org/bot${token}/${method}`;
  const effectiveSignal = signal || AbortSignal.timeout(15000);
  const options = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: effectiveSignal
  };

  const res = await fetch(url, options);
  if (typeof res.text === 'function') {
    const raw = await res.text();
    try {
      return JSON.parse(raw);
    } catch {
      return {
        ok: false,
        error_code: res.status || 502,
        description: res.statusText || raw.slice(0, 120) || 'Respuesta inválida de Telegram'
      };
    }
  }
  return await res.json();
}

// Send Telegram Message (falls back to plain text if Markdown entity parsing fails)
export async function sendTelegramMessage(token, chatId, text, options = {}) {
  try {
    const payload = {
      chat_id: chatId,
      text,
      parse_mode: 'Markdown',
      ...options
    };
    const res = await callTelegram(token, 'sendMessage', payload);
    if (res && res.ok === false && payload.parse_mode) {
      console.warn('Telegram sendMessage rechazó Markdown, reintentando en texto plano:', res.description || res.error_code);
      const plainPayload = { ...payload };
      delete plainPayload.parse_mode;
      return await callTelegram(token, 'sendMessage', plainPayload);
    }
    return res;
  } catch (err) {
    console.error('Error enviando mensaje de Telegram:', err.message);
  }
}

// Edit Telegram Message Text (falls back to plain text if Markdown entity parsing fails)
export async function editTelegramMessageText(token, chatId, messageId, text, options = {}) {
  try {
    const payload = {
      chat_id: chatId,
      message_id: messageId,
      text,
      parse_mode: 'Markdown',
      ...options
    };
    const res = await callTelegram(token, 'editMessageText', payload);
    if (res && res.ok === false && payload.parse_mode) {
      console.warn('Telegram editMessageText rechazó Markdown, reintentando en texto plano:', res.description || res.error_code);
      const plainPayload = { ...payload };
      delete plainPayload.parse_mode;
      return await callTelegram(token, 'editMessageText', plainPayload);
    }
    return res;
  } catch (err) {
    console.error('Error editando mensaje de Telegram:', err.message);
  }
}

// Answer Callback Query (acknowledges button click in Telegram)
export async function answerTelegramCallbackQuery(token, callbackQueryId, text = '', showAlert = false) {
  try {
    return await callTelegram(token, 'answerCallbackQuery', {
      callback_query_id: callbackQueryId,
      text: text || undefined,
      show_alert: showAlert
    });
  } catch (err) {
    console.error('Error respondiendo callback query de Telegram:', err.message);
  }
}

// Test token validity via getMe
export async function testTelegramToken(token) {
  try {
    const res = await callTelegram(token, 'getMe');
    if (res.ok && res.result) {
      return { success: true, bot: res.result };
    }
    return { success: false, error: res.description || 'Token inválido' };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

// Sync command menu with Telegram Bot API
export async function syncTelegramBotCommands(token) {
  try {
    const commands = [
      { command: 'cuentas', description: 'Saldos y disponibilidad por cuenta y moneda' },
      { command: 'objetivos', description: 'Estado, ritmo y avance de objetivos de ahorro' },
      { command: 'tarjetas', description: 'Estado de tarjetas, cierres y consumos' },
      { command: 'ritmo', description: 'Ritmo de gastos variables y proyección' },
      { command: 'hormiga', description: 'Control de microgastos del mes' },
      { command: 'fijos', description: 'Ver y pagar gastos fijos pendientes' },
      { command: 'resumen', description: 'Ver ingresos, gastos y balance del mes' },
      { command: 'movimientos', description: 'Ver los últimos 10 movimientos' },
      { command: 'deshacer', description: 'Cancelar el último registro' },
      { command: 'ayuda', description: 'Mostrar ayuda y ejemplos de uso' }
    ];
    await callTelegram(token, 'setMyCommands', { commands });
  } catch (err) {
    console.warn('[TelegramBot] No se pudieron sincronizar los comandos en Telegram:', err.message);
  }
}

function escapeRegex(s) {
  return String(s || '').replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
}

export function normalizeDiacritics(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function buildFlexibleDiacriticPattern(str) {
  const norm = normalizeDiacritics(str);
  let pat = '';
  for (const ch of norm) {
    if (ch === 'a') pat += '[aá]';
    else if (ch === 'e') pat += '[eé]';
    else if (ch === 'i') pat += '[ií]';
    else if (ch === 'o') pat += '[oó]';
    else if (ch === 'u') pat += '[uúü]';
    else if (ch === 'n') pat += '[nñ]';
    else if (/\s/.test(ch)) pat += '\\s+';
    else pat += escapeRegex(ch);
  }
  return '(?<![a-záéíóúñ0-9])' + pat + '(?![a-záéíóúñ0-9])';
}

export const ACCOUNT_ALIASES = [
  { pattern: /(?<![a-záéíóúñ])(?:ual[aá])(?![a-záéíóúñ])/i, canonical: 'Ualá' },
  { pattern: /(?<![a-záéíóúñ])(?:mp|mercado\s*pago)(?![a-záéíóúñ])/i, canonical: 'Mercado Pago' },
  { pattern: /(?<![a-záéíóúñ])(?:efectivo|cash)(?![a-záéíóúñ])/i, canonical: 'Efectivo' },
  { pattern: /(?<![a-záéíóúñ])(?:d[eé]bito|tarjeta\s*(?:de\s*)?d[eé]bito)(?![a-záéíóúñ])/i, canonical: 'Tarjeta de Débito' },
  { pattern: /(?<![a-záéíóúñ])(?:cr[eé]dito|tarjeta\s*(?:de\s*)?cr[eé]dito)(?![a-záéíóúñ])/i, canonical: 'Tarjeta de Crédito' },
  { pattern: /(?<![a-záéíóúñ])(?:lemon|lemon\s*cash)(?![a-záéíóúñ])/i, canonical: 'Lemon' },
  { pattern: /(?<![a-záéíóúñ])(?:galicia|banco\s*galicia)(?![a-záéíóúñ])/i, canonical: 'Banco Galicia' },
  { pattern: /(?<![a-záéíóúñ])(?:santander|banco\s*santander)(?![a-záéíóúñ])/i, canonical: 'Banco Santander' },
  { pattern: /(?<![a-záéíóúñ])(?:bbva|banco\s*bbva)(?![a-záéíóúñ])/i, canonical: 'Banco BBVA' },
  { pattern: /(?<![a-záéíóúñ])(?:supervielle|banco\s*supervielle)(?![a-záéíóúñ])/i, canonical: 'Supervielle' },
  { pattern: /(?<![a-záéíóúñ])(?:macro|banco\s*macro)(?![a-záéíóúñ])/i, canonical: 'Banco Macro' },
  { pattern: /(?<![a-záéíóúñ])(?:naci[oó]n|banco\s*naci[oó]n)(?![a-záéíóúñ])/i, canonical: 'Banco Nación' },
  { pattern: /(?<![a-záéíóúñ])(?:provincia|banco\s*provincia)(?![a-záéíóúñ])/i, canonical: 'Banco Provincia' },
  { pattern: /(?<![a-záéíóúñ])(?:brubank)(?![a-záéíóúñ])/i, canonical: 'Brubank' },
  { pattern: /(?<![a-záéíóúñ])(?:naranja\s*x|naranja)(?![a-záéíóúñ])/i, canonical: 'Naranja X' },
  { pattern: /(?<![a-záéíóúñ])(?:cuenta\s*dni)(?![a-záéíóúñ])/i, canonical: 'Cuenta DNI' },
  { pattern: /(?<![a-záéíóúñ])(?:modo)(?![a-záéíóúñ])/i, canonical: 'MODO' },
  { pattern: /(?<![a-záéíóúñ])(?:personal\s*pay)(?![a-záéíóúñ])/i, canonical: 'Personal Pay' },
  { pattern: /(?<![a-záéíóúñ])(?:prex)(?![a-záéíóúñ])/i, canonical: 'Prex' },
  { pattern: /(?<![a-záéíóúñ])(?:belo)(?![a-záéíóúñ])/i, canonical: 'Belo' }
];

export function resolveAccountFromSnippet(snippet, accounts) {
  if (!snippet || typeof snippet !== 'string' || !accounts || accounts.length === 0) return null;
  const s = snippet.trim();
  for (const acc of accounts) {
    const r = new RegExp('(?<![a-záéíóúñ])' + escapeRegex(acc.name) + '(?![a-záéíóúñ])', 'i');
    if (r.test(s)) return acc;
  }
  for (const a of ACCOUNT_ALIASES) {
    if (a.pattern.test(s)) {
      const found = accounts.find(acc => acc.name.toLowerCase() === a.canonical.toLowerCase() || a.pattern.test(acc.name));
      if (found) return found;
    }
  }
  return null;
}

const SUBDIVISION_KEYWORDS = [
  // GASTOS
  { subPattern: /combustible/i, keywords: /\b(gnc|nafta|combustible|gasoil|ypf|shell|axion|puma|infill|estacion de servicio)\b/i },
  { subPattern: /transporte p[uú]blico/i, keywords: /\b(sube|colectivo|subte|tren|bondi|metrob[uú]s)\b/i },
  { subPattern: /taxi|uber|cabify/i, keywords: /\b(taxi|uber|cabify|didi|remis|remise)\b/i },
  { subPattern: /peaje|estacionamiento/i, keywords: /\b(peaje|estacionamiento|telepase|parking|cochera|parquimetro)\b/i },
  { subPattern: /mantenimiento.*taller|taller/i, keywords: /\b(mecanico|mec[aá]nico|taller|lavadero|gomeria|gomer[ií]a|cubiertas|neumaticos|repuestos|repuesto|service auto)\b/i },
  { subPattern: /seguro auto/i, keywords: /\b(seguro auto|seguro moto|patente)\b/i },
  { subPattern: /supermercado/i, keywords: /\b(super|supermercado|coto|carrefour|dia|d[ií]a|jumbo|disco|vea|chango\s*mas|vital|makro|maxiconsumo)\b/i },
  { subPattern: /almac[eé]n/i, keywords: /\b(almacen|almac[eé]n|chino|despensa|autoservicio|minimercado)\b/i },
  { subPattern: /carnicer[ií]a|verduler[ií]a/i, keywords: /\b(carniceria|carnicer[ií]a|verduleria|verduler[ií]a|polleria|poller[ií]a|fruteria|fruter[ií]a|pescaderia|carne\s*picada|asado|costillar|achuras)\b/i },
  { subPattern: /panader[ií]a/i, keywords: /\b(panaderia|panader[ií]a|pan|facturas|medialunas|medialuna|bizcochitos)\b/i },
  { subPattern: /delivery|comida al paso/i, keywords: /\b(delivery|pedidosya|rappi|mcdonalds|mc donalds|mostaza|burger\s*king|empanadas|empanada|pizza|pizzas|sushi|milanesa|milanesas|hamburguesa|hamburguesas|sandwich|sandwiches|lomito|lomitos|vianda|viandas|rotiseria|rotiser[ií]a|comida|almuerzo|almorzar|almorc[eé]|almonso|cena|cenar|men[uú]|morfi|tacos)\b/i },
  { subPattern: /farmacia/i, keywords: /\b(farmacia|farmacity|dr\s*ahorro|medicamento|medicamentos|remedio|remedios|aspirina|ibuprofeno)\b/i },
  { subPattern: /gimnasio/i, keywords: /\b(gimnasio|gym|sportclub|megatlon|crossfit|unlam|pesas|entrenamiento|padel|futbol)\b/i },
  { subPattern: /consultas m[eé]dicas|prepaga/i, keywords: /\b(medico|m[eé]dico|dentista|odontologo|odont[oó]logo|oculista|analisis|prepaga|osde|swiss\s*medical|galeno)\b/i },
  { subPattern: /peluquer[ií]a|est[eé]tica/i, keywords: /\b(peluqueria|peluquer[ií]a|barberia|barber[ií]a|unas|uñas|estetica|est[eé]tica|manicura)\b/i },
  { subPattern: /salidas|restaurante|bares/i, keywords: /\b(bar|bares|restaurante|restaurantes|resto|cerveceria|cervecer[ií]a|boliche|pub|starbucks|havanna|salida|salidas)\b/i },
  { subPattern: /streaming/i, keywords: /\b(netflix|spotify|youtube|disney|hbo|max|prime\s*video|star\+|apple\s*tv|crunchyroll)\b/i },
  { subPattern: /cine|teatro/i, keywords: /\b(cine|cinemark|hoyts|teatro|recital|show)\b/i },
  { subPattern: /luz|electricidad/i, keywords: /\b(edenor|edesur|luz|electricidad)\b/i },
  { subPattern: /gas/i, keywords: /\b(metrogas|naturgy|gas\s*natural|garrafa)\b/i },
  { subPattern: /agua/i, keywords: /\b(aysa|aguas)\b/i },
  { subPattern: /internet|cable/i, keywords: /\b(telecentro|fibertel|flow|personal\s*flow|claro|movistar|internet|wifi|cablevision)\b/i },
  { subPattern: /alquiler/i, keywords: /\b(alquiler|renta)\b/i },
  { subPattern: /expensas/i, keywords: /\b(expensas)\b/i },
  { subPattern: /caf[eé] al paso/i, keywords: /\b(cafecito|cafe al paso|caf[eé] al paso)\b/i },
  { subPattern: /kiosco.*golosinas/i, keywords: /\b(kiosco|golosinas|alfajor|chicle|chocolate|caramelos)\b/i },
  { subPattern: /cigarrillos/i, keywords: /\b(cigarros|cigarrillos|puchos|tabaco|vape)\b/i },
  { subPattern: /propinas/i, keywords: /\b(propina|propinas)\b/i },

  // INGRESOS
  { subPattern: /sueldo neto|sueldo/i, keywords: /\b(sueldo|salario|recibo de sueldo|quincena|haberes)\b/i },
  { subPattern: /aguinaldo/i, keywords: /\b(aguinaldo|sac)\b/i },
  { subPattern: /bono/i, keywords: /\b(bono|incentivo|premio produccion)\b/i },
  { subPattern: /horas extras/i, keywords: /\b(horas extras|hs extras)\b/i },
  { subPattern: /freelance/i, keywords: /\b(freelance|proyecto|proyectos|honorarios|cliente|laburo extra|dise[ñn]o|programaci[oó]n|desarrollo)\b/i },
  { subPattern: /changas|asesor[ií]as/i, keywords: /\b(changa|changas|asesoria|asesor[ií]a|consultoria|consultor[ií]a|arreglo|trabajito)\b/i },
  { subPattern: /comisiones/i, keywords: /\b(comision|comisiones)\b/i },
  { subPattern: /ventas particulares/i, keywords: /\b(venta|ventas|vendo|marketplace|feria|ferias|artesan[ií]a|artesan[ií]as|emprendimiento)\b/i },
  { subPattern: /rendimientos billeteras/i, keywords: /\b(rendimiento|rendimientos|intereses mp)\b/i },
  { subPattern: /plazo fijo/i, keywords: /\b(plazo fijo|interes|intereses)\b/i },
  { subPattern: /cripto|acciones/i, keywords: /\b(cripto|dividendos|dividendo)\b/i },
  { subPattern: /reintegros|cashback/i, keywords: /\b(reintegro|reintegros|cashback|devolucion|devoluci[oó]n)\b/i },
  { subPattern: /regalos|premios/i, keywords: /\b(regalo|premio|sorteo|cumplea[ñn]os|cumple)\b/i },
  { subPattern: /pr[eé]stamos recibidos/i, keywords: /\b(pr[eé]stamo|prestamo|prestado)\b/i },
  { subPattern: /varios/i, keywords: /\b(pago recibido|transferencia recibida|dinero recibido)\b/i }
];

// Spoken and written amount extractor (Argentine slang and numbers: '12 mil', '12 lucas', '12k', 'doce mil', etc.)
export function extractSpokenAmount(text) {
  // 1. Digits with 'mil', 'lucas', 'k' (e.g. '12 mil', '12mil', '12 lucas', '12 luca', '12k', '1.5 mil', '1,5 lucas')
  const milRegex = /(?:\$?\s*)(\d+(?:[.,]\d+)?)\s*(?:mil(?:es)?|lucas?|k)\b/i;
  const matchMil = text.match(milRegex);
  if (matchMil) {
    const num = parseFloat(matchMil[1].replace(',', '.'));
    if (!isNaN(num) && num > 0) {
      return { amount: Math.round(num * 1000), matchedString: matchMil[0] };
    }
  }

  // 2. Digits with 'millon', 'millones', 'palo', 'palos'
  const millonRegex = /(?:\$?\s*)(\d+(?:[.,]\d+)?)\s*(?:millones?|mill[oó]n|palos?)\b/i;
  const matchMillon = text.match(millonRegex);
  if (matchMillon) {
    const num = parseFloat(matchMillon[1].replace(',', '.'));
    if (!isNaN(num) && num > 0) {
      return { amount: Math.round(num * 1000000), matchedString: matchMillon[0] };
    }
  }

  // 3. Spoken word numbers (e.g. 'doce mil', 'quince mil', 'dos mil quinientos')
  const wordMap = {
    'un': 1, 'uno': 1, 'dos': 2, 'tres': 3, 'cuatro': 4, 'cinco': 5,
    'seis': 6, 'siete': 7, 'ocho': 8, 'nueve': 9, 'diez': 10,
    'once': 11, 'doce': 12, 'trece': 13, 'catorce': 14, 'quince': 15,
    'dieciseis': 16, 'dieciséis': 16, 'diecisiete': 17, 'dieciocho': 18, 'diecinueve': 19,
    'veinte': 20, 'veintiuno': 21, 'veintidos': 22, 'veintidós': 22, 'veintitres': 23, 'veintitrés': 23,
    'veinticuatro': 24, 'veinticinco': 25, 'veintiseis': 26, 'veintiséis': 26, 'veintisiete': 27,
    'veintiocho': 28, 'veintinueve': 29, 'treinta': 30, 'cuarenta': 40, 'cincuenta': 50,
    'sesenta': 60, 'setenta': 70, 'ochenta': 80, 'noventa': 90,
    'cien': 100, 'ciento': 100, 'doscientos': 200, 'trescientos': 300, 'cuatrocientos': 400,
    'quinientos': 500, 'seiscientos': 600, 'setecientos': 700, 'ochocientos': 800, 'novecientos': 900
  };

  const spokenMilRegex = /\b((?:un|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|diecis[eé]is|diecisiete|dieciocho|diecinueve|veinte|veinticinco|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien|ciento)(?:\s+(?:y\s+)?(?:uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve))?)\s+mil(?:\s+(quinientos|doscientos|trescientos|cuatrocientos|seiscientos|setecientos|ochocientos|novecientos|cien))?\b/i;
  const matchSpokenMil = text.match(spokenMilRegex);
  if (matchSpokenMil) {
    const baseWords = matchSpokenMil[1].toLowerCase().trim();
    let thousands = 0;
    if (wordMap[baseWords]) {
      thousands = wordMap[baseWords];
    } else {
      const parts = baseWords.split(/\s+(?:y\s+)?/);
      thousands = parts.reduce((acc, w) => acc + (wordMap[w] || 0), 0);
    }
    let total = thousands * 1000;
    if (matchSpokenMil[2]) {
      total += (wordMap[matchSpokenMil[2].toLowerCase()] || 0);
    }
    return { amount: total, matchedString: matchSpokenMil[0] };
  }

  // Standalone 'mil' or 'mil y pico'
  const justMilRegex = /\bmil(?:\s+(quinientos|doscientos|trescientos|cuatrocientos|seiscientos|setecientos|ochocientos|novecientos|cien))?\b/i;
  const matchJustMil = text.match(justMilRegex);
  if (matchJustMil) {
    let total = 1000;
    if (matchJustMil[1]) {
      total += (wordMap[matchJustMil[1].toLowerCase()] || 0);
    }
    return { amount: total, matchedString: matchJustMil[0] };
  }

  // 4. Standard numeric format: $12.000, 12000, 12000,50
  const stdRegex = /(?:\$?\s*)(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?)/;
  const matchStd = text.match(stdRegex);
  if (matchStd) {
    let raw = matchStd[1].replace(/\./g, '').replace(',', '.');
    const num = parseFloat(raw);
    if (!isNaN(num) && num > 0) {
      return { amount: num, matchedString: matchStd[0] };
    }
  }

  return null;
}

// Heuristic to detect transaction type ('ingreso' | 'gasto') from natural Spanish phrasing
export function detectTransactionType(text) {
  if (!text || typeof text !== 'string') return 'gasto';
  const clean = text.trim();

  // 1. Explicit sign prefixes
  if (clean.startsWith('+')) return 'ingreso';
  if (clean.startsWith('-')) return 'gasto';

  // 2. Explicit phrase where someone charged the user ("me cobraron ...") -> gasto
  if (/(?<![a-záéíóúñ])me\s+cobraron(?![a-záéíóúñ])/i.test(clean)) return 'gasto';

  // 3. Explicit expense verbs/actions override ambiguous terms:
  // e.g. "pagué el sueldo a la empleada", "gasto de...", "compré..."
  const isExplicitExpense = /(?<![a-záéíóúñ])(?:pagu[eé]|gast[eé]|compr[eé]|gasto\s+(?:en|de)|pago\s+de\s+(?:sueldo|comisi[oó]n|alquiler|expensas|servicios?|luz|gas|agua|tarjeta|cuota))(?![a-záéíóúñ])/i.test(clean);

  // 4. Inflow verbs: someone paid, transferred, deposited, sent, passed money to the user:
  // "me pagó", "me pagaron", "nos pagaron", "me transfirieron", "me transfirió", "me depositaron", "me depositó",
  // "me pasaron", "me pasó", "me enviaron", "me envió", "me mandaron", "me mandó", "me giraron", "me giró", "me abonaron", "me abonó", "me dio", "me dieron"
  const isReceivedPayment = /(?<![a-záéíóúñ])(?:me|nos)\s+(?:pag[oó]|pagaron|transfiri[oó]|transfirieron|deposit[oó]|depositaron|pas[oó]|pasaron|envi[oó]|enviaron|mand[oó]|mandaron|gir[oó]|giraron|abon[oó]|abonaron|di[oó]|dieron)(?![a-záéíóúñ])/i.test(clean);
  if (isReceivedPayment) return 'ingreso';

  // 5. Inflow collection verbs: "cobré", "cobre", "cobramos", "le cobré", "le cobre", "recibí", "recibi", "recibimos"
  const isCollected = /(?<![a-záéíóúñ])(?:le\s+)?cobr[eé](?:mos)?(?![a-záéíóúñ])/i.test(clean) ||
                      /(?<![a-záéíóúñ])(?:recib[ií]|recibimos|recibido|recibida)(?![a-záéíóúñ])/i.test(clean);
  if (isCollected) return 'ingreso';

  // 6. Explicit bank inflow phrases: "acreditación de...", "transferencia recibida", "pago recibido", "dinero recibido"
  const isInflowBank = /(?<![a-záéíóúñ])(?:acreditaci[oó]n\s+de\s+(?:haberes|sueldo|fondos)|transferencia\s+recibida|dep[oó]sito\s+recibido|dinero\s+recibido|pago\s+recibido)(?![a-záéíóúñ])/i.test(clean);
  if (isInflowBank) return 'ingreso';

  // 7. Non-expense salary, labor, sales, refunds, or general income
  if (!isExplicitExpense) {
    // Salary, labor, honorarios, aguinaldo
    if (/(?<![a-záéíóúñ])(?:sueldo|salario|aguinaldo|honorarios|quincena|haberes)(?![a-záéíóúñ])/i.test(clean)) {
      return 'ingreso';
    }

    // General income nouns & inflow phrases: "ingreso", "ingresos", "ingresó", "ingresaron", "entró dinero", "entraron", etc.
    if (/(?<![a-záéíóúñ])(?:ingreso|ingresos|ingres[oó]|ingresaron)(?![a-záéíóúñ])/i.test(clean) ||
        /(?<![a-záéíóúñ])entr[oó](?:ron)?\s+(?:dinero|plata|pago|transferencia)(?![a-záéíóúñ])/i.test(clean) ||
        /(?<![a-záéíóúñ])cobro\s+(?:de|por)?\s*(?:freelance|cliente|proyecto|trabajo|laburo|honorarios|alquiler|se[ñn]a|comisi[oó]n|ventas?)(?![a-záéíóúñ])/i.test(clean) ||
        /^(?:cobro|ingreso|sueldo|honorarios)(?![a-záéíóúñ])/i.test(clean)) {
      return 'ingreso';
    }

    // Sales: "vendí", "vendi", "venta de", "ventas particulares", "marketplace"
    if (/(?<![a-záéíóúñ])(?:vend[ií]|venta\s+de|ventas?\s+particulares?)(?![a-záéíóúñ])/i.test(clean)) {
      return 'ingreso';
    }

    // Refunds, cashback, yields: "reintegro", "reintegros", "cashback", "devolución", "rendimiento", "rendimientos"
    if (/(?<![a-záéíóúñ])(?:reintegro|reintegros|cashback|devoluci[oó]n|rendimiento|rendimientos|intereses?\s+(?:mp|lemon|plazo\s*fijo))(?![a-záéíóúñ])/i.test(clean)) {
      return 'ingreso';
    }
  }

  return 'gasto';
}

// Heuristic parsing for text messages
export function parseTextMessage(text) {
  const clean = text.trim();
  const targetType = detectTransactionType(clean);
  const isIncome = targetType === 'ingreso';
  const stripped = clean.replace(/^\+/, '').trim();

  // Find numeric amount using spoken amount parser (handles '12 mil', '12 lucas', '12k', 'doce mil', etc.)
  const parsedAmount = extractSpokenAmount(stripped);
  if (!parsedAmount) return null;

  const { amount, matchedString } = parsedAmount;

  // Extract description removing the amount
  let description = stripped.replace(matchedString, ' ').trim();
  description = description.replace(/^(\$|de|en|por)\s+/i, '').trim();

  // Load active accounts and mapped methods from DB
  let accounts = [];
  try {
    accounts = db.prepare('SELECT id, name FROM accounts WHERE is_active = 1').all();
  } catch (_) {}

  let mappedMethods = [];
  try {
    mappedMethods = db.prepare('SELECT payment_method FROM payment_method_accounts').all().map(r => r.payment_method);
  } catch (_) {}

  // List of common Argentine payment method aliases
  const aliasMap = ACCOUNT_ALIASES;

  let paymentMethod = null;
  let resolvedAccountId = null;
  let matchedPaymentPattern = null;

  // 1. Check known aliases
  for (const item of aliasMap) {
    if (item.pattern.test(description)) {
      matchedPaymentPattern = item.pattern;
      const matchedAccount = accounts.find(a => a.name.toLowerCase() === item.canonical.toLowerCase() || item.pattern.test(a.name));
      if (matchedAccount) {
        paymentMethod = matchedAccount.name;
        resolvedAccountId = matchedAccount.id;
      } else {
        const matchedMapped = mappedMethods.find(m => m.toLowerCase() === item.canonical.toLowerCase() || item.pattern.test(m));
        paymentMethod = matchedMapped || item.canonical;
      }
      break;
    }
  }

  // 2. Check accounts directly by name
  if (!paymentMethod) {
    for (const acc of accounts) {
      const accRegex = new RegExp('\\b' + escapeRegex(acc.name) + '\\b', 'i');
      if (accRegex.test(description)) {
        matchedPaymentPattern = accRegex;
        paymentMethod = acc.name;
        resolvedAccountId = acc.id;
        break;
      }
    }
  }

  // Remove the payment method clause cleanly (e.g. 'pago en efectivo', 'en efectivo', 'medio de pago efectivo')
  if (matchedPaymentPattern) {
    const paymentClause = new RegExp(
      '(?:[,;\\s-]*\\b(?:medio\\s*de\\s*pago|forma\\s*de\\s*pago|pago\\s*en|pago\\s*con|pago|pagu[eé]|pagado|pavo\\s*en|pavo\\s*con|pavo|abon[oó]|abon[eé]|abonado|en|con)\\b)?\\s*' +
      matchedPaymentPattern.source +
      '(?:\\s*(?:en|con|de|por))?',
      'i'
    );
    description = description.replace(paymentClause, ' ');
  }

  // 3. Fallback to most frequent payment method or Mercado Pago
  if (!paymentMethod) {
    try {
      const topMethod = db.prepare('SELECT payment_method FROM transactions GROUP BY payment_method ORDER BY COUNT(*) DESC LIMIT 1').get();
      paymentMethod = topMethod?.payment_method || 'Mercado Pago';
    } catch (_) {
      paymentMethod = 'Mercado Pago';
    }
  }

  // Common Whisper phonetic corrections in Argentine food
  description = description.replace(/\bmilenia\b/gi, 'milanesa');

  // Strip income action phrases from description so they don't clutter the concept
  if (isIncome) {
    description = description
      .replace(/(?<![a-záéíóúñ])(?:me|nos)\s+(?:pag[oó]|pagaron|transfiri[oó]|transfirieron|deposit[oó]|depositaron|pas[oó]|pasaron|envi[oó]|enviaron|mand[oó]|mandaron|gir[oó]|giraron|abon[oó]|abonaron|di[oó]|dieron)(?![a-záéíóúñ])/gi, ' ')
      .replace(/(?<![a-záéíóúñ])(?:le\s+)?cobr[eé](?:mos)?(?![a-záéíóúñ])/gi, ' ')
      .replace(/(?<![a-záéíóúñ])(?:recib[ií]|recibimos)(?![a-záéíóúñ])/gi, ' ')
      .replace(/^(?:cobro|ingreso)\s+(?:de|por)?\s*/gi, ' ');
  }

  // Deep cleanup of description from currency names, payment filler phrases, punctuation
  description = description
    .replace(/\b(pesos\s*argentinos|pesos|ars|\$)\b/gi, ' ')
    .replace(/\b(medio\s*de\s*pago|forma\s*de\s*pago|pagado\s*(?:con|en)?|pago\s*(?:con|en)?|pagu[eé]\s*(?:con|en)?|pavo\s*(?:con|en)?|pavo|abonado\s*(?:con|en)?|abon[eé]\s*(?:con|en)?|medio|forma)\b/gi, ' ')
    .replace(/\b(en|con|por|de|a)\s*$/gi, '')
    .replace(/^(\$|de|en|por|a)\s+/gi, '')
    .replace(/[,;:\s.-]+$/, '')
    .replace(/^[,;:\s.-]+/, '')
    .replace(/[,;\s.-]*[,;][,;\s.-]*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!description) {
    description = isIncome ? 'Pago recibido' : 'Gasto registrado';
  }

  // Best-effort category and subdivision matching
  let categoryId = null;
  let subdivisionId = null;

  // A. Local history memory (learns from user's past transactions)
  try {
    const historyRows = db.prepare(`
      SELECT LOWER(TRIM(description)) as norm_desc, category_id, subdivision_id
      FROM transactions
      WHERE category_id IS NOT NULL AND description IS NOT NULL AND TRIM(description) != ''
      GROUP BY norm_desc, category_id, subdivision_id
      ORDER BY id DESC
    `).all();

    for (const hr of historyRows) {
      if (hr.norm_desc.length >= 3) {
        const histRegex = new RegExp('\\b' + escapeRegex(hr.norm_desc) + '\\b', 'i');
        if (histRegex.test(description)) {
          categoryId = hr.category_id;
          subdivisionId = hr.subdivision_id;
          break;
        }
      }
    }
  } catch (_) {}

  // B. Subdivisions keywords
  if (!categoryId) {
    try {
      const allSubs = db.prepare(`
        SELECT s.id as sub_id, s.name as sub_name, c.id as cat_id, c.name as cat_name
        FROM subdivisions s
        JOIN categories c ON s.category_id = c.id
        WHERE c.type = ?
      `).all(targetType);

      for (const rule of SUBDIVISION_KEYWORDS) {
        if (rule.keywords.test(description)) {
          const matchedSub = allSubs.find(s => rule.subPattern.test(s.sub_name));
          if (matchedSub) {
            categoryId = matchedSub.cat_id;
            subdivisionId = matchedSub.sub_id;
            break;
          }
        }
      }

      // C. Subdivisions direct name match
      if (!categoryId) {
        for (const s of allSubs) {
          const subRegex = new RegExp('\\b' + escapeRegex(s.sub_name.toLowerCase()) + '\\b', 'i');
          if (subRegex.test(description)) {
            categoryId = s.cat_id;
            subdivisionId = s.sub_id;
            break;
          }
        }
      }

      // D. Categories direct name match
      if (!categoryId) {
        const allCats = db.prepare('SELECT id, name FROM categories WHERE type = ?').all(targetType);
        for (const c of allCats) {
          const catRegex = new RegExp('\\b' + escapeRegex(c.name.toLowerCase()) + '\\b', 'i');
          if (catRegex.test(description)) {
            categoryId = c.id;
            break;
          }
        }
      }

      // E. Default fallback for incomes without specific keyword match
      if (!categoryId && targetType === 'ingreso') {
        const defaultCat = db.prepare(`
          SELECT c.id as cat_id, s.id as sub_id
          FROM categories c
          LEFT JOIN subdivisions s ON s.category_id = c.id AND (LOWER(s.name) LIKE '%varios%' OR s.is_default = 1)
          WHERE c.type = 'ingreso' AND (LOWER(c.name) LIKE '%otros%' OR c.is_default = 1)
          ORDER BY c.id ASC
          LIMIT 1
        `).get();
        if (defaultCat) {
          categoryId = defaultCat.cat_id;
          subdivisionId = defaultCat.sub_id || null;
        }
      }
    } catch (_) {}
  }

  // Detect microexpense (under 5000 or typical impulse words) - only for gastos
  const isMicro = !isIncome && (amount <= 5000 || /caf[eé]|kiosco|alfajor|golosina|propina|snack/i.test(description));

  return {
    type: targetType,
    amount,
    description,
    payment_method: paymentMethod,
    account_id: resolvedAccountId,
    category_id: categoryId,
    subdivision_id: subdivisionId,
    is_microexpense: isMicro ? 1 : 0
  };
}

// Map words to integer numbers of installments
const WORD_TO_INSTALLMENTS = {
  'un': 1, 'una': 1, 'uno': 1, 'dos': 2, 'tres': 3, 'cuatro': 4,
  'cinco': 5, 'seis': 6, 'siete': 7, 'ocho': 8, 'nueve': 9, 'diez': 10,
  'once': 11, 'doce': 12, 'trece': 13, 'catorce': 14, 'quince': 15,
  'dieciseis': 16, 'dieciséis': 16, 'diecisiete': 17, 'dieciocho': 18,
  'veinte': 20, 'veintiuno': 21, 'veintidos': 22, 'veintidós': 22,
  'veintitres': 23, 'veintitrés': 23, 'veinticuatro': 24, 'treinta': 30, 'treinta y seis': 36
};

export function parseInstallmentCount(str) {
  if (!str) return null;
  const s = str.trim().toLowerCase();
  if (WORD_TO_INSTALLMENTS[s] !== undefined) {
    return WORD_TO_INSTALLMENTS[s];
  }
  const n = parseInt(s, 10);
  if (!isNaN(n) && n > 0 && n <= 60) {
    return n;
  }
  return null;
}

export function cleanInstallmentDescription(desc) {
  return desc
    .replace(/(?<![a-záéíóúñ0-9])(?:pesos\s*argentinos|pesos|ars|\$)(?![a-záéíóúñ0-9])/gi, ' ')
    .replace(/(?<![a-záéíóúñ0-9])(?:tarjeta\s*de\s*cr[eé]dito|tarjeta|pago\s*en|pago\s*con|con\s*la|con|en|de|por)(?![a-záéíóúñ0-9])/gi, ' ')
    .replace(/[,;:\s.-]+$/, '')
    .replace(/^[,;:\s.-]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const GENERIC_CARD_WORDS = new Set([
  'tarjeta', 'de', 'credito', 'debito', 'banco', 'bancos',
  'visa', 'mastercard', 'master', 'amex', 'american', 'express', 'cabal'
]);

export function detectCreditCardOrEntity(text) {
  if (!text || typeof text !== 'string') {
    return { name: 'Tarjeta de Crédito', closing_day: null, due_day: 10, matchedPattern: null };
  }
  const clean = text.trim();

  // 1. Look up active credit cards in DB (flexible diacritic full name match)
  let cards = [];
  try {
    cards = db.prepare(`
      SELECT c.id, c.name, c.brand, c.closing_day, c.due_day,
             (SELECT COUNT(*) FROM installments i WHERE LOWER(TRIM(i.card_or_entity)) = LOWER(TRIM(c.name))) as usage_count
      FROM credit_cards c
      WHERE c.is_active = 1
      ORDER BY usage_count DESC, c.id ASC
    `).all();

    for (const card of cards) {
      const cardRegex = new RegExp(buildFlexibleDiacriticPattern(card.name), 'i');
      if (cardRegex.test(clean)) {
        return {
          name: card.name,
          closing_day: card.closing_day,
          due_day: card.due_day,
          matchedPattern: cardRegex,
          card_id: card.id
        };
      }
    }
  } catch (_) {}

  // 2. Common card brands and banking entity patterns in Argentina (fallback when full DB card name not mentioned)
  const cardAliases = [
    { pattern: /(?<![a-záéíóúñ0-9])(?:visa)(?![a-záéíóúñ0-9])/i, name: 'Visa' },
    { pattern: /(?<![a-záéíóúñ0-9])(?:mastercard|master)(?![a-záéíóúñ0-9])/i, name: 'Mastercard' },
    { pattern: /(?<![a-záéíóúñ0-9])(?:amex|american\s*express)(?![a-záéíóúñ0-9])/i, name: 'American Express' },
    { pattern: /(?<![a-záéíóúñ0-9])(?:cabal)(?![a-záéíóúñ0-9])/i, name: 'Cabal' },
    { pattern: /(?<![a-záéíóúñ0-9])(?:naranja\s*x|naranja)(?![a-záéíóúñ0-9])/i, name: 'Naranja X' },
    { pattern: /(?<![a-záéíóúñ0-9])(?:galicia|banco\s*galicia)(?![a-záéíóúñ0-9])/i, name: 'Banco Galicia' },
    { pattern: /(?<![a-záéíóúñ0-9])(?:santander|banco\s*santander)(?![a-záéíóúñ0-9])/i, name: 'Banco Santander' },
    { pattern: /(?<![a-záéíóúñ0-9])(?:bbva|banco\s*bbva)(?![a-záéíóúñ0-9])/i, name: 'Banco BBVA' },
    { pattern: /(?<![a-záéíóúñ0-9])(?:macro|banco\s*macro)(?![a-záéíóúñ0-9])/i, name: 'Banco Macro' },
    { pattern: /(?<![a-záéíóúñ0-9])(?:naci[oó]n|banco\s*naci[oó]n)(?![a-záéíóúñ0-9])/i, name: 'Banco Nación' },
    { pattern: /(?<![a-záéíóúñ0-9])(?:provincia|banco\s*provincia)(?![a-záéíóúñ0-9])/i, name: 'Banco Provincia' },
    { pattern: /(?<![a-záéíóúñ0-9])(?:supervielle|superville)(?![a-záéíóúñ0-9])/i, name: 'Supervielle' },
    { pattern: /(?<![a-záéíóúñ0-9])(?:brubank)(?![a-záéíóúñ0-9])/i, name: 'Brubank' },
    { pattern: /(?<![a-záéíóúñ0-9])(?:ual[aá])(?![a-záéíóúñ0-9])/i, name: 'Ualá' },
    { pattern: /(?<![a-záéíóúñ0-9])(?:mp|mercado\s*pago)(?![a-záéíóúñ0-9])/i, name: 'Mercado Pago' }
  ];

  const genericNetworks = new Set(['visa', 'mastercard', 'master', 'american express', 'amex', 'cabal']);

  for (const item of cardAliases) {
    if (item.pattern.test(clean)) {
      const matchedCard = cards.find(c => {
        const normC = normalizeDiacritics(c.name);
        const normItem = normalizeDiacritics(item.name);
        return normC.includes(normItem) || normItem.includes(normC);
      });

      const isGenericNetwork = genericNetworks.has(item.name.toLowerCase());
      let finalName = item.name;
      if (matchedCard) {
        if (!isGenericNetwork) {
          finalName = matchedCard.name;
        } else if (normalizeDiacritics(matchedCard.name) === normalizeDiacritics(item.name)) {
          finalName = matchedCard.name;
        }
      }

      return {
        name: finalName,
        closing_day: matchedCard?.closing_day || null,
        due_day: matchedCard?.due_day || 10,
        matchedPattern: item.pattern,
        card_id: matchedCard?.id || null
      };
    }
  }

  // 3. Fallback when no brand or bank is found
  return {
    name: 'Tarjeta de Crédito',
    closing_day: null,
    due_day: 10,
    matchedPattern: null,
    is_unspecified: true
  };
}


export function extractInstallmentInfo(text) {
  if (!text || typeof text !== 'string') return null;
  const clean = text.trim();

  // Exclude recurring fixed service fees: "cuota gimnasio", "cuota del club", "cuota colegio", "cuota prepaga"
  if (/\bcuota\s+(?:del?\s+)?(?:gimnasio|gym|club|colegio|facultad|universidad|sindicato|obra\s*social|prepaga|alquiler|seguro)\b/i.test(clean)) {
    return null;
  }

  // Detect card / entity
  const cardInfo = detectCreditCardOrEntity(clean);

  // Pattern A: Unitary installment: "<count> cuotas de <amount>" (e.g. "Campera 6 cuotas de 25 mil", "3 cuotas de 15000 zapatillas")
  const patternUnitary = /\b(\d+|un[ao]?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|dieciocho|veinticuatro)\s*(?:cuotas?|ctas?|pagos?)\s+(?:de|por)\s+(\$?\s*\d+(?:[.,]\d+)?(?:\s*(?:mil(?:es)?|lucas?|k|millones?|palos?))?)/i;
  const matchUnitary = clean.match(patternUnitary);

  if (matchUnitary) {
    const count = parseInstallmentCount(matchUnitary[1]);
    const parsedAmount = extractSpokenAmount(matchUnitary[2]);
    if (count && parsedAmount && parsedAmount.amount > 0) {
      const installmentAmount = parsedAmount.amount;
      const totalAmount = Math.round(installmentAmount * count * 100) / 100;

      let desc = clean
        .replace(matchUnitary[0], ' ')
        .replace(/[,;.]/g, ' ');
      if (cardInfo.matchedPattern) {
        desc = desc.replace(new RegExp('(?:con|en|de)?\\s*' + cardInfo.matchedPattern.source, 'gi'), ' ');
      }
      desc = cleanInstallmentDescription(desc);

      return {
        is_installment: true,
        has_count: true,
        total_installments: count,
        total_amount: totalAmount,
        installment_amount: installmentAmount,
        description: desc || 'Compra en cuotas',
        card_or_entity: cardInfo.name,
        is_unspecified: Boolean(cardInfo.is_unspecified)
      };
    }
  }

  // Pattern B: Total amount with installment count: "<amount> en <count> cuotas" or "<count> cuotas <amount>"
  // e.g. "Zapatillas 120 mil en 6 cuotas con Visa", "Heladera 600000 12 cuotas", "6 cuotas zapatillas 120k"
  const patternCount = /(?:en\s+)?(\d+|un[ao]?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|dieciocho|veinticuatro)\s*(?:cuotas?|ctas?|pagos?)\b/i;
  const matchCount = clean.match(patternCount);

  if (matchCount) {
    const count = parseInstallmentCount(matchCount[1]);
    const textWithoutCuotas = clean.replace(matchCount[0], ' ');
    const parsedAmount = extractSpokenAmount(textWithoutCuotas);

    if (count && parsedAmount && parsedAmount.amount > 0) {
      const totalAmount = parsedAmount.amount;
      const installmentAmount = Math.round((totalAmount / count) * 100) / 100;

      let desc = textWithoutCuotas
        .replace(parsedAmount.matchedString, ' ')
        .replace(/[,;.]/g, ' ');
      if (cardInfo.matchedPattern) {
        desc = desc.replace(new RegExp('(?:con|en|de)?\\s*' + cardInfo.matchedPattern.source, 'gi'), ' ');
      }
      desc = cleanInstallmentDescription(desc);

      return {
        is_installment: true,
        has_count: true,
        total_installments: count,
        total_amount: totalAmount,
        installment_amount: installmentAmount,
        description: desc || 'Compra en cuotas',
        card_or_entity: cardInfo.name,
        is_unspecified: Boolean(cardInfo.is_unspecified)
      };
    }
  }

  // Pattern C: Installments mentioned without count: "Zapatillas 120 mil en cuotas con Visa", "Heladera 800k cuotas"
  const patternNoCount = /\b(?:en\s+)?(?:cuotas?|ctas?)\b/i;
  const matchNoCount = clean.match(patternNoCount);

  if (matchNoCount) {
    const textWithoutCuotas = clean.replace(matchNoCount[0], ' ');
    const parsedAmount = extractSpokenAmount(textWithoutCuotas);

    if (parsedAmount && parsedAmount.amount > 0) {
      const totalAmount = parsedAmount.amount;

      let desc = textWithoutCuotas
        .replace(parsedAmount.matchedString, ' ')
        .replace(/[,;.]/g, ' ');
      if (cardInfo.matchedPattern) {
        desc = desc.replace(new RegExp('(?:con|en|de)?\\s*' + cardInfo.matchedPattern.source, 'gi'), ' ');
      }
      desc = cleanInstallmentDescription(desc);

      return {
        is_installment: true,
        has_count: false,
        total_installments: null,
        total_amount: totalAmount,
        installment_amount: null,
        description: desc || 'Compra en cuotas',
        card_or_entity: cardInfo.name
      };
    }
  }

  return null;
}

export function calculateInstallmentDates(cardName, totalInstallments = 1, referenceDate = new Date()) {
  const todayDate = referenceDate.toISOString().slice(0, 10);
  const currentMonth = todayDate.slice(0, 7);
  const todayDay = parseInt(todayDate.slice(8, 10), 10);

  let closingDay = null;
  let dueDay = 10;

  try {
    const cards = db.prepare('SELECT name, closing_day, due_day FROM credit_cards WHERE is_active = 1').all();
    const normTarget = normalizeDiacritics(cardName);
    const card = cards.find(c => {
      const normC = normalizeDiacritics(c.name);
      return normC === normTarget || normTarget.includes(normC) || normC.includes(normTarget);
    });

    if (card) {
      closingDay = card.closing_day;
      dueDay = card.due_day || 10;
    }
  } catch (_) {}

  let startMonth;
  if (closingDay) {
    if (dueDay < closingDay) {
      // Standard Argentine billing cycle: closes in month M and is due in month M+1.
      // - Purchase on or before closingDay: enters current month's closing -> due next month (M+1).
      // - Purchase after closingDay: enters next month's closing -> due in two months (M+2).
      startMonth = todayDay > closingDay ? addMonths(currentMonth, 2) : addMonths(currentMonth, 1);
    } else {
      // Same-month billing cycle (dueDay >= closingDay):
      // - Purchase on or before closingDay: enters current month's closing -> due current month (M).
      // - Purchase after closingDay: enters next month's closing -> due next month (M+1).
      startMonth = todayDay > closingDay ? addMonths(currentMonth, 1) : currentMonth;
    }
  } else {
    // Default fallback when closing day is not configured:
    // Credit card installments are billed and paid starting the following month (M+1).
    startMonth = addMonths(currentMonth, 1);
  }

  const endMonth = addMonths(startMonth, Math.max(1, totalInstallments) - 1);
  return { startMonth, endMonth, dueDay };
}

export function insertInstallment(data) {
  const stmt = db.prepare(`
    INSERT INTO installments (
      description, total_amount, installment_amount, total_installments,
      start_month, end_month, due_day, card_or_entity,
      category_id, subdivision_id, notes, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  const info = stmt.run(
    data.description.trim(),
    Number(data.total_amount),
    Number(data.installment_amount),
    Number(data.total_installments),
    data.start_month,
    data.end_month,
    Number(data.due_day || 10),
    data.card_or_entity || 'Tarjeta de Crédito',
    data.category_id || null,
    data.subdivision_id || null,
    data.notes || null
  );

  const item = getInstallmentById(Number(info.lastInsertRowid));
  if (item) {
    notifyTransactionChange({ action: 'create', transaction: item });
  }
  return item;
}

export function getInstallmentById(id) {
  try {
    const row = db.prepare(`
      SELECT i.*, c.name as category_name, s.name as subdivision_name
      FROM installments i
      LEFT JOIN categories c ON i.category_id = c.id
      LEFT JOIN subdivisions s ON i.subdivision_id = s.id
      WHERE i.id = ?
    `).get(id);
    return row || null;
  } catch (_) {
    return null;
  }
}

export function deleteInstallmentById(id) {
  try {
    const item = getInstallmentById(id);
    if (!item) return null;
    db.prepare('DELETE FROM installments WHERE id = ?').run(id);
    notifyTransactionChange({ action: 'delete', transaction: item });
    return item;
  } catch (err) {
    console.error(`Error eliminando plan de cuotas #${id}:`, err);
    return null;
  }
}

export function canUndoInstallment(item, referenceDate = new Date()) {
  if (!item || !item.created_at) return false;
  return isWithinOneHour(item.created_at, referenceDate);
}

export function formatInstallmentReceipt(item, extraNote = '') {
  const catDisplay = item.category_name
    ? (item.subdivision_name ? `${item.category_name} ➔ ${item.subdivision_name}` : item.category_name)
    : 'Pago de obligaciones';

  let text = '';
  if (extraNote) text += `${extraNote}\n\n`;
  text += `💳 *Plan de Cuotas Registrado Exitosamente*\n\n`;
  text += `📝 *Concepto:* ${item.description}\n`;
  text += `💰 *Total Financiado:* ${formatMoney(item.total_amount)}\n`;
  text += `🔢 *Plan:* ${item.total_installments} cuotas de ${formatMoney(item.installment_amount)}\n`;
  text += `📅 *Período:* ${item.start_month} a ${item.end_month} (Vence día ${item.due_day})\n`;
  text += `💳 *Tarjeta / Entidad:* ${item.card_or_entity || 'Tarjeta de Crédito'}\n`;
  text += `📁 *Categoría:* ${catDisplay}`;
  return text;
}

export function buildInstallmentInlineKeyboard(installmentId) {
  return {
    inline_keyboard: [
      [
        { text: '🗑️ Deshacer', callback_data: `inst_del:${installmentId}` },
        { text: '💳 Cambiar Tarjeta', callback_data: `inst_card:${installmentId}` }
      ]
    ]
  };
}

export function buildInstallmentCardSelectorKeyboard(instId) {
  const inst = getInstallmentById(instId);
  const currentCard = normalizeDiacritics(inst?.card_or_entity);

  let cards = [];
  try {
    cards = db.prepare('SELECT id, name FROM credit_cards WHERE is_active = 1 ORDER BY name ASC').all();
  } catch (_) {}

  const keyboard = [];
  let row = [];

  for (const c of cards) {
    const isCurrent = normalizeDiacritics(c.name) === currentCard;
    const label = isCurrent ? `✓ ${c.name}` : c.name;
    row.push({ text: label, callback_data: `inst_setcard:${instId}:${c.id}` });
    if (row.length === 2) {
      keyboard.push(row);
      row = [];
    }
  }
  if (row.length > 0) keyboard.push(row);

  keyboard.push([
    { text: '➕ Otra Tarjeta', callback_data: `inst_newcard:${instId}` }
  ]);
  keyboard.push([
    { text: '🔙 Volver al Recibo', callback_data: `inst_view:${instId}` }
  ]);

  return { inline_keyboard: keyboard };
}

export function buildInstallmentPromptKeyboard(tempId, totalAmount) {
  const options = [3, 6, 9, 12, 18, 24];
  const keyboard = [];
  let row = [];

  for (const count of options) {
    const perMonth = Math.round((totalAmount / count) * 100) / 100;
    row.push({
      text: `${count} cuotas (${formatMoney(perMonth)})`,
      callback_data: `inst_pick:${tempId}:${count}`
    });
    if (row.length === 2) {
      keyboard.push(row);
      row = [];
    }
  }
  if (row.length > 0) keyboard.push(row);
  keyboard.push([{ text: '❌ Cancelar', callback_data: `inst_cancel:${tempId}` }]);

  return { inline_keyboard: keyboard };
}

export const pendingInstallments = new Map();
export const pendingCardInputs = new Map();
export const pendingReimbursementByChat = new Map();

export async function handleInstallmentFlow(instInfo, token, chatId, extraHeader = '') {
  let effectiveCard = instInfo.card_or_entity;
  const isUnspecified = Boolean(instInfo.is_unspecified) || effectiveCard === 'Tarjeta de Crédito';

  let activeCards = [];
  try {
    activeCards = db.prepare(`
      SELECT c.id, c.name, c.closing_day, c.due_day,
             (SELECT COUNT(*) FROM installments i WHERE LOWER(TRIM(i.card_or_entity)) = LOWER(TRIM(c.name))) as usage_count
      FROM credit_cards c
      WHERE c.is_active = 1
      ORDER BY usage_count DESC, c.id ASC
    `).all();
  } catch (_) {}

  // If card was not specified or fallback 'Tarjeta de Crédito', assign to primary created card
  if (isUnspecified && activeCards.length > 0) {
    effectiveCard = activeCards[0].name;
  }

  if (instInfo.has_count && instInfo.total_installments > 0) {
    const dates = calculateInstallmentDates(effectiveCard, instInfo.total_installments, new Date());
    const obligations = getOrCreateObligationsCategory(db, effectiveCard);

    const inst = insertInstallment({
      description: instInfo.description,
      total_amount: instInfo.total_amount,
      installment_amount: instInfo.installment_amount,
      total_installments: instInfo.total_installments,
      start_month: dates.startMonth,
      end_month: dates.endMonth,
      due_day: dates.dueDay,
      card_or_entity: effectiveCard,
      category_id: obligations.categoryId,
      subdivision_id: obligations.subdivisionId
    });

    let headerMsg = extraHeader;
    let keyboardMarkup = buildInstallmentInlineKeyboard(inst.id);

    if (isUnspecified && activeCards.length > 1) {
      headerMsg = (headerMsg ? headerMsg + '\n\n' : '') + `⚠️ _No especificaste tarjeta, se asignó a *${effectiveCard}*. Podés tocar abajo para cambiarla:_`;
      keyboardMarkup = buildInstallmentCardSelectorKeyboard(inst.id);
    }

    const reply = formatInstallmentReceipt(inst, headerMsg);
    await sendTelegramMessage(token, chatId, reply, {
      reply_markup: keyboardMarkup
    });
    return;
  }

  // Incomplete: prompt with common options
  const tempId = `pi_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  pendingInstallments.set(tempId, {
    description: instInfo.description,
    total_amount: instInfo.total_amount,
    card_or_entity: effectiveCard,
    extraHeader,
    createdAt: Date.now()
  });

  // Clean old pending entries (>15 min)
  for (const [k, v] of pendingInstallments.entries()) {
    if (Date.now() - v.createdAt > 15 * 60 * 1000) {
      pendingInstallments.delete(k);
    }
  }

  const promptText = `💳 *¿En cuántas cuotas querés financiarlo?*\n\n` +
    `📝 *Concepto:* ${instInfo.description}\n` +
    `💰 *Monto total:* ${formatMoney(instInfo.total_amount)}\n` +
    `💳 *Tarjeta:* ${instInfo.card_or_entity}\n\n` +
    `_Selecciona una opción rápida:_`;

  await sendTelegramMessage(token, chatId, promptText, {
    reply_markup: buildInstallmentPromptKeyboard(tempId, instInfo.total_amount)
  });
}

// ---------------- Transfer helpers (Internal account transfers) ----------------

export function extractTransferInfo(text, accountsList = null) {
  if (!text || typeof text !== 'string') return null;
  const clean = text.trim();

  // Transfer verbs check
  const TRANSFER_VERB_REGEX = /(?<![a-záéíóúñ])(?:transfer[ií]|transfer[eé]|transferir|transferencia|pas[eé]|pasar|mov[eé]|mov[ií]|mover|mand[eé]|mandar|cargu[eé]|cargar)(?![a-záéíóúñ])/i;
  if (!TRANSFER_VERB_REGEX.test(clean)) return null;

  // Inflow / Received phrases check: if someone sent money to the user, it is an income, not internal transfer
  if (/(?<![a-záéíóúñ])(?:recibid[ao]|me\s+(?:transfirieron|transfiri[oó]|pasaron|pas[oó]|enviaron|envi[oó]|mandaron|mand[oó])|nos\s+(?:transfirieron|pasaron|mandaron))(?![a-záéíóúñ])/i.test(clean)) {
    return null;
  }

  // Extract amount
  const parsedAmt = extractSpokenAmount(clean);
  if (!parsedAmt || parsedAmt.amount <= 0) return null;
  const { amount, matchedString } = parsedAmt;

  // Load active accounts from DB if not passed
  let accounts = accountsList;
  if (!accounts) {
    try {
      accounts = db.prepare('SELECT id, name FROM accounts WHERE is_active = 1').all();
    } catch (_) {
      accounts = [];
    }
  }
  if (!accounts || accounts.length === 0) return null;

  // Strip amount from text for clearer account matching
  const textNoAmount = clean.replace(matchedString, ' ');

  // 1. Check two-account patterns: "de X a Y" or "a Y de X"
  const reFromTo = /(?<![a-záéíóúñ])(?:de|desde)\s+([^,]+?)\s+(?<![a-záéíóúñ])(?:a|hacia|para)\s+([^,]+)/i;
  const reToFrom = /(?<![a-záéíóúñ])(?:a|hacia|para)\s+([^,]+?)\s+(?<![a-záéíóúñ])(?:de|desde)\s+([^,]+)/i;

  const mFromTo = textNoAmount.match(reFromTo);
  if (mFromTo) {
    const src = resolveAccountFromSnippet(mFromTo[1], accounts);
    const dst = resolveAccountFromSnippet(mFromTo[2], accounts);
    if (src && dst) {
      if (src.id === dst.id) {
        return { status: 'same_account', amount, sourceAccount: src, targetAccount: dst };
      }
      return { status: 'complete', amount, sourceAccount: src, targetAccount: dst };
    }
    // If source is a user account, but target was explicitly specified and is NOT a user account (e.g., 'a Juan', 'al plomero'),
    // this is a payment/expense to a 3rd party, NOT an internal transfer. Return null to let parseTextMessage handle it.
    if (src && !dst) return null;
    return null;
  }

  const mToFrom = textNoAmount.match(reToFrom);
  if (mToFrom) {
    const dst = resolveAccountFromSnippet(mToFrom[1], accounts);
    const src = resolveAccountFromSnippet(mToFrom[2], accounts);
    if (src && dst) {
      if (src.id === dst.id) {
        return { status: 'same_account', amount, sourceAccount: src, targetAccount: dst };
      }
      return { status: 'complete', amount, sourceAccount: src, targetAccount: dst };
    }
    if (src && !dst) return null;
    return null;
  }

  // 2. Check single-account target pattern: "a <cuenta>"
  const reTo = /(?<![a-záéíóúñ])(?:a|hacia|para)\s+([^,]+)/i;
  const mTo = textNoAmount.match(reTo);
  if (mTo) {
    const dst = resolveAccountFromSnippet(mTo[1], accounts);
    if (dst) {
      return { status: 'missing_source', amount, targetAccount: dst };
    }
  }

  // 3. Check single-account source pattern: "de/desde <cuenta>"
  const reFrom = /(?<![a-záéíóúñ])(?:de|desde)\s+([^,]+)/i;
  const mFrom = textNoAmount.match(reFrom);
  if (mFrom) {
    const src = resolveAccountFromSnippet(mFrom[1], accounts);
    if (src) {
      return { status: 'missing_target', amount, sourceAccount: src };
    }
  }

  return null;
}

export function insertTransfer(data) {
  const source = db.prepare('SELECT id, name FROM accounts WHERE id = ?').get(data.source_account_id);
  const target = db.prepare('SELECT id, name FROM accounts WHERE id = ?').get(data.target_account_id);
  if (!source || !target) {
    throw new Error('La cuenta de origen o destino no existe.');
  }
  if (source.id === target.id) {
    throw new Error('La cuenta de origen y destino deben ser distintas.');
  }

  const currency = data.currency || 'ARS';
  const amount = roundMoney(Number(data.amount), currency);
  const date = data.date || new Date().toISOString().slice(0, 10);
  const notes = data.notes ? String(data.notes).trim() : null;

  let invasionResult = null;
  const transferId = withTransaction(() => {
    const invCheck = checkAndApplyReserveInvasion({
      account_id: source.id,
      currency,
      amount_needed: amount,
      allow_goal_deduction: false,
      date
    });

    const info = db.prepare(`
      INSERT INTO account_transfers (source_account_id, target_account_id, currency, amount_debited, amount_credited, date, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(source.id, target.id, currency, amount, amount, date, notes);
    const id = Number(info.lastInsertRowid);

    insertMovement({
      account_id: source.id,
      currency,
      amount: -amount,
      kind: 'transfer_out',
      ref_type: 'transfer',
      ref_id: id,
      date,
      notes: `Transferencia a ${target.name}`
    });

    insertMovement({
      account_id: target.id,
      currency,
      amount,
      kind: 'transfer_in',
      ref_type: 'transfer',
      ref_id: id,
      date,
      notes: `Transferencia desde ${source.name}`
    });

    if (invCheck.invaded) {
      invasionResult = checkAndApplyReserveInvasion({
        account_id: source.id,
        currency,
        amount_needed: amount,
        allow_goal_deduction: true,
        date,
        invasion_amount: invCheck.invasion_amount,
        ref_info: {
          transfer_id: id,
          notes: `Deducción por transferencia Telegram a ${target.name}`
        }
      });
    }

    return id;
  });

  const transfer = getTransferById(transferId);
  if (transfer) {
    if (invasionResult && invasionResult.invaded && invasionResult.deductions?.length > 0) {
      const deductionsStr = invasionResult.deductions
        .map((d) => `${formatMoney(d.amount, currency)} de tu objetivo "${d.goal_name}"`)
        .join(', ');
      transfer.invasion_notice = `⚠️ *Aviso de Ahorros:* Tu saldo libre no alcanzaba y se descontaron ${deductionsStr}.`;
    }
    notifyTransactionChange({ action: 'create', transaction: transfer });
  }
  return transfer;
}

export function getTransferById(id) {
  try {
    return db.prepare(`
      SELECT t.*, s.name AS source_account_name, d.name AS target_account_name
      FROM account_transfers t
      JOIN accounts s ON s.id = t.source_account_id
      JOIN accounts d ON d.id = t.target_account_id
      WHERE t.id = ?
    `).get(id) || null;
  } catch (err) {
    console.error(`Error obteniendo transferencia #${id}:`, err);
    return null;
  }
}

export function deleteTransferById(id) {
  const transfer = getTransferById(id);
  if (!transfer) return null;
  try {
    withTransaction(() => {
      deleteMovementsFor('transfer', id);
      db.prepare('DELETE FROM savings_goal_movements WHERE transfer_id = ?').run(id);
      db.prepare('DELETE FROM account_transfers WHERE id = ?').run(id);
    });
    notifyTransactionChange({ action: 'delete', transaction: transfer });
    return transfer;
  } catch (err) {
    console.error(`Error eliminando transferencia #${id}:`, err);
    return null;
  }
}

export function canUndoTransfer(transfer, referenceDate = new Date()) {
  if (!transfer || !transfer.created_at) return false;
  return isWithinOneHour(transfer.created_at, referenceDate);
}

export function formatTransferReceipt(transfer, extraNote = '') {
  let text = '';
  if (extraNote) text += `${extraNote}\n\n`;
  text += `🔄 *Transferencia interna registrada*\n\n`;
  text += `📤 *Origen:* ${transfer.source_account_name} (-${formatMoney(transfer.amount_debited)})\n`;
  text += `📥 *Destino:* ${transfer.target_account_name} (+${formatMoney(transfer.amount_credited)})\n`;
  text += `💵 *Monto:* ${formatMoney(transfer.amount_credited)}\n`;
  text += `📅 *Fecha:* ${transfer.date}`;
  if (transfer.notes) {
    text += `\n📝 *Nota:* _${transfer.notes}_`;
  }
  if (transfer.invasion_notice) {
    text += `\n\n${transfer.invasion_notice}`;
  }
  return text;
}

export function buildTransferInlineKeyboard(transferId) {
  return {
    inline_keyboard: [
      [
        { text: '🗑️ Deshacer', callback_data: `tf_del:${transferId}` }
      ]
    ]
  };
}

export function buildTransferPromptKeyboard(tempId, type, accounts, excludedId = null) {
  const keyboard = [];
  let row = [];
  const validAccounts = accounts.filter(a => a.id !== excludedId);
  for (const acc of validAccounts) {
    row.push({
      text: acc.name,
      callback_data: `tf_${type}:${tempId}:${acc.id}`
    });
    if (row.length === 2) {
      keyboard.push(row);
      row = [];
    }
  }
  if (row.length > 0) keyboard.push(row);
  keyboard.push([{ text: '❌ Cancelar', callback_data: `tf_cancel:${tempId}` }]);
  return { inline_keyboard: keyboard };
}

export const pendingTransfers = new Map();
export const pendingImageReimbursements = new Map();

function buildTransferPendingEntry({
  amount,
  currency = 'ARS',
  sourceAccountId = null,
  sourceAccountName = null,
  targetAccountId = null,
  targetAccountName = null,
  notes = null,
  date,
  extraHeader = '',
  extraFooter = '',
  convertFromTxId = null
}) {
  const tempId = `ptf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  pendingTransfers.set(tempId, {
    amount,
    currency: currency || 'ARS',
    source_account_id: sourceAccountId,
    source_account_name: sourceAccountName,
    target_account_id: targetAccountId,
    target_account_name: targetAccountName,
    notes: notes || null,
    date: date || new Date().toISOString().slice(0, 10),
    extraHeader,
    extraFooter,
    convertFromTxId,
    createdAt: Date.now()
  });

  // Clean old pending transfers (>15 min)
  for (const [k, v] of pendingTransfers.entries()) {
    if (Date.now() - v.createdAt > 15 * 60 * 1000) {
      pendingTransfers.delete(k);
    }
  }
  return tempId;
}

async function handleTransferFlow(transferInfo, token, chatId, messageDateInfo, extraHeader = '', deps = {}) {
  const sendMsg = deps.sendTelegramMessage || sendTelegramMessage;
  const insertTfFn = deps.insertTransfer || insertTransfer;
  const dbInstance = deps.dbInstance !== undefined ? deps.dbInstance : db;
  const currency = transferInfo.currency || 'ARS';

  if (transferInfo.status === 'same_account') {
    await sendMsg(token, chatId, '⚠️ *La cuenta de origen y destino deben ser distintas.*');
    return;
  }

  if (transferInfo.status === 'complete') {
    const transfer = insertTfFn({
      source_account_id: transferInfo.sourceAccount.id,
      target_account_id: transferInfo.targetAccount.id,
      amount: transferInfo.amount,
      currency,
      date: messageDateInfo?.date || new Date().toISOString().slice(0, 10),
      notes: transferInfo.notes || null
    });

    let reply = formatTransferReceipt(transfer, extraHeader);
    if (transferInfo.extraFooter) reply += transferInfo.extraFooter;
    await sendMsg(token, chatId, reply, {
      reply_markup: buildTransferInlineKeyboard(transfer.id)
    });
    return;
  }

  let accounts = [];
  try {
    accounts = dbInstance.prepare('SELECT id, name FROM accounts WHERE is_active = 1').all();
  } catch (_) {}

  if (!accounts || accounts.length < 2) {
    await sendMsg(token, chatId, '⚠️ *Se necesitan al menos dos cuentas activas para transferir fondos.*');
    return;
  }

  const tempId = buildTransferPendingEntry({
    amount: transferInfo.amount,
    currency,
    sourceAccountId: transferInfo.sourceAccount?.id || null,
    sourceAccountName: transferInfo.sourceAccount?.name || null,
    targetAccountId: transferInfo.targetAccount?.id || null,
    targetAccountName: transferInfo.targetAccount?.name || null,
    notes: transferInfo.notes || null,
    date: messageDateInfo?.date || new Date().toISOString().slice(0, 10),
    extraHeader,
    extraFooter: transferInfo.extraFooter || '',
    convertFromTxId: transferInfo.convertFromTxId || null
  });

  if (transferInfo.status === 'missing_source') {
    const keyboard = buildTransferPromptKeyboard(tempId, 'src', accounts, transferInfo.targetAccount.id);
    let promptText = extraHeader ? `${extraHeader}\n\n` : '';
    promptText += `🔄 *Transferencia de ${formatMoney(transferInfo.amount, currency)} hacia ${transferInfo.targetAccount.name}*\n\n¿Desde qué cuenta enviaste el dinero?`;
    await sendMsg(token, chatId, promptText, { reply_markup: keyboard });
    return;
  }

  if (transferInfo.status === 'missing_target') {
    const keyboard = buildTransferPromptKeyboard(tempId, 'dst', accounts, transferInfo.sourceAccount.id);
    let promptText = extraHeader ? `${extraHeader}\n\n` : '';
    promptText += `🔄 *Transferencia de ${formatMoney(transferInfo.amount, currency)} desde ${transferInfo.sourceAccount.name}*\n\n¿Hacia qué cuenta transferiste el dinero?`;
    await sendMsg(token, chatId, promptText, { reply_markup: keyboard });
    return;
  }

  if (transferInfo.status === 'missing_both') {
    const keyboard = buildTransferPromptKeyboard(tempId, 'src', accounts, null);
    let promptText = extraHeader ? `${extraHeader}\n\n` : '';
    promptText += `🔄 *Transferencia interna de ${formatMoney(transferInfo.amount, currency)}*\n\n¿Desde qué cuenta salió el dinero?`;
    await sendMsg(token, chatId, promptText, { reply_markup: keyboard });
  }
}

// Extract local date (YYYY-MM-DD) and time (HH:MM) from Telegram epoch timestamp (seconds)
export function parseTelegramTimestamp(unixSeconds) {
  if (!unixSeconds || typeof unixSeconds !== 'number') {
    const now = new Date();
    return {
      date: now.toLocaleDateString('en-CA'),
      time: now.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })
    };
  }
  const d = new Date(unixSeconds * 1000);
  return {
    date: d.toLocaleDateString('en-CA'),
    time: d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })
  };
}

// Time limit for undoing a transaction via Telegram (1 hour)
export const UNDO_TIME_LIMIT_MS = 60 * 60 * 1000;

export function parseCreatedAtMs(createdAt) {
  if (!createdAt) return 0;
  const str = String(createdAt).trim();
  const iso = str.includes('T')
    ? (str.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(str) ? str : `${str}Z`)
    : `${str.replace(' ', 'T')}Z`;

  const createdTime = new Date(iso).getTime();
  return Number.isNaN(createdTime) ? 0 : createdTime;
}

export function isWithinOneHour(createdAt, referenceDate = new Date()) {
  if (!createdAt) return false;
  const createdTime = parseCreatedAtMs(createdAt);
  if (!createdTime) return false;

  const nowTime = referenceDate.getTime();
  const diffMs = nowTime - createdTime;

  return diffMs >= -60_000 && diffMs <= UNDO_TIME_LIMIT_MS;
}

export function canUndoTransaction(tx, referenceDate = new Date()) {
  if (!tx || !tx.created_at) return false;
  return isWithinOneHour(tx.created_at, referenceDate);
}

// Insert transaction into SQLite database
function insertTransaction(data) {
  const now = new Date();
  const date = data.date || now.toLocaleDateString('en-CA');
  const time = data.time || now.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });

  const resolved = resolveTransactionAccount(data.account_id, data.payment_method);
  let finalPaymentMethod = data.payment_method ? String(data.payment_method).trim() : 'Mercado Pago';
  if (resolved.accountId && !finalPaymentMethod) {
    const acc = db.prepare('SELECT name FROM accounts WHERE id = ?').get(resolved.accountId);
    if (acc) finalPaymentMethod = acc.name;
  }

  let invasionResult = null;
  const isCreditNote = data.is_credit_note ? 1 : 0;
  const effectiveType = isCreditNote ? 'ingreso' : data.type;
  const parentTransactionId = (isCreditNote && data.parent_transaction_id)
    ? Number(data.parent_transaction_id)
    : null;

  const txId = withTransaction(() => {
    let invCheck = { invaded: false };
    if (effectiveType === 'gasto' && resolved.accountId) {
      invCheck = checkAndApplyReserveInvasion({
        account_id: resolved.accountId,
        currency: data.currency || 'ARS',
        amount_needed: Number(data.amount),
        allow_goal_deduction: false,
        date
      });
    }

    const stmt = db.prepare(`
      INSERT INTO transactions (
        type, amount, date, time, category_id, subdivision_id,
        description, payment_method, is_microexpense, receipt_url, account_id, currency,
        is_credit_note, parent_transaction_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const info = stmt.run(
      effectiveType,
      Number(data.amount),
      date,
      time,
      data.category_id || null,
      data.subdivision_id || null,
      data.description || (isCreditNote ? 'Reintegro / Nota de crédito' : (effectiveType === 'ingreso' ? 'Ingreso registrado' : 'Gasto registrado')),
      finalPaymentMethod,
      data.is_microexpense ? 1 : 0,
      data.receipt_url || null,
      resolved.accountId || null,
      data.currency || 'ARS',
      isCreditNote,
      parentTransactionId
    );

    const insertedId = Number(info.lastInsertRowid);

    if (invCheck.invaded) {
      invasionResult = checkAndApplyReserveInvasion({
        account_id: resolved.accountId,
        currency: data.currency || 'ARS',
        amount_needed: Number(data.amount),
        allow_goal_deduction: true,
        date,
        invasion_amount: invCheck.invasion_amount,
        ref_info: {
          transaction_id: insertedId,
          notes: `Deducción por gasto Telegram: ${data.description || 'gasto'}`
        }
      });
    }

    return insertedId;
  });

  const tx = getTransactionById(txId);
  if (tx) {
    if (invasionResult && invasionResult.invaded && invasionResult.deductions?.length > 0) {
      const deductionsStr = invasionResult.deductions
        .map(d => `${formatMoney(d.amount, tx.currency || 'ARS')} de tu objetivo "${d.goal_name}"`)
        .join(', ');
      tx.invasion_notice = `⚠️ *Aviso de Ahorros:* Tu saldo libre no alcanzaba y se descontaron ${deductionsStr}.`;
    }

    notifyTransactionChange({ action: 'create', transaction: tx });
  }
  return tx;
}

// Fetch full transaction details with joins
export function getTransactionById(txId) {
  try {
    return db.prepare(`
      SELECT t.*, c.name as category_name, s.name as subdivision_name, a.name as account_name,
             pt.description as parent_description, pt.date as parent_date, pt.amount as parent_amount
      FROM transactions t
      LEFT JOIN categories c ON t.category_id = c.id
      LEFT JOIN subdivisions s ON t.subdivision_id = s.id
      LEFT JOIN accounts a ON t.account_id = a.id
      LEFT JOIN transactions pt ON t.parent_transaction_id = pt.id
      WHERE t.id = ?
    `).get(txId);
  } catch (_) {
    return null;
  }
}

// Delete transaction and unlink from fixed expense payments if any
export function deleteTransactionById(txId) {
  try {
    const tx = getTransactionById(txId);
    if (!tx) return null;

    withTransaction(() => {
      deleteTransactionWithChildren(txId);
    });

    notifyTransactionChange({ action: 'delete', transaction: tx });
    return tx;
  } catch (err) {
    console.error(`Error eliminando transacción #${txId}:`, err);
    return null;
  }
}

// Build standard receipt text
export function formatTransactionReceipt(tx, extraNote = '') {
  const isInc = tx.type === 'ingreso';
  const currency = tx.currency || 'ARS';
  const catDisplay = tx.category_name
    ? (tx.subdivision_name ? `${tx.category_name} ➔ ${tx.subdivision_name}` : tx.category_name)
    : 'Sin categoría';
  const methodDisplay = tx.payment_method + (tx.account_name && tx.account_name !== tx.payment_method ? ` (${tx.account_name})` : '');

  let text = '';
  if (extraNote) text += `${extraNote}\n\n`;
  text += `✅ *Movimiento guardado exitosamente*\n\n`;
  text += `📝 *Concepto:* ${tx.description}\n`;
  text += `💵 *Monto:* ${isInc ? '+' : '-'}${formatMoney(tx.amount, currency)}\n`;
  text += `🏷️ *Tipo:* ${isInc ? 'Ingreso' : 'Gasto'}\n`;
  text += `📁 *Categoría:* ${catDisplay}\n`;
  text += `💳 *Medio:* ${methodDisplay}\n`;
  text += `📅 *Fecha:* ${tx.date}`;
  if (tx.invasion_notice) {
    text += `\n\n${tx.invasion_notice}`;
  }
  return text;
}

// Build main inline keyboard with Undo and Edit
export function buildTransactionInlineKeyboard(txId) {
  return {
    inline_keyboard: [
      [
        { text: '🗑️ Deshacer', callback_data: `tx_del:${txId}` },
        { text: '✏️ Editar', callback_data: `tx_edit:${txId}` }
      ]
    ]
  };
}

// Build receipt inline keyboard (adds quick Reintegro button on expense receipts and optional image conversion actions)
export function buildReceiptKeyboard(txId, isExpense = true, options = {}) {
  const base = buildTransactionInlineKeyboard(txId);
  const rows = [...base.inline_keyboard];
  if (isExpense) {
    rows.push([{ text: '↩️ Reintegro', callback_data: `rmb_${txId}` }]);
  }
  const extraRow = [];
  if (options.showLinkToExpenseAction) {
    extraRow.push({ text: '↩️ Vincular a Gasto', callback_data: `tx_to_rmb:${txId}` });
  }
  if (options.showTransferAction) {
    extraRow.push({ text: '🔄 Es Transferencia Propia', callback_data: `tx_to_tf:${txId}` });
  }
  if (extraRow.length > 0) {
    rows.push(extraRow);
  }
  return { inline_keyboard: rows };
}

export function getParentReimbursementStats(parentTxId, dbInstance = db) {
  const parent = dbInstance.prepare(`
    SELECT t.*, c.name as category_name, s.name as subdivision_name, a.name as account_name
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id
    LEFT JOIN subdivisions s ON t.subdivision_id = s.id
    LEFT JOIN accounts a ON t.account_id = a.id
    WHERE t.id = ?
  `).get(parentTxId);
  if (!parent) return null;

  const row = dbInstance.prepare(`
    SELECT COALESCE(SUM(amount), 0) as reimbursed
    FROM transactions
    WHERE parent_transaction_id = ? AND is_credit_note = 1
  `).get(parentTxId);
  const currency = parent.currency || 'ARS';
  const reimbursed = roundMoney(Number(row?.reimbursed || 0), currency);
  const remaining = Math.max(0, roundMoney(Number(parent.amount) - reimbursed, currency));
  return { parent, reimbursed, remaining };
}

export function formatCreditNoteReceipt(tx, parentTx = null, extraNote = '', dbInstance = db) {
  const currency = tx.currency || 'ARS';
  const catDisplay = tx.category_name
    ? (tx.subdivision_name ? `${tx.category_name} ➔ ${tx.subdivision_name}` : tx.category_name)
    : 'Sin categoría';
  const methodDisplay = tx.account_name || tx.payment_method || 'Mercado Pago';
  const effectiveParent = parentTx || (tx.parent_transaction_id ? getParentReimbursementStats(tx.parent_transaction_id, dbInstance)?.parent : null);

  let text = '';
  if (extraNote) text += `${extraNote}\n\n`;
  text += `↩️ *Reintegro guardado exitosamente*\n\n`;
  if (effectiveParent) {
    text += `🧾 *Gasto Original:* ${effectiveParent.description} (${formatMoney(effectiveParent.amount, effectiveParent.currency || currency)})\n`;
  } else {
    text += `📝 *Concepto:* ${tx.description}\n`;
  }
  text += `💵 *Reintegro acreditado:* +${formatMoney(tx.amount, currency)}\n`;
  text += `💳 *Cuenta destino:* ${methodDisplay}\n`;
  if (effectiveParent) {
    const stats = getParentReimbursementStats(effectiveParent.id, dbInstance);
    const netAmount = stats ? stats.remaining : Math.max(0, roundMoney(Number(effectiveParent.amount) - Number(tx.amount), currency));
    text += `📉 *Nuevo Gasto Neto:* ${formatMoney(netAmount, currency)}\n`;
  }
  text += `📁 *Categoría:* ${catDisplay}\n`;
  text += `📅 *Fecha:* ${tx.date}`;
  return text;
}

const PRIMARY_CREDIT_NOTE_REGEX = /(?<![a-záéíóúñ])(?:reintegro|nota de cr[eé]dito|me devolvieron|me devolvi[oó]|me pag[oó] mi parte|me pagaron mi parte)(?![a-záéíóúñ])/i;
const SOFT_CREDIT_NOTE_REGEX = /(?<![a-záéíóúñ])(?:me transfiri[oó]|me transfirieron)(?![a-záéíóúñ])/i;
const CN_STOPWORDS = new Set([
  'reintegro', 'nota', 'credito', 'devolvieron', 'devolvio', 'transfirio', 'transfieron',
  'transfirieron', 'pago', 'pagaron', 'parte', 'por', 'para', 'del', 'con', 'una', 'uno',
  'los', 'las', 'pesos', 'usd', 'ars', 'dolares', 'cuenta', 'tarjeta', 'banco', 'hacia', 'desde'
]);

export function extractCreditNoteInfo(text, dbInstance = db) {
  if (!text || typeof text !== 'string') return null;
  const clean = text.trim();

  const hasPrimary = PRIMARY_CREDIT_NOTE_REGEX.test(clean);
  const hasSoft = SOFT_CREDIT_NOTE_REGEX.test(clean);
  if (!hasPrimary && !hasSoft) return null;

  const parsedAmt = extractSpokenAmount(clean);
  if (!parsedAmt || parsedAmt.amount <= 0) return null;
  const { amount, matchedString } = parsedAmt;

  let accounts = [];
  try {
    accounts = dbInstance.prepare('SELECT id, name FROM accounts WHERE is_active = 1').all();
  } catch (_) {
    accounts = [];
  }

  const textNoAmount = clean.replace(matchedString, ' ');
  let targetAccount = null;
  const prepAccountMatch = textNoAmount.match(/(?:a|en|por|hacia)\s+([^,.;]+?)$/i);
  if (prepAccountMatch) {
    targetAccount = resolveAccountFromSnippet(prepAccountMatch[1], accounts);
  }
  if (!targetAccount) {
    targetAccount = resolveAccountFromSnippet(textNoAmount, accounts);
  }

  // Build hint words by removing trigger phrases, account name/aliases and stopwords
  let hintRaw = normalizeDiacritics(textNoAmount)
    .replace(/\b(reintegro|nota de credito|me devolvieron|me devolvio|me pagaron mi parte|me pago mi parte|me transfirieron|me transfirio)\b/g, ' ');
  if (targetAccount) {
    hintRaw = hintRaw.replace(new RegExp(escapeRegex(normalizeDiacritics(targetAccount.name)), 'g'), ' ');
    for (const [alias] of Object.entries(ACCOUNT_ALIASES)) {
      hintRaw = hintRaw.replace(new RegExp(`\\b${escapeRegex(alias)}\\b`, 'g'), ' ');
    }
  }
  const hintWords = hintRaw
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 3 && !CN_STOPWORDS.has(w));

  let matchedParent = null;
  if (hintWords.length > 0) {
    try {
      const recentExpenses = dbInstance.prepare(`
        SELECT t.id, t.description, t.amount, t.date, t.currency, t.category_id, t.subdivision_id, t.is_microexpense,
               t.account_id, t.payment_method, c.name as category_name, s.name as subdivision_name,
               COALESCE((SELECT SUM(cn.amount) FROM transactions cn WHERE cn.parent_transaction_id = t.id AND cn.is_credit_note = 1), 0) as reimbursed_amount
        FROM transactions t
        LEFT JOIN categories c ON t.category_id = c.id
        LEFT JOIN subdivisions s ON t.subdivision_id = s.id
        WHERE t.type = 'gasto' AND t.is_credit_note = 0 AND t.date >= date('now', '-30 days')
        ORDER BY t.date DESC, t.id DESC
        LIMIT 50
      `).all();

      let bestScore = 0;
      for (const exp of recentExpenses) {
        const remaining = Number(exp.amount) - Number(exp.reimbursed_amount || 0);
        if (remaining <= 0.01) continue;
        const haystack = normalizeDiacritics(`${exp.description || ''} ${exp.category_name || ''} ${exp.subdivision_name || ''}`);
        let score = 0;
        for (const w of hintWords) {
          if (haystack.includes(w)) score += 1;
        }
        if (score > 0 && remaining + 0.01 >= amount) {
          score += 0.5;
        }
        if (score > bestScore) {
          bestScore = score;
          matchedParent = exp;
        }
      }
    } catch (_) {
      matchedParent = null;
    }
  }

  let matchedCategory = null;
  if (!matchedParent && hintWords.length > 0) {
    try {
      const expenseCats = dbInstance.prepare(`SELECT id, name FROM categories WHERE type = 'gasto'`).all();
      for (const cat of expenseCats) {
        const normCat = normalizeDiacritics(cat.name);
        if (hintWords.some(w => normCat.includes(w) || w.includes(normCat))) {
          matchedCategory = cat;
          break;
        }
      }
    } catch (_) {
      matchedCategory = null;
    }
  }

  // Soft triggers (e.g. "Juan me transfirió 25000") stay regular income unless an expense or gasto category matched
  if (!hasPrimary && !matchedParent && !matchedCategory) {
    return null;
  }

  const descHint = hintWords.length > 0
    ? hintWords.map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
    : null;

  return {
    amount,
    targetAccount,
    parentTx: matchedParent,
    categoryId: matchedParent?.category_id ?? matchedCategory?.id ?? null,
    subdivisionId: matchedParent?.subdivision_id ?? null,
    isMicroexpense: matchedParent?.is_microexpense ? 1 : 0,
    currency: matchedParent?.currency || 'ARS',
    description: matchedParent
      ? `Reintegro ${matchedParent.description}`
      : (descHint ? `Reintegro ${descHint}` : 'Reintegro / Nota de crédito')
  };
}

export function findCandidateReimbursementParents(dbInstance = db, hintText = '', amount = 0, limit = 5) {
  let recentExpenses = [];
  try {
    recentExpenses = dbInstance.prepare(`
      SELECT t.id, t.description, t.amount, t.date, t.currency, t.category_id, t.subdivision_id, t.is_microexpense,
             t.account_id, t.payment_method, c.name as category_name, s.name as subdivision_name,
             COALESCE((SELECT SUM(cn.amount) FROM transactions cn WHERE cn.parent_transaction_id = t.id AND cn.is_credit_note = 1), 0) as reimbursed_amount
      FROM transactions t
      LEFT JOIN categories c ON t.category_id = c.id
      LEFT JOIN subdivisions s ON t.subdivision_id = s.id
      WHERE t.type = 'gasto' AND t.is_credit_note = 0 AND t.date >= date('now', '-30 days')
      ORDER BY t.date DESC, t.id DESC
      LIMIT 50
    `).all();
  } catch (_) {
    return { candidates: [], clearMatch: null };
  }

  const hintWords = normalizeDiacritics(hintText || '')
    .replace(/\b(reintegro|nota de credito|me devolvieron|me devolvio|me pagaron mi parte|me pago mi parte|me transfirieron|me transfirio)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !CN_STOPWORDS.has(w));

  const scored = [];
  for (const exp of recentExpenses) {
    const remaining = roundMoney(Number(exp.amount) - Number(exp.reimbursed_amount || 0), exp.currency || 'ARS');
    if (remaining <= 0.01) continue;
    const haystack = normalizeDiacritics(`${exp.description || ''} ${exp.category_name || ''} ${exp.subdivision_name || ''}`);
    let score = 0;
    for (const w of hintWords) {
      if (haystack.includes(w)) score += 1;
    }
    const coversAmount = amount > 0 ? remaining + 0.01 >= amount : true;
    if (hintWords.length > 0 && score > 0 && coversAmount) {
      score += 0.5;
    }
    scored.push({ ...exp, remaining, score, coversAmount });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.coversAmount !== b.coversAmount) return a.coversAmount ? -1 : 1;
    return 0;
  });

  const eligible = scored.filter((c) => c.coversAmount);
  const candidates = (eligible.length > 0 ? eligible : scored).slice(0, limit);

  let clearMatch = null;
  if (hintWords.length > 0 && eligible.length > 0 && eligible[0].score >= 1) {
    const top = eligible[0];
    const second = eligible[1];
    if (!second || top.score >= second.score + 0.4) {
      clearMatch = top;
    }
  }

  return { candidates, clearMatch };
}

function buildReimbursementPickerKeyboard(tempId, candidates = [], { looseLabel = '📄 Reintegro suelto (sin vincular)', cancelCallback = `rmb_pick_cancel:${tempId}` } = {}) {
  const keyboard = [];
  for (const c of candidates) {
    const desc = (c.description || 'Gasto').slice(0, 22);
    const label = `${desc} (${formatMoney(c.remaining, c.currency || 'ARS')})`;
    keyboard.push([{ text: label, callback_data: `rmb_pick:${tempId}:${c.id}` }]);
  }
  keyboard.push([{ text: looseLabel, callback_data: `rmb_pick:${tempId}:0` }]);
  keyboard.push([{ text: '❌ Cancelar', callback_data: cancelCallback }]);
  return { inline_keyboard: keyboard };
}

async function processCreditNoteFromBot({
  amount,
  parentTx = null,
  targetAccount = null,
  paymentMethodOverride = null,
  categoryId = null,
  subdivisionId = null,
  isMicroexpense = 0,
  currency = 'ARS',
  description = 'Reintegro / Nota de crédito',
  receiptUrl = null,
  dateInfo,
  token,
  chatId,
  extraHeader = '',
  extraFooter = '',
  deps = {}
}) {
  const sendMsg = deps.sendTelegramMessage || sendTelegramMessage;
  const insertTxFn = deps.insertTransaction || insertTransaction;
  const dbInstance = deps.dbInstance !== undefined ? deps.dbInstance : db;

  const effectiveCurrency = parentTx?.currency || currency || 'ARS';
  const roundedAmount = roundMoney(Number(amount), effectiveCurrency);
  if (!Number.isFinite(roundedAmount) || roundedAmount <= 0) {
    await sendMsg(token, chatId, `${extraHeader ? `${extraHeader}\n\n` : ''}⚠️ El monto del reintegro debe ser mayor a cero.`);
    return null;
  }

  if (parentTx) {
    const stats = getParentReimbursementStats(parentTx.id, dbInstance);
    if (!stats || stats.parent.type !== 'gasto' || stats.parent.is_credit_note === 1) {
      await sendMsg(token, chatId, `${extraHeader ? `${extraHeader}\n\n` : ''}⚠️ El gasto original no es válido para registrar un reintegro.`);
      return null;
    }
    if (roundedAmount > stats.remaining + 0.01) {
      await sendMsg(
        token,
        chatId,
        `${extraHeader ? `${extraHeader}\n\n` : ''}⚠️ El reintegro (*${formatMoney(roundedAmount, effectiveCurrency)}*) supera el monto restante reintegrable del gasto (*${formatMoney(stats.remaining, effectiveCurrency)}*).`
      );
      return null;
    }
  }

  const destAccount = targetAccount || (parentTx?.account_id ? dbInstance.prepare('SELECT id, name FROM accounts WHERE id = ?').get(parentTx.account_id) : null);
  const paymentMethod = destAccount?.name || paymentMethodOverride || parentTx?.payment_method || 'Sin identificar';

  const tx = insertTxFn({
    type: 'ingreso',
    is_credit_note: 1,
    parent_transaction_id: parentTx ? parentTx.id : null,
    amount: roundedAmount,
    date: dateInfo.date,
    time: dateInfo.time,
    category_id: parentTx ? (parentTx.category_id || null) : categoryId,
    subdivision_id: parentTx ? (parentTx.subdivision_id || null) : subdivisionId,
    description,
    payment_method: paymentMethod,
    account_id: destAccount?.id || null,
    is_microexpense: parentTx ? (parentTx.is_microexpense ? 1 : 0) : (isMicroexpense ? 1 : 0),
    currency: effectiveCurrency,
    receipt_url: receiptUrl
  });

  let receipt = formatCreditNoteReceipt(tx, parentTx, extraHeader, dbInstance);
  if (extraFooter) receipt += extraFooter;
  await sendMsg(token, chatId, receipt, {
    reply_markup: buildReceiptKeyboard(tx.id, false)
  });
  return tx;
}

// Build formatted accounts liquidity message
export function formatCuentasMessage(dbInstance = db, targetDate = getLocalDate()) {
  const accounts = dbInstance.prepare(`
    SELECT id, name, type
    FROM accounts
    WHERE is_active = 1
    ORDER BY name ASC
  `).all();

  if (!accounts || accounts.length === 0) {
    return 'ℹ️ *No tenés cuentas registradas todavía.*\nPodés agregarlas desde la pestaña *Cuentas* en la app web.';
  }

  const allBalances = getAllBalances(targetDate);

  const icons = {
    bank: '🏦',
    wallet: '📱',
    cash: '💵',
    broker: '📈',
    exchange: '🪙',
    crypto: '🪙',
    other: '💳'
  };

  let totalArs = 0;
  let totalUsd = 0;
  let totalUsdt = 0;

  const arsLines = [];
  const usdLines = [];
  const usdtLines = [];

  for (const acc of accounts) {
    const b = allBalances[acc.id] || { ARS: 0, USD: 0, USDT: 0 };
    const icon = icons[acc.type] || '💳';

    // ARS balance: include if non-zero, or if no USD/USDT balances
    if (b.ARS !== 0 || (b.USD === 0 && b.USDT === 0)) {
      totalArs += b.ARS;
      arsLines.push(`• ${icon} *${acc.name}:* ${formatMoney(b.ARS, 'ARS')}`);
    }

    // USD balance
    if (b.USD !== 0) {
      totalUsd += b.USD;
      usdLines.push(`• ${icon} *${acc.name}:* ${formatMoney(b.USD, 'USD')}`);
    }

    // USDT balance
    if (b.USDT !== 0) {
      totalUsdt += b.USDT;
      usdtLines.push(`• ${icon} *${acc.name}:* ${b.USDT.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 6 })} USDT`);
    }
  }

  let text = '💼 *Saldos y Disponibilidad por Cuenta*\n\n';

  if (arsLines.length > 0) {
    text += '🇦🇷 *Pesos Argentinos (ARS)*\n';
    text += arsLines.join('\n') + '\n';
    text += `👉 *Total disponible ARS:* *${formatMoney(totalArs, 'ARS')}*\n\n`;
  }

  if (usdLines.length > 0) {
    text += '🇺🇸 *Dólares (USD)*\n';
    text += usdLines.join('\n') + '\n';
    text += `👉 *Total disponible USD:* *${formatMoney(totalUsd, 'USD')}*\n\n`;
  }

  if (usdtLines.length > 0) {
    text += '🪙 *Cripto / Stablecoins (USDT)*\n';
    text += usdtLines.join('\n') + '\n';
    text += `👉 *Total disponible USDT:* *${totalUsdt.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 6 })} USDT*\n\n`;
  }

  text += `📅 _Fecha de corte: ${targetDate}_`;
  return text.trim();
}

// Build formatted savings goals summary message
export function formatObjetivosMessage(dbInstance = db, targetDate = getLocalDate()) {
  const result = getSavingsGoals({ status: 'active' }, targetDate);
  const activeGoals = result?.goals || [];

  if (activeGoals.length === 0) {
    return '🎯 *No tenés objetivos de ahorro activos en este momento.*\nPodés crear uno desde la pestaña *Objetivos* en la app web.';
  }

  let text = '🎯 *Tus Objetivos de Ahorro Activos*\n\n';

  for (const g of activeGoals) {
    const c = g.currency || 'ARS';
    const progress = g.progress_pct != null ? g.progress_pct : 0;

    let statusEmoji = '🟢';
    if (g.pacing?.pacing_status === 'behind' || g.pacing?.pacing_status === 'overdue') {
      statusEmoji = '🔴';
    } else if (g.pacing?.pacing_status === 'completed') {
      statusEmoji = '🎉';
    } else if (g.pacing?.pacing_status === 'ahead') {
      statusEmoji = '⚡';
    }

    text += `${statusEmoji} *${g.name}* (${c})\n`;
    text += `• *Ahorrado:* ${formatMoney(g.saved_total, c)} / ${formatMoney(g.target_amount, c)} (${progress}%)\n`;

    if (g.spent_total > 0) {
      text += `  _(En cuentas: ${formatMoney(g.reserved_current, c)} | Ya usado: ${formatMoney(g.spent_total, c)})_\n`;
    }

    if (g.pacing?.required_monthly_rate && g.pacing.required_monthly_rate > 0) {
      text += `• *Cuota necesaria:* ${formatMoney(g.pacing.required_monthly_rate, c)}/mes\n`;
    }

    if (g.pacing?.pacing_diagnosis) {
      text += `• *Ritmo:* _${g.pacing.pacing_diagnosis}_\n`;
    }

    text += '\n';
  }

  return text.trim();
}

// Build formatted credit cards billing cycle message
export function formatTarjetasMessage(dbInstance = db, currentMonth = new Date().toISOString().slice(0, 7), referenceDate = new Date()) {
  const cards = dbInstance.prepare(`
    SELECT * FROM credit_cards
    WHERE is_active = 1
    ORDER BY name ASC
  `).all();

  if (!cards || cards.length === 0) {
    return 'ℹ️ *No tenés tarjetas de crédito registradas.*\nPodés agregarlas desde la sección *Tarjetas* en la app web.';
  }

  const todayStr = getLocalDate(referenceDate);

  const formatShortDate = (dateStr) => {
    if (!dateStr) return '';
    const [, mm, dd] = dateStr.split('-');
    return `${dd}/${mm}`;
  };

  let text = `💳 *Estado de Tarjetas de Crédito* (${currentMonth})\n\n`;

  for (const card of cards) {
    const cycle = getCardBillingPeriod(currentMonth, card.closing_day, card.due_day);

    const diffClosing = Math.round((new Date(cycle.closingDate + 'T00:00:00Z') - new Date(todayStr + 'T00:00:00Z')) / 86400000);
    const diffDue = Math.round((new Date(cycle.dueDate + 'T00:00:00Z') - new Date(todayStr + 'T00:00:00Z')) / 86400000);

    let statusText = '';
    if (todayStr <= cycle.closingDate) {
      statusText = `🟢 Abierta (cierra en ${diffClosing} ${diffClosing === 1 ? 'día' : 'días'} - ${formatShortDate(cycle.closingDate)})`;
    } else if (todayStr <= cycle.dueDate) {
      statusText = `🟡 Cerrada (vence en ${diffDue} ${diffDue === 1 ? 'día' : 'días'} - ${formatShortDate(cycle.dueDate)})`;
    } else {
      statusText = `🔴 Vencida (venció el ${formatShortDate(cycle.dueDate)})`;
    }

    const installments = dbInstance.prepare(`
      SELECT i.installment_amount
      FROM installments i
      WHERE i.is_active = 1
        AND LOWER(TRIM(i.card_or_entity)) = LOWER(TRIM(?))
        AND i.start_month <= ?
        AND i.end_month >= ?
    `).all(card.name, currentMonth, currentMonth);

    let installmentsTotal = 0;
    for (const inst of installments) {
      installmentsTotal += Number(inst.installment_amount || 0);
    }

    const oneTimeRow = dbInstance.prepare(`
      SELECT COUNT(*) as count, COALESCE(SUM(amount), 0) as total
      FROM transactions
      WHERE type = 'gasto'
        AND LOWER(TRIM(payment_method)) = LOWER(TRIM(?))
        AND date >= ? AND date <= ?
        AND id NOT IN (SELECT transaction_id FROM installment_payments WHERE transaction_id IS NOT NULL)
        AND id NOT IN (SELECT transaction_id FROM fixed_expense_payments WHERE transaction_id IS NOT NULL)
    `).get(card.name, cycle.periodFrom, cycle.periodTo);

    const oneTimeTotal = oneTimeRow?.total || 0;
    const oneTimeCount = oneTimeRow?.count || 0;
    const statementTotal = installmentsTotal + oneTimeTotal;

    text += `💳 *${card.name}*\n`;
    text += `• Estado: ${statusText}\n`;
    text += `• Vencimiento: 📅 ${formatShortDate(cycle.dueDate)} (${diffDue >= 0 ? `en ${diffDue} ${diffDue === 1 ? 'día' : 'días'}` : 'vencido'})\n`;
    text += `• Cuotas del mes: ${formatMoney(installmentsTotal)} (${installments.length} ${installments.length === 1 ? 'cuota' : 'cuotas'})\n`;
    text += `• Consumos puntuales: ${formatMoney(oneTimeTotal)} (${oneTimeCount} ${oneTimeCount === 1 ? 'consumo' : 'consumos'})\n`;
    text += `👉 *Total a pagar/acumulado:* *${formatMoney(statementTotal)}*\n\n`;
  }

  text += `💡 _Para registrar una compra en cuotas decime por ejemplo: "Zapatillas 120 mil en 6 cuotas con ${cards[0].name}"_`;
  return text.trim();
}

// Build formatted pacing / variable expenses analysis message
export function formatPacingMessage(dbInstance = db, currentMonth = new Date().toISOString().slice(0, 7), referenceDate = new Date(), currency = 'ARS') {
  const todayStr = getLocalDate(referenceDate);
  const pacingData = calculatePacing(dbInstance, {
    month: currentMonth,
    currency,
    todayStr
  });
  return formatPacingTelegramMessage(pacingData);
}

// Build formatted ant / microexpense analysis message
export function formatHormigaMessage(dbInstance = db, currentMonth = new Date().toISOString().slice(0, 7), referenceDate = new Date()) {
  const row = dbInstance.prepare(`
    SELECT COUNT(*) as count, COALESCE(SUM(amount), 0) as total
    FROM transactions
    WHERE type = 'gasto'
      AND is_microexpense = 1
      AND strftime('%Y-%m', date) = ?
      AND COALESCE(currency, 'ARS') = 'ARS'
  `).get(currentMonth);

  const microTotal = row?.total || 0;
  const count = row?.count || 0;

  if (count === 0) {
    return `🐜 *Control de Gastos Hormiga* (${currentMonth})\n\n🎉 *¡Excelente!* No registraste ningún gasto hormiga en lo que va del mes. ¡Seguí así cuidando tus pequeños consumos!`;
  }

  const totalExpRow = dbInstance.prepare(`
    SELECT COALESCE(SUM(amount), 0) as total
    FROM transactions
    WHERE type = 'gasto'
      AND strftime('%Y-%m', date) = ?
      AND COALESCE(currency, 'ARS') = 'ARS'
  `).get(currentMonth);

  const totalExp = totalExpRow?.total || 0;
  const impactPct = totalExp > 0 ? ((microTotal / totalExp) * 100).toFixed(1) : '100';

  const todayStr = getLocalDate(referenceDate);
  const currentDay = Math.max(1, parseInt(todayStr.slice(8, 10), 10));
  const dailyAvg = microTotal / currentDay;

  const topCategories = dbInstance.prepare(`
    SELECT COALESCE(s.name, c.name, t.description) as concept,
           COUNT(*) as cnt,
           SUM(t.amount) as sum_amount
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id
    LEFT JOIN subdivisions s ON t.subdivision_id = s.id
    WHERE t.type = 'gasto'
      AND t.is_microexpense = 1
      AND strftime('%Y-%m', t.date) = ?
      AND COALESCE(t.currency, 'ARS') = 'ARS'
    GROUP BY concept
    ORDER BY sum_amount DESC
    LIMIT 3
  `).all(currentMonth);

  let text = `🐜 *Control de Gastos Hormiga* (${currentMonth})\n\n`;
  text += `💸 *Total acumulado:* *${formatMoney(microTotal)}* (${count} ${count === 1 ? 'gasto' : 'gastos'})\n`;
  text += `📊 *Impacto:* Representa el *${impactPct}%* de tus gastos del mes.\n`;
  text += `📅 *Promedio diario:* *${formatMoney(dailyAvg)}* / día\n\n`;

  if (topCategories && topCategories.length > 0) {
    text += `🔍 *Principales fugas del mes:*\n`;
    for (let i = 0; i < topCategories.length; i++) {
      const tc = topCategories[i];
      text += `${i + 1}. *${tc.concept}:* ${formatMoney(tc.sum_amount)} (${tc.cnt} ${tc.cnt === 1 ? 'vez' : 'veces'})\n`;
    }
    text += '\n';
  }

  text += `💡 _Tip: Controlar los cafés al paso, snacks y compras impulsivas es la forma más rápida de liberar liquidez para tus ahorros e inversiones._`;
  return text.trim();
}

// Query pending fixed expenses for a given month
export function getPendingFixedExpenses(dbInstance = db, currentMonth = new Date().toISOString().slice(0, 7)) {
  const fixedExpenses = dbInstance.prepare(`
    SELECT fe.id, fe.name, fe.due_day, fe.category_id, fe.subdivision_id, fe.currency
    FROM fixed_expenses fe
    WHERE fe.is_active = 1
    ORDER BY fe.due_day ASC, fe.name ASC
  `).all();

  const pending = [];
  for (const fe of fixedExpenses) {
    const version = dbInstance.prepare(`
      SELECT amount, payment_method, account_id, currency
      FROM fixed_expense_versions
      WHERE fixed_expense_id = ?
        AND effective_from <= ?
        AND (effective_to IS NULL OR effective_to >= ?)
      ORDER BY effective_from DESC
      LIMIT 1
    `).get(fe.id, currentMonth, currentMonth);

    if (!version || Number(version.amount) <= 0) continue;

    const payment = dbInstance.prepare(`
      SELECT status FROM fixed_expense_payments
      WHERE fixed_expense_id = ? AND month = ?
    `).get(fe.id, currentMonth);

    if (payment && payment.status === 'paid') continue;

    pending.push({
      id: fe.id,
      name: fe.name,
      due_day: fe.due_day,
      category_id: fe.category_id,
      subdivision_id: fe.subdivision_id,
      amount: Number(version.amount),
      currency: version.currency || fe.currency || 'ARS',
      payment_method: version.payment_method || 'Mercado Pago',
      account_id: version.account_id || null
    });
  }

  return pending;
}

// Build fixed expenses list and interactive inline keyboard
export function buildFixedExpensesListMessage(pendingList, currentMonth) {
  if (!pendingList || pendingList.length === 0) {
    return {
      text: `🎉 *¡Felicitaciones!* Todos tus gastos fijos de este mes (${currentMonth}) están al día.`,
      reply_markup: null
    };
  }

  let text = `📌 *Gastos Fijos Pendientes* (${currentMonth})\n\n`;
  for (const item of pendingList) {
    text += `• *${item.name}:* ${formatMoney(item.amount, item.currency)} | Vence día ${item.due_day} | Medio: ${item.payment_method}\n`;
  }
  text += `\n_Tocá en un gasto para registrar su pago en 2 pasos:_`;

  if (pendingList.length === 1) {
    const item = pendingList[0];
    return {
      text: `${text}\n\n¿Cómo querés registrar el pago de *${item.name}* (${formatMoney(item.amount, item.currency)})?`,
      reply_markup: {
        inline_keyboard: [
          [{ text: `✅ Pagar con ${item.payment_method}`, callback_data: `fe_exec:${item.id}:${currentMonth}:default` }],
          [{ text: '🔄 Otro medio de pago', callback_data: `fe_menu:${item.id}:${currentMonth}` }]
        ]
      }
    };
  }

  const keyboard = [];
  for (const item of pendingList) {
    keyboard.push([
      { text: `💳 Pagar ${item.name} (${formatMoney(item.amount, item.currency)})`, callback_data: `fe_pay:${item.id}:${currentMonth}` }
    ]);
  }

  return {
    text,
    reply_markup: { inline_keyboard: keyboard }
  };
}

// Check if a document is a supported receipt (PDF or image)
export function isReceiptDocument(doc) {
  if (!doc) return false;
  const mime = (doc.mime_type || '').toLowerCase();
  const name = (doc.file_name || '').toLowerCase();
  const isPdf = mime === 'application/pdf' || name.endsWith('.pdf');
  const isImage = mime.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(name);
  return isPdf || isImage;
}

function buildAiProviderFooter(aiResult) {
  if (!aiResult) return '';
  if (aiResult.fallback_used) {
    const providerLabel = aiResult.provider_used === 'gemini' ? 'Gemini API' : 'LM Studio';
    return `\n\n_ℹ️ Respaldo automático: ${providerLabel}${aiResult.model_used ? ` (${aiResult.model_used})` : ''}_`;
  }
  if (aiResult.provider_used === 'lmstudio' && aiResult.model_used) {
    return `\n\n_🖥️ Procesado localmente con ${aiResult.model_used}_`;
  }
  return '';
}

const IMAGE_TRANSFER_VERB_REGEX = /(?<![a-záéíóúñ])(?:transfer[ií]|transfer[eé]|transferir|transferencia|pas[eé]|pasar|mov[eé]|mov[ií]|mover|mand[eé]|mandar)(?![a-záéíóúñ])/i;
const IMAGE_TRANSFER_INFLOW_REGEX = /(?<![a-záéíóúñ])(?:recibid[ao]|me\s+(?:transfirieron|transfiri[oó]|pasaron|pas[oó]|enviaron|envi[oó]|mandaron|mand[oó])|nos\s+(?:transfirieron|pasaron|mandaron))(?![a-záéíóúñ])/i;

export async function processTelegramReceiptFile({
  token,
  chatId,
  fileId,
  ext,
  effectiveMime,
  messageDateInfo,
  fallbackDescription,
  errorLabel,
  caption = '',
  deps = {}
}) {
  const sendMsg = deps.sendTelegramMessage || sendTelegramMessage;
  const callTg = deps.callTelegram || callTelegram;
  const fetchFn = deps.fetchImpl || fetch;
  const parseFn = deps.parseReceiptWithGemini || parseReceiptWithGemini;
  const insertTxFn = deps.insertTransaction || insertTransaction;
  const insertTfFn = deps.insertTransfer || insertTransfer;
  const dbForResolution = deps.dbInstance !== undefined ? deps.dbInstance : db;

  await sendMsg(token, chatId, '🔍 _Analizando comprobante con IA, aguarda un momento..._');
  try {
    const fileRes = await callTg(token, 'getFile', { file_id: fileId });

    if (!fileRes.ok || !fileRes.result?.file_path) {
      throw new Error('No se pudo descargar el archivo desde Telegram.');
    }

    const fileUrl = `https://api.telegram.org/file/bot${token}/${fileRes.result.file_path}`;
    const fileFetch = await fetchFn(fileUrl);
    const arrayBuffer = await fileFetch.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }
    const filename = `comprobante-tg-${Date.now()}${ext}`;
    const filePath = path.join(uploadsDir, filename);
    fs.writeFileSync(filePath, buffer);
    const receiptUrl = `/uploads/${filename}`;

    const aiResult = await parseFn({
      imageBuffer: buffer,
      mimeType: effectiveMime
    });

    if (!aiResult || !aiResult.success || !aiResult.extracted) {
      throw new Error(aiResult?.message || aiResult?.error || 'No se pudo interpretar el comprobante con IA.');
    }

    const extracted = aiResult.extracted;
    const extractedAmount = Number(extracted.amount);
    if (!Number.isFinite(extractedAmount) || extractedAmount <= 0) {
      throw new Error('La IA no detectó un importe válido mayor a cero en el comprobante.');
    }

    const extractedCurrency = extracted.currency === 'USD' ? 'USD' : 'ARS';
    const effectiveDate = extracted.date || messageDateInfo.date;
    const effectiveTime = extracted.time || messageDateInfo.time;
    const providerFooter = buildAiProviderFooter(aiResult);
    const cleanCaption = String(caption || '').trim();

    let activeAccounts = [];
    try {
      activeAccounts = dbForResolution.prepare('SELECT id, name FROM accounts WHERE is_active = 1 ORDER BY id ASC').all();
    } catch (_) {
      activeAccounts = [];
    }

    let paymentIdentified = Boolean(extracted.payment_method_identified && extracted.payment_method);
    let resolvedPaymentMethod = paymentIdentified ? extracted.payment_method : null;
    let resolvedAccountId = paymentIdentified ? (extracted.account_id || null) : null;
    const rawDetectedPayment = extracted.raw_payment_method || (extracted.payment_method ? String(extracted.payment_method).trim() : null);

    if (!paymentIdentified && extracted.payment_method) {
      const checked = resolveKnownPaymentMethod(extracted.payment_method, dbForResolution);
      if (checked.identified && checked.payment_method) {
        paymentIdentified = true;
        resolvedPaymentMethod = checked.payment_method;
        resolvedAccountId = checked.account_id;
      }
    }

    const captionAccount = cleanCaption ? resolveAccountFromSnippet(cleanCaption, activeAccounts) : null;

    // Path A: User previously clicked "↩️ Reintegro" on an expense and replied with an image/PDF
    const pendingRmb = deps.pendingReimbursement !== undefined
      ? deps.pendingReimbursement
      : pendingReimbursementByChat.get(String(chatId));
    if (pendingRmb) {
      pendingReimbursementByChat.delete(String(chatId));
      if (Date.now() <= (pendingRmb.expiresAt || Date.now() + 60000)) {
        const stats = getParentReimbursementStats(pendingRmb.parentTxId, dbForResolution);
        if (!stats || stats.parent.type !== 'gasto' || stats.parent.is_credit_note === 1) {
          await sendMsg(token, chatId, '⚠️ El gasto original ya no existe o no es válido para reintegro.');
          return;
        }
        const destAccount = captionAccount || (resolvedAccountId ? activeAccounts.find((a) => a.id === resolvedAccountId) || { id: resolvedAccountId, name: resolvedPaymentMethod } : null);
        await processCreditNoteFromBot({
          amount: extractedAmount,
          parentTx: stats.parent,
          targetAccount: destAccount,
          description: `Reintegro ${stats.parent.description}`,
          receiptUrl,
          dateInfo: { date: effectiveDate, time: effectiveTime },
          token,
          chatId,
          extraFooter: providerFooter,
          deps: { sendTelegramMessage: sendMsg, insertTransaction: insertTxFn, dbInstance: dbForResolution }
        });
        return;
      }
    }

    // Path B: Internal transfer (explicit transfer caption OR AI identified two distinct user accounts)
    const hasTransferCaption = Boolean(
      cleanCaption &&
      IMAGE_TRANSFER_VERB_REGEX.test(cleanCaption) &&
      !IMAGE_TRANSFER_INFLOW_REGEX.test(cleanCaption)
    );
    const captionTransfer = hasTransferCaption
      ? extractTransferInfo(`${cleanCaption} ${extractedAmount}`, activeAccounts)
      : null;
    const isAiTransfer = Boolean(
      extracted.is_internal_transfer &&
      extracted.source_account_id &&
      extracted.target_account_id &&
      extracted.source_account_id !== extracted.target_account_id
    );

    if (hasTransferCaption || isAiTransfer) {
      if (captionTransfer?.status === 'same_account') {
        await handleTransferFlow(
          { status: 'same_account' },
          token,
          chatId,
          { date: effectiveDate, time: effectiveTime },
          '',
          { sendTelegramMessage: sendMsg, insertTransfer: insertTfFn, dbInstance: dbForResolution }
        );
        return;
      }

      const findAcc = (id, nameFallback) =>
        activeAccounts.find((a) => a.id === id) || (id ? { id, name: nameFallback || 'Cuenta' } : null);

      const srcAcc = captionTransfer?.sourceAccount ||
        findAcc(extracted.source_account_id, extracted.source_account_name) ||
        (extracted.type !== 'ingreso' && resolvedAccountId ? findAcc(resolvedAccountId, resolvedPaymentMethod) : null);
      const dstAcc = captionTransfer?.targetAccount ||
        findAcc(extracted.target_account_id, extracted.target_account_name) ||
        (extracted.type === 'ingreso' && resolvedAccountId ? findAcc(resolvedAccountId, resolvedPaymentMethod) : null);

      let tfStatus = 'missing_both';
      if (srcAcc && dstAcc) {
        tfStatus = srcAcc.id === dstAcc.id ? 'same_account' : 'complete';
      } else if (srcAcc) {
        tfStatus = 'missing_target';
      } else if (dstAcc) {
        tfStatus = 'missing_source';
      }

      await handleTransferFlow(
        {
          status: tfStatus,
          amount: extractedAmount,
          currency: extractedCurrency,
          sourceAccount: srcAcc,
          targetAccount: dstAcc,
          notes: cleanCaption || extracted.description || null,
          extraFooter: providerFooter
        },
        token,
        chatId,
        { date: effectiveDate, time: effectiveTime },
        '',
        { sendTelegramMessage: sendMsg, insertTransfer: insertTfFn, dbInstance: dbForResolution }
      );
      return;
    }

    // Path C: Photo + caption with reimbursement / credit note intent
    const hasReimbursementCaption = Boolean(
      cleanCaption && (PRIMARY_CREDIT_NOTE_REGEX.test(cleanCaption) || SOFT_CREDIT_NOTE_REGEX.test(cleanCaption))
    );
    if (hasReimbursementCaption) {
      const destAccount = captionAccount || (resolvedAccountId ? activeAccounts.find((a) => a.id === resolvedAccountId) || { id: resolvedAccountId, name: resolvedPaymentMethod } : null);
      const { candidates, clearMatch } = findCandidateReimbursementParents(
        dbForResolution,
        `${cleanCaption} ${extracted.description || ''}`,
        extractedAmount
      );

      if (clearMatch) {
        await processCreditNoteFromBot({
          amount: extractedAmount,
          parentTx: clearMatch,
          targetAccount: destAccount,
          description: `Reintegro ${clearMatch.description}`,
          receiptUrl,
          dateInfo: { date: effectiveDate, time: effectiveTime },
          token,
          chatId,
          extraFooter: providerFooter,
          deps: { sendTelegramMessage: sendMsg, insertTransaction: insertTxFn, dbInstance: dbForResolution }
        });
        return;
      }

      // Ambiguous or no clear match: prompt user with recent expenses OR loose reimbursement option
      const tempId = `pr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      pendingImageReimbursements.set(tempId, {
        amount: extractedAmount,
        currency: extractedCurrency,
        date: effectiveDate,
        time: effectiveTime,
        description: extracted.description ? `Reintegro ${extracted.description}` : (cleanCaption || 'Reintegro / Nota de crédito'),
        targetAccountId: destAccount?.id || null,
        paymentMethod: destAccount?.name || resolvedPaymentMethod || 'Sin identificar',
        categoryId: extracted.category_id || null,
        subdivisionId: extracted.subdivision_id || null,
        isMicroexpense: extracted.is_microexpense ? 1 : 0,
        receiptUrl,
        extraFooter: providerFooter,
        convertFromTxId: null,
        createdAt: Date.now()
      });
      for (const [k, v] of pendingImageReimbursements.entries()) {
        if (Date.now() - v.createdAt > 15 * 60 * 1000) {
          pendingImageReimbursements.delete(k);
        }
      }

      const headerLine = candidates.length > 0
        ? '↩️ *¿A qué gasto querés asociar este reintegro?*'
        : '↩️ *No encontré un gasto reciente exacto.*';
      const promptText = `${headerLine}\n\n💵 *Monto detectado:* +${formatMoney(extractedAmount, extractedCurrency)}${destAccount ? `\n💳 *Cuenta:* ${destAccount.name}` : ''}\n\n_Elegí el gasto original abajo o registralo como reintegro suelto:_`;

      await sendMsg(token, chatId, promptText, {
        reply_markup: buildReimbursementPickerKeyboard(tempId, candidates)
      });
      return;
    }

    // Path D: Standard receipt (gasto or ingreso)
    const finalPaymentMethod = paymentIdentified
      ? resolvedPaymentMethod
      : (captionAccount ? captionAccount.name : 'Sin identificar');
    const finalAccountId = paymentIdentified
      ? (resolvedAccountId || undefined)
      : (captionAccount ? captionAccount.id : undefined);
    const effectivePaymentIdentified = paymentIdentified || Boolean(captionAccount);

    const tx = insertTxFn({
      type: extracted.type || 'gasto',
      amount: extractedAmount,
      currency: extractedCurrency,
      date: effectiveDate,
      time: effectiveTime,
      description: extracted.description || fallbackDescription,
      payment_method: finalPaymentMethod,
      account_id: finalAccountId,
      category_id: extracted.category_id || null,
      subdivision_id: extracted.subdivision_id || null,
      is_microexpense: extracted.is_microexpense ? 1 : 0,
      receipt_url: receiptUrl
    });

    let extraNote = '';
    if (!effectivePaymentIdentified) {
      const rawHint = rawDetectedPayment ? ` (el comprobante decía "${rawDetectedPayment}")` : '';
      extraNote = `⚠️ _No pude identificar una tarjeta o medio de pago registrado${rawHint}. Tocá el botón correcto abajo para asignarlo:_`;
    }

    let successMsg = formatTransactionReceipt(tx, extraNote);
    successMsg += providerFooter;

    const isExpense = tx.type === 'gasto' && !tx.is_credit_note;
    const isIncome = tx.type === 'ingreso' && !tx.is_credit_note;
    const replyMarkup = !effectivePaymentIdentified
      ? buildPaymentMethodSelectorKeyboard(tx.id, { showReceiptActions: true, dbInstance: dbForResolution })
      : buildReceiptKeyboard(tx.id, isExpense, {
        showTransferAction: !tx.is_credit_note,
        showLinkToExpenseAction: isIncome
      });

    await sendMsg(token, chatId, successMsg, {
      reply_markup: replyMarkup
    });
  } catch (err) {
    console.error(`Error procesando ${errorLabel} de Telegram:`, err);
    await sendMsg(token, chatId, `⚠️ *No se pudo procesar ${errorLabel}:* ${err.message}`);
  }
}

// Process a single Telegram update message
export async function handleTelegramMessage(message, token, authorizedChatId) {
  const chatId = String(message.chat?.id || message.from?.id || '');
  const text = (message.text || message.caption || '').trim();
  const messageDateInfo = parseTelegramTimestamp(message.date);

  // Security whitelist check
  if (authorizedChatId && chatId !== authorizedChatId) {
    await sendTelegramMessage(
      token,
      chatId,
      `⛔ *Acceso no autorizado*\n\nTu ID de Telegram es \`${chatId}\`.\nPara vincular este bot con tu FinanzasApp, copia este ID y pegalo en la seccion de *Configuracion* de la app web.`
    );
    return;
  }

  // Handle commands
  if (text.startsWith('/start') || text.startsWith('/ayuda') || text.startsWith('/help')) {
    const welcomeText = `👋 *¡Hola! Soy tu asistente de FinanzasApp.*

Podes registrar gastos, compras en cuotas, ingresos o transferencias entre cuentas al instante desde tu celular:

💬 *Ejemplos de texto:*
• \`Coto 35000 debito\`
• \`Zapatillas 120 mil en 6 cuotas con Visa\`
• \`Transferí 50 mil de Ualá a Supervielle\` _(transferencia propia)_
• \`Almuerzo 8500 comida\`
• \`+ 150000 cobro freelance\` o \`Maria Feria me pagó 10000 efectivo\` _(ingreso)_

🎙️ *Notas de voz:*
Mandame un audio diciendo tu gasto, ingreso, compra o transferencia (ej: _"Pasé 20 lucas de Mercado Pago a Galicia"_, _"Cargué 8 mil en la YPF con Ualá"_) y lo proceso con Whisper.

📸 *Comprobantes y Tickets:*
Enviame una foto de un ticket, captura de pantalla o documento PDF y lo extraigo con IA.

📊 *Consultas rápidas:*
• /cuentas - Saldos y disponibilidad por cuenta y moneda
• /objetivos - Estado, ritmo y avance de objetivos de ahorro
• /tarjetas - Estado de tarjetas de crédito, cierres y consumos
• /ritmo - Control y proyección de ritmo de gastos variables
• /hormiga - Control de microgastos y fugas de dinero del mes
• /fijos - Ver y pagar gastos fijos pendientes con 2 toques
• /resumen - Ver ingresos, gastos y balance de este mes
• /movimientos - Ver los últimos 10 movimientos registrados
• /deshacer - Cancelar el último movimiento, cuota o transferencia
• /ayuda - Mostrar este mensaje de asistencia`;

    await sendTelegramMessage(token, chatId, welcomeText);
    return;
  }

  // Handle /cuentas or /saldos command
  if (text.startsWith('/cuentas') || text.startsWith('/saldos')) {
    const msg = formatCuentasMessage(db);
    await sendTelegramMessage(token, chatId, msg);
    return;
  }

  // Handle /objetivos or /metas command
  if (text.startsWith('/objetivos') || text.startsWith('/metas')) {
    const msg = formatObjetivosMessage(db);
    await sendTelegramMessage(token, chatId, msg);
    return;
  }

  // Handle /tarjetas command
  if (text.startsWith('/tarjetas')) {
    const msg = formatTarjetasMessage(db);
    await sendTelegramMessage(token, chatId, msg);
    return;
  }

  // Handle /ritmo or /pacing command
  if (text.startsWith('/ritmo') || text.startsWith('/pacing')) {
    const parts = text.trim().split(/\s+/);
    let targetMonth = new Date().toISOString().slice(0, 7);
    let targetCurrency = 'ARS';

    for (let i = 1; i < parts.length; i++) {
      const p = parts[i].trim().toUpperCase();
      if (/^\d{4}-(0[1-9]|1[0-2])$/.test(p)) {
        targetMonth = p;
      } else if (p === 'ARS' || p === 'USD') {
        targetCurrency = p;
      }
    }

    const msg = formatPacingMessage(db, targetMonth, new Date(), targetCurrency);
    await sendTelegramMessage(token, chatId, msg);
    return;
  }

  // Handle /hormiga or /microgastos command
  if (text.startsWith('/hormiga') || text.startsWith('/microgastos')) {
    const msg = formatHormigaMessage(db);
    await sendTelegramMessage(token, chatId, msg);
    return;
  }

  // Handle /fijos or /gastosfijos command
  if (text.startsWith('/fijos') || text.startsWith('/gastosfijos')) {
    const currentMonth = new Date().toISOString().slice(0, 7);
    const pending = getPendingFixedExpenses(db, currentMonth);
    const { text: msgText, reply_markup } = buildFixedExpensesListMessage(pending, currentMonth);
    await sendTelegramMessage(token, chatId, msgText, reply_markup ? { reply_markup } : {});
    return;
  }

  if (text.startsWith('/resumen') || text.startsWith('/balance')) {
    const currentMonth = new Date().toISOString().slice(0, 7);
    const incRowArs = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso' AND strftime('%Y-%m', date) = ? AND COALESCE(currency, 'ARS') = 'ARS'").get(currentMonth);
    const expRowArs = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'gasto' AND strftime('%Y-%m', date) = ? AND COALESCE(currency, 'ARS') = 'ARS'").get(currentMonth);
    const countRowArs = db.prepare("SELECT COUNT(*) as count FROM transactions WHERE strftime('%Y-%m', date) = ? AND COALESCE(currency, 'ARS') = 'ARS'").get(currentMonth);

    const incArs = incRowArs?.total || 0;
    const expArs = expRowArs?.total || 0;
    const balanceArs = incArs - expArs;

    let summaryText = `📊 *Resumen de ${currentMonth}*

🟢 *Ingresos:* ${formatMoney(incArs, 'ARS')}
🔴 *Gastos:* ${formatMoney(expArs, 'ARS')}
⚖️ *Balance Neto:* ${balanceArs >= 0 ? '🟢 ' : '🔴 '}${formatMoney(balanceArs, 'ARS')}

📝 *Movimientos registrados:* ${countRowArs?.count || 0}`;

    // USD summary block if USD movements exist
    const incRowUsd = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso' AND strftime('%Y-%m', date) = ? AND currency = 'USD'").get(currentMonth);
    const expRowUsd = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'gasto' AND strftime('%Y-%m', date) = ? AND currency = 'USD'").get(currentMonth);
    const countRowUsd = db.prepare("SELECT COUNT(*) as count FROM transactions WHERE strftime('%Y-%m', date) = ? AND currency = 'USD'").get(currentMonth);

    const incUsd = incRowUsd?.total || 0;
    const expUsd = expRowUsd?.total || 0;
    const countUsd = countRowUsd?.count || 0;

    if (countUsd > 0 || incUsd > 0 || expUsd > 0) {
      const balanceUsd = incUsd - expUsd;
      summaryText += `\n\n💵 *Movimientos en USD:*
🟢 *Ingresos:* ${formatMoney(incUsd, 'USD')}
🔴 *Gastos:* ${formatMoney(expUsd, 'USD')}
⚖️ *Balance Neto:* ${balanceUsd >= 0 ? '🟢 ' : '🔴 '}${formatMoney(balanceUsd, 'USD')}
📝 *Movimientos:* ${countUsd}`;
    }

    await sendTelegramMessage(token, chatId, summaryText);
    return;
  }

  // Handle /movimientos or /ultimos command
  if (text.startsWith('/movimientos') || text.startsWith('/ultimos') || text.startsWith('/historial')) {
    const rows = db.prepare(`
      SELECT t.id, t.date, t.description, t.amount, t.type, t.payment_method, t.currency,
             c.name as category_name, s.name as subdivision_name
      FROM transactions t
      LEFT JOIN categories c ON t.category_id = c.id
      LEFT JOIN subdivisions s ON t.subdivision_id = s.id
      ORDER BY t.date DESC, t.id DESC
      LIMIT 10
    `).all();

    if (!rows || rows.length === 0) {
      await sendTelegramMessage(token, chatId, 'ℹ️ *No hay movimientos registrados todavía.*');
      return;
    }

    let msg = `📋 *Últimos ${rows.length} movimientos:*\n\n`;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const isInc = r.type === 'ingreso';
      const icon = isInc ? '🟢' : '🔴';
      const sign = isInc ? '+' : '-';
      const cat = r.category_name
        ? (r.subdivision_name ? `${r.category_name} ➔ ${r.subdivision_name}` : r.category_name)
        : 'Sin categoría';

      msg += `${i + 1}. ${icon} *${sign}${formatMoney(r.amount, r.currency || 'ARS')}* | ${r.description}\n`;
      msg += `   └ _${cat}_ • ${r.payment_method || 'General'} • \`${r.date}\`\n\n`;
    }

    await sendTelegramMessage(token, chatId, msg.trim());
    return;
  }

  // Handle /deshacer or /cancelar command
  if (text.startsWith('/deshacer') || text.startsWith('/cancelar')) {
    const lastTx = db.prepare('SELECT id, description, amount, type, created_at FROM transactions ORDER BY id DESC LIMIT 1').get();
    const lastInst = db.prepare('SELECT id, description, total_amount, installment_amount, total_installments, created_at FROM installments ORDER BY id DESC LIMIT 1').get();
    let lastTransfer = null;
    try {
      lastTransfer = db.prepare(`
        SELECT t.id, t.created_at, t.amount_debited, s.name AS source_account_name, d.name AS target_account_name
        FROM account_transfers t
        JOIN accounts s ON s.id = t.source_account_id
        JOIN accounts d ON d.id = t.target_account_id
        ORDER BY t.id DESC LIMIT 1
      `).get();
    } catch (_) {}

    if (!lastTx && !lastInst && !lastTransfer) {
      await sendTelegramMessage(token, chatId, 'ℹ️ *No hay registros recientes para deshacer.*');
      return;
    }

    const txTime = parseCreatedAtMs(lastTx?.created_at);
    const instTime = parseCreatedAtMs(lastInst?.created_at);
    const tfTime = parseCreatedAtMs(lastTransfer?.created_at);

    // Check if the transfer was registered most recently
    if (lastTransfer && tfTime >= txTime && tfTime >= instTime) {
      if (!canUndoTransfer(lastTransfer)) {
        await sendTelegramMessage(
          token,
          chatId,
          '⏱️ *No se puede deshacer:* solo podés cancelar transferencias registradas en la última hora.'
        );
        return;
      }

      const deleted = deleteTransferById(lastTransfer.id);
      if (deleted) {
        await sendTelegramMessage(
          token,
          chatId,
          `🗑️ *Se deshizo la última transferencia:*\n~${deleted.source_account_name} ➔ ${deleted.target_account_name} (${formatMoney(deleted.amount_debited)})~`
        );
      } else {
        await sendTelegramMessage(token, chatId, '⚠️ *No se pudo deshacer la última transferencia.*');
      }
      return;
    }

    // Check if the installment plan was registered more recently
    if (lastInst && instTime >= txTime) {
      if (!canUndoInstallment(lastInst)) {
        await sendTelegramMessage(
          token,
          chatId,
          '⏱️ *No se puede deshacer:* solo podés cancelar planes registrados en la última hora.'
        );
        return;
      }

      const deleted = deleteInstallmentById(lastInst.id);
      if (deleted) {
        await sendTelegramMessage(
          token,
          chatId,
          `🗑️ *Se deshizo el último plan de cuotas:*\n~${deleted.description} (${deleted.total_installments} cuotas de ${formatMoney(deleted.installment_amount)})~`
        );
      } else {
        await sendTelegramMessage(token, chatId, '⚠️ *No se pudo deshacer el último plan de cuotas.*');
      }
      return;
    }

    if (lastTx) {
      if (!canUndoTransaction(lastTx)) {
        await sendTelegramMessage(
          token,
          chatId,
          '⏱️ *No se puede deshacer:* solo podés cancelar movimientos registrados en la última hora.'
        );
        return;
      }

      const deleted = deleteTransactionById(lastTx.id);
      if (deleted) {
        await sendTelegramMessage(
          token,
          chatId,
          `🗑️ *Se deshizo el último movimiento:*\n~${deleted.description} (${formatMoney(deleted.amount)})~`
        );
      } else {
        await sendTelegramMessage(token, chatId, '⚠️ *No se pudo deshacer el último movimiento.*');
      }
      return;
    }
  }

  // Handle Photos / Receipts
  if (Array.isArray(message.photo) && message.photo.length > 0) {
    const bestPhoto = message.photo[message.photo.length - 1];
    await processTelegramReceiptFile({
      token,
      chatId,
      fileId: bestPhoto.file_id,
      ext: '.jpg',
      effectiveMime: 'image/jpeg',
      messageDateInfo,
      fallbackDescription: message.caption || 'Comprobante Telegram',
      caption: (message.caption || '').trim(),
      errorLabel: 'la imagen'
    });
    return;
  }

  // Handle Documents (PDF / Receipts sent as uncompressed files)
  if (message.document) {
    const doc = message.document;
    if (isReceiptDocument(doc)) {
      const docMime = (doc.mime_type || '').toLowerCase();
      const docName = (doc.file_name || '').toLowerCase();
      const isPdf = docMime === 'application/pdf' || docName.endsWith('.pdf');
      const ext = isPdf ? '.pdf' : (path.extname(doc.file_name || '') || '.jpg');
      const effectiveMime = isPdf ? 'application/pdf' : (docMime || 'image/jpeg');
      const fallbackDesc = doc.file_name ? `Comprobante ${doc.file_name}` : 'Comprobante Telegram';

      await processTelegramReceiptFile({
        token,
        chatId,
        fileId: doc.file_id,
        ext,
        effectiveMime,
        messageDateInfo,
        fallbackDescription: message.caption || fallbackDesc,
        caption: (message.caption || '').trim(),
        errorLabel: 'el comprobante'
      });
      return;
    } else {
      await sendTelegramMessage(
        token,
        chatId,
        '⚠️ *Formato de archivo no soportado.*\n\nPodés enviar fotos (JPG, PNG) o documentos en formato PDF de tus comprobantes.'
      );
      return;
    }
  }

  // Handle Voice / Audio Notes with Whisper
  const audioObj = message.voice || message.audio;
  if (audioObj && audioObj.file_id) {
    await sendTelegramMessage(token, chatId, '🎙️ _Escuchando nota de voz y transcribiendo con Whisper..._');
    try {
      const fileRes = await callTelegram(token, 'getFile', { file_id: audioObj.file_id });
      if (!fileRes.ok || !fileRes.result?.file_path) {
        throw new Error('No se pudo descargar la nota de voz desde Telegram.');
      }

      const fileUrl = `https://api.telegram.org/file/bot${token}/${fileRes.result.file_path}`;
      const audioFetch = await fetch(fileUrl);
      const arrayBuffer = await audioFetch.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);

      if (!fs.existsSync(uploadsDir)) {
        fs.mkdirSync(uploadsDir, { recursive: true });
      }
      const ext = path.extname(fileRes.result.file_path) || '.ogg';
      const tempAudioName = `audio-tg-${Date.now()}${ext}`;
      const tempAudioPath = path.join(uploadsDir, tempAudioName);
      fs.writeFileSync(tempAudioPath, buffer);

      let transcriptionResult;
      try {
        transcriptionResult = await transcribeAudio(tempAudioPath, { language: 'es' });
      } finally {
        try {
          if (fs.existsSync(tempAudioPath)) fs.unlinkSync(tempAudioPath);
        } catch (_) {}
      }

      const rawTranscript = transcriptionResult?.text ? transcriptionResult.text.trim() : '';
      if (!rawTranscript) {
        await sendTelegramMessage(token, chatId, '⚠️ *No pude detectar voz ni palabras comprensibles en el audio.*');
        return;
      }

      const modeNote = transcriptionResult.modeUsed === 'gpu' ? '⚡ GPU' : '💻 CPU';
      const extraHeader = `🎙️ *Audio:* _"${rawTranscript}"_ (${modeNote})`;

      // 1. Check if the voice note is an installment purchase
      const instInfoAudio = extractInstallmentInfo(rawTranscript);
      if (instInfoAudio) {
        await handleInstallmentFlow(instInfoAudio, token, chatId, extraHeader);
        return;
      }

      // 2. Check if the voice note is an internal transfer
      const tfInfoAudio = extractTransferInfo(rawTranscript);
      if (tfInfoAudio) {
        await handleTransferFlow(tfInfoAudio, token, chatId, messageDateInfo, extraHeader);
        return;
      }

      // 2b. Check if the voice note is a credit note / reimbursement
      const cnInfoAudio = extractCreditNoteInfo(rawTranscript);
      if (cnInfoAudio) {
        await processCreditNoteFromBot({
          ...cnInfoAudio,
          dateInfo: messageDateInfo,
          token,
          chatId,
          extraHeader
        });
        return;
      }

      // 3. Otherwise process as standard transaction
      const parsed = parseTextMessage(rawTranscript);
      if (!parsed) {
        await sendTelegramMessage(
          token,
          chatId,
          `🎙️ *Audio transcripto:* _"${rawTranscript}"_\n\n❓ *No pude entender el monto.* Por favor volvé a mandarlo indicando el monto (ej. *"Coto 35000 débito"* o *"Zapatillas 120 mil en 6 cuotas"*).`
        );
        return;
      }

      const tx = insertTransaction({
        ...parsed,
        date: parsed.date || messageDateInfo.date,
        time: parsed.time || messageDateInfo.time
      });
      const reply = formatTransactionReceipt(tx, extraHeader);

      await sendTelegramMessage(token, chatId, reply, {
        reply_markup: buildReceiptKeyboard(tx.id, tx.type === 'gasto' && !tx.is_credit_note)
      });
      return;
    } catch (err) {
      console.error('[TelegramBot] Error procesando audio:', err);
      await sendTelegramMessage(token, chatId, `⚠️ *Error procesando nota de voz:* ${err.message}`);
      return;
    }
  }

  // Handle regular text message
  if (text) {
    // 0. Check if user is responding to a pending reimbursement prompt
    const pendingRmb = pendingReimbursementByChat.get(String(chatId));
    if (pendingRmb) {
      pendingReimbursementByChat.delete(String(chatId));
      if (Date.now() <= pendingRmb.expiresAt) {
        const stats = getParentReimbursementStats(pendingRmb.parentTxId);
        if (!stats || stats.parent.type !== 'gasto' || stats.parent.is_credit_note === 1) {
          await sendTelegramMessage(token, chatId, '⚠️ El gasto original ya no existe o no es válido para reintegro.');
          return;
        }
        const trimmed = text.trim();
        let amount = null;
        if (/\b(todo|total|completo|100%)\b/i.test(trimmed)) {
          amount = stats.remaining;
        } else {
          const parsedAmt = extractSpokenAmount(trimmed);
          if (parsedAmt && parsedAmt.amount > 0) {
            amount = parsedAmt.amount;
          }
        }
        if (!amount || amount <= 0) {
          await sendTelegramMessage(
            token,
            chatId,
            '❓ No pude entender el monto del reintegro. Tocá *↩️ Reintegro* nuevamente e indicá monto y cuenta (ej. `15000 Uala`).'
          );
          return;
        }
        const accounts = db.prepare('SELECT id, name FROM accounts WHERE is_active = 1').all();
        const destAcc = resolveAccountFromSnippet(trimmed, accounts);
        await processCreditNoteFromBot({
          amount,
          parentTx: stats.parent,
          targetAccount: destAcc,
          description: `Reintegro ${stats.parent.description}`,
          dateInfo: messageDateInfo,
          token,
          chatId
        });
        return;
      }
    }

    // 0b. Check if user is responding to an explicit "new card" prompt for an installment
    const pendingCard = pendingCardInputs.get(String(chatId));
    if (pendingCard) {
      pendingCardInputs.delete(String(chatId));
      if (Date.now() <= pendingCard.expiresAt) {
        const newCardName = text.trim();
        const inst = getInstallmentById(pendingCard.instId);
        if (inst && newCardName) {
          const dates = calculateInstallmentDates(newCardName, inst.total_installments, new Date(inst.created_at || Date.now()));
          const obligations = getOrCreateObligationsCategory(db, newCardName);

          db.prepare(`
            UPDATE installments
            SET card_or_entity = ?, start_month = ?, end_month = ?, due_day = ?, category_id = ?, subdivision_id = ?
            WHERE id = ?
          `).run(newCardName, dates.startMonth, dates.endMonth, dates.dueDay, obligations.categoryId, obligations.subdivisionId, pendingCard.instId);

          const updated = getInstallmentById(pendingCard.instId);
          const reply = formatInstallmentReceipt(updated, `✅ *Tarjeta "${newCardName}" asignada exitosamente*`);
          await sendTelegramMessage(token, chatId, reply, {
            reply_markup: buildInstallmentInlineKeyboard(updated.id)
          });
          return;
        }
      }
    }

    // 1. Check if the text message is an installment purchase
    const instInfo = extractInstallmentInfo(text);
    if (instInfo) {
      await handleInstallmentFlow(instInfo, token, chatId);
      return;
    }

    // 2. Check if the text message is an internal transfer
    const tfInfo = extractTransferInfo(text);
    if (tfInfo) {
      await handleTransferFlow(tfInfo, token, chatId, messageDateInfo);
      return;
    }

    // 2b. Check if the text message is a credit note / reimbursement
    const cnInfo = extractCreditNoteInfo(text);
    if (cnInfo) {
      await processCreditNoteFromBot({
        ...cnInfo,
        dateInfo: messageDateInfo,
        token,
        chatId
      });
      return;
    }

    // 3. Otherwise process as standard transaction
    const parsed = parseTextMessage(text);
    if (!parsed) {
      await sendTelegramMessage(
        token,
        chatId,
        '❓ *No pude entender el monto.*\n\nPor favor envialo con el formato:\n`Comercio 15000 debito` o `Zapatillas 120 mil en 6 cuotas con Visa`'
      );
      return;
    }

    const tx = insertTransaction({
      ...parsed,
      date: parsed.date || messageDateInfo.date,
      time: parsed.time || messageDateInfo.time
    });
    const reply = formatTransactionReceipt(tx);

    await sendTelegramMessage(token, chatId, reply, {
      reply_markup: buildReceiptKeyboard(tx.id, tx.type === 'gasto' && !tx.is_credit_note)
    });
  }
}

// Build category selector inline keyboard
function buildCategorySelectorKeyboard(txId, targetType = 'gasto') {
  try {
    const cats = db.prepare('SELECT id, name FROM categories WHERE type = ? ORDER BY id ASC LIMIT 12').all(targetType);
    const keyboard = [];
    let row = [];
    for (const c of cats) {
      row.push({ text: c.name, callback_data: `tx_setcat:${txId}:${c.id}` });
      if (row.length === 2) {
        keyboard.push(row);
        row = [];
      }
    }
    if (row.length > 0) keyboard.push(row);
    keyboard.push([{ text: '🔙 Volver', callback_data: `tx_edit:${txId}` }]);
    return { inline_keyboard: keyboard };
  } catch (_) {
    return { inline_keyboard: [[{ text: '🔙 Volver', callback_data: `tx_edit:${txId}` }]] };
  }
}

// Build subdivision selector inline keyboard for a specific category
function buildSubdivisionSelectorKeyboard(txId, catId) {
  try {
    const subs = db.prepare('SELECT id, name FROM subdivisions WHERE category_id = ? ORDER BY id ASC LIMIT 12').all(catId);
    const keyboard = [];
    let row = [];
    for (const s of subs) {
      // Clean up extra details for compact buttons
      const shortName = s.name.replace(/\(.*?\)/g, '').trim();
      row.push({ text: shortName, callback_data: `tx_setsub:${txId}:${catId}:${s.id}` });
      if (row.length === 2) {
        keyboard.push(row);
        row = [];
      }
    }
    if (row.length > 0) keyboard.push(row);
    // Option to keep category without subdivision
    keyboard.push([
      { text: '📁 Solo Categoría General', callback_data: `tx_setsub:${txId}:${catId}:0` }
    ]);
    keyboard.push([{ text: '🔙 Volver a Categorías', callback_data: `tx_cat:${txId}` }]);
    return { inline_keyboard: keyboard, hasSubs: subs.length > 0 };
  } catch (_) {
    return {
      inline_keyboard: [[{ text: '🔙 Volver a Categorías', callback_data: `tx_cat:${txId}` }]],
      hasSubs: false
    };
  }
}

// Build payment method selector inline keyboard (active accounts + active credit cards)
function buildPaymentMethodSelectorKeyboard(txId, { showReceiptActions = false, dbInstance = db } = {}) {
  try {
    const accounts = dbInstance.prepare('SELECT id, name FROM accounts WHERE is_active = 1 ORDER BY id ASC LIMIT 8').all();
    let cards = [];
    try {
      cards = dbInstance.prepare('SELECT id, name FROM credit_cards WHERE is_active = 1 ORDER BY name ASC LIMIT 6').all();
    } catch (_) {
      cards = [];
    }

    const keyboard = [];
    let row = [];
    for (const a of accounts) {
      row.push({ text: a.name, callback_data: `tx_setmed:${txId}:acc:${a.id}` });
      if (row.length === 2) {
        keyboard.push(row);
        row = [];
      }
    }
    for (const c of cards) {
      row.push({ text: `💳 ${c.name}`, callback_data: `tx_setmed:${txId}:card:${c.id}` });
      if (row.length === 2) {
        keyboard.push(row);
        row = [];
      }
    }
    if (row.length > 0) keyboard.push(row);

    if (showReceiptActions) {
      keyboard.push([
        { text: '🗑️ Deshacer', callback_data: `tx_del:${txId}` },
        { text: '✏️ Editar', callback_data: `tx_edit:${txId}` }
      ]);
    } else {
      keyboard.push([{ text: '🔙 Volver', callback_data: `tx_edit:${txId}` }]);
    }
    return { inline_keyboard: keyboard };
  } catch (_) {
    return { inline_keyboard: [[{ text: '🔙 Volver', callback_data: `tx_edit:${txId}` }]] };
  }
}

// Handle interactive inline button clicks (callback_query)
export async function handleTelegramCallbackQuery(callbackQuery, token, authorizedChatId) {
  const queryId = callbackQuery.id;
  const fromId = String(callbackQuery.from?.id || '');
  const data = callbackQuery.data || '';
  const message = callbackQuery.message;
  const chatId = String(message?.chat?.id || fromId);
  const messageId = message?.message_id;

  // Security whitelist check
  if (authorizedChatId && fromId !== authorizedChatId && chatId !== authorizedChatId) {
    await answerTelegramCallbackQuery(token, queryId, '⛔ No autorizado');
    return;
  }

  // Fixed Expenses List: fe_list:<month>
  if (data.startsWith('fe_list:')) {
    const [, month] = data.split(':');
    const targetMonth = month || new Date().toISOString().slice(0, 7);
    const pending = getPendingFixedExpenses(db, targetMonth);
    const { text: msgText, reply_markup } = buildFixedExpensesListMessage(pending, targetMonth);
    await answerTelegramCallbackQuery(token, queryId);
    if (messageId) {
      await editTelegramMessageText(token, chatId, messageId, msgText, reply_markup ? { reply_markup } : {});
    }
    return;
  }

  // Fixed Expenses Pay Prompt: fe_pay:<feId>:<month>
  if (data.startsWith('fe_pay:')) {
    const [, feIdStr, month] = data.split(':');
    const feId = Number(feIdStr);
    const targetMonth = month || new Date().toISOString().slice(0, 7);
    const fe = db.prepare('SELECT id, name, currency FROM fixed_expenses WHERE id = ?').get(feId);
    const version = db.prepare(`
      SELECT amount, payment_method, currency
      FROM fixed_expense_versions
      WHERE fixed_expense_id = ?
        AND effective_from <= ?
        AND (effective_to IS NULL OR effective_to >= ?)
      ORDER BY effective_from DESC
      LIMIT 1
    `).get(feId, targetMonth, targetMonth);

    if (!fe || !version || Number(version.amount) <= 0) {
      await answerTelegramCallbackQuery(token, queryId, 'Este gasto fijo no está disponible.', true);
      return;
    }

    const payment = db.prepare('SELECT status FROM fixed_expense_payments WHERE fixed_expense_id = ? AND month = ?').get(feId, targetMonth);
    if (payment && payment.status === 'paid') {
      await answerTelegramCallbackQuery(token, queryId, 'Este gasto fijo ya está pagado.', true);
      const pending = getPendingFixedExpenses(db, targetMonth);
      const { text: msgText, reply_markup } = buildFixedExpensesListMessage(pending, targetMonth);
      if (messageId) {
        await editTelegramMessageText(token, chatId, messageId, msgText, reply_markup ? { reply_markup } : {});
      }
      return;
    }

    await answerTelegramCallbackQuery(token, queryId);
    const defaultMethod = version.payment_method || 'Mercado Pago';
    const amount = Number(version.amount);
    const currency = version.currency || fe.currency || 'ARS';
    const promptText = `💳 *Pagar Gasto Fijo: ${fe.name}*\n\n💵 *Monto:* ${formatMoney(amount, currency)}\n📅 *Mes:* ${targetMonth}\n\n¿Con qué medio querés registrar el pago?`;

    const keyboard = {
      inline_keyboard: [
        [{ text: `✅ Pagar con ${defaultMethod}`, callback_data: `fe_exec:${feId}:${targetMonth}:default` }],
        [{ text: '🔄 Otro medio de pago', callback_data: `fe_menu:${feId}:${targetMonth}` }],
        [{ text: '⬅️ Volver a la lista', callback_data: `fe_list:${targetMonth}` }]
      ]
    };

    if (messageId) {
      await editTelegramMessageText(token, chatId, messageId, promptText, { reply_markup: keyboard });
    }
    return;
  }

  // Fixed Expenses Select Alternative Account: fe_menu:<feId>:<month>
  if (data.startsWith('fe_menu:')) {
    const [, feIdStr, month] = data.split(':');
    const feId = Number(feIdStr);
    const targetMonth = month || new Date().toISOString().slice(0, 7);
    const fe = db.prepare('SELECT name FROM fixed_expenses WHERE id = ?').get(feId);
    const accounts = db.prepare('SELECT id, name, type FROM accounts WHERE is_active = 1 ORDER BY name ASC').all();

    await answerTelegramCallbackQuery(token, queryId);
    const icons = { bank: '🏦', wallet: '📱', cash: '💵', broker: '📈', crypto: '🪙', other: '💳' };
    const keyboard = [];
    for (const acc of accounts) {
      const icon = icons[acc.type] || '💳';
      keyboard.push([
        { text: `${icon} ${acc.name}`, callback_data: `fe_exec:${feId}:${targetMonth}:${acc.id}` }
      ]);
    }
    keyboard.push([{ text: '⬅️ Volver', callback_data: `fe_pay:${feId}:${targetMonth}` }]);

    if (messageId) {
      await editTelegramMessageText(token, chatId, messageId, `💳 *Seleccioná el medio de pago para ${fe?.name || 'gasto fijo'}:*`, {
        reply_markup: { inline_keyboard: keyboard }
      });
    }
    return;
  }

  // Fixed Expenses Execute Payment: fe_exec:<feId>:<month>:<choice>
  if (data.startsWith('fe_exec:')) {
    const [, feIdStr, month, choice] = data.split(':');
    const feId = Number(feIdStr);
    const targetMonth = month || new Date().toISOString().slice(0, 7);

    // Double check if already paid
    const existing = db.prepare('SELECT id, status FROM fixed_expense_payments WHERE fixed_expense_id = ? AND month = ?').get(feId, targetMonth);
    if (existing && existing.status === 'paid') {
      await answerTelegramCallbackQuery(token, queryId, 'Este gasto ya fue registrado como pagado.', true);
      const pending = getPendingFixedExpenses(db, targetMonth);
      const { text: msgText, reply_markup } = buildFixedExpensesListMessage(pending, targetMonth);
      if (messageId) {
        await editTelegramMessageText(token, chatId, messageId, msgText, reply_markup ? { reply_markup } : {});
      }
      return;
    }

    let createdTx = null;
    let invasionNotice = '';

    withTransaction(() => {
      const fe = db.prepare('SELECT * FROM fixed_expenses WHERE id = ?').get(feId);
      if (!fe) return;

      const version = db.prepare(`
        SELECT * FROM fixed_expense_versions
        WHERE fixed_expense_id = ?
          AND effective_from <= ?
          AND (effective_to IS NULL OR effective_to >= ?)
        ORDER BY effective_from DESC
        LIMIT 1
      `).get(feId, targetMonth, targetMonth);
      if (!version) return;

      const finalAmount = Number(version.amount);
      const finalCurrency = version.currency || fe.currency || 'ARS';
      let finalPm = version.payment_method || 'Mercado Pago';
      let targetAccId = version.account_id || null;

      if (choice && choice !== 'default') {
        const acc = db.prepare('SELECT id, name FROM accounts WHERE id = ?').get(Number(choice));
        if (acc) {
          finalPm = acc.name;
          targetAccId = acc.id;
        }
      }

      const resolved = resolveTransactionAccount(targetAccId, finalPm);
      const todayDate = getLocalDate();
      const todayTime = getLocalTime();
      const nowIso = new Date().toISOString();

      let invCheck = { invaded: false };
      if (resolved.accountId) {
        invCheck = checkAndApplyReserveInvasion({
          account_id: resolved.accountId,
          currency: finalCurrency,
          amount_needed: finalAmount,
          allow_goal_deduction: false,
          date: todayDate
        });
      }

      const info = db.prepare(`
        INSERT INTO transactions (
          type, amount, date, time, category_id, subdivision_id,
          description, payment_method, is_microexpense, fixed_expense_id,
          account_id, currency
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
      `).run(
        'gasto',
        finalAmount,
        todayDate,
        todayTime,
        fe.category_id || null,
        fe.subdivision_id || null,
        `Pago de gasto fijo: ${fe.name} (${targetMonth})`,
        finalPm,
        fe.id,
        resolved.accountId || null,
        finalCurrency
      );

      const txId = Number(info.lastInsertRowid);

      if (invCheck.invaded) {
        const invResult = checkAndApplyReserveInvasion({
          account_id: resolved.accountId,
          currency: finalCurrency,
          amount_needed: finalAmount,
          allow_goal_deduction: true,
          date: todayDate,
          invasion_amount: invCheck.invasion_amount,
          ref_info: {
            transaction_id: txId,
            notes: `Deducción por pago gasto fijo Telegram: ${fe.name}`
          }
        });
        if (invResult && invResult.invaded && invResult.deductions?.length > 0) {
          const deductionsStr = invResult.deductions
            .map(d => `${formatMoney(d.amount, finalCurrency)} de tu objetivo "${d.goal_name}"`)
            .join(', ');
          invasionNotice = `\n\n⚠️ *Aviso de Ahorros:* Tu saldo libre no alcanzaba y se descontaron ${deductionsStr}.`;
        }
      }

      if (existing) {
        db.prepare(`
          UPDATE fixed_expense_payments
          SET status = 'paid', paid_at = ?, transaction_id = ?
          WHERE id = ?
        `).run(nowIso, txId, existing.id);
      } else {
        db.prepare(`
          INSERT INTO fixed_expense_payments (fixed_expense_id, month, status, paid_at, transaction_id)
          VALUES (?, ?, 'paid', ?, ?)
        `).run(fe.id, targetMonth, nowIso, txId);
      }

      createdTx = getTransactionById(txId);
    });

    if (createdTx) {

      notifyTransactionChange({ action: 'create', transaction: createdTx });
      await answerTelegramCallbackQuery(token, queryId, '¡Pago registrado exitosamente!');
      if (messageId) {
        let receipt = `✅ *Pago de gasto fijo registrado*\n\n📝 *Concepto:* ${createdTx.description}\n💵 *Monto:* ${formatMoney(createdTx.amount, createdTx.currency || 'ARS')}\n💳 *Medio:* ${createdTx.payment_method}\n📅 *Fecha:* ${createdTx.date}`;
        if (invasionNotice) receipt += invasionNotice;
        await editTelegramMessageText(token, chatId, messageId, receipt, {
          reply_markup: {
            inline_keyboard: [
              [
                { text: '🗑️ Deshacer pago', callback_data: `tx_del:${createdTx.id}` },
                { text: '📋 Ver pendientes', callback_data: `fe_list:${targetMonth}` }
              ]
            ]
          }
        });
      }
    } else {
      await answerTelegramCallbackQuery(token, queryId, 'No se pudo procesar el pago.', true);
    }
    return;
  }

  // Installment Pick Option: inst_pick:<tempId>:<count>
  if (data.startsWith('inst_pick:')) {
    const [, tempId, countStr] = data.split(':');
    const count = parseInt(countStr, 10);
    const pending = pendingInstallments.get(tempId);

    if (!pending) {
      await answerTelegramCallbackQuery(token, queryId, 'La opción expiró o ya fue utilizada.');
      if (messageId) {
        await editTelegramMessageText(token, chatId, messageId, '⏱️ _Esta solicitud en cuotas expiró._');
      }
      return;
    }

    pendingInstallments.delete(tempId);
    await answerTelegramCallbackQuery(token, queryId, `Plan de ${count} cuotas seleccionado`);

    const installmentAmount = Math.round((pending.total_amount / count) * 100) / 100;
    const dates = calculateInstallmentDates(pending.card_or_entity, count, new Date());
    const obligations = getOrCreateObligationsCategory(db, pending.card_or_entity);

    const inst = insertInstallment({
      description: pending.description,
      total_amount: pending.total_amount,
      installment_amount: installmentAmount,
      total_installments: count,
      start_month: dates.startMonth,
      end_month: dates.endMonth,
      due_day: dates.dueDay,
      card_or_entity: pending.card_or_entity,
      category_id: obligations.categoryId,
      subdivision_id: obligations.subdivisionId
    });

    const reply = formatInstallmentReceipt(inst, pending.extraHeader);
    if (messageId) {
      await editTelegramMessageText(token, chatId, messageId, reply, {
        reply_markup: buildInstallmentInlineKeyboard(inst.id)
      });
    } else {
      await sendTelegramMessage(token, chatId, reply, {
        reply_markup: buildInstallmentInlineKeyboard(inst.id)
      });
    }
    return;
  }

  // Installment Cancel: inst_cancel:<tempId>
  if (data.startsWith('inst_cancel:')) {
    const [, tempId] = data.split(':');
    pendingInstallments.delete(tempId);
    await answerTelegramCallbackQuery(token, queryId, 'Operación cancelada.');
    if (messageId) {
      await editTelegramMessageText(token, chatId, messageId, '❌ _Carga de cuotas cancelada._');
    }
    return;
  }

  // Installment Delete / Undo: inst_del:<instId>
  if (data.startsWith('inst_del:')) {
    const instId = Number(data.split(':')[1]);
    const inst = getInstallmentById(instId);

    if (!inst) {
      await answerTelegramCallbackQuery(token, queryId, 'El plan ya no existe.');
      if (messageId) {
        await editTelegramMessageText(token, chatId, messageId, 'ℹ️ _Este plan de cuotas ya fue eliminado._');
      }
      return;
    }

    if (!canUndoInstallment(inst)) {
      await answerTelegramCallbackQuery(token, queryId, 'Solo podés deshacer planes registrados en la última hora.', true);
      return;
    }

    const deleted = deleteInstallmentById(instId);
    if (deleted) {
      await answerTelegramCallbackQuery(token, queryId, 'Plan eliminado.');
      if (messageId) {
        const deletedText = `🗑️ *Plan de cuotas eliminado:* ~${deleted.description} (${deleted.total_installments} cuotas de ${formatMoney(deleted.installment_amount)})~`;
        await editTelegramMessageText(token, chatId, messageId, deletedText);
      }
    } else {
      await answerTelegramCallbackQuery(token, queryId, 'Error al eliminar.', true);
    }
    return;
  }

  // Installment Card Selector: inst_card:<instId>
  if (data.startsWith('inst_card:')) {
    const instId = Number(data.split(':')[1]);
    const inst = getInstallmentById(instId);
    if (!inst) {
      await answerTelegramCallbackQuery(token, queryId, 'El plan de cuotas ya no existe.');
      return;
    }
    await answerTelegramCallbackQuery(token, queryId);
    if (messageId) {
      const keyboard = buildInstallmentCardSelectorKeyboard(instId);
      const text = `💳 *Seleccioná la tarjeta para:* _"${inst.description}"_\n\nTarjeta actual: *${inst.card_or_entity || 'Tarjeta de Crédito'}*`;
      await editTelegramMessageText(token, chatId, messageId, text, {
        reply_markup: keyboard
      });
    }
    return;
  }

  // Installment View / Back to Receipt: inst_view:<instId>
  if (data.startsWith('inst_view:')) {
    const instId = Number(data.split(':')[1]);
    const inst = getInstallmentById(instId);
    if (!inst) {
      await answerTelegramCallbackQuery(token, queryId, 'El plan de cuotas ya no existe.');
      return;
    }
    pendingCardInputs.delete(String(chatId));
    await answerTelegramCallbackQuery(token, queryId);
    if (messageId) {
      const receipt = formatInstallmentReceipt(inst);
      await editTelegramMessageText(token, chatId, messageId, receipt, {
        reply_markup: buildInstallmentInlineKeyboard(instId)
      });
    }
    return;
  }

  // Installment Set Card: inst_setcard:<instId>:<cardId>
  if (data.startsWith('inst_setcard:')) {
    const [, instIdStr, cardIdStr] = data.split(':');
    const instId = Number(instIdStr);
    const cardId = Number(cardIdStr);

    const inst = getInstallmentById(instId);
    if (!inst) {
      await answerTelegramCallbackQuery(token, queryId, 'El plan de cuotas ya no existe.');
      return;
    }

    const card = db.prepare('SELECT id, name, closing_day, due_day FROM credit_cards WHERE id = ?').get(cardId);
    if (!card) {
      await answerTelegramCallbackQuery(token, queryId, 'La tarjeta seleccionada no existe.', true);
      return;
    }

    const dates = calculateInstallmentDates(card.name, inst.total_installments, new Date(inst.created_at || Date.now()));
    const obligations = getOrCreateObligationsCategory(db, card.name);

    db.prepare(`
      UPDATE installments
      SET card_or_entity = ?, start_month = ?, end_month = ?, due_day = ?, category_id = ?, subdivision_id = ?
      WHERE id = ?
    `).run(card.name, dates.startMonth, dates.endMonth, dates.dueDay, obligations.categoryId, obligations.subdivisionId, instId);

    const updated = getInstallmentById(instId);
    await answerTelegramCallbackQuery(token, queryId, `Tarjeta cambiada a ${card.name}`);
    if (messageId && updated) {
      const receipt = formatInstallmentReceipt(updated, '✅ *Tarjeta actualizada exitosamente*');
      await editTelegramMessageText(token, chatId, messageId, receipt, {
        reply_markup: buildInstallmentInlineKeyboard(instId)
      });
    }
    return;
  }

  // Installment Request New Card: inst_newcard:<instId>
  if (data.startsWith('inst_newcard:')) {
    const instId = Number(data.split(':')[1]);
    const inst = getInstallmentById(instId);
    if (!inst) {
      await answerTelegramCallbackQuery(token, queryId, 'El plan de cuotas ya no existe.');
      return;
    }

    pendingCardInputs.set(String(chatId), {
      instId,
      expiresAt: Date.now() + 5 * 60 * 1000
    });

    await answerTelegramCallbackQuery(token, queryId);
    if (messageId) {
      const prompt = `➕ *Nueva Tarjeta / Entidad*\n\nEscribí como respuesta a este mensaje el nombre de la nueva tarjeta (ej: _"Visa Galicia"_ o _"Naranja X"_).\n\n_Tenés 5 minutos para responder._`;
      await editTelegramMessageText(token, chatId, messageId, prompt, {
        reply_markup: {
          inline_keyboard: [
            [{ text: '❌ Cancelar', callback_data: `inst_view:${instId}` }]
          ]
        }
      });
    }
    return;
  }

  // Transfer select source: tf_src:<tempId>:<accId>
  if (data.startsWith('tf_src:')) {
    const [, tempId, accIdStr] = data.split(':');
    const accId = Number(accIdStr);
    const pending = pendingTransfers.get(tempId);
    if (!pending) {
      await answerTelegramCallbackQuery(token, queryId, 'La operación expiró o ya fue completada.');
      if (messageId) {
        await editTelegramMessageText(token, chatId, messageId, 'ℹ️ _Esta operación ya no está disponible._');
      }
      return;
    }

    // Two-step image/conversion flow when neither source nor target was known yet
    if (!pending.target_account_id) {
      let accounts = [];
      let pickedAcc = null;
      try {
        accounts = db.prepare('SELECT id, name FROM accounts WHERE is_active = 1').all();
        pickedAcc = accounts.find((a) => a.id === accId) || null;
      } catch (_) {}

      pending.source_account_id = accId;
      pending.source_account_name = pickedAcc?.name || null;
      await answerTelegramCallbackQuery(token, queryId, `Origen: ${pickedAcc?.name || 'Seleccionado'}`);
      const keyboard = buildTransferPromptKeyboard(tempId, 'dst', accounts, accId);
      const currency = pending.currency || 'ARS';
      const promptText = `🔄 *Transferencia de ${formatMoney(pending.amount, currency)} desde ${pickedAcc?.name || 'cuenta elegida'}*\n\n¿Hacia qué cuenta transferiste el dinero?`;
      if (messageId) {
        await editTelegramMessageText(token, chatId, messageId, promptText, { reply_markup: keyboard });
      } else {
        await sendTelegramMessage(token, chatId, promptText, { reply_markup: keyboard });
      }
      return;
    }

    if (accId === pending.target_account_id) {
      await answerTelegramCallbackQuery(token, queryId, 'Origen y destino deben ser cuentas distintas.', true);
      return;
    }

    pendingTransfers.delete(tempId);
    const transfer = insertTransfer({
      source_account_id: accId,
      target_account_id: pending.target_account_id,
      amount: pending.amount,
      currency: pending.currency || 'ARS',
      date: pending.date,
      notes: pending.notes
    });
    if (pending.convertFromTxId) {
      deleteTransactionById(pending.convertFromTxId);
    }

    await answerTelegramCallbackQuery(token, queryId, 'Transferencia registrada.');
    let reply = formatTransferReceipt(transfer, pending.extraHeader);
    if (pending.extraFooter) reply += pending.extraFooter;
    if (messageId) {
      await editTelegramMessageText(token, chatId, messageId, reply, {
        reply_markup: buildTransferInlineKeyboard(transfer.id)
      });
    } else {
      await sendTelegramMessage(token, chatId, reply, {
        reply_markup: buildTransferInlineKeyboard(transfer.id)
      });
    }
    return;
  }

  // Transfer select target: tf_dst:<tempId>:<accId>
  if (data.startsWith('tf_dst:')) {
    const [, tempId, accIdStr] = data.split(':');
    const accId = Number(accIdStr);
    const pending = pendingTransfers.get(tempId);
    if (!pending) {
      await answerTelegramCallbackQuery(token, queryId, 'La operación expiró o ya fue completada.');
      if (messageId) {
        await editTelegramMessageText(token, chatId, messageId, 'ℹ️ _Esta operación ya no está disponible._');
      }
      return;
    }

    if (accId === pending.source_account_id) {
      await answerTelegramCallbackQuery(token, queryId, 'Origen y destino deben ser cuentas distintas.', true);
      return;
    }

    pendingTransfers.delete(tempId);
    const transfer = insertTransfer({
      source_account_id: pending.source_account_id,
      target_account_id: accId,
      amount: pending.amount,
      currency: pending.currency || 'ARS',
      date: pending.date,
      notes: pending.notes
    });
    if (pending.convertFromTxId) {
      deleteTransactionById(pending.convertFromTxId);
    }

    await answerTelegramCallbackQuery(token, queryId, 'Transferencia registrada.');
    let reply = formatTransferReceipt(transfer, pending.extraHeader);
    if (pending.extraFooter) reply += pending.extraFooter;
    if (messageId) {
      await editTelegramMessageText(token, chatId, messageId, reply, {
        reply_markup: buildTransferInlineKeyboard(transfer.id)
      });
    } else {
      await sendTelegramMessage(token, chatId, reply, {
        reply_markup: buildTransferInlineKeyboard(transfer.id)
      });
    }
    return;
  }

  // Transfer cancel: tf_cancel:<tempId>
  if (data.startsWith('tf_cancel:')) {
    const [, tempId] = data.split(':');
    pendingTransfers.delete(tempId);
    await answerTelegramCallbackQuery(token, queryId, 'Operación cancelada.');
    if (messageId) {
      await editTelegramMessageText(token, chatId, messageId, '❌ _Transferencia cancelada._');
    }
    return;
  }

  // Transfer delete / undo: tf_del:<transferId>
  if (data.startsWith('tf_del:')) {
    const transferId = Number(data.split(':')[1]);
    const transfer = getTransferById(transferId);
    if (!transfer) {
      await answerTelegramCallbackQuery(token, queryId, 'La transferencia ya no existe.');
      if (messageId) {
        await editTelegramMessageText(token, chatId, messageId, 'ℹ️ _Esta transferencia ya fue eliminada._');
      }
      return;
    }

    if (!canUndoTransfer(transfer)) {
      await answerTelegramCallbackQuery(token, queryId, 'Solo podés deshacer transferencias registradas en la última hora.', true);
      return;
    }

    const deleted = deleteTransferById(transferId);
    if (deleted) {
      await answerTelegramCallbackQuery(token, queryId, 'Transferencia eliminada.');
      if (messageId) {
        const deletedText = `🗑️ *Transferencia eliminada:* ~${deleted.source_account_name} ➔ ${deleted.target_account_name} (${formatMoney(deleted.amount_debited)})~`;
        await editTelegramMessageText(token, chatId, messageId, deletedText);
      }
    } else {
      await answerTelegramCallbackQuery(token, queryId, 'Error al eliminar.', true);
    }
    return;
  }

  // 1. Delete / Undo: tx_del:<txId>
  if (data.startsWith('tx_del:')) {
    const txId = Number(data.split(':')[1]);
    const tx = getTransactionById(txId);
    if (!tx) {
      await answerTelegramCallbackQuery(token, queryId, 'El movimiento ya no existe.');
      if (messageId) {
        await editTelegramMessageText(token, chatId, messageId, 'ℹ️ _Este movimiento ya fue eliminado._');
      }
      return;
    }

    if (!canUndoTransaction(tx)) {
      await answerTelegramCallbackQuery(token, queryId, 'Solo podés deshacer movimientos registrados en la última hora.', true);
      return;
    }

    const deleted = deleteTransactionById(txId);
    if (deleted) {
      await answerTelegramCallbackQuery(token, queryId, 'Movimiento eliminado.');
      if (messageId) {
        const deletedText = `🗑️ *Movimiento eliminado:* ~${deleted.description} (${formatMoney(deleted.amount)})~`;
        await editTelegramMessageText(token, chatId, messageId, deletedText);
      }
    } else {
      await answerTelegramCallbackQuery(token, queryId, 'Error al eliminar.', true);
    }
    return;
  }

  // 2. Open edit menu: tx_edit:<txId>
  if (data.startsWith('tx_edit:')) {
    const txId = Number(data.split(':')[1]);
    const tx = getTransactionById(txId);
    if (!tx) {
      await answerTelegramCallbackQuery(token, queryId, 'El movimiento ya no existe.');
      return;
    }

    await answerTelegramCallbackQuery(token, queryId);
    if (messageId) {
      const editRows = [
        [{ text: '📁 Cambiar Categoría', callback_data: `tx_cat:${txId}` }],
        [{ text: '💳 Cambiar Medio de Pago', callback_data: `tx_med:${txId}` }]
      ];
      if (!tx.is_credit_note) {
        if (tx.type === 'ingreso') {
          editRows.push([{ text: '↩️ Vincular a Gasto', callback_data: `tx_to_rmb:${txId}` }]);
        }
        editRows.push([{ text: '🔄 Es Transferencia Propia', callback_data: `tx_to_tf:${txId}` }]);
      }
      editRows.push([{ text: '🔙 Volver al Recibo', callback_data: `tx_view:${txId}` }]);
      const editMenuKeyboard = { inline_keyboard: editRows };
      const promptText = `✏️ *Editando movimiento #${txId}*\n\n📝 *Concepto:* ${tx.description}\n💵 *Monto:* ${formatMoney(tx.amount)}\n\n¿Qué dato deseas modificar?`;
      await editTelegramMessageText(token, chatId, messageId, promptText, {
        reply_markup: editMenuKeyboard
      });
    }
    return;
  }

  // 3. Category selector menu: tx_cat:<txId>
  if (data.startsWith('tx_cat:')) {
    const txId = Number(data.split(':')[1]);
    const tx = getTransactionById(txId);
    if (!tx) {
      await answerTelegramCallbackQuery(token, queryId, 'El movimiento ya no existe.');
      return;
    }

    await answerTelegramCallbackQuery(token, queryId);
    if (messageId) {
      const catKeyboard = buildCategorySelectorKeyboard(txId, tx.is_credit_note ? 'gasto' : (tx.type || 'gasto'));
      await editTelegramMessageText(token, chatId, messageId, `📁 *Selecciona la nueva categoría para:* _"${tx.description}"_`, {
        reply_markup: catKeyboard
      });
    }
    return;
  }

  // 4. Select category: tx_setcat:<txId>:<catId>
  if (data.startsWith('tx_setcat:')) {
    const [, txIdStr, catIdStr] = data.split(':');
    const txId = Number(txIdStr);
    const catId = Number(catIdStr);

    const tx = getTransactionById(txId);
    if (!tx) {
      await answerTelegramCallbackQuery(token, queryId, 'El movimiento ya no existe.');
      return;
    }

    // Check if this category has subdivisions
    const subKeyboardInfo = buildSubdivisionSelectorKeyboard(txId, catId);
    if (subKeyboardInfo.hasSubs) {
      // Prompt for subdivision
      await answerTelegramCallbackQuery(token, queryId);
      if (messageId) {
        const catRow = db.prepare('SELECT name FROM categories WHERE id = ?').get(catId);
        const catName = catRow?.name || 'Categoría';
        await editTelegramMessageText(token, chatId, messageId, `📁 *${catName}*\n\nSelecciona una subcategoría para: _"${tx.description}"_`, {
          reply_markup: subKeyboardInfo.inline_keyboard ? subKeyboardInfo : { inline_keyboard: subKeyboardInfo.inline_keyboard }
        });
      }
      return;
    }

    // If no subdivisions exist, set category directly
    try {
      db.prepare('UPDATE transactions SET category_id = ?, subdivision_id = NULL WHERE id = ?').run(catId, txId);
      const updatedTx = getTransactionById(txId);
      if (updatedTx) {
        notifyTransactionChange({ action: 'update', transaction: updatedTx });
      }
      await answerTelegramCallbackQuery(token, queryId, `Categoría: ${updatedTx?.category_name || 'Actualizada'}`);
      if (messageId && updatedTx) {
        const receipt = updatedTx.is_credit_note
          ? formatCreditNoteReceipt(updatedTx)
          : formatTransactionReceipt(updatedTx);
        await editTelegramMessageText(token, chatId, messageId, receipt, {
          reply_markup: buildReceiptKeyboard(txId, updatedTx.type === 'gasto' && !updatedTx.is_credit_note)
        });
      }
    } catch (err) {
      await answerTelegramCallbackQuery(token, queryId, 'Error actualizando categoría.', true);
    }
    return;
  }

  // 4b. Set category with subdivision: tx_setsub:<txId>:<catId>:<subId>
  if (data.startsWith('tx_setsub:')) {
    const [, txIdStr, catIdStr, subIdStr] = data.split(':');
    const txId = Number(txIdStr);
    const catId = Number(catIdStr);
    const subId = Number(subIdStr);

    try {
      const finalSubId = subId > 0 ? subId : null;
      db.prepare('UPDATE transactions SET category_id = ?, subdivision_id = ? WHERE id = ?').run(catId, finalSubId, txId);
      const updatedTx = getTransactionById(txId);
      if (updatedTx) {
        notifyTransactionChange({ action: 'update', transaction: updatedTx });
      }
      const displayLabel = updatedTx?.subdivision_name
        ? `${updatedTx.category_name} ➔ ${updatedTx.subdivision_name}`
        : (updatedTx?.category_name || 'Actualizada');
      await answerTelegramCallbackQuery(token, queryId, `Categoría: ${displayLabel}`);
      if (messageId && updatedTx) {
        const receipt = updatedTx.is_credit_note
          ? formatCreditNoteReceipt(updatedTx)
          : formatTransactionReceipt(updatedTx);
        await editTelegramMessageText(token, chatId, messageId, receipt, {
          reply_markup: buildReceiptKeyboard(txId, updatedTx.type === 'gasto' && !updatedTx.is_credit_note)
        });
      }
    } catch (err) {
      await answerTelegramCallbackQuery(token, queryId, 'Error actualizando subcategoría.', true);
    }
    return;
  }

  // 5. Payment method selector menu: tx_med:<txId>
  if (data.startsWith('tx_med:')) {
    const txId = Number(data.split(':')[1]);
    const tx = getTransactionById(txId);
    if (!tx) {
      await answerTelegramCallbackQuery(token, queryId, 'El movimiento ya no existe.');
      return;
    }

    await answerTelegramCallbackQuery(token, queryId);
    if (messageId) {
      const medKeyboard = buildPaymentMethodSelectorKeyboard(txId);
      await editTelegramMessageText(token, chatId, messageId, `💳 *Selecciona el medio de pago para:* _"${tx.description}"_`, {
        reply_markup: medKeyboard
      });
    }
    return;
  }

  // 6. Set payment method: tx_setmed:<txId>:acc:<accId> | tx_setmed:<txId>:card:<cardId> | legacy tx_setmed:<txId>:<accId>
  if (data.startsWith('tx_setmed:')) {
    const parts = data.split(':');
    const txId = Number(parts[1]);
    const targetKind = parts.length >= 4 ? parts[2] : 'acc';
    const targetId = Number(parts.length >= 4 ? parts[3] : parts[2]);

    try {
      let chosenName = null;
      if (targetKind === 'card') {
        const card = db.prepare('SELECT id, name FROM credit_cards WHERE id = ?').get(targetId);
        if (card) {
          db.prepare('UPDATE transactions SET account_id = NULL, payment_method = ? WHERE id = ?').run(card.name, txId);
          chosenName = card.name;
        }
      } else {
        const acc = db.prepare('SELECT id, name FROM accounts WHERE id = ?').get(targetId);
        if (acc) {
          db.prepare('UPDATE transactions SET account_id = ?, payment_method = ? WHERE id = ?').run(acc.id, acc.name, txId);
          chosenName = acc.name;
        }
      }

      const updatedTx = getTransactionById(txId);
      if (updatedTx) {
        notifyTransactionChange({ action: 'update', transaction: updatedTx });
      }
      await answerTelegramCallbackQuery(token, queryId, `Medio: ${chosenName || 'Actualizado'}`);
      if (messageId && updatedTx) {
        const receipt = updatedTx.is_credit_note
          ? formatCreditNoteReceipt(updatedTx)
          : formatTransactionReceipt(updatedTx);
        await editTelegramMessageText(token, chatId, messageId, receipt, {
          reply_markup: buildReceiptKeyboard(txId, updatedTx.type === 'gasto' && !updatedTx.is_credit_note)
        });
      }
    } catch (err) {
      await answerTelegramCallbackQuery(token, queryId, 'Error actualizando medio.', true);
    }
    return;
  }

  // 7. Return to main receipt: tx_view:<txId>
  if (data.startsWith('tx_view:')) {
    const txId = Number(data.split(':')[1]);
    const tx = getTransactionById(txId);
    await answerTelegramCallbackQuery(token, queryId);
    if (messageId) {
      if (!tx) {
        await editTelegramMessageText(token, chatId, messageId, 'ℹ️ _Este movimiento ya no existe._');
      } else {
        const receipt = tx.is_credit_note
          ? formatCreditNoteReceipt(tx)
          : formatTransactionReceipt(tx);
        await editTelegramMessageText(token, chatId, messageId, receipt, {
          reply_markup: buildReceiptKeyboard(txId, tx.type === 'gasto' && !tx.is_credit_note)
        });
      }
    }
    return;
  }

  // 8. Convert existing transaction into Internal Transfer: tx_to_tf:<txId>
  if (data.startsWith('tx_to_tf:')) {
    const txId = Number(data.split(':')[1]);
    const tx = getTransactionById(txId);
    if (!tx || tx.is_credit_note) {
      await answerTelegramCallbackQuery(token, queryId, 'El movimiento no existe o no puede convertirse.', true);
      return;
    }

    let accounts = [];
    try {
      accounts = db.prepare('SELECT id, name FROM accounts WHERE is_active = 1 ORDER BY id ASC').all();
    } catch (_) {}

    if (accounts.length < 2) {
      await answerTelegramCallbackQuery(token, queryId, 'Necesitás al menos dos cuentas activas.', true);
      return;
    }

    const txCurrency = tx.currency || 'ARS';
    if (!['ARS', 'USD', 'USDT'].includes(txCurrency)) {
      await answerTelegramCallbackQuery(token, queryId, 'Moneda no compatible con transferencias.', true);
      return;
    }

    const knownAccount = tx.account_id ? accounts.find((a) => a.id === tx.account_id) : null;
    let sourceAccountId = null;
    let sourceAccountName = null;
    let targetAccountId = null;
    let targetAccountName = null;
    let askSide = 'src';

    if (tx.type === 'gasto' && knownAccount) {
      sourceAccountId = knownAccount.id;
      sourceAccountName = knownAccount.name;
      askSide = 'dst';
    } else if (tx.type === 'ingreso' && knownAccount) {
      targetAccountId = knownAccount.id;
      targetAccountName = knownAccount.name;
      askSide = 'src';
    }

    const tempId = buildTransferPendingEntry({
      amount: tx.amount,
      currency: txCurrency,
      sourceAccountId,
      sourceAccountName,
      targetAccountId,
      targetAccountName,
      notes: tx.description || null,
      date: tx.date,
      convertFromTxId: txId
    });

    await answerTelegramCallbackQuery(token, queryId);
    const excludedId = askSide === 'dst' ? sourceAccountId : targetAccountId;
    const keyboard = buildTransferPromptKeyboard(tempId, askSide, accounts, excludedId);
    const promptText = askSide === 'dst'
      ? `🔄 *Convertir en Transferencia (${formatMoney(tx.amount, txCurrency)})*\n📤 *Origen:* ${sourceAccountName}\n\n¿Hacia qué cuenta transferiste el dinero?`
      : targetAccountName
        ? `🔄 *Convertir en Transferencia (${formatMoney(tx.amount, txCurrency)})*\n📥 *Destino:* ${targetAccountName}\n\n¿Desde qué cuenta salió el dinero?`
        : `🔄 *Convertir en Transferencia (${formatMoney(tx.amount, txCurrency)})*\n\n¿Desde qué cuenta salió el dinero?`;

    if (messageId) {
      await editTelegramMessageText(token, chatId, messageId, promptText, { reply_markup: keyboard });
    } else {
      await sendTelegramMessage(token, chatId, promptText, { reply_markup: keyboard });
    }
    return;
  }

  // 8b. Link an existing income receipt to a recent expense (or mark loose credit note): tx_to_rmb:<txId>
  if (data.startsWith('tx_to_rmb:')) {
    const txId = Number(data.split(':')[1]);
    const tx = getTransactionById(txId);
    if (!tx || tx.type !== 'ingreso' || tx.is_credit_note) {
      await answerTelegramCallbackQuery(token, queryId, 'Solo podés vincular ingresos comunes.', true);
      return;
    }

    const { candidates } = findCandidateReimbursementParents(db, tx.description || '', Number(tx.amount));
    const tempId = `pr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    pendingImageReimbursements.set(tempId, {
      amount: Number(tx.amount),
      currency: tx.currency || 'ARS',
      date: tx.date,
      time: tx.time,
      description: tx.description || 'Reintegro / Nota de crédito',
      targetAccountId: tx.account_id || null,
      paymentMethod: tx.payment_method || 'Sin identificar',
      categoryId: tx.category_id || null,
      subdivisionId: tx.subdivision_id || null,
      isMicroexpense: tx.is_microexpense ? 1 : 0,
      receiptUrl: tx.receipt_url || null,
      extraFooter: '',
      convertFromTxId: txId,
      createdAt: Date.now()
    });

    await answerTelegramCallbackQuery(token, queryId);
    const promptText = candidates.length > 0
      ? `↩️ *Vincular ingreso (+${formatMoney(tx.amount, tx.currency || 'ARS')}) como Reintegro*\n\n_Elegí el gasto original al que corresponde o marcalo como reintegro suelto:_`
      : `↩️ *Marcar ingreso (+${formatMoney(tx.amount, tx.currency || 'ARS')}) como Reintegro*\n\n_No encontré gastos pendientes recientes de ese monto. Podés marcarlo como reintegro suelto:_`;

    const kb = buildReimbursementPickerKeyboard(tempId, candidates, {
      looseLabel: '📄 Marcar como Reintegro suelto (sin vincular)',
      cancelCallback: `rmb_pick_cancel:${tempId}`
    });
    if (messageId) {
      await editTelegramMessageText(token, chatId, messageId, promptText, { reply_markup: kb });
    } else {
      await sendTelegramMessage(token, chatId, promptText, { reply_markup: kb });
    }
    return;
  }

  // 8c. Cancel pending image reimbursement picker: rmb_pick_cancel:<tempId>
  if (data.startsWith('rmb_pick_cancel:')) {
    const [, tempId] = data.split(':');
    const pending = pendingImageReimbursements.get(tempId);
    pendingImageReimbursements.delete(tempId);
    await answerTelegramCallbackQuery(token, queryId, 'Operación cancelada.');
    if (messageId) {
      if (pending?.convertFromTxId) {
        const tx = getTransactionById(pending.convertFromTxId);
        if (tx) {
          await editTelegramMessageText(token, chatId, messageId, formatTransactionReceipt(tx), {
            reply_markup: buildReceiptKeyboard(tx.id, false, {
              showTransferAction: !tx.is_credit_note,
              showLinkToExpenseAction: tx.type === 'ingreso' && !tx.is_credit_note
            })
          });
          return;
        }
      }
      await editTelegramMessageText(token, chatId, messageId, '❌ _Carga de reintegro cancelada._');
    }
    return;
  }

  // 8d. Pick parent expense (or 0 = loose reimbursement) for image reimbursement: rmb_pick:<tempId>:<parentId>
  if (data.startsWith('rmb_pick:')) {
    const [, tempId, parentIdStr] = data.split(':');
    const parentId = Number(parentIdStr);
    const pending = pendingImageReimbursements.get(tempId);
    if (!pending) {
      await answerTelegramCallbackQuery(token, queryId, 'La operación expiró o ya fue completada.');
      if (messageId) {
        await editTelegramMessageText(token, chatId, messageId, 'ℹ️ _Esta operación ya no está disponible._');
      }
      return;
    }

    let parentTx = null;
    if (parentId > 0) {
      const stats = getParentReimbursementStats(parentId);
      if (!stats || stats.parent.type !== 'gasto' || stats.parent.is_credit_note === 1) {
        await answerTelegramCallbackQuery(token, queryId, 'Gasto original no válido.', true);
        return;
      }
      if (pending.amount > stats.remaining + 0.01) {
        await answerTelegramCallbackQuery(
          token,
          queryId,
          `El reintegro supera el restante (${formatMoney(stats.remaining, stats.parent.currency || 'ARS')}).`,
          true
        );
        return;
      }
      parentTx = stats.parent;
    }

    pendingImageReimbursements.delete(tempId);

    if (pending.convertFromTxId) {
      const existing = getTransactionById(pending.convertFromTxId);
      if (!existing) {
        await answerTelegramCallbackQuery(token, queryId, 'El movimiento ya no existe.', true);
        return;
      }
      const nextDesc = parentTx ? `Reintegro ${parentTx.description}` : existing.description;
      const nextCat = parentTx ? (parentTx.category_id || existing.category_id) : existing.category_id;
      const nextSub = parentTx ? (parentTx.subdivision_id || existing.subdivision_id) : existing.subdivision_id;

      db.prepare(`
        UPDATE transactions
        SET is_credit_note = 1,
            parent_transaction_id = ?,
            category_id = ?,
            subdivision_id = ?,
            description = ?
        WHERE id = ?
      `).run(parentTx ? parentTx.id : null, nextCat, nextSub, nextDesc, existing.id);

      const updatedTx = getTransactionById(existing.id);
      if (updatedTx) {
        notifyTransactionChange({ action: 'update', transaction: updatedTx });
      }
      await answerTelegramCallbackQuery(token, queryId, parentTx ? 'Reintegro vinculado.' : 'Marcado como reintegro suelto.');
      if (messageId && updatedTx) {
        await editTelegramMessageText(token, chatId, messageId, formatCreditNoteReceipt(updatedTx, parentTx), {
          reply_markup: buildReceiptKeyboard(updatedTx.id, false)
        });
      }
      return;
    }

    const destAccount = pending.targetAccountId
      ? db.prepare('SELECT id, name FROM accounts WHERE id = ?').get(pending.targetAccountId)
      : null;
    const effectiveDesc = parentTx ? `Reintegro ${parentTx.description}` : pending.description;
    const effectiveCurrency = parentTx?.currency || pending.currency || 'ARS';

    const tx = insertTransaction({
      type: 'ingreso',
      is_credit_note: 1,
      parent_transaction_id: parentTx ? parentTx.id : null,
      amount: roundMoney(Number(pending.amount), effectiveCurrency),
      date: pending.date,
      time: pending.time,
      category_id: parentTx ? (parentTx.category_id || null) : pending.categoryId,
      subdivision_id: parentTx ? (parentTx.subdivision_id || null) : pending.subdivisionId,
      description: effectiveDesc,
      payment_method: destAccount?.name || pending.paymentMethod || parentTx?.payment_method || 'Sin identificar',
      account_id: destAccount?.id || (parentTx?.account_id || null),
      is_microexpense: parentTx ? (parentTx.is_microexpense ? 1 : 0) : pending.isMicroexpense,
      currency: effectiveCurrency,
      receipt_url: pending.receiptUrl || null
    });

    let receipt = formatCreditNoteReceipt(tx, parentTx);
    if (pending.extraFooter) receipt += pending.extraFooter;
    await answerTelegramCallbackQuery(token, queryId, 'Reintegro registrado.');
    if (messageId) {
      await editTelegramMessageText(token, chatId, messageId, receipt, {
        reply_markup: buildReceiptKeyboard(tx.id, false)
      });
    } else {
      await sendTelegramMessage(token, chatId, receipt, {
        reply_markup: buildReceiptKeyboard(tx.id, false)
      });
    }
    return;
  }

  // 8e. Cancel pending reimbursement prompt: rmb_cancel_<txId>
  if (data.startsWith('rmb_cancel_')) {
    pendingReimbursementByChat.delete(String(chatId));
    await answerTelegramCallbackQuery(token, queryId, 'Reintegro cancelado');
    if (messageId) {
      await editTelegramMessageText(token, chatId, messageId, 'ℹ️ _Carga de reintegro cancelada._');
    }
    return;
  }

  // 8f. Start reimbursement flow from expense receipt: rmb_<txId>
  if (data.startsWith('rmb_')) {
    const txId = Number(data.slice(4));
    const stats = getParentReimbursementStats(txId);
    if (!stats || stats.parent.type !== 'gasto' || stats.parent.is_credit_note === 1) {
      await answerTelegramCallbackQuery(token, queryId, 'Gasto no válido para reintegro.', true);
      return;
    }
    if (stats.remaining <= 0.01) {
      await answerTelegramCallbackQuery(token, queryId, 'Este gasto ya fue reintegrado al 100%.', true);
      return;
    }

    pendingReimbursementByChat.set(String(chatId), {
      parentTxId: txId,
      expiresAt: Date.now() + 5 * 60 * 1000
    });
    await answerTelegramCallbackQuery(token, queryId);
    const currency = stats.parent.currency || 'ARS';
    await sendTelegramMessage(
      token,
      chatId,
      `↩️ *Registrar reintegro para:* _"${stats.parent.description}"_\nRestante reintegrable: *${formatMoney(stats.remaining, currency)}*\n\nRespondé indicando el *monto* y la *cuenta destino* (ej. \`15000 Uala\` o \`todo Mercado Pago\`), o enviá la *foto/PDF* del comprobante.`,
      {
        reply_markup: {
          inline_keyboard: [[{ text: '❌ Cancelar', callback_data: `rmb_cancel_${txId}` }]]
        }
      }
    );
    return;
  }

  // Default ack
  await answerTelegramCallbackQuery(token, queryId);
}

// Long polling loop
async function pollingLoop(token, authorizedChatId, signal) {
  console.log(`[TelegramBot] Iniciando Long Polling para @${botUsername}...`);

  while (!signal.aborted) {
    try {
      const url = `https://api.telegram.org/bot${token}/getUpdates?offset=${currentOffset}&timeout=30`;
      const res = await fetch(url, { signal });

      if (!res.ok) {
        if (res.status === 409) {
          lastError = 'Conflicto (409): Otra instancia del bot ya esta ejecutandose.';
          console.warn('[TelegramBot]', lastError);
          await abortableSleep(6000, signal);
          continue;
        }
        await abortableSleep(4000, signal);
        continue;
      }

      const data = await res.json();
      if (data.ok && Array.isArray(data.result)) {
        for (const update of data.result) {
          // Immediately advance offset so Telegram marks update as received
          currentOffset = Math.max(currentOffset, update.update_id + 1);

          // Deduplicate by update_id
          if (processedUpdateIds.has(update.update_id)) {
            continue;
          }
          trackId(processedUpdateIds, update.update_id);

          // Handle incoming callback query (button clicks)
          if (update.callback_query) {
            await handleTelegramCallbackQuery(update.callback_query, token, authorizedChatId);
            continue;
          }

          if (update.message) {
            const chatId = String(update.message.chat?.id || update.message.from?.id || '');
            const msgId = update.message.message_id;
            const dedupKey = `${chatId}:${msgId}`;

            // Deduplicate by message_id
            if (processedMessageIds.has(dedupKey)) {
              continue;
            }
            trackId(processedMessageIds, dedupKey);

            await handleTelegramMessage(update.message, token, authorizedChatId);
          }
        }
      }
    } catch (err) {
      if (signal.aborted) break;
      // Network interruption backoff with abortable sleep
      await abortableSleep(4000, signal);
    }
  }

  console.log('[TelegramBot] Long Polling detenido.');
}

// Start Telegram Bot Service
export async function startTelegramBot() {
  const { token, chatId, enabled } = getTelegramSettings();

  if (!enabled || !token) {
    isRunning = false;
    botUsername = null;
    return { running: false, reason: 'disabled_or_no_token' };
  }

  if (isRunning) {
    return { running: true, bot_username: botUsername };
  }

  if (isStarting) {
    return { running: false, reason: 'already_starting' };
  }

  isStarting = true;

  try {
    // Ensure any previously active loop is completely terminated
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    if (activeLoopPromise) {
      try {
        await Promise.race([
          activeLoopPromise,
          new Promise(r => setTimeout(r, 2000))
        ]);
      } catch (_) {}
      activeLoopPromise = null;
    }

    // Verify token first
    const test = await testTelegramToken(token);
    if (!test.success) {
      lastError = test.error;
      isRunning = false;
      console.error('[TelegramBot] Error verificando token:', test.error);
      if (!/unauthorized|401/i.test(String(test.error || ''))) {
        scheduleTelegramReconnect(30000);
      }
      return { running: false, error: test.error };
    }

    clearTelegramReconnectTimer();
    botUsername = test.bot?.username || 'bot';
    lastError = null;
    isRunning = true;
    activeAbortController = new AbortController();

    // Sync autocomplete commands with Telegram Bot API
    syncTelegramBotCommands(token).catch(() => {});

    // Run in background without blocking caller, tracking promise
    activeLoopPromise = pollingLoop(token, chatId, activeAbortController.signal)
      .catch((err) => {
        console.error('[TelegramBot] Error en loop:', err);
      })
      .finally(() => {
        isRunning = false;
        activeLoopPromise = null;
      });

    // Start due date reminder scheduler
    startReminderScheduler();

    return { running: true, bot_username: botUsername };
  } finally {
    isStarting = false;
  }
}

// Stop Telegram Bot Service
export async function stopTelegramBot() {
  clearTelegramReconnectTimer();
  stopReminderScheduler();

  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
  isRunning = false;
  botUsername = null;

  if (activeLoopPromise) {
    try {
      await Promise.race([
        activeLoopPromise,
        new Promise(r => setTimeout(r, 2000))
      ]);
    } catch (_) {}
    activeLoopPromise = null;
  }

  return { running: false };
}

// Restart Telegram Bot Service
export async function restartTelegramBot() {
  await stopTelegramBot();
  await new Promise(r => setTimeout(r, 500));
  return await startTelegramBot();
}

// Get Bot Status
export function getTelegramBotStatus() {
  const { token, chatId, enabled } = getTelegramSettings();
  return {
    running: isRunning,
    bot_username: botUsername,
    has_token: Boolean(token && token.length > 5),
    authorized_chat_id: chatId || null,
    enabled,
    error: lastError
  };
}
