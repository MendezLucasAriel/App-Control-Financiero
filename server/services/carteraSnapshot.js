// Pure builder for sanitized portfolio snapshots (JSON + Markdown) aligned with
// C6_comite_estrategias_llm.md (`publicPortfolioSnapshot`). No DB access.

const round2 = (n) => (n === null || n === undefined || !Number.isFinite(n) ? null : Math.round(n * 100) / 100);

const CONVICTION_LABELS = {
  tier_1: 'Tier 1 (Alta)',
  tier_2: 'Tier 2 (Media)',
  tier_3: 'Tier 3 (Baja / Especulativa)'
};

const ROLE_LABELS = {
  risk: 'Riesgo',
  defense: 'Defensa',
  tactical: 'Táctico',
  discarded: 'Descartado'
};

const ROADMAP_STATUS_LABELS = {
  pending: 'Pendiente',
  in_progress: 'En curso',
  done: 'Completado'
};

const pctNum = (fraction) => (fraction === null || fraction === undefined || !Number.isFinite(fraction) ? null : round2(fraction * 100));

function computeWeightedAvg(rows, getter) {
  let weightedSum = 0;
  let weightTotal = 0;
  for (const r of rows) {
    const w = r.weight;
    const val = getter(r);
    if (w !== null && w !== undefined && w > 0 && val !== null && val !== undefined && Number.isFinite(val)) {
      weightedSum += w * val;
      weightTotal += w;
    }
  }
  return weightTotal > 0 ? round2(weightedSum / weightTotal) : null;
}

function fmtPct(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v.toFixed(2)}%`;
}

function fmtSignedPct(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
}

function fmtMoneyVal(v, base) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const sign = v < 0 ? '-' : '';
  const abs = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${sign}${base} ${abs}`;
}

function escMd(text) {
  if (text === null || text === undefined) return '—';
  const s = String(text).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
  return s || '—';
}

// Builds the structured portfolio snapshot.
// When includeAmounts is false (default Private Mode), NEVER includes monetary amounts,
// quantities, account/broker names, or third-party custody data.
export function buildPublicPortfolioSnapshot({
  portfolio,
  strategyOverview = null,
  profile = null,
  watchlists = [],
  playbook = null,
  includeAmounts = false,
  asOfDate = null
} = {}) {
  const base = portfolio?.summary?.base || strategyOverview?.totals?.base || 'USD';
  const rows = portfolio?.rows || [];
  const generatedAt = asOfDate || new Date().toISOString().slice(0, 10);
  const mode = includeAmounts ? 'full' : 'private';

  // Strategy profile & target allocations
  const blocks = strategyOverview?.blocks || [];
  const targetAllocationsByCategory = {};
  for (const b of blocks) {
    if (b.role_group === 'discarded') continue;
    targetAllocationsByCategory[b.name] = {
      min_pct: round2(b.min_pct),
      target_pct: round2(b.target_pct),
      max_pct: round2(b.max_pct)
    };
  }
  const cashRow = strategyOverview?.cash_row || null;
  if (profile && (profile.cash_min_pct > 0 || profile.cash_max_pct > 0)) {
    targetAllocationsByCategory['Efectivo / Liquidez'] = {
      min_pct: round2(profile.cash_min_pct),
      target_pct: round2((profile.cash_min_pct + profile.cash_max_pct) / 2),
      max_pct: round2(profile.cash_max_pct)
    };
  }

  const strategyProfile = profile ? {
    name: profile.name,
    band_margin_pct: round2(profile.band_margin_pct),
    max_single_asset_block_pct: round2(profile.max_single_asset_block_pct),
    max_single_asset_portfolio_pct: round2(profile.max_single_asset_portfolio_pct),
    target_cash_range_pct: [round2(profile.cash_min_pct) ?? 0, round2(profile.cash_max_pct) ?? 0],
    target_allocations_by_category: targetAllocationsByCategory
  } : null;

  // Sector weights map
  const sectorRows = strategyOverview?.concentrations?.sectors?.rows || [];
  const sectorWeightsPct = {};
  const directSectorWeightsPct = {};
  for (const s of sectorRows) {
    sectorWeightsPct[s.sector] = round2(s.estimated_total_pct);
    directSectorWeightsPct[s.sector] = round2(s.direct_pct);
  }

  // Weighted fundamental metrics across own holdings
  const weightedAvgRoicPct = computeWeightedAvg(rows, (r) => {
    const roic = r.fundamentals?.roic;
    return roic !== null && roic !== undefined ? roic * 100 : null;
  });
  const weightedAvgPeForward = computeWeightedAvg(rows, (r) => r.fundamentals?.pe_forward ?? null);

  const cashWeightPct = cashRow?.actual_pct !== undefined
    ? round2(cashRow.actual_pct)
    : pctNum(portfolio?.summary?.cash_weight);
  const freeCashWeightPct = cashRow?.free_pct !== undefined ? round2(cashRow.free_pct) : cashWeightPct;
  const reservedCashWeightPct = cashRow?.reserved_pct !== undefined ? round2(cashRow.reserved_pct) : 0;

  const portfolioMetrics = {
    positions_count: rows.length,
    cash_weight_pct: cashWeightPct,
    free_cash_weight_pct: freeCashWeightPct,
    reserved_cash_weight_pct: reservedCashWeightPct,
    weighted_avg_roic_pct: weightedAvgRoicPct,
    weighted_avg_pe_forward: weightedAvgPeForward,
    sector_weights_pct: sectorWeightsPct,
    direct_sector_weights_pct: directSectorWeightsPct
  };

  if (includeAmounts) {
    portfolioMetrics.total_value_base = round2(portfolio?.summary?.total_value);
    portfolioMetrics.positions_value_base = round2(portfolio?.summary?.positions_value);
    portfolioMetrics.cost_base = round2(portfolio?.summary?.cost);
    portfolioMetrics.cash_base = round2(portfolio?.summary?.cash_base);
    portfolioMetrics.unrealized_pnl_base = round2(portfolio?.summary?.unrealized_pnl);
    portfolioMetrics.unrealized_return_pct = pctNum(portfolio?.summary?.unrealized_return);
  }

  // Strategy blocks (sanitized in private mode)
  const strategyBlocks = blocks.map((b) => {
    const entry = {
      name: b.name,
      role_group: b.role_group,
      actual_pct: round2(b.actual_pct),
      min_pct: round2(b.min_pct),
      target_pct: round2(b.target_pct),
      max_pct: round2(b.max_pct),
      status: b.status?.code || null,
      status_label: b.status?.label || null,
      exit_rule: b.exit_rule || null,
      sub_blocks: (b.sub_blocks || []).map((sb) => {
        const sub = {
          name: sb.name,
          internal_pct: round2(sb.internal_pct),
          portfolio_pct: round2(sb.portfolio_pct),
          min_pct: round2(sb.min_pct),
          target_pct: round2(sb.target_pct),
          max_pct: round2(sb.max_pct),
          status: sb.status?.code || null,
          status_label: sb.status?.label || null
        };
        if (includeAmounts) sub.value_base = round2(sb.value_base);
        return sub;
      })
    };
    if (includeAmounts) {
      entry.value_base = round2(b.value_base);
      entry.delta_to_target_base = round2(b.delta_to_target_base);
    }
    return entry;
  });

  if (strategyOverview?.unclassified && (strategyOverview.unclassified.actual_pct > 0 || (strategyOverview.unclassified.assets || []).length > 0)) {
    const u = strategyOverview.unclassified;
    const uEntry = {
      name: 'Sin clasificar',
      role_group: 'unclassified',
      actual_pct: round2(u.actual_pct),
      min_pct: 0,
      target_pct: 0,
      max_pct: 0,
      status: 'UNCLASSIFIED',
      status_label: 'Sin clasificar',
      exit_rule: null,
      sub_blocks: []
    };
    if (includeAmounts) uEntry.value_base = round2(u.value_base);
    strategyBlocks.push(uEntry);
  }

  // Concentrations (never include value_base in private mode)
  const singleAssetAlerts = (strategyOverview?.concentrations?.single_asset?.alerts || []).map((a) => ({
    ticker: a.ticker,
    name: a.name,
    block_name: a.block_name,
    weight_block_pct: round2(a.weight_block_pct),
    weight_portfolio_pct: round2(a.weight_portfolio_pct),
    exceeds_block_cap: Boolean(a.exceeds_block_cap),
    exceeds_portfolio_cap: Boolean(a.exceeds_portfolio_cap)
  }));

  const etfsMissingLookthrough = (strategyOverview?.concentrations?.sectors?.etfs_missing_lookthrough || []).map((e) => ({
    ticker: e.ticker,
    name: e.name,
    weight_portfolio_pct: round2(e.weight_portfolio_pct)
  }));

  // Own current holdings (never includes third_party)
  const heldAssetIds = new Set(rows.map((r) => r.asset_id));
  const currentHoldings = rows.map((r) => {
    const f = r.fundamentals || {};
    const llm = r.llm_suggestion || null;
    const dcf = f.dcf || null;
    const catName = r.category?.name || 'Sin clasificar';
    const parentCatName = r.category?.parent?.name || null;

    const holding = {
      ticker: r.ticker,
      name: r.name,
      asset_class: r.asset_class,
      sector: r.sector || null,
      category: parentCatName ? `${parentCatName} / ${catName}` : catName,
      parent_category: parentCatName || (r.category ? catName : null),
      sub_category: parentCatName ? catName : null,
      conviction_tier: r.conviction_tier || null,
      my_call: r.my_call || null,
      exit_rule: r.exit_rule || null,
      weight_total_pct: pctNum(r.weight),
      unrealized_return_pct: pctNum(r.unrealized_return),
      level1_verdict: llm?.final_recommendation || llm?.verdict || null,
      primary_lens: dcf?.primary_lens || null,
      margin_of_safety_base_pct: dcf?.margin_of_safety !== undefined && dcf?.margin_of_safety !== null ? round2(dcf.margin_of_safety * 100) : null,
      margin_of_safety_stressed_pct: llm?.stressed_intrinsic_value && r.price?.price
        ? round2(((llm.stressed_intrinsic_value - r.price.price) / llm.stressed_intrinsic_value) * 100)
        : null,
      roic_pct: f.roic !== null && f.roic !== undefined ? round2(f.roic * 100) : null,
      pe_forward: round2(f.pe_forward)
    };

    if (includeAmounts) {
      holding.quantity = r.quantity;
      holding.avg_price_base = round2(r.avg_price_base);
      holding.cost_base = round2(r.cost_base);
      holding.value_base = round2(r.value_base);
      holding.unrealized_pnl_base = round2(r.unrealized_pnl_base);
    }

    return holding;
  });

  // Watchlist candidates (sanitized, public metrics only)
  const watchlistCandidates = [];
  for (const w of watchlists || []) {
    for (const item of w.items || []) {
      const f = item.fundamentals || {};
      const llm = item.llm_suggestion || null;
      const dcf = f.dcf || null;
      const primaryListing = (item.listings || []).find((l) => l.is_primary === 1) || (item.listings || [])[0] || null;
      watchlistCandidates.push({
        ticker: item.ticker || primaryListing?.ticker || item.name,
        name: item.name,
        watchlist_name: w.name,
        in_portfolio: heldAssetIds.has(item.asset_id ?? item.id),
        conviction_tier: item.conviction_tier || null,
        my_call: item.my_call || null,
        level1_verdict: llm?.final_recommendation || llm?.verdict || null,
        primary_lens: dcf?.primary_lens || null,
        margin_of_safety_base_pct: dcf?.margin_of_safety !== undefined && dcf?.margin_of_safety !== null ? round2(dcf.margin_of_safety * 100) : null,
        roic_pct: f.roic !== null && f.roic !== undefined ? round2(f.roic * 100) : null,
        expectations_gap_pct: dcf?.reverse_dcf?.expectations_gap !== undefined && dcf?.reverse_dcf?.expectations_gap !== null
          ? round2(dcf.reverse_dcf.expectations_gap * 100)
          : null,
        note: item.watchlist_note || item.note || null
      });
    }
  }

  // Playbook
  const cleanPlaybook = playbook ? {
    principles: playbook.principles || '',
    rules: Array.isArray(playbook.rules) ? playbook.rules.map((r) => ({ title: r.title, detail: r.detail || '' })) : [],
    roadmap: Array.isArray(playbook.roadmap) ? playbook.roadmap.map((m) => ({
      title: m.title,
      status: m.status || 'pending',
      target_date: m.target_date || null,
      notes: m.notes || null
    })) : []
  } : null;

  return {
    meta: {
      generated_at: generatedAt,
      mode,
      base,
      exclude_tactical: Boolean(strategyOverview?.totals?.exclude_tactical)
    },
    strategy_profile: strategyProfile,
    portfolio_metrics: portfolioMetrics,
    strategy_blocks: strategyBlocks,
    concentrations: {
      single_asset_alerts: singleAssetAlerts,
      sector_exposure: sectorRows.map((s) => ({
        sector: s.sector,
        direct_pct: round2(s.direct_pct),
        etf_lookthrough_pct: round2(s.etf_lookthrough_pct),
        estimated_total_pct: round2(s.estimated_total_pct)
      })),
      etfs_missing_lookthrough: etfsMissingLookthrough
    },
    current_holdings: currentHoldings,
    watchlist_candidates: watchlistCandidates,
    playbook: cleanPlaybook
  };
}

// Renders a clean Markdown document from a built snapshot.
export function renderSnapshotMarkdown(snapshot) {
  const isFull = snapshot?.meta?.mode === 'full';
  const base = snapshot?.meta?.base || 'USD';
  const lines = [];

  lines.push(`# Snapshot de Cartera · Core-Satellite (${snapshot?.meta?.generated_at || 'Hoy'})`);
  lines.push('');
  lines.push(`- **Modo de exportación:** ${isFull ? `Completo (incluye montos en ${base})` : 'Privado (solo % y ratios, sin montos ni brokers)'}`);
  if (snapshot?.strategy_profile) {
    const sp = snapshot.strategy_profile;
    lines.push(`- **Perfil estratégico:** ${sp.name} (Margen banda: ±${sp.band_margin_pct ?? 0}% · Tope bloque: ${sp.max_single_asset_block_pct ?? '—'}% · Tope cartera: ${sp.max_single_asset_portfolio_pct ?? '—'}%)`);
  }
  if (snapshot?.meta?.exclude_tactical) {
    lines.push('- **Simulación activa:** Excluyendo bloque Táctico del denominador 100%.');
  }
  lines.push('');

  // 1. Resumen ejecutivo
  const m = snapshot?.portfolio_metrics || {};
  lines.push('## 1. Resumen Ejecutivo');
  lines.push('');
  lines.push(`- **Posiciones propias:** ${m.positions_count ?? 0}`);
  lines.push(`- **Liquidez / Cash:** ${fmtPct(m.cash_weight_pct)} (Libre: ${fmtPct(m.free_cash_weight_pct)} · Reservado: ${fmtPct(m.reserved_cash_weight_pct)})`);
  lines.push(`- **ROIC ponderado:** ${fmtPct(m.weighted_avg_roic_pct)}`);
  lines.push(`- **P/E Forward ponderado:** ${m.weighted_avg_pe_forward !== null && m.weighted_avg_pe_forward !== undefined ? `${m.weighted_avg_pe_forward.toFixed(2)}x` : '—'}`);
  if (isFull) {
    lines.push(`- **Patrimonio Cartera (${base}):** ${fmtMoneyVal(m.total_value_base, base)} (Posiciones: ${fmtMoneyVal(m.positions_value_base, base)} · Cash: ${fmtMoneyVal(m.cash_base, base)})`);
    lines.push(`- **Costo Base / PnL No Realizado:** ${fmtMoneyVal(m.cost_base, base)} · ${fmtMoneyVal(m.unrealized_pnl_base, base)} (${fmtSignedPct(m.unrealized_return_pct)})`);
  }
  lines.push('');

  // 2. Tabla Maestra Core-Satellite
  const blocks = snapshot?.strategy_blocks || [];
  if (blocks.length > 0) {
    lines.push('## 2. Distribución Estratégica (Tabla Maestra)');
    lines.push('');
    if (isFull) {
      lines.push(`| Bloque | Rol | Actual % | Banda (Mín–Máx) | Objetivo % | Valuación (${base}) | Estado |`);
      lines.push('| :--- | :--- | :---: | :---: | :---: | :---: | :--- |');
    } else {
      lines.push('| Bloque | Rol | Actual % | Banda (Mín–Máx) | Objetivo % | Estado |');
      lines.push('| :--- | :--- | :---: | :---: | :---: | :--- |');
    }
    for (const b of blocks) {
      const role = ROLE_LABELS[b.role_group] || b.role_group || '—';
      const band = `${b.min_pct ?? 0}% – ${b.max_pct ?? 0}%`;
      if (isFull) {
        lines.push(`| ${escMd(b.name)} | ${role} | ${fmtPct(b.actual_pct)} | ${band} | ${fmtPct(b.target_pct)} | ${fmtMoneyVal(b.value_base, base)} | ${escMd(b.status_label)} |`);
      } else {
        lines.push(`| ${escMd(b.name)} | ${role} | ${fmtPct(b.actual_pct)} | ${band} | ${fmtPct(b.target_pct)} | ${escMd(b.status_label)} |`);
      }
    }
    lines.push('');

    // Sub-distributions (base 100%)
    const withSubs = blocks.filter((b) => Array.isArray(b.sub_blocks) && b.sub_blocks.length > 0);
    for (const parent of withSubs) {
      lines.push(`### Sub-distribución interna: ${parent.name} (Base 100%)`);
      lines.push('');
      lines.push('| Sub-bloque | Interno % | Peso Cartera % | Banda (Mín–Máx) | Estado |');
      lines.push('| :--- | :---: | :---: | :---: | :--- |');
      for (const sb of parent.sub_blocks) {
        lines.push(`| ${escMd(sb.name)} | ${fmtPct(sb.internal_pct)} | ${fmtPct(sb.portfolio_pct)} | ${sb.min_pct ?? 0}% – ${sb.max_pct ?? 0}% | ${escMd(sb.status_label)} |`);
      }
      lines.push('');
    }
  }

  // 3. Concentraciones y Exposición Sectorial
  const alerts = snapshot?.concentrations?.single_asset_alerts || [];
  const sectors = snapshot?.concentrations?.sector_exposure || [];
  const missingEtfs = snapshot?.concentrations?.etfs_missing_lookthrough || [];
  if (alerts.length > 0 || sectors.length > 0) {
    lines.push('## 3. Concentración y Exposición Sectorial');
    lines.push('');
    if (alerts.length > 0) {
      lines.push('### Alertas de Concentración Individual');
      for (const a of alerts) {
        const reasons = [];
        if (a.exceeds_block_cap) reasons.push(`bloque ${fmtPct(a.weight_block_pct)}`);
        if (a.exceeds_portfolio_cap) reasons.push(`cartera ${fmtPct(a.weight_portfolio_pct)}`);
        lines.push(`- **${a.ticker}** (${escMd(a.block_name)}): supera tope (${reasons.join(' · ')})`);
      }
      lines.push('');
    }
    if (sectors.length > 0) {
      lines.push('| Sector | Exposición Directa % | Look-through ETF % | Total Estimado % |');
      lines.push('| :--- | :---: | :---: | :---: |');
      for (const s of sectors) {
        lines.push(`| ${escMd(s.sector)} | ${fmtPct(s.direct_pct)} | ${fmtPct(s.etf_lookthrough_pct)} | ${fmtPct(s.estimated_total_pct)} |`);
      }
      lines.push('');
    }
    if (missingEtfs.length > 0) {
      lines.push(`> *Nota:* ETFs sin look-through sectorial cargado: ${missingEtfs.map((e) => `${e.ticker} (${fmtPct(e.weight_portfolio_pct)})`).join(', ')}.`);
      lines.push('');
    }
  }

  // 4. Posiciones Propias
  const holdings = snapshot?.current_holdings || [];
  lines.push('## 4. Posiciones Propias');
  lines.push('');
  if (holdings.length === 0) {
    lines.push('*Sin posiciones propias abiertas.*');
  } else {
    if (isFull) {
      lines.push(`| Ticker | Bloque | Peso % | Retorno % | Cantidad | PPP (${base}) | Valuación (${base}) | Convicción | Tu Call | Call IA | Regla de Salida |`);
      lines.push('| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- | :---: | :---: | :--- |');
    } else {
      lines.push('| Ticker | Bloque | Peso % | Retorno % | Convicción | Tu Call | Call IA | ROIC % | Regla de Salida |');
      lines.push('| :--- | :--- | :---: | :---: | :--- | :---: | :---: | :---: | :--- |');
    }
    for (const h of holdings) {
      const conv = h.conviction_tier ? (CONVICTION_LABELS[h.conviction_tier] || h.conviction_tier) : '—';
      if (isFull) {
        lines.push(`| **${escMd(h.ticker)}** | ${escMd(h.category)} | ${fmtPct(h.weight_total_pct)} | ${fmtSignedPct(h.unrealized_return_pct)} | ${escMd(h.quantity)} | ${fmtMoneyVal(h.avg_price_base, base)} | ${fmtMoneyVal(h.value_base, base)} | ${conv} | ${escMd(h.my_call)} | ${escMd(h.level1_verdict)} | ${escMd(h.exit_rule)} |`);
      } else {
        lines.push(`| **${escMd(h.ticker)}** | ${escMd(h.category)} | ${fmtPct(h.weight_total_pct)} | ${fmtSignedPct(h.unrealized_return_pct)} | ${conv} | ${escMd(h.my_call)} | ${escMd(h.level1_verdict)} | ${fmtPct(h.roic_pct)} | ${escMd(h.exit_rule)} |`);
      }
    }
  }
  lines.push('');

  // 5. Watchlists
  const candidates = snapshot?.watchlist_candidates || [];
  if (candidates.length > 0) {
    lines.push('## 5. Candidatos en Watchlists');
    lines.push('');
    lines.push('| Ticker | Watchlist | En Cartera | Convicción | Tu Call | Call IA | ROIC % | Nota |');
    lines.push('| :--- | :--- | :---: | :--- | :---: | :---: | :---: | :--- |');
    for (const c of candidates) {
      const conv = c.conviction_tier ? (CONVICTION_LABELS[c.conviction_tier] || c.conviction_tier) : '—';
      lines.push(`| **${escMd(c.ticker)}** | ${escMd(c.watchlist_name)} | ${c.in_portfolio ? 'Sí' : 'No'} | ${conv} | ${escMd(c.my_call)} | ${escMd(c.level1_verdict)} | ${fmtPct(c.roic_pct)} | ${escMd(c.note)} |`);
    }
    lines.push('');
  }

  // 6. Playbook & Hoja de Ruta
  const pb = snapshot?.playbook;
  if (pb && (pb.principles || pb.rules.length > 0 || pb.roadmap.length > 0)) {
    lines.push('## 6. Playbook Estratégico y Hoja de Ruta');
    lines.push('');
    if (pb.principles) {
      lines.push('### Principios Rectores');
      lines.push(pb.principles.trim());
      lines.push('');
    }
    if (pb.rules.length > 0) {
      lines.push('### Reglas Operativas');
      for (const r of pb.rules) {
        lines.push(`- **${escMd(r.title)}:** ${escMd(r.detail)}`);
      }
      lines.push('');
    }
    if (pb.roadmap.length > 0) {
      lines.push('### Hoja de Ruta');
      for (const item of pb.roadmap) {
        const st = ROADMAP_STATUS_LABELS[item.status] || item.status;
        const datePart = item.target_date ? ` (${item.target_date})` : '';
        const notesPart = item.notes ? ` — ${escMd(item.notes)}` : '';
        lines.push(`- [${item.status === 'done' ? 'x' : ' '}] **${escMd(item.title)}** · *${st}*${datePart}${notesPart}`);
      }
      lines.push('');
    }
  }

  return lines.join('\n').trim() + '\n';
}
