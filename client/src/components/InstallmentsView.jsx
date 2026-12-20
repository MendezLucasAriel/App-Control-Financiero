import React, { useState, useEffect, useCallback } from 'react';
import { 
  CreditCard, 
  Plus, 
  Calendar, 
  CheckCircle2, 
  Clock, 
  TrendingDown, 
  Trash2,
  Sparkles,
  X,
  Check,
  AlertTriangle,
  Loader2
} from 'lucide-react';
import { 
  ResponsiveContainer, 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip
} from 'recharts';
import { 
  fetchInstallments, 
  fetchInstallmentsSummary, 
  createInstallment, 
  updateInstallmentPayment, 
  deleteInstallment,
  fetchCreditCards
} from '../services/api';
import {
  formatCurrency,
  formatMonthName,
  getTodayLocalDate,
  getCurrentLocalTime,
  calculateInstallmentStartMonth
} from '../utils/format';
import { SegmentedControl } from './common/ui';

export default function InstallmentsView({ currentMonth, refreshKey, onRefreshNeeded }) {
  const [installments, setInstallments] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [togglingIds, setTogglingIds] = useState({});
  const [statusFilter, setStatusFilter] = useState('active');
  const [, setError] = useState(null);

  // New Installment Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [availableCards, setAvailableCards] = useState([]);
  const [description, setDescription] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [totalInstallments, setTotalInstallments] = useState(6);
  const [startMonth, setStartMonth] = useState(currentMonth);
  const [isManualStartMonth, setIsManualStartMonth] = useState(false);
  const [dueDay, setDueDay] = useState(10);
  const [selectedCardOption, setSelectedCardOption] = useState('');
  const [customCardOrEntity, setCustomCardOrEntity] = useState('');
  const [categoryId] = useState('');
  const [subdivisionId] = useState('');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadData = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const [listRes, summaryRes, cardsRes] = await Promise.all([
        fetchInstallments(currentMonth),
        fetchInstallmentsSummary(currentMonth),
        fetchCreditCards().catch(() => ({ success: false }))
      ]);

      if (listRes.success) {
        setInstallments(listRes.data || []);
        setHasLoaded(true);
      }
      if (summaryRes.success) setSummary(summaryRes.data || null);
      if (cardsRes.success && cardsRes.data) {
        setAvailableCards(cardsRes.data);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [currentMonth]);

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- data fetch on month or refresh change
    loadData();
  }, [loadData, refreshKey]);

  // Handle marking installment as paid/pending for this month
  const handleTogglePayment = async (item) => {
    if (togglingIds[item.id]) return;
    const newStatus = item.status_for_month === 'paid' ? 'pending' : 'paid';
    setTogglingIds((prev) => ({ ...prev, [item.id]: true }));
    try {
      await updateInstallmentPayment(item.id, {
        month: currentMonth,
        status: newStatus,
        create_transaction: true,
        payment_method: item.card_or_entity,
        date: getTodayLocalDate(),
        time: getCurrentLocalTime()
      });
      await loadData({ silent: true });
      if (onRefreshNeeded) onRefreshNeeded();
    } catch (err) {
      alert('Error al actualizar pago: ' + err.message);
    } finally {
      setTogglingIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  };

  // Delete plan
  const handleDelete = async (id, desc) => {
    if (!window.confirm(`¿Eliminar la compra en cuotas "${desc}"?`)) return;
    try {
      await deleteInstallment(id);
      await loadData();
      if (onRefreshNeeded) onRefreshNeeded();
    } catch (err) {
      alert(err.message);
    }
  };

  // Calculated values for new modal preview
  const parsedTotal = parseFloat(totalAmount) || 0;
  const parsedCuotas = parseInt(totalInstallments, 10) || 1;
  const calculatedPerMonth = parsedTotal > 0 && parsedCuotas > 0 ? (parsedTotal / parsedCuotas) : 0;

  // Calculate end month preview
  const getEndMonthPreview = (startM, count) => {
    if (!startM || !count) return '';
    const [y, m] = startM.split('-').map(Number);
    const d = new Date(y, m - 1 + count - 1, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  };
  const endMonthPreview = getEndMonthPreview(startMonth, parsedCuotas);
  const currentCardName = selectedCardOption === '__other__'
    ? (customCardOrEntity.trim() || 'Tarjeta de Crédito')
    : (selectedCardOption || 'Tarjeta de Crédito');

  const handleOpenModal = () => {
    setDescription('');
    setTotalAmount('');
    setTotalInstallments(6);
    const initialCard = availableCards.length > 0 ? availableCards[0] : null;
    const initialStartMonth = calculateInstallmentStartMonth(initialCard, new Date());
    setStartMonth(initialStartMonth);
    setIsManualStartMonth(false);
    setNotes('');
    if (availableCards.length > 0) {
      setSelectedCardOption(availableCards[0].name);
      setCustomCardOrEntity('');
      setDueDay(availableCards[0].due_day || 10);
    } else {
      setSelectedCardOption('__other__');
      setCustomCardOrEntity('Tarjeta de Crédito');
      setDueDay(10);
    }
    setIsModalOpen(true);
  };

  const handleCardOptionChange = (optionValue) => {
    setSelectedCardOption(optionValue);
    let card = null;
    if (optionValue !== '__other__') {
      card = availableCards.find(c => c.name === optionValue);
      if (card && card.due_day) {
        setDueDay(card.due_day);
      }
    }
    if (!isManualStartMonth) {
      setStartMonth(calculateInstallmentStartMonth(card, new Date()));
    }
  };

  const handleCreateInstallment = async (e) => {
    e.preventDefault();
    if (!description.trim() || parsedTotal <= 0) {
      alert('Por favor ingresa una descripción y el valor total del producto.');
      return;
    }

    const finalCardName = currentCardName;

    setIsSubmitting(true);
    try {
      const res = await createInstallment({
        description: description.trim(),
        total_amount: parsedTotal,
        total_installments: parsedCuotas,
        start_month: startMonth,
        due_day: Number(dueDay),
        card_or_entity: finalCardName,
        category_id: categoryId ? Number(categoryId) : null,
        subdivision_id: subdivisionId ? Number(subdivisionId) : null,
        notes: notes.trim() || null
      });

      if (!res.success) throw new Error(res.message);

      setIsModalOpen(false);
      setDescription('');
      setTotalAmount('');
      setTotalInstallments(6);
      setNotes('');
      await loadData();
      if (onRefreshNeeded) onRefreshNeeded();
    } catch (err) {
      alert(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const cuotasPresets = [3, 6, 9, 12, 18, 24];

  const isInstallmentFinished = (item) =>
    item.status_for_month === 'completed' ||
    (Number(item.total_installments) > 0 && Number(item.paid_installments_count) >= Number(item.total_installments));

  const finishedInstallments = installments.filter(isInstallmentFinished);
  const activeInstallments = installments.filter((item) => !isInstallmentFinished(item));
  const filteredInstallments =
    statusFilter === 'active'
      ? activeInstallments
      : statusFilter === 'completed'
        ? finishedInstallments
        : installments;

  const filterOptions = [
    { value: 'active', label: `Activos (${activeInstallments.length})` },
    { value: 'completed', label: `Finalizados (${finishedInstallments.length})` },
    { value: 'all', label: `Todos (${installments.length})` }
  ];

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 rounded-2xl bg-gradient-to-r from-slate-900 via-purple-950/40 to-slate-900 border border-slate-800 shadow-xl">
        <div>
          <div className="flex items-center gap-2">
            <CreditCard className="w-5 h-5 text-purple-400" />
            <h2 className="text-xl font-bold text-white tracking-tight">
              Compras en Cuotas y Deuda Total Financiada
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-1 max-w-2xl">
            Ingresa el <span className="text-purple-300 font-semibold">valor total del producto</span> y la cantidad de cuotas. El sistema calcula automáticamente la cuota mensual y la incorpora como gasto fijo en cada mes hasta que se completen los pagos.
          </p>
        </div>

        <button
          onClick={handleOpenModal}
          className="px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold transition shadow-md shadow-purple-600/25 flex items-center gap-2 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>+ Cargar Compra en Cuotas</span>
        </button>
      </div>

      {/* Global Metrics Cards */}
      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Deuda Total Restante */}
          <div className="p-5 rounded-2xl bg-slate-900/90 border border-purple-900/40 shadow-xl relative overflow-hidden flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-400">Deuda Total Restante</span>
              <div className="p-2 rounded-xl bg-purple-500/15 text-purple-400 border border-purple-500/30">
                <CreditCard className="w-4 h-4" />
              </div>
            </div>

            <div className="my-2">
              <p className="text-2xl font-black text-purple-300 tracking-tight">
                {formatCurrency(summary.total_remaining_debt)}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                De un total financiado de {formatCurrency(summary.total_financed)}
              </p>
            </div>

            <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
              <span>{summary.active_plans_count} planes activos</span>
              <span className="text-purple-400 font-medium font-mono">
                {summary.total_financed > 0 
                  ? `${Math.round((summary.total_paid / summary.total_financed) * 100)}% amortizado`
                  : '0%'}
              </span>
            </div>
          </div>

          {/* Compromiso Cuotas Este Mes */}
          <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 shadow-xl relative overflow-hidden flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-400">Compromiso en Cuotas (Mes)</span>
              <div className="p-2 rounded-xl bg-indigo-500/15 text-indigo-400 border border-indigo-500/30">
                <Calendar className="w-4 h-4" />
              </div>
            </div>

            <div className="my-2">
              <p className="text-2xl font-black text-white tracking-tight">
                {formatCurrency(summary.this_month_commitment)}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                sumado a tus gastos fijos de {formatMonthName(currentMonth)}
              </p>
            </div>

            <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
              <span>Reflejado en Gastos Fijos</span>
              {summary.this_month_overdue_count > 0 ? (
                <span className="text-rose-400 font-semibold flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3" /> {summary.this_month_overdue_count} cuota{summary.this_month_overdue_count > 1 ? 's' : ''} vencida{summary.this_month_overdue_count > 1 ? 's' : ''}
                </span>
              ) : (
                <span className="text-indigo-400 font-mono text-[10px]">{currentMonth}</span>
              )}
            </div>
          </div>

          {/* Total Ya Pagado */}
          <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 shadow-xl relative overflow-hidden flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-400">Total Ya Pagado</span>
              <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                <Check className="w-4 h-4" />
              </div>
            </div>

            <div className="my-2">
              <p className="text-2xl font-black text-emerald-400 tracking-tight">
                {formatCurrency(summary.total_paid)}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                Cuotas ya canceladas acumuladas
              </p>
            </div>

            <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
              <span>Progreso de cancelación</span>
              <span className="text-emerald-400 font-medium">En orden</span>
            </div>
          </div>

          {/* Fecha Libre de Deuda */}
          <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 shadow-xl relative overflow-hidden flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-400">Libre de Cuotas en</span>
              <div className="p-2 rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30">
                <Sparkles className="w-4 h-4" />
              </div>
            </div>

            <div className="my-2">
              <p className="text-xl font-black text-amber-300 tracking-tight">
                {summary.active_plans_count > 0 ? formatMonthName(summary.debt_free_month) : '¡Sin deudas activas!'}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                {summary.active_plans_count > 0 ? 'Último mes de tus planes actuales' : 'No tienes cuotas pendientes'}
              </p>
            </div>

            <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
              <span>Proyección fin de pagos</span>
              <span className="font-mono text-amber-400 text-[10px]">{summary.debt_free_month}</span>
            </div>
          </div>
        </div>
      )}

      {/* Timeline Projection Chart */}
      {summary?.timeline && summary.timeline.length > 0 && (
        <div className="p-6 rounded-2xl bg-slate-900/80 border border-slate-800 shadow-xl">
          <div className="flex items-center justify-between pb-4 border-b border-slate-800">
            <div>
              <h3 className="font-bold text-sm text-white flex items-center gap-2">
                <TrendingDown className="w-4 h-4 text-purple-400" />
                <span>Proyección de Cuotas Futuras (Curva de Desendeudamiento)</span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Observa cómo disminuye tu cuota mensual a medida que vencen tus planes a lo largo del tiempo.
              </p>
            </div>
          </div>

          <div className="pt-6 h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary.timeline.slice(0, 12)} margin={{ top: 10, right: 10, left: 10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="month" stroke="#64748b" fontSize={11} />
                <YAxis tickFormatter={(val) => `$${val / 1000}k`} stroke="#64748b" fontSize={11} />
                <Tooltip 
                  formatter={(val) => [formatCurrency(val), 'Compromiso']}
                  labelFormatter={(label) => formatMonthName(label)}
                  contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '12px', fontSize: '12px' }}
                />
                <Bar dataKey="amount" fill="#a855f7" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* List of Active & Completed Installments */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="px-6 py-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-200">
              Tus Compras Financiadas
            </h3>
            <span className="text-xs text-slate-400">
              Mostrando estado para: <strong className="text-white">{formatMonthName(currentMonth)}</strong>
            </span>
          </div>
          {installments.length > 0 && (
            <SegmentedControl
              options={filterOptions}
              value={statusFilter}
              onChange={setStatusFilter}
            />
          )}
        </div>

        {loading && !hasLoaded ? (
          <div className="p-12 text-center text-slate-400 text-sm">Cargando planes en cuotas...</div>
        ) : installments.length === 0 ? (
          <div className="p-12 text-center">
            <CreditCard className="w-10 h-10 text-slate-600 mx-auto mb-3" />
            <p className="text-sm font-semibold text-slate-300">No tienes compras en cuotas cargadas</p>
            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
              Carga tus compras con tarjeta ingresando el valor total del producto y la cantidad de cuotas.
            </p>
            <button
              onClick={() => setIsModalOpen(true)}
              className="mt-4 px-4 py-2 rounded-xl bg-purple-600 text-white text-xs font-semibold hover:bg-purple-500 transition inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" /> Cargar primera compra
            </button>
          </div>
        ) : filteredInstallments.length === 0 ? (
          <div className="p-10 text-center">
            <CheckCircle2 className="w-9 h-9 text-emerald-500/70 mx-auto mb-2.5" />
            <p className="text-sm font-semibold text-slate-300">
              {statusFilter === 'active'
                ? 'No tenés planes en cuotas activos'
                : 'Todavía no tenés planes finalizados'}
            </p>
            {statusFilter === 'active' && finishedInstallments.length > 0 && (
              <button
                type="button"
                onClick={() => setStatusFilter('completed')}
                className="mt-3 px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 transition"
              >
                Ver finalizados ({finishedInstallments.length})
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-800/60">
            {filteredInstallments.map(item => {
              const isPaidThisMonth = item.status_for_month === 'paid';
              const isOverdue = item.status_for_month === 'overdue';
              const isDueThisMonth = item.is_due_this_month;
              const isCompleted = item.status_for_month === 'completed';
              const isUpcoming = item.status_for_month === 'upcoming';
              const isToggling = Boolean(togglingIds[item.id]);

              return (
                <div key={item.id} className={`p-5 sm:px-6 transition flex flex-col gap-4 ${
                  isOverdue ? 'bg-rose-950/15 hover:bg-rose-950/25 border-l-2 border-l-rose-500' : 'hover:bg-slate-850/40'
                }`}>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    {/* Title & Card Info */}
                    <div className="flex items-start gap-3">
                      {isDueThisMonth && (
                        <button
                          type="button"
                          disabled={isToggling}
                          onClick={() => handleTogglePayment(item)}
                          title={
                            isPaidThisMonth 
                              ? 'Marcar cuota del mes como pendiente' 
                              : isOverdue
                                ? 'Vencida: Marcar cuota del mes como pagada'
                                : 'Marcar cuota del mes como pagada'
                          }
                          className={`p-2 rounded-xl border transition mt-0.5 disabled:opacity-60 disabled:cursor-wait ${
                            isPaidThisMonth
                              ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                              : isOverdue
                                ? 'bg-rose-500/20 text-rose-400 border-rose-500/40 hover:bg-emerald-500/20 hover:text-emerald-400 hover:border-emerald-500/30'
                                : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-emerald-400'
                          }`}
                        >
                          {isToggling ? (
                            <Loader2 className="w-5 h-5 animate-spin" />
                          ) : isPaidThisMonth ? (
                            <CheckCircle2 className="w-5 h-5" />
                          ) : isOverdue ? (
                            <AlertTriangle className="w-5 h-5" />
                          ) : (
                            <Clock className="w-5 h-5" />
                          )}
                        </button>
                      )}

                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className={`font-bold text-base ${isOverdue ? 'text-rose-100' : 'text-white'}`}>{item.description}</h4>
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-500/20 text-purple-300 border border-purple-500/30">
                            {item.card_or_entity || 'Tarjeta'}
                          </span>
                          {isCompleted && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                              Plan Finalizado
                            </span>
                          )}
                          {isUpcoming && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-400 border border-slate-700">
                              Comienza en {item.start_month}
                            </span>
                          )}
                          {isDueThisMonth && isPaidThisMonth && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                              Cuota Pagada
                            </span>
                          )}
                          {isDueThisMonth && isOverdue && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30 flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3" />
                              Vencida {item.days_overdue > 0 ? `(hace ${item.days_overdue}d)` : ''}
                            </span>
                          )}
                          {isDueThisMonth && !isPaidThisMonth && !isOverdue && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                              Pendiente
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400 mt-1">
                          <span>Vigencia: <strong>{item.start_month}</strong> hasta <strong>{item.end_month}</strong></span>
                          {isOverdue ? (
                            <span className="text-rose-400 font-semibold">• Venció el día {item.due_day} {item.days_overdue > 0 ? `(hace ${item.days_overdue} días)` : ''}</span>
                          ) : (
                            <span>• Vence el día {item.due_day}</span>
                          )}
                          {isDueThisMonth && (
                            <span className="text-purple-300 font-semibold">
                              (Cuota {item.current_installment_number} de {item.total_installments})
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Amounts */}
                    <div className="flex items-center justify-between sm:justify-end gap-4 pl-11 sm:pl-0">
                      <div className="text-right">
                        <p className="text-base font-bold text-purple-300">
                          {formatCurrency(item.installment_amount)} <span className="text-xs text-slate-400 font-normal">/ cuota</span>
                        </p>
                        <p className="text-xs text-slate-400">
                          Total financiado: {formatCurrency(item.total_amount)}
                        </p>
                      </div>

                      <button
                        onClick={() => handleDelete(item.id, item.description)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-slate-800 transition"
                        title="Eliminar compra en cuotas"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="space-y-1.5 pt-1 pl-0 sm:pl-11">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-400">
                        {isCompleted 
                          ? `${item.total_installments} de ${item.total_installments} cuotas pagadas (100%)`
                          : isUpcoming
                          ? `0 de ${item.total_installments} cuotas pagadas`
                          : `Cuota ${item.current_installment_number} de ${item.total_installments} en curso`}
                      </span>
                      <span className="text-slate-400 font-mono">
                        Resta pagar: <strong className="text-white">{formatCurrency(item.remaining_debt)}</strong>
                      </span>
                    </div>

                    <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden border border-slate-700/60">
                      <div 
                        className="h-full bg-gradient-to-r from-purple-600 to-indigo-500 transition-all duration-500 rounded-full"
                        style={{ width: `${item.progress_percent}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* MODAL: Nueva Compra en Cuotas */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="relative w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-purple-400" />
                <h3 className="text-base font-bold text-white">
                  Cargar Compra en Cuotas
                </h3>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateInstallment} className="p-6 space-y-4">
              {/* Description */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Producto / Descripción del Gasto *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Ej: Smart TV 55, Lavarropas, Notebook, Zapatillas"
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
              </div>

              {/* Valor Total del Producto */}
              <div>
                <label className="block text-xs font-semibold text-purple-300 mb-1">
                  Valor Total del Producto ($) *
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-slate-400 font-bold">$</span>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={totalAmount}
                    onChange={(e) => setTotalAmount(e.target.value)}
                    placeholder="Monto total financiado (ej: 300000)"
                    className="w-full pl-8 pr-3 py-2.5 bg-slate-800 border border-purple-500/50 rounded-xl text-white font-bold text-base focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Ingresa el monto total final. El sistema calculará el valor de cada cuota automáticamente.
                </p>
              </div>

              {/* Cantidad de Cuotas */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Cantidad de Cuotas *
                </label>
                <div className="grid grid-cols-6 gap-1.5 mb-2">
                  {cuotasPresets.map(c => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setTotalInstallments(c)}
                      className={`py-1.5 rounded-lg text-xs font-bold transition border ${
                        parseInt(totalInstallments, 10) === c
                          ? 'bg-purple-600 text-white border-purple-400 shadow-md'
                          : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                      }`}
                    >
                      {c} cuotas
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min="1"
                  max="120"
                  required
                  value={totalInstallments}
                  onChange={(e) => setTotalInstallments(e.target.value)}
                  placeholder="Otra cantidad de cuotas..."
                  className="w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-1 focus:ring-purple-500"
                />
              </div>

              {/* Live Calculation Preview Card */}
              {parsedTotal > 0 && (
                <div className="p-4 rounded-xl bg-purple-950/40 border border-purple-700/60 text-xs space-y-1.5">
                  <div className="flex items-center justify-between font-bold">
                    <span className="text-purple-200">Cálculo Automático por Cuota:</span>
                    <span className="text-base text-white">{formatCurrency(calculatedPerMonth)} / mes</span>
                  </div>
                  <div className="text-slate-300 text-[11px] flex items-center justify-between">
                    <span>Duración: {parsedCuotas} meses</span>
                    <span>Desde {formatMonthName(startMonth)} hasta {formatMonthName(endMonthPreview)}</span>
                  </div>
                  <p className="text-[10px] text-purple-300/80 pt-1 border-t border-purple-800/40">
                    Se sumará como gasto fijo de {formatCurrency(calculatedPerMonth)} cada mes hasta que venza en {formatMonthName(endMonthPreview)}.
                  </p>
                </div>
              )}

              {/* Tarjeta / Billetera y Día de Vencimiento */}
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Tarjeta / Entidad *
                    </label>
                    <select
                      value={selectedCardOption}
                      onChange={(e) => handleCardOptionChange(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-purple-500"
                    >
                      {availableCards.length > 0 && (
                        <optgroup label="Tarjetas de Crédito">
                          {availableCards.map(c => (
                            <option key={c.id} value={c.name}>
                              {c.name} (Vence día {c.due_day})
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <option value="__other__">Otra entidad o préstamo...</option>
                    </select>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-semibold text-slate-300">
                        Mes de la 1° Cuota
                      </label>
                      {isManualStartMonth && (
                        <button
                          type="button"
                          onClick={() => {
                            const card = availableCards.find(c => c.name === selectedCardOption);
                            setStartMonth(calculateInstallmentStartMonth(card, new Date()));
                            setIsManualStartMonth(false);
                          }}
                          className="text-[10px] text-purple-400 hover:text-purple-300 underline cursor-pointer"
                        >
                          Recalcular por tarjeta
                        </button>
                      )}
                    </div>
                    <input
                      type="month"
                      required
                      value={startMonth}
                      onChange={(e) => {
                        setStartMonth(e.target.value);
                        setIsManualStartMonth(true);
                      }}
                      className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-purple-500"
                    />
                    <p className="text-[11px] text-slate-400 mt-1">
                      {isManualStartMonth ? (
                        <span className="text-amber-400/90">✏️ Mes seleccionado manualmente.</span>
                      ) : (
                        <span className="text-purple-300/80">⚡ Calculado automáticamente según el ciclo de facturación.</span>
                      )}
                    </p>
                  </div>
                </div>

                {selectedCardOption === '__other__' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Nombre de la Entidad / Préstamo *
                    </label>
                    <input
                      type="text"
                      required
                      value={customCardOrEntity}
                      onChange={(e) => setCustomCardOrEntity(e.target.value)}
                      placeholder="Ej: Préstamo Banco Galicia, Crédito Personal, etc."
                      className="w-full px-3 py-2 bg-slate-800 border border-purple-500/50 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-purple-500"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Día de Vencimiento del Resumen (1 al 31)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    value={dueDay}
                    onChange={(e) => setDueDay(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                  {selectedCardOption !== '__other__' && selectedCardOption && (
                    <p className="text-[11px] text-purple-300/80 mt-1">
                      📅 Sincronizado automáticamente con el día de vencimiento de {selectedCardOption}.
                    </p>
                  )}
                </div>

                {/* Categorización automática */}
                <div className="p-2.5 rounded-xl bg-slate-800/60 border border-purple-900/40 text-xs flex items-center justify-between">
                  <span className="text-slate-400 text-[11px]">Categoría contable:</span>
                  <span className="font-semibold text-purple-300 text-[11px]">
                    Pago de obligaciones › {currentCardName}
                  </span>
                </div>
              </div>

              {/* Submit Buttons */}
              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white text-xs font-semibold transition"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || parsedTotal <= 0}
                  className="flex-1 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold transition shadow-md shadow-purple-600/25 disabled:opacity-50"
                >
                  {isSubmitting ? 'Cargando...' : 'Cargar Compra'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
