import { toRecord, assemblePersonaBlock } from './format.js';
import { reconcile } from './reconcile.js';

const sameRecord = (a, b) => JSON.stringify(toRecord(a)) === JSON.stringify(toRecord(b));

/** Host-agnostic orchestration of persona refresh, edits, duplicate seeding and pruning. */
export function createController({ store, host }) {
    /** Duplicates clicked but not yet seen as a new persona. In memory only. */
    const pendingDuplicates = [];

    function takePendingSeed(id, names) {
        const index = pendingDuplicates.findIndex(
            (p) => !p.knownIds.includes(id) && names[id] === p.sourceName,
        );
        if (index === -1) return null;
        return pendingDuplicates.splice(index, 1)[0].seed;
    }

    function refresh() {
        const names = host.getPersonaNames() ?? {};
        const id = host.getActiveId();
        if (!Object.hasOwn(names, id)) {
            host.setSpeciesScanText('');
            return;
        }
        store.prune(Object.keys(names));
        const stored = store.get(id);
        const previous = stored ?? takePendingSeed(id, names) ?? null;
        const currentText = host.getNativeText();
        const { record, nativeText } = reconcile(previous, currentText);
        const textChanged = nativeText !== currentText;
        if (textChanged) host.writeNativeText(nativeText);
        if (!stored || !sameRecord(record, stored) || textChanged) {
            store.set(id, record);
            host.saveSettings();
        }
        if (!host.isPositionDefault()) host.lockPosition();
        host.setSpeciesScanText(record.species);
        host.renderFields(record);
    }

    function edit(patch) {
        const names = host.getPersonaNames() ?? {};
        const id = host.getActiveId();
        if (!Object.hasOwn(names, id)) return;
        if (!store.get(id)) refresh();
        const record = toRecord({ ...store.get(id), ...patch });
        store.set(id, record);
        const text = assemblePersonaBlock(record);
        if (text !== host.getNativeText()) host.writeNativeText(text);
        host.setSpeciesScanText(record.species);
        host.saveSettings();
    }

    function noteDuplicateClicked() {
        const names = host.getPersonaNames() ?? {};
        const activeId = host.getActiveId();
        pendingDuplicates.push({
            sourceId: activeId,
            sourceName: names[activeId],
            knownIds: Object.keys(names),
            seed: store.get(activeId),
        });
    }

    function getActiveSpecies() {
        const names = host.getPersonaNames() ?? {};
        const id = host.getActiveId();
        if (!Object.hasOwn(names, id)) return '';
        return store.get(id)?.species ?? '';
    }

    return { refresh, edit, noteDuplicateClicked, getActiveSpecies };
}
