import { MODULE_NAME, toRecord } from './format.js';

export const defaultSettings = { personas: {} };

/** Get (creating / back-filling) this extension's settings object inside extensionSettings. */
export function getSettings(extensionSettings) {
    if (!extensionSettings[MODULE_NAME]) {
        extensionSettings[MODULE_NAME] = structuredClone(defaultSettings);
    }
    const settings = extensionSettings[MODULE_NAME];
    for (const key of Object.keys(defaultSettings)) {
        if (!(key in settings)) settings[key] = structuredClone(defaultSettings[key]);
    }
    return settings;
}

/** Per-persona record store; re-reads the host settings object on every call. */
export function createStore(getExtensionSettings) {
    const personas = () => getSettings(getExtensionSettings()).personas;
    return {
        get(id) {
            const found = personas()[id];
            return found ? structuredClone(found) : null;
        },
        set(id, record) {
            personas()[id] = structuredClone(toRecord(record));
        },
        prune(validIds) {
            if (!validIds || validIds.length === 0) return;
            const keep = new Set(validIds);
            const all = personas();
            for (const id of Object.keys(all)) {
                if (!keep.has(id)) delete all[id];
            }
        },
    };
}
