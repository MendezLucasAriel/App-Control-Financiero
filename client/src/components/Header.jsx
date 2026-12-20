import React from 'react';
import { 
  Wallet, 
  Sparkles, 
  Plus, 
  ChevronLeft, 
  ChevronRight, 
  Calendar, 
  LayoutDashboard, 
  Receipt, 
  Pin, 
  Tags, 
  Settings, 
  Coffee,
  CreditCard,
  PieChart,
  Landmark,
  Target,
  Layers
} from 'lucide-react';
import { formatMonthName, getTodayLocalDate } from '../utils/format';

export default function Header({ 
  currentMonth, 
  onMonthChange, 
  activeTab, 
  onTabChange, 
  onOpenSmartUpload, 
  onOpenQuickExpense,
  onOpenAntExpense,
  fixedPendingCount = 0,
  visibleTabs = null
}) {
  const isTabVisible = (tabId) => {
    if (!visibleTabs || !Array.isArray(visibleTabs)) return true;
    return visibleTabs.includes(tabId);
  };
  const currentRealMonth = getTodayLocalDate().slice(0, 7);

  const handlePrevMonth = () => {
    const [year, month] = currentMonth.split('-').map(Number);
    const prevDate = new Date(year, month - 2, 1);
    const newMonth = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
    onMonthChange(newMonth);
  };

  const handleNextMonth = () => {
    const [year, month] = currentMonth.split('-').map(Number);
    const nextDate = new Date(year, month, 1);
    const newMonth = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, '0')}`;
    onMonthChange(newMonth);
  };

  const handleResetToCurrentMonth = () => {
    onMonthChange(currentRealMonth);
  };

  return (
    <header className="sticky top-0 z-40 bg-slate-900/90 backdrop-blur-md border-b border-slate-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 gap-4">
          {/* Logo / Brand */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 via-indigo-500 to-emerald-400 flex items-center justify-center shadow-lg shadow-indigo-500/20 ring-1 ring-white/20">
              <Wallet className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-lg text-white tracking-tight">FinanzasApp</span>
                <span className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-400 border border-indigo-500/30">
                  IA & Versionado
                </span>
              </div>
              <p className="text-xs text-slate-400 hidden sm:block">Control de Gastos, Ingresos y Gastos Hormiga</p>
            </div>
          </div>

          {/* Month Selector */}
          <div className="flex items-center gap-1 bg-slate-800/80 p-1 rounded-xl border border-slate-700/60 shadow-inner">
            <button 
              onClick={handlePrevMonth}
              title="Mes anterior"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700 transition"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="px-3 py-1 flex items-center gap-2 text-sm font-medium text-slate-200">
              <Calendar className="w-4 h-4 text-indigo-400 hidden xs:block" />
              <span>{formatMonthName(currentMonth)}</span>
            </div>

            <button 
              onClick={handleNextMonth}
              title="Mes siguiente"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700 transition"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            {currentMonth !== currentRealMonth && (
              <button
                onClick={handleResetToCurrentMonth}
                className="ml-1 text-xs px-2 py-1 rounded-md bg-indigo-600/30 text-indigo-300 hover:bg-indigo-600/50 transition font-medium hidden md:block"
              >
                Hoy
              </button>
            )}
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2">
            {/* Quick Ant Expense */}
            <button
              onClick={onOpenAntExpense}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 border border-amber-500/30 text-xs font-semibold transition active:scale-95 shadow-sm"
              title="Cargar gasto hormiga rápido"
            >
              <Coffee className="w-4 h-4 text-amber-400" />
              <span>Gasto Hormiga</span>
            </button>

            {/* Smart Upload AI */}
            <button
              onClick={onOpenSmartUpload}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white text-xs font-semibold transition shadow-md shadow-indigo-500/25 active:scale-95 border border-indigo-400/30"
              title="Subir captura de Mercado Pago o factura con IA"
            >
              <Sparkles className="w-4 h-4 text-yellow-300 animate-pulse" />
              <span className="hidden md:inline">Escanear Comprobante</span>
              <span className="md:hidden">IA</span>
            </button>

            {/* Manual New Entry */}
            <button
              onClick={onOpenQuickExpense}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition shadow-md shadow-emerald-600/25 active:scale-95 border border-emerald-400/30"
              title="Nuevo movimiento manual"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">Nuevo Registro</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className="border-t border-slate-800/80 py-2.5">
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center sm:justify-center gap-2 max-w-5xl mx-auto">
            {isTabVisible('dashboard') && (
              <button
                onClick={() => onTabChange('dashboard')}
                className={`flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                  activeTab === 'dashboard'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                <LayoutDashboard className="w-3.5 h-3.5" />
                Dashboard
              </button>
            )}

            {isTabVisible('transactions') && (
              <button
                onClick={() => onTabChange('transactions')}
                className={`flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                  activeTab === 'transactions'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                <Receipt className="w-3.5 h-3.5" />
                Transacciones
              </button>
            )}

            {isTabVisible('accounts') && (
              <button
                onClick={() => onTabChange('accounts')}
                className={`flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                  activeTab === 'accounts'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                <Landmark className="w-3.5 h-3.5 text-indigo-300" />
                <span>Cuentas</span>
              </button>
            )}

            {isTabVisible('savings-goals') && (
              <button
                onClick={() => onTabChange('savings-goals')}
                className={`flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                  activeTab === 'savings-goals'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                <Target className="w-3.5 h-3.5 text-indigo-300" />
                <span>Objetivos</span>
              </button>
            )}

            {isTabVisible('distribution') && (
              <button
                onClick={() => onTabChange('distribution')}
                title="Distribución & Porcentajes"
                className={`flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                  activeTab === 'distribution'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                <PieChart className="w-3.5 h-3.5 text-indigo-300" />
                <span className="hidden xl:inline">Distribución & Porcentajes</span>
                <span className="xl:hidden">Distribución & %</span>
              </button>
            )}

            {isTabVisible('fixed-expenses') && (
              <button
                onClick={() => onTabChange('fixed-expenses')}
                className={`flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                  activeTab === 'fixed-expenses'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                <Pin className="w-3.5 h-3.5" />
                <span>Gastos Fijos</span>
                {fixedPendingCount > 0 && (
                  <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/30">
                    {fixedPendingCount}
                  </span>
                )}
              </button>
            )}

            {isTabVisible('installments') && (
              <button
                onClick={() => onTabChange('installments')}
                className={`flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                  activeTab === 'installments'
                    ? 'bg-purple-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5 text-purple-300" />
                <span>Compras en Cuotas</span>
              </button>
            )}

            {isTabVisible('credit-cards') && (
              <button
                onClick={() => onTabChange('credit-cards')}
                className={`flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                  activeTab === 'credit-cards'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5 text-indigo-300" />
                <span>Tarjetas</span>
              </button>
            )}

            {isTabVisible('investments') && (
              <button
                onClick={() => onTabChange('investments')}
                className={`flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                  activeTab === 'investments'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                <Landmark className="w-3.5 h-3.5 text-emerald-300" />
                <span>Patrimonio & Inversiones</span>
              </button>
            )}

            {isTabVisible('cartera') && (
              <button
                onClick={() => onTabChange('cartera')}
                className={`flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                  activeTab === 'cartera'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                <Layers className="w-3.5 h-3.5 text-emerald-300" />
                <span>Cartera</span>
              </button>
            )}

            {isTabVisible('categories') && (
              <button
                onClick={() => onTabChange('categories')}
                title="Categorías y Subdivisiones"
                className={`flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                  activeTab === 'categories'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                <Tags className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">Categorías y Subdiv.</span>
                <span className="xl:hidden">Categorías</span>
              </button>
            )}

            <button
              onClick={() => onTabChange('settings')}
              className={`flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                activeTab === 'settings'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              Configuración
            </button>
          </div>
        </nav>
      </div>
    </header>
  );
}
