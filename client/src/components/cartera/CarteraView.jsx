import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Layers, RotateCcw, Loader2 } from 'lucide-react';
import { SegmentedControl, WarningBox, secondaryButtonClass } from '../common/ui';
import { refreshCarteraMarket, fetchCarteraRefreshStatus } from '../../services/api';
import CatalogView from './CatalogView';
import WatchlistsView from './WatchlistsView';
import OperationsView from './OperationsView.jsx';

const POLL_INTERVAL_MS = 5000;
const MAX_POLL_DURATION_MS = 5 * 60 * 1000;

export default function CarteraView() {
  const [view, setView] = useState('catalog');
  const [reloadToken, setReloadToken] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [status, setStatus] = useState(null);
  const [warnings, setWarnings] = useState([]);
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
          }
        }
      } catch {
        // Ignore transient polling errors
      }
    }, POLL_INTERVAL_MS);
  }, [stopPolling, mergeWarnings]);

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
    }
  }, [mergeWarnings, startPollingStatus]);

  useEffect(() => {
    runRefresh({ force: false });
    return () => stopPolling();
  }, [runRefresh, stopPolling]);

  return (
    <div className="space-y-6">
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
            Alpha Vantage: {status.alphavantage_calls_24h} de {status.alphavantage_budget} consultas usadas en las últimas 24 h.
          </span>
        </div>
      )}

      <WarningBox warnings={warnings} />

      {view === 'catalog' && <CatalogView reloadToken={reloadToken} />}
      {view === 'watchlists' && <WatchlistsView reloadToken={reloadToken} />}
      {view === 'operations' && <OperationsView reloadToken={reloadToken} />}
    </div>
  );
}
