import React, { useState, useEffect, useCallback } from 'react';
import { 
  Target, 
  Plus, 
  RotateCcw, 
  Loader2, 
  Wallet,
  Landmark
} from 'lucide-react';
import { fetchSavingsGoals, deleteSavingsGoal } from '../../services/api';
import { formatMoney } from '../../utils/format';
import { SegmentedControl, ErrorBox, primaryButtonClass } from '../common/ui';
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

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadGoals}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition border border-slate-700"
            title="Recargar objetivos"
          >
            <RotateCcw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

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
          onChange={setStatusFilter}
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
          {goals.map((goal) => (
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
