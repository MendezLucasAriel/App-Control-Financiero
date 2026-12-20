// Configuración de modos de vista y visibilidad de pestañas

export const VIEW_PROFILES = {
  simple: {
    id: 'simple',
    label: 'Simple',
    description: 'Vista limpia para el día a día (Dashboard, Transacciones, Cuentas y Gastos Fijos).',
    tabs: ['dashboard', 'transactions', 'accounts', 'savings-goals', 'fixed-expenses']
  },
  standard: {
    id: 'standard',
    label: 'Estándar',
    description: 'Incluye cuotas, tarjetas y distribución de gastos.',
    tabs: ['dashboard', 'transactions', 'accounts', 'savings-goals', 'distribution', 'fixed-expenses', 'installments', 'credit-cards']
  },
  pro: {
    id: 'pro',
    label: 'Pro / Completo',
    description: 'Todas las pestañas disponibles, incluyendo Inversiones y Categorías.',
    tabs: ['dashboard', 'transactions', 'accounts', 'savings-goals', 'distribution', 'fixed-expenses', 'installments', 'credit-cards', 'investments', 'cartera', 'categories']
  }
};

export const ALL_NAV_TABS = [
  { id: 'dashboard', label: 'Dashboard', required: true },
  { id: 'transactions', label: 'Transacciones', required: false },
  { id: 'accounts', label: 'Cuentas', required: false },
  { id: 'savings-goals', label: 'Objetivos', required: false },
  { id: 'distribution', label: 'Distribución & %', required: false },
  { id: 'fixed-expenses', label: 'Gastos Fijos', required: false },
  { id: 'installments', label: 'Compras en Cuotas', required: false },
  { id: 'credit-cards', label: 'Tarjetas', required: false },
  { id: 'investments', label: 'Patrimonio & Inversiones', required: false },
  { id: 'cartera', label: 'Cartera', required: false },
  { id: 'categories', label: 'Categorías y Subdiv.', required: false }
];

export const DEFAULT_VIEW_PROFILE = 'pro';

/**
 * Resuelve qué pestañas mostrar a partir del perfil y la lista personalizada
 */
export function resolveVisibleTabs(profile = 'pro', customTabsJson = null) {
  if (profile === 'custom' && customTabsJson) {
    try {
      const parsed = typeof customTabsJson === 'string' ? JSON.parse(customTabsJson) : customTabsJson;
      if (Array.isArray(parsed) && parsed.length > 0) {
        // Garantizar que dashboard y settings siempre estén accesibles
        const set = new Set(parsed);
        set.add('dashboard');
        return Array.from(set);
      }
    } catch {
      // Fallback si el json está corrupto
    }
  }

  const selected = VIEW_PROFILES[profile] || VIEW_PROFILES.pro;
  return selected.tabs;
}
