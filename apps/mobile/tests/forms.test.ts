import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildLiability, loanCharge, validateLiability, type LiabilityDraft } from "../components/liabilityDraft";
import { alignCurrency, buildTransaction, typableDecimals, validateDraft, type CurrencyField, type TransactionDraft, type TransferDirection } from "../components/transaction/transactionDraft";
import { groupDigits, sanitizeAmount } from "../utils/amountInput";

describe("amount input", () => {
	it("keeps only what the currency allows", () => {
		assert.equal(sanitizeAmount("1,234.567", 2), "1234.56");
		assert.equal(sanitizeAmount("1,234.567", 0), "1234");
		assert.equal(sanitizeAmount("1.234", 3), "1.234");
		assert.equal(sanitizeAmount("1.2.3", 2), "1.23");
		assert.equal(sanitizeAmount("-50 RWF", 0), "50");
		assert.equal(sanitizeAmount("007", 0), "7");
		assert.equal(sanitizeAmount("0.", 2), "0.");
		assert.equal(sanitizeAmount("", 2), "");
	});

	it("groups digits for display without changing the number", () => {
		assert.equal(groupDigits("1234567.5"), "1,234,567.5");
		assert.equal(groupDigits("999"), "999");
		assert.equal(groupDigits(".5"), "0.5");
		for (const raw of ["1234567", "0.05", "1200.40"]) assert.equal(sanitizeAmount(groupDigits(raw), 2), raw);
	});
});

describe("transaction form", () => {
	// Every field is filled in, as if the user tried each option before settling.
	const draft = (over: Partial<TransactionDraft> = {}): TransactionDraft => ({
		type: "Expense", direction: "account-to-account", amount: "12.50", description: " Lunch ", date: "2026-03-01",
		categoryId: 1, fromAccountId: 2, toAccountId: 3, assetId: 4, receivableId: 5, envelopeId: 6, liabilityId: 7, entityId: 8,
		liabilityLocked: false, receivableLocked: false, ...over,
	});
	const links = (over: Partial<TransactionDraft>) => {
		const { description, amount, date, transaction_type_id, ...rest } = buildTransaction(draft(over), 9);
		return Object.fromEntries(Object.entries(rest).filter(([, v]) => v != null));
	};

	it("saves the typed values", () => {
		const tx = buildTransaction(draft(), 9);
		assert.deepEqual([tx.amount, tx.description, tx.date, tx.transaction_type_id], [12.5, "Lunch", "2026-03-01", 9]);
	});

	it("sends money the right way for each type, ignoring leftover picks", () => {
		assert.deepEqual(links({ type: "Expense" }), { category_id: 1, from_account_id: 2, asset_id: 4, envelope_id: 6, entity_id: 8 });
		assert.deepEqual(links({ type: "Income" }), { category_id: 1, to_account_id: 3, asset_id: 4, entity_id: 8 });
		assert.deepEqual(links({ type: "Expense", liabilityLocked: true }), { category_id: 1, asset_id: 4, liability_id: 7, entity_id: 8 });
		assert.deepEqual(links({ type: "Income", receivableLocked: true }), { category_id: 1, to_account_id: 3, receivable_id: 5 });
		const transfers: Record<TransferDirection, object> = {
			"account-to-account": { from_account_id: 2, to_account_id: 3 },
			"account-to-asset": { from_account_id: 2, asset_id: 4 },
			"asset-to-account": { to_account_id: 3, asset_id: 4 },
			"reinvest-into-asset": { asset_id: 4 },
			"account-to-receivable": { from_account_id: 2, receivable_id: 5 },
			"receivable-to-account": { to_account_id: 3, receivable_id: 5 },
			"account-to-liability": { from_account_id: 2, liability_id: 7 },
		};
		for (const [direction, expected] of Object.entries(transfers)) {
			assert.deepEqual(links({ type: "Transfer", direction: direction as TransferDirection }), expected, direction);
		}
	});

	it("asks for what's missing", () => {
		const empty = { categoryId: null, fromAccountId: null, toAccountId: null, assetId: null, receivableId: null, liabilityId: null };
		const missing = (over: Partial<TransactionDraft>) => Object.keys(validateDraft(draft({ ...empty, ...over })));
		assert.deepEqual(validateDraft(draft()), {});
		assert.deepEqual(missing({ type: "Expense" }), ["category", "account"]);
		assert.deepEqual(missing({ type: "Income" }), ["category", "account"]);
		assert.deepEqual(missing({ type: "Transfer" }), ["from", "to"]);
		assert.deepEqual(missing({ type: "Transfer", direction: "account-to-asset" }), ["from", "asset"]);
		assert.deepEqual(missing({ type: "Transfer", direction: "receivable-to-account" }), ["to", "receivable"]);
		assert.deepEqual(missing({ type: "Transfer", direction: "account-to-liability" }), ["from", "liability"]);
		assert.deepEqual(missing({ type: "Expense", liabilityLocked: true, liabilityId: 7, categoryId: 1 }), []);
		for (const amount of ["", "0", "0.00", "."]) assert.ok(validateDraft(draft({ amount })).amount, amount);
		assert.ok(validateDraft(draft({ type: "Transfer", fromAccountId: 2, toAccountId: 2 })).to);
	});
});

describe("one currency per transaction, in the form", () => {
	// Odd ids are RWF and even ids are USD, whatever the field. 99 hasn't loaded yet.
	const currencyOf = (_: CurrencyField, id: number) => (id === 99 ? undefined : id % 2 ? "RWF" : "USD");
	const empty: TransactionDraft = {
		type: "Expense", direction: "account-to-account", amount: "10", description: "", date: "2026-03-01",
		categoryId: 1, fromAccountId: null, toAccountId: null, assetId: null, receivableId: null, envelopeId: null,
		liabilityId: null, entityId: null, liabilityLocked: false, receivableLocked: false,
	};
	const align = (over: Partial<TransactionDraft>, ...locked: CurrencyField[]) =>
		alignCurrency({ ...empty, ...over }, currencyOf, (field) => locked.includes(field));

	it("ignores the remembered account when the form opens from an envelope in another currency", () => {
		const { draft, currency, requiredFor } = align({ envelopeId: 1, fromAccountId: 2 }, "envelopeId");
		assert.deepEqual([draft.envelopeId, draft.fromAccountId, currency], [1, null, "RWF"]);
		assert.equal(requiredFor("fromAccountId"), "RWF");
		assert.deepEqual(Object.keys(validateDraft(draft, currency)), ["account"]);
	});

	it("does the same for a receivable, an asset and a liability opened from their own page", () => {
		const salary = align({ type: "Income", receivableId: 1, receivableLocked: true, toAccountId: 2 }, "receivableId");
		assert.deepEqual([salary.draft.toAccountId, salary.currency], [null, "RWF"]);
		const lend = align({ type: "Transfer", direction: "account-to-receivable", receivableId: 1, fromAccountId: 2 }, "receivableId");
		assert.deepEqual([lend.draft.fromAccountId, lend.currency], [null, "RWF"]);
		const withdraw = align({ type: "Transfer", direction: "asset-to-account", assetId: 1, toAccountId: 2 }, "assetId");
		assert.deepEqual([withdraw.draft.toAccountId, withdraw.currency], [null, "RWF"]);
		const repay = align({ type: "Transfer", direction: "account-to-liability", liabilityId: 1, fromAccountId: 2 }, "liabilityId");
		assert.deepEqual([repay.draft.fromAccountId, repay.currency], [null, "RWF"]);
	});

	it("lets the first pick decide, and drops later ones that no longer match", () => {
		const { draft, currency, requiredFor } = align({ fromAccountId: 2, envelopeId: 1, assetId: 1 });
		assert.deepEqual([draft.fromAccountId, draft.envelopeId, draft.assetId, currency], [2, null, null, "USD"]);
		// The first field stays open, so the user can still switch currency.
		assert.equal(requiredFor("fromAccountId"), undefined);
		assert.equal(requiredFor("envelopeId"), "USD");
		const transfer = align({ type: "Transfer", fromAccountId: 1, toAccountId: 2 });
		assert.deepEqual([transfer.draft.toAccountId, transfer.requiredFor("toAccountId")], [null, "RWF"]);
	});

	it("keeps every pick that matches", () => {
		for (const over of [
			{ fromAccountId: 1, envelopeId: 3, assetId: 5 },
			{ type: "Income", toAccountId: 1, assetId: 3 },
			{ type: "Transfer", fromAccountId: 1, toAccountId: 3 },
			{ type: "Transfer", direction: "receivable-to-account", receivableId: 1, toAccountId: 3 },
		] as Partial<TransactionDraft>[]) {
			assert.deepEqual(align(over).draft, { ...empty, ...over });
		}
	});

	it("doesn't decide from fields that aren't shown or haven't loaded", () => {
		const charge = align({ liabilityId: 1, liabilityLocked: true, fromAccountId: 2 }, "liabilityId");
		assert.equal(charge.currency, "RWF");
		assert.equal(align({ type: "Income", fromAccountId: 2, envelopeId: 2, toAccountId: 1 }).currency, "RWF");
		assert.equal(align({ fromAccountId: 99, envelopeId: 1 }).draft.fromAccountId, 99);
		assert.equal(align({}).currency, undefined);
	});

	it("keeps the dot when decimals are typed before a USD account is picked", () => {
		assert.equal(sanitizeAmount("12.50", typableDecimals(["RWF", "USD"])), "12.50");
		// With only RWF accounts there is nothing to keep it for.
		assert.equal(typableDecimals(["RWF"]), 0);
		assert.equal(typableDecimals([]), 0);
	});

	it("asks to correct decimals typed before switching to a currency without them", () => {
		const amountError = (amount: string, currency: string, over: Partial<TransactionDraft> = {}) =>
			validateDraft({ ...empty, fromAccountId: 1, amount, ...over }, currency).amount;
		assert.match(amountError("12.50", "RWF")!, /RWF amounts don't have decimals/);
		assert.match(amountError("1.234", "USD")!, /at most 2 decimals/);
		for (const [amount, currency] of [["12.00", "RWF"], ["12.50", "USD"], ["0.29", "USD"], ["1.234", "KWD"], ["999999999999", "RWF"]]) {
			assert.equal(amountError(amount, currency), undefined, `${amount} ${currency}`);
		}
		// A lent amount must equal the saved principal, even an odd one.
		const lend = { type: "Transfer", direction: "account-to-receivable", receivableId: 1 } as const;
		assert.equal(amountError("12.50", "RWF", lend), undefined);
	});
});

describe("new liability form", () => {
	const today = "2026-03-10";
	const draft = (over: Partial<LiabilityDraft> = {}): LiabilityDraft => ({
		name: " Loan ", typeId: 1, unpaid: false, currency: "USD", total: "100.10", balance: "", accountId: null, cash: "",
		chargeCategoryId: null, expenseCategoryId: null, dueDate: today, entityId: null, notes: " ", ...over,
	});
	const errors = (over: Partial<LiabilityDraft>) => Object.keys(validateLiability(draft(over), today));

	it("treats an empty balance as nothing repaid yet", () => {
		assert.deepEqual(errors({}), []);
		assert.equal(buildLiability(draft()).current_balance, 100.1);
		assert.equal(buildLiability(draft({ balance: "40" })).current_balance, 40);
		assert.equal(buildLiability(draft({ balance: "0" })).current_balance, 0);
		assert.deepEqual(errors({ balance: "100.11" }), ["balance"]);
	});

	it("records the cash received and the extra as a charge", () => {
		const loan = { accountId: 5, cash: "100", chargeCategoryId: 9 };
		assert.equal(loanCharge(draft(loan)), 0.1);
		const { account_id, cash_received, charge_category_id, current_balance } = buildLiability(draft({ ...loan, balance: "3" }));
		assert.deepEqual([account_id, cash_received, charge_category_id, current_balance], [5, 100, 9, 100.1]);
		assert.equal(buildLiability(draft({ ...loan, cash: "100.10" })).charge_category_id, null);
		assert.deepEqual(errors({ ...loan, chargeCategoryId: null }), ["chargeCategory"]);
		assert.deepEqual(errors({ ...loan, cash: "" }), ["cash"]);
		assert.deepEqual(errors({ ...loan, cash: "101" }), ["cash"]);
	});

	it("needs a category and a due date that has arrived for an unpaid expense", () => {
		assert.deepEqual(errors({ unpaid: true, dueDate: "2026-03-11" }), ["expenseCategory", "dueDate"]);
		const values = buildLiability(draft({ unpaid: true, expenseCategoryId: 7, accountId: 5, cash: "1" }));
		assert.deepEqual(values.unpaid_expense, { categoryId: 7, dueDate: today });
		assert.equal(values.account_id, undefined);
	});

	it("doesn't accept decimals in a currency without them", () => {
		assert.deepEqual(errors({ currency: "RWF" }), ["total"]);
		assert.deepEqual(errors({ currency: "RWF", total: "100", balance: "50.5" }), ["balance"]);
		assert.deepEqual(errors({ currency: "RWF", total: "100", accountId: 5, cash: "99.5", chargeCategoryId: 9 }), ["cash"]);
		assert.deepEqual(errors({ currency: "RWF", total: "100", balance: "50" }), []);
	});

	it("needs a name, type, currency and amount", () => {
		assert.deepEqual(errors({ name: " ", typeId: null, currency: null, total: "0" }), ["name", "type", "currency", "total"]);
	});
});
