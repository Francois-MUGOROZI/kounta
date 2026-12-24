// Default account, asset and liability types
export const DEFAULT_ACCOUNT_TYPES = ["Bank Account", "Mobile Money", "Cash"];
export const DEFAULT_ASSET_TYPES = [
	"Real Estate",
	"Vehicle",
	"Investments",
	"Crypto",
	"Business",
	"Intangible Assets",
	"Valuables",
	"Livestock",
	"Other",
];
/** For expenses that fell due unpaid, e.g. missed rent. Picking it on a new liability also records the expense. */
export const UNPAID_EXPENSE_TYPE = "Unpaid Expense";
/** Matches the type above, and a user's own wording such as "Unpaid bills". */
export const isUnpaidExpenseType = (name?: string | null) => /^unpaid/i.test(name ?? "");
export const DEFAULT_LIABILITY_TYPES = ["Loan", "Credit Card", "Held for Others", UNPAID_EXPENSE_TYPE];
