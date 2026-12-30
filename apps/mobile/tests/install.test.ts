// What a new user starts with, starting over, and restoring a backup.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES } from "../constants/defaultCategories";
import { DEFAULT_ACCOUNT_TYPES, DEFAULT_ASSET_TYPES, DEFAULT_LIABILITY_TYPES, isUnpaidExpenseType } from "../constants/defaultTypes";
import { clearDatabase, initDatabase } from "../database";
import { prepareBackup } from "../db/prepareBackup";
import { freshInstall, openDatabase } from "./setup/database";
import { allRows } from "./setup/dump";
import { insertSampleData } from "./setup/sampleData";

const names = (rows: { name?: unknown }[]) => rows.map((r) => r.name);

describe("a new install", () => {
	it("starts with the default types and categories and no money", async () => {
		const rows = await allRows(await freshInstall());
		assert.deepEqual(names(rows.account_types), DEFAULT_ACCOUNT_TYPES);
		assert.deepEqual(names(rows.asset_types), DEFAULT_ASSET_TYPES);
		assert.deepEqual(names(rows.liability_types), DEFAULT_LIABILITY_TYPES);
		assert.deepEqual(names(rows.transaction_types), ["Income", "Expense", "Transfer"]);
		const income = rows.transaction_types[0].id;
		assert.deepEqual(names(rows.categories.filter((c) => c.transaction_type_id === income)), DEFAULT_INCOME_CATEGORIES);
		assert.deepEqual(names(rows.categories.filter((c) => c.transaction_type_id !== income)), DEFAULT_EXPENSE_CATEGORIES);
		assert.equal(DEFAULT_LIABILITY_TYPES.filter(isUnpaidExpenseType).length, 1);
		for (const table of ["accounts", "transactions", "assets", "liabilities", "receivables", "envelopes", "entities", "tags", "budgets"]) {
			assert.deepEqual(rows[table], [], table);
		}
	});

	it("never brings back a default the user renamed", async () => {
		const db = await freshInstall();
		await db.runAsync("UPDATE categories SET name = 'Groceries' WHERE name = 'Food & Groceries'");
		await db.runAsync("UPDATE account_types SET name = 'BK' WHERE name = 'Bank Account'");
		await db.runAsync("UPDATE liability_types SET name = 'Unpaid bills' WHERE name = 'Unpaid Expense'");
		const before = await allRows(db);
		await initDatabase(db);
		assert.deepEqual(await allRows(db), before);
	});

	it("gets all the defaults even if the first launch was interrupted", async () => {
		const db = openDatabase();
		const { runAsync } = db;
		let writes = 0;
		db.runAsync = (async (...args: Parameters<typeof runAsync>) => {
			if (++writes === 30) throw new Error("app closed");
			return runAsync(...args);
		}) as typeof runAsync;
		await assert.rejects(initDatabase(db), /app closed/);
		await initDatabase(db);
		assert.equal((await allRows(db)).categories.length, DEFAULT_INCOME_CATEGORIES.length + DEFAULT_EXPENSE_CATEGORIES.length);
	});
});

describe("deleting all data", () => {
	const strip = (rows: Awaited<ReturnType<typeof allRows>>) => {
		rows.categories.forEach((c) => delete c.created_at);
		return rows;
	};

	for (const version of ["v2.0.0", "v3.6.0"]) {
		it(`leaves an install that began on ${version} the same as a new one`, async () => {
			const db = openDatabase();
			await db.execAsync(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), `fixtures/releases/${version}.sql`), "utf8"));
			await initDatabase(db);
			await clearDatabase(db);
			assert.deepEqual(strip(await allRows(db)), strip(await allRows(await freshInstall())));
			await assert.rejects(db.runAsync("INSERT INTO transaction_tags VALUES (1, 1)"), /FOREIGN KEY/);
		});
	}

	it("deletes nothing if it can't finish", async () => {
		const db = await freshInstall();
		await insertSampleData(db);
		const before = await allRows(db);
		const { runAsync } = db;
		db.runAsync = (async (sql: string, ...rest: unknown[]) => {
			if (sql.includes('"tags"')) throw new Error("disk error");
			return (runAsync as (...args: unknown[]) => unknown)(sql, ...rest);
		}) as typeof runAsync;
		await assert.rejects(clearDatabase(db), /disk error/);
		assert.deepEqual(await allRows(db), before);
	});
});

describe("checking a backup before restoring it", () => {
	const withFile = async (content: string | Buffer, check: (file: string) => Promise<void>) => {
		const dir = mkdtempSync(path.join(tmpdir(), "kounta-"));
		try {
			const file = path.join(dir, "backup.db");
			writeFileSync(file, content);
			await check(file);
		} finally {
			rmSync(dir, { recursive: true });
		}
	};

	it("accepts a backup from an older version and updates it", async () => {
		const db = openDatabase();
		await db.execAsync(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures/releases/v2.0.0.sql"), "utf8"));
		await prepareBackup(db);
		const rows = await allRows(db);
		assert.equal(rows.transactions.length, 7);
		assert.ok("entity_id" in rows.transactions[0]);
	});

	it("refuses other files, empty files and other apps' databases", async () => {
		for (const content of ["%PDF-1.7 not a database at all".repeat(200), ""]) {
			await withFile(content, async (file) => {
				const db = openDatabase(file);
				await assert.rejects(prepareBackup(db), /isn't a Kounta backup/);
				await db.closeAsync();
			});
		}
		const other = openDatabase();
		await other.execAsync("CREATE TABLE accounts (id INTEGER)");
		await assert.rejects(prepareBackup(other), /isn't a Kounta backup/);
	});

	it("refuses a damaged backup", async () => {
		await withFile("", async (file) => {
			const db = openDatabase(file);
			await initDatabase(db);
			for (let i = 0; i < 400; i++) await db.runAsync("INSERT INTO tags (name, created_at) VALUES (?, '')", [`tag ${i} ${"x".repeat(50)}`]);
			await db.closeAsync();
			const bytes = readFileSync(file);
			// Overwrite the last pages, which hold the tags just added.
			bytes.fill(0xff, bytes.length - 8192);
			writeFileSync(file, bytes);
			const damaged = openDatabase(file);
			await assert.rejects(prepareBackup(damaged), /damaged/);
			await damaged.closeAsync();
		});
	});

	it("refuses a backup made by a newer version", async () => {
		const db = await freshInstall();
		await db.execAsync("PRAGMA user_version = 999");
		await assert.rejects(prepareBackup(db), /newer version of Kounta/);
	});
});
