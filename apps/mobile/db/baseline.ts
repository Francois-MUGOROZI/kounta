import type { SQLiteDatabase } from "expo-sqlite";

/**
 * Migration 8: the schema as released in v3.7.1. FROZEN — people have databases
 * built from it, so any later change goes in a new migration (see migrations.ts).
 *
 * It creates everything for a new user, and brings any database from v2.0.0 on
 * (none of which recorded a reliable version) up to the same point by adding only
 * what is missing. Leftovers of retired features, such as the bills tables, stay
 * where they are: the app ignores them and the rows belong to the user.
 */
export async function createBaseline(db: SQLiteDatabase): Promise<void> {
	// Type tables
	await db.execAsync(`
		CREATE TABLE IF NOT EXISTS account_types (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			name TEXT NOT NULL UNIQUE
		);
	`);
	await db.execAsync(`
		CREATE TABLE IF NOT EXISTS asset_types (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			name TEXT NOT NULL UNIQUE
		);
	`);
	await db.execAsync(`
		CREATE TABLE IF NOT EXISTS liability_types (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			name TEXT NOT NULL UNIQUE
		);
	`);
	await db.execAsync(`
		CREATE TABLE IF NOT EXISTS transaction_types (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			name TEXT NOT NULL UNIQUE
		);
	`);

	// Main entity tables

	// Envelopes table
	await db.execAsync(`
		CREATE TABLE IF NOT EXISTS envelopes (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			name TEXT NOT NULL UNIQUE,
			currency TEXT NOT NULL,
			total_amount REAL NOT NULL DEFAULT 0,
			current_balance REAL NOT NULL DEFAULT 0,
			purpose TEXT,
			created_at TEXT
		);
	`);

	await db.execAsync(`
		CREATE TABLE IF NOT EXISTS accounts (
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
	`);
	await db.execAsync(`
		CREATE TABLE IF NOT EXISTS assets (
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
	`);

	// Entities table — must be created before liabilities (FK dependency)
	await db.execAsync(`
		CREATE TABLE IF NOT EXISTS entities (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			name TEXT NOT NULL,
			phone_number TEXT,
			is_individual INTEGER NOT NULL DEFAULT 1,
			id_number TEXT,
			metadata TEXT,
			created_at TEXT NOT NULL
		);
	`);

	await db.execAsync(`
		CREATE TABLE IF NOT EXISTS liabilities (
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
	`);
	await db.execAsync(`
		CREATE TABLE IF NOT EXISTS categories (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			name TEXT NOT NULL,
			transaction_type_id INTEGER NOT NULL,
			created_at TEXT NOT NULL,
			FOREIGN KEY (transaction_type_id) REFERENCES transaction_types(id),
			UNIQUE(name, transaction_type_id)
		);
	`);
	// Receivables table — must be created before transactions (FK dependency)
	await db.execAsync(`
		CREATE TABLE IF NOT EXISTS receivables (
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
	`);

	await db.execAsync(`
		CREATE TABLE IF NOT EXISTS transactions (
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
			receivable_id INTEGER,
			entity_id INTEGER,
			FOREIGN KEY (transaction_type_id) REFERENCES transaction_types(id),
			FOREIGN KEY (category_id) REFERENCES categories(id),
			FOREIGN KEY (asset_id) REFERENCES assets(id),
			FOREIGN KEY (liability_id) REFERENCES liabilities(id),
			FOREIGN KEY (from_account_id) REFERENCES accounts(id),
			FOREIGN KEY (to_account_id) REFERENCES accounts(id),
			FOREIGN KEY (envelope_id) REFERENCES envelopes(id),
			FOREIGN KEY (receivable_id) REFERENCES receivables(id),
			FOREIGN KEY (entity_id) REFERENCES entities(id)
		);
	`);

	// Optional, user-defined labels on any transaction (no defaults are seeded:
	// tags are personal). Names are unique regardless of case.
	await db.execAsync(`
		CREATE TABLE IF NOT EXISTS tags (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			name TEXT NOT NULL UNIQUE COLLATE NOCASE,
			created_at TEXT NOT NULL
		);
	`);
	await db.execAsync(`
		CREATE TABLE IF NOT EXISTS transaction_tags (
			transaction_id INTEGER NOT NULL,
			tag_id INTEGER NOT NULL,
			PRIMARY KEY (transaction_id, tag_id),
			FOREIGN KEY (transaction_id) REFERENCES transactions(id),
			FOREIGN KEY (tag_id) REFERENCES tags(id)
		);
		CREATE INDEX IF NOT EXISTS idx_transaction_tags_tag ON transaction_tags (tag_id);
	`);

	await db.execAsync(`
		CREATE TABLE IF NOT EXISTS budgets (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			category_id INTEGER NOT NULL,
			amount REAL NOT NULL,
			period TEXT NOT NULL,
			created_at TEXT NOT NULL,
			FOREIGN KEY (category_id) REFERENCES categories(id)
		);
	`);

	await addMissingToOlderDatabases(db);
}

async function addMissingToOlderDatabases(db: SQLiteDatabase): Promise<void> {
	// v2.0.0 had no entity on transactions.
	const columns = await db.getAllAsync<{ name: string }>("PRAGMA table_info(transactions)");
	if (!columns.some((c) => c.name === "entity_id")) {
		await db.execAsync("ALTER TABLE transactions ADD COLUMN entity_id INTEGER REFERENCES entities(id)");
	}
	// Recording a missed payment needs this type (since v3.7.0). An empty table is a
	// new install, which gets it with the other defaults.
	await db.execAsync(`
		INSERT INTO liability_types (name)
		SELECT 'Unpaid Expense' WHERE EXISTS (SELECT 1 FROM liability_types)
			AND NOT EXISTS (SELECT 1 FROM liability_types WHERE name LIKE 'unpaid%')
	`);
}
