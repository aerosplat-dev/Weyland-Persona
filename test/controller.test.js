import test from 'node:test';
import assert from 'node:assert/strict';
import { createController } from '../lib/controller.js';
import { createStore } from '../lib/store.js';
import { toRecord } from '../lib/format.js';
import { toMuseRecord } from '../lib/museBox.js';
import { oldBlock, OLD_END } from './helpers.js';

function setup({ names = { a: 'Alice' }, activeId = 'a', native = {}, positionDefault = true } = {}) {
    const settings = {};
    const store = createStore(() => settings);
    const calls = [];
    const state = { activeId, names: { ...names }, native: { ...native }, server: null, positionDefault, species: null, rendered: null, fail: false, gate: null, diskOk: true, onDisk: null, library: {} };
    const host = {
        getActiveId: () => state.activeId,
        getPersonaNames: () => state.names,
        getNativeTextOf: (id) => state.native[id] ?? '',
        adoptNativeText: (id, text) => { state.native[id] = text; },
        isPositionDefault: () => state.positionDefault,
        lockPosition: () => { calls.push('lock'); state.positionDefault = true; },
        setSpeciesScanText: (t) => { state.species = t; },
        saveSettings: () => calls.push('save'),
        refreshMuseBox: () => calls.push('museRefresh'),
        saveSettingsNow: async () => { calls.push('saveNow'); state.onDisk = structuredClone(settings); return state.diskOk; },
        renderFields: (r) => { calls.push('render'); state.rendered = r; },
        reportSaveError: () => calls.push('error'),
        reportReadError: () => calls.push('readError'),
        reportRepairError: () => calls.push('repairError'),
        reportConflict: () => calls.push('conflict'),
    };
    // A tiny MuseBox: a record per persona in `library`, and the text (`server`, when it differs from ours).
    const write = async (id, change) => {
        await state.gate;
        if (state.fail) throw new Error('offline');
        const live = state.server?.[id] ?? state.native[id] ?? '';
        const existing = state.library[id];
        const record = await change(live, existing ? existing.notes ?? '' : null);
        if (!record) return { text: live, notes: existing?.notes ?? null };
        calls.push('write');
        const { text, museRecord } = toMuseRecord(existing, state.names[id], record, live);
        state.library[id] = museRecord;
        if (state.server) state.server[id] = text;
        return { text, notes: museRecord.notes };
    };
    const readMuse = async () => {
        await state.gate;
        calls.push('read');
        if (state.fail) throw new Error('offline');
        const people = Object.fromEntries(Object.entries(state.names).map(([id, name]) => [id, { name, text: state.server?.[id] ?? state.native[id] ?? '' }]));
        return { people, library: { records: state.library } };
    };
    const controller = createController({ store, host, write, readMuse });
    const count = (name) => calls.filter(c => c === name).length;
    return { controller, store, state, calls, count, settings, host, write, readMuse };
}

const edit = async (t, ...patches) => {
    for (const patch of patches) t.controller.edit(patch);
    await t.controller.flush();
};

test('looking at a persona never writes its text', async () => {
    for (const text of ['Tall.', '', '[Likes]\ntea\n\n\n[History]\n  Ohio.  \n']) {
        const t = setup({ native: { a: text } });
        t.controller.refresh();
        t.controller.refresh();
        await t.controller.flush();
        assert.equal(t.count('write'), 0);
        assert.equal(t.state.native.a, text);
        assert.equal(t.count('save'), 1, 'the store is saved once');
    }
});
test('an edit rewrites the text and the store; typing is saved once', async () => {
    const t = setup({ native: { a: '[Personality]\nShy.\n\n[Outfit]\ncoat' } });
    t.controller.refresh();
    await edit(t, { appearance: 'T' }, { appearance: 'Tall.' }, { species: 'Elf ' });
    assert.equal(t.count('write'), 1);
    assert.equal(t.state.native.a, 'SPECIES: Elf\n\n[Personality]\nShy.\n\n[Appearance]\nTall.\n\n[Outfit]\ncoat');
    assert.equal(t.store.get('a').species, 'Elf');
});
test('Exclude takes Room out of the text and keeps it; unticking puts it back', async () => {
    const t = setup({ native: { a: '[Personality]\nShy.\n\n[Room Description]\nOhio.' } });
    t.controller.refresh();
    await edit(t, { roomExcluded: true });
    assert.equal(t.state.native.a, '[Personality]\nShy.');
    await edit(t, { room: 'Iowa.' });
    assert.equal(t.state.native.a, '[Personality]\nShy.');
    t.controller.refresh();
    assert.equal(t.state.rendered.room, 'Iowa.');
    await edit(t, { roomExcluded: false });
    assert.equal(t.state.native.a, '[Personality]\nShy.\n\n[Room Description]\nIowa.');
});

test('an open MuseBox is refreshed after a panel save, never by reading', async () => {
    const t = setup({ native: { a: 'SPECIES: Elf' } });
    t.controller.refresh();
    assert.equal(t.count('museRefresh'), 0);
    await edit(t, { species: 'Orc' });
    assert.equal(t.count('museRefresh'), 1);
});
test('an excluded section is on disk before it leaves the text', async () => {
    const t = setup({ native: { a: '[Room Description]\nOhio.' } });
    t.controller.refresh();
    t.calls.length = 0;
    await edit(t, { roomExcluded: true });
    assert.ok(t.calls.indexOf('saveNow') < t.calls.indexOf('write'));
    assert.equal(t.state.onDisk['Weyland-Persona'].personas.a.room, 'Ohio.');
    assert.equal(t.state.onDisk['Weyland-Persona'].personas.a.roomExcluded, true);
    await edit(t, { species: 'Elf' });
    assert.equal(t.count('saveNow'), 1, 'only when something becomes excluded');
});
test('if it cannot be stored, the text keeps the section', async () => {
    const t = setup({ native: { a: '[Room Description]\nOhio.' } });
    t.controller.refresh();
    t.state.diskOk = false;
    await edit(t, { roomExcluded: true });
    assert.equal(t.state.native.a, '[Room Description]\nOhio.');
    assert.equal(t.count('write'), 0);
    assert.equal(t.count('error'), 1);
    t.state.diskOk = true;
    await edit(t, { species: 'Elf' });
    assert.equal(t.state.native.a, 'SPECIES: Elf');
    assert.equal(t.store.get('a').room, 'Ohio.');
});

// --- Saves made in MuseBox ---

test('a MuseBox save shows in every field, and keeps what only we store', async () => {
    const t = setup({ native: { a: '[Personality]\nShy.' } });
    t.controller.refresh();
    await edit(t, { room: 'Messy.', roomExcluded: true, subbot: true });
    t.calls.length = 0;
    t.state.native.a = 'FULL NAME: Al\nHEIGHT: tall\n\n[History]\nOhio.\n\n[Personality]\nBold.\n\n[Appearance]\nRed hair.\n\n[Outfit]\ncoat';
    t.controller.refresh();
    const r = t.state.rendered;
    assert.deepEqual([r.fullName, r.other, r.history, r.personality, r.appearance, r.outfit], ['Al', 'HEIGHT: tall', 'Ohio.', 'Bold.', 'Red hair.', 'coat']);
    assert.deepEqual([r.room, r.roomExcluded, r.subbot], ['Messy.', true, true]);
    assert.equal(t.count('write'), 0);
    assert.equal(t.count('save'), 1, 'settings are saved, so core knows this window has seen it');
});
test('a MuseBox save while typing here: other fields arrive, the typed one stays', async () => {
    const t = setup({ native: { a: '[Personality]\nShy.' } });
    t.controller.refresh();
    t.controller.edit({ species: 'Elf' });
    t.state.native.a = '[Personality]\nBold.';
    t.controller.refresh();
    assert.equal(t.state.rendered.personality, 'Bold.');
    assert.equal(t.state.rendered.species, 'Elf');
    await t.controller.flush();
    assert.equal(t.state.native.a, 'SPECIES: Elf\n\n[Personality]\nBold.');
    assert.equal(t.count('conflict'), 0);
});
test('the same field changed in MuseBox meanwhile: MuseBox wins and we say so', async () => {
    const t = setup({ native: { a: '[Personality]\nShy.' } });
    t.controller.refresh();
    t.controller.edit({ personality: 'Mine.', species: 'Elf' });
    t.state.native.a = '[Personality]\nTheirs.';
    await t.controller.flush();
    assert.equal(t.state.native.a, 'SPECIES: Elf\n\n[Personality]\nTheirs.');
    assert.equal(t.count('conflict'), 1);
    assert.equal(t.state.rendered.personality, 'Theirs.');
});

// --- Saving ---

test('typing during a save is kept and saved after it', async () => {
    const t = setup({ native: { a: '' } });
    t.controller.refresh();
    await t.controller.beforeReply();
    let open;
    t.state.gate = new Promise(resolve => { open = resolve; });
    t.controller.edit({ personality: 'One ' });
    const first = t.controller.flush();
    await Promise.resolve();
    t.controller.edit({ personality: 'One two ' });
    open();
    await first;
    assert.equal(t.state.rendered.personality, 'One two ', 'not reset under the cursor');
    await t.controller.flush();
    assert.equal(t.state.library.a.notes, '[Personality]\nOne two');
    assert.equal(t.count('conflict'), 0);
});
test('a failed save keeps the edit for the next one', async () => {
    const t = setup({ native: { a: '' } });
    t.controller.refresh();
    t.state.fail = true;
    await edit(t, { species: 'Elf' });
    assert.equal(t.count('error'), 1);
    assert.equal(t.controller.getActiveSpecies(), 'Elf');
    t.state.fail = false;
    await edit(t, { degree: 'Art' });
    assert.equal(t.state.native.a, 'SPECIES: Elf\nDEGREE: Art');
});
test('switching persona right after typing saves to the one that was edited', async () => {
    const t = setup({ names: { a: 'Alice', b: 'Bob' } });
    t.controller.refresh();
    t.controller.edit({ species: 'Kitsune' });
    assert.equal(t.state.species, 'Kitsune');
    t.state.activeId = 'b';
    t.controller.refresh();
    assert.equal(t.state.species, '');
    await t.controller.flush();
    assert.equal(t.state.native.a, 'SPECIES: Kitsune');
    assert.equal(t.state.native.b, undefined);
    assert.equal(t.state.rendered.species, '');
});
test('subbot and expression settings are stored at once, without touching the text', () => {
    const t = setup({ native: { a: 'Tall.' } });
    t.controller.edit({ subbot: true, subbotLocation: 'Room 271' });
    assert.equal(t.store.get('a').subbot, true);
    assert.equal(t.store.get('a').subbotLocation, 'Room 271');
    assert.equal(t.state.native.a, 'Tall.');
});
test('an avatar that is no persona is left alone', async () => {
    const t = setup({ activeId: 'toString' });
    t.controller.refresh();
    t.controller.noteDuplicateClicked();
    await edit(t, { species: 'Elf' });
    assert.deepEqual(t.calls, []);
    assert.equal(t.state.species, '');
});
test('the position is locked only when needed', () => {
    const t = setup({ positionDefault: false });
    t.controller.refresh();
    t.controller.refresh();
    assert.equal(t.count('lock'), 1);
});

// --- Conversion ---

test('all personas in the old layout are converted, active or not, once', async () => {
    const old = oldBlock({ DESCRIPTION: 'Tall.', PERSONALITY: 'Shy.' });
    const t = setup({ names: { a: 'Alice', b: 'Bob', c: 'Cy' }, native: { a: old, b: old, c: 'By hand.' } });
    t.controller.refresh();
    await t.controller.convertAll();
    const text = '[Appearance]\nTall.';
    assert.equal(t.state.library.b.notes, '[Personality]\nShy.');
    assert.deepEqual(t.state.native, { a: text, b: text, c: 'By hand.' });
    assert.equal(t.count('write'), 2);
    assert.equal(t.state.rendered.appearance, 'Tall.');
    await t.controller.convertAll();
    assert.equal(t.count('write'), 2);
});
test('a persona another window already converted is not written again', async () => {
    const t = setup({ native: { a: oldBlock({ DESCRIPTION: 'Tall.' }) } });
    t.state.server = { a: '[Appearance]\nTall.' };
    await t.controller.convertAll();
    assert.equal(t.count('write'), 0);
});

test('a 2.1 persona: the three sections move to Notes once; ticking Include then lasts', async () => {
    const text = 'SPECIES: Elf\n\n[Personality]\nShy.\n\n[Relationships]\nRosa.\n\n[History]\nOhio.\n\n[Appearance]\nTall.';
    const t = setup({ names: { a: 'Alice', b: 'Bob' }, native: { a: text, b: text } });
    const { notesReady, personalityIncluded, relationshipsIncluded, historyIncluded, ...old } = toRecord({ species: 'Elf', personality: 'Shy.', relationships: 'Rosa.', history: 'Ohio.', appearance: 'Tall.' });
    t.settings['Weyland-Persona'] = { personas: { a: old, b: structuredClone(old) } };
    t.state.library.b = { ...toMuseRecord(null, 'Bob', {}).museRecord, notes: 'My plot.' };
    t.controller.refresh();
    await t.controller.convertAll();
    assert.deepEqual(t.state.native, { a: 'SPECIES: Elf\n\n[Appearance]\nTall.', b: 'SPECIES: Elf\n\n[Appearance]\nTall.' });
    const notes = '[Personality]\nShy.\n\n[Relationships]\nRosa.\n\n[History]\nOhio.';
    assert.equal(t.state.library.a.notes, notes);
    assert.equal(t.state.library.b.notes, `My plot.\n\n${notes}`);
    assert.deepEqual([t.state.rendered.history, t.state.rendered.historyIncluded], ['Ohio.', false]);
    await edit(t, { historyIncluded: true });
    const kept = t.state.native.a;
    assert.ok(kept.includes('[History]\nOhio.') && !t.state.library.a.notes.includes('Ohio'));
    // The next page load: a new controller over the same store.
    const again = createController({ store: t.store, host: t.host, write: t.write, readMuse: t.readMuse });
    again.refresh();
    await again.convertAll();
    assert.equal(t.state.native.a, kept);
    assert.equal(t.count('write'), 3);
});
test('an edit before the conversion went through loses nothing', async () => {
    const t = setup({ native: { a: '[Personality]\nShy.' } });
    t.settings['Weyland-Persona'] = { personas: { a: { other: '', personality: 'Shy.', personalityExcluded: false, history: 'Hidden', historyExcluded: true } } };
    t.state.fail = true;
    t.controller.refresh();
    t.controller.edit({ subbot: true });
    await t.controller.convertAll();
    t.state.fail = false;
    await edit(t, { species: 'Elf' });
    assert.equal(t.state.native.a, 'SPECIES: Elf');
    assert.equal(t.state.library.a.notes, '[Personality]\nShy.\n\n[History]\nHidden');
    assert.equal(t.store.get('a').subbot, true);
});

// --- Notes ---

test('Include moves a section into the text and back; Notes and text are never both changed halfway', async () => {
    const t = setup({ native: { a: 'SPECIES: Elf' } });
    t.controller.refresh();
    await edit(t, { personality: 'Shy.' });
    assert.equal(t.state.native.a, 'SPECIES: Elf');
    assert.equal(t.state.library.a.notes, '[Personality]\nShy.');
    await edit(t, { personality: 'Bold.', personalityIncluded: true });
    assert.equal(t.state.native.a, 'SPECIES: Elf\n\n[Personality]\nBold.');
    assert.equal(t.state.library.a.notes, '');
    await edit(t, { personalityIncluded: false });
    assert.equal(t.state.native.a, 'SPECIES: Elf');
    assert.equal(t.state.library.a.notes, '[Personality]\nBold.');
});
test('Include ticked while the field is empty holds until something is typed', async () => {
    const t = setup();
    t.controller.refresh();
    await edit(t, { historyIncluded: true });
    assert.equal(t.state.rendered.historyIncluded, true);
    await edit(t, { history: 'Ohio.' });
    assert.equal(t.state.native.a, '[History]\nOhio.');
});
test('Notes saved in MuseBox arrive: active persona on refresh, others before the next reply', async () => {
    const t = setup({ names: { a: 'Alice', b: 'Bob' } });
    const muse = (notes) => ({ ...toMuseRecord(null, 'x', {}).museRecord, notes });
    t.settings['Weyland-Persona'] = { personas: { a: toRecord({ notesReady: true }), b: toRecord({ notesReady: true, subbot: true, history: 'Old.' }) } };
    t.state.library = { a: muse('[Personality]\nShy.\n\n[Secrets]\nmob'), b: muse('[History]\nNew.\n\n[Secrets]\nmob') };
    t.controller.refresh();
    await t.controller.flush();
    assert.equal(t.state.rendered.personality, 'Shy.');
    t.state.library.b = muse('[History]\nNewer.\n\n[Secrets]\nmob');
    await t.controller.beforeReply();
    assert.equal(t.controller.getSubbots()[0].record.history, 'Newer.');
    assert.ok(!JSON.stringify(t.settings).includes('mob'), 'private notes are never stored by us');
    assert.equal(t.count('write'), 0);
});
test('Notes changed in MuseBox while the same field is typed here: MuseBox wins and we say so', async () => {
    const t = setup();
    t.controller.refresh();
    await edit(t, { history: 'Ohio.' });
    t.controller.edit({ history: 'Mine.', personality: 'Shy.' });
    t.state.library.a.notes = '[History]\nTheirs.';
    await t.controller.flush();
    assert.equal(t.state.library.a.notes, '[Personality]\nShy.\n\n[History]\nTheirs.');
    assert.equal(t.count('conflict'), 1);
});
test('a reply waits for what was just typed, also when a read is already queued', async () => {
    const t = setup();
    let open;
    t.state.gate = new Promise(resolve => { open = resolve; });
    t.controller.refresh();
    t.controller.edit({ history: 'Ohio.' });
    const ready = t.controller.beforeReply();
    open();
    await ready;
    assert.equal(t.state.library.a?.notes, '[History]\nOhio.');
});
test('a section moved into the text on another device is not lost here while our text is older', async () => {
    const t = setup({ names: { a: 'Alice', b: 'Bob' }, native: { a: '', b: 'SPECIES: Elf' } });
    t.settings['Weyland-Persona'] = { personas: { b: toRecord({ notesReady: true, subbot: true, species: 'Elf', personality: 'Shy.' }) } };
    t.state.library.b = { ...toMuseRecord(null, 'Bob', {}).museRecord, notes: '' };
    t.state.server = { b: 'SPECIES: Elf\n\n[Personality]\nShy.' };
    await t.controller.beforeReply();
    assert.equal(t.controller.getSubbots()[0].record.personality, 'Shy.');
});
test('unreadable Notes: our copy stays and nothing is reported to the player', async () => {
    const t = setup();
    t.controller.refresh();
    await edit(t, { history: 'Ohio.' });
    t.state.fail = true;
    await t.controller.beforeReply();
    assert.equal(t.store.get('a').history, 'Ohio.');
    assert.equal(t.count('error'), 0);
    assert.equal(t.count('readError'), 1);
});

// --- Duplicates ---

function withSecret() {
    const t = setup({ names: { a: 'Alex' }, native: { a: '[Appearance]\nTall.' } });
    t.settings['Weyland-Persona'] = { personas: { a: toRecord({ appearance: 'Tall.', room: 'Hidden', roomExcluded: true, history: 'Secret', notesReady: true, subbot: true, subbotLocation: 'Room 271' }) } };
    t.controller.refresh();
    return t;
}
function addPersona(t, id, text) {
    t.state.names = { ...t.state.names, [id]: 'Alex' };
    t.state.activeId = id;
    t.state.native[id] = text;
    t.controller.refresh();
    return t.store.get(id);
}
test('a duplicate keeps Notes sections and an excluded Room, is no subbot, and is saved to MuseBox once', async () => {
    const t = withSecret();
    t.controller.noteDuplicateClicked();
    const copy = addPersona(t, 'n', t.state.native.a);
    assert.deepEqual([copy.history, copy.room, copy.roomExcluded, copy.subbot, copy.subbotLocation], ['Secret', 'Hidden', true, false, 'Room 271']);
    await t.controller.flush();
    assert.equal(t.count('write'), 1);
    assert.equal(t.state.library.n.notes, '[History]\nSecret');
    assert.equal(addPersona(t, 'm', t.state.native.a).history, '', 'the seed is used once');
});
test('a cancelled duplicate does not leak into a new persona', () => {
    const t = withSecret();
    t.controller.noteDuplicateClicked();
    assert.equal(addPersona(t, 'n', '').history, '');
});

// --- Subbots ---

test('subbots read the current text, old layout included, and write nothing', () => {
    const t = setup({ names: { a: 'Alice', b: 'Bea', c: 'Cy', d: 'Dee' }, native: { a: 'Me.', b: '[Personality]\nEdited in MuseBox.\n\n[Outfit]\ncoat', c: '', d: `Tall.\n\n${OLD_END}` } });
    const on = (extra) => toRecord({ subbot: true, notesReady: true, ...extra });
    t.settings['Weyland-Persona'] = { personas: { a: on(), b: on({ personality: 'Old.', history: 'Ohio.', subbotSummary: 'Moth girl' }), c: on({ personality: 'gone', personalityIncluded: true }), d: on() } };
    const before = JSON.stringify(t.settings);
    const subbots = t.controller.getSubbots(['Rosa']);
    assert.deepEqual(subbots.map(s => s.name), ['Bea', 'Dee']);
    assert.equal(subbots[0].record.personality, 'Edited in MuseBox.');
    assert.equal(subbots[0].record.history, 'Ohio.');
    assert.equal(subbots[0].record.outfit, 'coat');
    assert.equal(subbots[0].record.subbotSummary, 'Moth girl');
    assert.equal(subbots[1].record.appearance, 'Tall.');
    assert.equal(JSON.stringify(t.settings), before);
    assert.deepEqual(t.calls, []);
});

// --- The repair button ---

const BROKEN = "SPECIES: Elf\n\n[{{user}}'s PERSONALITY]\nShy.\n\n[Outfit]\ncoat";

test('the repair finds broken and old personas, leaves good ones alone, and runs once', async () => {
    const good = 'SPECIES: Elf\n\n[Personality]\nShy.';
    const t = setup({ names: { a: 'Alice', b: 'Bob', c: 'Cy' }, native: { a: good, b: BROKEN, c: oldBlock({ HISTORY: 'Ohio.' }) } });
    assert.deepEqual(t.controller.findOldPersonas().map(p => p.name), ['Bob', 'Cy']);
    assert.deepEqual(await t.controller.repairOldPersonas(), { fixed: ['Bob', 'Cy'], failed: [] });
    assert.equal(t.state.native.a, good);
    assert.equal(t.state.native.b, 'SPECIES: Elf\n\n[Outfit]\ncoat');
    assert.equal(t.state.library.b.notes, '[Personality]\nShy.');
    assert.equal(t.state.library.c.notes, '[History]\nOhio.');
    assert.deepEqual(t.controller.findOldPersonas(), []);
    assert.deepEqual(await t.controller.repairOldPersonas(), { fixed: [], failed: [] });
    assert.equal(t.count('write'), 2);
});
test('the repair keeps what Notes already say in the same section', async () => {
    const t = setup({ native: { a: BROKEN } });
    t.state.library.a = { ...toMuseRecord(null, 'Alice', {}).museRecord, notes: 'mine\n\n[Personality]\nKind.' };
    await t.controller.repairOldPersonas();
    assert.equal(t.state.library.a.notes, 'mine\n\n[Personality]\nShy.\n\nKind.');
});
test('a failed repair is named, changes nothing, and works the next time', async () => {
    const t = setup({ native: { a: BROKEN } });
    t.state.fail = true;
    assert.deepEqual(await t.controller.repairOldPersonas(), { fixed: [], failed: ['Alice'] });
    assert.equal(t.state.native.a, BROKEN);
    t.state.fail = false;
    assert.deepEqual((await t.controller.repairOldPersonas()).fixed, ['Alice']);
});
test('text the old version buried and the player then retyped and excluded: both survive, active or not', async () => {
    const buried = oldBlock({ DESCRIPTION: `${oldBlock({ ROOM: 'Old room.', HISTORY: 'Old history.' })}\n\n[Outfit]\ncoat` });
    const old = { description: 'x', personality: '', room: 'New room.', roomExcluded: true, history: 'New history.', historyExcluded: true };
    for (const activeId of ['a', 'b']) {
        const t = setup({ names: { a: 'Alice', b: 'Bob' }, activeId, native: { a: buried } });
        t.settings['Weyland-Persona'] = { personas: { a: structuredClone(old) } };
        t.controller.refresh();
        if (activeId === 'a') t.controller.edit({ subbot: true });
        await t.controller.convertAll();
        const r = t.store.get('a');
        assert.equal(r.room, 'New room.\n\nOld room.');
        assert.equal(r.roomExcluded, true);
        assert.equal(t.state.library.a.notes, '[History]\nNew history.\n\nOld history.');
        assert.equal(t.state.native.a, '[Outfit]\ncoat');
        assert.equal(r.subbot, activeId === 'a');
    }
});
test('loading a persona also clears broken tags next to intact ones, so none reach Notes', async () => {
    const t = setup({ native: { a: oldBlock({ PERSONALITY: 'Shy.', HISTORY: 'Ohio.' }).replace("[END {{user}}'s PERSONALITY]", "[END Alice's PERSONALITY]") } });
    t.controller.refresh();
    await t.controller.convertAll();
    assert.equal(t.state.library.a.notes, '[Personality]\nShy.\n\n[History]\nOhio.');
    assert.equal(t.state.native.a, '');
    assert.deepEqual(t.controller.findOldPersonas(), []);
});
test('an old text restored over a persona already in Notes: each text is there once', async () => {
    const t = setup({ names: { a: 'Alice', b: 'Bob' }, activeId: 'b', native: { a: oldBlock({ PERSONALITY: 'Shy.' }) } });
    t.settings['Weyland-Persona'] = { personas: { a: toRecord({ notesReady: true, personality: 'Kind.' }) } };
    t.state.library.a = { ...toMuseRecord(null, 'Alice', {}).museRecord, notes: '[Personality]\nKind.' };
    await t.controller.convertAll();
    assert.equal(t.state.library.a.notes.match(/Kind\./g).length, 1);
    assert.equal(t.state.library.a.notes.match(/Shy\./g).length, 1);
});
