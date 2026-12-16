import test from 'node:test';
import assert from 'node:assert/strict';
import { createController } from '../lib/controller.js';
import { createStore } from '../lib/store.js';
import {
    toRecord, assemblePersonaBlock, END_MARKER, HISTORY_OPEN, SECRETS_BLOCK, PERSONALITY_OPEN, ROOM_OPEN,
    DESCRIPTION_OPEN, DESCRIPTION_CLOSE,
} from '../lib/format.js';

const desc = (text) => `${DESCRIPTION_OPEN}\n${text}\n${DESCRIPTION_CLOSE}`;

function setup({ names = { a: 'Alice' }, activeId = 'a', native = {}, positionDefault = true } = {}) {
    const settings = {};
    const store = createStore(() => settings);
    const calls = [];
    const state = { activeId, names: { ...names }, native: { ...native }, positionDefault, species: null, rendered: null };
    const host = {
        getActiveId: () => state.activeId,
        getPersonaNames: () => state.names,
        getNativeText: () => state.native[state.activeId] ?? '',
        getNativeTextOf: (id) => state.native[id] ?? '',
        writeNativeText: (t) => { calls.push(['write', t]); state.native[state.activeId] = t; },
        isPositionDefault: () => state.positionDefault,
        lockPosition: () => { calls.push(['lock']); state.positionDefault = false; },
        setSpeciesScanText: (t) => { calls.push(['species', t]); state.species = t; },
        saveSettings: () => calls.push(['save']),
        renderFields: (r) => { calls.push(['render']); state.rendered = r; },
    };
    const controller = createController({ store, host });
    const count = (name) => calls.filter((c) => c[0] === name).length;
    return { controller, store, state, calls, count, settings };
}

test('hand-written persona is converted once', () => {
    const t = setup({ native: { a: 'Tall.' } });
    t.controller.refresh();
    assert.deepEqual(t.calls.filter((c) => c[0] === 'write'), [['write', desc('Tall.') + '\n\n' + END_MARKER]]);
    assert.equal(t.count('save'), 1);
    assert.deepEqual(t.calls.filter((c) => c[0] === 'species'), [['species', '']]);
    assert.equal(t.store.get('a').description, 'Tall.');
});

test('refresh is idempotent', () => {
    const t = setup({ native: { a: 'Tall.' } });
    t.controller.refresh();
    t.calls.length = 0;
    t.controller.refresh();
    assert.equal(t.count('write'), 0);
    assert.equal(t.count('save'), 0);
});

test('species follows the active persona', () => {
    const t = setup({ names: { a: 'Alice', b: 'Bob' } });
    t.controller.refresh();
    t.controller.edit({ species: 'Kitsune' });
    assert.equal(t.state.species, 'Kitsune');
    assert.equal(t.controller.getActiveSpecies(), 'Kitsune');
    t.state.activeId = 'b';
    t.controller.refresh();
    assert.equal(t.state.species, '');
    assert.equal(t.controller.getActiveSpecies(), '');
    t.state.activeId = 'a';
    t.controller.refresh();
    assert.equal(t.state.species, 'Kitsune');
});

test('non-persona avatar', () => {
    const t = setup({ activeId: 'zzz' });
    t.controller.refresh();
    assert.deepEqual(t.calls, [['species', '']]);
    assert.equal(t.controller.getActiveSpecies(), '');
});

test('empty persona list never prunes', () => {
    const t = setup();
    t.controller.refresh();
    t.controller.edit({ species: 'Elf' });
    t.state.names = {};
    t.controller.refresh();
    assert.equal(t.store.get('a').species, 'Elf');
});

test('deleted persona is pruned', () => {
    const t = setup({ names: { a: 'Alice', b: 'Bob' } });
    t.controller.refresh();
    t.controller.edit({ species: 'Elf' });
    t.state.activeId = 'b';
    t.controller.refresh();
    delete t.state.names.a;
    t.controller.refresh();
    assert.equal(t.store.get('a'), null);
    assert.ok(t.store.get('b'));
});

test('position is locked when not default', () => {
    const t = setup({ positionDefault: false });
    t.controller.refresh();
    assert.equal(t.count('lock'), 1);
    const u = setup({ positionDefault: true });
    u.controller.refresh();
    assert.equal(u.count('lock'), 0);
});

test('editing history adds history and secrets; excluding removes both but keeps the text', () => {
    const t = setup({ native: { a: 'Tall.' } });
    t.controller.refresh();
    t.controller.edit({ history: 'Secret past' });
    assert.ok(t.state.native.a.includes(HISTORY_OPEN));
    assert.ok(t.state.native.a.includes('Secret past'));
    assert.ok(t.state.native.a.includes(SECRETS_BLOCK));
    t.controller.edit({ historyExcluded: true });
    assert.ok(!t.state.native.a.includes('Secret past'));
    assert.ok(!t.state.native.a.includes(SECRETS_BLOCK));
    assert.equal(t.store.get('a').history, 'Secret past');
    assert.equal(t.store.get('a').historyExcluded, true);
});

test('personality and room sit between description and relationships; exclude keeps the text', () => {
    const t = setup({ native: { a: 'Tall.' } });
    t.controller.refresh();
    t.controller.edit({ relationships: 'Knows Rosa.' });
    t.controller.edit({ room: 'Dorm 4B.' });
    t.controller.edit({ personality: 'Red hair.' });
    const n = t.state.native.a;
    const at = (s) => n.indexOf(s);
    assert.ok(at('Tall.') < at(PERSONALITY_OPEN) && at(PERSONALITY_OPEN) < at(ROOM_OPEN) && at(ROOM_OPEN) < at('Knows Rosa.'));
    assert.ok(!n.includes(SECRETS_BLOCK));
    t.controller.edit({ personalityExcluded: true, roomExcluded: true });
    assert.equal(t.state.native.a, desc('Tall.') + "\n\n[{{user}}'s RELATIONSHIPS]\nKnows Rosa.\n[END {{user}}'s RELATIONSHIPS]\n\n" + END_MARKER);
    assert.equal(t.store.get('a').personality, 'Red hair.');
    assert.equal(t.store.get('a').room, 'Dorm 4B.');
    t.controller.edit({ roomExcluded: false });
    assert.ok(t.state.native.a.includes(ROOM_OPEN) && !t.state.native.a.includes(PERSONALITY_OPEN));
});

test('a v1.0 stored record without personality/room loads as a no-op and still edits', () => {
    const old = {
        fullName: 'A B', age: 21, gender: '', pronouns: '', species: 'Elf', description: 'Tall.',
        relationships: 'R', relationshipsExcluded: false, history: 'H', historyExcluded: true,
    };
    const native = assemblePersonaBlock(old);
    const t = setup({ native: { a: native } });
    t.settings['Weyland-Persona'] = { personas: { a: old } };
    t.controller.refresh();
    assert.equal(t.count('write'), 0);
    assert.equal(t.count('save'), 0);
    assert.equal(t.state.native.a, native);
    assert.equal(t.state.rendered.personality, '');
    assert.equal(t.state.rendered.roomExcluded, false);
    t.controller.edit({ personality: 'Red hair.' });
    assert.ok(t.state.native.a.includes(PERSONALITY_OPEN));
    assert.equal(t.store.get('a').history, 'H');
    assert.equal(t.store.get('a').historyExcluded, true);
});

test('edit on a persona without a stored record reconciles native text first', () => {
    const t = setup({ native: { a: 'Hand written.' } });
    t.controller.edit({ species: 'Elf' });
    const rec = t.store.get('a');
    assert.equal(rec.description, 'Hand written.');
    assert.equal(rec.species, 'Elf');
    assert.ok(t.state.native.a.includes('Hand written.'));
});

test('edit on a non-persona is a no-op', () => {
    const t = setup({ activeId: 'zzz' });
    t.controller.edit({ species: 'Elf' });
    assert.deepEqual(t.calls, []);
});

test('duplicate inherits excluded sections', () => {
    const t = setup({ names: { a: 'Alice' } });
    t.controller.refresh();
    t.controller.edit({ description: 'D', history: 'Secret', historyExcluded: true });
    const nativeA = t.state.native.a;
    t.controller.noteDuplicateClicked();
    t.state.names = { a: 'Alice', n: 'Alice' };
    t.state.activeId = 'n';
    t.state.native.n = nativeA;
    t.controller.refresh();
    const rec = t.store.get('n');
    assert.equal(rec.history, 'Secret');
    assert.equal(rec.historyExcluded, true);
    // seed consumed: a second new persona with the same name does not inherit
    t.state.names = { a: 'Alice', n: 'Alice', m: 'Alice' };
    t.state.activeId = 'm';
    t.state.native.m = nativeA;
    t.controller.refresh();
    assert.equal(t.store.get('m').history, '');
});

test('description containing our markers is stable across refreshes', () => {
    const t = setup();
    t.controller.refresh();
    t.controller.edit({ description: 'x\n\n' + END_MARKER });
    t.calls.length = 0;
    t.controller.refresh();
    t.controller.refresh();
    assert.equal(t.count('write'), 0);
    assert.equal(t.count('save'), 0);
    assert.equal(t.state.native.a, assemblePersonaBlock(toRecord({ description: 'x\n\n' + END_MARKER })));
});

// Finding 1(b): a stale store must never overwrite native text written outside the panel.
test('edit after an outside native write keeps the outside text and drops the stale patch', () => {
    const t = setup({ native: { a: 'Tall.' } });
    t.controller.refresh();
    // e.g. the official QR's /dom value=... [id="persona_description"] going through core, not the panel
    t.state.native.a = '[USER INFO]\nName: Kai\nSpecies: Fox';
    t.calls.length = 0;
    t.controller.edit({ species: 'Kitsune' });
    assert.ok(t.state.native.a.includes('[USER INFO]\nName: Kai\nSpecies: Fox'));
    assert.ok(!t.state.native.a.includes('Kitsune'));
    assert.equal(t.store.get('a').species, '');
    assert.equal(t.store.get('a').description, '[USER INFO]\nName: Kai\nSpecies: Fox');
    assert.equal(t.count('render'), 1);
    assert.equal(t.state.rendered.description, '[USER INFO]\nName: Kai\nSpecies: Fox');
    assert.equal(t.state.species, '');
});

test('stale edit keeps a stored excluded history', () => {
    const t = setup({ native: { a: 'Tall.' } });
    t.controller.refresh();
    t.controller.edit({ history: 'A1 secret' });
    t.controller.edit({ historyExcluded: true });
    t.state.native.a = 'Rewritten outside.';
    t.controller.edit({ species: 'Kitsune' });
    const rec = t.store.get('a');
    assert.equal(rec.description, 'Rewritten outside.');
    assert.equal(rec.history, 'A1 secret');
    assert.equal(rec.historyExcluded, true);
    assert.equal(rec.species, '');
});

test('the edit after a dropped stale patch applies normally', () => {
    const t = setup({ native: { a: 'Tall.' } });
    t.controller.refresh();
    t.state.native.a = 'Outside.';
    t.controller.edit({ species: 'Kitsune' });
    t.calls.length = 0;
    t.controller.edit({ species: 'Kitsune' });
    assert.equal(t.store.get('a').species, 'Kitsune');
    assert.equal(t.store.get('a').description, 'Outside.');
    assert.ok(t.state.native.a.includes('SPECIES: Kitsune'));
    assert.ok(t.state.native.a.includes('Outside.'));
    assert.equal(t.count('render'), 0);
});

// Finding 2 (scoped: the stale path above must render, per finding 1(b)).
test('edit never renders on a persona without a stored record', () => {
    const t = setup({ native: { a: 'Hand written.' } });
    t.controller.edit({ species: 'Kitsune ' });
    assert.equal(t.count('render'), 0);
    assert.equal(t.state.rendered, null);
    assert.equal(t.store.get('a').species, 'Kitsune');
    assert.equal(t.store.get('a').description, 'Hand written.');
});

test('edit never renders when the store matches the native text', () => {
    const t = setup({ native: { a: 'Tall.' } });
    t.controller.refresh();
    t.calls.length = 0;
    t.controller.edit({ species: 'Kitsune ' });
    t.controller.edit({ species: 'Kitsune D' });
    assert.equal(t.count('render'), 0);
    assert.equal(t.store.get('a').species, 'Kitsune D');
});

// Finding 3: pending duplicates.
function alexWithSecret() {
    const t = setup({ names: { a: 'Alex' }, native: { a: 'Tall.' } });
    t.controller.refresh();
    t.controller.edit({ history: 'A1 secret' });
    t.controller.edit({ historyExcluded: true });
    return t;
}

test('cancelled duplicate then Create with the same name does not seed', () => {
    const t = alexWithSecret();
    t.controller.noteDuplicateClicked(); // user cancels core's confirm: nothing else happens
    t.state.names = { a: 'Alex', n: 'Alex' }; // core's createDummyPersona: new id, description ''
    t.state.activeId = 'n';
    t.controller.refresh();
    const rec = t.store.get('n');
    assert.equal(rec.history, '');
    assert.equal(rec.historyExcluded, false);
});

test('confirmed duplicate seeds the excluded section', () => {
    const t = alexWithSecret();
    t.controller.noteDuplicateClicked();
    t.state.names = { a: 'Alex', n: 'Alex' };
    t.state.activeId = 'n';
    t.state.native.n = t.state.native.a;
    t.controller.refresh();
    const rec = t.store.get('n');
    assert.equal(rec.history, 'A1 secret');
    assert.equal(rec.historyExcluded, true);
    assert.equal(rec.description, 'Tall.');
});

test('repeated duplicate clicks keep only the newest snapshot', () => {
    const t = alexWithSecret();
    t.controller.noteDuplicateClicked(); // cancelled
    t.controller.edit({ description: 'Taller.' });
    t.controller.edit({ history: 'A2 secret' });
    t.controller.noteDuplicateClicked(); // confirmed
    const oldNative = assemblePersonaBlock(toRecord({ description: 'Tall.' }));
    // A persona whose native text equals the first (cancelled) snapshot must not be seeded.
    t.state.names = { a: 'Alex', o: 'Alex' };
    t.state.activeId = 'o';
    t.state.native.o = oldNative;
    t.controller.refresh();
    assert.equal(t.store.get('o').history, '');
    t.state.names = { a: 'Alex', o: 'Alex', n: 'Alex' };
    t.state.activeId = 'n';
    t.state.native.n = t.state.native.a;
    t.controller.refresh();
    const rec = t.store.get('n');
    assert.equal(rec.description, 'Taller.');
    assert.equal(rec.history, 'A2 secret');
    assert.equal(rec.historyExcluded, true);
});

test('a duplicate with empty native text is never seeded', () => {
    const t = setup({ names: { a: 'Alex' } });
    t.controller.refresh();
    t.controller.edit({ history: 'Only secret' });
    t.controller.edit({ historyExcluded: true });
    assert.equal(t.state.native.a, '');
    t.controller.noteDuplicateClicked();
    t.state.names = { a: 'Alex', n: 'Alex' };
    t.state.activeId = 'n';
    t.state.native.n = '';
    t.controller.refresh();
    assert.equal(t.store.get('n').history, '');
});

test('duplicate click on a non-persona avatar records nothing', () => {
    const t = setup({ names: { a: 'Alex' }, activeId: 'toString' });
    t.controller.noteDuplicateClicked();
    assert.deepEqual(t.calls, []);
    t.state.names = { a: 'Alex', n: 'Alex' };
    t.state.activeId = 'n';
    t.controller.refresh();
    assert.equal(t.store.get('n').history, '');
});

test('subbots: opted-in personas other than the active one, native text winning, nothing written', () => {
    const t = setup({ names: { a: 'Alice', b: 'Bea', c: 'Cy' }, native: { a: 'Me.', b: 'Edited outside.', c: '' } });
    t.settings['Weyland-Persona'] = { personas: {
        a: toRecord({ description: 'Me.', subbot: true }),
        b: toRecord({ description: 'Old.', subbot: true, subbotSummary: 'Moth girl' }),
        c: toRecord({ description: 'Never written.', subbot: true }),
    } };
    const before = JSON.stringify(t.settings);
    const subbots = t.controller.getSubbots(['Rosa']);
    assert.deepEqual(subbots.map(s => s.name), ['Bea']);
    assert.equal(subbots[0].record.description, 'Edited outside.');
    assert.equal(subbots[0].record.subbotSummary, 'Moth girl');
    assert.equal(JSON.stringify(t.settings), before);
    assert.equal(t.calls.length, 0);
    assert.deepEqual(t.controller.getSubbots(['bea']).map(s => s.name), []);
});
test('subbot fields edit without touching the native text', () => {
    const t = setup({ native: { a: 'Tall.' } });
    t.controller.refresh();
    const native = t.state.native.a;
    t.controller.edit({ subbot: true });
    t.controller.edit({ subbotLocation: 'Room 271', subbotSummary: 'Quiet.' });
    assert.equal(t.state.native.a, native);
    assert.equal(t.store.get('a').subbot, true);
    assert.equal(t.store.get('a').subbotLocation, 'Room 271');
});

test('a duplicate of a subbot persona is not a subbot, but keeps the subbot fields', () => {
    const t = setup({ names: { a: 'Alice' }, native: { a: 'Tall.' } });
    t.controller.refresh();
    t.controller.edit({ subbot: true, subbotLocation: 'Room 271' });
    t.controller.noteDuplicateClicked();
    t.state.names.b = 'Alice';
    t.state.native.b = t.state.native.a;
    t.state.activeId = 'b';
    t.controller.refresh();
    assert.equal(t.store.get('b').subbot, false);
    assert.equal(t.store.get('b').subbotLocation, 'Room 271');
    assert.equal(t.store.get('a').subbot, true);
});
test('a stale panel still applies a subbot toggle, while dropping block-field edits', () => {
    const t = setup({ native: { a: 'Tall.' } });
    t.controller.refresh();
    t.state.native.a = 'Changed elsewhere.';
    t.controller.edit({ subbot: true, description: 'stale edit' });
    assert.equal(t.store.get('a').subbot, true);
    assert.equal(t.store.get('a').description, 'Changed elsewhere.');
    assert.equal(t.state.rendered.subbot, true);
});

test('an old-shape store: edit converts first, and a subbot read converts in memory without writing', () => {
    const oldText = "FULL NAME: Bob\n\nChatty.\n\n" + END_MARKER;
    const t = setup({ names: { a: 'Alice', b: 'Bob' }, native: { a: oldText, b: oldText } });
    const old = { fullName: 'Bob', description: 'Chatty.', appearance: 'Tall.', appearanceExcluded: true, subbot: true };
    t.store.set('a', old);
    t.store.set('b', old);
    // store.set normalises through toRecord, so put the old shape back the way an old settings file holds it.
    t.settings['Weyland-Persona'].personas.a = { ...old };
    t.settings['Weyland-Persona'].personas.b = { ...old };
    t.controller.edit({ subbotSummary: 'Loud.' });
    assert.equal(t.store.get('a').description, 'Tall.');
    assert.equal(t.store.get('a').personality, 'Chatty.');
    assert.equal(t.store.get('a').subbotSummary, 'Loud.');
    assert.ok(!('appearance' in t.store.get('a')));
    const [bob] = t.controller.getSubbots([]);
    assert.equal(bob.record.description, 'Tall.');
    assert.equal(bob.record.personality, 'Chatty.');
    assert.equal(t.state.native.b, oldText, 'another persona\'s native text is never written');
});
