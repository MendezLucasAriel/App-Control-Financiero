import React, { useState, useEffect, useCallback } from 'react';
import { 
  Target, 
  Plus, 
  RotateCcw, 
  Loader2, 
  Wallet,
  Landmark,
  Layers,
  Check,
  Info
} from 'lucide-react';
import { fetchSavingsGoals, deleteSavingsGoal, reorderSavingsGoals } from '../../services/api';
import { formatMoney } from '../../utils/format';
import { SegmentedControl, ErrorBox, primaryButtonClass, secondaryButtonClass } from '../common/ui';
import SavingsGoalCard from './SavingsGoalCard';
import GoalFormModal from './modals/GoalFormModal';
import GoalContributeModal from './modals/GoalContributeModal';
import GoalWithdrawModal from './modals/GoalWithdrawModal';
import GoalSpendModal from './modals/GoalSpendModal';
import GoalCancelModal from './modals/GoalCancelModal';
import GoalHistoryModal from './modals/GoalHistoryModal';

export default function SavingsGoalsView({ 
  categories = [], 
  refreshKey = 0, 
  onRefreshNeeded 
}) {
  const [goals, setGoals] = useState([]);
  const [summary, setSummary] = useState(null);
  const [statusFilter, setStatusFilter] = useState('active');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isOrganizing, setIsOrganizing] = useState(false);
  const [draggedId, setDraggedId] = useState(null);
  const [reorderError, setReorderError] = useState(null);

  // Modal states
  const [formModal, setFormModal] = useState({ isOpen: false, goal: null });
  const [contributeModal, setContributeModal] = useState({ isOpen: false, goal: null });
  const [withdrawModal, setWithdrawModal] = useState({ isOpen: false, goal: null });
  const [spendModal, setSpendModal] = useState({ isOpen: false, goal: null });
  const [cancelModal, setCancelModal] = useState({ isOpen: false, goal: null });
  const [historyModal, setHistoryModal] = useState({ isOpen: false, goal: null });

  const loadGoals = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchSavingsGoals({ status: statusFilter });
      if (res && res.success) {
        setGoals(res.data || []);
        setSummary(res.summary || null);
      } else {
        setError(res?.error || 'No se pudieron cargar los objetivos de ahorro.');
      }
    } catch (err) {
      setError(err.message || 'Error al conectar con el servidor.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadGoals();
  }, [loadGoals, refreshKey]);

  const handleGoalOperationSuccess = () => {
    loadGoals();
    if (onRefreshNeeded) onRefreshNeeded();
  };

  const handleDeleteGoal = async (goal) => {
    if (!window.confirm(`¿Seguro que deseás eliminar permanentemente el objetivo "${goal.name}"?`)) {
      return;
    }
    try {
      const res = await deleteSavingsGoal(goal.id);
      if (res && res.success) {
        handleGoalOperationSuccess();
      } else {
        alert(res?.error || 'No se pudo eliminar el objetivo.');
      }
    } catch (err) {
      alert(`Error al eliminar: ${err.message}`);
    }
  };

  const handleMoveGoal = (fromIdx, toIdx) => {
    if (
      fromIdx < 0 ||
      fromIdx >= goals.length ||
      toIdx < 0 ||
      toIdx >= goals.length ||
      fromIdx === toIdx
    ) {
      return;
    }

    const previousGoals = goals;
    const nextGoals = [...goals];
    const [moved] = nextGoals.splice(fromIdx, 1);
    nextGoals.splice(toIdx, 0, moved);

    setGoals(nextGoals);
    setReorderError(null);

    const orderedIds = nextGoals.map((g) => g.id);
    reorderSavingsGoals(orderedIds)
      .then((res) => {
        if (!res?.success) {
          throw new Error(res?.error || 'No se pudo guardar el orden.');
        }
        if (onRefreshNeeded) onRefreshNeeded();
      })
      .catch((err) => {
        console.error('Error guardando reordenamiento de objetivos:', err);
        setReorderError('No se pudo guardar el nuevo orden. Se restauró el orden anterior.');
        setGoals(previousGoals);
      });
  };

  const handleDragStart = (e, goalId) => {
    setDraggedId(goalId);
    e.dataTransfer.setData('text/plain', String(goalId));
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = (e, targetGoalId) => {
    e.preventDefault();
    const sourceId = Number(e.dataTransfer.getData('text/plain') || draggedId);
    setDraggedId(null);
    if (!sourceId || !targetGoalId || sourceId === targetGoalId) return;

    const fromIdx = goals.findIndex((g) => g.id === sourceId);
    const toIdx = goals.findIndex((g) => g.id === targetGoalId);
    if (fromIdx !== -1 && toIdx !== -1) {
      handleMoveGoal(fromIdx, toIdx);
    }
  };

  const handleDragEnd = () => {
    setDraggedId(null);
  };

  // Currencies to show in KPI summary
  const totalsByCurrency = summary?.totals_by_currency || {};
  const hasArs = (totalsByCurrency.ARS?.target || 0) > 0 || (totalsByCurrency.ARS?.saved || 0) > 0;
  const hasUsd = (totalsByCurrency.USD?.target || 0) > 0 || (totalsByCurrency.USD?.saved || 0) > 0;
  const hasUsdt = (totalsByCurrency.USDT?.target || 0) > 0 || (totalsByCurrency.USDT?.saved || 0) > 0;

  return (
    <div className="space-y-6">
      {/* Header and Summary KPIs */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Target className="w-6 h-6 text-indigo-400" />
            <h2 className="text-xl font-bold text-white tracking-tight">Objetivos de Ahorro</h2>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Reservá fondos dentro de tus cuentas reales y controlá tu ritmo hacia cada meta.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadGoals}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition border border-slate-700"
            title="Recargar objetivos"
          >
            <RotateCcw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          {goals.length > 1 && (
            <button
              type="button"
              onClick={() => {
                setIsOrganizing((prev) => !prev);
                setReorderError(null);
              }}
              className={
                isOrganizing
                  ? 'px-4 py-2 rounded-xl text-sm font-medium transition flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-500/20'
                  : secondaryButtonClass
              }
              title={isOrganizing ? 'Finalizar reordenamiento' : 'Organizar orden de objetivos'}
            >
              {isOrganizing ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>Listo</span>
                </>
              ) : (
                <>
                  <Layers className="w-4 h-4 text-indigo-400" />
                  <span>Organizar Objetivos</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setFormModal({ isOpen: true, goal: null })}
            className={primaryButtonClass}
          >
            <Plus className="w-4 h-4" />
            <span>Nuevo Objetivo</span>
          </button>
        </div>
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Active Goals Count */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-sm">
          <div className="flex items-center justify-between text-slate-400 text-xs mb-1">
            <span>Objetivos Activos</span>
            <Target className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="text-2xl font-bold text-white">
            {summary?.active_goals ?? 0}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {summary?.completed_goals ?? 0} completados · {summary?.cancelled_goals ?? 0} cancelados
          </div>
        </div>

        {/* ARS KPI */}
        {hasArs && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-sm">
            <div className="flex items-center justify-between text-slate-400 text-xs mb-1">
              <span>Metas en Pesos (ARS)</span>
              <Wallet className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="text-2xl font-bold text-emerald-400">
              {formatMoney(totalsByCurrency.ARS?.saved || 0, 'ARS')}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              Meta total: {formatMoney(totalsByCurrency.ARS?.target || 0, 'ARS')}
            </div>
          </div>
        )}

        {/* USD KPI */}
        {hasUsd && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-sm">
            <div className="flex items-center justify-between text-slate-400 text-xs mb-1">
              <span>Metas en Dólares (USD)</span>
              <Landmark className="w-4 h-4 text-indigo-400" />
            </div>
            <div className="text-2xl font-bold text-indigo-400">
              {formatMoney(totalsByCurrency.USD?.saved || 0, 'USD')}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              Meta total: {formatMoney(totalsByCurrency.USD?.target || 0, 'USD')}
            </div>
          </div>
        )}

        {/* USDT KPI (if any) */}
        {hasUsdt && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-sm">
            <div className="flex items-center justify-between text-slate-400 text-xs mb-1">
              <span>Metas en Cripto (USDT)</span>
              <Wallet className="w-4 h-4 text-purple-400" />
            </div>
            <div className="text-2xl font-bold text-purple-400">
              {formatMoney(totalsByCurrency.USDT?.saved || 0, 'USDT')}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              Meta total: {formatMoney(totalsByCurrency.USDT?.target || 0, 'USDT')}
            </div>
          </div>
        )}
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pt-2">
        <SegmentedControl
          value={statusFilter}
          onChange={(nextStatus) => {
            setStatusFilter(nextStatus);
            setIsOrganizing(false);
            setReorderError(null);
          }}
          options={[
            { value: 'active', label: 'Activos' },
            { value: 'completed', label: 'Completados' },
            { value: 'cancelled', label: 'Cancelados' },
            { value: 'all', label: 'Todos' }
          ]}
        />
        <span className="text-xs text-slate-500">
          Mostrando {goals.length} {goals.length === 1 ? 'objetivo' : 'objetivos'}
        </span>
      </div>

      {/* Organizing Mode Banner */}
      {isOrganizing && (
        <div className="flex items-center justify-between p-3.5 px-4 bg-indigo-950/40 border border-indigo-500/30 rounded-2xl text-xs text-indigo-200">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4 text-indigo-400 shrink-0" />
            <span>
              Arrastrá las tarjetas o usá las flechas para colocarlas en tu orden preferido. El orden se guarda automáticamente.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setIsOrganizing(false)}
            className="text-xs font-semibold text-indigo-300 hover:text-white underline cursor-pointer ml-3 shrink-0"
          >
            Terminar
          </button>
        </div>
      )}

      {/* Reorder error display */}
      {reorderError && (
        <div className="p-3 px-4 bg-rose-950/40 border border-rose-500/30 rounded-2xl text-xs text-rose-300">
          {reorderError}
        </div>
      )}

      {/* Error display */}
      {error && <ErrorBox message={error} />}

      {/* Loading state */}
      {loading ? (
        <div className="flex flex-col items-center justify-center p-16 text-slate-400 gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
          <p className="text-sm">Cargando objetivos de ahorro...</p>
        </div>
      ) : goals.length === 0 ? (
        /* Empty state */
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center shadow-sm">
          <Target className="w-12 h-12 text-slate-600 mx-auto mb-3" />
          <h3 className="text-base font-bold text-white mb-1">
            {statusFilter === 'active'
              ? 'No tenés objetivos de ahorro activos'
              : 'No hay objetivos en este filtro'}
          </h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto mb-5">
            Creá un objetivo (como un viaje, un fondo de emergencia o una compra importante) y apartá fondos sin moverlos de tus cuentas reales.
          </p>
          <button
            type="button"
            onClick={() => setFormModal({ isOpen: true, goal: null })}
            className={primaryButtonClass}
          >
            <Plus className="w-4 h-4" />
            <span>Crear mi primer objetivo</span>
          </button>
        </div>
      ) : (
        /* Goals Grid */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {goals.map((goal, idx) => (
            <SavingsGoalCard
              key={goal.id}
              goal={goal}
              onContribute={(g) => setContributeModal({ isOpen: true, goal: g })}
              onSpend={(g) => setSpendModal({ isOpen: true, goal: g })}
              onWithdraw={(g) => setWithdrawModal({ isOpen: true, goal: g })}
              onHistory={(g) => setHistoryModal({ isOpen: true, goal: g })}
              onEdit={(g) => setFormModal({ isOpen: true, goal: g })}
              onCancel={(g) => setCancelModal({ isOpen: true, goal: g })}
              onDelete={handleDeleteGoal}
              isOrganizing={isOrganizing}
              canMoveLeft={idx > 0}
              canMoveRight={idx < goals.length - 1}
              onMoveLeft={() => handleMoveGoal(idx, idx - 1)}
              onMoveRight={() => handleMoveGoal(idx, idx + 1)}
              onDragStart={handleDragStart}
              onDragOver={handleDragOver}
              onDragEnd={handleDragEnd}
              onDrop={handleDrop}
              isDragging={draggedId === goal.id}
            />
          ))}
        </div>
      )}

      {/* Modals */}
      <GoalFormModal
        isOpen={formModal.isOpen}
        goal={formModal.goal}
        onClose={() => setFormModal({ isOpen: false, goal: null })}
        onSuccess={handleGoalOperationSuccess}
      />

      <GoalContributeModal
        isOpen={contributeModal.isOpen}
        goal={contributeModal.goal}
        onClose={() => setContributeModal({ isOpen: false, goal: null })}
        onSuccess={handleGoalOperationSuccess}
      />

      <GoalWithdrawModal
        isOpen={withdrawModal.isOpen}
        goal={withdrawModal.goal}
        onClose={() => setWithdrawModal({ isOpen: false, goal: null })}
        onSuccess={handleGoalOperationSuccess}
      />

      <GoalSpendModal
        isOpen={spendModal.isOpen}
        goal={spendModal.goal}
        categories={categories}
        onClose={() => setSpendModal({ isOpen: false, goal: null })}
        onSuccess={handleGoalOperationSuccess}
      />

      <GoalCancelModal
        isOpen={cancelModal.isOpen}
        goal={cancelModal.goal}
        onClose={() => setCancelModal({ isOpen: false, goal: null })}
        onSuccess={handleGoalOperationSuccess}
      />

      <GoalHistoryModal
        isOpen={historyModal.isOpen}
        goal={historyModal.goal}
        onClose={() => setHistoryModal({ isOpen: false, goal: null })}
      />
    </div>
  );
}
