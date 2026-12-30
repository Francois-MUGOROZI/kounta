import type { Transaction } from "../../types";
import { decimalsError, getCurrencyDecimals } from "../../utils/currency";

export type TransactionKindName = "Expense" | "Income" | "Transfer";

export type TransferDirection =
	| "account-to-account"
	| "account-to-asset"
	| "asset-to-account"
	| "reinvest-into-asset"
	| "account-to-receivable"
	| "receivable-to-account"
	| "account-to-liability";

/** What the transaction form holds before it is saved. */
export interface TransactionDraft {
	type: TransactionKindName;
	direction: TransferDirection;
	amount: string;
	description: string;
	date: string;
	categoryId: number | null;
	fromAccountId: number | null;
	toAccountId: number | null;
	assetId: number | null;
	receivableId: number | null;
	envelopeId: number | null;
	liabilityId: number | null;
	entityId: number | null;
	/** The form was opened from a liability's or receivable's own page. */
	liabilityLocked: boolean;
	receivableLocked: boolean;
}

export type DraftErrors = Partial<
	Record<"amount" | "category" | "account" | "from" | "to" | "asset" | "receivable" | "liability", string>
>;

export const directionHasFrom = (direction: TransferDirection) =>
	["account-to-account", "account-to-asset", "account-to-receivable", "account-to-liability"].includes(direction);

const directionHasTo = (direction: TransferDirection) =>
	["account-to-account", "asset-to-account", "receivable-to-account"].includes(direction);

/** Which fields apply to a draft, and so which are shown, required and saved. */
export const draftShape = (
	d: Pick<TransactionDraft, "type" | "direction" | "liabilityId" | "receivableId" | "liabilityLocked" | "receivableLocked">
) => {
	const isTransfer = d.type === "Transfer";
	// An expense on a liability is a charge (interest, fee, penalty): it adds to the debt, no account pays it.
	// Only possible when opened from a liability's page ("Add charge").
	const isLiabilityCharge = d.type === "Expense" && d.liabilityLocked && !!d.liabilityId;
	const isReceivableIncome = d.type === "Income" && d.receivableLocked && !!d.receivableId;
	return {
		isTransfer,
		isLiabilityCharge,
		isReceivableIncome,
		showFrom: isTransfer ? directionHasFrom(d.direction) : d.type === "Expense" && !isLiabilityCharge,
		showTo: isTransfer ? directionHasTo(d.direction) : d.type === "Income",
		showAssetForTransfer:
			isTransfer && ["account-to-asset", "asset-to-account", "reinvest-into-asset"].includes(d.direction),
		showReceivable:
			isReceivableIncome ||
			(isTransfer && ["account-to-receivable", "receivable-to-account"].includes(d.direction)),
		showLiabilityForTransfer: isTransfer && d.direction === "account-to-liability",
	};
};

/** The picks that carry a currency. All of them must be the same one. */
export type CurrencyField = "fromAccountId" | "toAccountId" | "assetId" | "receivableId" | "liabilityId" | "envelopeId";

/**
 * Keeps a draft in one currency. The first pick decides it: a field locked by the
 * screen the form was opened from, otherwise the topmost one filled in. Picks below
 * it in another currency (e.g. the account remembered from last time) are dropped.
 */
export const alignCurrency = (
	d: TransactionDraft,
	currencyOf: (field: CurrencyField, id: number) => string | undefined,
	isLocked: (field: CurrencyField) => boolean
) => {
	const shape = draftShape(d);
	const applies: [CurrencyField, boolean][] = [
		["fromAccountId", shape.showFrom],
		["receivableId", shape.showReceivable],
		["liabilityId", shape.isLiabilityCharge || shape.showLiabilityForTransfer],
		["assetId", shape.showAssetForTransfer],
		["toAccountId", shape.showTo],
		["envelopeId", d.type === "Expense" && !shape.isLiabilityCharge],
		["assetId", !shape.isTransfer && !shape.isReceivableIncome],
	];
	const shown = applies.filter(([, shows]) => shows).map(([field]) => field);
	const order = [...shown.filter(isLocked), ...shown.filter((field) => !isLocked(field))];

	const draft = { ...d };
	let currency: string | undefined;
	let decidedAt = order.length;
	order.forEach((field, i) => {
		const id = d[field];
		const own = id ? currencyOf(field, id) : undefined;
		if (!own) return;
		if (!currency) {
			currency = own;
			decidedAt = i;
		} else if (own !== currency) {
			draft[field] = null;
		}
	});
	return {
		draft,
		/** The currency chosen so far, if any. */
		currency,
		/** The currency a field's options must be in; undefined when it can still be any. */
		requiredFor: (field: CurrencyField) => (order.indexOf(field) > decidedAt ? currency : undefined),
	};
};

/**
 * How many decimals the amount field accepts. The amount is typed before the account
 * is picked, so any of the user's currencies must fit: dropping the dot from "12.50"
 * would leave 1250. `validateDraft` checks it against the final currency.
 */
export const typableDecimals = (currencies: string[]): number => Math.max(0, ...currencies.map(getCurrencyDecimals));

export const validateDraft = (d: TransactionDraft, currency?: string): DraftErrors => {
	const shape = draftShape(d);
	const e: DraftErrors = {};
	const value = Number(d.amount);
	if (!d.amount || isNaN(value) || value <= 0) e.amount = "Enter an amount greater than zero";
	// A lent amount is the receivable's own principal, whatever was saved there.
	else if (currency && !(shape.isTransfer && d.direction === "account-to-receivable")) {
		const wrong = decimalsError(d.amount, currency);
		if (wrong) e.amount = wrong;
	}
	if (shape.isTransfer) {
		if (shape.showFrom && !d.fromAccountId) e.from = "Choose the account money leaves";
		if (shape.showTo && !d.toAccountId) e.to = "Choose the account money goes to";
		if (d.direction === "account-to-account" && d.fromAccountId && d.fromAccountId === d.toAccountId)
			e.to = "Pick a different account";
		if (shape.showAssetForTransfer && !d.assetId) e.asset = "Choose an asset";
		if (shape.showReceivable && !d.receivableId) e.receivable = "Choose a receivable";
		if (shape.showLiabilityForTransfer && !d.liabilityId) e.liability = "Choose a liability";
	} else {
		if (!d.categoryId) e.category = "Choose a category";
		if ((shape.showFrom && !d.fromAccountId) || (shape.showTo && !d.toAccountId)) e.account = "Choose an account";
	}
	return e;
};

/** The transaction a valid draft describes. Leftover picks from fields that no longer apply are dropped. */
export const buildTransaction = (d: TransactionDraft, transactionTypeId: number): Omit<Transaction, "id"> => {
	const shape = draftShape(d);
	const { isTransfer, isLiabilityCharge, isReceivableIncome } = shape;
	const when = (applies: boolean, id: number | null) => (applies ? id ?? undefined : undefined);
	return {
		description: d.description.trim(),
		amount: Number(d.amount),
		transaction_type_id: transactionTypeId,
		from_account_id: when(shape.showFrom, d.fromAccountId),
		to_account_id: when(shape.showTo, d.toAccountId),
		category_id: isTransfer ? null : d.categoryId,
		date: d.date,
		asset_id: when(isTransfer ? shape.showAssetForTransfer : !isReceivableIncome, d.assetId),
		receivable_id: when(shape.showReceivable, d.receivableId),
		liability_id: when(isLiabilityCharge || shape.showLiabilityForTransfer, d.liabilityId),
		envelope_id: when(d.type === "Expense" && !isLiabilityCharge, d.envelopeId),
		// Receivable transactions always take the receivable's entity (set by the repository).
		entity_id: when(!isTransfer && !isReceivableIncome, d.entityId),
	};
};
