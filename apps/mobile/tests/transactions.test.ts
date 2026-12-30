import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { EnvelopeRepository } from "../repositories/EnvelopeRepository";
import { TagRepository } from "../repositories/TagRepository";
import { TransactionRepository } from "../repositories/TransactionRepository";
import { addEventListener, EVENTS } from "../utils/events";
import { createWorld, moneySnapshot, type World } from "./setup/world";

let w: World;
beforeEach(async () => {
	w = await createWorld();
});

/** The action must fail with `message` and leave every balance and row untouched. */
const rejectsCleanly = async (action: () => Promise<unknown>, message: RegExp) => {
	const before = await moneySnapshot(w.db);
	await assert.rejects(action, message);
	assert.deepEqual(await moneySnapshot(w.db), before);
};

describe("income, expenses and transfers between accounts", () => {
	it("income adds to the account it was received into", async () => {
		const account = await w.addAccount(1000);
		await w.record("Income", 250, { to_account_id: account, category_id: w.salary });
		assert.equal((await w.account(account)).current_balance, 1250);
		assert.equal((await w.account(account)).opening_balance, 1000);
	});

	it("an expense leaves the account and its envelope", async () => {
		const account = await w.addAccount(1000);
		const envelope = await w.addEnvelope(300);
		await w.record("Expense", 120, { from_account_id: account, envelope_id: envelope, category_id: w.food });
		assert.equal((await w.account(account)).current_balance, 880);
		assert.equal((await w.envelope(envelope)).current_balance, 180);
		assert.equal((await w.envelope(envelope)).total_amount, 300);
	});

	it("a transfer moves money without creating any", async () => {
		const [from, to] = [await w.addAccount(1000), await w.addAccount(50)];
		await w.record("Transfer", 400, { from_account_id: from, to_account_id: to });
		assert.equal((await w.account(from)).current_balance, 600);
		assert.equal((await w.account(to)).current_balance, 450);
	});

	it("keeps cents exact over many small entries", async () => {
		const account = await w.addAccount(0, "USD");
		for (let i = 0; i < 10; i++) await w.record("Income", 0.1, { to_account_id: account, category_id: w.salary });
		await w.record("Expense", 0.7, { from_account_id: account, category_id: w.food });
		assert.equal((await w.account(account)).current_balance, 0.3);
	});

	it("refuses an amount that isn't more than zero", async () => {
		const account = await w.addAccount(1000);
		for (const amount of [0, -5, NaN, Infinity]) {
			await rejectsCleanly(() => w.record("Expense", amount, { from_account_id: account, category_id: w.food }), /greater than zero/);
		}
	});

	it("refuses links to records that don't exist", async () => {
		const account = await w.addAccount(1000);
		await rejectsCleanly(() => w.record("Expense", 10, { from_account_id: 999, category_id: w.food }), /FOREIGN KEY/);
		await rejectsCleanly(() => w.record("Expense", 10, { from_account_id: account, category_id: 999 }), /FOREIGN KEY/);
		await rejectsCleanly(() => w.record("Transfer", 10, { from_account_id: account, liability_id: 999 }), /not found/);
		await rejectsCleanly(() => w.record("Transfer", 10, { to_account_id: account, receivable_id: 999 }), /not found/);
		await rejectsCleanly(
			() => TransactionRepository.create(w.db, { description: "", amount: 1, transaction_type_id: 99, date: "2026-01-01", category_id: null }),
			/Unknown transaction type/
		);
	});

	it("saves everything or nothing when the last step fails", async () => {
		const account = await w.addAccount(1000);
		await w.db.execAsync("CREATE TRIGGER full BEFORE INSERT ON transaction_tags BEGIN SELECT RAISE(ABORT, 'disk full'); END");
		await rejectsCleanly(() => w.record("Expense", 10, { from_account_id: account, category_id: w.food }, ["lunch"]), /disk full/);
	});

	it("saves two entries made at the same moment, each once", async () => {
		const account = await w.addAccount(1000);
		await Promise.all([1, 2].map((n) => w.record("Expense", n, { from_account_id: account, category_id: w.food })));
		assert.equal((await w.account(account)).current_balance, 997);
		assert.equal(await w.countOf("transactions"), 2);
	});

	it("tells screens to refresh after a save, and not after a failure", async () => {
		const account = await w.addAccount(1000);
		let refreshes = 0;
		const subscription = addEventListener(EVENTS.DATA_CHANGED, () => refreshes++);
		await w.record("Expense", 1, { from_account_id: account, category_id: w.food });
		await assert.rejects(w.record("Expense", -1, { from_account_id: account }));
		subscription.remove();
		assert.equal(refreshes, 1);
	});
});

describe("assets", () => {
	it("follows money in, returns kept, revaluation and money out", async () => {
		const account = await w.addAccount(1000);
		const asset = await w.addAsset();
		await w.record("Transfer", 300, { from_account_id: account, asset_id: asset });
		await w.record("Transfer", 100, { from_account_id: account, asset_id: asset });
		await w.record("Transfer", 50, { asset_id: asset });
		await w.record("Transfer", 200, { to_account_id: account, asset_id: asset });
		const { initial_cost, contributions, reinvestments, withdrawals, current_valuation } = await w.asset(asset);
		assert.deepEqual(
			{ initial_cost, contributions, reinvestments, withdrawals, current_valuation },
			{ initial_cost: 300, contributions: 100, reinvestments: 50, withdrawals: 200, current_valuation: 250 }
		);
		assert.equal((await w.account(account)).current_balance, 800);
	});

	it("is never worth less than zero when more comes out than it was valued at", async () => {
		const account = await w.addAccount(1000);
		const asset = await w.addAsset();
		await w.record("Transfer", 300, { from_account_id: account, asset_id: asset });
		await w.record("Transfer", 450, { to_account_id: account, asset_id: asset });
		assert.equal((await w.asset(asset)).current_valuation, 0);
		assert.equal((await w.asset(asset)).withdrawals, 450);
	});

	it("still counts reinvestments recorded the old way, as income with no account", async () => {
		const asset = await w.addAsset();
		await w.record("Income", 40, { asset_id: asset, category_id: w.salary });
		assert.equal((await w.asset(asset)).reinvestments, 40);
		assert.equal((await w.asset(asset)).current_valuation, 40);
	});

	it("doesn't change when an ordinary expense or income is only linked to it", async () => {
		const account = await w.addAccount(1000);
		const asset = await w.addAsset();
		const before = await w.asset(asset);
		await w.record("Expense", 30, { from_account_id: account, asset_id: asset, category_id: w.food });
		await w.record("Income", 60, { to_account_id: account, asset_id: asset, category_id: w.salary });
		assert.deepEqual(await w.asset(asset), before);
		assert.equal((await w.account(account)).current_balance, 1030);
	});
});

describe("envelopes", () => {
	it("topping up raises the budget and what's left", async () => {
		const id = await w.addEnvelope(0.1, "USD");
		await EnvelopeRepository.addToEnvelope(w.db, id, 0.2);
		assert.equal((await w.envelope(id)).total_amount, 0.3);
		assert.equal((await w.envelope(id)).current_balance, 0.3);
	});

	it("moving money keeps the combined total and what each has spent", async () => {
		const account = await w.addAccount(1000);
		const [a, b] = [await w.addEnvelope(500), await w.addEnvelope(100)];
		await w.record("Expense", 200, { from_account_id: account, envelope_id: a, category_id: w.food });
		await EnvelopeRepository.move(w.db, a, b, 300);
		const [from, to] = [await w.envelope(a), await w.envelope(b)];
		assert.deepEqual([from.total_amount, from.current_balance], [200, 0]);
		assert.deepEqual([to.total_amount, to.current_balance], [400, 400]);
	});

	it("moves only money that is there, between envelopes of one currency", async () => {
		const [a, b, usd] = [await w.addEnvelope(500), await w.addEnvelope(100), await w.addEnvelope(5, "USD")];
		await rejectsCleanly(() => EnvelopeRepository.move(w.db, a, b, 501), /doesn't have that much/);
		await rejectsCleanly(() => EnvelopeRepository.move(w.db, a, usd, 5), /same currency/);
		await rejectsCleanly(() => EnvelopeRepository.move(w.db, a, a, 5), /different envelope/);
		await rejectsCleanly(() => EnvelopeRepository.move(w.db, a, 999, 5), /not found/);
		await rejectsCleanly(() => EnvelopeRepository.move(w.db, a, b, 0), /greater than zero/);
	});

	it("can move out everything shown as left, even in a balance saved with a rounding crumb", async () => {
		const [a, b] = [await w.addEnvelope(0.3 - 0.2, "USD"), await w.addEnvelope(1, "USD")];
		await EnvelopeRepository.move(w.db, a, b, 0.1);
		assert.equal((await w.envelope(a)).current_balance, 0);
		assert.equal((await w.envelope(b)).current_balance, 1.1);
	});
});

describe("descriptions left blank", () => {
	const describeOf = async (id: number) => (await TransactionRepository.getById(w.db, id))!.description;

	it("are named after the category, or where the money went", async () => {
		const [a, b] = [await w.addAccount(1000, "RWF", "Main"), await w.addAccount(0, "RWF", "Cash box")];
		const [asset, liability] = [await w.addAsset(), await w.addLiability(100)];
		assert.match(await describeOf(await w.record("Expense", 1, { from_account_id: a, category_id: w.food })), /^Food & Groceries — .*2026/);
		assert.match(await describeOf(await w.record("Transfer", 1, { from_account_id: a, to_account_id: b })), /^Main → Cash box — /);
		assert.match(await describeOf(await w.record("Transfer", 1, { from_account_id: a, liability_id: liability })), /^Main → Bank loan — /);
		assert.match(await describeOf(await w.record("Transfer", 1, { asset_id: asset })), /^Shares reinvestment — /);
	});

	it("are replaced only when blank", async () => {
		const account = await w.addAccount(10);
		assert.equal(await describeOf(await w.record("Expense", 1, { description: "  Lunch ", from_account_id: account, category_id: w.food })), "Lunch");
	});
});

describe("tags", () => {
	it("are reused whatever their case or spacing, and counted", async () => {
		const account = await w.addAccount(100);
		const spend = (tags: string[]) => w.record("Expense", 1, { from_account_id: account, category_id: w.food }, tags);
		await spend(["Online", " online ", "", "day  trip"]);
		const id = await spend(["ONLINE"]);
		assert.deepEqual((await TagRepository.getAll(w.db)).map((t) => [t.name, t.usage]), [["Online", 2], ["day trip", 1]]);
		assert.deepEqual((await TagRepository.getByTransactionId(w.db, id)).map((t) => t.name), ["Online"]);
	});
});
