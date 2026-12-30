import type { SQLiteDatabase } from "expo-sqlite";
import { createBaseline } from "./baseline";
import { inTransaction } from "./transaction";

export interface Migration {
	/** Stored in the database file as PRAGMA user_version, so backups carry it too. */
	version: number;
	up: (db: SQLiteDatabase) => Promise<void>;
}

/**
 * Every change to stored data, oldest first. People update from any release and
 * restore old backups, so a released entry is never edited, reordered or removed;
 * add a new one with the next number. Rules and checklist:
 * docs/adr/adr-001-backward-compatibility.md
 *
 * Numbering starts at 8 because v3.1.0 and v3.2.0 used 1–7 for migrations that
 * were later removed.
 */
export const MIGRATIONS: readonly Migration[] = [{ version: 8, up: createBaseline }];

const versionOf = async (db: SQLiteDatabase) =>
	(await db.getFirstAsync<{ user_version: number }>("PRAGMA user_version"))?.user_version ?? 0;

const brokenLinks = async (db: SQLiteDatabase) => (await db.getAllAsync("PRAGMA foreign_key_check")).length;

/**
 * Brings the database to the latest version. Each migration runs once, in its own
 * SQL transaction; if one fails, the data stays as it was before it and the error
 * reaches the user, who can retry.
 */
export async function runMigrations(
	db: SQLiteDatabase,
	migrations: readonly Migration[] = MIGRATIONS
): Promise<void> {
	const latest = migrations[migrations.length - 1].version;
	const current = await versionOf(db);
	if (current > latest) {
		throw new Error("This data was saved by a newer version of Kounta. Update the app to open it.");
	}
	if (current === latest) return;

	// Rebuilding a table needs this off, and it can't change inside a transaction.
	await db.execAsync("PRAGMA foreign_keys = OFF;");
	try {
		for (const { version, up } of migrations) {
			await inTransaction(db, async () => {
				if ((await versionOf(db)) >= version) return;
				const before = await brokenLinks(db);
				await up(db);
				if ((await brokenLinks(db)) > before) throw new Error(`Update ${version} would break links between records`);
				await db.execAsync(`PRAGMA user_version = ${version};`);
			});
		}
	} finally {
		await db.execAsync("PRAGMA foreign_keys = ON;");
	}
}
