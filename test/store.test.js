import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, getSettings, defaultSettings } from '../lib/store.js';
import { toRecord } from '../lib/format.js';

test('getSettings creates defaults without sharing the default object', () => {
    const ext = {};
    const s = getSettings(ext);
    assert.deepEqual(s, { personas: {} });
    assert.notEqual(s, defaultSettings);
    assert.equal(ext['Weyland-Persona'], s);
});
test('getSettings back-fills missing keys', () => {
    const ext = { 'Weyland-Persona': { other: 1 } };
    assert.deepEqual(getSettings(ext), { other: 1, personas: {} });
});
test('store get returns a clone', () => {
    const ext = {};
    const store = createStore(() => ext);
    store.set('a.png', toRecord({ description: 'D' }));
    const got = store.get('a.png');
    got.description = 'X';
    assert.equal(store.get('a.png').description, 'D');
    assert.equal(store.get('missing'), null);
});
test('store set stores a clone', () => {
    const ext = {};
    const store = createStore(() => ext);
    const rec = toRecord({ description: 'D' });
    store.set('a.png', rec);
    rec.description = 'Y';
    assert.equal(store.get('a.png').description, 'D');
});
test('store prune removes unknown ids and ignores an empty id list', () => {
    const ext = {};
    const store = createStore(() => ext);
    store.set('a.png', toRecord({ description: 'A' }));
    store.set('b.png', toRecord({ description: 'B' }));
    store.prune([]);
    assert.ok(store.get('a.png') && store.get('b.png'));
    store.prune(['a.png']);
    assert.ok(store.get('a.png'));
    assert.equal(store.get('b.png'), null);
});
test('store follows a replaced settings object', () => {
    let ext = {};
    const store = createStore(() => ext);
    store.set('a.png', toRecord({ description: 'A' }));
    ext = {};
    assert.equal(store.get('a.png'), null);
});
