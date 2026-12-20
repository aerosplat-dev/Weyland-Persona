import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Every lib module that later tasks rely on.
const EXPECTED_FILES = ['controller.js', 'ui/copy.js', 'ui/panel.js', 'ui/popout.js', 'ui/dragResize.js', 'ui/subbotBadges.js', 'ui/expressionWindow.js'];

function jsFiles(dir) {
    const files = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) files.push(...jsFiles(full));
        else if (entry.name.endsWith('.js')) files.push(full);
    }
    return files;
}

test('every lib module loads in Node without touching browser globals', async () => {
    const files = jsFiles(path.join(root, 'lib'));
    assert.ok(files.length > 0, 'no lib modules found');
    for (const expected of EXPECTED_FILES) {
        assert.ok(files.includes(path.join(root, 'lib', expected)), `missing lib/${expected}`);
    }
    for (const file of files) {
        await import(pathToFileURL(file).href);
    }
});
