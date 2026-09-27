import React, { useState, useEffect } from 'react';
import { Landmark, History, Info, TrendingUp, Target } from 'lucide-react';
import { fetchSettings, saveSettings } from '../../services/api';
import { SegmentedControl } from './ui';
import { CONSOLIDATION_RATE_TYPES } from './labels';
import NetWorthPanel from './NetWorthPanel';
import OperationsHistory from './OperationsHistory';
import PortfolioView from './PortfolioView';
import StrategyPlanner from './StrategyPlanner';

// Later phases insert new sub-tabs into this array.
const SUBTABS = [
  { id: 'patrimonio', label: 'Patrimonio y Cuentas', icon: Landmark },
  { id: 'portafolio', label: 'Portafolio', icon: TrendingUp },
  { id: 'estrategias', label: 'Estrategias', icon: Target },
  { id: 'historial', label: 'Historial', icon: History }
];

export default function InvestmentsView({ refreshKey, onRefreshNeeded }) {
  const [activeSubTab, setActiveSubTab] = useState('patrimonio');
  const [base, setBase] = useState('USD');
  const [rateType, setRateType] = useState('ccl');
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    fetchSettings().then((res) => {
      const saved = res?.data?.consolidation_rate_type;
      if (saved === 'ccl' || saved === 'cripto') setRateType(saved);
    }).catch(() => {});
  }, []);

  const handleRateTypeChange = (value) => {
    setRateType(value);
    saveSettings({ consolidation_rate_type: value }).catch(() => {});
  };

  const onChanged = () => setReloadToken((t) => t + 1);
  const shared = { base, rateType, reloadToken: reloadToken + refreshKey, onChanged };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-white">Patrimonio & Inversiones</h1>
            <span
              className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700"
              title="Esta vista no depende del mes seleccionado arriba."
            >
              <Info className="w-3 h-3" /> Foto al día de hoy
            </span>
          </div>
          <p className="text-sm text-slate-400">Bancos, billeteras, brokers y exchanges en un solo lugar.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            options={[{ value: 'ARS', label: 'ARS' }, { value: 'USD', label: 'USD' }]}
            value={base}
            onChange={setBase}
          />
          <SegmentedControl options={CONSOLIDATION_RATE_TYPES} value={rateType} onChange={handleRateTypeChange} />
        </div>
      </div>

      <nav className="flex gap-2 border-b border-slate-800 pb-2 overflow-x-auto">
        {SUBTABS.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setActiveSubTab(t.id)}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition ${
                activeSubTab === t.id ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          );
        })}
      </nav>

      {activeSubTab === 'patrimonio' && <NetWorthPanel {...shared} />}
      {activeSubTab === 'portafolio' && <PortfolioView {...shared} onRefreshNeeded={onRefreshNeeded} />}
      {activeSubTab === 'estrategias' && <StrategyPlanner {...shared} />}
      {activeSubTab === 'historial' && <OperationsHistory {...shared} onRefreshNeeded={onRefreshNeeded} />}
    </div>
  );
}
