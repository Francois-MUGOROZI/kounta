// Kounta never converts money, so one action must never touch two currencies.
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { AccountRepository } from "../repositories/AccountRepository";
import { EnvelopeRepository } from "../repositories/EnvelopeRepository";
import { LiabilityRepository } from "../repositories/LiabilityRepository";
import { ReceivableRepository } from "../repositories/ReceivableRepository";
import { createWorld, moneySnapshot, type World } from "./setup/world";

type Money = { account: number; other: number; envelope: number; spare: number; asset: number; liability: number; pending: number; loan: number; salary: number };

let w: World;
let rwf: Money;
let usd: Money;
beforeEach(async () => {
	w = await createWorld();
	const eric = await w.addEntity();
	const add = async (currency: string): Promise<Money> => ({
		account: await w.addAccount(1000, currency),
		other: await w.addAccount(500, currency),
		envelope: await w.addEnvelope(300, currency),
		spare: await w.addEnvelope(0, currency),
		asset: await w.addAsset(currency),
		liability: await w.addLiability(200, currency),
		pending: await w.addReceivable(100, eric, { currency, status: "Pending" }),
		loan: await w.addReceivable(100, eric, { currency }),
		salary: await w.addReceivable(100, eric, { currency, type: "Accrued-Income" }),
	});
	rwf = await add("RWF");
	usd = await add("USD");
});

const loanInto = (accountId: number, currency: string) =>
	LiabilityRepository.createWithLoan(
		w.db,
		{ name: "New loan", liability_type_id: 1, currency, total_amount: 100, created_at: "2026-03-01" },
		{ accountId, cashReceived: 100 }
	);

/** Every action that links two records with a currency: `a` is one side, `b` the other. */
const ACTIONS: Record<string, (a: Money, b: Money, currencyOfB: string) => Promise<unknown>> = {
	"transfer between accounts": (a, b) => w.record("Transfer", 100, { from_account_id: a.account, to_account_id: b.other }),
	"invest in an asset": (a, b) => w.record("Transfer", 100, { from_account_id: a.account, asset_id: b.asset }),
	"withdraw from an asset": (a, b) => w.record("Transfer", 100, { to_account_id: a.account, asset_id: b.asset }),
	"lend money": (a, b) => w.record("Transfer", 100, { from_account_id: a.account, receivable_id: b.pending }),
	"collect a repayment": (a, b) => w.record("Transfer", 100, { to_account_id: a.account, receivable_id: b.loan }),
	"collect earned income": (a, b) => w.record("Income", 100, { to_account_id: a.account, receivable_id: b.salary, category_id: w.salary }),
	"pay from an envelope": (a, b) => w.record("Expense", 100, { from_account_id: a.account, envelope_id: b.envelope, category_id: w.food }),
	"link an expense to an asset": (a, b) => w.record("Expense", 100, { from_account_id: a.account, asset_id: b.asset, category_id: w.food }),
	"link income to an asset": (a, b) => w.record("Income", 100, { to_account_id: a.account, asset_id: b.asset, category_id: w.salary }),
	"pay back a liability": (a, b) => w.record("Transfer", 100, { from_account_id: a.account, liability_id: b.liability }),
	"receive a new loan": (a, _b, currencyOfB) => loanInto(a.account, currencyOfB),
	"move between envelopes": (a, b) => EnvelopeRepository.move(w.db, a.envelope, b.spare, 100),
	"charge a liability linked to an asset": (a, b) => w.record("Expense", 100, { liability_id: a.liability, asset_id: b.asset, category_id: w.charges }),
};

describe("one currency per action", () => {
	for (const [name, act] of Object.entries(ACTIONS)) {
		it(`${name}: refused across currencies, with nothing changed`, async () => {
			for (const [a, b, currencyOfB] of [[usd, rwf, "RWF"], [rwf, usd, "USD"]] as const) {
				const before = await moneySnapshot(w.db);
				await assert.rejects(act(a, b, currencyOfB), /same currency/);
				assert.deepEqual(await moneySnapshot(w.db), before);
			}
		});

		it(`${name}: works within one currency`, async () => {
			for (const [money, currency] of [[rwf, "RWF"], [usd, "USD"]] as const) {
				const before = await moneySnapshot(w.db);
				await act(money, money, currency);
				assert.notDeepEqual(await moneySnapshot(w.db), before);
			}
		});
	}

	it("says which record is in which currency", async () => {
		await assert.rejects(
			w.record("Expense", 1, { from_account_id: usd.account, envelope_id: rwf.envelope, category_id: w.food }),
			/^Error: Account 1000 USD is in USD but Envelope 300 RWF is in RWF\. Everything/
		);
	});

	it("catches the odd one out even when the first two match", async () => {
		await assert.rejects(
			w.record("Expense", 1, { from_account_id: rwf.account, envelope_id: rwf.envelope, asset_id: usd.asset, category_id: w.food }),
			/same currency/
		);
	});
});

describe("currency after creation", () => {
	it("can't change, while other edits still save", async () => {
		const edits: [string, (updates: { currency?: string; name?: string }) => Promise<void>, () => Promise<{ currency: string }>][] = [
			["account", (u) => AccountRepository.update(w.db, rwf.account, u), () => w.account(rwf.account)],
			["envelope", (u) => EnvelopeRepository.update(w.db, rwf.envelope, u), () => w.envelope(rwf.envelope)],
			["liability", (u) => LiabilityRepository.update(w.db, rwf.liability, u), () => w.liability(rwf.liability)],
			["receivable", ({ name, ...u }) => ReceivableRepository.update(w.db, rwf.loan, { ...u, ...(name ? { title: name } : {}) }), () => w.receivable(rwf.loan)],
		];
		for (const [what, update, read] of edits) {
			await assert.rejects(update({ currency: "USD", name: "Changed" }), /can't change/, what);
			await update({ currency: "RWF", name: "Renamed" });
			const now = (await read()) as { currency: string; name?: string; title?: string };
			assert.deepEqual([now.currency, now.name ?? now.title], ["RWF", "Renamed"], what);
		}
	});
});
