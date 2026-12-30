/**
 * Amounts are stored as decimals in binary floating point, where 0.3 - 0.1 is
 * 0.19999999999999998. Rounding every balance as it is written stops such crumbs
 * from adding up, e.g. leaving a repaid debt "owing" 0.00. One digit finer than the
 * most precise currency (3 decimals), so a real amount is never changed.
 */
export const MONEY_DECIMALS = 4;

export const roundMoney = (amount: number): number => {
	const scale = 10 ** MONEY_DECIMALS;
	return Math.round(amount * scale) / scale;
};

/** SQL for a rounded balance, e.g. `current_balance = ${MONEY_SQL("current_balance + ?")}`. */
export const MONEY_SQL = (expression: string) => `ROUND(${expression}, ${MONEY_DECIMALS})`;
