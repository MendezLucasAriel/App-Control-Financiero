import { db } from '../db.js';

console.log('Iniciando generación de datos simulados realistas (300+ transacciones, 9 meses)...');

// Desactivar foreign keys temporalmente para limpiar y reconstruir con integridad
db.exec('PRAGMA foreign_keys = OFF;');
db.exec('BEGIN TRANSACTION;');

try {
  // Limpiar transacciones, pagos de gastos fijos y cuotas anteriores
  db.exec(`
    DELETE FROM transactions;
    DELETE FROM fixed_expense_payments;
    DELETE FROM fixed_expense_versions;
    DELETE FROM fixed_expenses;
    DELETE FROM installment_payments;
    DELETE FROM installments;
  `);

  // 1. Configurar Gastos Fijos con Versionado Histórico
  const insertFE = db.prepare(`
    INSERT INTO fixed_expenses (id, name, category_id, subdivision_id, due_day, notes, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, '2026-01-01 00:00:00')
  `);
  const insertFEV = db.prepare(`
    INSERT INTO fixed_expense_versions (fixed_expense_id, amount, effective_from, effective_to, created_at)
    VALUES (?, ?, ?, ?, '2026-01-01 00:00:00')
  `);
  const insertFEP = db.prepare(`
    INSERT INTO fixed_expense_payments (fixed_expense_id, month, status, paid_at, transaction_id)
    VALUES (?, ?, ?, ?, ?)
  `);

  // Gasto fijo 1: Alquiler Depto (cat 5 Vivienda, sub 17 Alquiler)
  // Aumentó en Mayo: Ene-Abr: 220.000, May-presente: 275.000
  insertFE.run(1, 'Alquiler Depto', 5, 17, 10, 'Contrato vigente');
  insertFEV.run(1, 220000, '2026-01', '2026-04');
  insertFEV.run(1, 275000, '2026-05', null);

  // Gasto fijo 2: Expensas (cat 5, sub 18)
  // Ene-May: 38.000, Jun-presente: 48.000
  insertFE.run(2, 'Expensas Edificio', 5, 18, 15, 'Administración');
  insertFEV.run(2, 38000, '2026-01', '2026-05');
  insertFEV.run(2, 48000, '2026-06', null);

  // Gasto fijo 3: Internet Fibra Óptica (cat 5, sub 22)
  // Ene-Mar: 16.500, Abr-Jul: 21.000, Ago-presente: 24.500
  insertFE.run(3, 'Internet Fibra Óptica', 5, 22, 12, 'Personal Flow 300Mb');
  insertFEV.run(3, 16500, '2026-01', '2026-03');
  insertFEV.run(3, 21000, '2026-04', '2026-07');
  insertFEV.run(3, 24500, '2026-08', null);

  // Gasto fijo 4: Seguro Auto (cat 7, sub 33)
  insertFE.run(4, 'Seguro Auto', 7, 33, 10, 'ATM Compañía 3eros completo');
  insertFEV.run(4, 32000, '2026-01', '2026-05');
  insertFEV.run(4, 39500, '2026-06', null);

  // Gasto fijo 5: Gimnasio (cat 8, sub 39)
  insertFE.run(5, 'Gimnasio Megatlon', 8, 39, 5, 'Pase Libre');
  insertFEV.run(5, 19000, '2026-01', '2026-06');
  insertFEV.run(5, 24000, '2026-07', null);

  // 2. Configurar Compras en Cuotas (Installments)
  const insertInst = db.prepare(`
    INSERT INTO installments (
      id, description, total_amount, installment_amount, total_installments,
      start_month, end_month, due_day, card_or_entity, category_id, subdivision_id, notes, is_active, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, '2026-01-01 00:00:00')
  `);
  const insertInstP = db.prepare(`
    INSERT INTO installment_payments (
      installment_id, month, installment_number, status, paid_at, transaction_id
    ) VALUES (?, ?, ?, ?, ?, ?)
  `);

  // Plan 1: Smart TV Samsung 55" 4K (6 cuotas de $55.000, Marzo a Agosto) -> Terminado
  insertInst.run(1, 'Smart TV Samsung 55 UHD', 330000, 55000, 6, '2026-03', '2026-08', 10, 'Visa Santander', 9, 43, 'Frávega 6 cuotas fijas');
  for (let i = 1; i <= 6; i++) {
    const mStr = `2026-0${2 + i}`;
    insertInstP.run(1, mStr, i, 'paid', `${mStr}-10 11:00:00`, null);
  }

  // Plan 2: Notebook Lenovo ThinkPad (9 cuotas de $82.000, Mayo 2026 a Enero 2027) -> En curso
  insertInst.run(2, 'Notebook Lenovo ThinkPad', 738000, 82000, 9, '2026-05', '2027-01', 12, 'Mastercard Mercado Pago', 11, 50, 'Equipamiento laboral');
  const plan2PaidMonths = ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];
  for (let i = 1; i <= 9; i++) {
    const monthNum = 4 + i;
    const mStr = monthNum <= 9 ? `2026-0${monthNum}` : monthNum <= 12 ? `2026-${monthNum}` : '2027-01';
    const isPaid = plan2PaidMonths.includes(mStr);
    insertInstP.run(2, mStr, i, isPaid ? 'paid' : 'pending', isPaid ? `${mStr}-12 10:30:00` : null, null);
  }

  // 3. Preparar Insertador de Transacciones
  const insertTx = db.prepare(`
    INSERT INTO transactions (
      type, amount, date, time, category_id, subdivision_id,
      description, payment_method, is_microexpense, fixed_expense_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const months = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];
  let txCounter = 0;

  // Definición de generadores por mes
  for (const m of months) {
    const isCurrentMonth = m === '2026-09';
    const maxDay = isCurrentMonth ? 20 : 28;

    // Helper para fecha en el mes
    const d = (day) => {
      const clampedDay = Math.min(day, maxDay);
      return `${m}-${String(clampedDay).padStart(2, '0')}`;
    };

    // --- INGRESOS ---
    // 1. Sueldo con aumentos realistas a lo largo del año
    let sueldoMonto = 680000;
    if (m >= '2026-04') sueldoMonto = 750000;
    if (m >= '2026-07') sueldoMonto = 830000;
    insertTx.run('ingreso', sueldoMonto, d(2), '09:15', 1, 1, 'Cobro de Sueldo Mensual', 'Banco Santander', 0, null, `${d(2)} 09:15:00`);
    txCounter++;

    // 2. Aguinaldo en Junio (SAC)
    if (m === '2026-06') {
      insertTx.run('ingreso', 415000, d(24), '10:00', 1, 2, 'Cobro 1er Medio Aguinaldo (SAC)', 'Banco Santander', 0, null, `${d(24)} 10:00:00`);
      txCounter++;
    }

    // 3. Clases o Freelance
    if (['2026-01', '2026-03', '2026-04', '2026-06', '2026-08', '2026-09'].includes(m)) {
      insertTx.run('ingreso', 85000, d(14), '18:30', 2, 56, 'Clases particulares de Python y Frontend', 'Mercado Pago', 0, null, `${d(14)} 18:30:00`);
      txCounter++;
    }
    if (['2026-02', '2026-05', '2026-07'].includes(m)) {
      insertTx.run('ingreso', 140000, d(19), '16:45', 2, 5, 'Proyecto Freelance Integración API', 'Transferencia Bancaria', 0, null, `${d(19)} 16:45:00`);
      txCounter++;
    }

    // 4. Rendimientos Billetera (MP/Lemon)
    const rendMonto = Math.round(9500 + Math.random() * 6000);
    insertTx.run('ingreso', rendMonto, d(28), '08:00', 3, 9, 'Rendimientos cuenta remunerada Mercado Pago', 'Mercado Pago', 0, null, `${d(28)} 08:00:00`);
    txCounter++;

    // 5. Reintegro o Cashback ocasional
    if (['2026-02', '2026-04', '2026-07', '2026-09'].includes(m)) {
      insertTx.run('ingreso', 3500, d(11), '14:20', 4, 14, 'Cashback compra combustible y farmacia', 'Mercado Pago', 0, null, `${d(11)} 14:20:00`);
      txCounter++;
    }

    // --- GASTOS FIJOS PAGADOS (Transacciones reflejadas) ---
    // Alquiler
    let alqAmount = m >= '2026-05' ? 275000 : 220000;
    const alqTx = insertTx.run('gasto', alqAmount, d(8), '10:15', 5, 17, 'Pago Alquiler Departamento', 'Transferencia Bancaria', 0, 1, `${d(8)} 10:15:00`);
    insertFEP.run(1, m, 'paid', `${d(8)} 10:15:00`, alqTx.lastInsertRowid);
    txCounter++;

    // Expensas
    let expAmount = m >= '2026-06' ? 48000 : 38000;
    const expTx = insertTx.run('gasto', expAmount, d(14), '11:00', 5, 18, 'Pago Expensas Ordinarias', 'Mercado Pago', 0, 2, `${d(14)} 11:00:00`);
    insertFEP.run(2, m, 'paid', `${d(14)} 11:00:00`, expTx.lastInsertRowid);
    txCounter++;

    // Internet
    let netAmount = m >= '2026-08' ? 24500 : m >= '2026-04' ? 21000 : 16500;
    const netTx = insertTx.run('gasto', netAmount, d(12), '15:30', 5, 22, 'Abono mensual Fibra Óptica', 'Tarjeta de Débito Visa', 0, 3, `${d(12)} 15:30:00`);
    insertFEP.run(3, m, 'paid', `${d(12)} 15:30:00`, netTx.lastInsertRowid);
    txCounter++;

    // Seguro Auto
    let segAmount = m >= '2026-06' ? 39500 : 32000;
    const segTx = insertTx.run('gasto', segAmount, d(10), '09:40', 7, 33, 'Seguro Terceros Completo Automóvil', 'Mercado Pago', 0, 4, `${d(10)} 09:40:00`);
    insertFEP.run(4, m, 'paid', `${d(10)} 09:40:00`, segTx.lastInsertRowid);
    txCounter++;

    // Gimnasio
    let gymAmount = m >= '2026-07' ? 24000 : 19000;
    const gymTx = insertTx.run('gasto', gymAmount, d(5), '17:00', 8, 39, 'Cuota Gimnasio Pase Libre', 'Tarjeta de Crédito Santander', 0, 5, `${d(5)} 17:00:00`);
    insertFEP.run(5, m, 'paid', `${d(5)} 17:00:00`, gymTx.lastInsertRowid);
    txCounter++;

    // Servicios públicos adicionales
    insertTx.run('gasto', Math.round(14000 + Math.random() * 8000), d(16), '14:10', 5, 19, 'Factura Electricidad Edenor', 'Mercado Pago', 0, null, `${d(16)} 14:10:00`);
    txCounter++;

    insertTx.run('gasto', Math.round(5500 + Math.random() * 3000), d(20), '11:20', 5, 20, 'Factura Gas Natural Metrogas', 'Mercado Pago', 0, null, `${d(20)} 11:20:00`);
    txCounter++;

    // --- ALIMENTACIÓN (Supermercado, carnicería, verdulería, delivery) ---
    insertTx.run('gasto', Math.round(48000 + Math.random() * 18000), d(4), '18:40', 6, 24, 'Supermercado Coto compra quincenal', 'Tarjeta de Débito Visa', 0, null, `${d(4)} 18:40:00`);
    txCounter++;

    insertTx.run('gasto', Math.round(42000 + Math.random() * 15000), d(18), '19:15', 6, 24, 'Supermercado Carrefour reposición y limpieza', 'Tarjeta de Débito Visa', 0, null, `${d(18)} 19:15:00`);
    txCounter++;

    insertTx.run('gasto', Math.round(14000 + Math.random() * 6000), d(7), '11:30', 6, 25, 'Carnicería corte vacuno y supremas', 'Mercado Pago', 0, null, `${d(7)} 11:30:00`);
    txCounter++;

    insertTx.run('gasto', Math.round(8500 + Math.random() * 4000), d(13), '10:45', 6, 25, 'Verdulería de barrio frutas y verduras', 'Efectivo', 0, null, `${d(13)} 10:45:00`);
    txCounter++;

    insertTx.run('gasto', Math.round(16000 + Math.random() * 8000), d(9), '21:30', 6, 27, 'Delivery Pizza + Empanadas fin de semana', 'Mercado Pago', 0, null, `${d(9)} 21:30:00`);
    txCounter++;

    insertTx.run('gasto', Math.round(13500 + Math.random() * 5000), d(22), '22:10', 6, 27, 'Delivery Hamburguesas PedidosYa', 'Mercado Pago', 0, null, `${d(22)} 22:10:00`);
    txCounter++;

    insertTx.run('gasto', Math.round(5200 + Math.random() * 2500), d(15), '17:50', 6, 28, 'Almacén leche, huevos y fideos', 'Efectivo', 0, null, `${d(15)} 17:50:00`);
    txCounter++;

    // --- TRANSPORTE ---
    insertTx.run('gasto', Math.round(32000 + Math.random() * 10000), d(6), '08:20', 7, 29, 'Combustible YPF Infinia nafta', 'Mercado Pago', 0, null, `${d(6)} 08:20:00`);
    txCounter++;

    insertTx.run('gasto', Math.round(28000 + Math.random() * 9000), d(21), '19:00', 7, 29, 'Combustible Shell V-Power', 'Tarjeta de Débito Visa', 0, null, `${d(21)} 19:00:00`);
    txCounter++;

    insertTx.run('gasto', 6000, d(3), '08:00', 7, 30, 'Carga Tarjeta SUBE transporte público', 'Mercado Pago', 0, null, `${d(3)} 08:00:00`);
    txCounter++;

    insertTx.run('gasto', 6000, d(17), '08:15', 7, 30, 'Carga Tarjeta SUBE tren y colectivo', 'Mercado Pago', 0, null, `${d(17)} 08:15:00`);
    txCounter++;

    insertTx.run('gasto', Math.round(5500 + Math.random() * 4500), d(11), '23:30', 7, 31, 'Viaje Uber vuelta de evento/salida', 'Mercado Pago', 0, null, `${d(11)} 23:30:00`);
    txCounter++;

    // Taller o mantenimiento puntual
    if (['2026-03', '2026-08'].includes(m)) {
      insertTx.run('gasto', 55000, d(15), '15:00', 7, 32, 'Cambio de aceite, filtros y chequeo general', 'Tarjeta de Crédito Santander', 0, null, `${d(15)} 15:00:00`);
      txCounter++;
    }

    // --- SALUD Y CUIDADO PERSONAL ---
    insertTx.run('gasto', Math.round(8500 + Math.random() * 6000), d(14), '16:20', 8, 35, 'Farmacia Farmacity medicamentos y vitaminas', 'Tarjeta de Débito Visa', 0, null, `${d(14)} 16:20:00`);
    txCounter++;

    insertTx.run('gasto', Math.round(9000 + Math.random() * 3000), d(23), '18:00', 8, 38, 'Corte de pelo y barbería', 'Efectivo', 0, null, `${d(23)} 18:00:00`);
    txCounter++;

    // --- OCIO, STREAMING Y SALIDAS ---
    insertTx.run('gasto', 5800, d(7), '04:00', 9, 41, 'Suscripción mensual Netflix Estándar', 'Tarjeta de Crédito Santander', 0, null, `${d(7)} 04:00:00`);
    txCounter++;

    insertTx.run('gasto', 3200, d(15), '05:30', 9, 41, 'Suscripción mensual Spotify Premium', 'Tarjeta de Crédito Santander', 0, null, `${d(15)} 05:30:00`);
    txCounter++;

    insertTx.run('gasto', Math.round(24000 + Math.random() * 12000), d(12), '22:45', 9, 40, 'Cena restaurante bar fin de semana', 'Tarjeta de Crédito Santander', 0, null, `${d(12)} 22:45:00`);
    txCounter++;

    insertTx.run('gasto', Math.round(18000 + Math.random() * 9000), d(26), '21:00', 9, 40, 'Salida cervecería con amigos', 'Mercado Pago', 0, null, `${d(26)} 21:00:00`);
    txCounter++;

    if (['2026-02', '2026-05', '2026-07'].includes(m)) {
      insertTx.run('gasto', 15000, d(19), '20:00', 9, 42, 'Entradas de cine 2D + combo pochoclos', 'Mercado Pago', 0, null, `${d(19)} 20:00:00`);
      txCounter++;
    }

    // --- EDUCACIÓN Y HOBBIES ---
    if (['2026-02', '2026-04', '2026-08'].includes(m)) {
      insertTx.run('gasto', 22000, d(16), '19:30', 11, 50, 'Curso Udemy Arquitectura y TypeScript', 'Tarjeta de Crédito Santander', 0, null, `${d(16)} 19:30:00`);
      txCounter++;
    }
    if (['2026-03', '2026-07'].includes(m)) {
      insertTx.run('gasto', 14000, d(10), '12:00', 11, 51, 'Compra libros técnicos y cuaderno notas', 'Mercado Pago', 0, null, `${d(10)} 12:00:00`);
      txCounter++;
    }

    // --- FINANZAS E IMPUESTOS ---
    insertTx.run('gasto', 18500, d(20), '11:00', 12, 53, 'Monotributo mensual AFIP/ARCA', 'Mercado Pago', 0, null, `${d(20)} 11:00:00`);
    txCounter++;

    insertTx.run('gasto', 4200, d(27), '09:00', 12, 54, 'Comisión y mantenimiento de cuenta bancaria', 'Banco Santander', 0, null, `${d(27)} 09:00:00`);
    txCounter++;

    // --- GASTOS HORMIGA (Micro-compras de todos los días) ---
    // 1. Café al paso
    insertTx.run('gasto', 2800, d(3), '10:15', 10, 44, 'Café latte para llevar', 'Mercado Pago', 1, null, `${d(3)} 10:15:00`);
    txCounter++;
    insertTx.run('gasto', 3200, d(10), '16:30', 10, 44, 'Café con medialuna al paso', 'Mercado Pago', 1, null, `${d(10)} 16:30:00`);
    txCounter++;
    insertTx.run('gasto', 2900, d(17), '09:50', 10, 44, 'Café cortado Havanna', 'Mercado Pago', 1, null, `${d(17)} 09:50:00`);
    txCounter++;
    insertTx.run('gasto', 3400, d(24), '15:20', 10, 44, 'Capuchino para la oficina', 'Efectivo', 1, null, `${d(24)} 15:20:00`);
    txCounter++;

    // 2. Kiosco / Golosinas / Alfajor
    insertTx.run('gasto', 1600, d(5), '17:15', 10, 45, 'Alfajor Rapanui / Havanna kiosco', 'Efectivo', 1, null, `${d(5)} 17:15:00`);
    txCounter++;
    insertTx.run('gasto', 1900, d(12), '18:40', 10, 45, 'Chocolatín y chicles', 'Mercado Pago', 1, null, `${d(12)} 18:40:00`);
    txCounter++;
    insertTx.run('gasto', 2200, d(21), '14:50', 10, 45, 'Gaseosa chica y galletitas en kiosco', 'Mercado Pago', 1, null, `${d(21)} 14:50:00`);
    txCounter++;

    // 3. Propinas
    insertTx.run('gasto', 1200, d(9), '22:00', 10, 46, 'Propina repartidor delivery', 'Efectivo', 1, null, `${d(9)} 22:00:00`);
    txCounter++;
    insertTx.run('gasto', 1500, d(22), '22:30', 10, 46, 'Propina delivery cena', 'Efectivo', 1, null, `${d(22)} 22:30:00`);
    txCounter++;

    // 4. Antojos y Snacks
    insertTx.run('gasto', 3100, d(8), '19:40', 10, 47, 'Papas fritas y maní para picar', 'Mercado Pago', 1, null, `${d(8)} 19:40:00`);
    txCounter++;
    insertTx.run('gasto', 2600, d(18), '16:00', 10, 47, 'Snack de frutos secos', 'Mercado Pago', 1, null, `${d(18)} 16:00:00`);
    txCounter++;

    // 5. Compras impulsivas menores
    insertTx.run('gasto', 3800, d(14), '13:30', 10, 49, 'Cargador rápido / cable USB de emergencia', 'Mercado Pago', 1, null, `${d(14)} 13:30:00`);
    txCounter++;
    insertTx.run('gasto', 2500, d(25), '19:10', 10, 49, 'Bebida energética y revista', 'Mercado Pago', 1, null, `${d(25)} 19:10:00`);
    txCounter++;
  }

  db.exec('COMMIT;');
  console.log(`¡Éxito! Se insertaron exactamente ${txCounter} transacciones distribuidas coherentemente entre 2026-01 y 2026-09.`);
} catch (err) {
  db.exec('ROLLBACK;');
  console.error('Error generando datos simulados:', err);
} finally {
  db.exec('PRAGMA foreign_keys = ON;');
}
