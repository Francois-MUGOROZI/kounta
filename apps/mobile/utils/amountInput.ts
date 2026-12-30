/** Keeps digits and at most one decimal separator, capped at `decimals`. */
export const sanitizeAmount = (text: string, decimals: number): string => {
	let cleaned = text.replace(/[^0-9.]/g, "");
	const firstDot = cleaned.indexOf(".");
	if (firstDot !== -1) {
		cleaned =
			cleaned.slice(0, firstDot + 1) +
			cleaned.slice(firstDot + 1).replace(/\./g, "");
		if (decimals === 0) {
			cleaned = cleaned.slice(0, firstDot);
		} else {
			const [int, frac] = cleaned.split(".");
			cleaned = `${int}.${frac.slice(0, decimals)}`;
		}
	}
	// Drop leading zeros ("007" -> "7") but keep "0." while typing decimals.
	cleaned = cleaned.replace(/^0+(?=\d)/, "");
	return cleaned.slice(0, 15);
};

/** "1234.5" -> "1,234.5", for display while typing. */
export const groupDigits = (raw: string) => {
	if (!raw) return "";
	const [int, frac] = raw.split(".");
	const grouped = (int || "0").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
	return frac !== undefined ? `${grouped}.${frac}` : grouped;
};
