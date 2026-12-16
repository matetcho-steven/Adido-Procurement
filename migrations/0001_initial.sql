PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS requests (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  tracking_hash TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  company_name TEXT,
  phone TEXT NOT NULL,
  whatsapp TEXT,
  email TEXT,
  country TEXT NOT NULL,
  product_name TEXT NOT NULL,
  description TEXT NOT NULL,
  quantity TEXT NOT NULL,
  budget TEXT,
  destination TEXT NOT NULL,
  instructions TEXT,
  status TEXT NOT NULL DEFAULT 'received',
  assigned_to TEXT,
  internal_notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  company_name TEXT NOT NULL,
  country TEXT,
  location TEXT,
  contact_name TEXT,
  phone TEXT,
  email TEXT,
  products TEXT,
  notes TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS quotations (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  request_id TEXT NOT NULL REFERENCES requests(id),
  validity_date TEXT,
  currency TEXT NOT NULL DEFAULT 'GHS',
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS quotation_items (
  id TEXT PRIMARY KEY,
  quotation_id TEXT NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  quantity REAL NOT NULL,
  supplier_cost REAL NOT NULL DEFAULT 0,
  selling_price REAL NOT NULL,
  supplier_id TEXT REFERENCES suppliers(id)
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  quotation_id TEXT NOT NULL REFERENCES quotations(id),
  request_id TEXT NOT NULL REFERENCES requests(id),
  currency TEXT NOT NULL DEFAULT 'GHS',
  total REAL NOT NULL,
  amount_paid REAL NOT NULL DEFAULT 0,
  procurement_status TEXT NOT NULL DEFAULT 'order_confirmed',
  delivery_status TEXT NOT NULL DEFAULT 'not_dispatched',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  amount REAL NOT NULL,
  method TEXT,
  note TEXT,
  received_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_requests_status ON requests(status);
CREATE INDEX IF NOT EXISTS idx_requests_created ON requests(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_quotations_request ON quotations(request_id);
CREATE INDEX IF NOT EXISTS idx_orders_request ON orders(request_id);
