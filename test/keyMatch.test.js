import test from 'node:test';
import assert from 'node:assert/strict';
import { createKeyMatcher } from '../lib/keyMatch.js';

// Verbatim copy of core parseRegexFromString (public/scripts/world-info.js).
function parseRegexFromString(input) {
    let match = input.match(/^\/([\w\W]+?)\/([gimsuy]*)$/);
    if (!match) return null;
    let [, pattern, flags] = match;
    if (pattern.match(/(^|[^\\])\//)) return null;
    pattern = pattern.replace('\\/', '/');
    try { return new RegExp(pattern, flags); } catch (e) { return null; }
}
const substituteParams = s => s.replaceAll('{{user}}', 'Alex');
const make = (cs = false, ww = true) => createKeyMatcher({ substituteParams, parseRegexFromString, getCaseSensitive: () => cs, getMatchWholeWords: () => ww });
const m = make();

test('hybrid matches each species word', () => assert.equal(m.firstActivatingKey({ key: ['demonid', 'incubus'] }, 'Demonid (Incubus)'), 'demonid'));
test('whole-word: plural does not match singular key', () => {
    assert.equal(m.firstActivatingKey({ key: ['kitsune'] }, 'Kitsunes'), null);
    assert.equal(make(false, false).firstActivatingKey({ key: ['kitsune'] }, 'Kitsunes'), 'kitsune');
    assert.equal(m.firstActivatingKey({ key: ['kitsune'], matchWholeWords: false }, 'Kitsunes'), 'kitsune');
});
test('case-sensitive entry respects case', () => {
    assert.equal(m.firstActivatingKey({ key: ['kitsune'], caseSensitive: true }, 'Kitsune'), null);
    assert.equal(m.firstActivatingKey({ key: ['Kitsune'], caseSensitive: true }, 'Kitsune'), 'Kitsune');
    assert.equal(make(true).firstActivatingKey({ key: ['kitsune'] }, 'Kitsune'), null);
});
test('multi-word key uses substring match', () => assert.equal(m.firstActivatingKey({ key: ['dragon girl'] }, 'Dragon Girl'), 'dragon girl'));
test('regex key', () => assert.equal(m.firstActivatingKey({ key: ['/^moth/i'] }, 'Moth Folk'), '/^moth/i'));
test('macro key is substituted', () => assert.equal(m.firstActivatingKey({ key: ['{{user}}'] }, 'Alex'), '{{user}}'));
test('empty and whitespace keys never match', () => {
    assert.equal(m.firstActivatingKey({ key: ['', '   '] }, 'Moth'), null);
});
test('AND_ANY needs a secondary on the species text', () => {
    const e = { key: ['Eastern', 'eastern'], keysecondary: ['draconid', 'drake'], selective: true, selectiveLogic: 0 };
    assert.equal(m.firstActivatingKey(e, 'Eastern Draconid'), 'Eastern');
    assert.equal(m.firstActivatingKey(e, 'Eastern Kitsune'), null);
});
test('NOT_ALL, NOT_ANY, AND_ALL', () => {
    const base = { key: ['moth'], selective: true };
    assert.equal(m.firstActivatingKey({ ...base, keysecondary: ['moth', 'dust'], selectiveLogic: 1 }, 'Moth Folk'), 'moth');
    assert.equal(m.firstActivatingKey({ ...base, keysecondary: ['moth', 'dust'], selectiveLogic: 3 }, 'Moth Folk'), null);
    assert.equal(m.firstActivatingKey({ ...base, keysecondary: ['human'], selectiveLogic: 2 }, 'Moth Folk'), 'moth');
    assert.equal(m.firstActivatingKey({ ...base, keysecondary: ['moth', 'folk'], selectiveLogic: 3 }, 'Moth Folk'), 'moth');
    assert.equal(m.firstActivatingKey({ ...base, keysecondary: ['moth', 'folk'], selectiveLogic: 1 }, 'Moth Folk'), null);
    assert.equal(m.firstActivatingKey({ ...base, keysecondary: ['folk'], selectiveLogic: 2 }, 'Moth Folk'), null);
});
test('non-selective entry ignores secondaries', () => {
    assert.equal(m.firstActivatingKey({ key: ['moth'], keysecondary: ['dust'], selective: false }, 'Moth Folk'), 'moth');
});
test('species with regex-special characters', () => {
    assert.equal(m.firstActivatingKey({ key: ['moth'] }, '(Moth) [Folk]'), 'moth');
    assert.doesNotThrow(() => m.firstActivatingKey({ key: ['(moth)'] }, '(Moth) [Folk]'));
    assert.doesNotThrow(() => m.firstActivatingKey({ key: ['[folk'] }, '(Moth) [Folk]'));
});
