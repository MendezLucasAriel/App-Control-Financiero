// Helper to format currency
export function formatCurrency(amount, currency = 'ARS', symbol = '$') {
  if (amount === null || amount === undefined || isNaN(amount)) return `${symbol} 0`;
  const formatted = new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  }).format(amount);
  return `${symbol} ${formatted}`;
}

// Format month string '2026-09' to 'Septiembre 2026'
export function formatMonthName(monthStr) {
  if (!monthStr) return '';
  const [year, month] = monthStr.split('-').map(Number);
  const date = new Date(year, month - 1, 15);
  const name = date.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  return name.charAt(0).toUpperCase() + name.slice(1);
}

// Format ISO date 'YYYY-MM-DD' to 'DD/MM/YYYY'
export function formatDate(dateStr) {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return dateStr;
}

// Get list of selectable months (e.g. current year +/- 1 year)
export function getAvailableMonths() {
  const months = [];
  const current = new Date();
  // 6 months in the future, 12 months in the past
  for (let i = 6; i >= -12; i--) {
    const d = new Date(current.getFullYear(), current.getMonth() + i, 1);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    months.push(`${yyyy}-${mm}`);
  }
  return months;
}
