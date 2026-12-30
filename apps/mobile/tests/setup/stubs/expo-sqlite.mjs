// Tests pass a database in directly (see ../database.ts); nothing here should run.
const unavailable = (name) => () => {
	throw new Error(`${name} needs a device`);
};

export const useSQLiteContext = unavailable("useSQLiteContext");
export const openDatabaseAsync = unavailable("openDatabaseAsync");
export const backupDatabaseAsync = unavailable("backupDatabaseAsync");
export const deleteDatabaseAsync = unavailable("deleteDatabaseAsync");
