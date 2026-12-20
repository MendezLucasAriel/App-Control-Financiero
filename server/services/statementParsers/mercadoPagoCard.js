import { roundMoney } from '../../utils/decimal.js';

const SPANISH_MONTHS = {
  enero: 1, ene: 1,
  febrero: 2, feb: 2,
  marzo: 3, mar: 3,
  abril: 4, abr: 4,
  mayo: 5, may: 5,
  junio: 6, jun: 6,
  julio: 7, jul: 7,
  agosto: 8, ago: 8,
  septiembre: 9, setiembre: 9, sep: 9, set: 9,
  octubre: 10, oct: 10,
  noviembre: 11, nov: 11,
  diciembre: 12, dic: 12
};

function stripAccents(str) {
  return String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function parseSpanishMonth(token) {
  if (!token) return null;
  const clean = stripAccents(token).toLowerCase().replace(/\./g, '').trim();
  return SPANISH_MONTHS[clean] || null;
}

/**
 * Parses Argentine formatted money cell such as:
 *   "$ 31.484,25", "-$ 8.846,20", "US$ 4,99", "-US$ 19,47"
 * @param {string} raw
 * @returns {{ amount: number, currency: 'ARS'|'USD', isNegative: boolean } | null}
 */
export function parseMpMoneyCell(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Ignore parenthetical informational amounts like "(ARS 2299.00)"
  if (/^\(.*\)$/.test(trimmed)) return null;

  const isUsd = /US\$|USD/i.test(trimmed);
  const isArs = !isUsd && /\$/.test(trimmed);
  if (!isUsd && !isArs) return null;

  const isNegative = /^-/.test(trimmed) || /-\s*(?:US\$|\$)/i.test(trimmed);

  // Keep digits, dots and commas
  let numStr = trimmed.replace(/[^0-9.,]/g, '');
  if (!numStr) return null;

  if (numStr.includes(',') && numStr.includes('.')) {
    if (numStr.lastIndexOf(',') > numStr.lastIndexOf('.')) {
      numStr = numStr.replace(/\./g, '').replace(',', '.');
    } else {
      numStr = numStr.replace(/,/g, '');
    }
  } else if (numStr.includes(',')) {
    const parts = numStr.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      numStr = `${parts[0]}.${parts[1]}`;
    } else {
      numStr = numStr.replace(/,/g, '');
    }
  }

  const parsed = Number(numStr);
  if (!Number.isFinite(parsed)) return null;

  const currency = isUsd ? 'USD' : 'ARS';
  return {
    amount: roundMoney(Math.abs(parsed), currency),
    currency,
    isNegative
  };
}

/**
 * Resolves a short Spanish date ("5/jun", "18/oct") to YYYY-MM-DD relative to statement closing year & month.
 */
function resolveShortSpanishDate(dateRaw, closingYear, closingMonth) {
  const match = stripAccents(dateRaw).trim().match(/^(\d{1,2})\/([a-z]{3,4})$/i);
  if (!match) return null;

  const day = Number(match[1]);
  const month = parseSpanishMonth(match[2]);
  if (!month || day < 1 || day > 31) return null;

  // Handle year boundary (e.g. statement closes in Jan/Feb and has Dec consumption or multi-month installment)
  let year = closingYear;
  if (month > closingMonth + 1) {
    year = closingYear - 1;
  }

  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function formatYmd(year, month, day) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function inferStatementYear(explicitYear, fileName, closingMonth) {
  const numExplicit = Number(explicitYear);
  if (Number.isInteger(numExplicit) && numExplicit >= 2000 && numExplicit <= 2100) {
    return numExplicit;
  }

  if (fileName) {
    const fnMatch = String(fileName).match(/(20\d{2})[-_/]?(?:0?[1-9]|1[0-2])?/);
    if (fnMatch) {
      const y = Number(fnMatch[1]);
      if (y >= 2000 && y <= 2100) return y;
    }
  }

  const now = new Date();
  let year = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  if (closingMonth && closingMonth > currentMonth + 2) {
    year -= 1;
  }
  return year;
}

function extractDayMonthText(text) {
  const match = stripAccents(text).match(/(\d{1,2})\s+de\s+([a-z]+)/i);
  if (!match) return null;
  const day = Number(match[1]);
  const month = parseSpanishMonth(match[2]);
  if (!month || day < 1 || day > 31) return null;
  return { day, month };
}

function extractMetadata(doc, options = {}) {
  const page1 = doc.pages[0];
  const page4 = doc.pages.find((p) => p.lines.some((l) => /Ciclo de facturaci[oó]n/i.test(l.text)));

  let periodLabel = '';
  let statementMonth = null;
  let closingDm = null;
  let dueDm = null;

  const consolidado = {
    consumos_ars: null,
    consumos_usd: null,
    taxes_ars: null,
    adjustments_ars: null,
    adjustments_usd: null,
    total_ars: null,
    total_usd: null
  };

  if (page1) {
    for (let i = 0; i < page1.lines.length; i++) {
      const line = page1.lines[i];
      const text = line.text;

      const summaryMatch = text.match(/Este es tu resumen de\s+([a-záéíóú]+)/i);
      if (summaryMatch) {
        periodLabel = summaryMatch[1].trim();
        statementMonth = parseSpanishMonth(periodLabel);
      }

      if (/Fecha de cierre/i.test(text)) {
        const inlineDm = extractDayMonthText(text);
        if (inlineDm) closingDm = inlineDm;
        else if (page1.lines[i + 1]) {
          // Check next lines nearby for date
          for (let j = i + 1; j < Math.min(i + 4, page1.lines.length); j++) {
            const candidate = page1.lines[j].items.find((it) => it.x > 250);
            const dm = candidate ? extractDayMonthText(candidate.text) : null;
            if (dm) {
              closingDm = dm;
              break;
            }
          }
        }
      }

      if (/Fecha de vencimiento/i.test(text)) {
        const inlineDm = extractDayMonthText(text);
        if (inlineDm) dueDm = inlineDm;
        else if (page1.lines[i + 1]) {
          for (let j = i + 1; j < Math.min(i + 4, page1.lines.length); j++) {
            const candidate = page1.lines[j].items.find((it) => it.x > 250);
            const dm = candidate ? extractDayMonthText(candidate.text) : null;
            if (dm) {
              dueDm = dm;
              break;
            }
          }
        }
      }

      // Consolidado table rows
      if (/^Consumos\b/i.test(text)) {
        for (const it of line.items) {
          const parsed = parseMpMoneyCell(it.text);
          if (!parsed) continue;
          if (parsed.currency === 'ARS') consolidado.consumos_ars = parsed.amount;
          if (parsed.currency === 'USD') consolidado.consumos_usd = parsed.amount;
        }
      } else if (/^Impuestos e intereses\b/i.test(text)) {
        for (const it of line.items) {
          const parsed = parseMpMoneyCell(it.text);
          if (parsed && parsed.currency === 'ARS') consolidado.taxes_ars = parsed.amount;
        }
      } else if (/^Ajustes y reembolsos\b/i.test(text)) {
        for (const it of line.items) {
          const parsed = parseMpMoneyCell(it.text);
          if (!parsed) continue;
          const signed = parsed.isNegative ? -parsed.amount : parsed.amount;
          if (parsed.currency === 'ARS') consolidado.adjustments_ars = signed;
          if (parsed.currency === 'USD') consolidado.adjustments_usd = signed;
        }
      } else if (/^Total a pagar\b/i.test(text)) {
        const moneyItems = line.items.map((it) => parseMpMoneyCell(it.text)).filter(Boolean);
        for (const parsed of moneyItems) {
          if (parsed.currency === 'ARS') consolidado.total_ars = parsed.amount;
          if (parsed.currency === 'USD') consolidado.total_usd = parsed.amount;
        }
      }
    }
  }

  // Fallback to page 4 "Ciclo de facturación" if closing/due wasn't parsed from page 1
  if (page4 && (!closingDm || !dueDm)) {
    for (const line of page4.lines) {
      if (/Cierre actual/i.test(line.text) && !closingDm) {
        const item = line.items.find((it) => it.x >= 150 && it.x < 290);
        if (item) closingDm = extractDayMonthText(item.text);
      }
      if (/Vencimiento actual/i.test(line.text) && !dueDm) {
        const item = line.items.find((it) => it.x >= 400);
        if (item) dueDm = extractDayMonthText(item.text);
      }
    }
  }

  const effectiveMonth = closingDm?.month || statementMonth || (new Date().getMonth() + 1);
  const statementYear = inferStatementYear(options.statementYear, options.fileName, effectiveMonth);

  const closingDate = closingDm
    ? formatYmd(statementYear, closingDm.month, closingDm.day)
    : null;

  let dueDate = null;
  if (dueDm) {
    const dueYear = (closingDm && dueDm.month < closingDm.month) ? statementYear + 1 : statementYear;
    dueDate = formatYmd(dueYear, dueDm.month, dueDm.day);
  }

  return {
    periodLabel: periodLabel ? periodLabel.charAt(0).toUpperCase() + periodLabel.slice(1) : '',
    statementMonth: effectiveMonth,
    statementYear,
    closingDate,
    dueDate,
    consolidado
  };
}

function isNoiseLine(text) {
  if (!text) return true;
  if (/^DETALLE DE MOVIMIENTOS$/i.test(text)) return true;
  if (/^Con tarjeta (?:virtual|f[ií]sica|adicional)/i.test(text)) return true;
  if (/^Tarjeta adicional/i.test(text)) return true;
  if (/^Fecha\s+Descripci[oó]n/i.test(text)) return true;
  if (/^Subtotal\b/i.test(text)) return true;
  if (/^Total a pagar\b/i.test(text)) return true;
  if (/^Cotizaci[oó]n:/i.test(text)) return true;
  if (/^\(ARS\s+[\d.,]+\)$/i.test(text)) return true;
  if (/^[¹1]\s*Los impuestos/i.test(text)) return true;
  if (/^1$/.test(text)) return true;
  if (/^No realizaste pagos anticipados/i.test(text)) return true;
  if (/^No ten[eé]s ajustes ni reembolsos/i.test(text)) return true;
  return false;
}

function detectSectionHeader(text) {
  const clean = stripAccents(text).toLowerCase().trim();
  if (/^composicion del saldo del periodo anterior/.test(clean)) return 'previous_balance';
  if (/^consumos$/.test(clean)) return 'consumos';
  if (/^impuestos e intereses$/.test(clean)) return 'taxes';
  if (/^pagos anticipados$/.test(clean)) return 'advance_payments';
  if (/^ajustes y reembolsos$/.test(clean)) return 'adjustments';
  if (/^informacion adicional$/.test(clean)) return 'END';
  return null;
}

function parseInstallmentInfo(rawQuota) {
  if (!rawQuota) return null;
  const match = String(rawQuota).trim().match(/^(\d+)\s+de\s+(\d+)$/i);
  if (!match) return null;
  return {
    current: Number(match[1]),
    total: Number(match[2])
  };
}

export const mercadoPagoCardParser = {
  id: 'mercadopago_card',
  name: 'Tarjeta de Crédito Mercado Pago',
  description: 'Resumen mensual PDF de Tarjeta de Crédito Mercado Pago (ARS y USD, cuotas e impuestos)',
  defaultPaymentMethod: 'Mercado Pago',

  detect(doc) {
    const text = doc?.fullText || '';
    if (!text) return 0;

    let score = 0;
    if (/MercadoLibre S\.R\.L\.|Mercado\s*Pago|MERPAGO\*/i.test(text)) score += 0.4;
    if (/DETALLE DE MOVIMIENTOS/i.test(text) || /Este es tu resumen de/i.test(text)) score += 0.3;
    if (/Composici[oó]n del saldo del periodo anterior/i.test(text) || /Tarjeta de cr[eé]dito/i.test(text)) score += 0.3;
    return Math.min(1, score);
  },

  parse(doc, options = {}) {
    const useClosingDateForInstallments = options.useClosingDateForInstallments !== false;
    const metadata = extractMetadata(doc, options);
    const movements = [];

    let currentSection = null;
    let lastMovementIndices = [];

    for (const page of doc.pages) {
      // Page 1 is summary/consolidado; details start from DETALLE DE MOVIMIENTOS
      const hasDetailsHeader = page.lines.some((l) => /DETALLE DE MOVIMIENTOS/i.test(l.text));
      const hasAdditionalInfo = page.lines.some((l) => /^INFORMACI[OÓ]N ADICIONAL$/i.test(l.text));
      if (!hasDetailsHeader && currentSection === null) continue;
      if (hasAdditionalInfo && !hasDetailsHeader) break;

      for (const line of page.lines) {
        const sec = detectSectionHeader(line.text);
        if (sec === 'END') {
          currentSection = 'END';
          break;
        }
        if (sec) {
          currentSection = sec;
          lastMovementIndices = [];
          continue;
        }

        if (!currentSection || currentSection === 'END') continue;
        if (isNoiseLine(line.text)) continue;

        const firstItem = line.items[0];
        const isDateStart = firstItem && firstItem.x < 75 && /^\d{1,2}\/[a-záéíóú]{3,4}$/i.test(firstItem.text);

        if (isDateStart) {
          const originalDate = resolveShortSpanishDate(
            firstItem.text,
            metadata.statementYear,
            metadata.statementMonth
          );
          if (!originalDate) continue;

          const descParts = [];
          let quotaRaw = '';
          let operationId = null;
          let pesosCell = null;
          let usdCell = null;

          for (const item of line.items.slice(1)) {
            if (item.x >= 75 && item.x < 285) {
              descParts.push(item.text);
            } else if (item.x >= 285 && item.x < 342) {
              quotaRaw = quotaRaw ? `${quotaRaw} ${item.text}` : item.text;
            } else if (item.x >= 342 && item.x < 405) {
              if (/^\d+$/.test(item.text)) operationId = item.text;
              else descParts.push(item.text);
            } else if (item.x >= 405 && item.x < 495) {
              const parsed = parseMpMoneyCell(item.text);
              if (parsed) pesosCell = parsed;
            } else if (item.x >= 495) {
              const parsed = parseMpMoneyCell(item.text);
              if (parsed) usdCell = parsed;
            }
          }

          const baseDescription = descParts.join(' ').replace(/\s+/g, ' ').trim();
          const installment = parseInstallmentInfo(quotaRaw);
          const description = installment
            ? `${baseDescription} (Cuota ${installment.current}/${installment.total})`
            : baseDescription;

          const effectiveDate = (installment && useClosingDateForInstallments && metadata.closingDate)
            ? metadata.closingDate
            : originalDate;

          const moneyCells = [pesosCell, usdCell].filter((c) => c && c.amount > 0);
          lastMovementIndices = [];

          for (const cell of moneyCells) {
            const type = cell.isNegative ? 'ingreso' : 'gasto';
            const selectedByDefault = currentSection !== 'previous_balance' && currentSection !== 'advance_payments';

            movements.push({
              date: effectiveDate,
              original_date: originalDate,
              time: '12:00',
              description,
              amount: cell.amount,
              currency: cell.currency,
              type,
              section: currentSection,
              installment,
              operation_id: operationId,
              selected_by_default: selectedByDefault
            });
            lastMovementIndices.push(movements.length - 1);
          }
        } else if (lastMovementIndices.length > 0) {
          // Handle wrapped multi-line description only if line has text strictly in description column and no amounts
          const hasMoney = line.items.some((it) => parseMpMoneyCell(it.text) !== null);
          const descContinuation = line.items
            .filter((it) => it.x >= 75 && it.x < 285)
            .map((it) => it.text)
            .join(' ')
            .trim();

          if (!hasMoney && descContinuation && line.items.every((it) => it.x >= 75 && it.x < 285)) {
            for (const idx of lastMovementIndices) {
              const mv = movements[idx];
              if (mv.installment) {
                const suffix = ` (Cuota ${mv.installment.current}/${mv.installment.total})`;
                const base = mv.description.endsWith(suffix)
                  ? mv.description.slice(0, -suffix.length)
                  : mv.description;
                mv.description = `${base} ${descContinuation}${suffix}`.replace(/\s+/g, ' ').trim();
              } else {
                mv.description = `${mv.description} ${descContinuation}`.replace(/\s+/g, ' ').trim();
              }
            }
          }
        }
      }

      if (currentSection === 'END') break;
    }

    // Reconcile parsed totals against Consolidado on page 1
    const sumSection = (sec, curr) => roundMoney(
      movements
        .filter((m) => m.section === sec && m.currency === curr)
        .reduce((acc, m) => acc + (m.type === 'ingreso' ? -m.amount : m.amount), 0),
      curr
    );

    const parsedTotals = {
      consumos_ars: sumSection('consumos', 'ARS'),
      consumos_usd: sumSection('consumos', 'USD'),
      taxes_ars: sumSection('taxes', 'ARS'),
      adjustments_ars: sumSection('adjustments', 'ARS'),
      adjustments_usd: sumSection('adjustments', 'USD')
    };
    parsedTotals.total_ars = roundMoney(
      parsedTotals.consumos_ars + parsedTotals.taxes_ars + parsedTotals.adjustments_ars,
      'ARS'
    );
    parsedTotals.total_usd = roundMoney(
      parsedTotals.consumos_usd + parsedTotals.adjustments_usd,
      'USD'
    );

    const c = metadata.consolidado;
    const matchesOrNull = (expected, actual) => expected === null || Math.abs(expected - actual) <= 0.05;
    const reconciled =
      matchesOrNull(c.consumos_ars, parsedTotals.consumos_ars) &&
      matchesOrNull(c.consumos_usd, parsedTotals.consumos_usd) &&
      matchesOrNull(c.taxes_ars, parsedTotals.taxes_ars) &&
      matchesOrNull(c.total_ars, parsedTotals.total_ars) &&
      matchesOrNull(c.total_usd, parsedTotals.total_usd);

    return {
      formatId: this.id,
      formatName: this.name,
      defaultPaymentMethod: this.defaultPaymentMethod,
      statementMetadata: {
        ...metadata,
        parsedTotals,
        reconciled
      },
      movements
    };
  }
};
