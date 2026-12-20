import React from 'react';
import { Edit3, ChevronLeft, ChevronRight } from 'lucide-react';
import { accountTypeIcon, accountTypeLabel, CURRENCIES } from './labels';
import { formatMoney } from '../../utils/format';
import { amountColor } from '../common/ui';

export default function AccountCard({
  account,
  base,
  onEdit,
  onAdjust,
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
  const color = account.color || '#6366f1';
  const liquidity = account.liquidity || {};
  const assets = account.assets || {};

  const activeCurrencies = CURRENCIES.filter((c) => (liquidity[c] || 0) !== 0);
  const activeAssetCurrencies = CURRENCIES.filter((c) => (assets[c] || 0) !== 0);

  return (
    <div
      className={`bg-slate-900 border rounded-2xl p-5 space-y-3 flex flex-col justify-between transition-all duration-200 ${
        isDragging
          ? 'opacity-40 scale-95 border-dashed border-indigo-400'
          : isOrganizing
            ? 'border-indigo-500/40 hover:border-indigo-400 shadow-md shadow-indigo-950/20'
            : 'border-slate-800'
      }`}
      draggable={Boolean(isOrganizing && account.is_active)}
      onDragStart={(e) => onDragStart && onDragStart(e, account.id)}
      onDragOver={(e) => onDragOver && onDragOver(e, account.id)}
      onDragEnd={onDragEnd}
      onDrop={(e) => onDrop && onDrop(e, account.id)}
    >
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
            activeCurrencies.map((c) => {
              const hasReserved = (account.reserved_balances?.[c] || 0) > 0;
              const available = account.available_balances?.[c] !== undefined
                ? account.available_balances[c]
                : liquidity[c];
              const reserved = account.reserved_balances?.[c] || 0;

              return (
                <div key={c} className="space-y-0.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400 font-medium">{c}</span>
                    <span className={`font-semibold ${amountColor(liquidity[c])}`}>
                      {formatMoney(liquidity[c], c, { maxDecimals: c === 'USDT' ? 6 : 2 })}
                    </span>
                  </div>
                  {hasReserved && (
                    <div className="flex items-center justify-between text-[11px] px-2 py-0.5 rounded-lg bg-slate-800/80 border border-slate-700/60">
                      <span className="text-slate-400">
                        Disponible: <span className="text-emerald-400 font-semibold">{formatMoney(available, c, { maxDecimals: c === 'USDT' ? 6 : 2 })}</span>
                      </span>
                      <span className="text-amber-300 font-medium text-[10px] px-1.5 py-0.2 rounded bg-amber-500/10 border border-amber-500/20">
                        Reservado: {formatMoney(reserved, c, { maxDecimals: c === 'USDT' ? 6 : 2 })}
                      </span>
                    </div>
                  )}
                </div>
              );
            })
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

        {isOrganizing ? (
          <div className="flex items-center gap-1">
            {account.is_active ? (
              <>
                <button
                  type="button"
                  disabled={!canMoveLeft}
                  onClick={onMoveLeft}
                  className={`p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition ${
                    !canMoveLeft ? 'opacity-25 cursor-not-allowed' : 'cursor-pointer'
                  }`}
                  title="Mover a la izquierda / antes"
                >
                  <ChevronLeft className="w-4 h-4" />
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
                  <svg className="w-4 h-4 text-slate-400" viewBox="0 0 24 24" fill="currentColor">
                    <circle cx="9" cy="6" r="1.5" />
                    <circle cx="15" cy="6" r="1.5" />
                    <circle cx="9" cy="12" r="1.5" />
                    <circle cx="15" cy="12" r="1.5" />
                    <circle cx="9" cy="18" r="1.5" />
                    <circle cx="15" cy="18" r="1.5" />
                  </svg>
                </div>
              </>
            ) : (
              <span className="text-[11px] text-slate-500 italic">Fija al final</span>
            )}
          </div>
        ) : (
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
        )}
      </div>
    </div>
  );
}
