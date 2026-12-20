import React, { useState, useEffect } from 'react';
import { Loader2, Plus, ArrowRight, RotateCcw, Edit3, Tags, Landmark, Info, Layers, Check, DollarSign } from 'lucide-react';
import { fetchNetWorth, fetchAccounts, reorderAccounts } from '../services/api';
import { formatMoney } from '../utils/format';
import { SegmentedControl, primaryButtonClass, secondaryButtonClass } from './common/ui';
import AccountCard from './accounts/AccountCard';
import AccountModal from './accounts/modals/AccountModal';
import AdjustmentModal from './accounts/modals/AdjustmentModal';
import TransferModal from './accounts/modals/TransferModal';
import ConversionModal from './accounts/modals/ConversionModal';
import PaymentMethodMappingModal from './accounts/modals/PaymentMethodMappingModal';
import FxRateModal from './accounts/modals/FxRateModal';
import AccountsHistory from './AccountsHistory';

export default function AccountsView({ refreshKey, onRefreshNeeded }) {
  const [base, setBase] = useState('ARS');
  const [netWorth, setNetWorth] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [localToken, setLocalToken] = useState(0);

  // Reorder state
  const [isOrganizing, setIsOrganizing] = useState(false);
  const [draggedId, setDraggedId] = useState(null);
  const [reorderError, setReorderError] = useState(null);

  // Modals state
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [selectedAccountForEdit, setSelectedAccountForEdit] = useState(null);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [isConversionModalOpen, setIsConversionModalOpen] = useState(false);
  const [isAdjustmentModalOpen, setIsAdjustmentModalOpen] = useState(false);
  const [defaultAdjustmentAccount, setDefaultAdjustmentAccount] = useState(null);
  const [isPaymentMethodModalOpen, setIsPaymentMethodModalOpen] = useState(false);
  const [isFxRateModalOpen, setIsFxRateModalOpen] = useState(false);

  useEffect(() => {
    let isMounted = true;
    // eslint-disable-next-line react/set-state-in-effect
    setLoading(true);

    Promise.all([
      fetchNetWorth({ base, rate_type: 'ccl' }),
      fetchAccounts(true)
    ])
      .then(([nwRes, accRes]) => {
        if (!isMounted) return;
        if (nwRes.success) {
          setNetWorth(nwRes.data);
        }
        if (accRes.success) {
          setAccounts(accRes.data || []);
        }
      })
      .catch((err) => {
        console.error('Error fetching accounts view data:', err);
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [base, localToken, refreshKey]);

  const handleSaved = () => {
    setLocalToken((t) => t + 1);
    if (onRefreshNeeded) onRefreshNeeded();
  };

  const activeAccounts = accounts.filter((a) => a.is_active);
  const canOperate = activeAccounts.length > 0;
  const liquidity = netWorth?.liquidity || { ARS: 0, USD: 0, USDT: 0 };

  const allCards = netWorth?.by_account || [];
  const activeCards = allCards.filter((c) => Boolean(c.is_active));
  const inactiveCards = allCards.filter((c) => !c.is_active);

  const handleMoveActiveCard = (fromIdx, toIdx) => {
    if (
      fromIdx < 0 ||
      fromIdx >= activeCards.length ||
      toIdx < 0 ||
      toIdx >= activeCards.length ||
      fromIdx === toIdx
    ) {
      return;
    }

    const newActive = [...activeCards];
    const [moved] = newActive.splice(fromIdx, 1);
    newActive.splice(toIdx, 0, moved);

    const newByAccount = [...newActive, ...inactiveCards];
    const previousByAccount = netWorth?.by_account || [];

    // Optimistic update
    setNetWorth((prev) => (prev ? { ...prev, by_account: newByAccount } : prev));
    setAccounts((prev) => {
      const orderMap = new Map(newActive.map((item, idx) => [item.id, idx]));
      const activePart = prev.filter((a) => a.is_active);
      const inactivePart = prev.filter((a) => !a.is_active);
      activePart.sort((a, b) => (orderMap.get(a.id) ?? 999) - (orderMap.get(b.id) ?? 999));
      return [...activePart, ...inactivePart];
    });

    setReorderError(null);
    const orderedIds = newActive.map((a) => a.id);
    reorderAccounts(orderedIds)
      .then((res) => {
        if (!res.success) {
          throw new Error(res.error || 'Error al guardar el orden');
        }
        if (onRefreshNeeded) onRefreshNeeded();
      })
      .catch((err) => {
        console.error('Error guardando reordenamiento de cuentas:', err);
        setReorderError('No se pudo guardar el nuevo orden. Se restauró el orden anterior.');
        setNetWorth((prev) => (prev ? { ...prev, by_account: previousByAccount } : prev));
        setLocalToken((t) => t + 1);
      });
  };

  const handleDragStart = (e, accountId) => {
    setDraggedId(accountId);
    e.dataTransfer.setData('text/plain', String(accountId));
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = (e, targetAccountId) => {
    e.preventDefault();
    const sourceId = Number(e.dataTransfer.getData('text/plain') || draggedId);
    setDraggedId(null);
    if (!sourceId || !targetAccountId || sourceId === targetAccountId) return;

    const fromIdx = activeCards.findIndex((c) => c.id === sourceId);
    const toIdx = activeCards.findIndex((c) => c.id === targetAccountId);
    if (fromIdx !== -1 && toIdx !== -1) {
      handleMoveActiveCard(fromIdx, toIdx);
    }
  };

  const handleDragEnd = () => {
    setDraggedId(null);
  };

  return (
    <div className="space-y-6">
      {/* Encabezado y Selector de Moneda */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-white flex items-center gap-2">
              <Landmark className="w-6 h-6 text-indigo-400" />
              Cuentas y Saldos
            </h1>
            <span
              className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700"
              title="Esta vista muestra los saldos reales actuales de tus cuentas."
            >
              <Info className="w-3 h-3" /> Foto al día de hoy
            </span>
          </div>
          <p className="text-sm text-slate-400">
            Administrá el dinero en tus bancos, billeteras virtuales y efectivo.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <SegmentedControl
            options={[{ value: 'ARS', label: 'ARS' }, { value: 'USD', label: 'USD' }]}
            value={base}
            onChange={setBase}
          />
        </div>
      </div>

      {/* Tarjetas resumen de liquidez disponible */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2">
          <span className="text-xs font-medium text-slate-400">Disponible en Pesos</span>
          <div className="text-2xl font-bold text-white">
            {formatMoney(liquidity.ARS || 0, 'ARS')}
          </div>
          <p className="text-xs text-slate-500">Saldo líquido en cuentas en ARS</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2">
          <span className="text-xs font-medium text-slate-400">Disponible en Dólares</span>
          <div className="text-2xl font-bold text-emerald-400">
            {formatMoney(liquidity.USD || 0, 'USD')}
          </div>
          <p className="text-xs text-slate-500">
            Saldo líquido en cuentas en USD
          </p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2 sm:col-span-2 lg:col-span-1">
          <span className="text-xs font-medium text-slate-400">Disponible en Cripto (USDT)</span>
          <div className="text-2xl font-bold text-cyan-400">
            {formatMoney(liquidity.USDT || 0, 'USDT', { maxDecimals: 6 })}
          </div>
          <p className="text-xs text-slate-500">Saldo líquido en billeteras / exchanges</p>
        </div>
      </div>

      {/* Botonera de acciones completa */}
      <div className="flex flex-wrap gap-2 items-center">
        <button
          type="button"
          onClick={() => {
            setSelectedAccountForEdit(null);
            setIsAccountModalOpen(true);
          }}
          className={primaryButtonClass}
        >
          <Plus className="w-4 h-4" />
          <span>Nueva cuenta</span>
        </button>

        <button
          type="button"
          disabled={!canOperate}
          onClick={() => setIsTransferModalOpen(true)}
          className={secondaryButtonClass}
        >
          <ArrowRight className="w-4 h-4" />
          <span>Transferir</span>
        </button>

        <button
          type="button"
          disabled={!canOperate}
          onClick={() => setIsConversionModalOpen(true)}
          className={secondaryButtonClass}
        >
          <RotateCcw className="w-4 h-4" />
          <span>Convertir moneda</span>
        </button>

        <button
          type="button"
          disabled={!canOperate}
          onClick={() => {
            setDefaultAdjustmentAccount(null);
            setIsAdjustmentModalOpen(true);
          }}
          className={secondaryButtonClass}
        >
          <Edit3 className="w-4 h-4" />
          <span>Ajustar saldo</span>
        </button>

        <button
          type="button"
          onClick={() => setIsPaymentMethodModalOpen(true)}
          className={secondaryButtonClass}
        >
          <Tags className="w-4 h-4" />
          <span>Vincular medios de pago</span>
        </button>

        <button
          type="button"
          onClick={() => setIsFxRateModalOpen(true)}
          className={secondaryButtonClass}
        >
          <DollarSign className="w-4 h-4" />
          <span>Cargar cotización</span>
        </button>

        {activeAccounts.length > 1 && (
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
            title={isOrganizing ? 'Finalizar reordenamiento' : 'Organizar orden de cuentas'}
          >
            {isOrganizing ? (
              <>
                <Check className="w-4 h-4" />
                <span>Listo</span>
              </>
            ) : (
              <>
                <Layers className="w-4 h-4 text-indigo-400" />
                <span>Organizar cuentas</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Banner de modo organizar */}
      {isOrganizing && (
        <div className="flex items-center justify-between p-3.5 px-4 bg-indigo-950/40 border border-indigo-500/30 rounded-2xl text-xs text-indigo-200">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4 text-indigo-400 shrink-0" />
            <span>
              Arrastrá las tarjetas o usá las flechas ◀ ▶ para colocarlas en tu orden preferido. Tus cuentas principales aparecerán primero en toda la app.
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

      {/* Aviso de error si fallara la sincronización */}
      {reorderError && (
        <div className="p-3 px-4 bg-rose-950/40 border border-rose-500/30 rounded-2xl text-xs text-rose-300">
          {reorderError}
        </div>
      )}

      {/* Contenido / Grilla de cuentas */}
      {loading && !netWorth ? (
        <div className="flex items-center justify-center p-12 text-slate-400">
          <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
        </div>
      ) : accounts.length === 0 ? (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center space-y-4">
          <p className="text-sm text-slate-400">
            Todavía no creaste ninguna cuenta. Creá tu banco, billetera virtual o efectivo para empezar.
          </p>
          <div>
            <button
              type="button"
              onClick={() => {
                setSelectedAccountForEdit(null);
                setIsAccountModalOpen(true);
              }}
              className={primaryButtonClass}
            >
              <Plus className="w-4 h-4" />
              <span>Crear primera cuenta</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {allCards.map((item) => {
            const accObj = accounts.find((a) => a.id === item.id) || item;
            const fullAccount = {
              ...accObj,
              liquidity: item.liquidity,
              assets: item.assets,
              total_base: item.total_base
            };
            const activeIdx = activeCards.findIndex((c) => c.id === item.id);
            const isCardActive = Boolean(item.is_active);

            return (
              <AccountCard
                key={item.id}
                account={fullAccount}
                base={base}
                isOrganizing={isOrganizing}
                canMoveLeft={isCardActive && activeIdx > 0}
                canMoveRight={isCardActive && activeIdx !== -1 && activeIdx < activeCards.length - 1}
                onMoveLeft={() => handleMoveActiveCard(activeIdx, activeIdx - 1)}
                onMoveRight={() => handleMoveActiveCard(activeIdx, activeIdx + 1)}
                onDragStart={handleDragStart}
                onDragOver={handleDragOver}
                onDragEnd={handleDragEnd}
                onDrop={handleDrop}
                isDragging={draggedId === item.id}
                onEdit={(acc) => {
                  setSelectedAccountForEdit(acc);
                  setIsAccountModalOpen(true);
                }}
                onAdjust={(acc) => {
                  setDefaultAdjustmentAccount(acc);
                  setIsAdjustmentModalOpen(true);
                }}
              />
            );
          })}
        </div>
      )}

      {/* Historial Operativo de Cuentas (FX, Transferencias y Movimientos) */}
      <AccountsHistory
        reloadToken={localToken + (refreshKey || 0)}
        onChanged={handleSaved}
      />

      {/* Modales */}
      {isAccountModalOpen && (
        <AccountModal
          account={selectedAccountForEdit}
          onClose={() => {
            setIsAccountModalOpen(false);
            setSelectedAccountForEdit(null);
          }}
          onSaved={handleSaved}
        />
      )}

      {isTransferModalOpen && (
        <TransferModal
          accounts={accounts}
          onClose={() => setIsTransferModalOpen(false)}
          onSaved={handleSaved}
        />
      )}

      {isConversionModalOpen && (
        <ConversionModal
          accounts={accounts}
          onClose={() => setIsConversionModalOpen(false)}
          onSaved={handleSaved}
        />
      )}

      {isAdjustmentModalOpen && (
        <AdjustmentModal
          accounts={accounts}
          defaultAccountId={defaultAdjustmentAccount?.id}
          onClose={() => {
            setIsAdjustmentModalOpen(false);
            setDefaultAdjustmentAccount(null);
          }}
          onSaved={handleSaved}
        />
      )}

      {isPaymentMethodModalOpen && (
        <PaymentMethodMappingModal
          onClose={() => setIsPaymentMethodModalOpen(false)}
          onSaved={handleSaved}
        />
      )}

      {isFxRateModalOpen && (
        <FxRateModal
          defaultRateType="ccl"
          onClose={() => setIsFxRateModalOpen(false)}
          onSaved={handleSaved}
        />
      )}
    </div>
  );
}
