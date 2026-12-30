import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { getCategoryIcon } from "../constants/categoryIcons";
import { periodRange } from "../constants/periods";
import { getAssetTypeIcon, getLiabilityTypeIcon } from "../constants/typeIcons";
import type { Asset, Envelope, Liability, Transaction } from "../types";
import { assetGain } from "../utils/asset";
import { formatAmount, formatCompactAmount, formatSignedAmount, formatTransactionAmount, setCurrencyDisplay } from "../utils/currency";
import { addMonths, daysUntil, formatDayHeading, formatShortDate, monthRange, parseLocalDate, toDayKey, toLocalISODate } from "../utils/date";
import { envelopeTone } from "../utils/envelope";
import { maskAccountNumber } from "../utils/format";
import { liabilityBreakdown, repaidRatio } from "../utils/liability";
import { roundMoney } from "../utils/money";
import { calcPercentChange, formatPercent } from "../utils/percent";
import { getCashRatioBadge } from "../utils/ratio";

afterEach(() => {
	setCurrencyDisplay("standard");
	mock.timers.reset();
});

describe("amounts", () => {
	it("use each currency's own decimals", () => {
		assert.equal(formatAmount(1250, "RWF"), "RWF 1,250");
		assert.equal(formatAmount(19.5, "USD"), "USD 19.50");
		assert.equal(formatAmount(1.2345, "KWD"), "KWD 1.235");
		assert.equal(formatAmount(-19.5, "USD"), "-USD 19.50");
		assert.equal(formatAmount(5, "XYZ"), "XYZ 5.00");
		assert.equal(formatAmount(NaN, "USD"), "USD 0.00");
	});

	it("use local symbols when chosen", () => {
		setCurrencyDisplay("short");
		assert.equal(formatAmount(1250, "RWF"), "RF 1,250");
		assert.equal(formatAmount(-19.5, "USD"), "-$19.50");
	});

	it("show a sign only when there is something to sign", () => {
		assert.equal(formatSignedAmount(5, "USD"), "+USD 5.00");
		assert.equal(formatSignedAmount(0, "USD"), "USD 0.00");
		// Leftover from adding decimals, far below one cent.
		assert.equal(formatAmount(-2.7e-17, "USD"), "USD 0.00");
		assert.equal(formatSignedAmount(5.5e-17, "USD"), "USD 0.00");
		assert.equal(formatTransactionAmount(5, "USD", true, false), "+USD 5.00");
		assert.equal(formatTransactionAmount(5, "USD", false, false), "-USD 5.00");
		assert.equal(formatTransactionAmount(5, "USD", false, true), "USD 5.00");
	});

	it("shorten large numbers", () => {
		assert.equal(formatCompactAmount(1_250_000, "RWF"), "RWF 1.3M");
		assert.equal(formatCompactAmount(-2000, "RWF"), "-RWF 2K");
		assert.equal(formatCompactAmount(250_000_000, "RWF"), "RWF 250M");
		assert.equal(formatCompactAmount(999, "RWF"), "RWF 999");
		assert.equal(formatCompactAmount(999_999, "RWF"), "RWF 1M");
	});

	it("round away floating point crumbs and nothing a user could type", () => {
		assert.equal(roundMoney(0.1 + 0.2), 0.3);
		assert.equal(roundMoney(-(0.3 - 0.2)), -0.1);
		for (const amount of [0.001, 1.005, 12.345, 999_999_999_999, 123_456_789.012]) assert.equal(roundMoney(amount), amount);
	});
});

describe("dates", () => {
	it("are the user's calendar day, also just after midnight and for old UTC values", () => {
		assert.equal(toLocalISODate(new Date(2026, 0, 1, 0, 5)), "2026-01-01");
		assert.equal(toDayKey("2026-01-01"), "2026-01-01");
		assert.equal(toDayKey("2025-12-31T22:30:00.000Z"), "2026-01-01");
		assert.ok(isNaN(parseLocalDate(null).getTime()));
		assert.equal(formatShortDate("nonsense"), "—");
	});

	it("handle month lengths and year ends", () => {
		assert.deepEqual(monthRange(new Date(2028, 1, 10)), { startDate: "2028-02-01", endDate: "2028-02-29" });
		assert.equal(toLocalISODate(addMonths(new Date(2026, 0, 31), 1)), "2026-02-01");
		assert.equal(toLocalISODate(addMonths(new Date(2026, 0, 31), -1)), "2025-12-01");
	});

	it("give each period its full range", () => {
		mock.timers.enable({ apis: ["Date"], now: new Date(2026, 0, 31, 23, 30) });
		assert.deepEqual(periodRange("this-month"), { startDate: "2026-01-01", endDate: "2026-01-31" });
		assert.deepEqual(periodRange("last-month"), { startDate: "2025-12-01", endDate: "2025-12-31" });
		assert.deepEqual(periodRange("this-year"), { startDate: "2026-01-01", endDate: "2026-12-31" });
		assert.ok(periodRange("all").startDate < "1970-01-01" && periodRange("all").endDate > "2100-01-01");
		assert.equal(daysUntil("2026-02-01"), 1);
		assert.equal(daysUntil("2026-01-30"), -1);
		assert.equal(formatDayHeading("2026-01-31"), "Today");
		assert.equal(formatDayHeading("2026-01-30"), "Yesterday");
		assert.equal(formatDayHeading("2025-12-31"), "Wed, 31 Dec 2025");
	});
});

describe("liability breakdown", () => {
	const typeName = (id: number) => ({ 1: "Income", 2: "Expense", 3: "Transfer" })[id];
	const liability = (total_amount: number, current_balance: number) => ({ id: 1, total_amount, current_balance }) as Liability;
	let id = 0;
	const row = (kind: "borrow" | "charge" | "repay", amount: number, date: string) =>
		({
			id: ++id, liability_id: 1, amount, date,
			transaction_type_id: kind === "charge" ? 2 : 3,
			to_account_id: kind === "borrow" ? 9 : null,
			from_account_id: kind === "repay" ? 9 : null,
		}) as Transaction;

	it("applies payments to charges first, then to what was borrowed", () => {
		const rows = [row("repay", 80, "2026-02-01"), row("borrow", 500, "2026-01-01"), row("charge", 50, "2026-01-01")];
		assert.deepEqual(liabilityBreakdown(liability(550, 470), rows, typeName), {
			borrowed: 500, charges: 50, paidBack: 80, principalLeft: 470, chargesLeft: 0,
		});
	});

	it("doesn't let a payment cover a charge added later", () => {
		const rows = [row("borrow", 500, "2026-01-01"), row("repay", 100, "2026-02-01"), row("charge", 50, "2026-03-01")];
		const result = liabilityBreakdown(liability(550, 450), rows, typeName);
		assert.deepEqual([result.principalLeft, result.chargesLeft], [400, 50]);
	});

	it("treats a debt from before it was tracked as borrowed", () => {
		assert.deepEqual(liabilityBreakdown(liability(300, 120), [], typeName), {
			borrowed: 300, charges: 0, paidBack: 180, principalLeft: 120, chargesLeft: 0,
		});
		assert.equal(repaidRatio(liability(300, 120)), 0.6);
		assert.equal(repaidRatio(liability(0, 0)), 0);
	});
});

describe("indicators", () => {
	it("asset gain counts money taken out", () => {
		const asset = { initial_cost: 300, contributions: 100, withdrawals: 200, current_valuation: 300 } as Asset;
		assert.deepEqual(assetGain(asset), { invested: 400, gain: 100, pct: "+25.0%" });
		assert.equal(formatPercent(calcPercentChange(10, 0)), null);
	});

	it("envelopes warn when nearly empty and alarm when overspent", () => {
		const tone = (current_balance: number) => envelopeTone({ total_amount: 100, current_balance } as Envelope);
		assert.deepEqual([tone(-1), tone(0), tone(19), tone(20)], ["expense", "warning", "warning", "primary"]);
	});

	it("cash ratio follows the sign of cash, with or without debts", () => {
		const badge = (cash: number, debts: number) => [getCashRatioBadge(cash, debts).label, getCashRatioBadge(cash, debts).tone];
		assert.deepEqual(badge(100, 0), ["Debt-free", "positive"]);
		assert.deepEqual(badge(0, 0), ["Debt-free", "zero"]);
		assert.deepEqual(badge(-1, 0), ["Overdrawn", "negative"]);
		assert.deepEqual(badge(150, 100), ["1.5x cash", "positive"]);
		assert.deepEqual(badge(1, 100), ["<0.1x cash", "positive"]);
		assert.deepEqual(badge(-150, 100), ["-1.5x cash", "negative"]);
		assert.deepEqual(badge(100_000, 1), ["99+x cash", "positive"]);
	});

	it("account numbers show only their last four digits", () => {
		assert.equal(maskAccountNumber("0001 2345 6789"), "•••• 6789");
		assert.equal(maskAccountNumber(null), "");
	});

	it("icons match whole words, so similar names don't collide", () => {
		assert.equal(getCategoryIcon("Healthcare"), "heart-pulse");
		assert.equal(getCategoryIcon("Car wash"), "car-outline");
		assert.equal(getAssetTypeIcon("Livestock"), "cow");
		assert.equal(getLiabilityTypeIcon("Credit Card"), "credit-card-outline");
	});
});
