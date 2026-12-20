import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKIPPED_DIRECTORIES = new Set(['test', 'docs', 'node_modules', '.git', '.superpowers']);

function sourceFiles(dir) {
    const files = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (!SKIPPED_DIRECTORIES.has(entry.name)) files.push(...sourceFiles(full));
        } else if (/\.(js|css|html)$/.test(entry.name)) {
            files.push(full);
        }
    }
    return files;
}

const FORBIDDEN = [
    { pattern: /third-party\//, why: 'no hardcoded extension location' },
    { pattern: /position:\s*fixed/, why: 'no position: fixed (the <html> transform quirk breaks it)' },
    { pattern: /\binnerHTML\b|\bouterHTML\b|insertAdjacentHTML/, why: 'DOM is built with createElement/textContent only' },
    { pattern: /saveWorldInfo|\/api\/worldinfo\/edit/, why: 'lorebooks are never written' },
    { pattern: /\bchat_metadata\b|\.chat\s*=[^=]|\.chat\??\.(push|splice|pop|shift|unshift|sort|reverse|fill|copyWithin)\b/, why: 'the chat is never written' },
    { pattern: /persona_description\s*=[^=]/, why: 'native text is written only through the textarea input path' },
];

test('source files keep the safety invariants', () => {
    const files = sourceFiles(root);
    assert.ok(files.length > 0, 'no source files found');
    for (const file of files) {
        const text = fs.readFileSync(file, 'utf8');
        const rel = path.relative(root, file);
        for (const { pattern, why } of FORBIDDEN) {
            assert.doesNotMatch(text, pattern, `${rel}: ${why}`);
        }
        if (rel !== 'index.js') {
            assert.doesNotMatch(text, /from\s+['"]\//, `${rel}: core absolute imports appear only in index.js`);
        }
    }
});

test('the chat is only ever read as a copy of its tail', () => {
    const files = sourceFiles(root);
    const READ = /\(SillyTavern\.getContext\(\)\.chat \?\? \[\]\)\.slice\(/g;
    for (const file of files) {
        const text = fs.readFileSync(file, 'utf8').replace(READ, '');
        const rel = path.relative(root, file);
        assert.doesNotMatch(text, /\.chat\b(?![A-Za-z_])/, `${rel}: read the chat only as (SillyTavern.getContext().chat ?? []).slice(...)`);
    }
});
