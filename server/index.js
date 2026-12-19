import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { initDatabase } from './db.js';
import categoriesRouter from './routes/categories.js';
import fixedExpensesRouter from './routes/fixedExpenses.js';
import transactionsRouter from './routes/transactions.js';
import analyticsRouter from './routes/analytics.js';
import aiRouter from './routes/ai.js';
import settingsRouter from './routes/settings.js';
import installmentsRouter from './routes/installments.js';
import accountsRouter from './routes/accounts.js';
import investmentsRouter from './routes/investments.js';
import strategiesRouter from './routes/strategies.js';
import creditCardsRouter from './routes/creditCards.js';
import importRouter from './routes/import.js';
import eventsRouter from './routes/events.js';
import carteraImportRouter from './routes/carteraImport.js';
import carteraCatalogRouter from './routes/carteraCatalog.js';
import carteraWatchlistsRouter from './routes/carteraWatchlists.js';
import carteraMarketRouter from './routes/carteraMarket.js';
import carteraTradesRouter from './routes/carteraTrades.js';
import carteraPortfolioRouter from './routes/carteraPortfolio.js';
import carteraCustodyRouter from './routes/carteraCustody.js';
import carteraStrategyRouter from './routes/carteraStrategy.js';
import carteraLlmRouter from './routes/carteraLlm.js';
import runwayRouter from './routes/runway.js';
import pacingRouter from './routes/pacing.js';
import savingsGoalsRouter from './routes/savingsGoals.js';
import { startTelegramBot } from './services/telegramBot.js';
import { registerAssetValuationProvider } from './services/assetValuation.js';
import { loadCarteraPositions, loadCustodyExclusionsMap } from './services/carteraQueries.js';
import { backfillYahooAssetProfiles } from './services/carteraRefresh.js';


const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Initialize DB schema & seeds
initDatabase();

const app = express();
const PORT = process.env.PORT || 3001;

// Middlewares
// SEC-01: only allow the local frontend origins
const allowedOrigins = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3001',
  'http://127.0.0.1:3001'
];
app.use(cors({
  origin: (origin, callback) => {
    // Requests without Origin (same-origin, curl, scripts) are allowed
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Bloqueado por política de CORS'));
  }
}));
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

// Static uploads serving
const uploadsDir = path.resolve(__dirname, '../uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}
app.use('/uploads', express.static(uploadsDir));

// Cartera reports the market value of its open positions to Accounts net-worth (C3 / C6-E1).
registerAssetValuationProvider(() => {
  const exclusions = loadCustodyExclusionsMap();
  return loadCarteraPositions({ includeClosed: false }).map((p) => {
    const ex = exclusions.get(`${p.listing_id}:${p.account_id}`);
    return {
      account_id: p.account_id,
      currency: p.currency,
      value: p.value,
      custody_group_id: ex ? ex.custody_group_id : null,
      custody_group_name: ex ? ex.group_name : null,
      custody_group_color: ex ? ex.group_color : null
    };
  });
});

// API Routes
app.use('/api/categories', categoriesRouter);
app.use('/api/fixed-expenses', fixedExpensesRouter);
app.use('/api/installments', installmentsRouter);
app.use('/api/transactions', transactionsRouter);
app.use('/api/analytics', analyticsRouter);
app.use('/api/ai', aiRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/accounts', accountsRouter);
app.use('/api/investments', investmentsRouter);
app.use('/api/strategies', strategiesRouter);
app.use('/api/credit-cards', creditCardsRouter);
app.use('/api/import', importRouter);
app.use('/api/events', eventsRouter);
app.use('/api/cartera/import', carteraImportRouter);
app.use('/api/cartera/market', carteraMarketRouter);
app.use('/api/cartera/watchlists', carteraWatchlistsRouter);
app.use('/api/cartera/portfolio', carteraPortfolioRouter);
app.use('/api/cartera/custody', carteraCustodyRouter);
app.use('/api/cartera/strategy', carteraStrategyRouter);
app.use('/api/cartera', carteraTradesRouter);
app.use('/api/cartera', carteraCatalogRouter);
app.use('/api/cartera/llm', carteraLlmRouter);
app.use('/api/runway', runwayRouter);
app.use('/api/pacing', pacingRouter);
app.use('/api/savings-goals', savingsGoalsRouter);

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    app: 'Control Financiero Inteligente API',
    timestamp: new Date().toISOString()
  });
});

// Serve frontend in production if built
const clientDist = path.resolve(__dirname, '../client/dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

const HOST = process.env.HOST || '127.0.0.1';
app.listen(PORT, HOST, () => {
  console.log(`Backend server running on http://${HOST}:${PORT}`);
  console.log(`Health check: http://${HOST}:${PORT}/api/health`);
  startTelegramBot().then((res) => {
    if (res?.running) {
      console.log(`[TelegramBot] Bot activo y escuchando (@${res.bot_username})`);
    }
  }).catch((err) => {
    console.error('[TelegramBot] No se pudo inicializar:', err.message);
  });
  backfillYahooAssetProfiles().then((count) => {
    if (count > 0) {
      console.log(`[Cartera] Backfill de perfiles completado para ${count} activo(s).`);
    }
  }).catch((err) => {
    console.error('[Cartera] Error en backfill inicial de perfiles:', err.message);
  });
});
