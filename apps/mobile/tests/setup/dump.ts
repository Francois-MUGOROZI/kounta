import type { SQLiteDatabase } from "expo-sqlite";

export type Row = Record<string, string | number | null>;

const quote = (value: string | number | null) =>
	value === null ? "NULL" : typeof value === "number" ? String(value) : `'${value.replace(/'/g, "''")}'`;

export const tableNames = async (db: SQLiteDatabase) =>
	(
		await db.getAllAsync<{ name: string }>(
			"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid"
		)
	).map((t) => t.name);

/** Every row of every table, for comparing a database before and after. */
export async function allRows(db: SQLiteDatabase): Promise<Record<string, Row[]>> {
	const rows: Record<string, Row[]> = {};
	for (const table of await tableNames(db)) {
		rows[table] = await db.getAllAsync<Row>(`SELECT * FROM "${table}" ORDER BY rowid`);
	}
	return rows;
}

/** CREATE statements only, with whitespace evened out. */
export async function dumpSchema(db: SQLiteDatabase): Promise<string> {
	const objects = await db.getAllAsync<{ sql: string }>(
		"SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type DESC, name"
	);
	return objects.map((o) => `${o.sql.replace(/\s+/g, " ").trim()};\n`).join("");
}

/** The whole database as SQL that recreates it. */
export async function dumpDatabase(db: SQLiteDatabase): Promise<string> {
	const version = await db.getFirstAsync<{ user_version: number }>("PRAGMA user_version");
	const objects = await db.getAllAsync<{ sql: string }>(
		"SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid"
	);
	const lines = objects.map((o) => `${o.sql.replace(/^\t+/gm, (t) => t.slice(2))};`);
	for (const [table, rows] of Object.entries(await allRows(db))) {
		for (const row of rows) {
			lines.push(`INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).map(quote).join(", ")});`);
		}
	}
	lines.push(`PRAGMA user_version = ${version?.user_version ?? 0};`);
	return `${lines.join("\n")}\n`;
}
