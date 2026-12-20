import React from 'react';
import { 
  Target, 
  Plus, 
  ArrowDownLeft, 
  ArrowUpRight, 
  History, 
  Edit3, 
  Trash2, 
  AlertTriangle, 
  Check, 
  ChevronRight,
  Landmark,
  TrendingUp,
  TrendingDown,
  Info
} from 'lucide-react';
import { formatMoney, formatPct, formatDate } from '../../utils/format';

export default function SavingsGoalCard({
  goal,
  onContribute,
  onSpend,
  onWithdraw,
  onHistory,
  onEdit,
  onCancel,
  onDelete,
  isOrganizing = false,
  canMoveLeft = false,
  canMoveRight = false,
  onMoveLeft,
  onMoveRight,
  onDragStart,
  onDragOver,
  onDragEnd,
  onDrop,
  isDragging = false
}) {
  const currency = goal.currency || 'ARS';
  const targetAmount = goal.target_amount || 0;
  const reservedCurrent = goal.reserved_current || 0;
  const spentTotal = goal.spent_total || 0;
  const savedTotal = goal.saved_total || 0;
  const progressPct = goal.progress_pct || 0;
  const pacing = goal.pacing || {};

  // Dual progress bar percentages
  const safeTarget = targetAmount > 0 ? targetAmount : 1;
  const reservedPct = Math.min(100, Math.max(0, (reservedCurrent / safeTarget) * 100));
  const spentPct = Math.min(100 - reservedPct, Math.max(0, (spentTotal / safeTarget) * 100));
  const expectedPct = (pacing.expected_by_today !== null && pacing.expected_by_today !== undefined && targetAmount > 0)
    ? Math.min(100, Math.max(0, (pacing.expected_by_today / safeTarget) * 100))
    : null;

  // Status & Pacing badge config
  const getPacingBadge = () => {
    if (goal.status === 'cancelled') {
      return {
        label: 'Cancelado',
        className: 'bg-slate-800 text-slate-400 border-slate-700',
        icon: null
      };
    }
    if (goal.status === 'completed' || pacing.pacing_status === 'completed') {
      return {
        label: '¡Objetivo logrado!',
        className: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
        icon: Check
      };
    }
    if (pacing.pacing_status === 'ahead') {
      return {
        label: 'Adelantado',
        className: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
        icon: TrendingUp
      };
    }
    if (pacing.pacing_status === 'on_track') {
      return {
        label: 'En ritmo',
        className: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30',
        icon: Target
      };
    }
    if (pacing.pacing_status === 'behind') {
      return {
        label: 'Ritmo insuficiente',
        className: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
        icon: TrendingDown
      };
    }
    if (pacing.pacing_status === 'overdue') {
      return {
        label: 'Plazo vencido',
        className: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
        icon: AlertTriangle
      };
    }
    return {
      label: 'Activo',
      className: 'bg-slate-800 text-slate-300 border-slate-700',
      icon: null
    };
  };

  const badge = getPacingBadge();
  const BadgeIcon = badge.icon;

  // Deadline calculation
  const renderDeadline = () => {
    if (!goal.target_date) {
      return <span className="text-slate-400">Sin fecha límite</span>;
    }
    const days = pacing.remaining_days;
    if (days === null || days === undefined) {
      return <span>Meta: {formatDate(goal.target_date)}</span>;
    }
    if (days > 0) {
      const months = (days / 30.4375).toFixed(1);
      return (
        <span>
          Meta: {formatDate(goal.target_date)} <span className="text-slate-400">({days} días · {months}m)</span>
        </span>
      );
    }
    if (days === 0) {
      return <span className="text-amber-400 font-medium">Meta: {formatDate(goal.target_date)} (Vence hoy)</span>;
    }
    return <span className="text-rose-400 font-medium">Meta: {formatDate(goal.target_date)} (Vencido hace {Math.abs(days)} días)</span>;
  };

  // Accounts backing this goal
  const backingAccounts = (goal.by_account || []).filter((acc) => acc.reserved_amount > 0);

  return (
    <div
      className={`bg-slate-900 border rounded-2xl p-5 shadow-lg flex flex-col justify-between transition-all duration-200 ${
        isDragging
          ? 'opacity-40 scale-95 border-dashed border-indigo-400'
          : isOrganizing
            ? 'border-indigo-500/40 hover:border-indigo-400 shadow-indigo-950/20'
            : 'border-slate-800 hover:border-slate-700'
      }`}
      draggable={Boolean(isOrganizing)}
      onDragStart={(e) => onDragStart && onDragStart(e, goal.id)}
      onDragOver={(e) => onDragOver && onDragOver(e, goal.id)}
      onDragEnd={onDragEnd}
      onDrop={(e) => onDrop && onDrop(e, goal.id)}
    >
      <div>
        {/* Top Header: Name, Badges */}
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div 
              className="w-3.5 h-3.5 rounded-full shrink-0 shadow-sm"
              style={{ backgroundColor: goal.color || '#6366f1' }}
            />
            <h3 className="text-base font-bold text-white truncate" title={goal.name}>
              {goal.name}
            </h3>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-slate-800 text-slate-300 border border-slate-700">
              {currency}
            </span>
            <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${badge.className}`}>
              {BadgeIcon && <BadgeIcon className="w-3 h-3" />}
              <span>{badge.label}</span>
            </span>
          </div>
        </div>

        {/* Deadline & Notes */}
        <div className="text-xs text-slate-400 mb-4 flex items-center justify-between">
          <div>{renderDeadline()}</div>
          {goal.start_date && (
            <span className="text-[11px] text-slate-500">Desde: {formatDate(goal.start_date)}</span>
          )}
        </div>

        {/* Big Savings Metric */}
        <div className="bg-slate-800/40 rounded-xl p-3.5 border border-slate-800 mb-4">
          <div className="flex items-baseline justify-between mb-1.5">
            <div>
              <span className="text-[11px] uppercase tracking-wider text-slate-400 block font-medium">
                Total Acumulado
              </span>
              <span className="text-xl font-extrabold text-white">
                {formatMoney(savedTotal, currency)}
              </span>
            </div>
            <div className="text-right">
              <span className="text-[11px] uppercase tracking-wider text-slate-400 block font-medium">
                Meta
              </span>
              <span className="text-sm font-semibold text-slate-300">
                {formatMoney(targetAmount, currency)}
              </span>
            </div>
          </div>

          {/* Dual Progress Bar */}
          <div className="relative w-full h-3.5 bg-slate-800 rounded-full overflow-hidden flex shadow-inner my-2">
            {/* Segment 1: Reserved current (emerald) */}
            <div 
              className="bg-emerald-500 h-full transition-all duration-300"
              style={{ width: `${reservedPct}%` }}
              title={`Disponible en cuentas: ${formatMoney(reservedCurrent, currency)} (${reservedPct.toFixed(1)}%)`}
            />
            {/* Segment 2: Spent total (indigo) */}
            <div 
              className="bg-indigo-500 h-full transition-all duration-300"
              style={{ width: `${spentPct}%` }}
              title={`Gastado en compras del objetivo: ${formatMoney(spentTotal, currency)} (${spentPct.toFixed(1)}%)`}
            />
            {/* Expected by today marker */}
            {expectedPct !== null && expectedPct > 0 && expectedPct <= 100 && (
              <div 
                className="absolute top-0 bottom-0 w-1 -ml-0.5 bg-white shadow-md z-10 rounded-sm"
                style={{ left: `${expectedPct}%` }}
                title={`Ahorro esperado a hoy: ${formatMoney(pacing.expected_by_today, currency)} (${expectedPct.toFixed(1)}%)`}
              />
            )}
          </div>

          {/* Progress Percent & Sub-legend */}
          <div className="flex items-center justify-between text-xs mt-1">
            <span className="font-bold text-emerald-400">
              {formatPct(progressPct, { signed: false })}
            </span>
            <span className="text-slate-400 text-[11px]">
              Faltan {formatMoney(Math.max(0, targetAmount - savedTotal), currency)}
            </span>
          </div>

          {/* Detail breakdown pills */}
          <div className="mt-2.5 pt-2 border-t border-slate-700/50 flex flex-wrap items-center justify-between gap-1 text-[11px]">
            <div className="flex items-center gap-1.5 text-slate-300">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span>Disponible: <strong className="text-emerald-400">{formatMoney(reservedCurrent, currency)}</strong></span>
            </div>
            {spentTotal > 0 && (
              <div className="flex items-center gap-1.5 text-slate-300">
                <span className="w-2 h-2 rounded-full bg-indigo-500" />
                <span>En compras: <strong className="text-indigo-400">{formatMoney(spentTotal, currency)}</strong></span>
              </div>
            )}
          </div>
        </div>

        {/* Pacing & Rhythm Panel */}
        {goal.status !== 'cancelled' && (
          <div className="bg-slate-800/20 rounded-xl p-3 border border-slate-800/80 mb-4 text-xs space-y-2">
            {/* Diagnosis */}
            {pacing.pacing_diagnosis && (
              <div className="flex items-start gap-1.5 text-slate-300">
                <Info className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-0.5" />
                <p className="leading-tight">{pacing.pacing_diagnosis}</p>
              </div>
            )}

            {/* Schedule & Monthly Effort */}
            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-800/60 text-[11px]">
              <div>
                <span className="text-slate-500 block">Cuota sugerida:</span>
                <span className="font-semibold text-slate-200">
                  {pacing.required_monthly_rate !== null && pacing.required_monthly_rate !== undefined
                    ? `${formatMoney(pacing.required_monthly_rate, currency)}/mes`
                    : '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Ritmo actual:</span>
                <span className="font-semibold text-slate-200">
                  {pacing.actual_monthly_rate > 0
                    ? `${formatMoney(pacing.actual_monthly_rate, currency)}/mes`
                    : 'Sin historial'}
                </span>
              </div>
            </div>

            {pacing.estimated_completion_date && (
              <div className="text-[11px] text-slate-400 pt-1">
                Llegarías el: <strong className="text-indigo-300">{formatDate(pacing.estimated_completion_date)}</strong>
              </div>
            )}
          </div>
        )}

        {/* Backing Accounts List */}
        <div className="mb-4">
          <div className="text-[11px] font-medium text-slate-400 mb-1.5 flex items-center gap-1">
            <Landmark className="w-3 h-3 text-slate-400" />
            <span>Fondos guardados en cuentas:</span>
          </div>
          {backingAccounts.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {backingAccounts.map((acc) => (
                <span 
                  key={acc.account_id}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] bg-slate-800/90 text-slate-300 border border-slate-700/70"
                >
                  <span 
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: acc.account_color || '#10b981' }}
                  />
                  <span className="font-medium">{acc.account_name}:</span>
                  <span className="font-semibold text-emerald-400">{formatMoney(acc.reserved_amount, currency)}</span>
                </span>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-slate-500 italic">
              Sin dinero reservado en este momento.
            </p>
          )}
        </div>

        {goal.notes && (
          <p className="text-xs text-slate-400 italic mb-4 line-clamp-2" title={goal.notes}>
            "{goal.notes}"
          </p>
        )}
      </div>

      {/* Action Buttons */}
      <div className="pt-3 border-t border-slate-800 flex flex-col gap-2">
        {isOrganizing ? (
          <div className="flex items-center justify-between text-xs py-1">
            <span className="text-slate-400">Arrastrá o mové con las flechas</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={!canMoveLeft}
                onClick={onMoveLeft}
                className={`p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition ${
                  !canMoveLeft ? 'opacity-25 cursor-not-allowed' : 'cursor-pointer'
                }`}
                title="Mover a la izquierda / antes"
              >
                <ChevronRight className="w-4 h-4 rotate-180" />
              </button>
              <button
                type="button"
                disabled={!canMoveRight}
                onClick={onMoveRight}
                className={`p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition ${
                  !canMoveRight ? 'opacity-25 cursor-not-allowed' : 'cursor-pointer'
                }`}
                title="Mover a la derecha / después"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <div
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-grab active:cursor-grabbing transition"
                title="Arrastrar para ordenar"
              >
                <svg className="w-4 h-4 text-slate-400" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <circle cx="9" cy="6" r="1.5" />
                  <circle cx="15" cy="6" r="1.5" />
                  <circle cx="9" cy="12" r="1.5" />
                  <circle cx="15" cy="12" r="1.5" />
                  <circle cx="9" cy="18" r="1.5" />
                  <circle cx="15" cy="18" r="1.5" />
                </svg>
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Primary Operations Row: Aportar, Gastar, Retirar */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => onContribute(goal)}
                disabled={goal.status === 'cancelled'}
                className="inline-flex items-center justify-center gap-1 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:hover:bg-emerald-600 text-white rounded-xl py-2 px-2 text-xs font-semibold transition shadow-sm"
                title="Aportar dinero a este objetivo"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Aportar</span>
              </button>

              <button
                type="button"
                onClick={() => onSpend(goal)}
                disabled={goal.status === 'cancelled' || reservedCurrent <= 0}
                className="inline-flex items-center justify-center gap-1 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:hover:bg-indigo-600 text-white rounded-xl py-2 px-2 text-xs font-semibold transition shadow-sm"
                title={reservedCurrent <= 0 ? 'No hay dinero reservado para gastar' : 'Registrar compra real usando los fondos de este objetivo'}
              >
                <ArrowDownLeft className="w-3.5 h-3.5" />
                <span>Gastar</span>
              </button>

              <button
                type="button"
                onClick={() => onWithdraw(goal)}
                disabled={goal.status === 'cancelled' || reservedCurrent <= 0}
                className="inline-flex items-center justify-center gap-1 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:hover:bg-slate-800 text-slate-200 border border-slate-700 rounded-xl py-2 px-2 text-xs font-medium transition"
                title={reservedCurrent <= 0 ? 'No hay fondos disponibles para retirar' : 'Liberar dinero reservado hacia la cuenta de origen'}
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                <span>Retirar</span>
              </button>
            </div>

            {/* Secondary Operations: Historial, Editar, Cancelar / Eliminar */}
            <div className="flex items-center justify-between text-xs pt-1 text-slate-400">
              <button
                type="button"
                onClick={() => onHistory(goal)}
                className="inline-flex items-center gap-1 hover:text-white transition px-2 py-1 rounded-lg hover:bg-slate-800"
                title="Ver auditoría y movimientos"
              >
                <History className="w-3.5 h-3.5" />
                <span>Historial</span>
              </button>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onEdit(goal)}
                  className="inline-flex items-center gap-1 hover:text-white transition p-1.5 rounded-lg hover:bg-slate-800"
                  title="Editar meta y datos"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>

                {goal.status === 'active' && (
                  <button
                    type="button"
                    onClick={() => onCancel(goal)}
                    className="inline-flex items-center gap-1 text-amber-400/80 hover:text-amber-300 transition p-1.5 rounded-lg hover:bg-amber-500/10"
                    title="Cancelar objetivo (liberar reservas y reembolsar)"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                  </button>
                )}

                {(goal.status === 'cancelled' || (reservedCurrent === 0 && spentTotal === 0)) && (
                  <button
                    type="button"
                    onClick={() => onDelete(goal)}
                    className="inline-flex items-center gap-1 text-rose-400/80 hover:text-rose-300 transition p-1.5 rounded-lg hover:bg-rose-500/10"
                    title="Eliminar objetivo permanentemente"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
