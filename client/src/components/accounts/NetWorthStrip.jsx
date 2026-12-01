import React, { useEffect, useState } from 'react';
import { Landmark, ArrowRight } from 'lucide-react';
import { fetchSettings, fetchNetWorth } from '../../services/api';
import { formatMoney } from '../../utils/format';
import { rateTypeLabel } from './labels';
import { secondaryButtonClass } from '../common/ui';

export default function NetWorthStrip({ refreshKey, onNavigate }) {
  const [netWorth, setNetWorth] = useState(null);
  const [rateType, setRateType] = useState('ccl');

  useEffect(() => {
    let isMounted = true;

    async function load() {
      try {
        const settingsRes = await fetchSettings();
        const rt = (settingsRes.success && settingsRes.data?.consolidation_rate_type) || 'ccl';
        if (isMounted) setRateType(rt);

        const nwRes = await fetchNetWorth({ base: 'USD', rate_type: rt });
        if (isMounted && nwRes.success) {
          setNetWorth(nwRes.data);
        }
      } catch (err) {
        console.error('Error fetching net worth in strip:', err);
      }
    }

    load();

    return () => {
      isMounted = false;
    };
  }, [refreshKey]);

  if (!netWorth || !Array.isArray(netWorth.by_account) || netWorth.by_account.length === 0) {
    return null;
  }

  const consolidatedVal = netWorth.consolidated !== null && netWorth.consolidated !== undefined
    ? formatMoney(netWorth.consolidated, 'USD')
    : '—';

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
          <Landmark className="w-5 h-5" />
        </div>
        <div>
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-xs font-semibold text-slate-400">Patrimonio neto</span>
            <span className="text-xl font-bold text-emerald-400">{consolidatedVal}</span>
          </div>
          <p className="text-xs text-slate-400">
            ARS {formatMoney(netWorth.subtotal_ars, 'ARS')} · USD {formatMoney(netWorth.subtotal_usd, 'USD')}
            {netWorth.rate && ` · ${rateTypeLabel(rateType)} ${formatMoney(netWorth.rate.ars_per_usd, 'ARS')}`}
          </p>
          {netWorth.third_party_total > 0 && (
            <p className="text-[11px] text-amber-300/90 mt-0.5">
              Total en cuentas: {netWorth.gross_total_custodied !== null && netWorth.gross_total_custodied !== undefined
                ? formatMoney(netWorth.gross_total_custodied, 'USD')
                : '—'} · En custodia: {formatMoney(netWorth.third_party_total, 'USD')}
              {Array.isArray(netWorth.third_party_by_group) && netWorth.third_party_by_group.length > 0 && (
                <> ({netWorth.third_party_by_group.map((g) => `${g.name} ${formatMoney(g.value_base, 'USD')}`).join(' · ')})</>
              )}
            </p>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={onNavigate}
        className={secondaryButtonClass}
      >
        <span>Ver detalle</span>
        <ArrowRight className="w-4 h-4" />
      </button>
    </div>
  );
}
