// Money owed by the user (liabilities) and to the user (receivables).
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { LiabilityRepository } from "../repositories/LiabilityRepository";
import { LiabilityTypeRepository } from "../repositories/LiabilityTypeRepository";
import { ReceivableRepository } from "../repositories/ReceivableRepository";
import { TransactionRepository } from "../repositories/TransactionRepository";
import { addMonths, toLocalISODate } from "../utils/date";
import { createWorld, moneySnapshot, type World } from "./setup/world";

let w: World;
let account: number;
beforeEach(async () => {
	w = await createWorld();
	account = await w.addAccount(1000);
});

const rejectsCleanly = async (action: () => Promise<unknown>, message: RegExp) => {
	const before = await moneySnapshot(w.db);
	await assert.rejects(action, message);
	assert.deepEqual(await moneySnapshot(w.db), before);
};
const onlyLiability = async () => (await LiabilityRepository.getAll(w.db))[0];

describe("liabilities", () => {
	it("borrowing raises both the account and the debt", async () => {
		const id = await w.addLiability(100);
		await w.record("Transfer", 500, { to_account_id: account, liability_id: id });
		assert.equal((await w.account(account)).current_balance, 1500);
		assert.deepEqual([(await w.liability(id)).total_amount, (await w.liability(id)).current_balance], [600, 600]);
	});

	it("paying back lowers both, and keeps the original amount", async () => {
		const id = await w.addLiability(600);
		await w.record("Transfer", 250, { from_account_id: account, liability_id: id });
		assert.equal((await w.account(account)).current_balance, 750);
		assert.deepEqual([(await w.liability(id)).total_amount, (await w.liability(id)).current_balance], [600, 350]);
	});

	it("a charge raises the debt and touches no account", async () => {
		const id = await w.addLiability(600);
		await w.record("Expense", 60, { liability_id: id, category_id: w.charges });
		assert.equal((await w.account(account)).current_balance, 1000);
		assert.deepEqual([(await w.liability(id)).total_amount, (await w.liability(id)).current_balance], [660, 660]);
	});

	it("is no longer active once repaid in cents", async () => {
		const usd = await w.addAccount(10, "USD");
		const id = await w.addLiability(0.3, "USD");
		for (let i = 0; i < 3; i++) await w.record("Transfer", 0.1, { from_account_id: usd, liability_id: id });
		assert.equal((await w.liability(id)).current_balance, 0);
		assert.deepEqual(await LiabilityRepository.getActive(w.db), []);
	});

	it("refuses to pay back more than is owed", async () => {
		const id = await w.addLiability(100);
		await rejectsCleanly(() => w.record("Transfer", 101, { from_account_id: account, liability_id: id }), /exceeds what you still owe \(100\).*extra 1 /s);
	});

	it("refuses links that would count the money wrongly", async () => {
		const id = await w.addLiability(100);
		const usd = await w.addAccount(50, "USD");
		const envelope = await w.addEnvelope(100);
		await rejectsCleanly(() => w.record("Income", 10, { to_account_id: account, liability_id: id }), /can't be linked/);
		await rejectsCleanly(() => w.record("Expense", 10, { from_account_id: account, liability_id: id }), /can't use an account/);
		await rejectsCleanly(() => w.record("Expense", 10, { envelope_id: envelope, liability_id: id }), /can't use an envelope/);
		await rejectsCleanly(() => w.record("Transfer", 10, { liability_id: id }), /exactly one account/);
		await rejectsCleanly(() => w.record("Transfer", 10, { from_account_id: usd, liability_id: id }), /USD.*RWF/);
	});

	describe("created with the cash received", () => {
		const loan = (total: number, currency = "RWF") => ({ name: "Quick loan", liability_type_id: 1, currency, total_amount: total, created_at: "2026-03-01" });

		it("records the cash as a transfer and the rest as a charge", async () => {
			await LiabilityRepository.createWithLoan(w.db, loan(550), { accountId: account, cashReceived: 500, chargeCategoryId: w.charges });
			const liability = await onlyLiability();
			assert.deepEqual([liability.total_amount, liability.current_balance], [550, 550]);
			assert.equal((await w.account(account)).current_balance, 1500);
			const rows = await TransactionRepository.getAll(w.db, { liabilityId: liability.id });
			assert.deepEqual(rows.map((t) => [t.transaction_type_id, t.amount]), [[w.types.Expense, 50], [w.types.Transfer, 500]]);
		});

		it("records no charge when nothing is added", async () => {
			await LiabilityRepository.createWithLoan(w.db, loan(500), { accountId: account, cashReceived: 500 });
			assert.equal(await w.countOf("transactions"), 1);
		});

		it("records a charge in exact cents", async () => {
			const usd = await w.addAccount(0, "USD");
			await LiabilityRepository.createWithLoan(w.db, loan(100.1, "USD"), { accountId: usd, cashReceived: 100, chargeCategoryId: w.charges });
			assert.equal((await TransactionRepository.getAll(w.db, { categoryId: w.charges }))[0].amount, 0.1);
			assert.equal((await onlyLiability()).current_balance, 100.1);
		});

		it("saves nothing at all when any part is refused", async () => {
			const usd = await w.addAccount(0, "USD");
			const create = (accountId: number, cashReceived: number, chargeCategoryId?: number) =>
				LiabilityRepository.createWithLoan(w.db, loan(500), { accountId, cashReceived, chargeCategoryId });
			await rejectsCleanly(() => create(usd, 500), /USD.*RWF/);
			await rejectsCleanly(() => create(account, 501), /no more than the total/);
			await rejectsCleanly(() => create(account, 0), /more than 0/);
			await rejectsCleanly(() => create(account, 400), /Choose a category/);
			await rejectsCleanly(() => create(account, 400, 999), /FOREIGN KEY/);
		});
	});

	describe("created for an unpaid expense", () => {
		const rent = { name: "Rent", liability_type_id: 4, currency: "RWF", total_amount: 300, created_at: "2026-03-01" };

		it("counts as spending on its due date, and only once when paid", async () => {
			await LiabilityRepository.createWithUnpaidExpense(w.db, rent, { categoryId: w.food, dueDate: "2026-02-28" });
			const liability = await onlyLiability();
			assert.equal(liability.current_balance, 300);
			assert.equal((await w.account(account)).current_balance, 1000);
			await w.record("Transfer", 300, { from_account_id: account, liability_id: liability.id });
			const expenses = await TransactionRepository.getAll(w.db, { transactionTypeId: w.types.Expense });
			assert.deepEqual(expenses.map((t) => [t.amount, t.date]), [[300, "2026-02-28"]]);
		});

		it("refuses one that isn't due yet or has no amount", async () => {
			const nextMonth = toLocalISODate(addMonths(new Date(), 1));
			await rejectsCleanly(() => LiabilityRepository.createWithUnpaidExpense(w.db, rent, { categoryId: w.food, dueDate: nextMonth }), /due date/);
			await rejectsCleanly(
				() => LiabilityRepository.createWithUnpaidExpense(w.db, { ...rent, total_amount: 0 }, { categoryId: w.food, dueDate: "2026-02-28" }),
				/greater than zero/
			);
		});
	});

	it("always keeps a type for unpaid expenses", async () => {
		const unpaid = (await LiabilityTypeRepository.getAll(w.db)).find((t) => t.name === "Unpaid Expense")!;
		await assert.rejects(LiabilityTypeRepository.update(w.db, unpaid.id, "Missed"), /Unpaid/);
		await LiabilityTypeRepository.update(w.db, unpaid.id, "Unpaid bills");
		await LiabilityTypeRepository.create(w.db, "Unpaid rent");
		await LiabilityTypeRepository.update(w.db, unpaid.id, "Missed");
	});
});

describe("receivables", () => {
	let eric: number;
	beforeEach(async () => {
		eric = await w.addEntity();
	});

	it("a loan starts pending and is owed once the money is sent", async () => {
		await ReceivableRepository.create(w.db, {
			entity_id: eric, title: "Loan", type: "Loan", currency: "RWF", principal: 400, interest_rate: 0,
			current_balance: 0, status: "Active", requires_outflow: true, created_at: "2026-03-01",
		});
		const [created] = await ReceivableRepository.getAll(w.db);
		assert.deepEqual([created.status, created.current_balance], ["Pending", 0]);
		await w.record("Transfer", 400, { from_account_id: account, receivable_id: created.id });
		const lent = await w.receivable(created.id);
		assert.deepEqual([lent.status, lent.current_balance], ["Active", 400]);
		assert.equal((await w.account(account)).current_balance, 600);
	});

	it("money already owed starts active", async () => {
		await ReceivableRepository.create(w.db, {
			entity_id: eric, title: "Deposit", type: "Refundable-Deposit", currency: "RWF", principal: 400, interest_rate: 0,
			current_balance: 0, status: "Pending", requires_outflow: false, created_at: "2026-03-01",
		});
		const [created] = await ReceivableRepository.getAll(w.db);
		assert.deepEqual([created.status, created.current_balance], ["Active", 400]);
	});

	it("is settled by its last repayment, in cents too", async () => {
		const usd = await w.addAccount(0, "USD");
		const id = await w.addReceivable(0.3, eric, { currency: "USD" });
		for (let i = 0; i < 3; i++) {
			assert.equal((await w.receivable(id)).status, "Active");
			await w.record("Transfer", 0.1, { to_account_id: usd, receivable_id: id });
		}
		assert.deepEqual([(await w.receivable(id)).status, (await w.receivable(id)).current_balance], ["Settled", 0]);
		assert.equal((await w.account(usd)).current_balance, 0.3);
	});

	it("earned money is collected as income, money coming back as a transfer", async () => {
		const [loan, salary] = [await w.addReceivable(100, eric), await w.addReceivable(100, eric, { type: "Accrued-Income" })];
		await rejectsCleanly(() => w.record("Income", 50, { to_account_id: account, receivable_id: loan }), /as a Transfer/);
		await rejectsCleanly(() => w.record("Transfer", 50, { to_account_id: account, receivable_id: salary }), /as Income/);
		await w.record("Transfer", 50, { to_account_id: account, receivable_id: loan });
		await w.record("Income", 50, { to_account_id: account, receivable_id: salary, category_id: w.salary });
		assert.equal((await w.account(account)).current_balance, 1100);
	});

	it("puts whoever owes it on every transaction", async () => {
		const id = await w.addReceivable(100, eric);
		const other = await w.addEntity("Aline");
		await rejectsCleanly(() => w.record("Transfer", 10, { to_account_id: account, receivable_id: id, entity_id: other }), /someone else/);
		const tx = await w.record("Transfer", 10, { to_account_id: account, receivable_id: id });
		assert.equal((await TransactionRepository.getById(w.db, tx))!.entity_id, eric);
	});

	it("refuses to collect more than is owed, or on one that isn't active", async () => {
		const id = await w.addReceivable(100, eric);
		await rejectsCleanly(() => w.record("Transfer", 101, { to_account_id: account, receivable_id: id }), /exceeds remaining balance/);
		const salary = await w.addReceivable(100, eric, { type: "Accrued-Income" });
		await rejectsCleanly(() => w.record("Income", 101, { to_account_id: account, receivable_id: salary }), /exceeds what is still owed/);
		await ReceivableRepository.writeOff(w.db, id);
		await rejectsCleanly(() => w.record("Transfer", 10, { to_account_id: account, receivable_id: id }), /Written-Off/);
	});

	it("lends only the full principal, once, on a pending loan", async () => {
		const pending = await w.addReceivable(100, eric, { status: "Pending" });
		await rejectsCleanly(() => w.record("Transfer", 99, { from_account_id: account, receivable_id: pending }), /must equal the principal/);
		await w.record("Transfer", 100, { from_account_id: account, receivable_id: pending });
		await rejectsCleanly(() => w.record("Transfer", 100, { from_account_id: account, receivable_id: pending }), /Pending/);
		const owed = await w.addReceivable(100, eric);
		await rejectsCleanly(() => w.record("Transfer", 100, { from_account_id: account, receivable_id: owed }), /does not require/);
	});

	it("refuses links that would count the money wrongly", async () => {
		const id = await w.addReceivable(100, eric);
		const asset = await w.addAsset();
		await rejectsCleanly(() => w.record("Expense", 10, { from_account_id: account, receivable_id: id }), /can't be linked/);
		await rejectsCleanly(() => w.record("Transfer", 10, { receivable_id: id }), /can't be linked/);
		await rejectsCleanly(() => w.record("Income", 10, { receivable_id: id }), /needs the account/);
		await rejectsCleanly(() => w.record("Transfer", 10, { to_account_id: account, receivable_id: id, asset_id: asset }), /linked to an asset/);
	});
});
