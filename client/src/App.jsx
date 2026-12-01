import React, { useState, useEffect, useRef } from 'react';
import Header from './components/Header';
import DashboardView from './components/DashboardView';
import TransactionsView from './components/TransactionsView';
import AccountsView from './components/AccountsView';
import SavingsGoalsView from './components/savingsGoals/SavingsGoalsView';
import FixedExpensesView from './components/FixedExpensesView';
import InstallmentsView from './components/InstallmentsView';
import CreditCardsView from './components/CreditCardsView';
import InvestmentsView from './components/investments/InvestmentsView';
import CarteraView from './components/cartera/CarteraView';
import CategoryAnalyticsView from './components/CategoryAnalyticsView';
import CategoriesManager from './components/CategoriesManager';
import SmartUploadModal from './components/SmartUploadModal';
import QuickExpenseModal from './components/QuickExpenseModal';
import SettingsView from './components/SettingsView';
import { fetchAnalytics, fetchCategories, fetchSettings } from './services/api';
import { getTodayLocalDate } from './utils/format';
import { resolveVisibleTabs } from './utils/viewModes';

export default function App() {
  const [currentMonth, setCurrentMonth] = useState(() => getTodayLocalDate().slice(0, 7));
  const [dashboardCurrency, setDashboardCurrency] = useState('ARS');
  const [activeTab, setActiveTab] = useState('dashboard');
  const [viewProfile, setViewProfile] = useState('pro');
  const [customTabs, setCustomTabs] = useState(null);
  
  const [analytics, setAnalytics] = useState(null);
  const [categories, setCategories] = useState([]);
  const [, setLoading] = useState(true);

  // Modals
  const [isSmartUploadOpen, setIsSmartUploadOpen] = useState(false);
  const [isQuickExpenseOpen, setIsQuickExpenseOpen] = useState(false);
  const [quickExpenseMode, setQuickExpenseMode] = useState('gasto');
  const [quickExpenseParentTx, setQuickExpenseParentTx] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const handleOpenQuickExpense = (mode = 'gasto', parentTx = null) => {
    setQuickExpenseMode(typeof mode === 'string' ? mode : 'gasto');
    setQuickExpenseParentTx(parentTx || null);
    setIsQuickExpenseOpen(true);
  };

  const loadData = async (targetMonth = currentMonth, currency = dashboardCurrency) => {
    setLoading(true);
    try {
      const [analyticsRes, categoriesRes, settingsRes] = await Promise.all([
        fetchAnalytics(targetMonth, currency),
        fetchCategories(),
        fetchSettings().catch(() => ({ success: false }))
      ]);

      if (analyticsRes.success) {
        setAnalytics(analyticsRes.data);
      }
      if (categoriesRes.success) {
        setCategories(categoriesRes.data || []);
      }
      if (settingsRes?.success && settingsRes?.data) {
        if (settingsRes.data.ui_view_profile) {
          setViewProfile(settingsRes.data.ui_view_profile);
        }
        if (settingsRes.data.ui_custom_tabs) {
          setCustomTabs(settingsRes.data.ui_custom_tabs);
        }
      }
    } catch (err) {
      console.error('Error fetching data:', err);
    } finally {
      setLoading(false);
    }
  };

  // Data fetch on month or currency change: setState inside loadData is intended (see docs/lint-cleanup-report.md)
  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect
    loadData(currentMonth, dashboardCurrency);
  }, [currentMonth, dashboardCurrency]);

  const currentMonthRef = useRef(currentMonth);
  useEffect(() => {
    currentMonthRef.current = currentMonth;
  }, [currentMonth]);

  const dashboardCurrencyRef = useRef(dashboardCurrency);
  useEffect(() => {
    dashboardCurrencyRef.current = dashboardCurrency;
  }, [dashboardCurrency]);

  // Server-Sent Events (SSE) listener for real-time remote updates (Telegram bot, etc.)
  useEffect(() => {
    const es = new EventSource('/api/events');

    es.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);
        if (payload?.type === 'transaction_change') {
          // Increment refreshKey to trigger child tabs reload (Transactions, Distribution, Investments, etc.)
          setRefreshKey((prev) => prev + 1);
          // Reload global analytics for currently active month and currency
          loadData(currentMonthRef.current, dashboardCurrencyRef.current);
        }
      } catch (err) {
        console.error('Error parsing SSE event:', err);
      }
    };

    return () => {
      es.close();
    };
  }, []);

  const handleRefreshNeeded = (createdTx) => {
    setRefreshKey(prev => prev + 1);
    if (createdTx && createdTx.date) {
      const txMonth = String(createdTx.date).slice(0, 7);
      if (txMonth !== currentMonth) {
        setCurrentMonth(txMonth);
        return;
      }
    }
    loadData(currentMonth, dashboardCurrency);
  };

  const pendingFixedCount = analytics?.summary?.pending_fixed_expenses > 0
    ? (analytics?.fixed_expenses_status?.filter(f => !f.is_paid)?.length || 0)
    : 0;

  const visibleTabs = resolveVisibleTabs(viewProfile, customTabs);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col selection:bg-indigo-500 selection:text-white">
      {/* Top Header */}
      <Header
        currentMonth={currentMonth}
        onMonthChange={setCurrentMonth}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onOpenSmartUpload={() => setIsSmartUploadOpen(true)}
        onOpenQuickExpense={() => handleOpenQuickExpense('gasto')}
        onOpenAntExpense={() => handleOpenQuickExpense('hormiga')}
        fixedPendingCount={pendingFixedCount}
        visibleTabs={visibleTabs}
      />

      {/* Main Container */}
      <main className={`flex-1 ${activeTab === 'cartera' ? 'max-w-[1600px]' : 'max-w-7xl'} w-full mx-auto px-4 sm:px-6 lg:px-8 py-6`}>
        {activeTab === 'dashboard' && (
          <DashboardView
            analytics={analytics}
            currentMonth={currentMonth}
            currency={dashboardCurrency}
            onCurrencyChange={setDashboardCurrency}
            refreshKey={refreshKey}
            onOpenSmartUpload={() => setIsSmartUploadOpen(true)}
            onOpenQuickExpense={() => handleOpenQuickExpense('gasto')}
            onOpenAntExpense={() => handleOpenQuickExpense('hormiga')}
            onNavigateToTab={setActiveTab}
          />
        )}

        {activeTab === 'transactions' && (
          <TransactionsView
            currentMonth={currentMonth}
            categories={categories}
            refreshKey={refreshKey}
            onRefreshNeeded={handleRefreshNeeded}
            onOpenQuickExpense={handleOpenQuickExpense}
            onOpenSmartUpload={() => setIsSmartUploadOpen(true)}
          />
        )}

        {activeTab === 'accounts' && (
          <AccountsView
            refreshKey={refreshKey}
            onRefreshNeeded={handleRefreshNeeded}
          />
        )}

        {activeTab === 'savings-goals' && (
          <SavingsGoalsView
            categories={categories}
            refreshKey={refreshKey}
            onRefreshNeeded={handleRefreshNeeded}
          />
        )}

        {activeTab === 'distribution' && (
          <CategoryAnalyticsView
            currentMonth={currentMonth}
            refreshKey={refreshKey}
          />
        )}

        {activeTab === 'fixed-expenses' && (
          <FixedExpensesView
            currentMonth={currentMonth}
            categories={categories}
            refreshKey={refreshKey}
            onRefreshNeeded={handleRefreshNeeded}
          />
        )}

        {activeTab === 'installments' && (
          <InstallmentsView
            currentMonth={currentMonth}
            categories={categories}
            refreshKey={refreshKey}
            onRefreshNeeded={handleRefreshNeeded}
          />
        )}

        {activeTab === 'credit-cards' && (
          <CreditCardsView
            currentMonth={currentMonth}
            categories={categories}
            refreshKey={refreshKey}
            onRefreshNeeded={handleRefreshNeeded}
          />
        )}

        {activeTab === 'investments' && (
          <InvestmentsView refreshKey={refreshKey} onRefreshNeeded={() => handleRefreshNeeded()} />
        )}

        {activeTab === 'cartera' && (
          <CarteraView />
        )}

        {activeTab === 'categories' && (
          <CategoriesManager
            categories={categories}
            onRefreshCategories={() => {
              loadData();
              setRefreshKey(prev => prev + 1);
            }}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            onSettingsUpdated={handleRefreshNeeded}
          />
        )}
      </main>

      {/* Footer */}
      <footer className="py-4 border-t border-slate-900 text-center text-xs text-slate-500">
        Control Financiero Inteligente • Versionado Histórico & Gemini Vision OCR
      </footer>

      {/* Modals */}
      <SmartUploadModal
        isOpen={isSmartUploadOpen}
        onClose={() => setIsSmartUploadOpen(false)}
        categories={categories}
        onTransactionSaved={handleRefreshNeeded}
      />

      <QuickExpenseModal
        isOpen={isQuickExpenseOpen}
        onClose={() => {
          setIsQuickExpenseOpen(false);
          setQuickExpenseParentTx(null);
        }}
        categories={categories}
        initialMode={quickExpenseMode}
        initialParentTx={quickExpenseParentTx}
        onTransactionSaved={handleRefreshNeeded}
        onRefreshCategories={loadData}
      />
    </div>
  );
}
