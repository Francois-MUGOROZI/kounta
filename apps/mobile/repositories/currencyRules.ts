import type { SQLiteDatabase } from "expo-sqlite";
import type { Transaction } from "../types";

// Kounta never converts money, so an amount only makes sense in one currency.

type MoneyTable = "accounts" | "assets" | "receivables" | "liabilities" | "envelopes";

type MoneyLinks = Pick<
	Transaction,
	"from_account_id" | "to_account_id" | "asset_id" | "receivable_id" | "liability_id" | "envelope_id"
>;

/** Throws unless everything a transaction touches is in the same currency. */
export async function assertSameCurrency(db: SQLiteDatabase, links: MoneyLinks): Promise<void> {
	const linked: [MoneyTable, number | null | undefined][] = [
		["accounts", links.from_account_id],
		["accounts", links.to_account_id],
		["envelopes", links.envelope_id],
		["assets", links.asset_id],
		["receivables", links.receivable_id],
		["liabilities", links.liability_id],
	];
	let first: { name: string; currency: string } | null = null;
	for (const [table, id] of linked) {
		if (!id) continue;
		const row = await db.getFirstAsync<{ name: string; currency: string }>(
			`SELECT ${table === "receivables" ? "title" : "name"} AS name, currency FROM ${table} WHERE id = ?`,
			[id]
		);
		// Missing records are reported by the caller. Early versions could save an empty currency.
		if (!row?.currency) continue;
		if (first && first.currency !== row.currency) {
			throw new Error(
				`${first.name} is in ${first.currency} but ${row.name} is in ${row.currency}. ` +
				"Everything in one transaction must use the same currency."
			);
		}
		first ??= row;
	}
}

/** Throws if an edit would change a record's currency: its amounts would silently mean something else. */
export async function assertCurrencyUnchanged(
	db: SQLiteDatabase,
	table: MoneyTable,
	id: number,
	currency: string | undefined
): Promise<void> {
	if (currency === undefined) return;
	const row = await db.getFirstAsync<{ currency: string }>(`SELECT currency FROM ${table} WHERE id = ?`, [id]);
	if (row && row.currency !== currency) {
		throw new Error(`The currency can't change after creation (it is ${row.currency})`);
	}
}
