/**
 * Names under which settings are saved on users' phones. Renaming one silently
 * resets that setting for everyone who updates, so add new keys instead.
 */
export const STORAGE_KEYS = {
	theme: "appThemePreference",
	/** Older builds stored an explicit "light" | "dark" under this key. */
	legacyTheme: "appTheme",
	currencyDisplay: "currencyDisplay",
	activeCurrency: "activeCurrency",
	lastBackup: "lastBackupAt",
	hasInitialized: "hasInitialized",
} as const;
