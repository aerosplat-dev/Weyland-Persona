import { toRecord, SECTIONS, STORE_ONLY_FIELDS } from './format.js';
import { reconcile, needsConversion, needsRepair, repair } from './reconcile.js';
import { selectSubbots } from './subbot.js';

const sameRecord = (a, b) => JSON.stringify(toRecord(a)) === JSON.stringify(toRecord(b));
/** One field as a record holds it (trimmed), so typed and saved values compare. */
const settled = (key, value) => toRecord({ [key]: value })[key];

/** How long typing has to pause before it is saved. */
export const SAVE_DELAY = 500;

/**
 * Host-agnostic orchestration of persona refresh, edits, conversion, duplicate seeding and pruning.
 * Reading a persona never writes its text. Text is written only for a panel edit, to convert the old layout,
 * and to give a duplicate its own MuseBox record; always through `write` (see museBox.js), one at a time.
 * @param {{
 *   store: object, host: object,
 *   write: (id: string, change: (text: string, notes: string|null) => object|null) => Promise<{ text: string, notes: string|null }>,
 *   readMuse: () => Promise<{ people: object, library: object }|null>,  what MuseBox has now; null without MuseBox
 * }} options
 */
export function createController({ store, host, write, readMuse }) {
    /** Panel edits not saved yet, per persona: the new values and what each field held before. */
    const pending = new Map();
    /** The edits being saved right now. */
    let saving = null;
    let queue = Promise.resolve();
    let timer = null;
    /** Personas a conversion was already tried for; a failure is not retried on every refresh. */
    const converted = new Set();
    let notesRead = null;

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

    const readRecord = (id) => reconcile(store.get(id), host.getNativeTextOf(id));

    /** What a save starts from: the server's text and Notes, in today's layout. */
    function readLive(id, text, notes) {
        const stored = store.get(id);
        return needsConversion(stored, text) ? repair(stored, text, notes, host.getPersonaNames()[id]) : reconcile(stored, text, notes);
    }

    /**
     * Brings our copy of the Notes sections up to date for every persona. MuseBox doesn't announce a save of an
     * inactive persona, so this also runs before each reply. Waits its turn behind saves; reads that pile up are one.
     */
    function syncNotes() {
        notesRead ??= queue = queue.then(async () => {
            notesRead = null;
            const muse = await readMuse();
            const records = muse?.library?.records ?? {};
            for (const id of Object.keys(host.getPersonaNames() ?? {})) {
                const stored = store.get(id);
                const text = host.getNativeTextOf(id);
                if (!stored || !Object.hasOwn(records, id) || needsConversion(stored, text)) continue;
                // A section may have moved between the two: Notes only fit the text they were saved with.
                if (muse.people?.[id]?.text !== text) continue;
                const record = reconcile(stored, text, records[id].notes ?? '');
                if (sameRecord(record, stored)) continue;
                store.set(id, record);
                render(id);
            }
        }).catch((error) => host.reportReadError(error));
        return notesRead;
    }

    /** The record with everything typed but not saved yet. */
    function withEdits(id, record) {
        return { ...record, ...(saving?.id === id ? saving.patch : {}), ...pending.get(id)?.patch };
    }

    function render(id) {
        if (host.getActiveId() === id) host.renderFields(withEdits(id, readRecord(id)));
    }

    function refresh() {
        const active = activePersona();
        if (!active) {
            host.setSpeciesScanText('');
            return;
        }
        const { id, names } = active;
        store.prune(Object.keys(names));
        const stored = store.get(id);
        const text = host.getNativeTextOf(id);
        const seed = stored ? null : takePendingSeed(id, names, text);
        const record = reconcile(stored ?? seed, text);
        // Saving settings also tells core this window has seen a MuseBox change, so it won't call it a conflict later.
        // Until it is converted, an old stored record holds excluded text that only the conversion puts in its place.
        if (!stored || (!needsConversion(stored, text) && !sameRecord(record, stored))) {
            store.set(id, record);
            host.saveSettings();
        }
        if (!host.isPositionDefault()) host.lockPosition();
        host.setSpeciesScanText(getActiveSpecies());
        render(id);
        if (needsConversion(stored, text)) convert([id]);
        else if (seed) enqueue(() => save(id, (live, notes) => readLive(id, live, notes)));
        syncNotes();
    }

    function enqueue(task) {
        queue = queue.then(task).catch((error) => host.reportSaveError(error));
        return queue;
    }

    /** Writes one persona's text and Notes and brings the store and this window in line with it. */
    async function save(id, change) {
        let record = null;
        const { text, notes } = await write(id, async (...live) => (record = await change(...live)));
        if (!record) return;
        store.set(id, reconcile(record, text, notes));
        host.adoptNativeText(id, text);
        host.saveSettings();
        host.refreshMuseBox(id);
    }

    /**
     * Ticking Exclude takes Room out of the text, so our copy becomes the only one: it has to be on disk
     * first. If this is cut short the text still has the section, and it is simply not excluded.
     */
    async function keepExcluded(id, before, after) {
        if (!SECTIONS.some(({ key, flag, inNotes }) => !inNotes && after[key] && after[flag] && !before[flag])) return;
        store.set(id, after);
        if (await host.saveSettingsNow() !== true) throw new Error('The excluded text could not be stored.');
    }

    /** Rewrites personas still in an older layout, active or not. */
    function convert(ids) {
        for (const id of ids) {
            if (converted.has(id)) continue;
            converted.add(id);
            enqueue(async () => {
                await save(id, (live, notes) => (needsConversion(store.get(id), live) ? readLive(id, live, notes) : null));
                render(id);
            });
        }
        return queue;
    }

    function convertAll() {
        return convert(Object.keys(host.getPersonaNames() ?? {}).filter(id => needsConversion(store.get(id), host.getNativeTextOf(id))));
    }

    /** Personas the repair button would rewrite: old layout, or leftovers of it. */
    function findOldPersonas() {
        return Object.entries(host.getPersonaNames() ?? {})
            .filter(([id, name]) => needsRepair(store.get(id), host.getNativeTextOf(id), name))
            .map(([id, name]) => ({ id, name }));
    }

    /** Rewrites those personas, one by one; one that fails doesn't stop the others. Never rejects. */
    async function repairOldPersonas() {
        await flush();
        const result = { fixed: [], failed: [] };
        for (const { id, name } of findOldPersonas()) {
            await enqueue(async () => {
                try {
                    await save(id, (live, notes) => (needsRepair(store.get(id), live, name) ? repair(store.get(id), live, notes, name) : null));
                    result.fixed.push(name);
                } catch (error) {
                    result.failed.push(name);
                    host.reportRepairError(error);
                }
                render(id);
            });
        }
        return result;
    }

    /** Applies a panel edit: the subbot and expression settings at once, persona text after a pause in typing. */
    function edit(patch) {
        const active = activePersona();
        if (!active) return;
        const { id } = active;
        const record = readRecord(id);
        const storeOnly = Object.fromEntries(Object.entries(patch).filter(([key]) => STORE_ONLY_FIELDS.includes(key)));
        if (Object.keys(storeOnly).length) {
            const stored = store.get(id);
            store.set(id, { ...(stored && needsConversion(stored, host.getNativeTextOf(id)) ? stored : record), ...storeOnly });
            host.saveSettings();
        }
        const fields = Object.entries(patch).filter(([key]) => !STORE_ONLY_FIELDS.includes(key));
        if (!fields.length) return;
        const entry = pending.get(id) ?? { patch: {}, before: {} };
        for (const [key, value] of fields) {
            if (!(key in entry.before)) entry.before[key] = withEdits(id, record)[key];
            entry.patch[key] = value;
        }
        pending.set(id, entry);
        host.setSpeciesScanText(getActiveSpecies());
        clearTimeout(timer);
        timer = setTimeout(flush, SAVE_DELAY);
    }

    /** Saves everything typed so far. Never rejects. */
    function flush() {
        clearTimeout(timer);
        if (pending.size) enqueue(saveEdits);
        return queue;
    }

    async function saveEdits() {
        for (const id of [...pending.keys()]) {
            const { patch, before } = pending.get(id);
            pending.delete(id);
            if (!Object.hasOwn(host.getPersonaNames() ?? {}, id)) continue;
            saving = { id, patch };
            let refused = false;
            try {
                await save(id, async (live, notes) => {
                    const record = readLive(id, live, notes);
                    refused = false;
                    const next = { ...record };
                    for (const [key, value] of Object.entries(patch)) {
                        // Changed elsewhere (MuseBox, another window) while it was being typed here: that version stays.
                        const untouched = record[key] === settled(key, before[key]) || record[key] === settled(key, value);
                        if (untouched) next[key] = value;
                        else refused = true;
                    }
                    const result = toRecord(next);
                    await keepExcluded(id, record, result);
                    return result;
                });
            } catch (error) {
                // Kept for the next save; anything typed since then is newer.
                const newer = pending.get(id);
                pending.set(id, { patch: { ...patch, ...newer?.patch }, before: { ...newer?.before, ...before } });
                throw error;
            } finally {
                saving = null;
            }
            if (refused) host.reportConflict();
            render(id);
        }
    }

    function noteDuplicateClicked() {
        const active = activePersona();
        if (!active) return;
        const { id, names } = active;
        pendingDuplicates.delete(id);
        const nativeText = host.getNativeTextOf(id);
        const stored = store.get(id);
        // A copy is usually renamed next, so it shouldn't silently become a second subbot.
        const seed = stored && { ...stored, subbot: false };
        // Empty native text can't be told apart from a newly created persona, so it never seeds.
        if (nativeText === '' || !seed) return;
        pendingDuplicates.set(id, { sourceName: names[id], knownIds: Object.keys(names), nativeText, seed });
    }

    function getActiveSpecies() {
        const active = activePersona();
        return active ? settled('species', withEdits(active.id, readRecord(active.id)).species) : '';
    }

    /** Opted-in personas usable as subbots right now; `reservedNames` (user, {{char}}, group members) are never subbots. */
    function getSubbots(reservedNames = []) {
        return selectSubbots({
            names: host.getPersonaNames() ?? {}, activeId: host.getActiveId(), reservedNames,
            // The opt-in is store-only, so the store decides it; skip the read-back for everyone else.
            getRecord: (id) => (store.get(id)?.subbot ? readRecord(id) : null),
        });
    }

    /** Everything typed is saved and every persona's Notes are current. Never rejects. */
    function beforeReply() {
        flush();
        syncNotes();
        return queue;
    }

    return { refresh, edit, flush, beforeReply, convertAll, findOldPersonas, repairOldPersonas, noteDuplicateClicked, getActiveSpecies, getSubbots };
}
