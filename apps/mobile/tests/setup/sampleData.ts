import type { SQLiteDatabase } from "expo-sqlite";
import type { Row } from "./dump";

/**
 * Fills a database with one of everything a user can have, using plain SQL so it
 * works on any release's schema: tables and columns that release lacks are skipped.
 * Balances agree with the transactions below. All of it is made up.
 */
export async function insertSampleData(db: SQLiteDatabase): Promise<void> {
	const insert = async (table: string, row: Row) => {
		const columns = (await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`)).map((c) => c.name);
		const used = Object.keys(row).filter((c) => columns.includes(c));
		if (used.length === 0) return;
		await db.runAsync(
			`INSERT INTO ${table} (${used.join(", ")}) VALUES (${used.map(() => "?").join(", ")})`,
			used.map((c) => row[c])
		);
	};
	const typeId = async (name: string) =>
		(await db.getFirstAsync<{ id: number }>("SELECT id FROM transaction_types WHERE name = ?", [name]))!.id;
	const [income, expense, transfer] = [await typeId("Income"), await typeId("Expense"), await typeId("Transfer")];
	const created_at = "2026-01-05T08:00:00.000Z";

	// Things the user named themselves, which an update must never touch.
	await insert("account_types", { id: 101, name: "SACCO" });
	await insert("asset_types", { id: 101, name: "Coffee farm" });
	await insert("liability_types", { id: 101, name: "Ikimina" });
	await insert("categories", { id: 101, name: "Umuganda", transaction_type_id: expense, created_at });
	await insert("categories", { id: 102, name: "Side gig", transaction_type_id: income, created_at });

	await insert("entities", { id: 1, name: "Eric's Shop", phone_number: "0780000000", is_individual: 0, id_number: null, metadata: null, created_at });
	await insert("accounts", { id: 1, name: "Main", account_number: "0001 2345", account_type_id: 1, currency: "RWF", opening_balance: 100000, current_balance: 157000, created_at });
	await insert("accounts", { id: 2, name: "Dollars", account_number: null, account_type_id: 101, currency: "USD", opening_balance: 10.1, current_balance: 30.3, created_at });
	await insert("envelopes", { id: 1, name: "Emergency", currency: "RWF", total_amount: 20000, current_balance: 15000, purpose: "Just in case", created_at });
	await insert("assets", { id: 1, name: "Shares", asset_type_id: 101, currency: "RWF", initial_cost: 20000, contributions: 0, reinvestments: 0, withdrawals: 0, current_valuation: 26000, created_at, notes: null });
	await insert("liabilities", { id: 1, name: "Bank loan", liability_type_id: 101, entity_id: 1, currency: "RWF", total_amount: 50000, current_balance: 42000, created_at, notes: "12 months" });
	await insert("receivables", { id: 1, entity_id: 1, title: "Lent to Eric", type: "Loan", currency: "RWF", principal: 10000, interest_rate: 0, current_balance: 10000, status: "Active", requires_outflow: 1, due_date: "2026-06-30", notes: null, created_at });
	// A type from before v3.2.0 that no longer exists in the app.
	await insert("receivables", { id: 2, entity_id: 1, title: "Old IOU", type: "IOU", currency: "RWF", principal: 7000, interest_rate: 0, current_balance: 7000, status: "Active", requires_outflow: 0, due_date: null, notes: null, created_at });
	await insert("budgets", { id: 1, category_id: 101, amount: 5000, period: "Monthly", created_at });

	// Retired features: the app ignores these, but the rows are still the user's.
	await insert("bills", { id: 1, name: "Electricity", currency: "RWF", due_date: "2026-01-20", amount: 5000, paid_amount: 5000, status: "Paid", transaction_id: null, category_id: 101, paid_at: created_at, created_at });
	await insert("savings_goals", { id: 1, name: "Laptop", target_amount: 900000, current_amount: 100, target_date: null, created_at });

	const transactions: Row[] = [
		{ description: "Side gig pay", amount: 50000, transaction_type_id: income, date: "2026-01-06", category_id: 102, to_account_id: 1 },
		// Older releases stored a full UTC timestamp: this one is the 10th in Kigali.
		{ description: "Community work", amount: 5000, transaction_type_id: expense, date: "2026-01-09T22:30:00.000Z", category_id: 101, from_account_id: 1, envelope_id: 1, bill_id: 1 },
		{ description: "Dollar gift", amount: 20.2, transaction_type_id: income, date: "2026-01-11", category_id: 102, to_account_id: 2, entity_id: 1 },
		{ description: "Main → Shares", amount: 20000, transaction_type_id: transfer, date: "2026-01-12", from_account_id: 1, asset_id: 1 },
		{ description: "Bank loan → Main", amount: 50000, transaction_type_id: transfer, date: "2026-01-13", to_account_id: 1, liability_id: 1 },
		{ description: "Main → Bank loan", amount: 8000, transaction_type_id: transfer, date: "2026-02-13", from_account_id: 1, liability_id: 1 },
		{ description: "Main → Lent to Eric", amount: 10000, transaction_type_id: transfer, date: "2026-02-14", from_account_id: 1, receivable_id: 1, entity_id: 1 },
	];
	for (const [i, row] of transactions.entries()) await insert("transactions", { id: i + 1, ...row });

	await insert("tags", { id: 1, name: "online", created_at });
	await insert("transaction_tags", { transaction_id: 1, tag_id: 1 });
}
