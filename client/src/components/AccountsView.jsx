import React, { useState, useEffect } from 'react';
import { Loader2, Plus, ArrowRight, RotateCcw, Edit3, Tags, Landmark, Info } from 'lucide-react';
import { fetchNetWorth, fetchAccounts } from '../services/api';
import { formatMoney } from '../utils/format';
import { SegmentedControl, primaryButtonClass, secondaryButtonClass } from './investments/ui';
import AccountCard from './investments/AccountCard';
import AccountModal from './investments/modals/AccountModal';
import AdjustmentModal from './investments/modals/AdjustmentModal';
import TransferModal from './investments/modals/TransferModal';
import ConversionModal from './investments/modals/ConversionModal';
import PaymentMethodMappingModal from './investments/modals/PaymentMethodMappingModal';
import AccountsHistory from './AccountsHistory';

export default function AccountsView({ refreshKey, onRefreshNeeded }) {
  const [base, setBase] = useState('ARS');
  const [netWorth, setNetWorth] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [localToken, setLocalToken] = useState(0);

  // Modals state
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [selectedAccountForEdit, setSelectedAccountForEdit] = useState(null);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [isConversionModalOpen, setIsConversionModalOpen] = useState(false);
  const [isAdjustmentModalOpen, setIsAdjustmentModalOpen] = useState(false);
  const [defaultAdjustmentAccount, setDefaultAdjustmentAccount] = useState(null);
  const [isPaymentMethodModalOpen, setIsPaymentMethodModalOpen] = useState(false);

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
      <div className="flex flex-wrap gap-2">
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
      </div>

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
          {(netWorth?.by_account || []).map((item) => {
            const accObj = accounts.find((a) => a.id === item.id) || item;
            const fullAccount = {
              ...accObj,
              liquidity: item.liquidity,
              assets: item.assets,
              total_base: item.total_base
            };
            return (
              <AccountCard
                key={item.id}
                account={fullAccount}
                base={base}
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
    </div>
  );
}
