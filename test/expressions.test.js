import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    EXPRESSION_LABELS, OUTFIT_IDS, MANIFEST_BASE, personaFolder, outfitFolder, isAllowedImage, extensionFor, matchPersona,
    isHideNsfw, normalizeOutfit, sceneOutfit, countImages, pickExpression, parseManifestUrl, sameName,
    lastMessages, moodText, moodLabel, sidesValue,
} from '../lib/expressions/core.js';
import { answerManifest, installManifestBridge } from '../lib/expressions/bridge.js';
import { createExpressionStorage } from '../lib/expressions/storage.js';
import { createMoodReader, resolvePersonaSide } from '../lib/expressions/personaSide.js';
import { toRecord, STORE_ONLY_FIELDS } from '../lib/format.js';
import { reconcile } from '../lib/reconcile.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sprite = (outfit, label, ext = 'webp') => ({ label, path: `/characters/Registrar-Persona-x/${outfit}/${label}.${ext}` });

test('the 28 labels match registrar-expressions\' defaults, in the Registrar\'s order', () => {
    const source = fs.readFileSync(path.join(process.env.WEYLAND_ROOT ?? path.join(root, '../../../..'), 'public/scripts/extensions/registrar-expressions/index.js'), 'utf8');
    const block = source.match(/DEFAULT_EXPRESSION_LABELS = \[([\s\S]*?)\]/)?.[1] ?? '';
    const theirs = [...block.matchAll(/'([a-z]+)'/g)].map(m => m[1]);
    assert.equal(EXPRESSION_LABELS.length, 28);
    assert.deepEqual([...EXPRESSION_LABELS], theirs);
    assert.deepEqual([...OUTFIT_IDS], ['clothed', 'underwear', 'nude']);
});

test('persona folders sit beside the Registrar downloads but never match their cleanup pattern', () => {
    const hashed = /^Registrar-Persona-[A-Za-z0-9_-]+-[0-9a-f]{8}$/;
    assert.match(personaFolder('1734567890-Alex.png'), /^Registrar-Persona-1734567890-Alex-[0-9a-f]{8}$/);
    assert.match(personaFolder('user-default.png'), /^Registrar-Persona-user-default-[0-9a-f]{8}$/);
    assert.match(personaFolder('Yūto Tanaka.webp'), /^Registrar-Persona-Y_to_Tanaka-[0-9a-f]{8}$/);
    // Nothing but [A-Za-z0-9_-]: no path separators or dots survive.
    assert.match(personaFolder('../../etc/passwd'), /^Registrar-Persona-etc_passwd-[0-9a-f]{8}$/);
    assert.match(personaFolder('???.png'), /^Registrar-Persona-persona-[0-9a-f]{8}$/);
    assert.match(personaFolder('.png'), hashed);
    assert.equal(personaFolder(''), null);
    assert.equal(personaFolder('   '), null);
    assert.equal(personaFolder('Alex.png'), personaFolder('Alex.png'), 'stable');
    // Names that clean up the same still get their own folders (also on a case-blind disk).
    for (const [a, b] of [['a.png', 'a.webp'], ['a b.png', 'a_b.png'], ['Ölaf.png', 'Ülaf.png'], ['Alex.png', 'alex.png']]) {
        assert.notEqual(personaFolder(a).toLowerCase(), personaFolder(b).toLowerCase(), `${a} / ${b}`);
    }
    assert.doesNotMatch(personaFolder('12345.png'), /^Registrar-(\d+)$/);
    assert.equal(outfitFolder('a.png', 'underwear'), `${personaFolder('a.png')}/underwear`);
    assert.equal(outfitFolder('a.png', 'swimsuit'), null);
    assert.equal(outfitFolder('', 'clothed'), null);
});

test('uploads take PNG, WebP and AVIF only; crops are saved as WebP or PNG', () => {
    for (const type of ['image/png', 'image/webp', 'image/avif', 'IMAGE/PNG']) assert.ok(isAllowedImage({ type }), type);
    for (const type of ['image/jpeg', 'image/gif', '', undefined]) assert.ok(!isAllowedImage({ type }), String(type));
    assert.ok(!isAllowedImage(null));
    assert.equal(extensionFor('image/webp'), 'webp');
    assert.equal(extensionFor('image/png'), 'png');
    assert.equal(extensionFor(''), 'png');
});

test('hide-NSFW reads the chat variable first, then the global one', () => {
    assert.equal(isHideNsfw({ NSFW: 'true' }, { NSFW: 'false' }), true);
    assert.equal(isHideNsfw({ NSFW: 'off' }, { NSFW: 'true' }), false);
    assert.equal(isHideNsfw({}, { NSFW: 'on' }), true);
    assert.equal(isHideNsfw(undefined, undefined), false);
});

test('scene outfit follows the main character like registrar-expressions\' side characters', () => {
    assert.equal(normalizeOutfit('Lingerie'), 'underwear');
    assert.equal(normalizeOutfit('Naked'), 'nude');
    assert.equal(normalizeOutfit('Regular Outfit'), 'clothed');
    assert.equal(sceneOutfit({ leftFolder: 'Kris/Lingerie' }), 'underwear');
    assert.equal(sceneOutfit({ leftFolder: 'Kris/Naked', lastReply: '[LG]' }), 'nude', 'the portrait folder wins');
    assert.equal(sceneOutfit({ leftFolder: 'Weybot/Female', lastReply: 'x [NK]' }), 'nude', 'Male/Female/Other are not outfits');
    assert.equal(sceneOutfit({ lastReply: 'Hi [Joy] [LG]' }), 'underwear');
    assert.equal(sceneOutfit({ lastReply: 'Hi [NK]' }), 'nude');
    assert.equal(sceneOutfit({ leftFolder: 'Kris' }), 'clothed');
    assert.equal(sceneOutfit({}), 'clothed');
    assert.equal(sceneOutfit({ leftFolder: 'Kris/Naked', lastReply: '[NK]', hideNsfw: true }), 'clothed');
});

test('image picking falls back to Clothed, then to neutral', () => {
    const sets = {
        clothed: [sprite('clothed', 'joy'), sprite('clothed', 'neutral')],
        underwear: [sprite('underwear', 'neutral')],
        nude: [],
    };
    assert.equal(countImages(sets), 3);
    assert.equal(countImages({}), 0);
    assert.deepEqual(pickExpression(sets, 'underwear', 'joy'), { path: sets.underwear[0].path, outfit: 'underwear', emotion: 'neutral' });
    assert.deepEqual(pickExpression(sets, 'nude', 'joy'), { path: sets.clothed[0].path, outfit: 'clothed', emotion: 'joy' });
    assert.deepEqual(pickExpression(sets, 'clothed', 'anger'), { path: sets.clothed[1].path, outfit: 'clothed', emotion: 'neutral' });
    assert.equal(pickExpression({ clothed: [sprite('clothed', 'joy')] }, 'clothed', 'anger'), null);
    assert.equal(pickExpression({}, 'clothed', 'joy'), null);
});

test('manifest URLs are recognised exactly; names compare like lore keys, accents kept', () => {
    assert.deepEqual(parseManifestUrl(`${MANIFEST_BASE}Y%C5%ABto/clothed`), { name: 'Yūto', outfit: 'clothed' });
    assert.deepEqual(parseManifestUrl(`${MANIFEST_BASE}Alex%20Smith/nude?x=1`), { name: 'Alex Smith', outfit: 'nude' });
    assert.equal(parseManifestUrl(`${MANIFEST_BASE}Alex`), null);
    assert.equal(parseManifestUrl(`${MANIFEST_BASE}Alex/clothed/extra`), null);
    assert.equal(parseManifestUrl(`${MANIFEST_BASE}%E0%A4%A/clothed`), null);
    assert.equal(parseManifestUrl('https://registrar.weybooru.com/character/388'), null);
    assert.equal(parseManifestUrl('/api/sprites/get?name=x'), null);
    assert.ok(sameName('yūto', 'Yūto'));
    assert.ok(sameName('Yu\u0304to', 'Yūto'), 'decomposed and composed forms are the same name');
    assert.ok(!sameName('Yuto', 'Yūto'));
    assert.ok(!sameName('', ''));
});

test('mood comes from the last user message; outfit from the last model reply', () => {
    const chat = [
        { is_user: true, mes: 'first' },
        { is_user: false, mes: 'reply one [LG]' },
        { is_user: true, mes: 'I am so happy to see you!' },
        { is_user: false, is_system: true, mes: 'hidden' },
    ];
    assert.deepEqual(lastMessages(chat), { user: 'I am so happy to see you!', reply: 'reply one [LG]' });
    assert.deepEqual(lastMessages([]), { user: '', reply: '' });
    assert.deepEqual(lastMessages(null), { user: '', reply: '' });
    assert.equal(moodText('  ok  '), '');
    assert.equal(moodText('  Fine, go.  '), 'Fine, go.');
    assert.equal(moodLabel(' Joy '), 'joy');
    assert.equal(moodLabel(undefined), 'neutral');
    assert.equal(sidesValue(true, true), 'both');
    assert.equal(sidesValue(false, true), 'right');
    assert.equal(sidesValue(true, false), 'left');
    assert.equal(sidesValue(false, false), null);
});

test('the right-side persona uses its own mood and the scene outfit', async () => {
    const sets = { clothed: [sprite('clothed', 'joy'), sprite('clothed', 'neutral')], underwear: [sprite('underwear', 'joy')], nude: [] };
    const seen = [];
    const classify = async (text) => { seen.push(text); return 'joy'; };
    const messages = [{ is_user: false, mes: 'She smiles. [Joy] [LG]' }, { is_user: true, mes: 'That is wonderful news!' }];
    const result = await resolvePersonaSide({ sets, messages, classify });
    assert.deepEqual(result, { path: sets.underwear[0].path, outfit: 'underwear', emotion: 'joy' });
    assert.deepEqual(seen, ['That is wonderful news!']);

    const short = await resolvePersonaSide({ sets, messages: [{ is_user: true, mes: 'ok' }], classify: async () => { throw new Error('unused'); } });
    assert.equal(short.emotion, 'neutral');
    const broken = await resolvePersonaSide({ sets, messages, classify: async () => { throw new Error('no classifier'); } });
    assert.equal(broken.emotion, 'neutral');
    const hidden = await resolvePersonaSide({ sets, messages, hideNsfw: true, classify });
    assert.equal(hidden.outfit, 'clothed');
    assert.equal(await resolvePersonaSide({ sets: { clothed: [], underwear: [], nude: [] }, messages, classify }), null);
});

// --- Bridge ---

function fakeResponse(body, init) {
    return { body, status: init.status, ok: init.status >= 200 && init.status < 300, headers: init.headers ?? {} };
}

test('the bridge answers only for a persona subbot with uploads', async () => {
    const sets = { clothed: [sprite('clothed', 'joy')], underwear: [], nude: [] };
    const deps = {
        findPersona: (name) => (sameName(name, 'Yūto') ? { id: 'yuto.png' } : null),
        listSets: async (id) => (id === 'yuto.png' ? sets : {}),
        makeResponse: fakeResponse,
    };
    const ok = await answerManifest(`${MANIFEST_BASE}y%C5%ABto/clothed`, deps);
    assert.equal(ok.status, 200);
    assert.deepEqual(JSON.parse(ok.body), [{ label: 'joy', path: sets.clothed[0].path }]);
    const empty = await answerManifest(`${MANIFEST_BASE}Y%C5%ABto/underwear`, deps);
    assert.equal(empty.status, 404, 'an empty outfit is a miss, so registrar-expressions falls back to Clothed');
    assert.equal(await answerManifest(`${MANIFEST_BASE}Blake/clothed`, deps), undefined);
    assert.equal(await answerManifest(`${MANIFEST_BASE}Y%C5%ABto/swimsuit`, deps), undefined);
    const noUploads = { ...deps, listSets: async () => ({ clothed: [], underwear: [], nude: [] }) };
    assert.equal(await answerManifest(`${MANIFEST_BASE}Y%C5%ABto/clothed`, noUploads), undefined, 'no uploads: today\'s behaviour');

    // Only underwear uploaded: Clothed must end registrar-expressions' lookup, not send it on to the live
    // Registrar by first name (a stranger's portrait). The list has nothing it can show.
    const underwearOnly = { ...deps, listSets: async () => ({ clothed: [], underwear: [sprite('underwear', 'joy')], nude: [] }) };
    const clothed = await answerManifest(`${MANIFEST_BASE}Y%C5%ABto/clothed`, underwearOnly);
    assert.equal(clothed.status, 200);
    const list = JSON.parse(clothed.body);
    assert.ok(list.length > 0, 'non-empty, so there is no first-name retry');
    assert.ok(list.every(entry => !entry.path), 'and no usable image');
    assert.equal((await answerManifest(`${MANIFEST_BASE}Y%C5%ABto/nude`, underwearOnly)).status, 404, 'still falls back to Clothed');
});

test('a lookup name matches a persona subbot by full name, else by a first name only one of them has', () => {
    const subbots = [{ name: 'Alex Smith' }, { name: 'Yūto Tanaka' }, { name: 'Sam Reed' }, { name: 'Sam Cole' }, { name: 'Mira' }];
    assert.equal(matchPersona(subbots, 'alex smith')?.name, 'Alex Smith');
    assert.equal(matchPersona(subbots, 'alex')?.name, 'Alex Smith', 'registrar-expressions\' first-name retry, or a short label');
    assert.equal(matchPersona(subbots, 'YŪTO')?.name, 'Yūto Tanaka');
    assert.equal(matchPersona(subbots, 'mira')?.name, 'Mira');
    assert.equal(matchPersona(subbots, 'sam'), null, 'two Sams: no guess');
    assert.equal(matchPersona(subbots, 'Alex Jones'), null, 'a different full name is not a first-name match');
    assert.equal(matchPersona(subbots, ''), null);
    assert.equal(matchPersona(undefined, 'alex'), null);
});

test('the fetch wrapper passes everything else through and never throws', async () => {
    const calls = [];
    const target = { fetch: async (...args) => { calls.push(args); return 'network'; } };
    const answers = { [`${MANIFEST_BASE}Me/clothed`]: 'local' };
    assert.equal(installManifestBridge(target, async (url) => {
        if (url.includes('Boom')) throw new Error('boom');
        return answers[url];
    }), true);
    assert.equal(installManifestBridge(target, async () => 'x'), false, 'installed once');

    assert.equal(await target.fetch('/api/chats/get', { method: 'POST' }), 'network');
    assert.deepEqual(calls.at(-1), ['/api/chats/get', { method: 'POST' }]);
    assert.equal(await target.fetch(`${MANIFEST_BASE}Me/clothed`, { credentials: 'omit' }), 'local');
    assert.equal(calls.length, 1, 'answered locally, no network call');
    assert.equal(await target.fetch(`${MANIFEST_BASE}Other/clothed`), 'network');
    assert.equal(await target.fetch(`${MANIFEST_BASE}Boom/clothed`), 'network');
    assert.equal(await target.fetch({ url: `${MANIFEST_BASE}Me/clothed` }), 'local', 'Request-like inputs work');
    assert.equal(await target.fetch(new URL('https://example.com/x')), 'network');
});

// --- Storage ---

function fakeServer() {
    const files = new Map(); // folder -> Map(label -> name)
    const log = [];
    async function fetchImpl(url, init = {}) {
        log.push([url, init.method ?? 'GET']);
        const reply = (status, body = null) => ({ ok: status === 200, status, json: async () => body });
        if (url.startsWith('/api/sprites/get')) {
            const name = decodeURIComponent(url.split('name=')[1]);
            return reply(200, [...(files.get(name) ?? new Map())].map(([label, file]) => ({ label, path: `/characters/${name}/${file}` })));
        }
        if (url === '/api/sprites/upload') {
            const name = init.body.get('name');
            const parent = name.includes('/') ? name.split('/')[0] : null;
            if (parent && !files.has(parent)) return reply(500); // core's mkdirSync is not recursive
            if (!files.has(name)) files.set(name, new Map());
            files.get(name).set(init.body.get('label'), init.body.get('avatar').name);
            return reply(200);
        }
        if (url === '/api/sprites/delete') {
            const { name, label } = JSON.parse(init.body);
            if (!files.has(name)) return reply(404);
            files.get(name).delete(label);
            return reply(200);
        }
        return reply(404);
    }
    return { files, log, fetchImpl };
}

test('storage creates the persona folder first, then writes, lists and removes images', async () => {
    const server = fakeServer();
    const headers = [];
    const storage = createExpressionStorage({ fetchImpl: server.fetchImpl, getHeaders: (o = {}) => { headers.push(o); return {}; } });
    const blob = new Blob(['x'], { type: 'image/webp' });
    await storage.upload('Alex.png', 'clothed', 'joy', blob, 'webp');
    const folder = personaFolder('Alex.png');
    assert.deepEqual([...server.files.get(folder)], [], 'placeholder removed again');
    assert.equal(server.files.get(`${folder}/clothed`).get('joy'), 'joy.webp');
    assert.ok(headers.some(o => o.omitContentType), 'multipart uploads let the browser set the content type');

    let sets = await storage.listSets('Alex.png');
    assert.deepEqual(sets.clothed, [{ label: 'joy', path: `/characters/${folder}/clothed/joy.webp` }]);
    assert.deepEqual(sets.underwear, []);

    await storage.upload('Alex.png', 'underwear', 'joy', blob, 'webp');
    const placeholderUploads = server.log.filter(([u]) => u === '/api/sprites/upload').length;
    assert.equal(placeholderUploads, 3, 'the folder is created once per session');
    sets = await storage.listSets('Alex.png');
    assert.equal(sets.underwear.length, 1, 'an upload drops the cached listing');

    await storage.remove('Alex.png', 'clothed', 'joy');
    sets = await storage.listSets('Alex.png');
    assert.deepEqual(sets.clothed, []);
    await storage.remove('Nobody.png', 'clothed', 'joy'); // 404 folder: already gone, not an error
    await assert.rejects(storage.upload('', 'clothed', 'joy', blob, 'webp'), 'no avatar, no folder');
    await assert.rejects(storage.upload('Alex.png', 'swimsuit', 'joy', blob, 'webp'));
});

test('storage caches listings briefly and forgets failures', async () => {
    let time = 0;
    let fail = true;
    let calls = 0;
    const fetchImpl = async () => {
        calls++;
        if (fail) return { ok: false, status: 500, json: async () => null };
        return { ok: true, status: 200, json: async () => [] };
    };
    const storage = createExpressionStorage({ fetchImpl, getHeaders: () => ({}), ttlMs: 1000, now: () => time });
    await assert.rejects(storage.listSets('a.png'));
    fail = false;
    await storage.listSets('a.png');
    const after = calls;
    await storage.listSets('a.png');
    assert.equal(calls, after, 'cached');
    time = 2000;
    await storage.listSets('a.png');
    assert.ok(calls > after, 'expired');
});

// --- Record ---

test('the right-side option is a store-only flag that survives reconcile', () => {
    assert.ok(STORE_ONLY_FIELDS.includes('sideExpressions'));
    assert.equal(toRecord({}).sideExpressions, false);
    assert.equal(toRecord({ sideExpressions: 1 }).sideExpressions, true);
    const previous = toRecord({ fullName: 'Alex', sideExpressions: true });
    const record = reconcile(previous, 'FULL NAME: Sam\n\n====================\nEnd {{user}}\'s Character Info\n====================');
    assert.equal(record.sideExpressions, true);
    assert.equal(record.fullName, 'Sam');
});

test('the mood reader sends one request per text, even while refreshes overlap, and retries failures', async () => {
    let loads = 0;
    const requests = [];
    let failNext = false;
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const read = createMoodReader({
        loadClassifier: async () => {
            loads++;
            return async (text, api) => {
                requests.push([text, api]);
                await gate;
                if (failNext) { failNext = false; throw new Error('classifier down'); }
                return text.includes('happy') ? 'JOY' : 'Anger';
            };
        },
        max: 2,
    });
    const first = read('I am so happy!');
    const overlapping = read('I am so happy!');
    release();
    assert.equal(await first, 'joy');
    assert.equal(await overlapping, 'joy');
    assert.equal(requests.length, 1, 'the second refresh reused the pending request');
    assert.deepEqual(requests[0], ['I am so happy!', 0], 'core\'s local classifier');
    assert.equal(await read('I am so happy!'), 'joy');
    assert.equal(requests.length, 1, 'finished labels are kept');

    failNext = true;
    await assert.rejects(read('this makes me angry'));
    assert.equal(await read('this makes me angry'), 'anger', 'a failure is not cached');
    assert.equal(loads, 1, 'the classifier module is loaded once');

    await read('third text');
    await read('I am so happy!');
    assert.equal(requests.filter(([t]) => t === 'I am so happy!').length, 2, 'the cache is bounded');
});
