import React, { useState, useEffect } from 'react';
import { 
  Receipt, 
  Search,
  Trash2,
  TrendingUp, 
  TrendingDown, 
  Coffee, 
  Download, 
  Upload,
  Image as ImageIcon,
  X,
  Plus
} from 'lucide-react';
import { fetchTransactions, deleteTransaction } from '../services/api';
import { formatMoney, formatDate, formatMonthName } from '../utils/format';
import ImportModal from './ImportModal';

export default function TransactionsView({ 
  currentMonth, 
  categories, 
  refreshKey,
  onRefreshNeeded, 
  onOpenQuickExpense,
  onOpenSmartUpload 
}) {
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState(''); // '', 'ingreso', 'gasto', 'hormiga'
  const [categoryFilter, setCategoryFilter] = useState('');
  const [currencyFilter, setCurrencyFilter] = useState(''); // '', 'ARS', 'USD'
  const [previewImage, setPreviewImage] = useState(null);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const filters = {
        month: currentMonth,
        search: searchTerm || undefined,
        type: typeFilter === 'hormiga' ? 'gasto' : (typeFilter || undefined),
        is_microexpense: typeFilter === 'hormiga' ? '1' : undefined,
        category_id: categoryFilter || undefined,
        currency: currencyFilter || undefined
      };
      const res = await fetchTransactions(filters);
      if (res.success) {
        setTransactions(res.data || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- data fetch on month, filter or refresh change
    loadData();
    // eslint-disable-next-line react/exhaustive-deps -- loadData also reads searchTerm, which is debounced in the effect below
  }, [currentMonth, typeFilter, categoryFilter, currencyFilter, refreshKey]);

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      loadData();
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react/exhaustive-deps -- runs only when searchTerm changes (debounced search)
  }, [searchTerm]);

  const handleDelete = async (id, desc) => {
    if (!window.confirm(`¿Eliminar la transacción "${desc || 'este registro'}"?`)) return;
    // Optimistic removal from UI for instant feedback
    setTransactions(prev => prev.filter(t => t.id !== id));
    try {
      await deleteTransaction(id);
      if (onRefreshNeeded) onRefreshNeeded();
    } catch (err) {
      alert('Error al eliminar: ' + err.message);
      await loadData();
    }
  };

  // Export to CSV
  const handleExportCSV = () => {
    if (transactions.length === 0) {
      alert('No hay transacciones para exportar.');
      return;
    }

    const headers = ['ID', 'Fecha', 'Hora', 'Tipo', 'Monto', 'Moneda', 'Categoría', 'Subdivisión', 'Descripción', 'Medio de Pago', 'Es Hormiga'];
    const rows = transactions.map(t => [
      t.id,
      t.date,
      t.time || '',
      t.type,
      t.amount,
      t.currency || 'ARS',
      `"${t.category_name || ''}"`,
      `"${t.subdivision_name || ''}"`,
      `"${(t.description || '').replace(/"/g, '""')}"`,
      `"${t.payment_method || ''}"`,
      t.is_microexpense ? 'SI' : 'NO'
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `transacciones_${currentMonth}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6">
      {/* Top Header & Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 rounded-2xl bg-slate-900 border border-slate-800 shadow-xl">
        <div>
          <div className="flex items-center gap-2">
            <Receipt className="w-5 h-5 text-indigo-400" />
            <h2 className="text-xl font-bold text-white tracking-tight">
              Historial de Transacciones ({formatMonthName(currentMonth)})
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            {transactions.length} movimientos encontrados
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleExportCSV}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition border border-slate-700 flex items-center gap-1.5"
          >
            <Download className="w-4 h-4" />
            <span>Exportar CSV</span>
          </button>

          <button
            onClick={() => setIsImportModalOpen(true)}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition border border-slate-700 flex items-center gap-1.5"
          >
            <Upload className="w-4 h-4" />
            <span>Importar CSV</span>
          </button>

          <button
            onClick={onOpenSmartUpload}
            className="px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold transition shadow-md shadow-purple-600/25 flex items-center gap-1.5"
          >
            <ImageIcon className="w-4 h-4" />
            <span>Subir Captura</span>
          </button>

          <button
            onClick={onOpenQuickExpense}
            className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition shadow-md shadow-indigo-600/25 flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Nuevo Registro</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 grid grid-cols-1 sm:grid-cols-12 gap-3">
        {/* Search */}
        <div className="sm:col-span-4 relative">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
          <input
            type="text"
            placeholder="Buscar por comercio, concepto o medio de pago..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        {/* Type Filter */}
        <div className="sm:col-span-3">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="">Todos los tipos</option>
            <option value="ingreso">Solo Ingresos</option>
            <option value="gasto">Todos los Gastos</option>
            <option value="hormiga">Solo Gastos Hormiga 🐜</option>
          </select>
        </div>

        {/* Category Filter */}
        <div className="sm:col-span-3">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="">Todas las categorías</option>
            {categories.map(c => (
              <option key={c.id} value={c.id}>
                [{c.type === 'ingreso' ? 'Ingreso' : 'Gasto'}] {c.name}
              </option>
            ))}
          </select>
        </div>

        {/* Currency Filter */}
        <div className="sm:col-span-2">
          <select
            value={currencyFilter}
            onChange={(e) => setCurrencyFilter(e.target.value)}
            className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="">Moneda (Todas)</option>
            <option value="ARS">Solo ARS ($)</option>
            <option value="USD">Solo USD (US$)</option>
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        {loading ? (
          <div className="p-12 text-center text-slate-400 text-sm">Cargando transacciones...</div>
        ) : transactions.length === 0 ? (
          <div className="p-12 text-center">
            <Receipt className="w-10 h-10 text-slate-600 mx-auto mb-3" />
            <p className="text-sm font-semibold text-slate-300">No se encontraron transacciones</p>
            <p className="text-xs text-slate-500 mt-1">
              Prueba cambiando los filtros o agrega una nueva transacción con el botón superior.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/80 text-slate-400 font-semibold border-b border-slate-800 uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="px-6 py-3.5">Fecha</th>
                  <th className="px-6 py-3.5">Concepto / Comercio</th>
                  <th className="px-6 py-3.5">Categoría & Subdivisión</th>
                  <th className="px-6 py-3.5">Medio de Pago</th>
                  <th className="px-6 py-3.5">Comprobante</th>
                  <th className="px-6 py-3.5 text-right">Monto</th>
                  <th className="px-6 py-3.5 text-center">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {transactions.map(item => {
                  const isIncome = item.type === 'ingreso';
                  const isAnt = item.is_microexpense;

                  return (
                    <tr key={item.id} className="hover:bg-slate-850/50 transition">
                      {/* Fecha */}
                      <td className="px-6 py-4 whitespace-nowrap text-slate-300">
                        <div className="font-medium text-slate-200">{formatDate(item.date)}</div>
                        {item.time && <div className="text-[11px] text-slate-500">{item.time} hs</div>}
                      </td>

                      {/* Concepto */}
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          <div className={`p-1.5 rounded-lg shrink-0 ${
                            isIncome 
                              ? 'bg-emerald-500/15 text-emerald-400' 
                              : isAnt 
                              ? 'bg-amber-500/15 text-amber-400' 
                              : 'bg-red-500/15 text-red-400'
                          }`}>
                            {isIncome ? (
                              <TrendingUp className="w-4 h-4" />
                            ) : isAnt ? (
                              <Coffee className="w-4 h-4" />
                            ) : (
                              <TrendingDown className="w-4 h-4" />
                            )}
                          </div>
                          <div>
                            <p className="font-semibold text-white text-sm">
                              {item.description || (isIncome ? 'Ingreso' : 'Gasto')}
                            </p>
                            {isAnt && (
                              <span className="inline-flex items-center gap-1 text-[10px] text-amber-400 font-medium">
                                Gasto Hormiga
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Categoría & Subdivisión */}
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className="font-medium text-slate-200">
                          {item.category_name || 'Sin categoría'}
                        </span>
                        {item.subdivision_name && (
                          <div className="text-[11px] text-indigo-400">
                            › {item.subdivision_name}
                          </div>
                        )}
                      </td>

                      {/* Medio de Pago */}
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 text-[11px] font-medium">
                          {item.payment_method || 'Mercado Pago'}
                        </span>
                        {item.account_name && item.account_name !== item.payment_method && (
                          <span className="ml-1 px-2 py-0.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[10px]">
                            {item.account_name}
                          </span>
                        )}
                      </td>

                      {/* Comprobante */}
                      <td className="px-6 py-4 whitespace-nowrap">
                        {item.receipt_url ? (
                          <button
                            type="button"
                            onClick={() => setPreviewImage(item.receipt_url)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 hover:bg-indigo-500/25 transition text-[11px] font-medium"
                          >
                            <ImageIcon className="w-3.5 h-3.5" />
                            <span>Ver foto</span>
                          </button>
                        ) : (
                          <span className="text-slate-600 text-[11px]">—</span>
                        )}
                      </td>

                      {/* Monto */}
                      <td className="px-6 py-4 whitespace-nowrap text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {item.currency === 'USD' && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                              USD
                            </span>
                          )}
                          <span className={`font-bold text-sm ${
                            isIncome ? 'text-emerald-400' : 'text-red-400'
                          }`}>
                            {isIncome ? '+' : '-'} {formatMoney(item.amount, item.currency || 'ARS')}
                          </span>
                        </div>
                      </td>

                      {/* Acciones */}
                      <td className="px-6 py-4 whitespace-nowrap text-center">
                        <button
                          onClick={() => handleDelete(item.id, item.description)}
                          className="p-1.5 text-slate-500 hover:text-red-400 hover:bg-slate-800 rounded-lg transition"
                          title="Eliminar"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Lightbox Preview Modal */}
      {previewImage && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md"
          onClick={() => setPreviewImage(null)}
        >
          <div className="relative max-w-2xl max-h-[90vh] bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden p-2 shadow-2xl" onClick={e => e.stopPropagation()}>
            <button
              onClick={() => setPreviewImage(null)}
              className="absolute top-4 right-4 p-2 bg-slate-800/80 hover:bg-slate-700 text-white rounded-xl transition"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={previewImage}
              alt="Comprobante ampliado"
              className="max-h-[80vh] w-auto object-contain rounded-xl mx-auto"
            />
          </div>
        </div>
      )}

      {/* CSV Bulk Importer Modal */}
      <ImportModal
        key={isImportModalOpen ? 'open' : 'closed'}
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        categories={categories}
        onImportSuccess={() => {
          loadData();
          if (onRefreshNeeded) onRefreshNeeded();
        }}
      />
    </div>
  );
}
