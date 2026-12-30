import type { SQLiteDatabase } from "expo-sqlite";
import { TransactionRepository } from "../../repositories/TransactionRepository";
import type { Account, Asset, Envelope, Liability, Receivable, Transaction } from "../../types";
import { freshInstall } from "./database";

const created_at = "2026-01-01T08:00:00.000Z";

/** A new install plus short ways to add records and read balances back. */
export async function createWorld() {
	const db = await freshInstall();
	const insert = async (sql: string, params: (string | number | null)[]) => (await db.runAsync(sql, params)).lastInsertRowId;
	const idOf = async (table: string, name: string) => {
		const row = await db.getFirstAsync<{ id: number }>(`SELECT id FROM ${table} WHERE name = ?`, [name]);
		if (!row) throw new Error(`No ${table} named ${name}`);
		return row.id;
	};
	const types = {
		Income: await idOf("transaction_types", "Income"),
		Expense: await idOf("transaction_types", "Expense"),
		Transfer: await idOf("transaction_types", "Transfer"),
	};
	const get = async <T>(table: string, id: number) => (await db.getFirstAsync<T>(`SELECT * FROM ${table} WHERE id = ?`, [id]))!;

	return {
		db,
		types,
		salary: await idOf("categories", "Salary & Wages"),
		food: await idOf("categories", "Food & Groceries"),
		charges: await idOf("categories", "Interest & Charges"),

		addAccount: (balance = 0, currency = "RWF", name = `Account ${balance} ${currency}`) =>
			insert(
				"INSERT INTO accounts (name, account_type_id, currency, opening_balance, current_balance, created_at) VALUES (?, 1, ?, ?, ?, ?)",
				[name, currency, balance, balance, created_at]
			),
		addEnvelope: (balance: number, currency = "RWF", name = `Envelope ${balance} ${currency}`) =>
			insert("INSERT INTO envelopes (name, currency, total_amount, current_balance, created_at) VALUES (?, ?, ?, ?, ?)", [
				name, currency, balance, balance, created_at,
			]),
		addAsset: (currency = "RWF") =>
			insert("INSERT INTO assets (name, asset_type_id, currency, created_at) VALUES ('Shares', 1, ?, ?)", [currency, created_at]),
		addLiability: (owed: number, currency = "RWF", entityId: number | null = null) =>
			insert(
				"INSERT INTO liabilities (name, liability_type_id, entity_id, currency, total_amount, current_balance, created_at) VALUES ('Bank loan', 1, ?, ?, ?, ?, ?)",
				[entityId, currency, owed, owed, created_at]
			),
		addEntity: (name = "Eric") => insert("INSERT INTO entities (name, created_at) VALUES (?, ?)", [name, created_at]),
		addReceivable: (principal: number, entityId: number, options: { type?: string; status?: string; currency?: string } = {}) => {
			const { type = "Loan", status = "Active", currency = "RWF" } = options;
			const pending = status === "Pending";
			return insert(
				`INSERT INTO receivables (entity_id, title, type, currency, principal, current_balance, status, requires_outflow, created_at)
				 VALUES (?, 'Lent to Eric', ?, ?, ?, ?, ?, ?, ?)`,
				[entityId, type, currency, principal, pending ? 0 : principal, status, pending ? 1 : 0, created_at]
			);
		},

		account: (id: number) => get<Account>("accounts", id),
		envelope: (id: number) => get<Envelope>("envelopes", id),
		asset: (id: number) => get<Asset>("assets", id),
		liability: (id: number) => get<Liability>("liabilities", id),
		receivable: (id: number) => get<Receivable>("receivables", id),

		/** Records a transaction the way the app does. */
		record: (type: keyof typeof types, amount: number, links: Partial<Transaction> = {}, tags?: string[]) =>
			TransactionRepository.create(
				db,
				{ description: "", amount, transaction_type_id: types[type], date: "2026-03-10", category_id: null, ...links },
				tags
			),
		countOf: async (table: string) => (await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))!.n,
	};
}

export type World = Awaited<ReturnType<typeof createWorld>>;

/** Every row of the money tables, to prove a rejected action changed nothing. */
export const moneySnapshot = async (db: SQLiteDatabase) => {
	const tables = ["accounts", "envelopes", "assets", "liabilities", "receivables", "transactions", "tags"];
	return Promise.all(tables.map((table) => db.getAllAsync(`SELECT * FROM ${table} ORDER BY id`)));
};
