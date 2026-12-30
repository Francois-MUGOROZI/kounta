import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { loadHomeData } from "../hooks/dashboard/useHomeData";
import { loadEntitySummary } from "../hooks/entity/useEntityFinancialSummary";
import { canMoveFrom, moveTargets } from "../hooks/envelope/useMoveBetweenEnvelopes";
import { describeTransaction, loadLookups } from "../hooks/transaction/useTransactionPresenter";
import { DashboardRepository } from "../repositories/DashboardRepository";
import { ReceivableRepository } from "../repositories/ReceivableRepository";
import { TransactionRepository } from "../repositories/TransactionRepository";
import type { Transaction } from "../types";
import { createWorld, type World } from "./setup/world";

let w: World;
let account: number;
beforeEach(async () => {
	w = await createWorld();
	account = await w.addAccount(1000);
});
const spend = (amount: number, date: string, links: Partial<Transaction> = {}) =>
	w.record("Expense", amount, { date, from_account_id: account, category_id: w.food, ...links });
const earn = (amount: number, date: string, links: Partial<Transaction> = {}) =>
	w.record("Income", amount, { date, to_account_id: account, category_id: w.salary, ...links });
const march = { startDate: "2026-03-01", endDate: "2026-03-31" };

describe("net worth", () => {
	it("is cash, assets and money owed to you, minus debts, per currency", async () => {
		const eric = await w.addEntity();
		await w.addAccount(20.5, "USD");
		const asset = await w.addAsset();
		await w.record("Transfer", 300, { from_account_id: account, asset_id: asset });
		await w.addLiability(200);
		await w.addReceivable(80, eric);
		await w.addReceivable(999, eric, { status: "Pending" });
		await ReceivableRepository.writeOff(w.db, await w.addReceivable(555, eric));
		const totals = Object.fromEntries((await DashboardRepository.getTotalsByCurrency(w.db)).map((t) => [t.currency, t]));
		assert.deepEqual(
			[totals.RWF.accountBalance, totals.RWF.assetValue, totals.RWF.receivableValue, totals.RWF.liabilityValue, totals.RWF.netWorth],
			[700, 300, 80, 200, 880]
		);
		assert.equal(totals.USD.netWorth, 20.5);
	});

	it("doesn't change when a loan is received or paid back, only when a charge is added", async () => {
		const netWorth = async () => (await DashboardRepository.getTotalsByCurrency(w.db))[0].netWorth;
		const loan = await w.addLiability(0);
		await w.record("Transfer", 500, { to_account_id: account, liability_id: loan });
		assert.equal(await netWorth(), 1000);
		await w.record("Transfer", 200, { from_account_id: account, liability_id: loan });
		assert.equal(await netWorth(), 1000);
		await w.record("Expense", 30, { liability_id: loan, category_id: w.charges });
		assert.equal(await netWorth(), 970);
	});
});

describe("income and spending by period", () => {
	it("counts both edges of the month and leaves transfers out", async () => {
		await spend(1, "2026-02-28");
		await spend(10, "2026-03-01");
		await spend(20, "2026-03-31");
		await spend(100, "2026-04-01");
		await earn(500, "2026-03-31");
		await w.record("Transfer", 50, { from_account_id: account, to_account_id: await w.addAccount(0) });
		assert.deepEqual(await DashboardRepository.getFlowByCurrency(w.db, march.startDate, march.endDate), [{ currency: "RWF", income: 500, expenses: 30 }]);
	});

	it("puts dates saved as UTC times by older versions on the user's own day", async () => {
		await spend(10, "2026-02-28T22:30:00.000Z"); // 00:30 on 1 March in Kigali
		await spend(20, "2026-03-31T22:30:00.000Z"); // 00:30 on 1 April
		const [flow] = await DashboardRepository.getFlowByCurrency(w.db, march.startDate, march.endDate);
		assert.equal(flow.expenses, 10);
		assert.deepEqual((await TransactionRepository.getAll(w.db, march)).map((t) => t.amount), [10]);
	});

	it("includes charges, in the debt's currency", async () => {
		const loan = await w.addLiability(100, "USD");
		await w.record("Expense", 5, { date: "2026-03-05", liability_id: loan, category_id: w.charges });
		assert.deepEqual(await DashboardRepository.getExpensesByCategoryInRange(w.db, march.startDate, march.endDate), [
			{ categoryId: w.charges, category: "Interest & Charges", currency: "USD", total: 5 },
		]);
	});

	it("compares a month in progress with last month up to the same day", async () => {
		await spend(1, "2026-02-28");
		await spend(2, "2026-02-10");
		await spend(4, "2026-03-10");
		const midMonth = await loadHomeData(w.db, new Date(2026, 2, 15));
		assert.equal(midMonth.thisMonth.RWF.expenses, 4);
		assert.equal(midMonth.lastMonthToDate.RWF.expenses, 2);
		// 31 March has no counterpart in February, so all of February counts.
		assert.equal((await loadHomeData(w.db, new Date(2026, 2, 31))).lastMonthToDate.RWF.expenses, 3);
		// January looks back into the previous year.
		await spend(8, "2025-12-05");
		assert.equal((await loadHomeData(w.db, new Date(2026, 0, 6))).lastMonthToDate.RWF.expenses, 8);
	});
});

describe("a person's summary", () => {
	it("counts their income, spending, debts and what they owe, per currency", async () => {
		const [eric, aline] = [await w.addEntity("Eric"), await w.addEntity("Aline")];
		const loan = await w.addLiability(400, "RWF", eric);
		await w.record("Transfer", 100, { from_account_id: account, liability_id: loan });
		await w.addReceivable(70, eric);
		await earn(20, "2026-03-02", { entity_id: eric });
		await spend(5, "2026-03-03", { entity_id: eric });
		await spend(9, "2026-04-03", { entity_id: eric });
		await spend(1, "2026-03-03", { entity_id: aline });
		assert.deepEqual(await loadEntitySummary(w.db, eric, march), {
			RWF: { income: 20, expenses: 5, transactionCount: 2, receivable: 70, liabilityPaid: 100, liabilityTotal: 400 },
		});
	});
});

describe("transaction list", () => {
	it("shows the newest day first and filters by every link", async () => {
		const eric = await w.addEntity();
		const envelope = await w.addEnvelope(100);
		const old = await spend(1, "2026-03-01", { envelope_id: envelope });
		const recent = await spend(2, "2026-03-05", { entity_id: eric });
		const sameDay = await w.record("Income", 3, { date: "2026-03-05", to_account_id: account, category_id: w.salary }, ["bonus"]);
		const ids = async (filter?: Parameters<typeof TransactionRepository.getAll>[1]) =>
			(await TransactionRepository.getAll(w.db, filter)).map((t) => t.id);
		assert.deepEqual(await ids(), [sameDay, recent, old]);
		assert.deepEqual(await ids({ envelopeId: envelope }), [old]);
		assert.deepEqual(await ids({ entityId: eric }), [recent]);
		assert.deepEqual(await ids({ tagId: 1 }), [sameDay]);
		assert.deepEqual(await ids({ transactionTypeId: w.types.Expense, startDate: "2026-03-02" }), [recent]);
		assert.deepEqual(await ids({ accountId: account, endDate: "2026-03-01" }), [old]);
		assert.deepEqual(await ids({ accountId: 999 }), []);
	});

	it("shows recent activity in one currency", async () => {
		const usd = await w.addAccount(10, "USD");
		await spend(1, "2026-03-01");
		await spend(2, "2026-03-02", { from_account_id: usd });
		assert.deepEqual((await TransactionRepository.getRecentInCurrency(w.db, "USD", 5)).map((t) => t.amount), [2]);
		assert.deepEqual((await TransactionRepository.getRecentInCurrency(w.db, "RWF", 5)).map((t) => t.amount), [1]);
	});

	it("describes where the money went", async () => {
		const loan = await w.addLiability(100, "RWF");
		const view = async (id: number) => describeTransaction((await TransactionRepository.getById(w.db, id))!, await loadLookups(w.db));
		const expense = await view(await spend(1, "2026-03-01"));
		assert.deepEqual([expense.kind, expense.title, expense.subtitle, expense.currency], ["expense", "Food & Groceries", "Food & Groceries · Account 1000 RWF", "RWF"]);
		const payment = await view(await w.record("Transfer", 1, { from_account_id: account, liability_id: loan }));
		assert.deepEqual([payment.kind, payment.fromLabel, payment.toLabel], ["transfer", "Account 1000 RWF", "Bank loan"]);
		const charge = await view(await w.record("Expense", 1, { liability_id: loan, category_id: w.charges }));
		assert.equal(charge.fromLabel, "Bank loan (debt)");
	});

	it("leaves the date out of automatic titles, in every format saved so far", async () => {
		const lookups = await loadLookups(w.db);
		const title = (description: string) => describeTransaction({ description } as Transaction, lookups).title;
		for (const date of ["25 Sep 2026", "Sep 25, 2026", "25 sept. 2026", "5 mars 2026"]) assert.equal(title(`Food — ${date}`), "Food", date);
		assert.equal(title("Trip — Kigali"), "Trip — Kigali");
	});
});

describe("moving between envelopes", () => {
	it("offers only other envelopes in the same currency, and only when there is money", async () => {
		const [a, b, usd] = await Promise.all([await w.addEnvelope(10), await w.addEnvelope(0), await w.addEnvelope(10, "USD")].map(w.envelope));
		assert.deepEqual(moveTargets(a, [a, b, usd]), [b]);
		assert.equal(canMoveFrom(a, [a, b, usd]), true);
		assert.equal(canMoveFrom(b, [a, b, usd]), false);
		assert.equal(canMoveFrom(usd, [a, b, usd]), false);
	});
});
