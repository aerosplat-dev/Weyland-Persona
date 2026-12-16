import test from 'node:test';
import assert from 'node:assert/strict';
import { toRecord, assemblePersonaBlock, SECRETS_BLOCK, END_MARKER } from '../lib/format.js';
import {
    subbotBlock, rosterLine, rosterText, selectSubbots, buildSubbotEntries,
    SUBBOT_WORLD, ROSTER_ORDER, ROSTER_OPEN, ROSTER_CLOSE,
} from '../lib/subbot.js';

const alex = toRecord({
    fullName: 'Alexander "{{user}}" Dawson', age: 21, gender: 'Male', pronouns: 'he/him', species: 'Hellhound',
    degree: 'Biology', description: '{{user}} is tall. <USER> hates mornings.', personality: 'Red hair.',
    history: 'Grew up in Ohio.', relationships: 'Knows Rosa.', relationshipsExcluded: true,
    subbot: true, subbotLocation: 'Room 271', subbotSummary: 'Quiet transfer who fixes bikes',
});

test('subbot block names the persona, drops the secrets block and excluded sections', () => {
    const block = subbotBlock(alex, 'Alex');
    const rule = '='.repeat(20);
    assert.ok(block.startsWith(`${rule}\nAlex's Character Info\n${rule}\n\nFULL NAME: Alexander "Alex" Dawson\n`));
    assert.ok(block.endsWith(END_MARKER.replace('{{user}}', 'Alex')));
    assert.ok(block.includes("[Alex's DESCRIPTION]\nAlex is tall. Alex hates mornings.\n[END Alex's DESCRIPTION]"));
    assert.ok(block.includes("[Alex's PERSONALITY]\nRed hair.\n[END Alex's PERSONALITY]"));
    assert.ok(block.includes("[Alex's HISTORY]"));
    assert.ok(!block.includes('Knows Rosa.'));
    assert.ok(!block.includes(SECRETS_BLOCK.replaceAll('{{user}}', 'Alex')));
    assert.ok(!block.includes('PROTECT'));
    assert.ok(!/\{\{user\}\}|<user>/i.test(block));
    assert.ok(block.includes('{{getvar::21YO}}'), 'other macros stay for core to resolve');
    assert.ok(block.includes('SPECIES: Hellhound\nDEGREE: Biology\nROOM/LOCATION: Room 271\n\n'), 'location right under degree');
    assert.ok(!block.includes('fixes bikes'), 'the summary stays in the roster only');
});
test('subbot block replaces {{user}} in any case and keeps $ in names literal', () => {
    const block = subbotBlock(toRecord({ description: '{{USER}} and {{User}}' }), 'Mo$$');
    assert.ok(block.includes('Mo$$ and Mo$$'));
});
test('an empty persona has no subbot block', () => {
    assert.equal(subbotBlock(toRecord({ subbot: true, subbotSummary: 'x' }), 'Alex'), '');
});

test('roster line lists species, gender, age macro, degree, location and summary', () => {
    assert.equal(rosterLine(alex, 'Alex'), 'Alex: (Hellhound, Male, {{getvar::21YO}}, Biology, Room 271, Quiet transfer who fixes bikes)');
});
test('roster line skips empty parts and resolves {{user}} to the persona', () => {
    assert.equal(rosterLine(toRecord({ species: 'Elf', subbotSummary: '{{user}}\'s twin' }), 'Kai'), "Kai: (Elf, Kai's twin)");
    assert.equal(rosterLine(toRecord({}), 'Kai'), 'Kai');
});
test('roster text wraps the lines', () => {
    const text = rosterText(['A: (Elf)', 'B']);
    assert.ok(text.startsWith(ROSTER_OPEN + '\n'));
    assert.ok(text.endsWith('\nA: (Elf)\nB\n' + ROSTER_CLOSE));
});

const names = { a: 'Alex', b: 'Bea', c: 'Cy', d: 'Rosa', e: 'Me', f: 'alex', g: 'Empty', h: '  ' };
const records = {
    a: alex,
    b: toRecord({ species: 'Moth', subbot: true }),
    c: toRecord({ species: 'Elf', subbot: false }),
    d: toRecord({ species: 'Rose', subbot: true }),
    e: toRecord({ species: 'Human', subbot: true }),
    f: toRecord({ species: 'Dupe', subbot: true }),
    g: toRecord({ subbot: true }),
    h: toRecord({ species: 'Blank', subbot: true }),
};
const select = (over = {}) => selectSubbots({
    names, activeId: 'e', reservedNames: ['rosa'], getRecord: (id) => records[id] ?? null, ...over,
}).map(s => s.name);

test('only opted-in, non-active, non-{{char}}, non-empty personas are subbots, sorted, first name wins', () => {
    assert.deepEqual(select(), ['Alex', 'Bea']);
});
test('a persona named like the active persona is skipped', () => {
    assert.deepEqual(select({ activeId: 'f' }), ['Bea', 'Me']);
});
test('missing records and a missing {{char}} are handled', () => {
    assert.deepEqual(select({ reservedNames: undefined, getRecord: (id) => (id === 'd' ? records.d : null) }), ['Rosa']);
});

test('entries: one constant roster plus one keyed entry per subbot, like the official subbot entries', () => {
    const template = {
        key: [], content: '', constant: false, order: 100, position: 0, sticky: null, scanDepth: null, extra: 'kept',
        excludeRecursion: true, preventRecursion: false, delayUntilRecursion: 2,
    };
    const subbots = [{ id: 'a', name: 'Alex', record: alex }, { id: 'b', name: 'Bea', record: records.b }];
    const [roster, a, b, ...rest] = buildSubbotEntries(subbots, template);
    assert.equal(rest.length, 0);
    assert.equal(roster.constant, true);
    assert.deepEqual(roster.key, []);
    assert.equal(roster.position, 1);
    assert.equal(roster.order, ROSTER_ORDER);
    assert.equal(ROSTER_ORDER, 151, 'right after the official Character Roster (150)');
    assert.equal(roster.content, rosterText([rosterLine(alex, 'Alex'), rosterLine(records.b, 'Bea')]));
    assert.equal(roster.extra, 'kept');
    assert.deepEqual(a.key, ['Alex', '!Alex', '!alex']);
    assert.equal(a.content, subbotBlock(alex, 'Alex'));
    assert.equal(a.comment, 'Alex');
    for (const e of [a, b]) {
        assert.equal(e.constant, false);
        assert.equal(e.position, 1);
        assert.equal(e.order, 100);
        assert.equal(e.depth, 4);
        assert.equal(e.scanDepth, 2);
        assert.equal(e.caseSensitive, false);
        assert.equal(e.sticky, 0);
        assert.equal(e.selectiveLogic, 0);
        assert.deepEqual(e.keysecondary, []);
        assert.deepEqual(e.characterFilter, { isExclude: false, names: [], tags: [] });
    }
    for (const e of [roster, a, b]) {
        assert.equal(e.excludeRecursion, false, 'other lore that recurses may still pull a persona in');
        assert.equal(e.preventRecursion, true, 'never activates another entry');
        assert.equal(e.delayUntilRecursion, false);
    }
    assert.deepEqual(new Set([roster, a, b].map(e => `${e.world}.${e.uid}`)).size, 3);
    assert.ok([roster, a, b].every(e => e.world === SUBBOT_WORLD));
    assert.notEqual(a.key, b.key);
});
test('no subbots means no entries', () => {
    assert.deepEqual(buildSubbotEntries([], {}), []);
});

test('a persona whose name is a whole word of a reserved name is skipped; partial words are not', () => {
    const pick = (reservedNames, name = 'Blake') => selectSubbots({
        names: { x: name, me: 'Me' }, activeId: 'me', reservedNames, getRecord: () => toRecord({ species: 'Wolf', subbot: true }),
    }).map(s => s.name);
    assert.deepEqual(pick(['Blake & Serra']), []);
    assert.deepEqual(pick(['BLAKE']), []);
    assert.deepEqual(pick(['Blakely']), ['Blake']);
    assert.deepEqual(pick(['Ava', 'Blake']), []);
    assert.deepEqual(pick(['Mary Ann'], 'Mary Ann'), []);
    assert.deepEqual(pick([], 'Me'), [], 'the active persona name is reserved');
});
test('names core would read as a regex or macro are skipped', () => {
    for (const name of ['/Ava/i', '/x/', '{{char}}', 'Me<USER>']) {
        const got = selectSubbots({ names: { x: name }, activeId: 'none', getRecord: () => toRecord({ species: 'Elf', subbot: true }) });
        assert.deepEqual(got, [], name);
    }
});
test('uids are stable per persona id and unique', () => {
    const one = buildSubbotEntries([{ id: 'p1.png', name: 'A', record: records.b }], {});
    const two = buildSubbotEntries([{ id: 'p0.png', name: '0', record: records.b }, { id: 'p1.png', name: 'A', record: records.b }], {});
    assert.equal(one[1].uid, two[2].uid);
    assert.equal(new Set(two.map(e => e.uid)).size, 3);
    assert.ok(two.slice(1).every(e => Number.isInteger(e.uid) && e.uid > 0));
});
test('accented names keep their accents in the keys', () => {
    const record = toRecord({ species: 'Fox', subbot: true });
    const [picked] = selectSubbots({ names: { y: 'Yūto' }, activeId: 'me', getRecord: () => record });
    assert.equal(picked?.name, 'Yūto');
    const [, entry] = buildSubbotEntries([picked], {});
    assert.deepEqual(entry.key, ['Yūto', '!Yūto', '!yūto']);
});
test('the active persona is never a subbot: no keyed entry, no roster line, nor for a same-named persona', () => {
    const record = toRecord({ species: 'Fox', subbot: true });
    const names = { y: 'Yūto', dup: 'YŪTO', b: 'Bea' };
    const picked = selectSubbots({ names, activeId: 'y', reservedNames: ['Yūto'], getRecord: () => record });
    assert.deepEqual(picked.map(s => s.name), ['Bea']);
    const [roster, ...entries] = buildSubbotEntries(picked, {});
    assert.ok(!/yūto/i.test(roster.content));
    assert.ok(entries.every(e => !e.key.some(k => /yūto/i.test(k))));
});
test('subbot ROOM/LOCATION: under the last header line when there is no degree, absent when blank', () => {
    assert.ok(subbotBlock(toRecord({ species: 'Fox', subbotLocation: 'Sterling Hall 4B' }), 'Kit')
        .includes('SPECIES: Fox\nROOM/LOCATION: Sterling Hall 4B\n\n'));
    assert.ok(!subbotBlock(toRecord({ species: 'Fox' }), 'Kit').includes('ROOM/LOCATION'));
    assert.equal(subbotBlock(toRecord({ subbotLocation: 'Room 1' }), 'Kit'), '', 'a location alone is still an empty persona');
});
test('the native persona block never carries ROOM/LOCATION', () => {
    assert.ok(!assemblePersonaBlock(toRecord({ degree: 'Biology', subbot: true, subbotLocation: 'Room 271' })).includes('ROOM/LOCATION'));
});
test('Room / Location is used exactly as written, in the card and the roster', () => {
    const loc = 'Sterling Hall, Room 270, sharing bathroom with 268';
    const r = toRecord({ species: 'Fox', degree: 'Photography & Film', subbotLocation: loc });
    assert.ok(subbotBlock(r, 'Yūto').includes(`DEGREE: Photography & Film\nROOM/LOCATION: ${loc}\n`));
    assert.ok(rosterLine(r, 'Yūto').includes(`Photography & Film, ${loc})`));
});
