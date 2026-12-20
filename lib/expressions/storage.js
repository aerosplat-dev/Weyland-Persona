// Persona expression files, through core's sprite endpoints (spec §10). fetch and headers are injected.

import { OUTFIT_IDS, outfitFolder, personaFolder } from './core.js';

/** 1×1 transparent PNG: uploaded once to create the persona folder (core's upload makes one folder level). */
const PLACEHOLDER_PNG = Uint8Array.from(atobBytes(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
));
const PLACEHOLDER_LABEL = 'wtp-folder';

function atobBytes(base64) {
    return Array.from(atob(base64), ch => ch.charCodeAt(0));
}

/**
 * @param {{ fetchImpl: typeof fetch, getHeaders: (options?: { omitContentType?: boolean }) => object, ttlMs?: number, now?: () => number }} deps
 */
export function createExpressionStorage({ fetchImpl, getHeaders, ttlMs = 30_000, now = () => Date.now() }) {
    /** avatarId -> { time, promise } */
    const cache = new Map();
    /** Persona folders known to exist this session. */
    const madeFolders = new Set();

    async function listOutfit(folder) {
        const response = await fetchImpl(`/api/sprites/get?name=${encodeURIComponent(folder)}`, { headers: getHeaders() });
        if (!response.ok) throw new Error(`Listing ${folder} failed (${response.status})`);
        const data = await response.json();
        return Array.isArray(data) ? data.filter(s => s?.label && s?.path) : [];
    }

    /** All three sets for a persona; short-lived cache, dropped on every upload or removal. */
    function listSets(avatarId) {
        const hit = cache.get(avatarId);
        if (hit && now() - hit.time < ttlMs) return hit.promise;
        const promise = (async () => {
            const sets = {};
            for (const id of OUTFIT_IDS) {
                const folder = outfitFolder(avatarId, id);
                sets[id] = folder ? await listOutfit(folder) : [];
            }
            return sets;
        })();
        // A failed listing is not remembered.
        promise.catch(() => { if (cache.get(avatarId)?.promise === promise) cache.delete(avatarId); });
        cache.set(avatarId, { time: now(), promise });
        return promise;
    }

    async function post(path, body, json = true) {
        const response = await fetchImpl(path, {
            method: 'POST',
            headers: getHeaders(json ? {} : { omitContentType: true }),
            body: json ? JSON.stringify(body) : body,
        });
        if (!response.ok) throw new Error(`${path} failed (${response.status})`);
        return response;
    }

    function uploadForm(name, label, blob, fileName) {
        const form = new FormData();
        form.append('avatar', blob, fileName);
        form.append('name', name);
        form.append('label', label);
        return form;
    }

    async function ensureFolder(avatarId) {
        const folder = personaFolder(avatarId);
        if (!folder) throw new Error('This persona has no usable avatar name.');
        if (madeFolders.has(folder)) return;
        const blob = new Blob([PLACEHOLDER_PNG], { type: 'image/png' });
        await post('/api/sprites/upload', uploadForm(folder, PLACEHOLDER_LABEL, blob, `${PLACEHOLDER_LABEL}.png`), false);
        await post('/api/sprites/delete', { name: folder, label: PLACEHOLDER_LABEL });
        madeFolders.add(folder);
    }

    /** Writes `<label>.<ext>` into the outfit folder, replacing any earlier image for that label. */
    async function upload(avatarId, outfit, label, blob, ext) {
        const folder = outfitFolder(avatarId, outfit);
        if (!folder) throw new Error('Unknown persona or outfit.');
        try {
            await ensureFolder(avatarId);
            await post('/api/sprites/upload', uploadForm(folder, label, blob, `${label}.${ext}`), false);
        } finally {
            cache.delete(avatarId);
        }
    }

    async function remove(avatarId, outfit, label) {
        const folder = outfitFolder(avatarId, outfit);
        if (!folder) throw new Error('Unknown persona or outfit.');
        try {
            const response = await fetchImpl('/api/sprites/delete', {
                method: 'POST', headers: getHeaders(), body: JSON.stringify({ name: folder, label }),
            });
            // 404: the folder is already gone, so the image is too.
            if (!response.ok && response.status !== 404) throw new Error(`Removing ${label} failed (${response.status})`);
        } finally {
            cache.delete(avatarId);
        }
    }

    return { listSets, upload, remove, invalidate: (avatarId) => cache.delete(avatarId) };
}
