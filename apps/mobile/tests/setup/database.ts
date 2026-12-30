import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { SQLiteDatabase } from "expo-sqlite";
import { initDatabase } from "../../database";

/** A real SQLite database behind the part of expo-sqlite's async API the app uses. */
export function openDatabase(file = ":memory:"): SQLiteDatabase {
	// expo-sqlite leaves foreign keys off until the app turns them on.
	const sqlite = new DatabaseSync(file, { enableForeignKeyConstraints: false });
	const values = (params: unknown) => (params ?? []) as SQLInputValue[];
	const plain = (row: object) => ({ ...row });
	const db = {
		databasePath: file,
		execAsync: async (sql: string) => sqlite.exec(sql),
		runAsync: async (sql: string, params?: unknown) => {
			const result = sqlite.prepare(sql).run(...values(params));
			return { changes: Number(result.changes), lastInsertRowId: Number(result.lastInsertRowid) };
		},
		getAllAsync: async (sql: string, params?: unknown) => sqlite.prepare(sql).all(...values(params)).map(plain),
		getFirstAsync: async (sql: string, params?: unknown) => {
			const row = sqlite.prepare(sql).get(...values(params));
			return row ? plain(row) : null;
		},
		closeAsync: async () => sqlite.close(),
	};
	return db as unknown as SQLiteDatabase;
}

/** What a new user's phone holds after the first launch. */
export async function freshInstall(): Promise<SQLiteDatabase> {
	const db = openDatabase();
	await initDatabase(db);
	return db;
}
