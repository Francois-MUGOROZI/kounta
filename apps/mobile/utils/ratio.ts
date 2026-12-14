export type RatioTone = "negative" | "zero" | "positive";

export interface CashRatioBadge {
	label: string;
	tone: RatioTone;
	accessibilityLabel: string;
}

/**
 * Computes the Cash Ratio (Cash / Debts) for the home Net Worth card.
 * Tone follows sign: negative when cash is overdrawn (< 0), zero when cash is 0,
 * and positive when cash > 0.
 */
export function getCashRatioBadge(cash: number, debts: number): CashRatioBadge {
	if (debts <= 0) {
		if (cash < 0) {
			return {
				label: "Overdrawn",
				tone: "negative",
				accessibilityLabel: "Cash balance is negative",
			};
		}
		if (cash === 0) {
			return {
				label: "Debt-free",
				tone: "zero",
				accessibilityLabel: "No debts, zero cash balance",
			};
		}
		return {
			label: "Debt-free",
			tone: "positive",
			accessibilityLabel: "Debt-free with positive cash balance",
		};
	}

	if (cash === 0) {
		return {
			label: "0.0x cash",
			tone: "zero",
			accessibilityLabel: "Cash ratio: 0.0x debt coverage",
		};
	}

	const ratio = cash / debts;
	const abs = Math.abs(ratio);

	if (cash < 0) {
		const formatted = abs >= 100 ? "-99+x" : abs < 0.1 ? "<0x" : `${ratio.toFixed(1)}x`;
		return {
			label: `${formatted} cash`,
			tone: "negative",
			accessibilityLabel: `Cash ratio: negative ${formatted} debt coverage`,
		};
	}

	const formatted = abs >= 100 ? "99+x" : abs < 0.1 ? "<0.1x" : `${ratio.toFixed(1)}x`;
	return {
		label: `${formatted} cash`,
		tone: "positive",
		accessibilityLabel: `Cash ratio: ${formatted} debt coverage`,
	};
}
