import { Router } from 'express';
import { db, cloneLegacyStrategyDataToProfile } from '../db.js';

const router = Router();

// Tables of the "patrimonio" module in parent -> child order (insert order).
// cartera_strategy_profiles precedes cartera_role_groups, cartera_categories and cartera_profile_assets.
const PATRIMONIO_TABLES = [
  'accounts',
  'fx_rates',
  'account_transfers',
  'currency_conversions',
  'account_movements',
  'investment_assets',
  'asset_trades',
  'asset_yields',
  'investment_strategies',
  'strategy_allocations',
  'payment_method_accounts',
  'cartera_strategy_profiles',
  'cartera_role_groups',
  'cartera_categories',
  'cartera_assets',
  'cartera_profile_assets',
  'cartera_listings',
  'cartera_watchlists',
  'cartera_watchlist_items',
  'cartera_prices',
  'cartera_fundamentals',
  'cartera_import_batches',
  'cartera_trades',
  'cartera_llm_suggestions',
  'cartera_custody_groups',
  'cartera_position_exclusions',
  'cartera_strategy_targets',
  'cartera_cash_reservations',
  'cartera_correlation_sets',
  'savings_goals',
  'savings_goal_movements'
];

import { restartTelegramBot, getTelegramBotStatus, testTelegramToken } from '../services/telegramBot.js';
import { diagnoseWhisper, getWhisperConfig } from '../services/whisperService.js';
import {
  diagnoseLmStudio,
  normalizeLocalLmStudioUrl,
  DEFAULT_LMSTUDIO_URL,
  DEFAULT_LMSTUDIO_TTL_SECONDS
} from '../services/lmStudioVision.js';
import { DEFAULT_GEMINI_VISION_MODEL } from '../services/geminiParser.js';

// Generic insert keeping the ids. Only uses columns present both in the table and in the row.
function insertRows(table, rows) {
  if (!Array.isArray(rows) || rows.length === 0) return 0;
  const tableColumns = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  let inserted = 0;
  for (const row of rows) {
    const keys = tableColumns.filter((c) => row[c] !== undefined);
    if (keys.length === 0) continue;
    db.prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`)
      .run(...keys.map((k) => row[k]));
    inserted++;
  }
  return inserted;
}

// GET /api/settings
router.get('/', (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM settings').all();
    const settings = {};
    for (const r of rows) {
      settings[r.key] = r.value;
    }
    // Mask API keys for security if present
    const hasApiKey = Boolean(settings.gemini_api_key && settings.gemini_api_key.trim().length > 5);
    const hasTelegramToken = Boolean(settings.telegram_bot_token && settings.telegram_bot_token.trim().length > 5);
    const whisperCfg = getWhisperConfig();

    res.json({
      success: true,
      data: {
        ...settings,
        has_gemini_api_key: hasApiKey,
        gemini_api_key: hasApiKey ? '••••••••••••' + settings.gemini_api_key.slice(-4) : '',
        has_telegram_bot_token: hasTelegramToken,
        telegram_bot_token: hasTelegramToken ? '••••••••••••' + settings.telegram_bot_token.slice(-4) : '',
        telegram_chat_id: settings.telegram_chat_id || '',
        telegram_bot_enabled: settings.telegram_bot_enabled || '0',
        whisper_exe_path: settings.whisper_exe_path || whisperCfg.exePath,
        whisper_model_path: settings.whisper_model_path || whisperCfg.modelPath,
        whisper_device_id: settings.whisper_device_id || whisperCfg.deviceId,
        whisper_backend: settings.whisper_backend || whisperCfg.backend,
        whisper_threads: settings.whisper_threads || whisperCfg.threads,
        whisper_enabled: settings.whisper_enabled !== undefined ? settings.whisper_enabled : (whisperCfg.enabled ? '1' : '0'),
        whisper_custom_prompt: settings.whisper_custom_prompt || '',
        vision_provider: settings.vision_provider || 'gemini',
        lmstudio_url: settings.lmstudio_url || DEFAULT_LMSTUDIO_URL,
        lmstudio_model: settings.lmstudio_model || '',
        vision_fallback_enabled: settings.vision_fallback_enabled !== undefined ? settings.vision_fallback_enabled : '1',
        lmstudio_auto_load: settings.lmstudio_auto_load !== undefined ? settings.lmstudio_auto_load : '1',
        lmstudio_ttl_seconds: settings.lmstudio_ttl_seconds || String(DEFAULT_LMSTUDIO_TTL_SECONDS),
        gemini_model: settings.gemini_model || DEFAULT_GEMINI_VISION_MODEL
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/settings/lmstudio/diagnostics
router.get('/lmstudio/diagnostics', async (req, res) => {
  try {
    let targetUrl = req.query.url;
    if (!targetUrl) {
      const row = db.prepare("SELECT value FROM settings WHERE key = 'lmstudio_url'").get();
      targetUrl = row?.value || DEFAULT_LMSTUDIO_URL;
    }
    const normalized = normalizeLocalLmStudioUrl(targetUrl);
    const diag = await diagnoseLmStudio({ baseUrl: normalized });
    res.json({ success: true, data: diag });
  } catch (err) {
    const status = err.message.includes('URL') || err.message.includes('localhost') ? 400 : 500;
    res.status(status).json({ success: false, error: err.message });
  }
});

// GET /api/settings/whisper/diagnostics
router.get('/whisper/diagnostics', async (req, res) => {
  try {
    const diag = await diagnoseWhisper();
    res.json({ success: true, data: diag });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/settings/telegram/status (Must be registered before parameterized routes)
router.get('/telegram/status', (req, res) => {
  try {
    const status = getTelegramBotStatus();
    res.json({ success: true, data: status });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/settings/telegram/test
router.post('/telegram/test', async (req, res) => {
  try {
    let { token } = req.body;
    if (!token || (typeof token === 'string' && token.startsWith('••••••••••••'))) {
      const row = db.prepare("SELECT value FROM settings WHERE key = 'telegram_bot_token'").get();
      token = row?.value;
    }
    if (!token) {
      return res.status(400).json({ success: false, error: 'No hay token provisto ni configurado.' });
    }
    const result = await testTelegramToken(token);
    if (!result.success) {
      return res.status(400).json({ success: false, error: result.error });
    }
    res.json({ success: true, data: result.bot });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/settings
router.post('/', (req, res) => {
  try {
    const updates = req.body;
    const stmt = db.prepare(`
      INSERT INTO settings (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `);

    let telegramSettingsChanged = false;

    if (updates.vision_provider !== undefined && !['gemini', 'lmstudio'].includes(String(updates.vision_provider))) {
      return res.status(400).json({ success: false, error: 'Proveedor de visión inválido. Use gemini o lmstudio.' });
    }
    if (updates.lmstudio_url !== undefined && String(updates.lmstudio_url).trim() !== '') {
      try {
        updates.lmstudio_url = normalizeLocalLmStudioUrl(updates.lmstudio_url);
      } catch (urlErr) {
        return res.status(400).json({ success: false, error: urlErr.message });
      }
    }

    for (const [key, value] of Object.entries(updates)) {
      if (value !== undefined) {
        // If user submitted masked key, don't overwrite real key
        if ((key === 'gemini_api_key' || key === 'telegram_bot_token') && typeof value === 'string' && value.startsWith('••••••••••••')) {
          continue;
        }
        if (key === 'telegram_bot_token' || key === 'telegram_chat_id' || key === 'telegram_bot_enabled') {
          telegramSettingsChanged = true;
        }
        stmt.run(key, String(value));
      }
    }

    if (telegramSettingsChanged) {
      restartTelegramBot().catch((err) => console.error('Error reiniciando bot de Telegram:', err));
    }

    res.json({ success: true, message: 'Configuración guardada exitosamente.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/settings/backup (Export full database as JSON)
router.get('/backup', (req, res) => {
  try {
    const categories = db.prepare('SELECT * FROM categories').all();
    const subdivisions = db.prepare('SELECT * FROM subdivisions').all();
    const fixed_expenses = db.prepare('SELECT * FROM fixed_expenses').all();
    const fixed_expense_versions = db.prepare('SELECT * FROM fixed_expense_versions').all();
    const fixed_expense_payments = db.prepare('SELECT * FROM fixed_expense_payments').all();
    const installments = db.prepare('SELECT * FROM installments').all();
    const installment_payments = db.prepare('SELECT * FROM installment_payments').all();
    const transactions = db.prepare('SELECT * FROM transactions').all();
    const settings = db.prepare('SELECT * FROM settings').all();
    const credit_cards = db.prepare('SELECT * FROM credit_cards').all();

    const patrimonio = {};
    for (const table of PATRIMONIO_TABLES) {
      patrimonio[table] = db.prepare(`SELECT * FROM ${table}`).all();
    }

    const backupData = {
      version: '1.14',
      exported_at: new Date().toISOString(),
      categories,
      subdivisions,
      fixed_expenses,
      fixed_expense_versions,
      fixed_expense_payments,
      installments,
      installment_payments,
      transactions,
      credit_cards,
      settings,
      ...patrimonio
    };

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="finanzas_backup_${new Date().toISOString().slice(0,10)}.json"`);
    res.send(JSON.stringify(backupData, null, 2));
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/settings/restore (Restore full database from JSON backup)
router.post('/restore', (req, res) => {
  try {
    const backupData = req.body;
    if (!backupData || typeof backupData !== 'object') {
      return res.status(400).json({ success: false, error: 'El archivo de backup no tiene un formato JSON válido.' });
    }

    const {
      categories = [],
      subdivisions = [],
      fixed_expenses = [],
      fixed_expense_versions = [],
      fixed_expense_payments = [],
      installments = [],
      installment_payments = [],
      transactions = [],
      credit_cards = [],
      settings = []
    } = backupData;

    // Validate that at least basic arrays exist
    if (!Array.isArray(categories) || !Array.isArray(transactions)) {
      return res.status(400).json({ success: false, error: 'Estructura de backup incompatible o inválida.' });
    }

    // Execute restore inside transaction with foreign keys disabled temporarily during bulk insert
    let hasPatrimonioInBackup = false;
    let hasInstallmentsInBackup = false;
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN TRANSACTION;');

    try {
      // Clear existing records for tables included in backup
      db.exec(`
        DELETE FROM fixed_expense_payments;
        DELETE FROM fixed_expense_versions;
        DELETE FROM fixed_expenses;
        DELETE FROM transactions;
        DELETE FROM subdivisions;
        DELETE FROM categories;
        DELETE FROM due_reminders;
      `);

      // If backup has installments explicitly defined, replace them
      hasInstallmentsInBackup = Array.isArray(backupData.installments);
      if (hasInstallmentsInBackup) {
        db.exec(`
          DELETE FROM installment_payments;
          DELETE FROM installments;
        `);
      }

      // 1. Categories
      if (categories.length > 0) {
        const stmtCat = db.prepare(`
          INSERT INTO categories (id, name, type, icon, color, is_default)
          VALUES (?, ?, ?, ?, ?, ?)
        `);
        for (const c of categories) {
          stmtCat.run(c.id, c.name, c.type, c.icon ?? 'tag', c.color ?? '#6366f1', c.is_default ?? 0);
        }
      }

      // 2. Subdivisions
      if (subdivisions.length > 0) {
        const stmtSub = db.prepare(`
          INSERT INTO subdivisions (id, category_id, name, is_default)
          VALUES (?, ?, ?, ?)
        `);
        for (const s of subdivisions) {
          stmtSub.run(s.id, s.category_id, s.name, s.is_default ?? 0);
        }
      }

      // 3. Fixed Expenses
      if (fixed_expenses.length > 0) {
        const stmtFE = db.prepare(`
          INSERT INTO fixed_expenses (id, name, category_id, subdivision_id, due_day, notes, is_active, created_at, currency)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const fe of fixed_expenses) {
          stmtFE.run(fe.id, fe.name, fe.category_id ?? null, fe.subdivision_id ?? null, fe.due_day ?? 10, fe.notes ?? null, fe.is_active ?? 1, fe.created_at ?? new Date().toISOString(), fe.currency ?? 'ARS');
        }
      }

      // 4. Fixed Expense Versions
      if (fixed_expense_versions.length > 0) {
        const stmtFEV = db.prepare(`
          INSERT INTO fixed_expense_versions (id, fixed_expense_id, amount, effective_from, effective_to, created_at, payment_method, account_id, currency)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const fev of fixed_expense_versions) {
          stmtFEV.run(fev.id, fev.fixed_expense_id, fev.amount, fev.effective_from, fev.effective_to ?? null, fev.created_at ?? new Date().toISOString(), fev.payment_method ?? 'Mercado Pago', fev.account_id ?? null, fev.currency ?? 'ARS');
        }
      }

      // 5. Fixed Expense Payments
      if (fixed_expense_payments.length > 0) {
        const stmtFEP = db.prepare(`
          INSERT INTO fixed_expense_payments (id, fixed_expense_id, month, status, paid_at, transaction_id)
          VALUES (?, ?, ?, ?, ?, ?)
        `);
        for (const fep of fixed_expense_payments) {
          stmtFEP.run(fep.id, fep.fixed_expense_id, fep.month, fep.status ?? 'pending', fep.paid_at ?? null, fep.transaction_id ?? null);
        }
      }

      // 6. Installments
      if (installments.length > 0) {
        const stmtInst = db.prepare(`
          INSERT INTO installments (id, description, total_amount, installment_amount, total_installments, start_month, end_month, due_day, card_or_entity, category_id, subdivision_id, notes, is_active, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const inst of installments) {
          stmtInst.run(
            inst.id,
            inst.description,
            inst.total_amount,
            inst.installment_amount,
            inst.total_installments,
            inst.start_month,
            inst.end_month,
            inst.due_day ?? 10,
            inst.card_or_entity ?? 'Tarjeta de Crédito',
            inst.category_id ?? null,
            inst.subdivision_id ?? null,
            inst.notes ?? null,
            inst.is_active ?? 1,
            inst.created_at ?? new Date().toISOString()
          );
        }
      }

      // 7. Installment Payments
      if (installment_payments.length > 0) {
        const stmtInstP = db.prepare(`
          INSERT INTO installment_payments (id, installment_id, month, installment_number, status, paid_at, transaction_id)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `);
        for (const ip of installment_payments) {
          stmtInstP.run(ip.id, ip.installment_id, ip.month, ip.installment_number, ip.status ?? 'pending', ip.paid_at ?? null, ip.transaction_id ?? null);
        }
      }

      // 8. Transactions (insert regular transactions before credit notes so parent_transaction_id FKs are valid)
      if (transactions.length > 0) {
        const sortedTransactions = [...transactions].sort((a, b) => (a.is_credit_note ? 1 : 0) - (b.is_credit_note ? 1 : 0));
        const stmtTx = db.prepare(`
          INSERT INTO transactions (id, type, amount, currency, date, time, category_id, subdivision_id, description, payment_method, is_microexpense, fixed_expense_id, receipt_url, extracted_data_json, created_at, account_id, is_credit_note, parent_transaction_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const tx of sortedTransactions) {
          stmtTx.run(
            tx.id,
            tx.type,
            tx.amount,
            tx.currency ?? 'ARS',
            tx.date,
            tx.time ?? null,
            tx.category_id ?? null,
            tx.subdivision_id ?? null,
            tx.description ?? '',
            tx.payment_method ?? 'Efectivo',
            tx.is_microexpense ?? 0,
            tx.fixed_expense_id ?? null,
            tx.receipt_url ?? null,
            tx.extracted_data_json ?? null,
            tx.created_at ?? new Date().toISOString(),
            tx.account_id ?? null,
            tx.is_credit_note ? 1 : 0,
            tx.parent_transaction_id ?? null
          );
        }
      }

      // 9. Credit cards (v1.5+)
      if (Array.isArray(credit_cards) && credit_cards.length > 0) {
        db.exec('DELETE FROM credit_cards;');
        const stmtCC = db.prepare(`
          INSERT INTO credit_cards (id, name, brand, closing_day, due_day, color, notes, is_active, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const cc of credit_cards) {
          stmtCC.run(
            cc.id,
            cc.name,
            cc.brand ?? 'visa',
            cc.closing_day,
            cc.due_day,
            cc.color ?? '#6366f1',
            cc.notes ?? null,
            cc.is_active ?? 1,
            cc.created_at ?? new Date().toISOString()
          );
        }
      }

      // 10. Patrimonio module (accounts, ledger, FX, investments...).
      // Replaced only if the backup includes it (v1.2+); older backups preserve current data.
      hasPatrimonioInBackup = Array.isArray(backupData.accounts);
      if (hasPatrimonioInBackup) {
        for (const table of [...PATRIMONIO_TABLES].reverse()) {
          db.exec(`DELETE FROM ${table};`);
        }

        const rawRoles = Array.isArray(backupData.cartera_role_groups) ? backupData.cartera_role_groups : [];
        const rawCats = Array.isArray(backupData.cartera_categories) ? backupData.cartera_categories : [];
        const rawAssets = Array.isArray(backupData.cartera_assets) ? backupData.cartera_assets : [];
        const rawProfileAssets = Array.isArray(backupData.cartera_profile_assets) ? backupData.cartera_profile_assets : null;
        const isLegacyStrategyBackup =
          rawRoles.some((r) => r.profile_id == null)
          || rawCats.some((c) => c.profile_id == null)
          || (rawProfileAssets === null && (rawCats.length > 0 || rawAssets.some((a) => a.category_id != null || a.conviction_tier != null || a.exit_rule != null)));

        if (!isLegacyStrategyBackup) {
          for (const table of PATRIMONIO_TABLES) {
            insertRows(table, backupData[table]);
          }
        } else {
          // Insert all tables except profile-scoped ones that need legacy adaptation
          const deferredTables = new Set(['cartera_role_groups', 'cartera_categories', 'cartera_profile_assets']);
          for (const table of PATRIMONIO_TABLES) {
            if (deferredTables.has(table)) continue;
            insertRows(table, backupData[table]);
          }

          const profiles = db.prepare('SELECT * FROM cartera_strategy_profiles ORDER BY is_active DESC, id ASC').all();
          const playbookSetting = Array.isArray(settings)
            ? settings.find((s) => s.key === 'cartera_strategy_playbook')?.value
            : null;
          const hasLegacyData = rawRoles.length > 0 || rawCats.length > 0 || rawAssets.some((a) => a.category_id != null || a.conviction_tier != null || a.exit_rule != null) || Boolean(playbookSetting);

          let activeProfileId = null;
          if (profiles.length === 0) {
            if (hasLegacyData) {
              const info = db.prepare(`
                INSERT INTO cartera_strategy_profiles (name, is_active, band_margin_pct, cash_min_pct, cash_max_pct, playbook_json)
                VALUES ('Principal', 1, 0.5, 0, 0, ?)
              `).run(playbookSetting ?? null);
              activeProfileId = Number(info.lastInsertRowid);
            }
          } else {
            const activeProf = profiles.find((p) => p.is_active === 1) || profiles[0];
            activeProfileId = activeProf.id;
            if (activeProf.is_active !== 1) {
              db.prepare('UPDATE cartera_strategy_profiles SET is_active = 1 WHERE id = ?').run(activeProfileId);
            }
            if (playbookSetting && !activeProf.playbook_json) {
              db.prepare('UPDATE cartera_strategy_profiles SET playbook_json = ? WHERE id = ?').run(playbookSetting, activeProfileId);
            }
          }

          if (activeProfileId !== null) {
            const adaptedRoles = rawRoles.map((r) => ({ ...r, profile_id: r.profile_id ?? activeProfileId }));
            const adaptedCats = rawCats.map((c) => ({ ...c, profile_id: c.profile_id ?? activeProfileId }));
            insertRows('cartera_role_groups', adaptedRoles);
            insertRows('cartera_categories', adaptedCats);

            const VALID_TIERS = new Set(['tier_1', 'tier_2', 'tier_3']);
            const activeProfileAssets = [];
            if (rawProfileAssets && rawProfileAssets.length > 0) {
              insertRows('cartera_profile_assets', rawProfileAssets);
            } else {
              const insPA = db.prepare(`
                INSERT OR IGNORE INTO cartera_profile_assets (profile_id, asset_id, category_id, conviction_tier, exit_rule)
                VALUES (?, ?, ?, ?, ?)
              `);
              for (const a of rawAssets) {
                if (a.category_id != null || a.conviction_tier != null || a.exit_rule != null) {
                  const tier = VALID_TIERS.has(a.conviction_tier) ? a.conviction_tier : null;
                  insPA.run(activeProfileId, a.id, a.category_id ?? null, tier, a.exit_rule ?? null);
                  activeProfileAssets.push({
                    asset_id: a.id,
                    category_id: a.category_id ?? null,
                    model_weight_pct: null,
                    conviction_tier: tier,
                    exit_rule: a.exit_rule ?? null,
                    notes: null
                  });
                }
              }
            }

            // Clone roles/categories/targets/profile_assets for any secondary profiles from legacy backup
            for (const p of profiles) {
              if (p.id === activeProfileId) continue;
              cloneLegacyStrategyDataToProfile(db, {
                targetProfileId: p.id,
                sourceRoles: adaptedRoles,
                sourceCategories: adaptedCats,
                sourceProfileAssets: activeProfileAssets
              });
            }
          }
        }
      }

      // 9. Settings
      if (Array.isArray(settings) && settings.length > 0) {
        const stmtSet = db.prepare(`
          INSERT INTO settings (key, value) VALUES (?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value
        `);
        for (const s of settings) {
          if (s.key && s.value !== undefined) {
            stmtSet.run(s.key, String(s.value));
          }
        }
      }

      db.exec('COMMIT;');
    } catch (innerErr) {
      db.exec('ROLLBACK;');
      throw innerErr;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }

    res.json({
      success: true,
      message: 'Copia de seguridad restaurada exitosamente.',
      stats: {
        categories: categories.length,
        subdivisions: subdivisions.length,
        fixed_expenses: fixed_expenses.length,
        installments: hasInstallmentsInBackup ? installments.length : 0,
        installments_preserved: !hasInstallmentsInBackup,
        transactions: transactions.length,
        accounts: hasPatrimonioInBackup ? backupData.accounts.length : 0,
        patrimonio_preserved: !hasPatrimonioInBackup
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Error al restaurar base de datos: ' + err.message });
  }
});

export default router;
