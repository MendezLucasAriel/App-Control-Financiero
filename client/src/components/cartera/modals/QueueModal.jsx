import React, { useState, useEffect } from 'react';
import { RotateCcw, Loader2, AlertTriangle, Info, Check } from 'lucide-react';
import { ModalShell, primaryButtonClass, secondaryButtonClass, ErrorBox } from '../../common/ui';
import { retryCarteraQueue, fetchCarteraQueueStatus } from '../../../services/api';

const ENDPOINT_LABELS = {
  INCOME_STATEMENT: 'Estado de Resultados',
  BALANCE_SHEET: 'Balance General',
  CASH_FLOW: 'Flujo de Caja'
};

export default function QueueModal({ queueStatus, onClose, onRetried }) {
  const [statusData, setStatusData] = useState(queueStatus || null);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState(null);

  const refreshStatus = async () => {
    try {
      const res = await fetchCarteraQueueStatus();
      const data = res?.data ?? res;
      if (data && typeof data === 'object') {
        setStatusData(data);
      }
    } catch {
      // Ignored
    }
  };

  useEffect(() => {
    refreshStatus();
  }, []);

  const handleRetry = async () => {
    setRetrying(true);
    setError(null);
    try {
      const res = await retryCarteraQueue();
      if (res?.success) {
        await refreshStatus();
        onRetried?.();
      } else {
        setError(res?.error || 'No se pudo iniciar el procesamiento de la cola.');
      }
    } catch (err) {
      setError(err?.message || 'Error de conexión al reintentar la cola.');
    } finally {
      setRetrying(false);
    }
  };

  const callsToday = statusData?.callsToday ?? statusData?.callsLast24h ?? 0;
  const dailyBudget = statusData?.dailyBudget ?? 25;
  const isPaused = statusData?.isPaused ?? (callsToday >= dailyBudget);
  const pendingTasks = statusData?.pendingTasks ?? [];

  return (
    <ModalShell title="Consultas de balances en cola" onClose={onClose} maxWidth="max-w-2xl">
      <div className="space-y-4">
        {error && <ErrorBox message={error} />}

        <div className={`rounded-xl p-3 text-xs border flex items-start gap-2.5 ${isPaused
          ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
          : 'bg-slate-800/80 border-slate-700/60 text-slate-300'
          }`}>
          {isPaused ? (
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
          ) : (
            <Info className="w-4 h-4 shrink-0 text-sky-400 mt-0.5" />
          )}
          <div className="space-y-1">
            <p className="font-semibold text-slate-100">
              {callsToday}/{dailyBudget} consultas usadas hoy {new Date().toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })}; se reinicia a las 00:00 Eastern Time / 01:00 hs Argentina
            </p>
            <p className="text-slate-400">
              {isPaused
                ? 'El cupo gratuito de Alpha Vantage fue alcanzado. Las consultas pendientes se procesarán automáticamente al reiniciar la ventana diaria.'
                : 'La cola procesa balances secuencialmente con un delay preventivo de 15 segundos para no superar el límite de 5 llamadas por minuto.'}
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400 px-1">
            <span>Consultas en espera ({pendingTasks.length})</span>
            <button
              type="button"
              onClick={refreshStatus}
              className="hover:text-slate-200 text-[11px] underline"
            >
              Actualizar lista
            </button>
          </div>

          {pendingTasks.length === 0 ? (
            <div className="bg-slate-800/40 border border-slate-800 rounded-xl p-6 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
              <Check className="w-6 h-6 text-emerald-400" />
              <p>No hay consultas pendientes en la cola.</p>
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
              {pendingTasks.map((task) => {
                const endpointLabel = ENDPOINT_LABELS[task.endpoint] || task.endpoint;
                const isProcessing = task.status === 'processing';

                return (
                  <div
                    key={task.id}
                    className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-white text-sm bg-slate-700/60 px-1.5 py-0.5 rounded">
                          {task.symbol}
                        </span>
                        <span className="text-slate-200 font-medium">{endpointLabel}</span>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full uppercase tracking-wider font-semibold ${isProcessing
                            ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                            : 'bg-slate-700 text-slate-300'
                            }`}
                        >
                          {isProcessing ? 'Procesando' : 'En espera'}
                        </span>
                      </div>
                      {task.error_message && (
                        <p className="text-[11px] text-amber-300/90 truncate" title={task.error_message}>
                          Aviso: {task.error_message}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-3 text-[11px] text-slate-400 shrink-0">
                      <span>Intentos: {task.attempts || 0}</span>
                      {task.priority > 0 && (
                        <span className="bg-emerald-950/40 text-emerald-300 border border-emerald-500/30 px-1.5 py-0.5 rounded">
                          P{task.priority}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-slate-800">
          <button
            type="button"
            onClick={handleRetry}
            disabled={retrying || pendingTasks.length === 0}
            className={primaryButtonClass}
          >
            {retrying ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RotateCcw className="w-3.5 h-3.5" />
            )}
            <span>{retrying ? 'Iniciando...' : 'Reintentar ahora'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className={secondaryButtonClass}
          >
            Cerrar
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
