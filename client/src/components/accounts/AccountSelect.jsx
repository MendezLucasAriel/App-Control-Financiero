import React, { useEffect, useState } from 'react';
import { fetchAccounts } from '../../services/api';

// Optional account selector. Calls onChange(accountId | '', account | null).
export default function AccountSelect({ value, onChange, className }) {
  const [accounts, setAccounts] = useState([]);

  useEffect(() => {
    fetchAccounts(false).then((res) => {
      if (res.success) setAccounts(res.data || []);
    }).catch(() => {});
  }, []);

  if (accounts.length === 0) return null;

  return (
    <div>
      <label className="block text-xs font-semibold text-slate-300 mb-1">Cuenta (opcional)</label>
      <select
        value={value}
        onChange={(e) => {
          const acc = accounts.find((a) => String(a.id) === e.target.value) || null;
          onChange(e.target.value, acc);
        }}
        className={className}
      >
        <option value="">— Automática según el medio —</option>
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>{a.name}</option>
        ))}
      </select>
    </div>
  );
}
