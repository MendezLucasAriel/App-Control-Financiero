import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure data directory exists
const dataDir = path.resolve(__dirname, '../data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

// Ensure uploads directory exists
const uploadsDir = path.resolve(__dirname, '../uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'finanzas.db');
export const db = new DatabaseSync(dbPath);

// Enable foreign keys
db.exec('PRAGMA foreign_keys = ON;');

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('ingreso', 'gasto')),
      icon TEXT DEFAULT 'tag',
      color TEXT DEFAULT '#6366f1',
      is_default INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS subdivisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      is_default INTEGER DEFAULT 0,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS fixed_expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category_id INTEGER,
      subdivision_id INTEGER,
      due_day INTEGER DEFAULT 10,
      notes TEXT,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
      FOREIGN KEY (subdivision_id) REFERENCES subdivisions(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS fixed_expense_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fixed_expense_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      effective_from TEXT NOT NULL, -- Format YYYY-MM
      effective_to TEXT,            -- Format YYYY-MM or NULL if open-ended
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (fixed_expense_id) REFERENCES fixed_expenses(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS fixed_expense_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fixed_expense_id INTEGER NOT NULL,
      month TEXT NOT NULL,          -- Format YYYY-MM
      status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'paid')),
      paid_at TEXT,
      transaction_id INTEGER,
      UNIQUE(fixed_expense_id, month),
      FOREIGN KEY (fixed_expense_id) REFERENCES fixed_expenses(id) ON DELETE CASCADE,
      FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS installments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      description TEXT NOT NULL,
      total_amount REAL NOT NULL,
      installment_amount REAL NOT NULL,
      total_installments INTEGER NOT NULL,
      start_month TEXT NOT NULL,          -- Format YYYY-MM
      end_month TEXT NOT NULL,            -- Format YYYY-MM
      due_day INTEGER DEFAULT 10,
      card_or_entity TEXT DEFAULT 'Tarjeta de Crédito',
      category_id INTEGER,
      subdivision_id INTEGER,
      notes TEXT,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
      FOREIGN KEY (subdivision_id) REFERENCES subdivisions(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS installment_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      installment_id INTEGER NOT NULL,
      month TEXT NOT NULL,                -- Format YYYY-MM
      installment_number INTEGER NOT NULL,
      status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'paid')),
      paid_at TEXT,
      transaction_id INTEGER,
      UNIQUE(installment_id, month),
      FOREIGN KEY (installment_id) REFERENCES installments(id) ON DELETE CASCADE,
      FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL CHECK(type IN ('ingreso', 'gasto')),
      amount REAL NOT NULL,
      date TEXT NOT NULL,           -- Format YYYY-MM-DD
      time TEXT,
      category_id INTEGER,
      subdivision_id INTEGER,
      description TEXT,
      payment_method TEXT DEFAULT 'Mercado Pago',
      is_microexpense INTEGER DEFAULT 0,
      fixed_expense_id INTEGER,
      receipt_url TEXT,
      extracted_data_json TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
      FOREIGN KEY (subdivision_id) REFERENCES subdivisions(id) ON DELETE SET NULL,
      FOREIGN KEY (fixed_expense_id) REFERENCES fixed_expenses(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );
  `);

  seedInitialData();
}

function seedInitialData() {
  const catCountStmt = db.prepare('SELECT COUNT(*) as count FROM categories');
  const countRow = catCountStmt.get();
  if (!countRow || countRow.count === 0) {
    const insertCategory = db.prepare(`
      INSERT INTO categories (name, type, icon, color, is_default)
      VALUES (?, ?, ?, ?, 1)
    `);

  const insertSubdivision = db.prepare(`
    INSERT INTO subdivisions (category_id, name, is_default)
    VALUES (?, ?, 1)
  `);

  // Default Categories & Subdivisions for Ingresos
  const defaultIncomes = [
    {
      name: 'Sueldo / Salario Fijo',
      icon: 'Briefcase',
      color: '#10b981', // green
      subdivisions: ['Sueldo Neto', 'Aguinaldo (SAC)', 'Bono / Incentivo', 'Horas Extras']
    },
    {
      name: 'Ganancia Irregular',
      icon: 'TrendingUp',
      color: '#06b6d4', // cyan
      subdivisions: ['Freelance / Proyectos', 'Comisiones de Venta', 'Changas / Asesorías', 'Ventas Particulares']
    },
    {
      name: 'Inversiones y Rentas',
      icon: 'Landmark',
      color: '#8b5cf6', // purple
      subdivisions: ['Rendimientos Billeteras (MP/Lemon)', 'Plazo Fijo / Intereses', 'Cripto / Acciones', 'Alquiler Cobrado']
    },
    {
      name: 'Otros Ingresos',
      icon: 'Gift',
      color: '#14b8a6', // teal
      subdivisions: ['Regalos / Premios', 'Reintegros / Cashback', 'Préstamos Recibidos', 'Varios']
    }
  ];

  // Default Categories & Subdivisions for Gastos
  const defaultExpenses = [
    {
      name: 'Vivienda y Servicios',
      icon: 'Home',
      color: '#f97316', // orange
      subdivisions: ['Alquiler', 'Expensas', 'Luz / Electricidad', 'Gas', 'Agua', 'Internet / Cable', 'Mantenimiento Hogar']
    },
    {
      name: 'Alimentación',
      icon: 'ShoppingBag',
      color: '#ef4444', // red
      subdivisions: ['Supermercado', 'Carnicería / Verdulería', 'Panadería / Kiosco', 'Delivery / Comida al paso', 'Almacén']
    },
    {
      name: 'Transporte',
      icon: 'Car',
      color: '#3b82f6', // blue
      subdivisions: ['Combustible', 'Transporte Público (SUBE)', 'Taxi / Uber / Cabify', 'Mantenimiento / Taller', 'Seguro Auto/Moto', 'Peajes / Estacionamiento']
    },
    {
      name: 'Salud y Cuidado Personal',
      icon: 'HeartPulse',
      color: '#ec4899', // pink
      subdivisions: ['Farmacia / Medicamentos', 'Prepaga / Obra Social', 'Consultas Médicas', 'Peluquería / Estética', 'Gimnasio']
    },
    {
      name: 'Ocio y Salidas',
      icon: 'Film',
      color: '#a855f7', // purple-pink
      subdivisions: ['Salidas / Restaurantes / Bares', 'Streaming (Netflix, Spotify, etc.)', 'Cine / Teatro / Eventos', 'Juegos / Hobbies']
    },
    {
      name: 'Gastos Hormiga',
      icon: 'Coffee',
      color: '#f59e0b', // amber
      subdivisions: ['Café al paso', 'Kiosco / Golosinas / Alfajor', 'Propinas', 'Antojos y Snacks', 'Cigarrillos', 'Compras impulsivas menores']
    },
    {
      name: 'Educación',
      icon: 'GraduationCap',
      color: '#6366f1', // indigo
      subdivisions: ['Cursos / Capacitaciones', 'Libros / Cuadernos', 'Cuota Instituto / Universidad']
    },
    {
      name: 'Finanzas e Impuestos',
      icon: 'FileText',
      color: '#64748b', // slate
      subdivisions: ['Monotributo / Impuestos', 'Mantenimiento de Cuenta', 'Cuotas de Tarjeta de Crédito']
    }
  ];

  for (const cat of defaultIncomes) {
    const res = insertCategory.run(cat.name, 'ingreso', cat.icon, cat.color);
    const catId = res.lastInsertRowid;
    for (const sub of cat.subdivisions) {
      insertSubdivision.run(catId, sub);
    }
  }

  for (const cat of defaultExpenses) {
    const res = insertCategory.run(cat.name, 'gasto', cat.icon, cat.color);
    const catId = res.lastInsertRowid;
    for (const sub of cat.subdivisions) {
      insertSubdivision.run(catId, sub);
    }
  }
  }

  // Insert default settings
  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  insertSetting.run('currency_symbol', '$');
  insertSetting.run('currency_code', 'ARS');
  insertSetting.run('monthly_budget_target', '0');
  insertSetting.run('ant_expense_threshold', '5000'); // transactions under $5000 can be considered micro-expenses

  // Seed initial sample fixed expenses if none exist
  const feCount = db.prepare('SELECT COUNT(*) as count FROM fixed_expenses').get();
  if (!feCount || feCount.count === 0) {
    const vivCat = db.prepare("SELECT id FROM categories WHERE name = 'Vivienda y Servicios'").get();
    const ocioCat = db.prepare("SELECT id FROM categories WHERE name = 'Ocio y Salidas'").get();
    const alqSub = db.prepare("SELECT id FROM subdivisions WHERE name = 'Alquiler'").get();
    const expSub = db.prepare("SELECT id FROM subdivisions WHERE name = 'Expensas'").get();
    const netSub = db.prepare("SELECT id FROM subdivisions WHERE name = 'Internet / Cable'").get();
    const streamSub = db.prepare("SELECT id FROM subdivisions WHERE name LIKE '%Streaming%'").get();

    const sampleFEs = [
      { name: 'Alquiler Depto', cat: vivCat?.id, sub: alqSub?.id, day: 10, amount: 250000 },
      { name: 'Expensas Edificio', cat: vivCat?.id, sub: expSub?.id, day: 15, amount: 45000 },
      { name: 'Internet Fibra Óptica', cat: vivCat?.id, sub: netSub?.id, day: 12, amount: 18500 },
      { name: 'Spotify / Streaming', cat: ocioCat?.id, sub: streamSub?.id, day: 5, amount: 4500 }
    ];

    const currentMonth = new Date().toISOString().slice(0, 7);
    const insertFE = db.prepare('INSERT INTO fixed_expenses (name, category_id, subdivision_id, due_day) VALUES (?, ?, ?, ?)');
    const insertFEV = db.prepare('INSERT INTO fixed_expense_versions (fixed_expense_id, amount, effective_from, effective_to) VALUES (?, ?, ?, NULL)');

    for (const sfe of sampleFEs) {
      const info = insertFE.run(sfe.name, sfe.cat || null, sfe.sub || null, sfe.day);
      insertFEV.run(info.lastInsertRowid, sfe.amount, currentMonth);
    }
  }

  // Seed a couple of initial sample transactions if empty
  const txCount = db.prepare('SELECT COUNT(*) as count FROM transactions').get();
  if (!txCount || txCount.count === 0) {
    const sueldoCat = db.prepare("SELECT id FROM categories WHERE name LIKE '%Sueldo%'").get();
    const sueldoSub = db.prepare("SELECT id FROM subdivisions WHERE name LIKE '%Sueldo Neto%'").get();
    const irregCat = db.prepare("SELECT id FROM categories WHERE name LIKE '%Ganancia Irregular%'").get();
    const freeSub = db.prepare("SELECT id FROM subdivisions WHERE name LIKE '%Freelance%'").get();
    const hormigaCat = db.prepare("SELECT id FROM categories WHERE name = 'Gastos Hormiga'").get();
    const cafeSub = db.prepare("SELECT id FROM subdivisions WHERE name LIKE '%Café%'").get();
    const kioscoSub = db.prepare("SELECT id FROM subdivisions WHERE name LIKE '%Kiosco%'").get();
    const comidaCat = db.prepare("SELECT id FROM categories WHERE name = 'Alimentación'").get();
    const superSub = db.prepare("SELECT id FROM subdivisions WHERE name = 'Supermercado'").get();

    const today = new Date().toISOString().slice(0, 10);
    const insertTx = db.prepare(`
      INSERT INTO transactions (type, amount, date, time, category_id, subdivision_id, description, payment_method, is_microexpense)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    // Incomes
    insertTx.run('ingreso', 680000, today, '09:00', sueldoCat?.id, sueldoSub?.id, 'Cobro de Sueldo Mensual', 'Banco Santander', 0);
    insertTx.run('ingreso', 95000, today, '14:30', irregCat?.id, freeSub?.id, 'Cobro Proyecto Diseño Freelance', 'Mercado Pago', 0);

    // Variable & Ant expenses
    insertTx.run('gasto', 38200, today, '11:15', comidaCat?.id, superSub?.id, 'Compra semanal Supermercado Coto', 'Mercado Pago', 0);
    insertTx.run('gasto', 2800, today, '10:00', hormigaCat?.id, cafeSub?.id, 'Café latte + medialuna al paso', 'Mercado Pago', 1);
    insertTx.run('gasto', 1500, today, '16:45', hormigaCat?.id, kioscoSub?.id, 'Alfajor y gaseosa en el kiosco', 'Efectivo', 1);
  }

  // Seed sample installment plans if empty
  const instCount = db.prepare('SELECT COUNT(*) as count FROM installments').get();
  if (!instCount || instCount.count === 0) {
    const currentMonth = new Date().toISOString().slice(0, 7);
    const insertInst = db.prepare(`
      INSERT INTO installments (
        description, total_amount, installment_amount, total_installments,
        start_month, end_month, due_day, card_or_entity, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);

    // Plan 1: 6 cuotas de $60.000 = $360.000 (Mes actual a Mes actual + 5)
    const [currY, currM] = currentMonth.split('-').map(Number);
    const endM1Date = new Date(currY, currM - 1 + 5, 1);
    const endM1 = `${endM1Date.getFullYear()}-${String(endM1Date.getMonth() + 1).padStart(2, '0')}`;
    insertInst.run('Smart TV Samsung 55 UHD', 360000, 60000, 6, currentMonth, endM1, 10, 'Visa Santander');

    // Plan 2: 3 cuotas de $40.000 = $120.000
    const endM2Date = new Date(currY, currM - 1 + 2, 1);
    const endM2 = `${endM2Date.getFullYear()}-${String(endM2Date.getMonth() + 1).padStart(2, '0')}`;
    insertInst.run('Zapatillas Running Asics', 120000, 40000, 3, currentMonth, endM2, 15, 'Mastercard Mercado Pago');
  }

  console.log('Database seeded with default categories, subdivisions, sample records, and installments.');
}

// Runs fn inside a SQLite transaction. Rolls back and rethrows on error.
export function withTransaction(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// Idempotent ALTER TABLE ... ADD COLUMN (CREATE TABLE IF NOT EXISTS does not add columns).
export function addColumnIfMissing(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

