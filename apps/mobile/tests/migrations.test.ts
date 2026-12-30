import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { SQLiteDatabase } from "expo-sqlite";
import { MIGRATIONS, runMigrations, type Migration } from "../db/migrations";
import { inTransaction } from "../db/transaction";
import { openDatabase } from "./setup/database";
import { allRows, dumpSchema } from "./setup/dump";

const schemas = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures/schema");
const versionOf = async (db: SQLiteDatabase) =>
	(await db.getFirstAsync<{ user_version: number }>("PRAGMA user_version"))!.user_version;

describe("released migrations", () => {
	it("are numbered from 8 in order, with no gaps", () => {
		assert.deepEqual(MIGRATIONS.map((m) => m.version), MIGRATIONS.map((_, i) => 8 + i));
	});

	// If this fails on an existing version, you edited something users already have:
	// undo it and add a new migration. For a new migration, save the printed schema
	// as tests/fixtures/schema/v<version>.sql.
	for (const [i, { version }] of MIGRATIONS.entries()) {
		it(`v${version} still produces the schema it was released with`, async () => {
			const db = openDatabase();
			await runMigrations(db, MIGRATIONS.slice(0, i + 1));
			const file = path.join(schemas, `v${version}.sql`);
			const actual = await dumpSchema(db);
			assert.ok(existsSync(file), `Missing ${file}. Expected content:\n${actual}`);
			assert.equal(actual, readFileSync(file, "utf8"));
		});
	}
});

describe("runMigrations", () => {
	const first: Migration = {
		version: 8,
		up: async (db) => {
			await db.execAsync(`
				CREATE TABLE people (id INTEGER PRIMARY KEY, name TEXT);
				CREATE TABLE debts (id INTEGER PRIMARY KEY, person_id INTEGER REFERENCES people(id));
				INSERT INTO people VALUES (1, 'Eric');
				INSERT INTO debts VALUES (1, 1);
			`);
		},
	};

	it("runs only what is new, once", async () => {
		const db = openDatabase();
		const ran: number[] = [];
		const track = (version: number): Migration => ({ version, up: async () => void ran.push(version) });
		await runMigrations(db, [track(8), track(9)]);
		await runMigrations(db, [track(8), track(9), track(10)]);
		await runMigrations(db, [track(8), track(9), track(10)]);
		assert.deepEqual(ran, [8, 9, 10]);
		assert.equal(await versionOf(db), 10);
	});

	it("runs each step once when two launches overlap", async () => {
		const db = openDatabase();
		let runs = 0;
		const once: Migration = { version: 8, up: async () => void runs++ };
		await Promise.all([runMigrations(db, [once]), runMigrations(db, [once])]);
		assert.equal(runs, 1);
	});

	it("leaves the data as it was when a step fails, and finishes on retry", async () => {
		const db = openDatabase();
		await runMigrations(db, [first]);
		const before = await allRows(db);
		let broken = true;
		const second: Migration = {
			version: 9,
			up: async (d) => {
				await d.execAsync("ALTER TABLE people ADD COLUMN phone TEXT; DELETE FROM debts;");
				if (broken) throw new Error("no space left");
			},
		};
		await assert.rejects(runMigrations(db, [first, second]), /no space left/);
		assert.deepEqual(await allRows(db), before);
		assert.equal(await versionOf(db), 8);

		broken = false;
		await runMigrations(db, [first, second]);
		assert.equal(await versionOf(db), 9);
	});

	it("refuses a step that would leave records pointing at nothing", async () => {
		const db = openDatabase();
		await runMigrations(db, [first]);
		const careless: Migration = { version: 9, up: (d) => d.execAsync("DELETE FROM people") };
		await assert.rejects(runMigrations(db, [first, careless]), /break links/);
		assert.equal((await allRows(db)).people.length, 1);
	});

	it("enforces links between records again afterwards, even after a failure", async () => {
		const db = openDatabase();
		const failing: Migration = { version: 9, up: async () => { throw new Error("x"); } };
		await assert.rejects(runMigrations(db, [first, failing]));
		await assert.rejects(db.runAsync("INSERT INTO debts VALUES (2, 99)"), /FOREIGN KEY/);
	});

	it("refuses data from a newer app without touching it", async () => {
		const db = openDatabase();
		await db.execAsync("CREATE TABLE future (id INTEGER); PRAGMA user_version = 999;");
		await assert.rejects(runMigrations(db), /newer version of Kounta/);
		assert.deepEqual(Object.keys(await allRows(db)), ["future"]);
		assert.equal(await versionOf(db), 999);
	});
});

describe("inTransaction", () => {
	it("makes overlapping writes wait instead of mixing or failing", async () => {
		const db = openDatabase();
		await db.execAsync("CREATE TABLE log (entry TEXT)");
		const work = (name: string, fail = false) =>
			inTransaction(db, async () => {
				await db.runAsync("INSERT INTO log VALUES (?)", [`${name} start`]);
				await new Promise((resolve) => setTimeout(resolve, 5));
				if (fail) throw new Error(name);
				await db.runAsync("INSERT INTO log VALUES (?)", [`${name} end`]);
			});
		const results = await Promise.allSettled([work("a"), work("b", true), work("c")]);
		assert.deepEqual(results.map((r) => r.status), ["fulfilled", "rejected", "fulfilled"]);
		assert.deepEqual((await allRows(db)).log.map((r) => r.entry), ["a start", "a end", "c start", "c end"]);
	});
});
