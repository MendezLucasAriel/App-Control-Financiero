import React, { useState, useEffect, useCallback } from 'react';
import { 
  Pin, 
  Plus,
  CheckCircle2,
  Clock, 
  History, 
  Edit3, 
  Trash2,
  Info,
  X,
  CreditCard,
  AlertTriangle,
  ChevronDown,
  Check,
  Loader2
} from 'lucide-react';
import { 
  fetchFixedExpenses, 
  fetchFixedExpenseHistory, 
  createFixedExpense, 
  updateFixedExpense,
  updateFixedExpenseAmount, 
  updateFixedExpensePayment, 
  deleteFixedExpense,
  updateInstallmentPayment,
  fetchAccounts,
  fetchCreditCards
} from '../services/api';
import AccountSelect from './accounts/AccountSelect';
import { LIQUID_ACCOUNT_TYPES, resolveDefaultPaymentMethod, buildPaymentMethodSuggestions } from './accounts/labels';
import { SegmentedControl } from './common/ui';
import { formatCurrency, formatMoney, formatMonthName, getTodayLocalDate, getCurrentLocalTime } from '../utils/format';

export default function FixedExpensesView({ currentMonth, categories, refreshKey, onRefreshNeeded }) {
  const [fixedExpenses, setFixedExpenses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [togglingIds, setTogglingIds] = useState({});
  const [, setError] = useState(null);

  // Available Accounts & Cards for payment method selection
  const [availableAccounts, setAvailableAccounts] = useState([]);
  const [availableCards, setAvailableCards] = useState([]);
  const [openOverrideMenuId, setOpenOverrideMenuId] = useState(null);

  // Edit Modal state (general info + versioned amount & payment method)
  const [selectedExpenseForEdit, setSelectedExpenseForEdit] = useState(null);
  const [editName, setEditName] = useState('');
  const [editCurrency, setEditCurrency] = useState('ARS');
  const [editAmount, setEditAmount] = useState('');
  const [editDueDay, setEditDueDay] = useState(10);
  const [editCategoryId, setEditCategoryId] = useState('');
  const [editSubdivisionId, setEditSubdivisionId] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editPaymentMethod, setEditPaymentMethod] = useState('Efectivo');
  const [editAccountId, setEditAccountId] = useState('');
  const [editEffectiveFrom, setEditEffectiveFrom] = useState(currentMonth);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // History Modal state
  const [selectedExpenseForHistory, setSelectedExpenseForHistory] = useState(null);
  const [historyVersions, setHistoryVersions] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // New Fixed Expense Modal state
  const [isNewModalOpen, setIsNewModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCurrency, setNewCurrency] = useState('ARS');
  const [newInitialAmount, setNewInitialAmount] = useState('');
  const [newDueDay, setNewDueDay] = useState(10);
  const [newCategoryId, setNewCategoryId] = useState('');
  const [newSubdivisionId, setNewSubdivisionId] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [newPaymentMethod, setNewPaymentMethod] = useState('Efectivo');
  const [newAccountId, setNewAccountId] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  const defaultFixedPm = resolveDefaultPaymentMethod(availableAccounts);
  const fixedPaymentSuggestions = buildPaymentMethodSuggestions(availableAccounts, availableCards);

  const handleOpenNewModal = () => {
    setNewPaymentMethod(defaultFixedPm);
    setNewAccountId('');
    setIsNewModalOpen(true);
  };

  const loadFixedExpenses = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await fetchFixedExpenses(currentMonth);
      if (res.success) {
        setFixedExpenses(res.data || []);
        setHasLoaded(true);
      } else {
        throw new Error(res.error || 'Error al cargar gastos fijos');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [currentMonth]);

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- data fetch on month or refresh change
    loadFixedExpenses();
  }, [loadFixedExpenses, refreshKey]);

  useEffect(() => {
    fetchAccounts(false).then((res) => {
      if (res.success) setAvailableAccounts(res.data || []);
    }).catch(() => {});
    fetchCreditCards().then((res) => {
      if (res.success) setAvailableCards(res.data || []);
    }).catch(() => {});
  }, [refreshKey]);

  // Handle Payment Status Toggle (1-click default payment)
  const handleTogglePayment = async (item) => {
    if (togglingIds[item.id]) return;
    const newStatus = item.payment_status === 'paid' ? 'pending' : 'paid';
    setTogglingIds((prev) => ({ ...prev, [item.id]: true }));
    try {
      if (item.is_installment) {
        await updateInstallmentPayment(item.real_installment_id, {
          month: currentMonth,
          status: newStatus,
          create_transaction: true,
          payment_method: item.card_or_entity,
          date: getTodayLocalDate(),
          time: getCurrentLocalTime()
        });
      } else {
        await updateFixedExpensePayment(item.id, {
          month: currentMonth,
          status: newStatus,
          create_transaction: true,
          payment_method: item.payment_method || defaultFixedPm,
          account_id: item.account_id || null,
          date: getTodayLocalDate(),
          time: getCurrentLocalTime()
        });
      }
      await loadFixedExpenses({ silent: true });
      if (onRefreshNeeded) onRefreshNeeded();
    } catch (err) {
      alert('Error al actualizar estado de pago: ' + err.message);
    } finally {
      setTogglingIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  };

  // Handle Override Payment for this specific month only
  const handlePayWithOverride = async (item, overridePm, overrideAccId = null) => {
    if (togglingIds[item.id]) return;
    setOpenOverrideMenuId(null);
    setTogglingIds((prev) => ({ ...prev, [item.id]: true }));
    try {
      await updateFixedExpensePayment(item.id, {
        month: currentMonth,
        status: 'paid',
        create_transaction: true,
        payment_method: overridePm || defaultFixedPm,
        account_id: overrideAccId,
        date: getTodayLocalDate(),
        time: getCurrentLocalTime()
      });
      await loadFixedExpenses({ silent: true });
      if (onRefreshNeeded) onRefreshNeeded();
    } catch (err) {
      alert('Error al registrar pago con medio alternativo: ' + err.message);
    } finally {
      setTogglingIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  };

  // Open Edit Modal
  const handleOpenEditModal = (item) => {
    setSelectedExpenseForEdit(item);
    setEditName(item.name || '');
    setEditCurrency(item.currency || 'ARS');
    setEditAmount(String(item.current_amount || ''));
    setEditDueDay(item.due_day || 10);
    setEditCategoryId(item.category_id ? String(item.category_id) : '');
    setEditSubdivisionId(item.subdivision_id ? String(item.subdivision_id) : '');
    setEditNotes(item.notes || '');
    setEditPaymentMethod(item.default_payment_method || item.payment_method || defaultFixedPm);
    setEditAccountId(item.default_account_id ? String(item.default_account_id) : (item.account_id ? String(item.account_id) : ''));
    setEditEffectiveFrom(currentMonth);
  };

  // Save Edit Modal
  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editName.trim()) {
      alert('Por favor ingresa un nombre.');
      return;
    }
    if (!editAmount || isNaN(editAmount) || Number(editAmount) <= 0) {
      alert('Por favor ingresa un monto válido.');
      return;
    }
    if (!editEffectiveFrom) {
      alert('Por favor selecciona el mes a partir del cual rige el cambio.');
      return;
    }

    setIsSavingEdit(true);
    try {
      // 1. Update general info
      const generalRes = await updateFixedExpense(selectedExpenseForEdit.id, {
        name: editName.trim(),
        currency: editCurrency,
        category_id: editCategoryId ? Number(editCategoryId) : null,
        subdivision_id: editSubdivisionId ? Number(editSubdivisionId) : null,
        due_day: Number(editDueDay),
        notes: editNotes.trim() || null
      });
      if (!generalRes.success) throw new Error(generalRes.message || 'Error al actualizar información general');

      // 2. Update versioned amount & payment method
      const versionRes = await updateFixedExpenseAmount(selectedExpenseForEdit.id, {
        new_amount: Number(editAmount),
        currency: editCurrency,
        payment_method: editPaymentMethod.trim() || defaultFixedPm,
        account_id: editAccountId ? Number(editAccountId) : null,
        effective_from: editEffectiveFrom
      });
      if (!versionRes.success) throw new Error(versionRes.message || 'Error al actualizar condiciones');

      setSelectedExpenseForEdit(null);
      await loadFixedExpenses();
      if (onRefreshNeeded) onRefreshNeeded();
    } catch (err) {
      alert(err.message);
    } finally {
      setIsSavingEdit(false);
    }
  };

  // Open History Modal
  const handleOpenHistoryModal = async (item) => {
    setSelectedExpenseForHistory(item);
    setLoadingHistory(true);
    try {
      const res = await fetchFixedExpenseHistory(item.id);
      if (res.success) {
        setHistoryVersions(res.data || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingHistory(false);
    }
  };

  // Create New Fixed Expense
  const handleCreateFixedExpense = async (e) => {
    e.preventDefault();
    if (!newName.trim() || !newInitialAmount) return;

    setIsCreating(true);
    try {
      const res = await createFixedExpense({
        name: newName.trim(),
        currency: newCurrency,
        amount: Number(newInitialAmount),
        effective_from: currentMonth,
        due_day: Number(newDueDay),
        category_id: newCategoryId ? Number(newCategoryId) : null,
        subdivision_id: newSubdivisionId ? Number(newSubdivisionId) : null,
        notes: newNotes.trim() || null,
        payment_method: newPaymentMethod.trim() || defaultFixedPm,
        account_id: newAccountId ? Number(newAccountId) : null
      });

      if (!res.success) throw new Error(res.message);

      setIsNewModalOpen(false);
      setNewName('');
      setNewCurrency('ARS');
      setNewInitialAmount('');
      setNewNotes('');
      setNewPaymentMethod(defaultFixedPm);
      setNewAccountId('');
      await loadFixedExpenses();
      if (onRefreshNeeded) onRefreshNeeded();
    } catch (err) {
      alert(err.message);
    } finally {
      setIsCreating(false);
    }
  };

  // Delete
  const handleDelete = async (id, name) => {
    if (!window.confirm(`¿Estás seguro de eliminar el gasto fijo "${name}"?`)) return;
    try {
      await deleteFixedExpense(id);
      await loadFixedExpenses();
      if (onRefreshNeeded) onRefreshNeeded();
    } catch (err) {
      alert(err.message);
    }
  };

  const totalFixedArs = fixedExpenses
    .filter(i => (i.currency || 'ARS') === 'ARS')
    .reduce((acc, item) => acc + (Number(item.current_amount) || 0), 0);
  const totalFixedUsd = fixedExpenses
    .filter(i => i.currency === 'USD')
    .reduce((acc, item) => acc + (Number(item.current_amount) || 0), 0);

  const totalPaidArs = fixedExpenses
    .filter(item => item.payment_status === 'paid' && (item.currency || 'ARS') === 'ARS')
    .reduce((acc, item) => acc + (Number(item.current_amount) || 0), 0);
  const totalPaidUsd = fixedExpenses
    .filter(item => item.payment_status === 'paid' && item.currency === 'USD')
    .reduce((acc, item) => acc + (Number(item.current_amount) || 0), 0);

  const overdueItems = fixedExpenses.filter(item => item.payment_status === 'overdue');
  const totalOverdueArs = overdueItems
    .filter(i => (i.currency || 'ARS') === 'ARS')
    .reduce((acc, item) => acc + (Number(item.current_amount) || 0), 0);
  const totalOverdueUsd = overdueItems
    .filter(i => i.currency === 'USD')
    .reduce((acc, item) => acc + (Number(item.current_amount) || 0), 0);

  const pendingItems = fixedExpenses.filter(item => item.payment_status === 'pending');
  const totalPendingArs = pendingItems
    .filter(i => (i.currency || 'ARS') === 'ARS')
    .reduce((acc, item) => acc + (Number(item.current_amount) || 0), 0);
  const totalPendingUsd = pendingItems
    .filter(i => i.currency === 'USD')
    .reduce((acc, item) => acc + (Number(item.current_amount) || 0), 0);

  const expenseCategories = categories.filter(c => c.type === 'gasto');
  const selectedNewCat = expenseCategories.find(c => String(c.id) === String(newCategoryId));

  return (
    <div className="space-y-6">
      {/* Top Banner / Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 rounded-2xl bg-gradient-to-r from-slate-900 to-indigo-950/40 border border-slate-800 shadow-xl">
        <div>
          <div className="flex items-center gap-2">
            <Pin className="w-5 h-5 text-indigo-400" />
            <h2 className="text-xl font-bold text-white tracking-tight">
              Gastos Fijos ({formatMonthName(currentMonth)})
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-1 max-w-xl">
            Los gastos fijos cuentan con <span className="text-indigo-300 font-semibold">vigencia histórica por mes</span>. Al actualizar un monto, solo impacta a partir del mes elegido, preservando tus balances de meses pasados.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={handleOpenNewModal}
            className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition shadow-md shadow-indigo-600/25 flex items-center gap-2"
          >
            <Plus className="w-4 h-4" />
            <span>Nuevo Gasto Fijo</span>
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 shadow-md">
          <p className="text-xs text-slate-400 font-medium">Total Fijos Mes</p>
          <div className="flex items-baseline gap-2 flex-wrap mt-1">
            <span className="text-xl font-bold text-white">{formatMoney(totalFixedArs, 'ARS')}</span>
            {totalFixedUsd > 0 && (
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                +{formatMoney(totalFixedUsd, 'USD')}
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">{fixedExpenses.length} servicios y obligaciones</p>
        </div>

        <div className="p-4 rounded-xl bg-emerald-950/20 border border-emerald-800/40 shadow-md">
          <p className="text-xs text-emerald-400 font-medium">Ya Pagados</p>
          <div className="flex items-baseline gap-2 flex-wrap mt-1">
            <span className="text-xl font-bold text-emerald-300">{formatMoney(totalPaidArs, 'ARS')}</span>
            {totalPaidUsd > 0 && (
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                +{formatMoney(totalPaidUsd, 'USD')}
              </span>
            )}
          </div>
          <p className="text-[11px] text-emerald-500/80 mt-0.5">
            {fixedExpenses.filter(i => i.payment_status === 'paid').length} de {fixedExpenses.length} abonados
          </p>
        </div>

        <div className="p-4 rounded-xl bg-amber-950/20 border border-amber-800/40 shadow-md">
          <p className="text-xs text-amber-400 font-medium">Pendientes (A vencer)</p>
          <div className="flex items-baseline gap-2 flex-wrap mt-1">
            <span className="text-xl font-bold text-amber-300">{formatMoney(totalPendingArs, 'ARS')}</span>
            {totalPendingUsd > 0 && (
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                +{formatMoney(totalPendingUsd, 'USD')}
              </span>
            )}
          </div>
          <p className="text-[11px] text-amber-500/80 mt-0.5">
            {pendingItems.length} obligaciones a término
          </p>
        </div>

        <div className={`p-4 rounded-xl shadow-md border transition ${
          overdueItems.length > 0 
            ? 'bg-rose-950/30 border-rose-800/60' 
            : 'bg-slate-900/80 border-slate-800'
        }`}>
          <div className="flex items-center justify-between">
            <p className={`text-xs font-medium ${overdueItems.length > 0 ? 'text-rose-400' : 'text-slate-400'}`}>
              Obligaciones Vencidas
            </p>
            {overdueItems.length > 0 && (
              <span className="p-1 rounded-md bg-rose-500/20 text-rose-400 animate-pulse">
                <AlertTriangle className="w-3.5 h-3.5" />
              </span>
            )}
          </div>
          <div className="flex items-baseline gap-2 flex-wrap mt-1">
            <span className={`text-xl font-bold ${overdueItems.length > 0 ? 'text-rose-300' : 'text-slate-400'}`}>
              {formatMoney(totalOverdueArs, 'ARS')}
            </span>
            {totalOverdueUsd > 0 && (
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/20">
                +{formatMoney(totalOverdueUsd, 'USD')}
              </span>
            )}
          </div>
          <p className={`text-[11px] mt-0.5 ${overdueItems.length > 0 ? 'text-rose-400 font-semibold' : 'text-slate-500'}`}>
            {overdueItems.length > 0 ? `${overdueItems.length} vencida${overdueItems.length > 1 ? 's' : ''} sin abonar` : 'Al día, sin vencimientos impagos'}
          </p>
        </div>
      </div>

      {/* Fixed Expenses List */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl shadow-xl">
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between rounded-t-2xl">
          <h3 className="text-sm font-bold text-slate-200">
            Obligaciones de {formatMonthName(currentMonth)}
          </h3>
          <span className="text-xs text-slate-400">
            Vigencia activa para: <span className="font-mono text-indigo-400">{currentMonth}</span>
          </span>
        </div>

        {loading && !hasLoaded ? (
          <div className="p-12 text-center text-slate-400 text-sm">Cargando gastos fijos...</div>
        ) : fixedExpenses.length === 0 ? (
          <div className="p-12 text-center">
            <Pin className="w-10 h-10 text-slate-600 mx-auto mb-3" />
            <p className="text-sm font-semibold text-slate-300">No tienes gastos fijos registrados</p>
            <p className="text-xs text-slate-500 mt-1">
              Agrega tu alquiler, expensas, internet, servicios o suscripciones para controlarlos mes a mes.
            </p>
            <button
              onClick={handleOpenNewModal}
              className="mt-4 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-500 transition inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" /> Agregar primer gasto fijo
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/60 rounded-b-2xl">
            {fixedExpenses.map(item => {
              const isPaid = item.payment_status === 'paid';
              const isOverdue = item.payment_status === 'overdue';
              const isMenuOpen = openOverrideMenuId === item.id;
              const isToggling = Boolean(togglingIds[item.id]);
              const effectivePm = item.payment_method || item.default_payment_method || defaultFixedPm;

              return (
                <div 
                  key={item.id} 
                  className={`p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition last:rounded-b-2xl ${
                    isOverdue ? 'bg-rose-950/15 hover:bg-rose-950/25 border-l-2 border-l-rose-500' : 'hover:bg-slate-850/50'
                  } ${isMenuOpen ? 'relative z-40' : ''}`}
                >
                  {/* Left: Info */}
                  <div className="flex items-start gap-3">
                    <div className="relative flex items-center shrink-0">
                      <button
                        type="button"
                        disabled={isToggling}
                        onClick={() => handleTogglePayment(item)}
                        title={
                          isPaid 
                            ? 'Marcar como pendiente' 
                            : isOverdue 
                              ? `Vencida: Marcar como pagado (con ${effectivePm})` 
                              : `Marcar como pagado (con ${effectivePm})`
                        }
                        className={`p-2 rounded-xl border transition mt-0.5 disabled:opacity-60 disabled:cursor-wait ${
                          isPaid 
                            ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' 
                            : isOverdue
                              ? 'bg-rose-500/20 text-rose-400 border-rose-500/40 hover:bg-emerald-500/20 hover:text-emerald-400 hover:border-emerald-500/30'
                              : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-emerald-400 hover:border-emerald-500/30'
                        }`}
                      >
                        {isToggling ? (
                          <Loader2 className="w-5 h-5 animate-spin" />
                        ) : isPaid ? (
                          <CheckCircle2 className="w-5 h-5" />
                        ) : isOverdue ? (
                          <AlertTriangle className="w-5 h-5" />
                        ) : (
                          <Clock className="w-5 h-5" />
                        )}
                      </button>

                      {!item.is_installment && !isPaid && (
                        <div className="relative ml-1">
                          <button
                            type="button"
                            disabled={isToggling}
                            onClick={() => setOpenOverrideMenuId(openOverrideMenuId === item.id ? null : item.id)}
                            title="Pagar solo este mes con otro medio..."
                            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition border border-transparent hover:border-slate-700 disabled:opacity-50 disabled:cursor-wait"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>

                          {openOverrideMenuId === item.id && (
                            <>
                              <div 
                                className="fixed inset-0 z-30" 
                                onClick={(e) => { e.stopPropagation(); setOpenOverrideMenuId(null); }} 
                              />
                              <div className="absolute left-0 top-full mt-1.5 z-50 w-64 p-2 bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl space-y-1">
                                <div className="px-2 py-1 text-[11px] font-semibold text-slate-400 border-b border-slate-800">
                                  Pagar {formatMonthName(currentMonth)} con:
                                </div>
                                <div className="max-h-52 overflow-y-auto space-y-0.5 py-1">
                                  <button
                                    type="button"
                                    onClick={() => handlePayWithOverride(item, effectivePm, item.default_account_id || item.account_id)}
                                    className="w-full text-left px-2 py-1.5 rounded-lg text-xs font-semibold text-indigo-300 hover:bg-indigo-950/60 flex items-center justify-between"
                                  >
                                    <span className="truncate">Predeterminado ({effectivePm})</span>
                                    <Check className="w-3 h-3 ml-1 shrink-0 text-indigo-400" />
                                  </button>

                                  {availableAccounts
                                    .filter(a => LIQUID_ACCOUNT_TYPES.includes(a.type) && a.name.toLowerCase() !== effectivePm.toLowerCase())
                                    .map(acc => (
                                      <button
                                        key={acc.id}
                                        type="button"
                                        onClick={() => handlePayWithOverride(item, acc.name, acc.id)}
                                        className="w-full text-left px-2 py-1.5 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-slate-800 transition flex items-center justify-between"
                                      >
                                        <span className="truncate">{acc.name}</span>
                                        <span className="text-[10px] text-slate-500 font-mono shrink-0 ml-1">{acc.type}</span>
                                      </button>
                                    ))}

                                  {['Efectivo', 'Transferencia']
                                    .filter(m =>
                                      m.toLowerCase() !== effectivePm.toLowerCase() &&
                                      !availableAccounts.some(a => LIQUID_ACCOUNT_TYPES.includes(a.type) && a.name.toLowerCase() === m.toLowerCase())
                                    )
                                    .map(method => (
                                      <button
                                        key={method}
                                        type="button"
                                        onClick={() => handlePayWithOverride(item, method, null)}
                                        className="w-full text-left px-2 py-1.5 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-slate-800 transition"
                                      >
                                        {method}
                                      </button>
                                    ))}
                                </div>
                              </div>
                            </>
                          )}
                        </div>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`font-semibold text-sm ${isPaid ? 'text-slate-300 line-through decoration-slate-500' : isOverdue ? 'text-rose-200' : 'text-white'}`}>
                          {item.name}
                        </span>

                        {item.currency === 'USD' && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            US$
                          </span>
                        )}

                        {item.is_installment && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/40 flex items-center gap-1">
                            <CreditCard className="w-3 h-3" /> {item.installment_info}
                          </span>
                        )}

                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border flex items-center gap-1 ${
                          isPaid 
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' 
                            : isOverdue
                              ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                              : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                        }`}>
                          {isOverdue && <AlertTriangle className="w-3 h-3" />}
                          {isPaid 
                            ? 'Pagado' 
                            : isOverdue 
                              ? (item.days_overdue > 0 ? `Vencida (${item.days_overdue}d)` : 'Vencida') 
                              : 'Pendiente'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400 mt-1">
                        {item.is_installment ? (
                          <>
                            <span className="text-purple-300 font-medium">{item.card_or_entity}</span>
                            {isOverdue ? (
                              <span className="text-rose-400 font-semibold">• Venció el día {item.due_day} {item.days_overdue > 0 ? `(hace ${item.days_overdue} días)` : ''}</span>
                            ) : (
                              <span>• Vence el día {item.due_day}</span>
                            )}
                            <span className="text-slate-500 font-mono">Total financiado: {formatCurrency(item.total_amount)}</span>
                          </>
                        ) : (
                          <>
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border ${
                              isPaid 
                                ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20' 
                                : 'bg-indigo-500/10 text-indigo-300 border-indigo-500/20'
                            }`}>
                              💳 {isPaid ? `Pagado con ${effectivePm}` : `Se abona con ${effectivePm}`}
                            </span>
                            {item.category_name && (
                              <span>{item.category_name} {item.subdivision_name ? `› ${item.subdivision_name}` : ''}</span>
                            )}
                            {isOverdue ? (
                              <span className="text-rose-400 font-semibold">• Venció el día {item.due_day} {item.days_overdue > 0 ? `(hace ${item.days_overdue} días)` : ''}</span>
                            ) : (
                              <span>• Vence el día {item.due_day}</span>
                            )}
                            {item.version_effective_from && (
                              <span className="text-[11px] text-slate-500 font-mono">
                                (precio desde: {item.version_effective_from})
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right: Amount & Actions */}
                  <div className="flex items-center justify-between sm:justify-end gap-3 pl-11 sm:pl-0">
                    <div className="text-right">
                      <p className="text-base font-bold text-white">
                        {formatMoney(item.current_amount, item.currency || 'ARS')}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        {item.is_installment ? 'cuota del mes' : `para ${formatMonthName(currentMonth)}`}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 border-l border-slate-800 pl-3">
                      {!item.is_installment ? (
                        <>
                          {/* Edit Button */}
                          <button
                            onClick={() => handleOpenEditModal(item)}
                            title="Editar parámetros y condiciones de este gasto fijo"
                            className="px-2.5 py-1.5 rounded-lg bg-indigo-600/20 text-indigo-300 hover:bg-indigo-600/40 border border-indigo-500/30 text-xs font-medium transition flex items-center gap-1"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span className="hidden md:inline">Editar</span>
                          </button>

                          {/* History Button */}
                          <button
                            onClick={() => handleOpenHistoryModal(item)}
                            title="Ver historial de precios"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
                          >
                            <History className="w-4 h-4" />
                          </button>

                          {/* Delete */}
                          <button
                            onClick={() => handleDelete(item.id, item.name)}
                            title="Eliminar gasto fijo"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-slate-800 transition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      ) : (
                        <span className="text-[11px] font-medium text-purple-300 bg-purple-500/10 border border-purple-500/20 px-2.5 py-1 rounded-lg">
                          Plan en cuotas
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* MODAL: Editar Gasto Fijo y Condiciones con Versionado */}
      {selectedExpenseForEdit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="relative w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 shrink-0">
              <div className="flex items-center gap-2">
                <Edit3 className="w-5 h-5 text-indigo-400" />
                <h3 className="text-base font-bold text-white">
                  Editar: {selectedExpenseForEdit.name}
                </h3>
              </div>
              <button
                onClick={() => setSelectedExpenseForEdit(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-6 space-y-4 overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Nombre del Gasto Fijo *
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="Ej: Alquiler, Fibertel, Netflix"
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Categoría
                  </label>
                  <select
                    value={editCategoryId}
                    onChange={(e) => {
                      setEditCategoryId(e.target.value);
                      const cat = expenseCategories.find(c => String(c.id) === e.target.value);
                      if (cat?.subdivisions?.length > 0) {
                        setEditSubdivisionId(String(cat.subdivisions[0].id));
                      } else {
                        setEditSubdivisionId('');
                      }
                    }}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="">Seleccionar categoría</option>
                    {expenseCategories.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Subdivisión
                  </label>
                  <select
                    value={editSubdivisionId}
                    onChange={(e) => setEditSubdivisionId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="">Sin subdivisión</option>
                    {expenseCategories.find(c => String(c.id) === String(editCategoryId))?.subdivisions?.map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Día de Vencimiento (1 al 31)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    value={editDueDay}
                    onChange={(e) => setEditDueDay(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Notas / Observaciones
                  </label>
                  <input
                    type="text"
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    placeholder="Número de cliente, notas..."
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              {/* Box: Condiciones con Versionado Temporal */}
              <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3">
                <div className="text-xs font-bold text-indigo-300 flex items-center gap-1.5">
                  <Info className="w-4 h-4 text-indigo-400 shrink-0" />
                  <span>Condiciones con versionado temporal</span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  El monto y medio de pago se aplicarán a partir del mes seleccionado. Los meses anteriores se mantendrán intactos con sus valores históricos.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Moneda
                    </label>
                    <SegmentedControl
                      options={[
                        { value: 'ARS', label: 'ARS ($)' },
                        { value: 'USD', label: 'USD (US$)' }
                      ]}
                      value={editCurrency}
                      onChange={setEditCurrency}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Monto Vigente ({editCurrency === 'USD' ? 'US$' : '$'}) *
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-slate-400 font-bold">
                        {editCurrency === 'USD' ? 'US$' : '$'}
                      </span>
                      <input
                        type="number"
                        step="0.01"
                        required
                        value={editAmount}
                        onChange={(e) => setEditAmount(e.target.value)}
                        placeholder="0.00"
                        className={`w-full ${editCurrency === 'USD' ? 'pl-11' : 'pl-8'} pr-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white font-bold text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500`}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      ¿Rige a partir de qué mes? *
                    </label>
                    <input
                      type="month"
                      required
                      value={editEffectiveFrom}
                      onChange={(e) => setEditEffectiveFrom(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Medio de Pago habitual *
                    </label>
                    <input
                      type="text"
                      list="edit-fe-payment-methods"
                      value={editPaymentMethod}
                      onChange={(e) => setEditPaymentMethod(e.target.value)}
                      placeholder="Ej: Efectivo, Transferencia..."
                      className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <datalist id="edit-fe-payment-methods">
                      {fixedPaymentSuggestions.map((method) => (
                        <option key={method} value={method} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <AccountSelect
                      value={editAccountId}
                      onChange={(id, acc) => {
                        setEditAccountId(id);
                        if (acc) setEditPaymentMethod(acc.name);
                      }}
                      className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedExpenseForEdit(null)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white text-xs font-semibold transition"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit}
                  className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition shadow-md shadow-indigo-600/25 disabled:opacity-50"
                >
                  {isSavingEdit ? 'Guardando...' : 'Guardar Cambios'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Historial de Precios y Medios de Pago */}
      {selectedExpenseForHistory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="relative w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <History className="w-5 h-5 text-indigo-400" />
                <h3 className="text-base font-bold text-white">
                  Historial: {selectedExpenseForHistory.name}
                </h3>
              </div>
              <button
                onClick={() => setSelectedExpenseForHistory(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
              <p className="text-xs text-slate-400">
                Evolución de los importes y medios de pago a lo largo del tiempo:
              </p>

              {loadingHistory ? (
                <div className="py-8 text-center text-slate-400 text-xs">Cargando versiones...</div>
              ) : historyVersions.length === 0 ? (
                <div className="py-8 text-center text-slate-400 text-xs">No hay versiones registradas.</div>
              ) : (
                <div className="space-y-3">
                  {historyVersions.map((ver) => {
                    const isCurrent = ver.effective_from <= currentMonth && (!ver.effective_to || ver.effective_to >= currentMonth);
                    return (
                      <div
                        key={ver.id}
                        className={`p-3.5 rounded-xl border transition ${
                          isCurrent
                            ? 'bg-indigo-950/40 border-indigo-500/50 shadow-md'
                            : 'bg-slate-800/40 border-slate-700/60'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center flex-wrap gap-1.5">
                            <span className="text-base font-bold text-white">
                              {formatMoney(ver.amount, ver.currency || selectedExpenseForHistory.currency || 'ARS')}
                            </span>
                            {(ver.currency || selectedExpenseForHistory.currency) === 'USD' && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                                US$
                              </span>
                            )}
                            <span className="text-xs text-indigo-300 font-medium">
                              • {ver.payment_method || 'Mercado Pago'}
                            </span>
                          </div>
                          {isCurrent && (
                            <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/40">
                              Vigente este mes
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-xs text-slate-400 mt-1">
                          <span>Desde: <strong className="text-slate-200">{ver.effective_from}</strong></span>
                          <span>›</span>
                          <span>Hasta: <strong className="text-slate-200">{ver.effective_to || 'Actualidad'}</strong></span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <button
                onClick={() => setSelectedExpenseForHistory(null)}
                className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold transition mt-2"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Nuevo Gasto Fijo */}
      {isNewModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="relative w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Pin className="w-5 h-5 text-indigo-400" />
                <h3 className="text-base font-bold text-white">
                  Crear Nuevo Gasto Fijo
                </h3>
              </div>
              <button
                onClick={() => setIsNewModalOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateFixedExpense} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Nombre del Gasto Fijo *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ej: Alquiler, Fibertel, Netflix, Gimnasio"
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Moneda
                  </label>
                  <SegmentedControl
                    options={[
                      { value: 'ARS', label: 'ARS ($)' },
                      { value: 'USD', label: 'USD (US$)' }
                    ]}
                    value={newCurrency}
                    onChange={setNewCurrency}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Monto Inicial ({newCurrency === 'USD' ? 'US$' : '$'}) *
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-slate-400 font-bold">
                      {newCurrency === 'USD' ? 'US$' : '$'}
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={newInitialAmount}
                      onChange={(e) => setNewInitialAmount(e.target.value)}
                      placeholder="0.00"
                      className={`w-full ${newCurrency === 'USD' ? 'pl-11' : 'pl-8'} pr-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white font-bold text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500`}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Día de Vencimiento (1 al 31)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    value={newDueDay}
                    onChange={(e) => setNewDueDay(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Categoría
                  </label>
                  <select
                    value={newCategoryId}
                    onChange={(e) => {
                      setNewCategoryId(e.target.value);
                      const cat = expenseCategories.find(c => String(c.id) === e.target.value);
                      if (cat?.subdivisions?.length > 0) {
                        setNewSubdivisionId(String(cat.subdivisions[0].id));
                      } else {
                        setNewSubdivisionId('');
                      }
                    }}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="">Seleccionar categoría</option>
                    {expenseCategories.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Subdivisión
                  </label>
                  <select
                    value={newSubdivisionId}
                    onChange={(e) => setNewSubdivisionId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="">Sin subdivisión</option>
                    {selectedNewCat?.subdivisions?.map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Medio de Pago habitual *
                  </label>
                  <input
                    type="text"
                    list="new-fe-payment-methods"
                    value={newPaymentMethod}
                    onChange={(e) => setNewPaymentMethod(e.target.value)}
                    placeholder="Ej: Efectivo, Transferencia..."
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <datalist id="new-fe-payment-methods">
                    {fixedPaymentSuggestions.map((method) => (
                      <option key={method} value={method} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <AccountSelect
                    value={newAccountId}
                    onChange={(id, acc) => {
                      setNewAccountId(id);
                      if (acc) setNewPaymentMethod(acc.name);
                    }}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Notas / Observaciones
                </label>
                <input
                  type="text"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Número de cliente, débito automático, etc."
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setIsNewModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white text-xs font-semibold transition"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition shadow-md shadow-indigo-600/25 disabled:opacity-50"
                >
                  {isCreating ? 'Guardando...' : 'Crear Gasto Fijo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
