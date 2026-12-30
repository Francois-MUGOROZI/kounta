import type { SQLiteDatabase } from "expo-sqlite";

// The app has one connection, and SQLite allows one open transaction on it.
const lastWork = new WeakMap<SQLiteDatabase, Promise<unknown>>();

/**
 * Runs `work` as one SQL transaction: everything it wrote is kept, or none of it.
 * Calls on the same database wait for each other. Don't nest them: the inner
 * call would wait forever for the outer one.
 */
export function inTransaction<T>(db: SQLiteDatabase, work: () => Promise<T>): Promise<T> {
	const run = async () => {
		await db.execAsync("BEGIN IMMEDIATE");
		try {
			const result = await work();
			await db.execAsync("COMMIT");
			return result;
		} catch (error) {
			// SQLite may have rolled back already; the first error is the one that matters.
			await db.execAsync("ROLLBACK").catch(() => {});
			throw error;
		}
	};
	const result = (lastWork.get(db) ?? Promise.resolve()).then(run, run);
	lastWork.set(db, result.catch(() => {}));
	return result;
}
