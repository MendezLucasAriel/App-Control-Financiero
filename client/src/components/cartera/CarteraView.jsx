import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Layers, RotateCcw, Loader2, AlertTriangle, X } from 'lucide-react';
import { SegmentedControl, WarningBox, secondaryButtonClass } from '../common/ui';
import {
  refreshCarteraMarket,
  fetchCarteraRefreshStatus,
  fetchCarteraQueueStatus,
  retryCarteraQueue
} from '../../services/api';
import StrategyView from './StrategyView';
import PerformanceView from './PerformanceView';
import PositionsView from './PositionsView';
import CatalogView from './CatalogView';
import WatchlistsView from './WatchlistsView';
import OperationsView from './OperationsView.jsx';
import QueueModal from './modals/QueueModal.jsx';

const POLL_INTERVAL_MS = 5000;
const MAX_POLL_DURATION_MS = 5 * 60 * 1000;

export default function CarteraView() {
  const [view, setView] = useState('strategy');
  const [reloadToken, setReloadToken] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [status, setStatus] = useState(null);
  const [warnings, setWarnings] = useState([]);
  const [queueStatus, setQueueStatus] = useState(null);
  const [queueBannerDismissed, setQueueBannerDismissed] = useState(false);
  const [showQueueModal, setShowQueueModal] = useState(false);
  const [retryingQueue, setRetryingQueue] = useState(false);
  const pollRef = useRef(null);

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const mergeWarnings = useCallback((newList = []) => {
    if (!Array.isArray(newList) || newList.length === 0) return;
    setWarnings((prev) => Array.from(new Set([...prev, ...newList])));
  }, []);

  const loadQueueStatus = useCallback(async () => {
    try {
      const res = await fetchCarteraQueueStatus();
      const data = res?.data ?? res;
      if (data && typeof data === 'object') {
        setQueueStatus(data);
      }
    } catch {
      // Ignore transient errors fetching queue status
    }
  }, []);

  const startPollingStatus = useCallback(() => {
    stopPolling();
    const startedAt = Date.now();
    pollRef.current = setInterval(async () => {
      if (Date.now() - startedAt > MAX_POLL_DURATION_MS) {
        stopPolling();
        return;
      }
      try {
        const res = await fetchCarteraRefreshStatus();
        if (res?.success && res.data) {
          setStatus(res.data);
          if (!res.data.running) {
            stopPolling();
            mergeWarnings(res.data.warnings);
            setReloadToken((t) => t + 1);
            loadQueueStatus();
          }
        }
      } catch {
        // Ignore transient polling errors
      }
    }, POLL_INTERVAL_MS);
  }, [stopPolling, mergeWarnings, loadQueueStatus]);

  const runRefresh = useCallback(async ({ force = false } = {}) => {
    setRefreshing(true);
    if (force) setWarnings([]);
    try {
      const res = await refreshCarteraMarket({ force });
      if (res?.success && res.data) {
        setStatus(res.data.status || null);
        mergeWarnings(res.warnings);
        setReloadToken((t) => t + 1);
        if (res.data.fundamentals_started || res.data.status?.running) {
          startPollingStatus();
        }
      }
    } catch {
      // Handled silently if backend is unreachable
    } finally {
      setRefreshing(false);
      loadQueueStatus();
    }
  }, [mergeWarnings, startPollingStatus, loadQueueStatus]);

  const handleRetryQueue = useCallback(async () => {
    setRetryingQueue(true);
    try {
      await retryCarteraQueue();
      await loadQueueStatus();
    } catch {
      // Handled silently
    } finally {
      setRetryingQueue(false);
    }
  }, [loadQueueStatus]);

  useEffect(() => {
    runRefresh({ force: false });
    loadQueueStatus();
    return () => stopPolling();
  }, [runRefresh, stopPolling, loadQueueStatus]);

  return (
    <div className="space-y-6">
      {!queueBannerDismissed && queueStatus?.pendingCount > 0 && (
        <div className="border border-amber-500/30 bg-amber-500/10 text-amber-200 rounded-xl px-4 py-2.5 mb-4 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
            <span>
              {queueStatus?.isPaused
                ? `Consultas de balances pausadas por cupo diario (${queueStatus.callsToday ?? queueStatus.callsLast24h ?? 0}/${queueStatus.dailyBudget ?? 25}). Hay ${queueStatus.pendingCount} ${queueStatus.pendingCount === 1 ? 'consulta pendiente' : 'consultas pendientes'} en cola.`
                : `Hay ${queueStatus.pendingCount} ${queueStatus.pendingCount === 1 ? 'consulta de balances pendiente' : 'consultas de balances pendientes'} en cola (${queueStatus.callsToday ?? queueStatus.callsLast24h ?? 0}/${queueStatus.dailyBudget ?? 25} usadas hoy).`}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
            <button
              type="button"
              onClick={() => setShowQueueModal(true)}
              className="text-amber-300 hover:text-white underline text-xs font-medium"
            >
              Ver pendientes
            </button>
            <button
              type="button"
              onClick={handleRetryQueue}
              disabled={retryingQueue}
              className="inline-flex items-center gap-1 bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 rounded-lg px-2.5 py-1 text-xs font-medium transition disabled:opacity-50"
            >
              {retryingQueue ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5" />
              )}
              <span>Reintentar pendientes</span>
            </button>
            <button
              type="button"
              onClick={() => setQueueBannerDismissed(true)}
              className="text-amber-300 hover:text-white transition-colors p-1 -mr-1 rounded shrink-0"
              title="Descartar aviso"
              aria-label="Descartar aviso"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-white flex items-center gap-2">
              <Layers className="w-6 h-6 text-emerald-400" />
              Cartera
            </h1>
            <span className="text-xs bg-slate-800 text-slate-400 px-2.5 py-1 rounded-full border border-slate-700/50">
              Foto al día de hoy
            </span>
          </div>
          <p className="text-sm text-slate-400 mt-1">
            Tus activos registrados y tus watchlists.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => runRefresh({ force: true })}
            disabled={refreshing}
            className={`${secondaryButtonClass} flex items-center gap-2`}
          >
            {refreshing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RotateCcw className="w-4 h-4" />
            )}
            Actualizar
          </button>

          <SegmentedControl
            value={view}
            onChange={setView}
            options={[
              { value: 'strategy', label: 'Estrategia' },
              { value: 'performance', label: 'Rendimiento' },
              { value: 'positions', label: 'Posiciones' },
              { value: 'catalog', label: 'Catálogo' },
              { value: 'watchlists', label: 'Watchlists' },
              { value: 'operations', label: 'Operaciones' }
            ]}
          />
        </div>
      </div>

      {status && (
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
          {status.running && (
            <span className="flex items-center gap-1.5 text-emerald-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Actualizando fundamentales en segundo plano…
            </span>
          )}
          <span>
            Alpha Vantage: {status.alphavantage_calls_today ?? status.alphavantage_calls_24h} de {status.alphavantage_budget} consultas usadas hoy {new Date().toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })} (resetea 00:00 Eastern Time / 01:00 hs Argentina).
          </span>
        </div>
      )}

      <WarningBox items={warnings} />

      {view === 'strategy' && (
        <StrategyView
          reloadToken={reloadToken}
          onActiveProfileChanged={() => setReloadToken((t) => t + 1)}
        />
      )}
      {view === 'performance' && <PerformanceView reloadToken={reloadToken} />}
      {view === 'positions' && <PositionsView reloadToken={reloadToken} />}
      {view === 'catalog' && <CatalogView reloadToken={reloadToken} />}
      {view === 'watchlists' && <WatchlistsView reloadToken={reloadToken} />}
      {view === 'operations' && <OperationsView reloadToken={reloadToken} />}

      {showQueueModal && (
        <QueueModal
          queueStatus={queueStatus}
          onClose={() => setShowQueueModal(false)}
          onRetried={loadQueueStatus}
        />
      )}
    </div>
  );
}
