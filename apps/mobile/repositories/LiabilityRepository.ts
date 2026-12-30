import { SQLiteDatabase } from "expo-sqlite";
import { Liability } from "../types";
import { assertCurrencyUnchanged } from "./currencyRules";
import { emitEvent, EVENTS } from "../utils/events";
import { toLocalISODate } from "../utils/date";
import { roundMoney } from "../utils/money";
import { inTransaction } from "../db/transaction";
import { insertTransaction } from "./TransactionRepository";

/** Default name of the seeded Expense category for liability charges. Never looked up by the app. */
export const CHARGES_CATEGORY = "Interest & Charges";

type NewLiability = Omit<Liability, "id" | "current_balance">;

/** Inserts a liability owing nothing; its transactions then build up what is owed. */
async function insertEmpty(db: SQLiteDatabase, liability: NewLiability): Promise<number> {
	const result = await db.runAsync(
		`INSERT INTO liabilities (name, liability_type_id, currency, total_amount, current_balance, created_at, notes, entity_id)
         VALUES (?, ?, ?, 0, 0, ?, ?, ?)`,
		[
			liability.name,
			liability.liability_type_id,
			liability.currency,
			liability.created_at ?? new Date().toISOString(),
			liability.notes ?? null,
			liability.entity_id ?? null,
		]
	);
	return result.lastInsertRowId;
}

export const LiabilityRepository = {
	async getAll(db: SQLiteDatabase): Promise<Liability[]> {
		return await db.getAllAsync<Liability>(
			"SELECT * FROM liabilities ORDER BY created_at DESC"
		);
	},

	async getActive(db: SQLiteDatabase): Promise<Liability[]> {
		return await db.getAllAsync<Liability>(
			"SELECT * FROM liabilities WHERE current_balance > 0 ORDER BY created_at DESC"
		);
	},

	async getById(db: SQLiteDatabase, id: number): Promise<Liability | null> {
		return await db.getFirstAsync<Liability>(
			"SELECT * FROM liabilities WHERE id = ?",
			[id]
		);
	},

	// Paid/total totals for one entity's liabilities, grouped by currency
	async getTotalsByEntityAndCurrency(
		db: SQLiteDatabase,
		entityId: number
	): Promise<{ currency: string; total: number; paid: number }[]> {
		return await db.getAllAsync(
			`SELECT currency, SUM(total_amount) as total, SUM(total_amount - current_balance) as paid
			 FROM liabilities
			 WHERE entity_id = ?
			 GROUP BY currency`,
			[entityId]
		);
	},

	async create(
		db: SQLiteDatabase,
		liability: Omit<Liability, "id">
	): Promise<void> {
		const name: string = liability.name ?? "";
		const liability_type_id: number =
			typeof liability.liability_type_id === "number"
				? liability.liability_type_id
				: 0;
		const currency: string = liability.currency ?? "";
		const total_amount: number =
			typeof liability.total_amount === "number" ? liability.total_amount : 0;
		const current_balance: number =
			typeof liability.current_balance === "number"
				? liability.current_balance
				: total_amount;
		const created_at: string = liability.created_at ?? new Date().toISOString();
		const notes: string | null = liability.notes ?? null;
		const entity_id: number | null =
			typeof liability.entity_id === "number" ? liability.entity_id : null;

		await db.runAsync(
			`INSERT INTO liabilities (name, liability_type_id, currency, total_amount, current_balance, created_at, notes, entity_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
			[
				name,
				liability_type_id,
				currency,
				total_amount,
				current_balance,
				created_at,
				notes,
				entity_id,
			]
		);
		// Notify the app that data has changed so UI can update
		emitEvent(EVENTS.DATA_CHANGED);
	},

	/**
	 * Creates a liability for a loan whose cash reached an account: the liability,
	 * a Transfer of the cash into the account, and (when the total to repay is
	 * higher) the difference as an interest charge — all in one SQL transaction.
	 */
	async createWithLoan(
		db: SQLiteDatabase,
		liability: NewLiability,
		loan: { accountId: number; cashReceived: number; chargeCategoryId?: number | null }
	): Promise<void> {
		const total = liability.total_amount;
		if (loan.cashReceived <= 0 || loan.cashReceived > total) {
			throw new Error("Cash received must be more than 0 and no more than the total to repay");
		}

		const types = await db.getAllAsync<{ id: number; name: string }>(
			"SELECT id, name FROM transaction_types WHERE name IN ('Transfer', 'Expense')"
		);
		const transferTypeId = types.find((t) => t.name === "Transfer")?.id;
		const expenseTypeId = types.find((t) => t.name === "Expense")?.id;
		if (!transferTypeId || !expenseTypeId) {
			throw new Error("Transaction types are missing");
		}

		const interest = roundMoney(total - loan.cashReceived);
		if (interest > 0 && !loan.chargeCategoryId) {
			throw new Error("Choose a category for the amount owed above the cash received");
		}

		const date = toLocalISODate();
		const entity_id = liability.entity_id ?? null;

		await inTransaction(db, async () => {
			const liabilityId = await insertEmpty(db, liability);

			await insertTransaction(db, {
				description: "",
				amount: loan.cashReceived,
				transaction_type_id: transferTypeId,
				date,
				category_id: null,
				liability_id: liabilityId,
				to_account_id: loan.accountId,
			});

			if (interest > 0) {
				await insertTransaction(db, {
					description: `Interest & charges — ${liability.name}`,
					amount: interest,
					transaction_type_id: expenseTypeId,
					date,
					category_id: loan.chargeCategoryId ?? null,
					liability_id: liabilityId,
					entity_id,
				});
			}
		});
		emitEvent(EVENTS.DATA_CHANGED);
	},

	/**
	 * Creates a liability for an expense that fell due and wasn't paid (e.g. missed
	 * rent): the liability, and the expense charged to it on the day it was due —
	 * in one SQL transaction. Paying it later is a Transfer, so it's only spent once.
	 */
	async createWithUnpaidExpense(
		db: SQLiteDatabase,
		liability: NewLiability,
		expense: { categoryId: number; dueDate: string }
	): Promise<void> {
		if (!(liability.total_amount > 0)) throw new Error("Enter an amount greater than zero");
		if (expense.dueDate > toLocalISODate()) {
			throw new Error("It isn't owed until the due date has arrived");
		}
		const expenseType = await db.getFirstAsync<{ id: number }>(
			"SELECT id FROM transaction_types WHERE name = 'Expense'"
		);
		if (!expenseType) throw new Error("Transaction types are missing");

		await inTransaction(db, async () => {
			const liabilityId = await insertEmpty(db, liability);
			await insertTransaction(db, {
				description: liability.name,
				amount: liability.total_amount,
				transaction_type_id: expenseType.id,
				date: expense.dueDate,
				category_id: expense.categoryId,
				liability_id: liabilityId,
				entity_id: liability.entity_id ?? null,
			});
		});
		emitEvent(EVENTS.DATA_CHANGED);
	},

	async update(
		db: SQLiteDatabase,
		id: number,
		updates: Partial<Liability>
	): Promise<void> {
		await assertCurrencyUnchanged(db, "liabilities", id, updates.currency);
		const fields: string[] = [];
		const values: (string | number | null)[] = [];
		for (const [key, value] of Object.entries(updates)) {
			if (key !== "id" && value !== undefined) {
				fields.push(`${key} = ?`);
				values.push(value);
			}
		}
		if (fields.length === 0) return;
		values.push(id);
		await db.runAsync(
			`UPDATE liabilities SET ${fields.join(", ")} WHERE id = ?`,
			values
		);
		// Notify the app that data has changed so UI can update
		emitEvent(EVENTS.DATA_CHANGED);
	},
};
