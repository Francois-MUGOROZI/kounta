import type { LiabilityFormValues } from "./LiabilityFormSheet";
import { decimalsError } from "../utils/currency";
import { roundMoney } from "../utils/money";

/** What the form holds for a new liability before it is saved. */
export interface LiabilityDraft {
	name: string;
	typeId: number | null;
	/** The chosen type records an expense that fell due unpaid. */
	unpaid: boolean;
	currency: string | null;
	total: string;
	/** Still owed; empty means nothing has been repaid yet. */
	balance: string;
	accountId: number | null;
	cash: string;
	chargeCategoryId: number | null;
	expenseCategoryId: number | null;
	dueDate: string;
	entityId: number | null;
	notes: string;
}

const isPositive = (text: string) => Number(text) > 0;

/** What's owed above the cash that reached the account, recorded as a charge. */
export const loanCharge = (d: Pick<LiabilityDraft, "accountId" | "total" | "cash">): number =>
	d.accountId && isPositive(d.cash) && Number(d.total) > Number(d.cash)
		? roundMoney(Number(d.total) - Number(d.cash))
		: 0;

export const validateLiability = (d: LiabilityDraft, today: string): Record<string, string> => {
	const e: Record<string, string> = {};
	if (!d.name.trim()) e.name = "Give the liability a name";
	if (!d.typeId) e.type = "Choose a type";
	if (!d.currency) e.currency = "Choose a currency";
	if (!isPositive(d.total)) e.total = d.unpaid ? "Enter the amount you didn't pay" : "Enter the total to repay";
	if (d.unpaid) {
		if (!d.expenseCategoryId) e.expenseCategory = "Choose a category";
		if (d.dueDate > today) e.dueDate = "It isn't owed until this date arrives";
	} else if (d.accountId) {
		if (!isPositive(d.cash)) e.cash = "Enter the cash you received";
		else if (!e.total && Number(d.cash) > Number(d.total)) e.cash = "Can't be more than the total to repay";
		else if (loanCharge(d) > 0 && !d.chargeCategoryId) e.chargeCategory = "Choose a category for the extra";
	} else if (d.balance !== "") {
		if (isNaN(Number(d.balance))) e.balance = "Enter a valid amount";
		else if (!e.total && Number(d.balance) > Number(d.total)) e.balance = "Can't be more than the total to repay";
	}
	if (d.currency) {
		const typed: Record<string, string> = d.unpaid
			? { total: d.total }
			: d.accountId
				? { total: d.total, cash: d.cash }
				: { total: d.total, balance: d.balance };
		for (const [field, text] of Object.entries(typed)) {
			const wrong = decimalsError(text, d.currency);
			if (wrong && !e[field]) e[field] = wrong;
		}
	}
	return e;
};

/** The values a valid draft saves. */
export const buildLiability = (d: LiabilityDraft): LiabilityFormValues => ({
	name: d.name.trim(),
	liability_type_id: d.typeId!,
	currency: d.currency!,
	total_amount: Number(d.total),
	current_balance: d.unpaid || d.balance === "" || d.accountId ? Number(d.total) : Number(d.balance),
	notes: d.notes.trim() || null,
	entity_id: d.entityId,
	...(d.unpaid
		? { unpaid_expense: { categoryId: d.expenseCategoryId!, dueDate: d.dueDate } }
		: {
				account_id: d.accountId,
				cash_received: d.accountId ? Number(d.cash) : null,
				charge_category_id: loanCharge(d) > 0 ? d.chargeCategoryId : null,
			}),
});
