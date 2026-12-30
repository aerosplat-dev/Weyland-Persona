import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createMuseWriter, toMuseRecord } from '../lib/museBox.js';
import { assemblePersonaText, toRecord } from '../lib/format.js';
import { reconcile } from '../lib/reconcile.js';

const record = toRecord({ fullName: 'Kit', personality: 'Shy.', appearance: 'Tall.', outfit: 'blue coat', personalityIncluded: true });
const muse = () => ({
    name: 'Kit', base: 'old', appearance: 'old', look: { hair: 'bun' }, current: 'b', notes: 'secret', star: true, folder: 'F', sessions: { s: 1 },
    lookEdits: { appearance: {}, outfit: {} },
    wardrobe: { a: { name: 'Gym', text: 'shorts', items: [] }, b: { name: 'Day', text: 'blue coat', items: [1] } },
});

test('only Persona, Appearance and our Notes sections change in a MuseBox record', () => {
    const before = muse();
    const { museRecord, text } = toMuseRecord(before, 'Kit', record);
    assert.deepEqual(museRecord, { ...muse(), base: 'FULL NAME: Kit\n\n[Personality]\nShy.', appearance: 'Tall.' });
    assert.equal(toMuseRecord(before, 'Kit', { ...record, history: 'Ohio.' }).museRecord.notes, 'secret\n\n[History]\nOhio.');
    assert.deepEqual(before, muse(), 'the input is not changed');
    assert.equal(text, assemblePersonaText(record));
});
test('the outfit follows the text when they disagree: a known one, a blank slot, or a new one', () => {
    assert.equal(toMuseRecord(muse(), 'Kit', { ...record, outfit: 'shorts' }).museRecord.current, 'a');
    const fresh = toMuseRecord(null, 'Kit', record).museRecord;
    assert.equal(fresh.wardrobe.daily.text, 'blue coat');
    const { museRecord, text } = toMuseRecord(muse(), 'Kit', { ...record, outfit: '' });
    assert.deepEqual(museRecord.wardrobe.b, muse().wardrobe.b, 'no outfit is overwritten');
    assert.equal(museRecord.wardrobe[museRecord.current].text, '');
    assert.ok(!text.includes('[Outfit]'));
});

/** A MuseBox server: version check, then library and text together. */
function server({ text = '[Personality]\nShy.', records = {} } = {}) {
    const state = { people: { k: { name: 'Kit', text } }, library: { records, prefs: { skin: 'pop' } }, version: '1', saves: 0, before: null, base: text, local: text };
    const view = (conflict) => structuredClone({ people: state.people, library: state.library, version: state.version, conflict });
    const request = async (payload) => {
        if (!payload) return view(false);
        state.before?.(state);
        state.before = null;
        if (payload.version !== state.version) return view(true);
        state.saves++;
        state.library = payload.library;
        state.people[payload.edit.id] = { name: payload.edit.name, text: payload.edit.text };
        state.version = String(Number(state.version) + 1);
        return view(false);
    };
    const writer = createMuseWriter({ request, getLocalText: () => state.local, getName: () => 'Kit', saveNow: async () => { state.savedNow = true; if (state.local !== state.base) state.people.k.text = state.local; } });
    return { state, writer };
}

test('text and library are saved together, the rest of the library untouched', async () => {
    const { state, writer } = server({ records: { other: { x: 1 } } });
    const { text } = await writer('k', (live) => ({ ...reconcile(null, live), appearance: 'Tall.' }));
    assert.equal(text, '[Personality]\nShy.\n\n[Appearance]\nTall.');
    assert.equal(state.people.k.text, text);
    assert.equal(state.library.records.k.appearance, 'Tall.');
    assert.deepEqual(state.library.records.other, { x: 1 });
    assert.deepEqual(state.library.prefs, { skin: 'pop' });
});
test('when another window saves in between, the change is applied to the newer text', async () => {
    const { state, writer } = server();
    state.before = (s) => { s.people.k.text = '[Personality]\nShy.\n\n[History]\nOhio.'; s.version = '9'; };
    const { text } = await writer('k', (live) => ({ ...reconcile(null, live), species: 'Elf' }));
    assert.equal(text, 'SPECIES: Elf\n\n[Personality]\nShy.\n\n[History]\nOhio.');
});
test('a local change the server has not seen is saved first', async () => {
    const { state, writer } = server();
    state.local = '[Personality]\nEdited here.';
    const { text } = await writer('k', (live) => ({ ...reconcile(null, live), species: 'Elf' }));
    assert.ok(state.savedNow);
    assert.ok(text.includes('Edited here.'));
});
test('nothing is written when nothing changes', async () => {
    const { state, writer } = server();
    assert.equal((await writer('k', () => null)).text, state.local);
    assert.equal((await writer('k', (live) => reconcile(null, live))).text, state.local);
    assert.equal(state.saves, 0);
});
test('a Notes-only edit is saved, also for a persona MuseBox has no record of', async () => {
    const { state, writer } = server({ text: '' });
    const seen = [];
    const add = (extra) => (live, notes) => { seen.push(notes); return { ...reconcile(null, live, notes), ...extra }; };
    assert.deepEqual(await writer('k', add({ personality: 'Shy.' })), { text: '', notes: '[Personality]\nShy.' });
    assert.equal(state.library.records.k.notes, '[Personality]\nShy.');
    assert.equal((await writer('k', add({ history: 'Ohio.' }))).notes, '[Personality]\nShy.\n\n[History]\nOhio.');
    assert.deepEqual(seen, [null, '[Personality]\nShy.']);
});
test('a Weyland without MuseBox still gets the text', async () => {
    const writer = createMuseWriter({ request: async () => null, getLocalText: () => 'SPECIES: Elf', getName: () => 'Kit', saveNow: async () => {} });
    assert.deepEqual(await writer('k', (live) => ({ ...reconcile(null, live), appearance: 'Tall.' })), { text: 'SPECIES: Elf\n\n[Appearance]\nTall.', notes: null });
});

// The real MuseBox, when this folder sits in a Weyland install (or WEYLAND_ROOT names one).
const root = process.env.WEYLAND_ROOT ?? fileURLToPath(new URL('../../../../../', import.meta.url));
const core = `${root}/public/scripts/extensions/Weyland-MuseBox/app/core.js`;
test('the installed MuseBox reads back exactly what we save', { skip: !fs.existsSync(core) }, async () => {
    const { hydrate, describe, blank } = await import(pathToFileURL(core).href);
    assert.deepEqual(Object.keys(toMuseRecord(null, 'Kit', record).museRecord), Object.keys(blank('Kit')));
    for (const existing of [null, muse()]) {
        for (const over of [{}, { appearance: '' }, { outfit: '' }, { outfit: 'new' }, { other: 'Free text.' }, { history: 'In Notes.' }, { personalityIncluded: false }]) {
            const { museRecord, text } = toMuseRecord(existing, 'Kit', { ...record, ...over });
            const seen = hydrate({ name: 'Kit', text }, museRecord);
            assert.equal(seen.external, undefined);
            assert.deepEqual(seen, museRecord);
            assert.equal(describe(seen), text);
        }
    }
});
