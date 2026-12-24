import { useState } from "react";
import { useDatabase, clearDatabase } from "../database";

export const useClearDatabase = () => {
	const db = useDatabase();
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const clear = async () => {
		setLoading(true);
		setError(null);
		try {
			await clearDatabase(db);
		} catch (e: any) {
			setError(e?.message || "Failed to clear data");
			throw e;
		} finally {
			setLoading(false);
		}
	};

	return { clear, loading, error };
};
