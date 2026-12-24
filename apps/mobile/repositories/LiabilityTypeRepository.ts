import { SQLiteDatabase } from "expo-sqlite";
import { LiabilityType } from "../types";
import { emitEvent, EVENTS } from "../utils/events";
import { isUnpaidExpenseType } from "../constants/defaultTypes";

export const LiabilityTypeRepository = {
	async getAll(db: SQLiteDatabase): Promise<LiabilityType[]> {
		return await db.getAllAsync<LiabilityType>(
			"SELECT * FROM liability_types ORDER BY id ASC"
		);
	},

	async getById(db: SQLiteDatabase, id: number): Promise<LiabilityType | null> {
		return await db.getFirstAsync<LiabilityType>(
			"SELECT * FROM liability_types WHERE id = ?",
			[id]
		);
	},

	async create(db: SQLiteDatabase, name: string): Promise<void> {
		await db.runAsync("INSERT INTO liability_types (name) VALUES (?)", [name]);
		emitEvent(EVENTS.DATA_CHANGED);
	},

	async update(db: SQLiteDatabase, id: number, name: string): Promise<void> {
		// The name is how the app knows which type records a missed payment, so one must keep it.
		const unpaid = (await this.getAll(db)).filter((t) => isUnpaidExpenseType(t.name));
		if (unpaid.length === 1 && unpaid[0].id === id && !isUnpaidExpenseType(name)) {
			throw new Error('Start this name with "Unpaid", e.g. "Unpaid bills". Kounta uses it to record payments you missed.');
		}
		await db.runAsync("UPDATE liability_types SET name = ? WHERE id = ?", [
			name,
			id,
		]);
		emitEvent(EVENTS.DATA_CHANGED);
	},
};
