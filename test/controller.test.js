import test from 'node:test';
import assert from 'node:assert/strict';
import { createController } from '../lib/controller.js';
import { createStore } from '../lib/store.js';
import { toRecord, assemblePersonaBlock, END_MARKER, HISTORY_OPEN, SECRETS_BLOCK } from '../lib/format.js';

function setup({ names = { a: 'Alice' }, activeId = 'a', native = {}, positionDefault = true } = {}) {
    const settings = {};
    const store = createStore(() => settings);
    const calls = [];
    const state = { activeId, names: { ...names }, native: { ...native }, positionDefault, species: null, rendered: null };
    const host = {
        getActiveId: () => state.activeId,
        getPersonaNames: () => state.names,
        getNativeText: () => state.native[state.activeId] ?? '',
        writeNativeText: (t) => { calls.push(['write', t]); state.native[state.activeId] = t; },
        isPositionDefault: () => state.positionDefault,
        lockPosition: () => { calls.push(['lock']); state.positionDefault = false; },
        setSpeciesScanText: (t) => { calls.push(['species', t]); state.species = t; },
        saveSettings: () => calls.push(['save']),
        renderFields: (r) => { state.rendered = r; },
    };
    const controller = createController({ store, host });
    const count = (name) => calls.filter((c) => c[0] === name).length;
    return { controller, store, state, calls, count, settings };
}

test('hand-written persona is converted once', () => {
    const t = setup({ native: { a: 'Tall.' } });
    t.controller.refresh();
    assert.deepEqual(t.calls.filter((c) => c[0] === 'write'), [['write', 'Tall.\n\n' + END_MARKER]]);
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
