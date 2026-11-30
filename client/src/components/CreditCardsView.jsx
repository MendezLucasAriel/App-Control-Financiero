import React, { useState, useEffect, useCallback } from 'react';
import { 
  CreditCard as CardIcon, 
  Plus, 
  Clock, 
  CheckCircle2, 
  AlertTriangle, 
  AlertCircle,
  Edit2, 
  Trash2, 
  Check, 
  ShoppingBag,
  Sparkles,
  Receipt
} from 'lucide-react';
import { 
  fetchCreditCards, 
  fetchCardStatement, 
  payCardStatement, 
  deleteCreditCard,
  updateInstallmentPayment
} from '../services/api';
import { formatCurrency, formatDate, formatMonthName, getTodayLocalDate, getCurrentLocalTime } from '../utils/format';
import CreditCardModal from './CreditCardModal';
import ImportModal from './ImportModal';

export default function CreditCardsView({ currentMonth, categories = [], refreshKey, onRefreshNeeded }) {
  const [cards, setCards] = useState([]);
  const [selectedCardId, setSelectedCardId] = useState(null);
  const [statement, setStatement] = useState(null);
  const [activeSubTab, setActiveSubTab] = useState('statement'); // 'statement', 'next_month'

  const [loading, setLoading] = useState(true);
  const [loadingStatement, setLoadingStatement] = useState(false);
  const [error, setError] = useState(null);

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [cardToEdit, setCardToEdit] = useState(null);
  const [payingStatement, setPayingStatement] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);

  // Load cards list
  const loadCards = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchCreditCards(currentMonth);
      if (res.success) {
        setCards(res.data || []);
        if (res.data?.length > 0) {
          // Keep selection or select first
          setSelectedCardId(prev => {
            const exists = res.data.some(c => c.id === prev);
            return exists ? prev : res.data[0].id;
          });
        } else {
          setSelectedCardId(null);
          setStatement(null);
        }
      } else {
        throw new Error(res.error || 'Error al cargar tarjetas.');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [currentMonth]);

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- load on month or refresh
    loadCards();
  }, [loadCards, refreshKey]);

  // Load detailed statement when selected card or month changes
  const loadStatement = useCallback(async (cardId) => {
    if (!cardId) return;
    setLoadingStatement(true);
    try {
      const res = await fetchCardStatement(cardId, currentMonth);
      if (res.success) {
        setStatement(res.data);
      } else {
        throw new Error(res.error || 'Error al cargar el resumen.');
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingStatement(false);
    }
  }, [currentMonth]);

  useEffect(() => {
    if (selectedCardId) {
      // eslint-disable-next-line react/set-state-in-effect
      loadStatement(selectedCardId);
    }
  }, [selectedCardId, loadStatement, refreshKey]);

  const handleCreateCard = () => {
    setCardToEdit(null);
    setIsModalOpen(true);
  };

  const handleEditCard = (card, e) => {
    if (e) e.stopPropagation();
    setCardToEdit(card);
    setIsModalOpen(true);
  };

  const handleDeleteCard = async (card, e) => {
    if (e) e.stopPropagation();
    if (!window.confirm(`¿Estás seguro de que deseas eliminar la tarjeta "${card.name}"?\n(Las cuotas y gastos existentes se conservarán).`)) {
      return;
    }
    try {
      const res = await deleteCreditCard(card.id);
      if (res.success) {
        loadCards();
        if (onRefreshNeeded) onRefreshNeeded();
      } else {
        alert(res.error || 'Error al eliminar la tarjeta.');
      }
    } catch (err) {
      alert(err.message);
    }
  };

  const handleCardSaved = () => {
    loadCards();
    if (onRefreshNeeded) onRefreshNeeded();
  };

  const handlePayFullStatement = async () => {
    if (!statement || !selectedCardId) return;
    const pendingCount = statement.installments.filter(i => !i.is_paid).length;
    if (pendingCount === 0) {
      alert('Todas las cuotas de este resumen ya están registradas como pagadas.');
      return;
    }

    if (!window.confirm(`¿Deseas marcar como pagadas las ${pendingCount} cuotas pendientes de este resumen por un total de ${formatCurrency(statement.totals.installments_pending_total)}?`)) {
      return;
    }

    setPayingStatement(true);
    try {
      const res = await payCardStatement(selectedCardId, { month: currentMonth });
      if (res.success) {
        loadCards();
        loadStatement(selectedCardId);
        if (onRefreshNeeded) onRefreshNeeded();
      } else {
        alert(res.error || 'Error al pagar el resumen.');
      }
    } catch (err) {
      alert(err.message);
    } finally {
      setPayingStatement(false);
    }
  };

  const handleToggleInstallment = async (inst) => {
    const newStatus = inst.is_paid ? 'pending' : 'paid';
    try {
      await updateInstallmentPayment(inst.id, {
        month: currentMonth,
        status: newStatus,
        payment_method: statement?.card?.name || 'Tarjeta de Crédito',
        create_transaction: true,
        date: getTodayLocalDate(),
        time: getCurrentLocalTime()
      });
      loadCards();
      loadStatement(selectedCardId);
      if (onRefreshNeeded) onRefreshNeeded();
    } catch (err) {
      alert(err.message);
    }
  };

  // Grand totals across all cards
  const totalAllCards = cards.reduce((acc, c) => acc + (c.summary?.statement_total || 0), 0);
  const totalPendingAllCards = cards.reduce((acc, c) => acc + (c.summary?.installments_pending_total || 0), 0);
  const totalOneTimeAllCards = cards.reduce((acc, c) => acc + (c.summary?.one_time_total || 0), 0);

  return (
    <div className="space-y-6">
      {/* Top Banner & Summary Cards */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-100 flex items-center gap-2">
            <CardIcon className="w-6 h-6 text-indigo-400" />
            Gestión de Tarjetas de Crédito
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Seguimiento de cierres, vencimientos y resúmenes para {formatMonthName(currentMonth)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setIsImportModalOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold active:scale-95 transition"
          >
            <Receipt className="w-4 h-4 text-indigo-400" />
            <span>Importar Resumen PDF</span>
          </button>
          <button
            onClick={handleCreateCard}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-md shadow-indigo-600/25 active:scale-95 transition"
          >
            <Plus className="w-4 h-4" />
            <span>Nueva Tarjeta</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Global Quick Stats */}
      {cards.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 shadow-sm">
            <div className="text-xs font-medium text-slate-400">Total a Pagar en Tarjetas ({formatMonthName(currentMonth)})</div>
            <div className="text-2xl font-bold text-slate-100 mt-1">
              {formatCurrency(totalAllCards)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Incluye cuotas y consumos del ciclo de facturación
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 shadow-sm">
            <div className="text-xs font-medium text-amber-400 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              Cuotas Pendientes de Pago
            </div>
            <div className="text-2xl font-bold text-amber-300 mt-1">
              {formatCurrency(totalPendingAllCards)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Monto pendiente de confirmar en los resúmenes
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 shadow-sm">
            <div className="text-xs font-medium text-indigo-400 flex items-center gap-1">
              <Receipt className="w-3.5 h-3.5" />
              Consumos en 1 Pago del Ciclo
            </div>
            <div className="text-2xl font-bold text-indigo-300 mt-1">
              {formatCurrency(totalOneTimeAllCards)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Gastos directos facturados en el período
            </div>
          </div>
        </div>
      )}

      {/* Wallet / Tarjetero */}
      {loading ? (
        <div className="p-12 text-center text-slate-500 text-xs">
          Cargando tarjetas de crédito...
        </div>
      ) : cards.length === 0 ? (
        <div className="p-10 rounded-2xl bg-slate-900 border border-slate-800 text-center max-w-xl mx-auto space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 shadow-sm">
            <CardIcon className="w-7 h-7" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-200">No tienes tarjetas de crédito registradas</h3>
            <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
              Registra tu primera tarjeta (ej. <span className="text-indigo-300 font-semibold">Visa Santander</span> o <span className="text-indigo-300 font-semibold">Mastercard Mercado Pago</span>) indicando sus días de cierre y vencimiento.
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-800/60 border border-slate-700/60 text-left text-xs text-slate-300 space-y-1.5">
            <div className="font-semibold text-indigo-300 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-yellow-400" />
              Vinculación Retroactiva Automática:
            </div>
            <p className="text-slate-400">
              Todas las compras en cuotas y gastos que ya hayas cargado con el nombre de tu tarjeta se vincularán y consolidarán automáticamente en su resumen correspondiente.
            </p>
          </div>
          <button
            onClick={handleCreateCard}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-md shadow-indigo-600/25 active:scale-95 transition"
          >
            <Plus className="w-4 h-4" />
            <span>Crear Primera Tarjeta</span>
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Card Carousel / Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {cards.map((card) => {
              const isSelected = card.id === selectedCardId;
              const summary = card.summary || {};

              return (
                <div
                  key={card.id}
                  onClick={() => setSelectedCardId(card.id)}
                  className={`relative cursor-pointer rounded-2xl p-5 transition-all transform duration-200 border overflow-hidden ${
                    isSelected
                      ? 'ring-2 ring-indigo-500 border-indigo-400/50 shadow-lg shadow-indigo-500/10 scale-[1.01]'
                      : 'bg-slate-900 border-slate-800 hover:border-slate-700 hover:bg-slate-850'
                  }`}
                  style={{
                    background: isSelected 
                      ? `linear-gradient(135deg, ${card.color || '#6366f1'}22 0%, #0f172a 75%)`
                      : undefined
                  }}
                >
                  {/* Color Accent Pill */}
                  <div 
                    className="absolute top-0 left-0 right-0 h-1.5"
                    style={{ backgroundColor: card.color || '#6366f1' }}
                  />

                  {/* Card Visual Header */}
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <div 
                          className="w-3 h-3 rounded-full"
                          style={{ backgroundColor: card.color || '#6366f1' }}
                        />
                        <span className="text-xs uppercase font-extrabold tracking-wider text-slate-400">
                          {card.brand || 'Tarjeta'}
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-slate-100 mt-0.5">
                        {card.name}
                      </h3>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        onClick={(e) => handleEditCard(card, e)}
                        className="p-1.5 text-slate-400 hover:text-slate-200 rounded-lg hover:bg-slate-800/80 transition"
                        title="Editar tarjeta"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={(e) => handleDeleteCard(card, e)}
                        className="p-1.5 text-slate-400 hover:text-rose-400 rounded-lg hover:bg-slate-800/80 transition"
                        title="Eliminar tarjeta"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Chip & Dummy Card Aesthetics */}
                  <div className="flex items-center justify-between my-3">
                    <div className="w-8 h-6 rounded-md bg-gradient-to-tr from-amber-400 to-amber-200 border border-amber-300/60 shadow-inner flex items-center justify-center">
                      <div className="w-4 h-3 border border-amber-600/40 rounded-sm" />
                    </div>
                    <span className="text-xs font-mono tracking-widest text-slate-500">
                      •••• •••• ••••
                    </span>
                  </div>

                  {/* Cycle Badges */}
                  <div className="flex flex-wrap items-center gap-1.5 mb-3 text-[11px]">
                    <span className="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700/80 text-slate-300 font-medium">
                      Cierre: <strong className="text-slate-100">{card.closing_day}</strong>
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700/80 text-slate-300 font-medium">
                      Vence: <strong className="text-slate-100">{card.due_day}</strong>
                    </span>

                    {/* Alert Status Pill */}
                    {summary.status === 'paid' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 font-medium">
                        <Check className="w-3 h-3 stroke-[2.5]" /> Pagada
                      </span>
                    ) : summary.status === 'overdue' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/10 text-rose-300 border border-rose-500/30 font-medium">
                        <AlertTriangle className="w-3 h-3" /> Vencida
                      </span>
                    ) : summary.is_closed ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-300 border border-amber-500/30 font-medium">
                        <Clock className="w-3 h-3" /> Cerrada {summary.days_until_due > 0 ? `(vence en ${summary.days_until_due}d)` : '(vence hoy)'}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-500/10 text-indigo-300 border border-indigo-500/30 font-medium">
                        {summary.days_until_closing > 0 ? `Cierra en ${summary.days_until_closing}d` : 'Cierra hoy'}
                      </span>
                    )}
                  </div>

                  {/* Resumen Total Footer */}
                  <div className="pt-3 border-t border-slate-800/80 flex items-end justify-between">
                    <div>
                      <span className="text-[10px] text-slate-400 block font-medium">
                        Total Resumen {formatMonthName(currentMonth)}:
                      </span>
                      <span className="text-lg font-bold text-slate-100">
                        {formatCurrency(summary.statement_total || 0)}
                      </span>
                    </div>

                    <div className="text-right text-[11px] text-slate-400">
                      <div>Cuotas: {summary.installments_count || 0} ({formatCurrency(summary.installments_total || 0)})</div>
                      <div>1 Pago: {summary.one_time_count || 0} ({formatCurrency(summary.one_time_total || 0)})</div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Statement Detailed Inspection Section */}
          {selectedCardId && (
            <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-hidden shadow-sm">
              {/* Card Statement Header Banner */}
              <div className="p-5 border-b border-slate-800 bg-slate-900/60 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span 
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: statement?.card?.color || '#6366f1' }}
                    />
                    <h3 className="text-base font-bold text-slate-100">
                      Resumen Detallado: {statement?.card?.name}
                    </h3>
                    {statement?.totals?.is_fully_paid ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-[11px] font-medium">
                        <Check className="w-3 h-3 stroke-[2.5]" /> Pagado
                      </span>
                    ) : statement?.totals?.installments_pending_total > 0 && statement?.billing_period?.is_past_due ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/10 text-rose-300 border border-rose-500/30 text-[11px] font-medium">
                        <AlertTriangle className="w-3 h-3" /> Vencido
                      </span>
                    ) : null}
                  </div>

                  {statement?.billing_period && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 text-xs text-slate-400">
                      <span>
                        Período de compras: <strong className="text-slate-200">{formatDate(statement.billing_period.from)}</strong> al <strong className="text-slate-200">{formatDate(statement.billing_period.to)}</strong>
                      </span>
                      <span>•</span>
                      <span>
                        Vencimiento: <strong className="text-indigo-300 font-semibold">{formatDate(statement.billing_period.due_date)}</strong>
                      </span>
                    </div>
                  )}
                </div>

                {/* Header Action Buttons */}
                <div className="flex items-center gap-2">
                  {statement?.totals?.installments_pending_total > 0 && (
                    <button
                      onClick={handlePayFullStatement}
                      disabled={payingStatement}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-sm transition active:scale-95 disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{payingStatement ? 'Procesando...' : 'Pagar Cuotas del Resumen'}</span>
                    </button>
                  )}

                  {/* Sub-tabs selector */}
                  <div className="flex p-0.5 rounded-lg bg-slate-800 border border-slate-700">
                    <button
                      onClick={() => setActiveSubTab('statement')}
                      className={`px-3 py-1 rounded-md text-xs font-medium transition ${
                        activeSubTab === 'statement'
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Este Resumen ({formatCurrency(statement?.totals?.statement_total || 0)})
                    </button>
                    <button
                      onClick={() => setActiveSubTab('next_month')}
                      className={`px-3 py-1 rounded-md text-xs font-medium transition ${
                        activeSubTab === 'next_month'
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Próximo Resumen ({formatCurrency(statement?.next_statement_preview?.estimated_total || 0)})
                    </button>
                  </div>
                </div>
              </div>

              {loadingStatement ? (
                <div className="p-8 text-center text-slate-500 text-xs">
                  Cargando detalle del resumen...
                </div>
              ) : activeSubTab === 'statement' ? (
                /* CURRENT STATEMENT TAB */
                <div className="p-5 space-y-6">
                  {/* Total breakdown cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-xl bg-slate-800/40 border border-slate-800">
                      <span className="text-[11px] text-slate-400 block font-medium">Cuotas del Mes</span>
                      <span className="text-base font-bold text-slate-100">
                        {formatCurrency(statement?.totals?.installments_total || 0)}
                      </span>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-800/40 border border-slate-800">
                      <span className="text-[11px] text-slate-400 block font-medium">Consumos del Ciclo</span>
                      <span className="text-base font-bold text-slate-100">
                        {formatCurrency(statement?.totals?.one_time_total || 0)}
                      </span>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-800/40 border border-slate-800">
                      <span className="text-[11px] text-emerald-400 block font-medium">Cuotas Abonadas</span>
                      <span className="text-base font-bold text-emerald-400">
                        {formatCurrency(statement?.totals?.installments_paid_total || 0)}
                      </span>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-800/40 border border-slate-800">
                      <span className="text-[11px] text-amber-400 block font-medium">Cuotas Pendientes</span>
                      <span className="text-base font-bold text-amber-300">
                        {formatCurrency(statement?.totals?.installments_pending_total || 0)}
                      </span>
                    </div>
                  </div>

                  {/* Section 1: Installments */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                        <ShoppingBag className="w-3.5 h-3.5 text-indigo-400" />
                        Compras en Cuotas Facturadas ({statement?.installments?.length || 0})
                      </h4>
                    </div>

                    {statement?.installments?.length === 0 ? (
                      <div className="p-4 rounded-xl bg-slate-800/30 border border-slate-800/80 text-xs text-slate-400 text-center">
                        No hay cuotas vigentes para {statement?.card?.name} en {formatMonthName(currentMonth)}.
                      </div>
                    ) : (
                      <div className="rounded-xl border border-slate-800 overflow-hidden divide-y divide-slate-800/60">
                        {statement?.installments?.map((inst) => (
                          <div 
                            key={inst.id}
                            className="p-3.5 flex items-center justify-between gap-3 bg-slate-900/40 hover:bg-slate-800/30 transition"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <button
                                onClick={() => handleToggleInstallment(inst)}
                                className={`w-6 h-6 rounded-lg flex items-center justify-center border transition ${
                                  inst.is_paid
                                    ? 'bg-emerald-500/20 border-emerald-500 text-emerald-400'
                                    : 'border-slate-700 text-transparent hover:border-slate-500'
                                }`}
                                title={inst.is_paid ? 'Marcar como pendiente' : 'Marcar como pagada'}
                              >
                                <Check className="w-3.5 h-3.5 stroke-[3]" />
                              </button>

                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-slate-200 truncate">
                                  {inst.description}
                                </div>
                                <div className="flex items-center gap-2 text-xs text-slate-400 mt-0.5">
                                  <span className="px-1.5 py-0.2 rounded bg-indigo-500/10 text-indigo-300 border border-indigo-500/20 text-[10px] font-semibold">
                                    Cuota {inst.current_installment_number}/{inst.total_installments}
                                  </span>
                                  {inst.category_name && (
                                    <span className="text-[11px] text-slate-400">
                                      {inst.category_name} {inst.subdivision_name ? `• ${inst.subdivision_name}` : ''}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="text-right flex-shrink-0">
                              <div className="text-sm font-bold text-slate-100">
                                {formatCurrency(inst.installment_amount)}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                Total: {formatCurrency(inst.total_amount)}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Section 2: One-time charges */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                        <Receipt className="w-3.5 h-3.5 text-indigo-400" />
                        Consumos Puntuales del Ciclo ({statement?.one_time_charges?.length || 0})
                      </h4>
                      <span className="text-xs text-slate-400">
                        {formatCurrency(statement?.totals?.one_time_total || 0)}
                      </span>
                    </div>

                    {statement?.one_time_charges?.length === 0 ? (
                      <div className="p-4 rounded-xl bg-slate-800/30 border border-slate-800/80 text-xs text-slate-400 text-center">
                        No hay consumos puntuales registrados en las fechas de este ciclo.
                      </div>
                    ) : (
                      <div className="rounded-xl border border-slate-800 overflow-hidden divide-y divide-slate-800/60">
                        {statement?.one_time_charges?.map((tx) => (
                          <div 
                            key={tx.id}
                            className="p-3 flex items-center justify-between gap-3 bg-slate-900/40 hover:bg-slate-800/30 transition text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-medium text-slate-200 truncate">
                                {tx.description || 'Gasto con tarjeta'}
                              </div>
                              <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-2">
                                <span>{formatDate(tx.date)}</span>
                                {tx.category_name && (
                                  <>
                                    <span>•</span>
                                    <span>{tx.category_name} {tx.subdivision_name ? `(${tx.subdivision_name})` : ''}</span>
                                  </>
                                )}
                              </div>
                            </div>

                            <div className="text-sm font-semibold text-slate-200">
                              {formatCurrency(tx.amount)}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                /* NEXT STATEMENT PREVIEW TAB */
                <div className="p-5 space-y-6">
                  <div className="p-4 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-xs text-slate-300 flex items-start gap-3">
                    <Sparkles className="w-5 h-5 text-indigo-400 flex-shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold text-indigo-200 text-sm">
                        Adelanto para {formatMonthName(statement?.next_statement_preview?.month)}
                      </div>
                      <p className="text-slate-400 mt-0.5 leading-relaxed">
                        Estas compras fueron realizadas después del cierre del ciclo actual (<strong>{formatDate(statement?.billing_period?.closing_date)}</strong>) y entrarán en la factura que vence el <strong>{formatDate(statement?.next_statement_preview?.due_date)}</strong>.
                      </p>
                    </div>
                  </div>

                  {/* Summary row */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-3 rounded-xl bg-slate-800/40 border border-slate-800">
                      <span className="text-[11px] text-slate-400 block font-medium">Cuotas Programadas</span>
                      <span className="text-base font-bold text-slate-100">
                        {formatCurrency(statement?.next_statement_preview?.installments_total || 0)}
                      </span>
                      <span className="text-[10px] text-slate-500 mt-0.5 block">
                        {statement?.next_statement_preview?.installments_count || 0} cuotas activas
                      </span>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-800/40 border border-slate-800">
                      <span className="text-[11px] text-slate-400 block font-medium">Consumos Ya Acumulados</span>
                      <span className="text-base font-bold text-slate-100">
                        {formatCurrency(statement?.next_statement_preview?.one_time_total || 0)}
                      </span>
                      <span className="text-[10px] text-slate-500 mt-0.5 block">
                        {statement?.next_statement_preview?.one_time_charges?.length || 0} compras post-cierre
                      </span>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-800/40 border border-slate-800">
                      <span className="text-[11px] text-indigo-300 block font-medium">Total Estimado Próximo Resumen</span>
                      <span className="text-base font-bold text-indigo-300">
                        {formatCurrency(statement?.next_statement_preview?.estimated_total || 0)}
                      </span>
                      <span className="text-[10px] text-slate-500 mt-0.5 block">
                        Vence: {formatDate(statement?.next_statement_preview?.due_date)}
                      </span>
                    </div>
                  </div>

                  {/* Post-closing charges list */}
                  <div className="space-y-3">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      Consumos Post-Cierre ({statement?.next_statement_preview?.one_time_charges?.length || 0})
                    </h4>

                    {statement?.next_statement_preview?.one_time_charges?.length === 0 ? (
                      <div className="p-4 rounded-xl bg-slate-800/30 border border-slate-800/80 text-xs text-slate-400 text-center">
                        Aún no has registrado consumos para el próximo resumen.
                      </div>
                    ) : (
                      <div className="rounded-xl border border-slate-800 overflow-hidden divide-y divide-slate-800/60">
                        {statement?.next_statement_preview?.one_time_charges?.map((tx) => (
                          <div 
                            key={tx.id}
                            className="p-3 flex items-center justify-between gap-3 bg-slate-900/40 hover:bg-slate-800/30 transition text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-medium text-slate-200 truncate">
                                {tx.description || 'Gasto con tarjeta'}
                              </div>
                              <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-2">
                                <span>{formatDate(tx.date)}</span>
                                {tx.category_name && (
                                  <>
                                    <span>•</span>
                                    <span>{tx.category_name} {tx.subdivision_name ? `(${tx.subdivision_name})` : ''}</span>
                                  </>
                                )}
                              </div>
                            </div>

                            <div className="text-sm font-semibold text-slate-200">
                              {formatCurrency(tx.amount)}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Credit Card Modal */}
      <CreditCardModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        cardToEdit={cardToEdit}
        onCardSaved={handleCardSaved}
      />

      {/* PDF / CSV Statement Importer Modal */}
      <ImportModal
        key={isImportModalOpen ? `cc-import-${selectedCardId || 'none'}` : 'cc-import-closed'}
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        categories={categories}
        initialMode="pdf"
        initialPaymentMethod={cards.find(c => c.id === selectedCardId)?.name || 'Mercado Pago'}
        onImportSuccess={() => {
          loadCards();
          if (selectedCardId) loadStatement(selectedCardId);
          if (onRefreshNeeded) onRefreshNeeded();
        }}
      />
    </div>
  );
}
