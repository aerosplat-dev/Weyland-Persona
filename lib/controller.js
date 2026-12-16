import { toRecord, assemblePersonaBlock, isLegacyRecord, STORE_ONLY_FIELDS } from './format.js';
import { reconcile } from './reconcile.js';
import { selectSubbots } from './subbot.js';

const sameRecord = (a, b) => JSON.stringify(toRecord(a)) === JSON.stringify(toRecord(b));

/** Host-agnostic orchestration of persona refresh, edits, duplicate seeding and pruning. */
export function createController({ store, host }) {
    /**
     * Duplicate clicks not yet seen as a new persona, one per source persona (the newest click wins).
     * The click fires before core's confirm, so an entry may belong to a cancelled duplicate: it only
     * seeds a new persona whose native text is exactly the source's native text at click time
     * (core's duplicatePersona copies it verbatim; Create starts from ''). In memory only.
     */
    const pendingDuplicates = new Map();

    function takePendingSeed(id, names, nativeText) {
        const entries = [...pendingDuplicates.entries()].reverse();
        const found = entries.find(([, p]) => (
            !p.knownIds.includes(id) && names[id] === p.sourceName && nativeText === p.nativeText
        ));
        if (!found) return null;
        pendingDuplicates.delete(found[0]);
        return found[1].seed;
    }

    function activePersona() {
        const names = host.getPersonaNames() ?? {};
        const id = host.getActiveId();
        return Object.hasOwn(names, id) ? { id, names } : null;
    }

    /** Native wins: brings the store, native text, position and species scan text in line. Never renders. */
    function reconcileActive() {
        const active = activePersona();
        if (!active) {
            host.setSpeciesScanText('');
            return null;
        }
        const { id, names } = active;
        store.prune(Object.keys(names));
        const stored = store.get(id);
        const currentText = host.getNativeText();
        const previous = stored ?? takePendingSeed(id, names, currentText) ?? null;
        const { record, nativeText } = reconcile(previous, currentText);
        const textChanged = nativeText !== currentText;
        if (textChanged) host.writeNativeText(nativeText);
        if (!stored || !sameRecord(record, stored) || textChanged) {
            store.set(id, record);
            host.saveSettings();
        }
        if (!host.isPositionDefault()) host.lockPosition();
        host.setSpeciesScanText(record.species);
        return record;
    }

    function refresh() {
        const record = reconcileActive();
        if (record) host.renderFields(record);
    }

    /**
     * Applies a panel edit. Never renders on the normal path: rendering trims values, which would
     * strip the trailing space the user just typed.
     */
    function edit(patch) {
        const active = activePersona();
        if (!active) return;
        const stored = store.get(active.id);
        if (!stored) {
            reconcileActive();
        } else if (isLegacyRecord(stored) || assemblePersonaBlock(stored) !== host.getNativeText()) {
            // The native text changed outside the panel, so the panel is stale: native wins and the
            // patch (made against the stale fields) is dropped rather than written over it. Store-only
            // fields (the subbot settings) don't depend on the native text, so those still apply.
            let record = reconcileActive();
            const storeOnly = Object.fromEntries(Object.entries(patch).filter(([k]) => STORE_ONLY_FIELDS.includes(k)));
            if (record && Object.keys(storeOnly).length) {
                record = toRecord({ ...record, ...storeOnly });
                store.set(active.id, record);
                host.saveSettings();
            }
            if (record) host.renderFields(record);
            return;
        }
        const record = toRecord({ ...store.get(active.id), ...patch });
        store.set(active.id, record);
        const text = assemblePersonaBlock(record);
        if (text !== host.getNativeText()) host.writeNativeText(text);
        host.setSpeciesScanText(record.species);
        host.saveSettings();
    }

    function noteDuplicateClicked() {
        const active = activePersona();
        if (!active) return;
        const { id, names } = active;
        pendingDuplicates.delete(id);
        const nativeText = host.getNativeText();
        const stored = store.get(id);
        // A copy is usually renamed next, so it shouldn't silently become a second subbot.
        const seed = stored && { ...stored, subbot: false };
        // Empty native text can't be told apart from a newly created persona, so it never seeds.
        if (nativeText === '' || !seed) return;
        pendingDuplicates.set(id, { sourceName: names[id], knownIds: Object.keys(names), nativeText, seed });
    }

    function getActiveSpecies() {
        const active = activePersona();
        return active ? store.get(active.id)?.species ?? '' : '';
    }

    /** A non-active persona's record, read like reconciliation would (native text wins), without writing. */
    function readRecord(id) {
        const stored = store.get(id);
        // The opt-in is store-only, so the store decides it; skip the read-back for everyone else.
        if (!stored?.subbot) return null;
        const nativeText = host.getNativeTextOf(id);
        return !isLegacyRecord(stored) && assemblePersonaBlock(stored) === nativeText
            ? toRecord(stored) : reconcile(stored, nativeText).record;
    }

    /** Opted-in personas usable as subbots right now; `reservedNames` (user, {{char}}, group members) are never subbots. */
    function getSubbots(reservedNames = []) {
        return selectSubbots({
            names: host.getPersonaNames() ?? {}, activeId: host.getActiveId(), reservedNames, getRecord: readRecord,
        });
    }

    return { refresh, edit, noteDuplicateClicked, getActiveSpecies, getSubbots };
}
