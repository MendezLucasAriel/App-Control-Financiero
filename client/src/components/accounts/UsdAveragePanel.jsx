import React, { useState, useEffect } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  ReferenceLine,
  Tooltip
} from 'recharts';
import { fetchUsdStats } from '../../services/api';
import { formatMoney, formatDate } from '../../utils/format';
import { rateTypeLabel } from './labels';
import { amountColor, WarningBox } from '../common/ui';

export default function UsdAveragePanel({ rateType, reloadToken }) {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let isMounted = true;
    // eslint-disable-next-line react/set-state-in-effect
    setLoading(true);
    setError(null);
    fetchUsdStats(rateType)
      .then((res) => {
        if (!isMounted) return;
        if (res.success) {
          setStats(res.data);
        } else {
          setError(res.error || 'No se pudieron cargar las estadísticas.');
        }
      })
      .catch((err) => {
        if (isMounted) {
          console.error('Error fetching usd stats:', err);
          setError(err.message || 'Error de conexión.');
        }
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [rateType, reloadToken]);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 flex flex-col justify-between">
      <div className="space-y-4">
        <h4 className="font-semibold text-white">Dólar promedio de tu tenencia</h4>

        {loading && !stats ? (
          <p className="text-xs text-slate-400">Cargando...</p>
        ) : error ? (
          <p className="text-xs text-rose-400 font-medium">{error}</p>
        ) : stats?.avg_rate === null || stats?.avg_rate === undefined ? (
          <p className="text-xs text-slate-400">
            Todavía no registraste compras de dólares con conversiones.
          </p>
        ) : (
          <div className="space-y-3">
            <div>
              <div className="text-2xl font-bold text-white">
                {formatMoney(stats.avg_rate, 'ARS')}{' '}
                <span className="text-xs font-normal text-slate-400">por USD</span>
              </div>
            </div>

            <div className="space-y-1.5 text-xs border-t border-slate-800 pt-3">
              <div className="flex justify-between">
                <span className="text-slate-400">Dólares comprados en tenencia:</span>
                <span className="font-semibold text-slate-200">
                  {formatMoney(stats.usd_held, 'USD')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Costo en pesos:</span>
                <span className="font-semibold text-slate-200">
                  {formatMoney(stats.ars_cost, 'ARS')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Resultado realizado:</span>
                <span className={`font-semibold ${amountColor(stats.realized_ars)}`}>
                  {formatMoney(stats.realized_ars, 'ARS')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">
                  Resultado latente vs {rateTypeLabel(rateType)}:
                </span>
                <span
                  className={
                    stats.unrealized_ars !== null
                      ? `font-semibold ${amountColor(stats.unrealized_ars)}`
                      : 'text-slate-500'
                  }
                >
                  {stats.unrealized_ars !== null
                    ? formatMoney(stats.unrealized_ars, 'ARS')
                    : 'Cargá una cotización'}
                </span>
              </div>
            </div>

            {stats.unmatched_usd_sold > 0 && (
              <WarningBox
                items={[
                  `Vendiste ${formatMoney(stats.unmatched_usd_sold, 'USD')} que no figuran como comprados con conversiones; no se incluyen en el promedio.`
                ]}
              />
            )}

            {/* Gráfico recharts */}
            {stats.purchases && stats.purchases.length >= 2 && (
              <div className="pt-2 border-t border-slate-800">
                <div className="h-40 w-full">
                  <ResponsiveContainer width="100%" height={160}>
                    <LineChart data={stats.purchases}>
                      <XAxis
                        dataKey="date"
                        tickFormatter={formatDate}
                        tick={{ fill: '#94a3b8', fontSize: 10 }}
                        axisLine={{ stroke: '#334155' }}
                        tickLine={false}
                      />
                      <YAxis hide domain={['auto', 'auto']} />
                      <Tooltip
                        formatter={(v) => [formatMoney(v, 'ARS'), 'TC']}
                        labelFormatter={formatDate}
                        contentStyle={{
                          backgroundColor: '#0f172a',
                          borderColor: '#334155',
                          borderRadius: '0.75rem',
                          fontSize: '12px'
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey="rate"
                        stroke="#6366f1"
                        strokeWidth={2}
                        dot={{ r: 3, fill: '#6366f1' }}
                      />
                      <ReferenceLine
                        y={stats.avg_rate}
                        stroke="#10b981"
                        strokeDasharray="4 4"
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <p className="text-[11px] text-slate-500 pt-2 border-t border-slate-800/60">
        Solo cuentan los dólares comprados o vendidos con conversiones. Sueldos o gastos en USD no afectan este promedio.
      </p>
    </div>
  );
}
