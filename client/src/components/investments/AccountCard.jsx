import React from 'react';
import { Edit3 } from 'lucide-react';
import { accountTypeIcon, accountTypeLabel, CURRENCIES } from './labels';
import { formatMoney } from '../../utils/format';
import { amountColor } from './ui';

export default function AccountCard({ account, base, onEdit, onAdjust }) {
  const color = account.color || '#6366f1';
  const liquidity = account.liquidity || {};
  const assets = account.assets || {};

  const activeCurrencies = CURRENCIES.filter((c) => (liquidity[c] || 0) !== 0);
  const activeAssetCurrencies = CURRENCIES.filter((c) => (assets[c] || 0) !== 0);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3 flex flex-col justify-between">
      <div className="space-y-3">
        {/* Encabezado */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
              style={{ backgroundColor: `${color}33`, color }}
            >
              {React.createElement(accountTypeIcon(account.type), { className: 'w-5 h-5' })}
            </div>
            <div className="min-w-0">
              <h4 className="font-semibold text-white truncate" title={account.name}>
                {account.name}
              </h4>
              <p className="text-xs text-slate-400">{accountTypeLabel(account.type)}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {Boolean(account.include_in_portfolio) && (
              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                Cartera
              </span>
            )}
            {!account.is_active && (
              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-700 text-slate-300">
                Inactiva
              </span>
            )}
          </div>
        </div>

        {/* Cuerpo */}
        <div className="space-y-1.5 pt-1">
          {activeCurrencies.length === 0 ? (
            <p className="text-xs text-slate-500">Sin saldo</p>
          ) : (
            activeCurrencies.map((c) => (
              <div key={c} className="flex items-center justify-between text-xs">
                <span className="text-slate-400 font-medium">{c}</span>
                <span className={`font-semibold ${amountColor(liquidity[c])}`}>
                  {formatMoney(liquidity[c], c, { maxDecimals: c === 'USDT' ? 6 : 2 })}
                </span>
              </div>
            ))
          )}

          {activeAssetCurrencies.length > 0 && (
            <div className="pt-1 border-t border-slate-800/60 text-xs text-slate-400">
              <span>Activos en custodia: </span>
              {activeAssetCurrencies
                .map((c) => formatMoney(assets[c], c, { maxDecimals: c === 'USDT' ? 6 : 2 }))
                .join(' · ')}
            </div>
          )}
        </div>
      </div>

      {/* Pie */}
      <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-xs">
        <span className="text-slate-400">
          Total en {base}:{' '}
          <span className="font-semibold text-slate-200">
            {account.total_base !== null && account.total_base !== undefined
              ? formatMoney(account.total_base, base)
              : '—'}
          </span>
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onEdit(account)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
            title="Editar cuenta"
          >
            <Edit3 className="w-3.5 h-3.5" />
          </button>
          {Boolean(account.is_active) && (
            <button
              type="button"
              onClick={() => onAdjust(account)}
              className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-[11px] font-medium transition"
            >
              Ajustar
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
