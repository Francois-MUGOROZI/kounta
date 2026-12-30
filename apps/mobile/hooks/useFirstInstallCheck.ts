import { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { STORAGE_KEYS } from "../constants/storageKeys";

export const useFirstInstallCheck = () => {
	const [isFirstInstall, setIsFirstInstall] = useState<boolean | null>(null);
	const [checking, setChecking] = useState(true);

	useEffect(() => {
		const checkFirstInstall = async () => {
			try {
				const flag = await AsyncStorage.getItem(STORAGE_KEYS.hasInitialized);
				setIsFirstInstall(!flag);
			} finally {
				setChecking(false);
			}
		};
		checkFirstInstall();
	}, []);

	const markInitialized = async () => {
		await AsyncStorage.setItem(STORAGE_KEYS.hasInitialized, "true");
		setIsFirstInstall(false);
	};

	return { isFirstInstall, checking, markInitialized };
};
