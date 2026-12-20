import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  normalizeLocalLmStudioUrl,
  parseNvidiaSmiOutput,
  parseEstimatedVramMb,
  ensureLmStudioVisionModelLoaded,
  callLmStudioVision
} from './lmStudioVision.js';
import {
  parseReceiptWithGemini,
  resolveKnownPaymentMethod,
  normalizeExtractedReceipt
} from './geminiParser.js';
import {
  processTelegramReceiptFile,
  sendTelegramMessage,
  pendingImageReimbursements,
  pendingTransfers
} from './telegramBot.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.resolve(__dirname, '../../uploads');

describe('LM Studio Vision & VRAM Guardrails', () => {
  it('normalizes valid localhost URLs and rejects external hosts', () => {
    assert.equal(normalizeLocalLmStudioUrl('http://127.0.0.1:1234'), 'http://127.0.0.1:1234/v1');
    assert.equal(
      normalizeLocalLmStudioUrl('http://localhost:1234/v1/chat/completions'),
      'http://localhost:1234/v1'
    );
    assert.throws(() => normalizeLocalLmStudioUrl('https://api.evil.com/v1'), /localhost o 127\.0\.0\.1/i);
  });

  it('parses nvidia-smi and lms estimate-only outputs accurately', () => {
    const vram = parseNvidiaSmiOutput('NVIDIA GeForce RTX 3080, 10240, 1289, 8765\n');
    assert.deepEqual(vram, {
      available: true,
      gpuName: 'NVIDIA GeForce RTX 3080',
      totalMb: 10240,
      freeMb: 1289,
      usedMb: 8765,
      source: 'nvidia-smi'
    });

    assert.equal(parseEstimatedVramMb('Estimated GPU Memory:   7.49 GiB'), 7670);
    assert.equal(parseEstimatedVramMb('Estimated GPU Memory: 512 MiB'), 512);
  });

  it('reuses already-loaded VLM model without calling lms load', async () => {
    let cliCalled = false;
    const fakeFetch = async (url) => {
      if (url.endsWith('/api/v0/models')) {
        return {
          ok: true,
          json: async () => ({
            data: [
              { id: 'google/gemma-4-12b-qat', type: 'vlm', state: 'loaded' }
            ]
          })
        };
      }
      throw new Error('Unexpected fetch: ' + url);
    };
    const fakeExec = async () => {
      cliCalled = true;
      return { stdout: '[]', stderr: '' };
    };

    const res = await ensureLmStudioVisionModelLoaded({
      baseUrl: 'http://127.0.0.1:1234/v1',
      fetchImpl: fakeFetch,
      execRunner: fakeExec
    });

    assert.equal(res.ok, true);
    assert.equal(res.model, 'google/gemma-4-12b-qat');
    assert.equal(res.wasLoadedNow, false);
    assert.equal(cliCalled, true); // Only lms ls --json, never lms load
  });

  it('blocks auto-load when free VRAM is insufficient for estimated model size', async () => {
    const executedArgs = [];
    const fakeFetch = async (url) => {
      if (url.endsWith('/api/v0/models')) {
        return {
          ok: true,
          json: async () => ({
            data: [
              { id: 'google/gemma-4-12b-qat', type: 'vlm', state: 'not-loaded' }
            ]
          })
        };
      }
      return { ok: false };
    };
    const fakeExec = async (cmd, args) => {
      executedArgs.push({ cmd, args });
      if (cmd.includes('nvidia-smi')) {
        return { stdout: 'NVIDIA GeForce RTX 3080, 10240, 1289, 8765\n', stderr: '' };
      }
      if (args.includes('ls')) {
        return {
          stdout: JSON.stringify([{ modelKey: 'google/gemma-4-12b-qat', vision: true, sizeBytes: 7151067268 }]),
          stderr: ''
        };
      }
      if (args.includes('--estimate-only')) {
        return {
          stdout: 'Estimated GPU Memory:   7.49 GiB\nEstimate: This model may be loaded.',
          stderr: ''
        };
      }
      throw new Error('Should NOT call lms load when VRAM is insufficient!');
    };

    const res = await ensureLmStudioVisionModelLoaded({
      baseUrl: 'http://127.0.0.1:1234/v1',
      autoLoad: true,
      fetchImpl: fakeFetch,
      execRunner: fakeExec
    });

    assert.equal(res.ok, false);
    assert.match(res.reason, /VRAM insuficiente/i);
    assert.equal(executedArgs.some((c) => c.args.includes('load') && !c.args.includes('--estimate-only')), false);
  });

  it('auto-loads model with --ttl when free VRAM is sufficient', async () => {
    const loadCalls = [];
    const fakeFetch = async () => ({
      ok: true,
      json: async () => ({
        data: [{ id: 'google/gemma-4-12b-qat', type: 'vlm', state: 'not-loaded' }]
      })
    });
    const fakeExec = async (cmd, args) => {
      if (cmd.includes('nvidia-smi')) {
        return { stdout: 'NVIDIA GeForce RTX 3080, 10240, 9200, 1040\n', stderr: '' };
      }
      if (args.includes('ls')) {
        return {
          stdout: JSON.stringify([{ modelKey: 'google/gemma-4-12b-qat', vision: true, sizeBytes: 7151067268 }]),
          stderr: ''
        };
      }
      if (args.includes('--estimate-only')) {
        return { stdout: 'Estimated GPU Memory:   7.49 GiB', stderr: '' };
      }
      if (args[0] === 'load') {
        loadCalls.push(args);
        return { stdout: 'Model loaded', stderr: '' };
      }
      return { stdout: '', stderr: '' };
    };

    const res = await ensureLmStudioVisionModelLoaded({
      baseUrl: 'http://127.0.0.1:1234/v1',
      autoLoad: true,
      ttlSeconds: 300,
      fetchImpl: fakeFetch,
      execRunner: fakeExec
    });

    assert.equal(res.ok, true);
    assert.equal(res.model, 'google/gemma-4-12b-qat');
    assert.equal(res.wasLoadedNow, true);
    assert.equal(loadCalls.length, 1);
    assert.ok(loadCalls[0].includes('--ttl'));
    assert.ok(loadCalls[0].includes('300'));
  });
});

describe('Receipt Vision Routing & Fallback (Gemini <-> LM Studio)', () => {
  const sampleBuf = Buffer.from('fake-image-bytes');

  it('uses LM Studio when configured as primary for images', async () => {
    const res = await parseReceiptWithGemini({
      imageBuffer: sampleBuf,
      mimeType: 'image/png',
      deps: {
        visionProvider: 'lmstudio',
        fallbackEnabled: true,
        ensureLmStudioVisionModelLoaded: async () => ({
          ok: true,
          model: 'google/gemma-4-12b-qat',
          wasLoadedNow: false,
          baseUrl: 'http://127.0.0.1:1234/v1'
        }),
        callLmStudioVision: async () => ({
          type: 'gasto',
          amount: 14500.5,
          currency: 'ARS',
          date: '2026-11-15',
          description: 'Farmacity',
          payment_method: 'Mercado Pago'
        }),
        runGeminiVision: async () => {
          throw new Error('Gemini should not be called');
        }
      }
    });

    assert.equal(res.success, true);
    assert.equal(res.provider_used, 'lmstudio');
    assert.equal(res.model_used, 'google/gemma-4-12b-qat');
    assert.equal(res.fallback_used, false);
    assert.equal(res.extracted.amount, 14500.5);
  });

  it('skips LM Studio and falls back to Gemini directly for PDF files', async () => {
    let lmCalled = false;
    const res = await parseReceiptWithGemini({
      imageBuffer: sampleBuf,
      mimeType: 'application/pdf',
      customApiKey: 'AIzaTestKey123456',
      deps: {
        visionProvider: 'lmstudio',
        fallbackEnabled: true,
        ensureLmStudioVisionModelLoaded: async () => {
          lmCalled = true;
          return { ok: true };
        },
        runGeminiVision: async () => ({
          modelUsed: 'gemini-flash-latest',
          parsed: {
            type: 'gasto',
            amount: 82000,
            currency: 'ARS',
            description: 'Edenor'
          }
        })
      }
    });

    assert.equal(lmCalled, false);
    assert.equal(res.success, true);
    assert.equal(res.provider_used, 'gemini');
    assert.equal(res.fallback_used, true);
    assert.equal(res.extracted.description, 'Edenor');
  });

  it('falls back from Gemini to LM Studio when Gemini fails on an image', async () => {
    const res = await parseReceiptWithGemini({
      imageBuffer: sampleBuf,
      mimeType: 'image/jpeg',
      customApiKey: 'AIzaTestKey123456',
      deps: {
        visionProvider: 'gemini',
        fallbackEnabled: true,
        runGeminiVision: async () => {
          throw new Error('429 Resource Exhausted');
        },
        ensureLmStudioVisionModelLoaded: async () => ({
          ok: true,
          model: 'google/gemma-4-e4b',
          wasLoadedNow: true,
          baseUrl: 'http://127.0.0.1:1234/v1'
        }),
        callLmStudioVision: async () => ({
          type: 'gasto',
          amount: 3200,
          currency: 'ARS',
          description: 'Café Martínez',
          is_microexpense: true
        })
      }
    });

    assert.equal(res.success, true);
    assert.equal(res.provider_used, 'lmstudio');
    assert.equal(res.fallback_used, true);
    assert.equal(res.auto_loaded, true);
    assert.equal(res.extracted.amount, 3200);
  });
});

describe('Telegram Receipt Error & Currency Handling', () => {
  const createdFiles = [];

  afterEach(() => {
    for (const f of createdFiles) {
      try {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch {}
    }
    createdFiles.length = 0;
  });

  it('does not insert a $0 transaction when AI parsing fails', async () => {
    const sentMessages = [];
    let insertCalled = false;

    await processTelegramReceiptFile({
      token: 'fake-token',
      chatId: '12345',
      fileId: 'file-1',
      ext: '.pdf',
      effectiveMime: 'application/pdf',
      messageDateInfo: { date: '2026-11-15', time: '21:50' },
      fallbackDescription: 'Factura PDF',
      errorLabel: 'el comprobante',
      deps: {
        sendTelegramMessage: async (_t, _c, text) => {
          sentMessages.push(text);
        },
        callTelegram: async () => ({ ok: true, result: { file_path: 'docs/factura.pdf' } }),
        fetchImpl: async () => ({ arrayBuffer: async () => Buffer.from('pdf-bytes') }),
        parseReceiptWithGemini: async () => ({
          success: false,
          message: 'LM Studio no soporta PDFs y no hay Gemini API Key.'
        }),
        insertTransaction: (tx) => {
          insertCalled = true;
          return tx;
        }
      }
    });

    assert.equal(insertCalled, false);
    assert.ok(sentMessages.some((m) => m.includes('No se pudo procesar el comprobante')));
    // Cleanup uploaded test file if any was created during the run
    if (fs.existsSync(uploadsDir)) {
      for (const name of fs.readdirSync(uploadsDir)) {
        if (name.startsWith('comprobante-tg-')) {
          const full = path.join(uploadsDir, name);
          const stat = fs.statSync(full);
          if (Date.now() - stat.mtimeMs < 15000) createdFiles.push(full);
        }
      }
    }
  });

  it('passes extracted USD currency through to insertTransaction', async () => {
    let insertedPayload = null;
    const sentMessages = [];

    await processTelegramReceiptFile({
      token: 'fake-token',
      chatId: '12345',
      fileId: 'file-2',
      ext: '.jpg',
      effectiveMime: 'image/jpeg',
      messageDateInfo: { date: '2026-11-15', time: '21:55' },
      fallbackDescription: 'Comprobante USD',
      errorLabel: 'la imagen',
      deps: {
        sendTelegramMessage: async (_t, _c, text) => {
          sentMessages.push(text);
        },
        callTelegram: async () => ({ ok: true, result: { file_path: 'photos/ticket.jpg' } }),
        fetchImpl: async () => ({ arrayBuffer: async () => Buffer.from('jpg-bytes') }),
        parseReceiptWithGemini: async () => ({
          success: true,
          provider_used: 'lmstudio',
          model_used: 'google/gemma-4-12b-qat',
          fallback_used: false,
          extracted: {
            type: 'gasto',
            amount: 49.99,
            currency: 'USD',
            date: '2026-11-15',
            time: '21:55',
            description: 'AWS Hosting',
            payment_method: 'Tarjeta USD'
          }
        }),
        insertTransaction: (tx) => {
          insertedPayload = tx;
          createdFiles.push(path.resolve(__dirname, '../..', tx.receipt_url.replace(/^\//, '')));
          return { id: 999, ...tx };
        }
      }
    });

    assert.ok(insertedPayload);
    assert.equal(insertedPayload.currency, 'USD');
    assert.equal(insertedPayload.amount, 49.99);
    assert.ok(sentMessages.some((m) => m.includes('Procesado localmente con google/gemma-4-12b-qat')));
  });

  it('retries sendTelegramMessage in plain text when Markdown parsing fails', async () => {
    const originalFetch = globalThis.fetch;
    const payloads = [];
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(init.body);
      payloads.push(body);
      if (body.parse_mode === 'Markdown') {
        return {
          json: async () => ({
            ok: false,
            error_code: 400,
            description: "Bad Request: can't parse entities"
          })
        };
      }
      return {
        json: async () => ({ ok: true, result: { message_id: 42 } })
      };
    };

    try {
      const res = await sendTelegramMessage('fake-token', '12345', 'Concepto con _guion_bajo_sin_cerrar');
      assert.equal(res.ok, true);
      assert.equal(payloads.length, 2);
      assert.equal(payloads[0].parse_mode, 'Markdown');
      assert.equal(payloads[1].parse_mode, undefined);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('callLmStudioVision disables reasoning_effort, retries without it on HTTP 400, and detects length exhaustion', async () => {
    const sentBodies = [];
    const parsed = await callLmStudioVision({
      baseUrl: 'http://127.0.0.1:1234/v1',
      model: 'google/gemma-4-12b-qat',
      systemPrompt: 'Extract receipt',
      base64Data: 'ZmFrZQ==',
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(init.body);
        sentBodies.push(body);
        if (body.reasoning_effort !== undefined) {
          return {
            ok: false,
            status: 400,
            statusText: 'Bad Request',
            text: async () => 'Unsupported field: reasoning_effort'
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            choices: [{ finish_reason: 'stop', message: { content: '{"amount": 1500, "description": "Café"}' } }]
          })
        };
      }
    });

    assert.equal(sentBodies.length, 2);
    assert.equal(sentBodies[0].reasoning_effort, 'none');
    assert.equal(sentBodies[1].reasoning_effort, undefined);
    assert.equal(parsed.amount, 1500);

    await assert.rejects(
      () => callLmStudioVision({
        baseUrl: 'http://127.0.0.1:1234/v1',
        model: 'google/gemma-4-12b-qat',
        systemPrompt: 'Extract receipt',
        base64Data: 'ZmFrZQ==',
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          json: async () => ({
            choices: [{ finish_reason: 'length', message: { content: '' } }]
          })
        })
      }),
      /agotó los tokens de contexto/i
    );
  });

  it('resolveKnownPaymentMethod matches only registered accounts/cards and rejects invented names like Tarjeta prepaga', () => {
    const mockDb = {
      prepare: (sql) => ({
        all: () => {
          if (sql.includes('FROM accounts')) {
            return [
              { id: 1, name: 'Efectivo', type: 'cash' },
              { id: 2, name: 'Mercado Pago', type: 'wallet' }
            ];
          }
          if (sql.includes('FROM credit_cards')) {
            return [{ id: 10, name: 'Visa Galicia', brand: 'visa' }];
          }
          return [];
        }
      })
    };

    const mpAlias = resolveKnownPaymentMethod('MP', mockDb);
    assert.equal(mpAlias.identified, true);
    assert.equal(mpAlias.payment_method, 'Mercado Pago');
    assert.equal(mpAlias.account_id, 2);

    const cardBrand = resolveKnownPaymentMethod('Visa', mockDb);
    assert.equal(cardBrand.identified, true);
    assert.equal(cardBrand.payment_method, 'Visa Galicia');
    assert.equal(cardBrand.account_id, null);
    assert.equal(cardBrand.card_id, 10);

    const invented = resolveKnownPaymentMethod('Tarjeta prepaga', mockDb);
    assert.equal(invented.identified, false);
    assert.equal(invented.payment_method, null);
    assert.equal(invented.raw_payment_method, 'Tarjeta prepaga');

    const normalized = normalizeExtractedReceipt({
      type: 'gasto',
      amount: 12000,
      payment_method: 'Tarjeta prepaga'
    }, { dbInstance: mockDb });
    assert.equal(normalized.payment_method_identified, false);
    assert.equal(normalized.payment_method, null);
    assert.equal(normalized.raw_payment_method, 'Tarjeta prepaga');
  });

  it('processTelegramReceiptFile refuses invented card names and asks user to select from existing accounts/cards', async () => {
    const sentPayloads = [];
    let insertedPayload = null;
    const mockDb = {
      prepare: (sql) => ({
        all: () => {
          if (sql.includes('FROM accounts')) {
            return [{ id: 2, name: 'Mercado Pago', type: 'wallet' }];
          }
          if (sql.includes('FROM credit_cards')) {
            return [{ id: 5, name: 'Visa Galicia', brand: 'visa' }];
          }
          return [];
        }
      })
    };

    await processTelegramReceiptFile({
      token: 'fake-token',
      chatId: '999',
      fileId: 'file-unknown-card',
      ext: '.jpg',
      effectiveMime: 'image/jpeg',
      messageDateInfo: { date: '2026-11-17', time: '18:00' },
      fallbackDescription: 'Comprobante',
      errorLabel: 'la imagen',
      deps: {
        dbInstance: mockDb,
        sendTelegramMessage: async (_t, _c, text, options = {}) => {
          sentPayloads.push({ text, options });
        },
        callTelegram: async () => ({ ok: true, result: { file_path: 'photos/ticket.jpg' } }),
        fetchImpl: async () => ({ arrayBuffer: async () => Buffer.from('jpg-bytes') }),
        parseReceiptWithGemini: async () => ({
          success: true,
          provider_used: 'lmstudio',
          model_used: 'google/gemma-4-12b-qat',
          fallback_used: false,
          extracted: {
            type: 'gasto',
            amount: 9500,
            currency: 'ARS',
            date: '2026-11-17',
            time: '18:00',
            description: 'Kiosco Central',
            payment_method: null,
            payment_method_identified: false,
            raw_payment_method: 'Tarjeta prepaga'
          }
        }),
        insertTransaction: (tx) => {
          insertedPayload = tx;
          createdFiles.push(path.resolve(__dirname, '../..', tx.receipt_url.replace(/^\//, '')));
          return { id: 1001, ...tx };
        }
      }
    });

    assert.ok(insertedPayload);
    assert.equal(insertedPayload.payment_method, 'Sin identificar');
    assert.equal(insertedPayload.account_id, undefined);
    const finalMsg = sentPayloads[sentPayloads.length - 1];
    assert.match(finalMsg.text, /No pude identificar una tarjeta o medio de pago registrado/i);
    assert.match(finalMsg.text, /Tarjeta prepaga/);
    const flatCallbacks = finalMsg.options.reply_markup.inline_keyboard.flat().map((b) => b.callback_data);
    assert.ok(flatCallbacks.includes('tx_setmed:1001:acc:2'));
    assert.ok(flatCallbacks.includes('tx_setmed:1001:card:5'));
  });

  it('normalizeExtractedReceipt resolves two distinct accounts as internal transfer and rejects partial/same-account', () => {
    const mockDb = {
      prepare: (sql) => ({
        all: () => {
          if (sql.includes('FROM accounts')) {
            return [
              { id: 3, name: 'Ualá', type: 'wallet' },
              { id: 4, name: 'Supervielle', type: 'bank' }
            ];
          }
          return [];
        }
      })
    };

    const tf = normalizeExtractedReceipt({
      type: 'gasto',
      amount: 200000,
      source_account: 'Uala',
      target_account: 'Supervielle'
    }, { dbInstance: mockDb });
    assert.equal(tf.is_internal_transfer, true);
    assert.equal(tf.source_account_id, 3);
    assert.equal(tf.target_account_id, 4);

    const same = normalizeExtractedReceipt({
      type: 'gasto',
      amount: 5000,
      source_account: 'Ualá',
      target_account: 'Uala'
    }, { dbInstance: mockDb });
    assert.equal(same.is_internal_transfer, false);
  });

  it('processTelegramReceiptFile handles pending reimbursement photo reply, caption reimbursement picker, and image transfers', async () => {
    const existingUploads = new Set(fs.existsSync(uploadsDir) ? fs.readdirSync(uploadsDir) : []);
    const cleanupNewUploads = () => {
      if (!fs.existsSync(uploadsDir)) return;
      for (const f of fs.readdirSync(uploadsDir)) {
        if (!existingUploads.has(f)) {
          try { fs.unlinkSync(path.join(uploadsDir, f)); } catch {}
        }
      }
    };

    const mockDb = {
      prepare: (sql) => ({
        all: () => {
          if (sql.includes('FROM accounts')) {
            return [
              { id: 1, name: 'Efectivo', type: 'cash' },
              { id: 3, name: 'Ualá', type: 'wallet' },
              { id: 4, name: 'Supervielle', type: 'bank' }
            ];
          }
          if (sql.includes('FROM transactions t')) {
            return [
              {
                id: 701,
                description: 'Vacunas gato',
                amount: 85000,
                date: '2026-11-19',
                currency: 'ARS',
                category_id: 1,
                subdivision_id: 2,
                is_microexpense: 0,
                account_id: 3,
                payment_method: 'Ualá',
                reimbursed_amount: 0
              },
              {
                id: 702,
                description: 'Compra Supermercado',
                amount: 50000,
                date: '2026-11-19',
                currency: 'ARS',
                category_id: 1,
                subdivision_id: 3,
                is_microexpense: 0,
                account_id: 4,
                payment_method: 'Supervielle',
                reimbursed_amount: 0
              }
            ];
          }
          return [];
        },
        get: (...args) => {
          if (sql.includes('FROM transactions t') && Number(args[0]) === 701) {
            return {
              id: 701,
              type: 'gasto',
              is_credit_note: 0,
              description: 'Vacunas gato',
              amount: 85000,
              currency: 'ARS',
              category_id: 1,
              subdivision_id: 2,
              is_microexpense: 0,
              account_id: 3,
              account_name: 'Ualá',
              payment_method: 'Ualá'
            };
          }
          if (sql.includes('SUM(amount) as reimbursed')) {
            return { reimbursed: 0 };
          }
          if (sql.includes('FROM accounts WHERE id = ?')) {
            const id = Number(args[0]);
            if (id === 1) return { id: 1, name: 'Efectivo' };
            if (id === 3) return { id: 3, name: 'Ualá' };
            if (id === 4) return { id: 4, name: 'Supervielle' };
          }
          return null;
        }
      })
    };

    try {
      // 1. Path A: Active pendingReimbursement + photo
      const sentPendingMsgs = [];
      let pendingInserted = null;
      await processTelegramReceiptFile({
        token: 't',
        chatId: '1',
        fileId: 'f1',
        ext: '.jpg',
        effectiveMime: 'image/jpeg',
        messageDateInfo: { date: '2026-11-19', time: '18:34' },
        fallbackDescription: 'Comprobante',
        caption: 'en efectivo',
        errorLabel: 'la imagen',
        deps: {
          dbInstance: mockDb,
          pendingReimbursement: { parentTxId: 701, expiresAt: Date.now() + 60000 },
          sendTelegramMessage: async (_t, _c, text, options = {}) => sentPendingMsgs.push({ text, options }),
          callTelegram: async () => ({ ok: true, result: { file_path: 'photos/r1.jpg' } }),
          fetchImpl: async () => ({ arrayBuffer: async () => Buffer.from('jpg') }),
          parseReceiptWithGemini: async () => ({
            success: true,
            provider_used: 'lmstudio',
            model_used: 'google/gemma-4-12b-qat',
            extracted: { type: 'ingreso', amount: 45000, currency: 'ARS', description: 'Transferencia recibida' }
          }),
          insertTransaction: (tx) => {
            pendingInserted = tx;
            return { id: 801, ...tx };
          }
        }
      });
      assert.ok(pendingInserted);
      assert.equal(pendingInserted.is_credit_note, 1);
      assert.equal(pendingInserted.parent_transaction_id, 701);
      assert.equal(pendingInserted.account_id, 1);
      assert.match(sentPendingMsgs[sentPendingMsgs.length - 1].text, /Reintegro guardado exitosamente/i);

      // 2. Path C: Caption reimbursement with no clear match -> picker + loose option
      const sentPickerMsgs = [];
      let pickerInserted = null;
      const beforePickerKeys = new Set(pendingImageReimbursements.keys());
      await processTelegramReceiptFile({
        token: 't',
        chatId: '2',
        fileId: 'f2',
        ext: '.jpg',
        effectiveMime: 'image/jpeg',
        messageDateInfo: { date: '2026-11-19', time: '20:58' },
        fallbackDescription: 'Comprobante',
        caption: 'reintegro amigo',
        errorLabel: 'la imagen',
        deps: {
          dbInstance: mockDb,
          pendingReimbursement: null,
          sendTelegramMessage: async (_t, _c, text, options = {}) => sentPickerMsgs.push({ text, options }),
          callTelegram: async () => ({ ok: true, result: { file_path: 'photos/r2.jpg' } }),
          fetchImpl: async () => ({ arrayBuffer: async () => Buffer.from('jpg') }),
          parseReceiptWithGemini: async () => ({
            success: true,
            provider_used: 'gemini',
            model_used: 'gemini-3.8-flash',
            extracted: { type: 'ingreso', amount: 15000, currency: 'ARS', description: 'Transferencia recibida', payment_method: 'Ualá', payment_method_identified: true, account_id: 3 }
          }),
          insertTransaction: (tx) => {
            pickerInserted = tx;
            return { id: 802, ...tx };
          }
        }
      });
      assert.equal(pickerInserted, null);
      const pickerMsg = sentPickerMsgs[sentPickerMsgs.length - 1];
      const pickerCallbacks = pickerMsg.options.reply_markup.inline_keyboard.flat().map((b) => b.callback_data);
      assert.ok(pickerCallbacks.some((c) => c.startsWith('rmb_pick:') && c.endsWith(':701')));
      assert.ok(pickerCallbacks.some((c) => c.startsWith('rmb_pick:') && c.endsWith(':0')));
      for (const k of pendingImageReimbursements.keys()) {
        if (!beforePickerKeys.has(k)) pendingImageReimbursements.delete(k);
      }

      // 3. Path B: Complete 2-account internal transfer detected from image
      const sentTfMsgs = [];
      let insertedTf = null;
      await processTelegramReceiptFile({
        token: 't',
        chatId: '3',
        fileId: 'f3',
        ext: '.jpg',
        effectiveMime: 'image/jpeg',
        messageDateInfo: { date: '2026-11-19', time: '21:00' },
        fallbackDescription: 'Comprobante',
        caption: '',
        errorLabel: 'la imagen',
        deps: {
          dbInstance: mockDb,
          pendingReimbursement: null,
          sendTelegramMessage: async (_t, _c, text, options = {}) => sentTfMsgs.push({ text, options }),
          callTelegram: async () => ({ ok: true, result: { file_path: 'photos/tf1.jpg' } }),
          fetchImpl: async () => ({ arrayBuffer: async () => Buffer.from('jpg') }),
          parseReceiptWithGemini: async () => ({
            success: true,
            provider_used: 'lmstudio',
            model_used: 'google/gemma-4-12b-qat',
            extracted: {
              type: 'gasto',
              amount: 200000,
              currency: 'ARS',
              description: 'Transferencia a cuenta propia',
              is_internal_transfer: true,
              source_account_id: 3,
              source_account_name: 'Ualá',
              target_account_id: 4,
              target_account_name: 'Supervielle'
            }
          }),
          insertTransfer: (tf) => {
            insertedTf = tf;
            return { id: 901, ...tf, source_account_name: 'Ualá', target_account_name: 'Supervielle', amount_debited: tf.amount, amount_credited: tf.amount };
          }
        }
      });
      assert.ok(insertedTf);
      assert.equal(insertedTf.source_account_id, 3);
      assert.equal(insertedTf.target_account_id, 4);
      assert.equal(insertedTf.amount, 200000);
      assert.match(sentTfMsgs[sentTfMsgs.length - 1].text, /Transferencia interna registrada/i);

      // 4. Path B: Transfer caption with only 1 known account -> prompts for missing target
      const sentAskMsgs = [];
      const beforeTfKeys = new Set(pendingTransfers.keys());
      let shouldNotInsertTf = false;
      await processTelegramReceiptFile({
        token: 't',
        chatId: '4',
        fileId: 'f4',
        ext: '.jpg',
        effectiveMime: 'image/jpeg',
        messageDateInfo: { date: '2026-11-19', time: '21:05' },
        fallbackDescription: 'Comprobante',
        caption: 'transferencia desde Ualá',
        errorLabel: 'la imagen',
        deps: {
          dbInstance: mockDb,
          pendingReimbursement: null,
          sendTelegramMessage: async (_t, _c, text, options = {}) => sentAskMsgs.push({ text, options }),
          callTelegram: async () => ({ ok: true, result: { file_path: 'photos/tf2.jpg' } }),
          fetchImpl: async () => ({ arrayBuffer: async () => Buffer.from('jpg') }),
          parseReceiptWithGemini: async () => ({
            success: true,
            provider_used: 'gemini',
            model_used: 'gemini-3.8-flash',
            extracted: { type: 'gasto', amount: 50000, currency: 'ARS', description: 'Transferencia' }
          }),
          insertTransfer: () => {
            shouldNotInsertTf = true;
            return {};
          }
        }
      });
      assert.equal(shouldNotInsertTf, false);
      const askMsg = sentAskMsgs[sentAskMsgs.length - 1];
      assert.match(askMsg.text, /Hacia qu[eé] cuenta transferiste/i);
      const askCbs = askMsg.options.reply_markup.inline_keyboard.flat().map((b) => b.callback_data);
      assert.ok(askCbs.some((c) => c.startsWith('tf_dst:') && c.endsWith(':4')));
      for (const k of pendingTransfers.keys()) {
        if (!beforeTfKeys.has(k)) pendingTransfers.delete(k);
      }

      // 5. Path D: Standard income photo receipt exposes conversion buttons
      const sentIncMsgs = [];
      await processTelegramReceiptFile({
        token: 't',
        chatId: '5',
        fileId: 'f5',
        ext: '.jpg',
        effectiveMime: 'image/jpeg',
        messageDateInfo: { date: '2026-11-19', time: '21:10' },
        fallbackDescription: 'Comprobante',
        caption: '',
        errorLabel: 'la imagen',
        deps: {
          dbInstance: mockDb,
          pendingReimbursement: null,
          sendTelegramMessage: async (_t, _c, text, options = {}) => sentIncMsgs.push({ text, options }),
          callTelegram: async () => ({ ok: true, result: { file_path: 'photos/inc1.jpg' } }),
          fetchImpl: async () => ({ arrayBuffer: async () => Buffer.from('jpg') }),
          parseReceiptWithGemini: async () => ({
            success: true,
            provider_used: 'gemini',
            model_used: 'gemini-3.8-flash',
            extracted: { type: 'ingreso', amount: 12000, currency: 'ARS', description: 'Transferencia recibida', payment_method: 'Supervielle', payment_method_identified: true, account_id: 4 }
          }),
          insertTransaction: (tx) => ({ id: 803, ...tx })
        }
      });
      const incCbs = sentIncMsgs[sentIncMsgs.length - 1].options.reply_markup.inline_keyboard.flat().map((b) => b.callback_data);
      assert.ok(incCbs.includes('tx_to_rmb:803'));
      assert.ok(incCbs.includes('tx_to_tf:803'));
    } finally {
      cleanupNewUploads();
    }
  });
});
