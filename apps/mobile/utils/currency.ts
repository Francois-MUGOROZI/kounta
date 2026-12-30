/**
 * Currency formatting utility functions
 */
import { getCurrencyByCode, getCurrencySymbol } from "../constants/currencies";

const formatters = new Map<string, Intl.NumberFormat>();

const getFormatter = (decimals: number) => {
	const key = String(decimals);
	let formatter = formatters.get(key);
	if (!formatter) {
		formatter = new Intl.NumberFormat("en-US", {
			minimumFractionDigits: decimals,
			maximumFractionDigits: decimals,
		});
		formatters.set(key, formatter);
	}
	return formatter;
};

export const getCurrencyDecimals = (currency: string): number =>
	getCurrencyByCode(currency)?.decimalPlaces ?? 2;

/** Why a typed amount doesn't fit its currency, e.g. "12.50" typed before switching to RWF. */
export const decimalsError = (typed: string, currency: string): string | undefined => {
	const decimals = getCurrencyDecimals(currency);
	if (Number(Number(typed).toFixed(decimals)) === Number(typed)) return undefined;
	return decimals === 0
		? `${currency} amounts don't have decimals`
		: `${currency} amounts have at most ${decimals} decimals`;
};

/**
 * How amounts name their currency: "standard" uses the ISO code ("RWF 1,250",
 * "USD 19.00"); "short" uses the local symbol ("RF 1,250", "$19.00").
 * Set from the user's preference by PreferencesProvider.
 */
export type CurrencyDisplay = "standard" | "short";

let currencyDisplay: CurrencyDisplay = "standard";

export const setCurrencyDisplay = (mode: CurrencyDisplay) => {
	currencyDisplay = mode;
};

/** The currency's label in the current display mode, e.g. "RWF" or "RF". */
export const currencyLabel = (currency: string): string =>
	currencyDisplay === "short" ? getCurrencySymbol(currency) : currency;

/** Labels made of letters ("RWF", "KSh") read better with a space. */
const symbolPrefix = (currency: string) => {
	const label = currencyLabel(currency);
	return /[A-Za-z.]$/.test(label) ? `${label} ` : label;
};

/** Number only, grouped and rounded to the currency's precision. */
export const formatNumber = (amount: number, currency: string): string =>
	getFormatter(getCurrencyDecimals(currency)).format(Math.abs(amount || 0));

/** -1, 0 or 1 for the amount as displayed, so a value that rounds to zero gets no sign. */
const displayedSign = (value: number, currency: string) =>
	Math.sign(Number(value.toFixed(getCurrencyDecimals(currency))));

/**
 * Formats an amount with the currency symbol, e.g. "RWF 1,250" or "-$19.50".
 */
export const formatAmount = (amount: number, currency: string): string => {
	const value = Number(amount) || 0;
	const sign = displayedSign(value, currency) < 0 ? "-" : "";
	return `${sign}${symbolPrefix(currency)}${formatNumber(value, currency)}`;
};

/** Signed amount for display, e.g. "+RWF 1,250" / "-RWF 1,250". */
export const formatSignedAmount = (amount: number, currency: string): string => {
	const value = Number(amount) || 0;
	const sign = ["-", "", "+"][displayedSign(value, currency) + 1];
	return `${sign}${symbolPrefix(currency)}${formatNumber(value, currency)}`;
};

/** Compact amount for tight spaces, e.g. "RWF 1.2M". */
export const formatCompactAmount = (amount: number, currency: string): string => {
	const value = Number(amount) || 0;
	const abs = Math.abs(value);
	const sign = value < 0 ? "-" : "";
	const units: [number, string][] = [
		[1e9, "B"],
		[1e6, "M"],
		[1e3, "K"],
	];
	for (const [size, suffix] of units) {
		// 999,500 and up already rounds to 1M, not 1000K.
		if (abs >= (size > 1e3 ? size * 0.9995 : size)) {
			const scaled = abs / size;
			const text = scaled >= 100 ? scaled.toFixed(0) : scaled.toFixed(1).replace(/\.0$/, "");
			return `${sign}${symbolPrefix(currency)}${text}${suffix}`;
		}
	}
	return formatAmount(value, currency);
};

/**
 * Formats an amount with currency symbol and sign for transactions
 * @param isIncome - Whether this is an income transaction
 * @param isTransfer - Transfers are shown without a sign
 */
export const formatTransactionAmount = (
	amount: number,
	currency: string,
	isIncome: boolean,
	isTransfer: boolean
): string => {
	const sign = isTransfer ? "" : isIncome ? "+" : "-";
	return `${sign}${symbolPrefix(currency)}${formatNumber(amount, currency)}`;
};
