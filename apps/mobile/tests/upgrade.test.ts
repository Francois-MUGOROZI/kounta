// Updating from any released version must keep everything the user had.
// The fixtures were written by those releases' own code.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { SQLiteDatabase } from "expo-sqlite";
import { initDatabase } from "../database";
import { MIGRATIONS } from "../db/migrations";
import { DashboardRepository } from "../repositories/DashboardRepository";
import { LiabilityRepository } from "../repositories/LiabilityRepository";
import { TransactionRepository } from "../repositories/TransactionRepository";
import { freshInstall, openDatabase } from "./setup/database";
import { allRows, type Row } from "./setup/dump";

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures/releases");
const releases = readdirSync(fixtures).filter((f) => f.endsWith(".sql"));
const latest = MIGRATIONS[MIGRATIONS.length - 1].version;

const openRelease = async (file: string) => {
	const db = openDatabase();
	await db.execAsync(readFileSync(path.join(fixtures, file), "utf8"));
	return db;
};
const columnsOf = (db: SQLiteDatabase, table: string) =>
	db.getAllAsync<Row>(`SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info('${table}') ORDER BY name`);
const idOf = async (db: SQLiteDatabase, table: string, name: string) =>
	(await db.getFirstAsync<{ id: number }>(`SELECT id FROM ${table} WHERE name = ?`, [name]))!.id;

it("covers the oldest and newest unversioned releases", () => {
	assert.ok(releases.includes("v2.0.0.sql") && releases.includes("v3.7.1.sql"));
});

for (const file of releases) {
	describe(`updating from ${file.replace(".sql", "")}`, () => {
		it("keeps every row and value the user had", async () => {
			const db = await openRelease(file);
			const before = await allRows(db);
			await initDatabase(db);
			const after = await allRows(db);
			for (const [table, rows] of Object.entries(before)) {
				for (const row of rows) {
					const match = after[table]?.find((r) => Object.keys(row).every((column) => r[column] === row[column]));
					assert.ok(match, `${table} lost or changed ${JSON.stringify(row)}`);
				}
			}
		});

		it("adds no default categories or types the user didn't have, except the one the app relies on", async () => {
			const db = await openRelease(file);
			const before = await allRows(db);
			await initDatabase(db);
			const after = await allRows(db);
			for (const table of ["categories", "account_types", "asset_types", "transaction_types", "transactions"]) {
				assert.equal(after[table].length, before[table].length, table);
			}
			const added = after.liability_types.slice(before.liability_types.length).map((t) => t.name);
			const hadUnpaid = before.liability_types.some((t) => /^unpaid/i.test(String(t.name)));
			assert.deepEqual(added, hadUnpaid ? [] : ["Unpaid Expense"]);
		});

		it("ends with every table and column a new install has", async () => {
			const [db, fresh] = [await openRelease(file), await freshInstall()];
			await initDatabase(db);
			for (const table of Object.keys(await allRows(fresh))) {
				const upgraded = await columnsOf(db, table);
				for (const column of await columnsOf(fresh, table)) {
					assert.deepEqual(upgraded.find((c) => c.name === column.name), column, `${table}.${column.name}`);
				}
			}
			assert.equal((await db.getFirstAsync<{ user_version: number }>("PRAGMA user_version"))?.user_version, latest);
			assert.deepEqual(await db.getAllAsync("PRAGMA foreign_key_check"), []);
		});

		it("changes nothing on later launches", async () => {
			const db = await openRelease(file);
			await initDatabase(db);
			const once = await allRows(db);
			await initDatabase(db);
			assert.deepEqual(await allRows(db), once);
		});

		it("shows the same money and can record more", async () => {
			const db = await openRelease(file);
			await initDatabase(db);
			const totals = async () => (await DashboardRepository.getTotalsByCurrency(db)).find((t) => t.currency === "RWF")!;
			assert.equal((await totals()).netWorth, 157000 + 26000 + 17000 - 42000);

			const [expense, transfer] = [await idOf(db, "transaction_types", "Expense"), await idOf(db, "transaction_types", "Transfer")];
			const base = { description: "", date: "2026-03-01" };
			await TransactionRepository.create(db, { ...base, amount: 1000, transaction_type_id: expense, category_id: 101, from_account_id: 1, envelope_id: 1, entity_id: 1 }, ["new"]);
			await TransactionRepository.create(db, { ...base, amount: 42000, transaction_type_id: transfer, category_id: null, from_account_id: 1, liability_id: 1 });
			// A receivable type that has since been retired is still collectable.
			await TransactionRepository.create(db, { ...base, amount: 7000, transaction_type_id: transfer, category_id: null, to_account_id: 1, receivable_id: 2 });
			await LiabilityRepository.createWithUnpaidExpense(
				db,
				{ name: "Rent", liability_type_id: await idOf(db, "liability_types", "Unpaid Expense"), currency: "RWF", total_amount: 300, created_at: "2026-03-01" },
				{ categoryId: 101, dueDate: "2026-03-01" }
			);
			const after = await totals();
			assert.equal(after.accountBalance, 157000 - 1000 - 42000 + 7000);
			assert.equal(after.liabilityValue, 300);
			assert.equal(after.receivableValue, 10000);
		});
	});
}
