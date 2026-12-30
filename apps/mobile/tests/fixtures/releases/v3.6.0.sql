CREATE TABLE account_types (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	name TEXT NOT NULL UNIQUE
);
CREATE TABLE asset_types (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	name TEXT NOT NULL UNIQUE
);
CREATE TABLE liability_types (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	name TEXT NOT NULL UNIQUE
);
CREATE TABLE transaction_types (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	name TEXT NOT NULL UNIQUE
);
CREATE TABLE envelopes (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	name TEXT NOT NULL UNIQUE,
	currency TEXT NOT NULL,
	total_amount REAL NOT NULL DEFAULT 0,
	current_balance REAL NOT NULL DEFAULT 0,
	purpose TEXT,
	created_at TEXT
);
CREATE TABLE accounts (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	name TEXT NOT NULL,
	account_number TEXT,
	account_type_id INTEGER NOT NULL,
	currency TEXT NOT NULL,
	opening_balance REAL NOT NULL,
	current_balance REAL NOT NULL,
	created_at TEXT NOT NULL,
	FOREIGN KEY (account_type_id) REFERENCES account_types(id),
	UNIQUE(name, account_type_id, account_number)
);
CREATE TABLE assets (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	name TEXT NOT NULL,
	asset_type_id INTEGER NOT NULL,
	currency TEXT NOT NULL,
	initial_cost REAL NOT NULL DEFAULT 0,
	contributions REAL NOT NULL DEFAULT 0,
	reinvestments REAL NOT NULL DEFAULT 0,
	withdrawals REAL NOT NULL DEFAULT 0,
	current_valuation REAL NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	notes TEXT,
	FOREIGN KEY (asset_type_id) REFERENCES asset_types(id)
);
CREATE TABLE entities (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	name TEXT NOT NULL,
	phone_number TEXT,
	is_individual INTEGER NOT NULL DEFAULT 1,
	id_number TEXT,
	metadata TEXT,
	created_at TEXT NOT NULL
);
CREATE TABLE liabilities (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	name TEXT NOT NULL,
	liability_type_id INTEGER NOT NULL,
	entity_id INTEGER,
	currency TEXT NOT NULL,
	total_amount REAL NOT NULL,
	current_balance REAL NOT NULL,
	created_at TEXT NOT NULL,
	notes TEXT,
	FOREIGN KEY (liability_type_id) REFERENCES liability_types(id),
	FOREIGN KEY (entity_id) REFERENCES entities(id)
);
CREATE TABLE categories (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	name TEXT NOT NULL,
	transaction_type_id INTEGER NOT NULL,
	created_at TEXT NOT NULL,
	FOREIGN KEY (transaction_type_id) REFERENCES transaction_types(id),
	UNIQUE(name, transaction_type_id)
);
CREATE TABLE receivables (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	entity_id INTEGER NOT NULL,
	title TEXT NOT NULL,
	type TEXT NOT NULL,
	currency TEXT NOT NULL,
	principal REAL NOT NULL,
	interest_rate REAL NOT NULL DEFAULT 0,
	current_balance REAL NOT NULL,
	status TEXT NOT NULL DEFAULT 'Active',
	requires_outflow INTEGER NOT NULL DEFAULT 0,
	due_date TEXT,
	notes TEXT,
	created_at TEXT NOT NULL,
	FOREIGN KEY (entity_id) REFERENCES entities(id)
);
CREATE TABLE bills (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	name TEXT NOT NULL,
	currency TEXT NOT NULL DEFAULT 'RWF',
	due_date TEXT NOT NULL,
	amount REAL NOT NULL,
	paid_amount REAL NOT NULL DEFAULT 0,
	status TEXT NOT NULL DEFAULT 'Pending',
	transaction_id INTEGER,
	category_id INTEGER,
	paid_at TEXT,
	created_at TEXT NOT NULL,
	FOREIGN KEY (transaction_id) REFERENCES transactions(id),
	FOREIGN KEY (category_id) REFERENCES categories(id)
);
CREATE TABLE transactions (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	description TEXT NOT NULL,
	amount REAL NOT NULL,
	transaction_type_id INTEGER NOT NULL,
	date TEXT NOT NULL,
	category_id INTEGER,
	asset_id INTEGER,
	liability_id INTEGER,
	from_account_id INTEGER,
	to_account_id INTEGER,
	envelope_id INTEGER,
	bill_id INTEGER,
	receivable_id INTEGER,
	entity_id INTEGER,
	FOREIGN KEY (transaction_type_id) REFERENCES transaction_types(id),
	FOREIGN KEY (category_id) REFERENCES categories(id),
	FOREIGN KEY (asset_id) REFERENCES assets(id),
	FOREIGN KEY (liability_id) REFERENCES liabilities(id),
	FOREIGN KEY (from_account_id) REFERENCES accounts(id),
	FOREIGN KEY (to_account_id) REFERENCES accounts(id),
	FOREIGN KEY (envelope_id) REFERENCES envelopes(id),
	FOREIGN KEY (bill_id) REFERENCES bills(id),
	FOREIGN KEY (receivable_id) REFERENCES receivables(id),
	FOREIGN KEY (entity_id) REFERENCES entities(id)
);
CREATE TABLE tags (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	name TEXT NOT NULL UNIQUE COLLATE NOCASE,
	created_at TEXT NOT NULL
);
CREATE TABLE transaction_tags (
	transaction_id INTEGER NOT NULL,
	tag_id INTEGER NOT NULL,
	PRIMARY KEY (transaction_id, tag_id),
	FOREIGN KEY (transaction_id) REFERENCES transactions(id),
	FOREIGN KEY (tag_id) REFERENCES tags(id)
);
CREATE INDEX idx_transaction_tags_tag ON transaction_tags (tag_id);
CREATE TABLE budgets (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	category_id INTEGER NOT NULL,
	amount REAL NOT NULL,
	period TEXT NOT NULL,
	created_at TEXT NOT NULL,
	FOREIGN KEY (category_id) REFERENCES categories(id)
);
CREATE TABLE savings_goals (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	name TEXT NOT NULL,
	target_amount REAL NOT NULL,
	current_amount REAL NOT NULL,
	target_date TEXT,
	created_at TEXT NOT NULL
);
INSERT INTO account_types (id, name) VALUES (1, 'Bank Account');
INSERT INTO account_types (id, name) VALUES (2, 'Mobile Money');
INSERT INTO account_types (id, name) VALUES (3, 'Cash');
INSERT INTO account_types (id, name) VALUES (101, 'SACCO');
INSERT INTO asset_types (id, name) VALUES (1, 'Real Estate');
INSERT INTO asset_types (id, name) VALUES (2, 'Vehicle');
INSERT INTO asset_types (id, name) VALUES (3, 'Investments');
INSERT INTO asset_types (id, name) VALUES (4, 'Crypto');
INSERT INTO asset_types (id, name) VALUES (5, 'Business');
INSERT INTO asset_types (id, name) VALUES (6, 'Intangible Assets');
INSERT INTO asset_types (id, name) VALUES (7, 'Valuables');
INSERT INTO asset_types (id, name) VALUES (8, 'Livestock');
INSERT INTO asset_types (id, name) VALUES (9, 'Other');
INSERT INTO asset_types (id, name) VALUES (101, 'Coffee farm');
INSERT INTO liability_types (id, name) VALUES (1, 'Loan');
INSERT INTO liability_types (id, name) VALUES (2, 'Credit Card');
INSERT INTO liability_types (id, name) VALUES (3, 'Held for Others');
INSERT INTO liability_types (id, name) VALUES (101, 'Ikimina');
INSERT INTO transaction_types (id, name) VALUES (1, 'Income');
INSERT INTO transaction_types (id, name) VALUES (2, 'Expense');
INSERT INTO transaction_types (id, name) VALUES (3, 'Transfer');
INSERT INTO envelopes (id, name, currency, total_amount, current_balance, purpose, created_at) VALUES (1, 'Emergency', 'RWF', 20000, 15000, 'Just in case', '2026-01-05T08:00:00.000Z');
INSERT INTO accounts (id, name, account_number, account_type_id, currency, opening_balance, current_balance, created_at) VALUES (1, 'Main', '0001 2345', 1, 'RWF', 100000, 157000, '2026-01-05T08:00:00.000Z');
INSERT INTO accounts (id, name, account_number, account_type_id, currency, opening_balance, current_balance, created_at) VALUES (2, 'Dollars', NULL, 101, 'USD', 10.1, 30.3, '2026-01-05T08:00:00.000Z');
INSERT INTO assets (id, name, asset_type_id, currency, initial_cost, contributions, reinvestments, withdrawals, current_valuation, created_at, notes) VALUES (1, 'Shares', 101, 'RWF', 20000, 0, 0, 0, 26000, '2026-01-05T08:00:00.000Z', NULL);
INSERT INTO entities (id, name, phone_number, is_individual, id_number, metadata, created_at) VALUES (1, 'Eric''s Shop', '0780000000', 0, NULL, NULL, '2026-01-05T08:00:00.000Z');
INSERT INTO liabilities (id, name, liability_type_id, entity_id, currency, total_amount, current_balance, created_at, notes) VALUES (1, 'Bank loan', 101, 1, 'RWF', 50000, 42000, '2026-01-05T08:00:00.000Z', '12 months');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (1, 'Salary & Wages', 1, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (2, 'Business Revenue', 1, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (3, 'Freelance & Contracting', 1, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (4, 'Investment Returns', 1, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (5, 'Gifts & Windfalls', 1, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (6, 'Other Income', 1, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (7, 'Food & Groceries', 2, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (8, 'Eating Out', 2, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (9, 'Housing', 2, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (10, 'Utilities', 2, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (11, 'Phone & Internet', 2, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (12, 'Household & Maintenance', 2, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (13, 'Clothing & Footwear', 2, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (14, 'Transportation', 2, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (15, 'Healthcare', 2, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (16, 'Insurance', 2, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (17, 'Education', 2, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (18, 'Personal Care', 2, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (19, 'Leisure & Travel', 2, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (20, 'Interest & Charges', 2, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (21, 'Miscellaneous', 2, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (22, 'Subscriptions', 2, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (23, 'Family Support', 2, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (24, 'Gifts & Donations', 2, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (25, 'Taxes', 2, '2026-01-01T00:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (101, 'Umuganda', 2, '2026-01-05T08:00:00.000Z');
INSERT INTO categories (id, name, transaction_type_id, created_at) VALUES (102, 'Side gig', 1, '2026-01-05T08:00:00.000Z');
INSERT INTO receivables (id, entity_id, title, type, currency, principal, interest_rate, current_balance, status, requires_outflow, due_date, notes, created_at) VALUES (1, 1, 'Lent to Eric', 'Loan', 'RWF', 10000, 0, 10000, 'Active', 1, '2026-06-30', NULL, '2026-01-05T08:00:00.000Z');
INSERT INTO receivables (id, entity_id, title, type, currency, principal, interest_rate, current_balance, status, requires_outflow, due_date, notes, created_at) VALUES (2, 1, 'Old IOU', 'IOU', 'RWF', 7000, 0, 7000, 'Active', 0, NULL, NULL, '2026-01-05T08:00:00.000Z');
INSERT INTO bills (id, name, currency, due_date, amount, paid_amount, status, transaction_id, category_id, paid_at, created_at) VALUES (1, 'Electricity', 'RWF', '2026-01-20', 5000, 5000, 'Paid', NULL, 101, '2026-01-05T08:00:00.000Z', '2026-01-05T08:00:00.000Z');
INSERT INTO transactions (id, description, amount, transaction_type_id, date, category_id, asset_id, liability_id, from_account_id, to_account_id, envelope_id, bill_id, receivable_id, entity_id) VALUES (1, 'Side gig pay', 50000, 1, '2026-01-06', 102, NULL, NULL, NULL, 1, NULL, NULL, NULL, NULL);
INSERT INTO transactions (id, description, amount, transaction_type_id, date, category_id, asset_id, liability_id, from_account_id, to_account_id, envelope_id, bill_id, receivable_id, entity_id) VALUES (2, 'Community work', 5000, 2, '2026-01-09T22:30:00.000Z', 101, NULL, NULL, 1, NULL, 1, 1, NULL, NULL);
INSERT INTO transactions (id, description, amount, transaction_type_id, date, category_id, asset_id, liability_id, from_account_id, to_account_id, envelope_id, bill_id, receivable_id, entity_id) VALUES (3, 'Dollar gift', 20.2, 1, '2026-01-11', 102, NULL, NULL, NULL, 2, NULL, NULL, NULL, 1);
INSERT INTO transactions (id, description, amount, transaction_type_id, date, category_id, asset_id, liability_id, from_account_id, to_account_id, envelope_id, bill_id, receivable_id, entity_id) VALUES (4, 'Main → Shares', 20000, 3, '2026-01-12', NULL, 1, NULL, 1, NULL, NULL, NULL, NULL, NULL);
INSERT INTO transactions (id, description, amount, transaction_type_id, date, category_id, asset_id, liability_id, from_account_id, to_account_id, envelope_id, bill_id, receivable_id, entity_id) VALUES (5, 'Bank loan → Main', 50000, 3, '2026-01-13', NULL, NULL, 1, NULL, 1, NULL, NULL, NULL, NULL);
INSERT INTO transactions (id, description, amount, transaction_type_id, date, category_id, asset_id, liability_id, from_account_id, to_account_id, envelope_id, bill_id, receivable_id, entity_id) VALUES (6, 'Main → Bank loan', 8000, 3, '2026-02-13', NULL, NULL, 1, 1, NULL, NULL, NULL, NULL, NULL);
INSERT INTO transactions (id, description, amount, transaction_type_id, date, category_id, asset_id, liability_id, from_account_id, to_account_id, envelope_id, bill_id, receivable_id, entity_id) VALUES (7, 'Main → Lent to Eric', 10000, 3, '2026-02-14', NULL, NULL, NULL, 1, NULL, NULL, NULL, 1, 1);
INSERT INTO tags (id, name, created_at) VALUES (1, 'online', '2026-01-05T08:00:00.000Z');
INSERT INTO transaction_tags (transaction_id, tag_id) VALUES (1, 1);
INSERT INTO budgets (id, category_id, amount, period, created_at) VALUES (1, 101, 5000, 'Monthly', '2026-01-05T08:00:00.000Z');
INSERT INTO savings_goals (id, name, target_amount, current_amount, target_date, created_at) VALUES (1, 'Laptop', 900000, 100, NULL, '2026-01-05T08:00:00.000Z');
PRAGMA user_version = 0;
