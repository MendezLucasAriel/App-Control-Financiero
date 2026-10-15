import React, { useState, useEffect } from 'react';
import { Loader2, Plus, ArrowRight, RotateCcw, Edit3, Tags } from 'lucide-react';
import { fetchNetWorth, fetchAccounts } from '../../services/api';
import { formatMoney, formatDate } from '../../utils/format';
import { rateTypeLabel } from './labels';
import { WarningBox, primaryButtonClass, secondaryButtonClass } from './ui';
import AccountCard from '../accounts/AccountCard';
import AccountModal from '../accounts/modals/AccountModal';
import AdjustmentModal from '../accounts/modals/AdjustmentModal';
import TransferModal from '../accounts/modals/TransferModal';
import ConversionModal from '../accounts/modals/ConversionModal';
import FxRateModal from '../accounts/modals/FxRateModal';
import PaymentMethodMappingModal from '../accounts/modals/PaymentMethodMappingModal';

export default function NetWorthPanel({ base, rateType, reloadToken, onChanged }) {
  const [netWorth, setNetWorth] = useState(null);
  const [warnings, setWarnings] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);

  // Modals state
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [selectedAccountForEdit, setSelectedAccountForEdit] = useState(null);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [isConversionModalOpen, setIsConversionModalOpen] = useState(false);
  const [isAdjustmentModalOpen, setIsAdjustmentModalOpen] = useState(false);
  const [defaultAdjustmentAccount, setDefaultAdjustmentAccount] = useState(null);
  const [isFxRateModalOpen, setIsFxRateModalOpen] = useState(false);
  const [isPaymentMethodModalOpen, setIsPaymentMethodModalOpen] = useState(false);

  useEffect(() => {
    let isMounted = true;
    // eslint-disable-next-line react/set-state-in-effect
    setLoading(true);

    Promise.all([
      fetchNetWorth({ base, rate_type: rateType }),
      fetchAccounts(true)
    ])
      .then(([nwRes, accRes]) => {
        if (!isMounted) return;
        if (nwRes.success) {
          setNetWorth(nwRes.data);
          setWarnings(nwRes.warnings || []);
        }
        if (accRes.success) {
          setAccounts(accRes.data || []);
        }
      })
      .catch((err) => {
        console.error('Error fetching net worth or accounts:', err);
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [base, rateType, reloadToken]);

  if (loading && !netWorth) {
    return (
      <div className="flex items-center justify-center p-12 text-slate-400">
        <Loader2 className="w-8 h-8 animate-spin text-emerald-500" />
      </div>
    );
  }

  const activeAccounts = accounts.filter((a) => a.is_active);
  const canOperate = activeAccounts.length > 0;
  const liquidity = netWorth?.liquidity || { ARS: 0, USD: 0, USDT: 0 };
  const assets = netWorth?.assets || { ARS: 0, USD: 0, USDT: 0 };
  const usdtUsdRate = netWorth?.usdt_usd_rate || 1;

  const totalUsdLiquidity = (liquidity.USD || 0) + (liquidity.USDT || 0) * usdtUsdRate;
  const totalUsdAssets = (assets.USD || 0) + (assets.USDT || 0) * usdtUsdRate;

  return (
    <div className="space-y-6">
      {/* 1. Tres tarjetas */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Subtotal en pesos */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2">
          <span className="text-xs font-medium text-slate-400">Subtotal en pesos</span>
          <div className="text-2xl font-bold text-white">
            {formatMoney(netWorth?.subtotal_ars, 'ARS')}
          </div>
          <p className="text-xs text-slate-400">
            Liquidez {formatMoney(liquidity.ARS, 'ARS')} · Activos {formatMoney(assets.ARS, 'ARS')}
          </p>
        </div>

        {/* Subtotal en dólares */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2">
          <span className="text-xs font-medium text-slate-400">Subtotal en dólares</span>
          <div className="text-2xl font-bold text-white">
            {formatMoney(netWorth?.subtotal_usd, 'USD')}
          </div>
          <p className="text-xs text-slate-400">
            Liquidez {formatMoney(totalUsdLiquidity, 'USD')} · Activos {formatMoney(totalUsdAssets, 'USD')}
          </p>
          {(liquidity.USDT || 0) !== 0 && (
            <p className="text-xs text-slate-400">
              Incluye {formatMoney(liquidity.USDT, 'USDT')} (1 USDT = {usdtUsdRate} USD)
            </p>
          )}
        </div>

        {/* Patrimonio consolidado */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2">
          <span className="text-xs font-medium text-slate-400">Patrimonio consolidado en {base}</span>
          <div className="text-3xl font-bold text-emerald-400">
            {netWorth?.consolidated !== null && netWorth?.consolidated !== undefined
              ? formatMoney(netWorth.consolidated, base)
              : '—'}
          </div>
        </div>
      </div>

      {/* 2. Tira de cotización */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          {netWorth?.rate ? (
            <p className="text-xs text-slate-300">
              <span className="font-semibold text-slate-200">Cotización {rateTypeLabel(rateType)}:</span>{' '}
              {formatMoney(netWorth.rate.ars_per_usd, 'ARS')} por USD · {formatDate(netWorth.rate.date)}
            </p>
          ) : (
            <WarningBox items={warnings} />
          )}
        </div>
        <button
          type="button"
          onClick={() => setIsFxRateModalOpen(true)}
          className={secondaryButtonClass}
        >
          Cargar cotización
        </button>
      </div>

      {/* 3. Botonera */}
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

      {/* 4 & 5. Grilla de cuentas o Estado vacío */}
      {accounts.length === 0 ? (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center space-y-4">
          <p className="text-sm text-slate-400">
            Todavía no cargaste cuentas. Empezá creando tus bancos, billeteras y brokers.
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
              <span>Nueva cuenta</span>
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

      {/* Modales */}
      {isAccountModalOpen && (
        <AccountModal
          account={selectedAccountForEdit}
          onClose={() => {
            setIsAccountModalOpen(false);
            setSelectedAccountForEdit(null);
          }}
          onSaved={onChanged}
        />
      )}

      {isTransferModalOpen && (
        <TransferModal
          accounts={accounts}
          onClose={() => setIsTransferModalOpen(false)}
          onSaved={onChanged}
        />
      )}

      {isConversionModalOpen && (
        <ConversionModal
          accounts={accounts}
          onClose={() => setIsConversionModalOpen(false)}
          onSaved={onChanged}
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
          onSaved={onChanged}
        />
      )}

      {isFxRateModalOpen && (
        <FxRateModal
          defaultRateType={rateType}
          onClose={() => setIsFxRateModalOpen(false)}
          onSaved={onChanged}
        />
      )}

      {isPaymentMethodModalOpen && (
        <PaymentMethodMappingModal
          onClose={() => setIsPaymentMethodModalOpen(false)}
          onSaved={onChanged}
        />
      )}
    </div>
  );
}
