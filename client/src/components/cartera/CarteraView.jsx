import React, { useState } from 'react';
import { Layers } from 'lucide-react';
import { SegmentedControl } from '../common/ui';
import CatalogView from './CatalogView';
import WatchlistsView from './WatchlistsView';

export default function CarteraView() {
  const [view, setView] = useState('catalog');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-white flex items-center gap-2">
              <Layers className="w-6 h-6 text-emerald-400" />
              Cartera
            </h1>
            <span className="text-xs bg-slate-800 text-slate-400 px-2.5 py-1 rounded-full border border-slate-700/50">
              Foto al día de hoy
            </span>
          </div>
          <p className="text-sm text-slate-400 mt-1">
            Tus activos registrados y tus watchlists.
          </p>
        </div>

        <SegmentedControl
          value={view}
          onChange={setView}
          options={[
            { value: 'catalog', label: 'Catálogo' },
            { value: 'watchlists', label: 'Watchlists' }
          ]}
        />
      </div>

      {view === 'catalog' && <CatalogView />}
      {view === 'watchlists' && <WatchlistsView />}
    </div>
  );
}
