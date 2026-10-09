import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from '../db.js';
import { resolveTransactionAccount } from '../utils/paymentMethods.js';
import { parseReceiptWithGemini } from './geminiParser.js';

function formatMoney(amount) {
  try {
    return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2 }).format(amount || 0);
  } catch {
    return `$${Number(amount || 0).toLocaleString('es-AR')}`;
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.resolve(__dirname, '../../uploads');

let isRunning = false;
let abortController = null;
let botUsername = null;
let lastError = null;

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
  const options = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  };
  if (signal) options.signal = signal;

  const res = await fetch(url, options);
  const data = await res.json();
  return data;
}

// Send Telegram Message
export async function sendTelegramMessage(token, chatId, text, options = {}) {
  try {
    return await callTelegram(token, 'sendMessage', {
      chat_id: chatId,
      text,
      parse_mode: 'Markdown',
      ...options
    });
  } catch (err) {
    console.error('Error enviando mensaje de Telegram:', err.message);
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

// Heuristic parsing for text messages
function parseTextMessage(text) {
  const clean = text.trim();
  const isIncome = clean.startsWith('+') || /^(ingreso|cobro|sueldo|honorarios)/i.test(clean);
  const stripped = clean.replace(/^\+/, '').trim();

  // Find numeric amount: allows $5000, 5000, 50.000, 50000, 5000,50
  const matchAmount = stripped.match(/(?:\$?\s*)(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?)/);
  if (!matchAmount) return null;

  let rawAmount = matchAmount[1].replace(/\./g, '').replace(',', '.');
  const amount = parseFloat(rawAmount);
  if (isNaN(amount) || amount <= 0) return null;

  // Extract description removing the amount
  let description = stripped.replace(matchAmount[0], '').trim();
  description = description.replace(/^(\$|de|en|por)\s+/i, '').trim();

  // Detect payment method keywords
  let paymentMethod = 'Mercado Pago';
  if (/d[eé]bito/i.test(description)) {
    paymentMethod = 'Tarjeta de Débito';
    description = description.replace(/d[eé]bito/i, '').trim();
  } else if (/cr[eé]dito/i.test(description)) {
    paymentMethod = 'Tarjeta de Crédito';
    description = description.replace(/cr[eé]dito/i, '').trim();
  } else if (/efectivo/i.test(description)) {
    paymentMethod = 'Efectivo';
    description = description.replace(/efectivo/i, '').trim();
  } else if (/lemon/i.test(description)) {
    paymentMethod = 'Lemon';
    description = description.replace(/lemon/i, '').trim();
  } else if (/galicia/i.test(description)) {
    paymentMethod = 'Banco Galicia';
    description = description.replace(/galicia/i, '').trim();
  } else if (/santander/i.test(description)) {
    paymentMethod = 'Banco Santander';
    description = description.replace(/santander/i, '').trim();
  } else if (/bbva/i.test(description)) {
    paymentMethod = 'Banco BBVA';
    description = description.replace(/bbva/i, '').trim();
  } else if (/mp|mercado\s*pago/i.test(description)) {
    paymentMethod = 'Mercado Pago';
    description = description.replace(/mp|mercado\s*pago/i, '').trim();
  }

  // Cleanup description
  description = description.replace(/^(en|con|de|por)\s+/i, '').trim();
  if (!description) {
    description = isIncome ? 'Ingreso registrado' : 'Gasto registrado';
  }

  // Best-effort category matching
  let categoryId = null;
  let subdivisionId = null;
  const targetType = isIncome ? 'ingreso' : 'gasto';

  try {
    const cats = db.prepare('SELECT id, name FROM categories WHERE type = ?').all(targetType);
    for (const c of cats) {
      if (new RegExp(c.name, 'i').test(description)) {
        categoryId = c.id;
        break;
      }
    }

    if (!categoryId && cats.length > 0) {
      // Common keywords
      if (/super|coto|dia|carrefour|chino|almacen|verduleria|panaderia/i.test(description)) {
        const foodCat = cats.find(c => /aliment|comida|super/i.test(c.name));
        if (foodCat) categoryId = foodCat.id;
      } else if (/farmacia|medic|remedio|salud/i.test(description)) {
        const healthCat = cats.find(c => /salud|farmacia/i.test(c.name));
        if (healthCat) categoryId = healthCat.id;
      } else if (/uber|cabify|taxi|nafta|combustible|colectivo|sube/i.test(description)) {
        const transCat = cats.find(c => /transporte|auto|viaje/i.test(c.name));
        if (transCat) categoryId = transCat.id;
      }
    }

    if (!categoryId && cats.length > 0) {
      categoryId = cats[0].id;
    }
  } catch {
    // Ignore category matching errors
  }

  // Detect microexpense (under 5000 or typical impulse words)
  const isMicro = amount <= 5000 || /caf[eé]|kiosco|alfajor|golosina|propina|snack/i.test(description);

  return {
    type: targetType,
    amount,
    description,
    payment_method: paymentMethod,
    category_id: categoryId,
    subdivision_id: subdivisionId,
    is_microexpense: isMicro ? 1 : 0
  };
}

// Insert transaction into SQLite database
function insertTransaction(data) {
  const date = data.date || new Date().toISOString().split('T')[0];
  const time = data.time || new Date().toTimeString().slice(0, 5);

  const resolved = resolveTransactionAccount(data.account_id, data.payment_method);
  let finalPaymentMethod = data.payment_method ? String(data.payment_method).trim() : 'Mercado Pago';
  if (resolved.accountId && !finalPaymentMethod) {
    const acc = db.prepare('SELECT name FROM accounts WHERE id = ?').get(resolved.accountId);
    if (acc) finalPaymentMethod = acc.name;
  }

  const stmt = db.prepare(`
    INSERT INTO transactions (
      type, amount, date, time, category_id, subdivision_id,
      description, payment_method, is_microexpense, receipt_url, account_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const info = stmt.run(
    data.type,
    Number(data.amount),
    date,
    time,
    data.category_id || null,
    data.subdivision_id || null,
    data.description || (data.type === 'ingreso' ? 'Ingreso registrado' : 'Gasto registrado'),
    finalPaymentMethod,
    data.is_microexpense ? 1 : 0,
    data.receipt_url || null,
    resolved.accountId || null
  );

  return db.prepare(`
    SELECT t.*, c.name as category_name, s.name as subdivision_name
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id
    LEFT JOIN subdivisions s ON t.subdivision_id = s.id
    WHERE t.id = ?
  `).get(info.lastInsertRowid);
}

// Process a single Telegram update message
async function handleTelegramMessage(message, token, authorizedChatId) {
  const chatId = String(message.chat?.id || message.from?.id || '');
  const text = message.text ? message.text.trim() : '';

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

Podes registrar gastos o ingresos al instante desde tu celular:

💬 *Ejemplos de texto:*
• \`Coto 35000 debito\`
• \`Almuerzo 8500 comida\`
• \`Farmacia 14200\`
• \`+ 150000 cobro freelance\` _(ingreso)_

📸 *Comprobantes y Tickets:*
Enviame una foto de un ticket de compra o una captura de Mercado Pago y la extraigo con IA.

📊 *Consultas rapidas:*
• /resumen - Ver ingresos, gastos y balance de este mes
• /ayuda - Mostrar este mensaje de asistencia`;

    await sendTelegramMessage(token, chatId, welcomeText);
    return;
  }

  if (text.startsWith('/resumen') || text.startsWith('/saldo')) {
    const currentMonth = new Date().toISOString().slice(0, 7);
    const incRow = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'ingreso' AND strftime('%Y-%m', date) = ?").get(currentMonth);
    const expRow = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'gasto' AND strftime('%Y-%m', date) = ?").get(currentMonth);
    const countRow = db.prepare("SELECT COUNT(*) as count FROM transactions WHERE strftime('%Y-%m', date) = ?").get(currentMonth);

    const inc = incRow?.total || 0;
    const exp = expRow?.total || 0;
    const balance = inc - exp;

    const summaryText = `📊 *Resumen de ${currentMonth}*

🟢 *Ingresos:* ${formatMoney(inc)}
🔴 *Gastos:* ${formatMoney(exp)}
⚖️ *Balance Neto:* ${balance >= 0 ? '🟢 ' : '🔴 '}${formatMoney(balance)}

📝 *Movimientos registrados:* ${countRow?.count || 0}`;

    await sendTelegramMessage(token, chatId, summaryText);
    return;
  }

  // Handle Photos / Receipts
  if (Array.isArray(message.photo) && message.photo.length > 0) {
    await sendTelegramMessage(token, chatId, '🔍 _Analizando comprobante con IA, aguarda un momento..._');
    try {
      // Pick highest resolution photo
      const bestPhoto = message.photo[message.photo.length - 1];
      const fileRes = await callTelegram(token, 'getFile', { file_id: bestPhoto.file_id });

      if (!fileRes.ok || !fileRes.result?.file_path) {
        throw new Error('No se pudo descargar la imagen desde Telegram.');
      }

      const fileUrl = `https://api.telegram.org/file/bot${token}/${fileRes.result.file_path}`;
      const imgFetch = await fetch(fileUrl);
      const arrayBuffer = await imgFetch.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);

      // Save locally in uploads/
      if (!fs.existsSync(uploadsDir)) {
        fs.mkdirSync(uploadsDir, { recursive: true });
      }
      const filename = `comprobante-tg-${Date.now()}.jpg`;
      const filePath = path.join(uploadsDir, filename);
      fs.writeFileSync(filePath, buffer);

      // Parse with Gemini Vision
      const aiResult = await parseReceiptWithGemini({
        imageBuffer: buffer,
        mimeType: 'image/jpeg'
      });

      const extracted = aiResult.extracted || {};
      const tx = insertTransaction({
        type: extracted.type || 'gasto',
        amount: extracted.amount || 0,
        date: extracted.date || new Date().toISOString().split('T')[0],
        time: extracted.time || new Date().toTimeString().slice(0, 5),
        description: extracted.description || 'Comprobante Telegram',
        payment_method: extracted.payment_method || 'Mercado Pago',
        category_id: extracted.category_id || null,
        subdivision_id: extracted.subdivision_id || null,
        is_microexpense: extracted.is_microexpense ? 1 : 0,
        receipt_url: `/uploads/${filename}`
      });

      const successMsg = `✅ *Comprobante procesado y guardado*

📝 *Concepto:* ${tx.description}
💵 *Monto:* ${formatMoney(tx.amount)}
🏷️ *Categoria:* ${tx.category_name || 'General'}
💳 *Medio:* ${tx.payment_method}
📅 *Fecha:* ${tx.date}`;

      await sendTelegramMessage(token, chatId, successMsg);
      return;
    } catch (err) {
      console.error('Error procesando foto de Telegram:', err);
      await sendTelegramMessage(token, chatId, `⚠️ *No se pudo procesar la imagen:* ${err.message}`);
      return;
    }
  }

  // Handle regular text message
  if (text) {
    const parsed = parseTextMessage(text);
    if (!parsed) {
      await sendTelegramMessage(
        token,
        chatId,
        '❓ *No pude entender el monto.*\n\nPor favor envialo con el formato:\n`Comercio 15000 debito` o `+ 80000 cobro`'
      );
      return;
    }

    const tx = insertTransaction(parsed);
    const isInc = tx.type === 'ingreso';

    const reply = `✅ *Movimiento guardado exitosamente*

📝 *Concepto:* ${tx.description}
💵 *Monto:* ${isInc ? '+' : '-'}${formatMoney(tx.amount)}
🏷️ *Tipo:* ${isInc ? 'Ingreso' : 'Gasto'}
📁 *Categoria:* ${tx.category_name || 'Sin categoria'}
💳 *Medio:* ${tx.payment_method}
📅 *Fecha:* ${tx.date}`;

    await sendTelegramMessage(token, chatId, reply);
  }
}

// Long polling loop
async function pollingLoop(token, authorizedChatId, signal) {
  let offset = 0;
  console.log(`[TelegramBot] Iniciando Long Polling para @${botUsername}...`);

  while (!signal.aborted) {
    try {
      const url = `https://api.telegram.org/bot${token}/getUpdates?offset=${offset}&timeout=30`;
      const res = await fetch(url, { signal });

      if (!res.ok) {
        if (res.status === 409) {
          lastError = 'Conflicto (409): Otra instancia del bot ya esta ejecutandose.';
          console.warn('[TelegramBot]', lastError);
          await new Promise(r => setTimeout(r, 6000));
          continue;
        }
        await new Promise(r => setTimeout(r, 4000));
        continue;
      }

      const data = await res.json();
      if (data.ok && Array.isArray(data.result)) {
        for (const update of data.result) {
          if (update.message) {
            await handleTelegramMessage(update.message, token, authorizedChatId);
          }
          offset = update.update_id + 1;
        }
      }
    } catch (err) {
      if (signal.aborted) break;
      // Network interruption backoff
      await new Promise(r => setTimeout(r, 4000));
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

  // Verify token first
  const test = await testTelegramToken(token);
  if (!test.success) {
    lastError = test.error;
    isRunning = false;
    console.error('[TelegramBot] Error verificando token:', test.error);
    return { running: false, error: test.error };
  }

  botUsername = test.bot?.username || 'bot';
  lastError = null;
  isRunning = true;
  abortController = new AbortController();

  // Run in background without blocking
  pollingLoop(token, chatId, abortController.signal).catch((err) => {
    console.error('[TelegramBot] Error en loop:', err);
    isRunning = false;
  });

  return { running: true, bot_username: botUsername };
}

// Stop Telegram Bot Service
export function stopTelegramBot() {
  if (abortController) {
    abortController.abort();
    abortController = null;
  }
  isRunning = false;
  botUsername = null;
  return { running: false };
}

// Restart Telegram Bot Service
export async function restartTelegramBot() {
  stopTelegramBot();
  // Small pause to let previous connection abort cleanly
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
