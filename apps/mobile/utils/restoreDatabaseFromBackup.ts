import * as FileSystem from "expo-file-system";
import { backupDatabaseAsync, openDatabaseAsync, SQLiteDatabase } from "expo-sqlite";
import { prepareBackup } from "../db/prepareBackup";
import { emitEvent, EVENTS } from "./events";

const CANDIDATE = "restore-candidate.db";

/**
 * Replaces everything in `db` with the backup at `fileUri`. The file is checked and
 * updated as a separate copy first, so a wrong, damaged or too-new file throws and
 * the current data stays exactly as it was.
 */
export async function restoreDatabaseFromBackup(db: SQLiteDatabase, fileUri: string): Promise<void> {
	const directory = FileSystem.cacheDirectory!;
	const candidateUri = directory + CANDIDATE;
	await FileSystem.deleteAsync(candidateUri, { idempotent: true });
	await FileSystem.copyAsync({ from: fileUri, to: candidateUri });
	try {
		const candidate = await openDatabaseAsync(CANDIDATE, { useNewConnection: true }, directory.replace(/^file:\/\//, ""));
		try {
			await prepareBackup(candidate);
			// SQLite's own copy, which goes through the open connection instead of
			// overwriting a file that is in use, and applies completely or not at all.
			await backupDatabaseAsync({ sourceDatabase: candidate, destDatabase: db });
		} finally {
			await candidate.closeAsync();
		}
	} finally {
		await FileSystem.deleteAsync(candidateUri, { idempotent: true });
	}
	emitEvent(EVENTS.DATA_CHANGED);
}
