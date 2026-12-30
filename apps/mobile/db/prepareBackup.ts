import type { SQLiteDatabase } from "expo-sqlite";
import { initDatabase } from "../database";

/**
 * Checks that an opened file is a healthy Kounta backup and updates it to this
 * version. Throws if it can't be used. Run it on a copy, never on the live database.
 */
export async function prepareBackup(db: SQLiteDatabase): Promise<void> {
	if (!(await isKountaDatabase(db))) {
		throw new Error("This file isn't a Kounta backup. Your data has not been changed.");
	}
	const health = await db.getFirstAsync<{ integrity_check: string }>("PRAGMA integrity_check");
	if (health?.integrity_check !== "ok") {
		throw new Error("This backup file is damaged. Your data has not been changed.");
	}
	await initDatabase(db);
}

async function isKountaDatabase(db: SQLiteDatabase): Promise<boolean> {
	try {
		const found = await db.getFirstAsync<{ n: number }>(
			`SELECT COUNT(*) AS n FROM sqlite_master
			 WHERE type = 'table' AND name IN ('accounts', 'categories', 'transactions', 'transaction_types')`
		);
		return found?.n === 4;
	} catch {
		// SQLite refuses to read a file that isn't a database at all.
		return false;
	}
}
