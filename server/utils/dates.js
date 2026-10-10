// Helper to add N months to 'YYYY-MM'
export function addMonths(monthStr, count) {
  const [year, month] = monthStr.split('-').map(Number);
  const date = new Date(year, month - 1 + count, 1);
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `${yyyy}-${mm}`;
}

// Helper to get difference in months between two 'YYYY-MM' strings
// Returns target - start (e.g. 2026-10 minus 2026-09 is 1)
export function getMonthDifference(startMonth, targetMonth) {
  const [startY, startM] = startMonth.split('-').map(Number);
  const [targetY, targetM] = targetMonth.split('-').map(Number);
  return (targetY - startY) * 12 + (targetM - startM);
}

// Helper to get previous month string 'YYYY-MM'
export function getPreviousMonth(monthStr) {
  return addMonths(monthStr, -1);
}

// Get date string 'YYYY-MM-DD' in Argentine local time (America/Argentina/Buenos_Aires)
export function getLocalDate(dateObj = new Date()) {
  return dateObj.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
}

// Get time string 'HH:MM' in Argentine local time (America/Argentina/Buenos_Aires)
export function getLocalTime(dateObj = new Date()) {
  return dateObj.toLocaleTimeString('es-AR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'America/Argentina/Buenos_Aires'
  });
}

