import test from 'node:test';
import assert from 'node:assert/strict';
import { MOBILE_MEDIA_QUERY, SPLIT_MAX, SPLIT_MIN, clampPosition, fitGeometry, isMobileLayout, parseGeometry, parseSplit, splitFromPointer } from '../lib/ui/dragResize.js';

test('clampPosition leaves a recoverable desktop position unchanged', () => {
    assert.deepEqual(
        clampPosition(120, 80, 760, 580, 1440, 900),
        { left: 120, top: 80 },
    );
});

test('clampPosition retains a grabbable horizontal strip at both viewport edges', () => {
    assert.equal(clampPosition(-900, 80, 760, 580, 1440, 900).left, -640);
    assert.equal(clampPosition(2000, 80, 760, 580, 1440, 900).left, 1320);
});

test('clampPosition keeps the titlebar vertically recoverable', () => {
    assert.equal(clampPosition(120, -300, 760, 580, 1440, 900).top, 0);
    assert.equal(clampPosition(120, 3000, 760, 580, 1440, 900).top, 820);
});

test('clampPosition handles a window narrower than the normal visible strip', () => {
    assert.deepEqual(
        clampPosition(-500, 20, 80, 200, 320, 480),
        { left: 0, top: 20 },
    );
});

test('isMobileLayout uses the shared width/coarse-pointer media query', () => {
    let receivedQuery = '';
    const result = isMobileLayout((query) => {
        receivedQuery = query;
        return { matches: true };
    });
    assert.equal(receivedQuery, MOBILE_MEDIA_QUERY);
    assert.equal(result, true);
    assert.equal(isMobileLayout(() => ({ matches: false })), false);
});

test('parseGeometry reads a saved geometry and rounds it', () => {
    assert.deepEqual(
        parseGeometry('{"left":10.4,"top":20,"width":900,"height":700.6}'),
        { left: 10, top: 20, width: 900, height: 701 },
    );
});

test('parseGeometry rejects anything malformed', () => {
    for (const raw of [null, undefined, '', 'not json', 'null', '42', '[]',
        '{"left":1,"top":2,"width":900}',
        '{"left":"1","top":2,"width":900,"height":700}',
        '{"left":1,"top":2,"width":1e400,"height":700}',
        '{"left":1,"top":2,"width":150,"height":700}']) {
        assert.equal(parseGeometry(raw), null, String(raw));
    }
});

test('fitGeometry keeps a geometry that already fits', () => {
    assert.deepEqual(
        fitGeometry({ left: 100, top: 50, width: 1000, height: 800 }, 1920, 1080),
        { left: 100, top: 50, width: 1000, height: 800 },
    );
});

test('fitGeometry shrinks and re-clamps a geometry saved on a larger screen', () => {
    assert.deepEqual(
        fitGeometry({ left: 1500, top: 900, width: 1400, height: 1000 }, 1280, 800),
        { left: 1160, top: 720, width: 1256, height: 776 },
    );
});

test('parseSplit reads a saved split and rejects anything else', () => {
    assert.equal(parseSplit('45.5'), 45.5);
    for (const raw of [null, undefined, '', 'abc', 'NaN', 'Infinity']) assert.equal(parseSplit(raw), null, String(raw));
    assert.equal(parseSplit('5'), SPLIT_MIN);
    assert.equal(parseSplit('95'), SPLIT_MAX);
});

test('splitFromPointer turns a pointer x into a clamped percentage of the block', () => {
    assert.equal(splitFromPointer(600, 100, 1000), 50);
    assert.equal(splitFromPointer(100, 100, 1000), SPLIT_MIN);
    assert.equal(splitFromPointer(5000, 100, 1000), SPLIT_MAX);
    assert.equal(splitFromPointer(600, 100, 0), null);
});
