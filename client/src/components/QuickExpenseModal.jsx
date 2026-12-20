import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  X, 
  Check, 
  Plus, 
  Coffee,
  RotateCcw,
  TrendingDown,
  TrendingUp,
  AlertTriangle, AlertCircle
} from 'lucide-react';
import { createTransaction, createSubdivision, fetchAccounts, fetchCreditCards, fetchTransactions } from '../services/api';
import { getTodayLocalDate, getCurrentLocalTime, formatMoney, formatDate } from '../utils/format';
import AccountSelect from './accounts/AccountSelect';
import { resolveDefaultPaymentMethod, buildPaymentMethodSuggestions } from './accounts/labels';

export default function QuickExpenseModal({ 
  isOpen, 
  onClose, 
  categories, 
  initialMode = 'gasto', // 'gasto' | 'ingreso' | 'hormiga' | 'nota_credito'
  initialParentTx = null,
  onTransactionSaved,
  onRefreshCategories 
}) {
  const [mode, setMode] = useState(initialMode); // 'gasto', 'ingreso', 'hormiga', 'nota_credito'
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('ARS'); // 'ARS' | 'USD'
  const [date, setDate] = useState(getTodayLocalDate);
  const [time, setTime] = useState(getCurrentLocalTime);
  const [description, setDescription] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Efectivo');
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [subdivisionId, setSubdivisionId] = useState('');
  const [isMicroexpense, setIsMicroexpense] = useState(false);
  const [invasionData, setInvasionData] = useState(null);
  const [chosenGoalId, setChosenGoalId] = useState(null);

  // Credit note / reimbursement state
  const [parentTxId, setParentTxId] = useState('');
  const [parentSearch, setParentSearch] = useState('');
  const [recentExpenses, setRecentExpenses] = useState([]);
  
  // Quick Subdivision creation state
  const [isAddingSub, setIsAddingSub] = useState(false);
  const [newSubName, setNewSubName] = useState('');
  const [creatingSub, setCreatingSub] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [availableAccounts, setAvailableAccounts] = useState([]);
  const [availableCards, setAvailableCards] = useState([]);
  const userEditedPaymentMethodRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      userEditedPaymentMethodRef.current = false;
      let active = true;
      fetchAccounts(false).then((res) => {
        if (!active || !res.success) return;
        const accs = res.data || [];
        setAvailableAccounts(accs);
        if (!userEditedPaymentMethodRef.current) {
          setPaymentMethod(resolveDefaultPaymentMethod(accs));
        }
      }).catch(() => {});
      fetchCreditCards().then((res) => {
        if (active && res.success) setAvailableCards(res.data || []);
      }).catch(() => {});
      // eslint-disable-next-line react/set-state-in-effect -- reset form state each time the modal opens
      setMode(initialMode);
      setAmount('');
      setCurrency(initialMode === 'nota_credito' && initialParentTx?.currency ? initialParentTx.currency : 'ARS');
      setDescription(initialMode === 'nota_credito' && initialParentTx?.description ? `Reintegro ${initialParentTx.description}` : '');
      setPaymentMethod(resolveDefaultPaymentMethod(availableAccounts));
      setAccountId('');
      setError(null);
      setIsAddingSub(false);
      setNewSubName('');
      setParentSearch('');
      setDate(getTodayLocalDate());
      setTime(getCurrentLocalTime());

      if (initialMode === 'nota_credito' && initialParentTx) {
        setParentTxId(String(initialParentTx.id));
        setIsMicroexpense(Boolean(initialParentTx.is_microexpense));
        setCategoryId(initialParentTx.category_id ? String(initialParentTx.category_id) : '');
        setSubdivisionId(initialParentTx.subdivision_id ? String(initialParentTx.subdivision_id) : '');
      } else {
        setParentTxId('');
        if (initialMode === 'hormiga') {
          setIsMicroexpense(true);
          // Find Hormiga category
          const hormigaCat = categories.find(c => c.name === 'Gastos Hormiga' && c.type === 'gasto');
          if (hormigaCat) {
            setCategoryId(String(hormigaCat.id));
            if (hormigaCat.subdivisions?.length > 0) {
              setSubdivisionId(String(hormigaCat.subdivisions[0].id));
            }
          }
        } else {
          setIsMicroexpense(false);
          const filtered = categories.filter(c => c.type === (initialMode === 'ingreso' ? 'ingreso' : 'gasto'));
          if (filtered.length > 0) {
            setCategoryId(String(filtered[0].id));
            if (filtered[0].subdivisions?.length > 0) {
              setSubdivisionId(String(filtered[0].subdivisions[0].id));
            } else {
              setSubdivisionId('');
            }
          }
        }
      }

      return () => {
        active = false;
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialMode, initialParentTx, categories]);

  useEffect(() => {
    if (!isOpen || mode !== 'nota_credito') return;
    let cancelled = false;
    const timer = setTimeout(() => {
      fetchTransactions({
        type: 'gasto',
        is_credit_note: '0',
        search: parentSearch.trim() || undefined,
        limit: 60
      }).then((res) => {
        if (!cancelled && res.success) {
          setRecentExpenses(res.data || []);
        }
      }).catch(() => {});
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, mode, parentSearch]);

  const parentOptions = useMemo(() => {
    const map = new Map();
    if (initialParentTx && initialParentTx.id) {
      map.set(String(initialParentTx.id), initialParentTx);
    }
    for (const exp of recentExpenses) {
      if (!map.has(String(exp.id))) {
        map.set(String(exp.id), exp);
      }
    }
    return Array.from(map.values()).filter((exp) => {
      const rem = Number(exp.amount) - Number(exp.reimbursed_amount || 0);
      return rem > 0.01 || String(exp.id) === String(parentTxId);
    });
  }, [recentExpenses, initialParentTx, parentTxId]);

  const selectedParentTx = useMemo(() => {
    if (!parentTxId) return null;
    return parentOptions.find(p => String(p.id) === String(parentTxId)) || null;
  }, [parentOptions, parentTxId]);

  const remainingReimbursable = useMemo(() => {
    if (!selectedParentTx) return null;
    const rem = Number(selectedParentTx.amount) - Number(selectedParentTx.reimbursed_amount || 0);
    return Math.max(0, Math.round(rem * 100) / 100);
  }, [selectedParentTx]);

  if (!isOpen) return null;

  const handleParentChange = (nextId) => {
    setParentTxId(nextId);
    setError(null);
    const chosen = parentOptions.find(p => String(p.id) === String(nextId)) || null;
    if (chosen) {
      setCurrency(chosen.currency || 'ARS');
      setCategoryId(chosen.category_id ? String(chosen.category_id) : '');
      setSubdivisionId(chosen.subdivision_id ? String(chosen.subdivision_id) : '');
      setIsMicroexpense(Boolean(chosen.is_microexpense));
      if (!description || description.startsWith('Reintegro')) {
        setDescription(chosen.description ? `Reintegro ${chosen.description}` : 'Reintegro');
      }
    } else {
      setIsMicroexpense(false);
      const gastoCats = categories.filter(c => c.type === 'gasto');
      if (gastoCats.length > 0 && !categoryId) {
        setCategoryId(String(gastoCats[0].id));
        setSubdivisionId(gastoCats[0].subdivisions?.length > 0 ? String(gastoCats[0].subdivisions[0].id) : '');
      }
    }
  };

  const handleModeChange = (newMode) => {
    setMode(newMode);
    setError(null);
    setInvasionData(null);
    if (newMode !== 'nota_credito') {
      setParentTxId('');
    } else if (initialParentTx && initialParentTx.id) {
      setParentTxId(String(initialParentTx.id));
      setCurrency(initialParentTx.currency || 'ARS');
      setCategoryId(initialParentTx.category_id ? String(initialParentTx.category_id) : '');
      setSubdivisionId(initialParentTx.subdivision_id ? String(initialParentTx.subdivision_id) : '');
      setIsMicroexpense(Boolean(initialParentTx.is_microexpense));
      return;
    }
    if (newMode === 'hormiga') {
      setIsMicroexpense(true);
      const hormigaCat = categories.find(c => c.name === 'Gastos Hormiga' && c.type === 'gasto');
      if (hormigaCat) {
        setCategoryId(String(hormigaCat.id));
        if (hormigaCat.subdivisions?.length > 0) {
          setSubdivisionId(String(hormigaCat.subdivisions[0].id));
        }
      }
    } else {
      setIsMicroexpense(false);
      const targetType = newMode === 'ingreso' ? 'ingreso' : 'gasto';
      const available = categories.filter(c => c.type === targetType);
      if (available.length > 0) {
        setCategoryId(String(available[0].id));
        if (available[0].subdivisions?.length > 0) {
          setSubdivisionId(String(available[0].subdivisions[0].id));
        } else {
          setSubdivisionId('');
        }
      }
    }
  };

  const currentCategory = categories.find(c => String(c.id) === String(categoryId));
  const availableSubdivisions = currentCategory?.subdivisions || [];
  const paymentMethodSuggestions = buildPaymentMethodSuggestions(
    availableAccounts,
    availableCards,
    { includeCards: mode !== 'ingreso' && mode !== 'nota_credito' }
  );

  const handleCreateNewSubdivision = async () => {
    if (!newSubName.trim() || !categoryId) return;
    setCreatingSub(true);
    try {
      const res = await createSubdivision({
        category_id: Number(categoryId),
        name: newSubName.trim()
      });
      if (res.success && res.data) {
        await onRefreshCategories();
        setSubdivisionId(String(res.data.id));
        setNewSubName('');
        setIsAddingSub(false);
      }
    } catch (err) {
      setError('Error al crear subdivisión: ' + err.message);
    } finally {
      setCreatingSub(false);
    }
  };

  const handleExecuteTransaction = async (allowGoalDeduction = false, chosenGoalIdParam = null) => {
    if (!amount || isNaN(amount) || Number(amount) <= 0) {
      setError('Por favor ingresa un monto válido.');
      return;
    }

    if (mode === 'nota_credito' && selectedParentTx && remainingReimbursable !== null && Number(amount) > remainingReimbursable + 0.01) {
      setError(`El reintegro supera el saldo restante reembolsable (${formatMoney(remainingReimbursable, selectedParentTx.currency || 'ARS')}).`);
      return;
    }

    setIsSubmitting(true);
    setError(null);

    const isCreditNoteMode = mode === 'nota_credito';
    const type = (mode === 'ingreso' || isCreditNoteMode) ? 'ingreso' : 'gasto';
    const isMicro = mode === 'hormiga' ? true : isMicroexpense;

    try {
      const payload = {
        type,
        amount: Number(amount),
        currency,
        date,
        time,
        category_id: categoryId ? Number(categoryId) : null,
        subdivision_id: subdivisionId ? Number(subdivisionId) : null,
        description: description || (
          isCreditNoteMode
            ? (selectedParentTx ? `Reintegro ${selectedParentTx.description}` : 'Reintegro / Nota de crédito')
            : mode === 'hormiga'
            ? 'Gasto Hormiga rápido'
            : (type === 'ingreso' ? 'Ingreso registrado' : 'Gasto registrado')
        ),
        payment_method: paymentMethod,
        account_id: accountId ? Number(accountId) : undefined,
        is_microexpense: isMicro,
        ...(isCreditNoteMode ? {
          is_credit_note: true,
          parent_transaction_id: parentTxId ? Number(parentTxId) : null
        } : {})
      };

      if (allowGoalDeduction) {
        payload.allow_goal_deduction = true;
        if (chosenGoalIdParam) {
          payload.goal_deductions = [{ goal_id: chosenGoalIdParam, amount: invasionData?.invasion_amount }];
        }
      }

      const res = await createTransaction(payload);

      if (!res.success) {
        if (res.code === 'GOAL_RESERVE_INVASION' || res.requires_confirmation) {
          setInvasionData(res);
          if (res.affected_goals && res.affected_goals.length > 0) {
            setChosenGoalId(res.affected_goals[0].id);
          }
          return;
        }
        throw new Error(res.message || res.error || 'Error al guardar la transacción');
      }

      setInvasionData(null);
      onTransactionSaved(res.data);
      onClose();
    } catch (err) {
      setError(err.message || 'Error al guardar');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    handleExecuteTransaction(false);
  };

  // Ant expense presets
  const antPresets = [
    { label: '$1.000', value: 1000 },
    { label: '$2.000', value: 2000 },
    { label: '$3.500', value: 3500 },
    { label: '$5.000', value: 5000 },
    { label: '$8.000', value: 8000 }
  ];

  const antConcepts = [
    { name: '☕ Café al paso', desc: 'Café al paso', sub: 'Café al paso' },
    { name: '🍫 Alfajor / Kiosco', desc: 'Kiosco / Golosinas', sub: 'Kiosco / Golosinas / Alfajor' },
    { name: '🥐 Desayuno / Medialunas', desc: 'Panadería al paso', sub: 'Panadería / Kiosco' },
    { name: '🥤 Gaseosa / Bebida', desc: 'Bebida fría al paso', sub: 'Antojos y Snacks' },
    { name: '🚕 Taxi corto / Uber', desc: 'Taxi / Viaje corto', sub: 'Taxi / Uber / Cabify' },
    { name: '🪙 Propina', desc: 'Propina', sub: 'Propinas' }
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-sm overflow-y-auto">
      <div className="relative w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-900/60">
          <div className="flex items-center gap-2">
            <div className={`p-2 rounded-xl text-white shadow-md ${
              mode === 'ingreso' ? 'bg-emerald-600' : mode === 'hormiga' ? 'bg-amber-600' : mode === 'nota_credito' ? 'bg-cyan-600' : 'bg-red-600'
            }`}>
              {mode === 'ingreso' ? (
                <TrendingUp className="w-5 h-5" />
              ) : mode === 'hormiga' ? (
                <Coffee className="w-5 h-5" />
              ) : mode === 'nota_credito' ? (
                <RotateCcw className="w-5 h-5" />
              ) : (
                <TrendingDown className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 className="text-base font-bold text-white tracking-tight">
                {mode === 'ingreso'
                  ? 'Registrar Ingreso'
                  : mode === 'hormiga'
                  ? 'Gasto Hormiga Rápido'
                  : mode === 'nota_credito'
                  ? 'Registrar Reintegro / Nota de Crédito'
                  : 'Registrar Gasto'}
              </h2>
              <p className="text-xs text-slate-400">
                {mode === 'hormiga'
                  ? 'Carga micro-gastos en segundos con presets'
                  : mode === 'nota_credito'
                  ? 'Acredita en la cuenta y netea el gasto sin inflar ingresos'
                  : 'Carga manual con categorización'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Selector Tabs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 p-2 bg-slate-950/60 border-b border-slate-800 gap-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => handleModeChange('gasto')}
            className={`py-2 rounded-lg transition ${
              mode === 'gasto'
                ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Gasto
          </button>
          <button
            type="button"
            onClick={() => handleModeChange('ingreso')}
            className={`py-2 rounded-lg transition ${
              mode === 'ingreso'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Ingreso
          </button>
          <button
            type="button"
            onClick={() => handleModeChange('hormiga')}
            className={`py-2 rounded-lg transition flex items-center justify-center gap-1.5 ${
              mode === 'hormiga'
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Coffee className="w-3.5 h-3.5" />
            Hormiga Exprés
          </button>
          <button
            type="button"
            onClick={() => handleModeChange('nota_credito')}
            className={`py-2 rounded-lg transition flex items-center justify-center gap-1.5 ${
              mode === 'nota_credito'
                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reintegro
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-red-950/40 border border-red-800 text-xs text-red-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          {/* Parent Expense Selector for Credit Note / Reimbursement */}
          {mode === 'nota_credito' && (
            <div className="p-3.5 rounded-xl bg-cyan-950/20 border border-cyan-500/30 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-cyan-200">
                  Gasto original a compensar (opcional)
                </label>
                <span className="text-[11px] text-slate-400">
                  {parentTxId ? 'Vinculado' : 'Por categoría'}
                </span>
              </div>
              <input
                type="text"
                value={parentSearch}
                onChange={(e) => setParentSearch(e.target.value)}
                placeholder="Filtrar gastos recientes por comercio o concepto..."
                className="w-full px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-white text-xs focus:outline-none focus:ring-2 focus:ring-cyan-500"
              />
              <select
                value={parentTxId}
                onChange={(e) => handleParentChange(e.target.value)}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-cyan-500"
              >
                <option value="">Sin gasto puntual (Reintegro general a categoría)</option>
                {parentOptions.map((exp) => {
                  const rem = Math.max(0, Number(exp.amount) - Number(exp.reimbursed_amount || 0));
                  const cur = exp.currency || 'ARS';
                  return (
                    <option key={exp.id} value={exp.id}>
                      [{formatDate(exp.date)}] {exp.description || 'Gasto'} — {formatMoney(exp.amount, cur)} (Resta: {formatMoney(rem, cur)})
                    </option>
                  );
                })}
              </select>

              {selectedParentTx && (
                <div className="p-2.5 rounded-lg bg-slate-900/80 border border-slate-700/80 flex items-center justify-between gap-2 text-[11px]">
                  <div className="text-slate-300">
                    Compensando: <strong className="text-white">{selectedParentTx.description || 'Gasto'}</strong> — Pagado:{' '}
                    <span className="text-slate-200 font-medium">{formatMoney(selectedParentTx.amount, selectedParentTx.currency || 'ARS')}</span>{' '}
                    (Restante reembolsable:{' '}
                    <strong className="text-cyan-300">{formatMoney(remainingReimbursable, selectedParentTx.currency || 'ARS')}</strong>)
                  </div>
                  {remainingReimbursable > 0 && (
                    <button
                      type="button"
                      onClick={() => setAmount(String(remainingReimbursable))}
                      className="shrink-0 px-2 py-1 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/30 font-semibold transition"
                    >
                      Total
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Preset Buttons for Ant Expenses */}
          {mode === 'hormiga' && (
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-400">
                Montos frecuentes (toca para elegir):
              </label>
              <div className="grid grid-cols-5 gap-1.5">
                {antPresets.map(preset => (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => { setAmount(String(preset.value)); setInvasionData(null); }}
                    className={`py-1.5 rounded-lg text-xs font-bold transition border ${
                      Number(amount) === preset.value
                        ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-md shadow-amber-500/30'
                        : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="pt-2">
                <label className="block text-xs font-semibold text-slate-400 mb-1">
                  Conceptos típicos:
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {antConcepts.map(c => (
                    <button
                      key={c.name}
                      type="button"
                      onClick={() => {
                        setDescription(c.desc);
                        const match = availableSubdivisions.find(s => s.name.includes(c.sub) || c.sub.includes(s.name));
                        if (match) setSubdivisionId(String(match.id));
                      }}
                      className="px-2.5 py-1 rounded-lg text-[11px] bg-slate-800/80 text-slate-300 border border-slate-700 hover:bg-slate-700 transition"
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Amount input & Currency Toggle */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-slate-300">
                Monto ({currency === 'USD' ? 'US$' : '$'}) *
              </label>
              {mode !== 'hormiga' && !(mode === 'nota_credito' && selectedParentTx) && (
                <div className="inline-flex rounded-lg bg-slate-800 p-0.5 border border-slate-700">
                  <button
                    type="button"
                    onClick={() => { setCurrency('ARS'); setInvasionData(null); }}
                    className={`px-2.5 py-0.5 rounded-md text-xs font-semibold transition ${
                      currency === 'ARS'
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    ARS ($)
                  </button>
                  <button
                    type="button"
                    onClick={() => { setCurrency('USD'); setInvasionData(null); }}
                    className={`px-2.5 py-0.5 rounded-md text-xs font-semibold transition ${
                      currency === 'USD'
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    USD (US$)
                  </button>
                </div>
              )}
            </div>
            <div className="relative">
              <span className={`absolute inset-y-0 left-0 pl-3 flex items-center text-base font-bold ${
                currency === 'USD' ? 'text-emerald-400' : 'text-slate-400'
              }`}>
                {currency === 'USD' ? 'US$' : '$'}
              </span>
              <input
                type="number"
                step="0.01"
                inputMode="decimal"
                required
                autoFocus
                value={amount}
                onChange={(e) => { setAmount(e.target.value); setInvasionData(null); }}
                placeholder="0.00"
                className={`w-full ${currency === 'USD' ? 'pl-12' : 'pl-8'} pr-3 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-white font-bold text-lg focus:outline-none focus:ring-2 ${
                  currency === 'USD' ? 'focus:ring-emerald-500' : 'focus:ring-indigo-500'
                }`}
              />
            </div>
          </div>

          {/* Description */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              Descripción / Concepto
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                mode === 'ingreso'
                  ? 'Ej: Sueldo, Cobro trabajo freelance, etc.'
                  : mode === 'nota_credito'
                  ? 'Ej: Reintegro promo MODO, Juan me pagó su parte, Devolución...'
                  : 'Ej: Café con medialuna, Supermercado Coto, etc.'
              }
              className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {/* Category & Subdivision */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                {mode === 'nota_credito' ? 'Categoría de gasto a compensar *' : 'Categoría *'}
              </label>
              <select
                value={categoryId}
                disabled={mode === 'nota_credito' && Boolean(selectedParentTx)}
                onChange={(e) => {
                  setCategoryId(e.target.value);
                  const cat = categories.find(c => String(c.id) === e.target.value);
                  if (cat?.subdivisions?.length > 0) {
                    setSubdivisionId(String(cat.subdivisions[0].id));
                  } else {
                    setSubdivisionId('');
                  }
                }}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
              >
                {categories
                  .filter(c => c.type === (mode === 'ingreso' ? 'ingreso' : 'gasto'))
                  .map(c => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
              </select>
              {mode === 'nota_credito' && selectedParentTx && (
                <p className="text-[10px] text-cyan-300 mt-1">Sincronizada automáticamente con el gasto padre</p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-300">
                  Subdivisión
                </label>
                {!(mode === 'nota_credito' && selectedParentTx) && (
                  <button
                    type="button"
                    onClick={() => setIsAddingSub(!isAddingSub)}
                    className="text-[11px] text-indigo-400 hover:text-indigo-300 font-medium inline-flex items-center gap-0.5"
                  >
                    <Plus className="w-3 h-3" /> Nueva
                  </button>
                )}
              </div>

              {!isAddingSub ? (
                <select
                  value={subdivisionId}
                  disabled={mode === 'nota_credito' && Boolean(selectedParentTx)}
                  onChange={(e) => setSubdivisionId(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
                >
                  <option value="">Sin subdivisión</option>
                  {availableSubdivisions.map(sub => (
                    <option key={sub.id} value={sub.id}>{sub.name}</option>
                  ))}
                </select>
              ) : (
                <div className="flex gap-1">
                  <input
                    type="text"
                    placeholder="Nombre nueva subdivisión..."
                    value={newSubName}
                    onChange={(e) => setNewSubName(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 bg-slate-850 border border-indigo-500/50 rounded-lg text-white text-xs focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCreateNewSubdivision}
                    disabled={creatingSub || !newSubName.trim()}
                    className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold disabled:opacity-50"
                  >
                    Crear
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAddingSub(false)}
                    className="p-1.5 text-slate-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Date, Time & Payment Method */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-300">
                  Fecha
                </label>
                <button
                  type="button"
                  onClick={() => setDate(getTodayLocalDate())}
                  className="text-[10px] text-indigo-400 hover:text-indigo-300 font-semibold px-1.5 py-0.5 rounded bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 transition"
                  title="Restablecer a fecha de hoy"
                >
                  Hoy
                </button>
              </div>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-300">
                  Hora
                </label>
                <button
                  type="button"
                  onClick={() => setTime(getCurrentLocalTime())}
                  className="text-[10px] text-indigo-400 hover:text-indigo-300 font-semibold px-1.5 py-0.5 rounded bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 transition"
                  title="Restablecer a hora actual"
                >
                  Ahora
                </button>
              </div>
              <input
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                {mode === 'nota_credito' ? 'Medio destino' : 'Billetera / Medio'}
              </label>
              <input
                type="text"
                list="quick-payment-methods"
                value={paymentMethod}
                onChange={(e) => {
                  userEditedPaymentMethodRef.current = true;
                  setPaymentMethod(e.target.value);
                }}
                placeholder="Ej: Efectivo, Transferencia..."
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <datalist id="quick-payment-methods">
                {paymentMethodSuggestions.map((method) => (
                  <option key={method} value={method} />
                ))}
              </datalist>
            </div>
            <div className="sm:col-span-3">
              {mode === 'nota_credito' && (
                <p className="text-[11px] text-cyan-300 font-medium mb-1">
                  ¿A qué cuenta o medio entró el reintegro?
                </p>
              )}
              <AccountSelect
                value={accountId}
                onChange={(id, acc) => {
                  setAccountId(id);
                  setInvasionData(null);
                  if (acc) {
                    userEditedPaymentMethodRef.current = true;
                    setPaymentMethod(acc.name);
                  }
                }}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {/* Hormiga toggle if mode === 'gasto' */}
          {mode === 'gasto' && (
            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-800/40 border border-slate-700/60">
              <div className="flex items-center gap-2">
                <Coffee className="w-4 h-4 text-amber-400" />
                <span className="text-xs text-slate-300 font-medium">Clasificar como Gasto Hormiga</span>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={isMicroexpense}
                  onChange={(e) => setIsMicroexpense(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-10 h-5 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-amber-500"></div>
              </label>
            </div>
          )}

          {/* Panel de Invasión de Ahorros Reservados */}
          {invasionData && (
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3.5 space-y-3">
              <div className="flex items-start gap-2 text-xs text-amber-300">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Este gasto supera tu saldo disponible</p>
                  <p className="text-[11px] text-amber-200/90 mt-0.5">
                    Saldo disponible en la cuenta: <strong>{formatMoney(invasionData.available_balance, currency)}</strong>.
                    Para cubrir este gasto de {formatMoney(Number(amount), currency)}, se utilizará el saldo disponible y se descontarán{' '}
                    <strong className="text-white">{formatMoney(invasionData.invasion_amount, currency)}</strong> de tus objetivos de ahorro reservados.
                  </p>
                </div>
              </div>

              {invasionData.affected_goals && invasionData.affected_goals.length > 1 && (
                <div className="space-y-1.5 pt-2 border-t border-amber-500/20 text-xs">
                  <label className="block text-[11px] font-medium text-slate-300">
                    ¿De qué objetivo preferís descontar primero?
                  </label>
                  <select
                    value={chosenGoalId || ''}
                    onChange={(e) => setChosenGoalId(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    {invasionData.affected_goals.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name} — Reservado: {formatMoney(g.reserved_amount, currency)} (Meta: {g.target_date || 'Sin fecha'})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {invasionData.affected_goals && invasionData.affected_goals.length === 1 && (
                <div className="text-[11px] text-slate-300 bg-slate-800/50 p-2 rounded-lg border border-slate-700/50">
                  Objetivo afectado: <strong className="text-white">{invasionData.affected_goals[0].name}</strong> ({formatMoney(invasionData.affected_goals[0].reserved_amount, currency)} reservados).
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setInvasionData(null)}
                  className="px-3 py-2 rounded-xl text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
                >
                  Modificar monto
                </button>
                <button
                  type="button"
                  onClick={() => handleExecuteTransaction(true, chosenGoalId)}
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-xl px-3.5 py-2 text-xs font-semibold transition shadow-sm"
                >
                  Confirmar y descontar de ahorros
                </button>
              </div>
            </div>
          )}

          {/* Submit */}
          {!invasionData && (
            <div className="pt-3">
              <button
                type="submit"
                disabled={isSubmitting}
                className={`w-full py-3 rounded-xl text-white font-bold text-sm shadow-lg transition active:scale-[0.99] flex items-center justify-center gap-2 disabled:opacity-50 ${
                  mode === 'ingreso'
                    ? 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-600/25'
                    : mode === 'hormiga'
                    ? 'bg-amber-600 hover:bg-amber-500 shadow-amber-600/25'
                    : mode === 'nota_credito'
                    ? 'bg-cyan-600 hover:bg-cyan-500 shadow-cyan-600/25'
                    : 'bg-indigo-600 hover:bg-indigo-500 shadow-indigo-600/25'
                }`}
              >
                <Check className="w-4 h-4" />
                <span>
                  Guardar {mode === 'ingreso' ? 'Ingreso' : mode === 'hormiga' ? 'Gasto Hormiga' : mode === 'nota_credito' ? 'Reintegro' : 'Gasto'}
                </span>
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
