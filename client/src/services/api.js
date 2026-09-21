const API_BASE = '/api';

export async function fetchAnalytics(month) {
  const res = await fetch(`${API_BASE}/analytics/monthly?month=${month}`);
  return res.json();
}

export async function fetchTransactions(filters = {}) {
  const params = new URLSearchParams();
  for (const [key, val] of Object.entries(filters)) {
    if (val !== undefined && val !== null && val !== '') {
      params.append(key, val);
    }
  }
  const res = await fetch(`${API_BASE}/transactions?${params.toString()}`);
  return res.json();
}

export async function createTransaction(data) {
  const res = await fetch(`${API_BASE}/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return res.json();
}

export async function updateTransaction(id, data) {
  const res = await fetch(`${API_BASE}/transactions/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return res.json();
}

export async function deleteTransaction(id) {
  const res = await fetch(`${API_BASE}/transactions/${id}`, {
    method: 'DELETE'
  });
  return res.json();
}

export async function fetchCategories(type) {
  const url = type ? `${API_BASE}/categories?type=${type}` : `${API_BASE}/categories`;
  const res = await fetch(url);
  return res.json();
}

export async function createCategory(data) {
  const res = await fetch(`${API_BASE}/categories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return res.json();
}

export async function deleteCategory(id) {
  const res = await fetch(`${API_BASE}/categories/${id}`, {
    method: 'DELETE'
  });
  return res.json();
}

export async function createSubdivision(data) {
  const res = await fetch(`${API_BASE}/categories/subdivisions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return res.json();
}

export async function deleteSubdivision(id) {
  const res = await fetch(`${API_BASE}/categories/subdivisions/${id}`, {
    method: 'DELETE'
  });
  return res.json();
}

export async function fetchFixedExpenses(month) {
  const res = await fetch(`${API_BASE}/fixed-expenses?month=${month}`);
  return res.json();
}

export async function fetchFixedExpenseHistory(id) {
  const res = await fetch(`${API_BASE}/fixed-expenses/${id}/history`);
  return res.json();
}

export async function createFixedExpense(data) {
  const res = await fetch(`${API_BASE}/fixed-expenses`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return res.json();
}

export async function updateFixedExpenseAmount(id, { new_amount, effective_from }) {
  const res = await fetch(`${API_BASE}/fixed-expenses/${id}/update-amount`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ new_amount, effective_from })
  });
  return res.json();
}

export async function updateFixedExpensePayment(id, data) {
  const res = await fetch(`${API_BASE}/fixed-expenses/${id}/payment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return res.json();
}

export async function deleteFixedExpense(id) {
  const res = await fetch(`${API_BASE}/fixed-expenses/${id}`, {
    method: 'DELETE'
  });
  return res.json();
}

export async function fetchInstallments(month) {
  const res = await fetch(`${API_BASE}/installments?month=${month}`);
  return res.json();
}

export async function fetchInstallmentsSummary(month) {
  const res = await fetch(`${API_BASE}/installments/summary?month=${month}`);
  return res.json();
}

export async function createInstallment(data) {
  const res = await fetch(`${API_BASE}/installments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return res.json();
}

export async function updateInstallmentPayment(id, data) {
  const res = await fetch(`${API_BASE}/installments/${id}/payment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return res.json();
}

export async function deleteInstallment(id) {
  const res = await fetch(`${API_BASE}/installments/${id}`, {
    method: 'DELETE'
  });
  return res.json();
}

export async function uploadReceiptFile(formData) {
  const res = await fetch(`${API_BASE}/ai/parse`, {
    method: 'POST',
    body: formData
  });
  return res.json();
}

export async function uploadReceiptBase64(payload) {
  const res = await fetch(`${API_BASE}/ai/parse-base64`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

export async function fetchSettings() {
  const res = await fetch(`${API_BASE}/settings`);
  return res.json();
}

export async function saveSettings(data) {
  const res = await fetch(`${API_BASE}/settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return res.json();
}

export async function fetchCapitalProjection(params = {}) {
  const searchParams = new URLSearchParams();
  if (params.month) searchParams.append('month', params.month);
  if (params.months_ahead) searchParams.append('months_ahead', params.months_ahead);
  if (params.mode) searchParams.append('mode', params.mode);
  if (params.base_income !== undefined && params.base_income !== null && params.base_income !== '') {
    searchParams.append('base_income', params.base_income);
  }
  if (params.variable_expense !== undefined && params.variable_expense !== null && params.variable_expense !== '') {
    searchParams.append('variable_expense', params.variable_expense);
  }
  if (params.include_salary !== undefined) {
    searchParams.append('include_salary', String(params.include_salary));
  }
  const res = await fetch(`${API_BASE}/analytics/projection?${searchParams.toString()}`);
  return res.json();
}

export async function fetchCategoryDistribution(params = {}) {
  const searchParams = new URLSearchParams();
  if (params.type) searchParams.append('type', params.type);
  if (params.period) searchParams.append('period', params.period);
  if (params.month) searchParams.append('month', params.month);
  if (params.from) searchParams.append('from', params.from);
  if (params.to) searchParams.append('to', params.to);
  const res = await fetch(`${API_BASE}/analytics/distribution?${searchParams.toString()}`);
  return res.json();
}

export async function restoreBackup(backupData) {
  const res = await fetch(`${API_BASE}/settings/restore`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(backupData)
  });
  return res.json();
}

