// Whatever a user records, in any order, stored balances must equal what the
// transaction history adds up to. Random but repeatable: a failure prints its seed.
import assert from "node:assert/strict";
import { it } from "node:test";
import { DashboardRepository } from "../repositories/DashboardRepository";
import { roundMoney } from "../utils/money";
import { createWorld, moneySnapshot } from "./setup/world";

const random = (seed: number) => () => {
	seed = (seed * 1103515245 + 12345) % 2147483648;
	return seed / 2147483648;
};

for (const [seed, currency, decimals] of [[1, "RWF", 0], [2, "USD", 2], [3, "KWD", 3], [4, "USD", 2]] as const) {
	it(`balances match the history after 300 random entries (${currency}, seed ${seed})`, async () => {
		const w = await createWorld();
		const next = random(seed);
		const pick = <T>(items: readonly T[]) => items[Math.floor(next() * items.length)];
		const amount = (max = 500) => Math.max(1, Math.round(next() * max * 10 ** decimals)) / 10 ** decimals;

		const eric = await w.addEntity();
		const accounts = [await w.addAccount(amount(), currency, "A"), await w.addAccount(amount(), currency, "B")];
		const envelopes = [await w.addEnvelope(amount(), currency, "A"), await w.addEnvelope(amount(), currency, "B")];
		const assets = [await w.addAsset(currency)];
		const liabilities = [await w.addLiability(amount(), currency), await w.addLiability(amount(), currency)];
		const receivables: number[] = [];
		for (const type of ["Loan", "Accrued-Income", "Refund"]) receivables.push(await w.addReceivable(amount(), eric, { type, currency }));
		const opening = {
			accounts: await Promise.all(accounts.map(w.account)),
			envelopes: await Promise.all(envelopes.map(w.envelope)),
			liabilities: await Promise.all(liabilities.map(w.liability)),
			receivables: await Promise.all(receivables.map(w.receivable)),
		};

		let saved = 0;
		for (let i = 0; i < 300; i++) {
			const [account, liability_id, receivable_id] = [pick(accounts), pick(liabilities), pick(receivables)];
			const links = { from_account_id: account };
			const action = pick([
				() => w.record("Income", amount(), { to_account_id: account, category_id: w.salary }),
				() => w.record("Expense", amount(), { ...links, category_id: w.food, envelope_id: pick([...envelopes, null]) }),
				() => w.record("Transfer", amount(), { ...links, to_account_id: accounts.find((a) => a !== account) }),
				() => w.record("Transfer", amount(), { ...links, asset_id: assets[0] }),
				() => w.record("Transfer", amount(), { to_account_id: account, asset_id: assets[0] }),
				() => w.record("Transfer", amount(), { to_account_id: account, liability_id }),
				() => w.record("Transfer", amount(), { ...links, liability_id }),
				() => w.record("Expense", amount(50), { liability_id, category_id: w.charges }),
				() => w.record("Transfer", amount(50), { to_account_id: account, receivable_id }),
				() => w.record("Income", amount(50), { to_account_id: account, receivable_id, category_id: w.salary }),
			]);
			const before = await moneySnapshot(w.db);
			try {
				await action();
				saved++;
			} catch {
				// Refused by a rule, e.g. repaying more than is owed: must have no effect.
				assert.deepEqual(await moneySnapshot(w.db), before);
			}
		}
		assert.ok(saved > 150, `only ${saved} entries were accepted`);

		const sum = async (where: string, id: number) =>
			(await w.db.getFirstAsync<{ s: number }>(`SELECT TOTAL(amount) AS s FROM transactions WHERE ${where}`, [id]))!.s;
		for (const a of opening.accounts) {
			const expected = a.opening_balance + (await sum("to_account_id = ?", a.id)) - (await sum("from_account_id = ?", a.id));
			assert.equal((await w.account(a.id)).current_balance, roundMoney(expected));
		}
		for (const e of opening.envelopes) {
			assert.equal((await w.envelope(e.id)).current_balance, roundMoney(e.current_balance - (await sum("envelope_id = ?", e.id))));
		}
		for (const l of opening.liabilities) {
			const added = await sum("from_account_id IS NULL AND liability_id = ?", l.id);
			const paid = await sum("from_account_id IS NOT NULL AND liability_id = ?", l.id);
			const now = await w.liability(l.id);
			assert.equal(now.total_amount, roundMoney(l.total_amount + added));
			assert.equal(now.current_balance, roundMoney(l.current_balance + added - paid));
			assert.ok(now.current_balance >= 0);
		}
		for (const r of opening.receivables) {
			const now = await w.receivable(r.id);
			assert.equal(now.current_balance, roundMoney(r.current_balance - (await sum("receivable_id = ?", r.id))));
			assert.equal(now.status, now.current_balance === 0 ? "Settled" : "Active");
		}

		const [totals] = await DashboardRepository.getTotalsByCurrency(w.db);
		const asset = await w.asset(assets[0]);
		const added = async (load: (id: number) => Promise<{ current_balance: number }>, ids: number[]) =>
			(await Promise.all(ids.map(load))).reduce((s, x) => s + x.current_balance, 0);
		assert.equal(
			roundMoney(totals.netWorth),
			roundMoney(asset.current_valuation + (await added(w.account, accounts)) + (await added(w.receivable, receivables)) - (await added(w.liability, liabilities)))
		);
	});
}
