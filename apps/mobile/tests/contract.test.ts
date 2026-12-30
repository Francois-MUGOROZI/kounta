// Values that are stored on users' phones or tie an update to the installed app.
// If one of these fails, the change would lose or misread existing users' data:
// add something new next to the old value instead. Adding new entries is fine.
// See docs/adr/adr-001-backward-compatibility.md.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { CURRENCIES } from "../constants/currencies";
import { receivableCollection } from "../constants/receivableTypes";
import { isUnpaidExpenseType } from "../constants/defaultTypes";
import { STORAGE_KEYS } from "../constants/storageKeys";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

describe("compatibility contract", () => {
	it("the app keeps its identity, so an update replaces the old app instead of installing beside it", () => {
		const { expo } = JSON.parse(read("app.json"));
		assert.equal(expo.android.package, "com.francoismugorozi.kounta");
		assert.equal(expo.ios.bundleIdentifier, "com.francoismugorozi.kounta");
	});

	it("the database keeps its file name", () => {
		assert.match(read("app/App.tsx"), /databaseName="kounta\.db"/);
		assert.match(read("screens/BackupRestoreScreen.tsx"), /"SQLite\/kounta\.db"/);
	});

	it("saved settings keep their names", () => {
		const released = {
			theme: "appThemePreference",
			legacyTheme: "appTheme",
			currencyDisplay: "currencyDisplay",
			activeCurrency: "activeCurrency",
			lastBackup: "lastBackupAt",
			hasInitialized: "hasInitialized",
		};
		assert.deepEqual({ ...STORAGE_KEYS, ...released }, STORAGE_KEYS);
	});

	it("every currency stays available with the same precision", () => {
		const released: Record<string, number> = JSON.parse(read("tests/fixtures/currencies.json"));
		const current = Object.fromEntries(CURRENCIES.map((c) => [c.code, c.decimalPlaces]));
		assert.deepEqual({ ...current, ...released }, current);
		assert.equal(CURRENCIES.length, Object.keys(current).length, "a currency is listed twice");
	});

	it("receivable types keep their stored value and how they are collected", () => {
		const released = { Loan: "transfer", "Accrued-Income": "income", Refund: "transfer", "Refundable-Deposit": "transfer" };
		for (const [type, collection] of Object.entries(released)) assert.equal(receivableCollection(type), collection, type);
		// Types from before v3.2.0 are still in some databases.
		for (const type of ["Salary", "Personal-Loan", "Deposit", "IOU", "Interest"]) assert.equal(receivableCollection(type), "transfer", type);
	});

	it("unpaid expense types are recognised by how their name starts", () => {
		for (const name of ["Unpaid Expense", "unpaid bills", "UNPAID"]) assert.ok(isUnpaidExpenseType(name), name);
		for (const name of ["Loan", "Not unpaid", "", null]) assert.ok(!isUnpaidExpenseType(name), String(name));
	});
});
