import React from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { formatPct, formatDecimal, formatMoney } from '../../utils/format';
import {
  PRICE_SOURCE_LABELS,
  STALE_PRICE_MS,
  callLabel,
  callClass,
  ageLabel
} from './labels';

export const MARKET_METRIC_HEADERS = [
  'Upside',
  'PE fwd',
  'PEG',
  'ROIC',
  'Margen op.',
  'FCF yield',
  'Consenso'
];

export function isPriceStale(fetchedAt) {
  if (!fetchedAt) return false;
  const iso = fetchedAt.includes('T') ? fetchedAt : `${fetchedAt.replace(' ', 'T')}Z`;
  const ms = Date.now() - new Date(iso).getTime();
  return Number.isFinite(ms) && ms > STALE_PRICE_MS;
}

export function ConsensusBar({ recommendations }) {
  if (!recommendations) return <span className="text-slate-500">—</span>;
  const a = Number(recommendations.strong_buy) || 0;
  const b = Number(recommendations.buy) || 0;
  const c = Number(recommendations.hold) || 0;
  const d = Number(recommendations.sell) || 0;
  const e = Number(recommendations.strong_sell) || 0;
  const total = a + b + c + d + e;
  if (total === 0) return <span className="text-slate-500">—</span>;

  const title = `Compra fuerte ${a} · Compra ${b} · Mantener ${c} · Venta ${d} · Venta fuerte ${e}`;

  return (
    <div
      className="inline-flex w-16 h-1.5 rounded-full overflow-hidden bg-slate-800"
      title={title}
    >
      {a > 0 && <div className="bg-emerald-500 h-full" style={{ width: `${(a / total) * 100}%` }} />}
      {b > 0 && <div className="bg-emerald-300 h-full" style={{ width: `${(b / total) * 100}%` }} />}
      {c > 0 && <div className="bg-slate-400 h-full" style={{ width: `${(c / total) * 100}%` }} />}
      {d > 0 && <div className="bg-rose-300 h-full" style={{ width: `${(d / total) * 100}%` }} />}
      {e > 0 && <div className="bg-rose-500 h-full" style={{ width: `${(e / total) * 100}%` }} />}
    </div>
  );
}

export function CallBadge({ myCall, suggestion }) {
  const suggestedCall =
    suggestion?.suggested_call ||
    suggestion?.final_recommendation ||
    suggestion?.suggested_action ||
    suggestion?.verdict;
  const summary =
    suggestion?.summary ||
    suggestion?.thesis_summary ||
    suggestion?.reasoning_audit ||
    '';

  return (
    <div className="flex flex-col">
      <span className={`text-xs font-semibold ${callClass(myCall)}`}>
        {callLabel(myCall)}
      </span>
      {suggestedCall && (
        <span
          className={`text-[10px] font-semibold ${callClass(suggestedCall)} cursor-help`}
          title={summary || undefined}
        >
          IA: {callLabel(suggestedCall)}
        </span>
      )}
    </div>
  );
}

export function DayChangeBadge({ changePct, compact = false }) {
  if (changePct === null || changePct === undefined || !Number.isFinite(Number(changePct))) {
    return null;
  }
  const val = Number(changePct);
  const color = val > 0 ? 'text-emerald-400' : val < 0 ? 'text-rose-400' : 'text-slate-400';
  return (
    <span className={`font-mono font-semibold ${compact ? 'text-[10px]' : 'text-[11px]'} ${color}`}>
      {formatPct(val, { signed: true, decimals: 2 })}
    </span>
  );
}

export function PriceCell({ price, showDayChange = true }) {
  if (!price) {
    return <span className="text-slate-500">—</span>;
  }
  const isStale = isPriceStale(price.fetched_at);
  return (
    <div>
      <div className="flex items-center justify-end gap-1.5">
        <span className="font-mono font-medium text-slate-100">
          {formatMoney(price.price, price.currency, {
            maxDecimals: price.price < 1 ? 6 : 2
          })}
        </span>
        {showDayChange && <DayChangeBadge changePct={price.change_pct} compact />}
      </div>
      <div
        className={`text-[10px] ${
          isStale ? 'text-amber-300' : 'text-slate-500'
        }`}
      >
        {PRICE_SOURCE_LABELS[price.source] || price.source},{' '}
        {ageLabel(price.fetched_at)}
      </div>
    </div>
  );
}

export function MarketMetricsHeader({ sortKey, sortDir, onSort }) {
  const columns = [
    { label: 'Upside', key: 'upside', align: 'text-right' },
    { label: 'PE fwd', key: 'pe_fwd', align: 'text-right' },
    { label: 'PEG', key: null, align: 'text-right' },
    { label: 'ROIC', key: 'roic', align: 'text-right' },
    { label: 'Margen op.', key: null, align: 'text-right' },
    { label: 'FCF yield', key: 'fcf_yield', align: 'text-right' },
    { label: 'Consenso', key: null, align: 'text-center' }
  ];

  return (
    <>
      {columns.map((col, idx) => {
        const canSort = Boolean(onSort && col.key);
        const isActive = canSort && sortKey === col.key;
        return (
          <th
            key={idx}
            onClick={canSort ? () => onSort(col.key) : undefined}
            className={`px-4 py-3 font-semibold whitespace-nowrap ${col.align} ${
              canSort ? 'cursor-pointer hover:text-white transition select-none' : ''
            }`}
          >
            <div className={`inline-flex items-center gap-1 ${col.align === 'text-right' ? 'justify-end' : col.align === 'text-center' ? 'justify-center' : 'justify-start'}`}>
              <span>{col.label}</span>
              {isActive && (
                sortDir === 'asc' ? (
                  <ChevronRight className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-emerald-400" />
                )
              )}
            </div>
          </th>
        );
      })}
    </>
  );
}

export function MarketMetricsCells({ fundamentals }) {
  if (!fundamentals) {
    return (
      <>
        <td className="px-4 py-3 whitespace-nowrap text-right text-slate-500">—</td>
        <td className="px-4 py-3 whitespace-nowrap text-right text-slate-500">—</td>
        <td className="px-4 py-3 whitespace-nowrap text-right text-slate-500">—</td>
        <td className="px-4 py-3 whitespace-nowrap text-right text-slate-500">—</td>
        <td className="px-4 py-3 whitespace-nowrap text-right text-slate-500">—</td>
        <td className="px-4 py-3 whitespace-nowrap text-right text-slate-500">—</td>
        <td className="px-4 py-3 whitespace-nowrap text-center text-slate-500">—</td>
      </>
    );
  }

  const {
    upside,
    pe_forward,
    pe_fwd,
    peg,
    roic,
    operating_margin,
    fcf_yield,
    recommendations
  } = fundamentals;

  const peFwdVal = pe_forward ?? pe_fwd;

  const upsideColor =
    upside > 0 ? 'text-emerald-400' : upside < 0 ? 'text-rose-400' : 'text-slate-300';

  return (
    <>
      {/* Upside */}
      <td className="px-4 py-3 whitespace-nowrap text-right font-mono text-xs font-semibold">
        {upside !== null && upside !== undefined ? (
          <span className={upsideColor}>{formatPct(upside * 100)}</span>
        ) : (
          <span className="text-slate-500">—</span>
        )}
      </td>

      {/* PE fwd */}
      <td className="px-4 py-3 whitespace-nowrap text-right font-mono text-xs text-slate-200">
        {formatDecimal(peFwdVal, 1)}
      </td>

      {/* PEG */}
      <td className="px-4 py-3 whitespace-nowrap text-right font-mono text-xs text-slate-200">
        {formatDecimal(peg, 1)}
      </td>

      {/* ROIC */}
      <td className="px-4 py-3 whitespace-nowrap text-right font-mono text-xs text-slate-200">
        {roic !== null && roic !== undefined ? (
          formatPct(roic * 100, { signed: false, decimals: 1 })
        ) : (
          <span className="text-slate-500">—</span>
        )}
      </td>

      {/* Margen op. */}
      <td className="px-4 py-3 whitespace-nowrap text-right font-mono text-xs text-slate-200">
        {operating_margin !== null && operating_margin !== undefined ? (
          formatPct(operating_margin * 100, { signed: false, decimals: 1 })
        ) : (
          <span className="text-slate-500">—</span>
        )}
      </td>

      {/* FCF yield */}
      <td className="px-4 py-3 whitespace-nowrap text-right font-mono text-xs text-slate-200">
        {fcf_yield !== null && fcf_yield !== undefined ? (
          formatPct(fcf_yield * 100, { signed: false, decimals: 1 })
        ) : (
          <span className="text-slate-500">—</span>
        )}
      </td>

      {/* Consenso */}
      <td className="px-4 py-3 whitespace-nowrap text-center">
        <ConsensusBar recommendations={recommendations} />
      </td>
    </>
  );
}
