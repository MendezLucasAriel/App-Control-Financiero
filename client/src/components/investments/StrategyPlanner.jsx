import React, { useState, useEffect } from 'react';
import { Plus, Edit3, Trash2, Loader2, Target } from 'lucide-react';
import { fetchStrategies, fetchAssets, deleteStrategy } from '../../services/api';
import { primaryButtonClass, secondaryButtonClass } from './ui';
import StrategyModal from './modals/StrategyModal';
import StrategyComparison from './StrategyComparison';
import RebalancePanel from './RebalancePanel';

export default function StrategyPlanner({
  base = 'USD',
  rateType = 'ccl',
  reloadToken = 0,
  onChanged
}) {
  const [loading, setLoading] = useState(true);
  const [strategies, setStrategies] = useState([]);
  const [assets, setAssets] = useState([]);
  const [selectedId, setSelectedId] = useState(null);

  // Modal state: null | { strategy }
  const [modalState, setModalState] = useState(null);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) setLoading(true);
    });

    Promise.all([
      fetchStrategies(),
      fetchAssets({ include_inactive: '1' })
    ])
      .then(([stratRes, astRes]) => {
        if (cancelled) return;
        setLoading(false);
        if (stratRes?.success) {
          const list = stratRes.data || [];
          setStrategies(list);
          setSelectedId((prev) => {
            if (prev && list.some((s) => s.id === prev)) return prev;
            return list[0]?.id || null;
          });
        }
        if (astRes?.success) {
          setAssets(astRes.data || []);
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const handleSaved = (savedStrategy) => {
    if (savedStrategy?.id) {
      setSelectedId(savedStrategy.id);
    }
    onChanged?.();
  };

  const handleDelete = async () => {
    const selected = strategies.find((s) => s.id === selectedId);
    if (!selected) return;

    if (!window.confirm('¿Eliminar la estrategia?')) return;

    try {
      const res = await deleteStrategy(selected.id);
      if (res?.success) {
        onChanged?.();
      } else {
        alert(res?.error || 'No se pudo eliminar la estrategia.');
      }
    } catch (err) {
      alert(err.message || 'Error de conexión al eliminar estrategia.');
    }
  };

  const selectedStrategy = strategies.find((s) => s.id === selectedId);

  return (
    <div className="space-y-6">
      {loading ? (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 flex flex-col items-center justify-center gap-3 text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin text-emerald-400" />
          <span className="text-sm">Cargando estrategias...</span>
        </div>
      ) : strategies.length === 0 ? (
        /* Estado vacío */
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 flex items-center justify-center mx-auto">
            <Target className="w-6 h-6" />
          </div>
          <p className="text-slate-400 text-sm max-w-md mx-auto">
            Creá tu primera estrategia: definí qué porcentaje querés en cada activo o clase de activo.
          </p>
          <button
            type="button"
            onClick={() => setModalState({ strategy: null })}
            className={primaryButtonClass}
          >
            <Plus className="w-4 h-4" />
            <span>Nueva estrategia</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 items-start">
          {/* Columna izquierda: Lista de estrategias */}
          <div className="lg:col-span-1 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">Estrategias</h2>
              <button
                type="button"
                onClick={() => setModalState({ strategy: null })}
                className={primaryButtonClass}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Nueva</span>
              </button>
            </div>

            <div className="space-y-2">
              {strategies.map((s) => {
                const isSelected = s.id === selectedId;

                return (
                  <div
                    key={s.id}
                    onClick={() => setSelectedId(s.id)}
                    className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
                      isSelected
                        ? 'bg-slate-900 border-emerald-500 shadow-md shadow-emerald-950/20'
                        : 'bg-slate-900/60 border-slate-800 hover:border-slate-700 hover:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-white text-sm truncate">{s.name}</span>
                      <span className="text-[11px] font-mono text-slate-400 shrink-0">
                        {s.allocations?.length || 0} asignaciones
                      </span>
                    </div>
                    {s.description && (
                      <p className="text-xs text-slate-400 mt-1 line-clamp-2">{s.description}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Columna derecha: Detalle, comparación y rebalanceo */}
          <div className="lg:col-span-3 space-y-5">
            {selectedStrategy && (
              <>
                {/* Encabezado de la estrategia seleccionada */}
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-bold text-white">{selectedStrategy.name}</h2>
                      {selectedStrategy.description && (
                        <p className="text-xs text-slate-400 mt-0.5">{selectedStrategy.description}</p>
                      )}
                      {selectedStrategy.notes && (
                        <p className="text-xs text-slate-400 mt-1 italic border-l-2 border-slate-700 pl-2">
                          {selectedStrategy.notes}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setModalState({ strategy: selectedStrategy })}
                        className={secondaryButtonClass}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Editar</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDelete}
                        className={secondaryButtonClass}
                      >
                        <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                        <span className="text-rose-400">Eliminar</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Comparación */}
                <StrategyComparison
                  strategy={selectedStrategy}
                  strategies={strategies}
                  base={base}
                  rateType={rateType}
                  reloadToken={reloadToken}
                />

                {/* Rebalanceo */}
                <RebalancePanel
                  key={selectedStrategy.id}
                  strategy={selectedStrategy}
                  base={base}
                  rateType={rateType}
                  _reloadToken={reloadToken}
                />
              </>
            )}
          </div>
        </div>
      )}

      {/* Modal de estrategia */}
      {modalState && (
        <StrategyModal
          strategy={modalState.strategy}
          assets={assets}
          onClose={() => setModalState(null)}
          onSaved={handleSaved}
        />
      )}
    </div>
  );
}
