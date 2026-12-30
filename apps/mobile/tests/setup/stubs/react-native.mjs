// Only what non-visual modules use.
const listeners = new Map();

export const DeviceEventEmitter = {
	emit(name, data) {
		for (const listener of [...(listeners.get(name) ?? [])]) listener(data);
	},
	addListener(name, listener) {
		if (!listeners.has(name)) listeners.set(name, new Set());
		listeners.get(name).add(listener);
		return { remove: () => listeners.get(name).delete(listener) };
	},
};
