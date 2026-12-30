import { useSQLiteContext } from "expo-sqlite";
import React from "react";
import {
	DEFAULT_ACCOUNT_TYPES,
	DEFAULT_ASSET_TYPES,
	DEFAULT_LIABILITY_TYPES,
} from "./constants/defaultTypes";
import {
	DEFAULT_EXPENSE_CATEGORIES,
	DEFAULT_INCOME_CATEGORIES,
} from "./constants/defaultCategories";
import { runMigrations } from "./db/migrations";
import { inTransaction } from "./db/transaction";

// Database initialization and seeding
export async function initDatabase(db: any) {
	// Enable foreign key enforcement (SQLite does not enforce FKs by default)
	await db.execAsync("PRAGMA foreign_keys = ON;");

	await runMigrations(db);

	// All or nothing, so an interrupted first launch can't leave half the defaults behind.
	await inTransaction(db, async () => {
		await seedTypeTables(db);
		await seedCategories(db);
	});
}

// Defaults are for new installs only: editing a default list never changes what an
// existing user has. To give existing users a new row, add a migration.

// Seed type tables on a fresh install. Account, asset and liability types are
// the user's to rename, so they are only seeded while their table is empty.
export async function seedTypeTables(db: any) {
	const defaults: [string, string[]][] = [
		["account_types", DEFAULT_ACCOUNT_TYPES],
		["asset_types", DEFAULT_ASSET_TYPES],
		["liability_types", DEFAULT_LIABILITY_TYPES],
	];
	for (const [table, names] of defaults) {
		const existing = await db.getFirstAsync(`SELECT COUNT(*) AS n FROM ${table}`);
		if (existing?.n) continue;
		for (const name of names) {
			await db.runAsync(`INSERT OR IGNORE INTO ${table} (name) VALUES (?)`, [name]);
		}
	}
	// Transaction Types
	const transactionTypes = ["Income", "Expense", "Transfer"];
	for (const name of transactionTypes) {
		await db.runAsync(
			"INSERT OR IGNORE INTO transaction_types (name) VALUES (?)",
			[name],
		);
	}
}

// Seed categories with default values if empty
export async function seedCategories(db: any) {
	// First, check if categories table is empty
	const existingCategories = await db.getAllAsync(
		"SELECT COUNT(*) as count FROM categories",
	);
	const count = existingCategories[0]?.count || 0;

	if (count === 0) {
		// Get transaction type IDs
		const transactionTypes = await db.getAllAsync(
			"SELECT * FROM transaction_types",
		);
		const incomeType = transactionTypes.find((t: any) => t.name === "Income");
		const expenseType = transactionTypes.find((t: any) => t.name === "Expense");

		if (incomeType && expenseType) {
			const defaultCategories = [
				...DEFAULT_INCOME_CATEGORIES.map((name) => ({
					name,
					transaction_type_id: incomeType.id,
				})),

				...DEFAULT_EXPENSE_CATEGORIES.map((name) => ({
					name,
					transaction_type_id: expenseType.id,
				})),
			];

			for (const category of defaultCategories) {
				await db.runAsync(
					"INSERT INTO categories (name, transaction_type_id, created_at) VALUES (?, ?, ?)",
					[
						category.name,
						category.transaction_type_id,
						new Date().toISOString(),
					],
				);
			}
		}
	}
}

// Hook to get database context (no initialization here)
export function useDatabase() {
	return useSQLiteContext();
}

// Hook to initialize database once at app level
export function useDatabaseInitialization() {
	const db = useSQLiteContext();
	const [isInitialized, setIsInitialized] = React.useState(false);
	const [isInitializing, setIsInitializing] = React.useState(true);
	const [error, setError] = React.useState<string | null>(null);
	const [attempt, setAttempt] = React.useState(0);

	React.useEffect(() => {
		let isMounted = true;

		const initialize = async () => {
			try {
				setIsInitializing(true);
				setError(null);
				await initDatabase(db);

				if (isMounted) {
					setIsInitialized(true);
				}
			} catch (e: any) {
				if (isMounted) {
					setError(e.message || "Failed to initialize database");
				}
			} finally {
				if (isMounted) {
					setIsInitializing(false);
				}
			}
		};

		initialize();

		return () => {
			isMounted = false;
		};
	}, [db, attempt]);

	const retry = React.useCallback(() => setAttempt((n) => n + 1), []);

	return { isInitialized, isInitializing, error, retry };
}

// Known application tables — used as an allowlist in clearDatabase
const APP_TABLES = new Set([
	"account_types",
	"asset_types",
	"liability_types",
	"transaction_types",
	"envelopes",
	"accounts",
	"assets",
	"entities",
	"liabilities",
	"categories",
	"receivables",
	"transactions",
	"tags",
	"transaction_tags",
	"budgets",
	// Retired features; older installs still hold these tables.
	"bills",
	"bills_new",
	"bill_rules",
	"savings_goals",
]);

// Clear database and reset to initial state
export async function clearDatabase(db: any) {
	try {
		const tableNames = await db.getAllAsync(
			"SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';",
		);
		const tables: string[] = tableNames.map((t: any) => t.name);

		// Disable FK enforcement so tables can be dropped in any order
		await db.execAsync("PRAGMA foreign_keys = OFF;");
		try {
			await inTransaction(db, async () => {
				for (const table of tables) {
					if (!APP_TABLES.has(table)) continue; // skip unknown tables
					await db.runAsync(`DROP TABLE IF EXISTS "${table}"`);
				}
				// Nothing left, so every migration has to run again.
				await db.execAsync("PRAGMA user_version = 0;");
			});
		} finally {
			await db.execAsync("PRAGMA foreign_keys = ON;");
		}

		// Re-initialize database
		await initDatabase(db);
	} catch (error) {
		console.log("Clear database error:", error);
		// Let the caller tell the user — a silent failure would look like success.
		throw error;
	}
}
