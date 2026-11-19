import test from 'node:test';
import assert from 'node:assert/strict';
import { createKeyMatcher } from '../lib/keyMatch.js';
import { parseRegexFromString } from './helpers.js';
import { exemptSpeciesEntries, SYNTHETIC_GROUP_TAG } from '../lib/groupExemption.js';

const sp = s => s.replaceAll('{{user}}', 'Alex');
const m = createKeyMatcher({ substituteParams: sp, parseRegexFromString, getCaseSensitive: () => false, getMatchWholeWords: () => true });
const E = (key, group, extra = {}) => ({ key, group, ...extra });

test('hybrid species splits same-group lore into separate synthetic groups', () => {
    const list = [E(['Kitsune'], 'Species Lore'), E(['Draconid'], 'Species Lore'), E(['Nekomimi'], 'Species Lore')];
    assert.equal(exemptSpeciesEntries([list], 'Kitsune Draconid', m, sp), 2);
    assert.equal(list[0].group, 'Species Lore::wtp::kitsune');
    assert.equal(list[1].group, 'Species Lore::wtp::draconid');
    assert.equal(list[2].group, 'Species Lore');
});
test('variants keyed on the same word stay together', () => {
    const list = [E(['vampire'], 'Vampire', { groupOverride: true, groupWeight: 50 }), E(['vampire'], 'Vampire', { groupWeight: 10 })];
    exemptSpeciesEntries([list], 'Vampire', m, sp);
    assert.deepEqual(list.map(e => e.group), ['Vampire::wtp::vampire', 'Vampire::wtp::vampire']);
    assert.equal(list[0].groupOverride, true);
    assert.equal(list[0].groupWeight, 50);
    assert.equal(list[1].groupWeight, 10);
});
test('multi-group entries map every group', () => {
    const list = [E(['Kitsune'], 'A, B')];
    exemptSpeciesEntries([list], 'Kitsune', m, sp);
    assert.equal(list[0].group, 'A::wtp::kitsune,B::wtp::kitsune');
});
test('constant, disabled, ungrouped and keyless entries are untouched', () => {
    const list = [E(['kitsune'], 'G', { constant: true }), E(['kitsune'], 'G', { disable: true }), E(['kitsune'], ''), { group: 'G' }, E('kitsune', 'G')];
    assert.equal(exemptSpeciesEntries([list], 'Kitsune', m, sp), 0);
    assert.deepEqual(list.map(e => e.group), ['G', 'G', '', 'G', 'G']);
});
test('nested arrays are not mutated', () => {
    const key = ['Eastern'], sec = ['draconid'];
    const e = E(key, 'G', { keysecondary: sec, selective: true, selectiveLogic: 0 });
    exemptSpeciesEntries([[e]], 'Eastern Draconid', m, sp);
    assert.equal(e.key, key); assert.equal(e.keysecondary, sec);
    assert.deepEqual(key, ['Eastern']); assert.deepEqual(sec, ['draconid']);
    assert.equal(e.group, 'G' + SYNTHETIC_GROUP_TAG + 'eastern');
});
test('blank species changes nothing', () => {
    const list = [E(['kitsune'], 'G')];
    assert.equal(exemptSpeciesEntries([list], '   ', m, sp), 0);
    assert.equal(list[0].group, 'G');
});
test('synthetic tag uses the resolved key', () => {
    const list = [E(['vampire'], 'V'), E(['Vampire '], 'V')];
    exemptSpeciesEntries([list], 'Vampire', m, sp);
    assert.equal(list[0].group, list[1].group);
});
test('commas in a regex key cannot split the synthetic group', () => {
    const list = [E(['/a{1,3}/'], 'G')];
    assert.equal(exemptSpeciesEntries([list], 'caaat', m, sp), 1);
    assert.equal(list[0].group.split(/,\s*/).length, 1);
});
