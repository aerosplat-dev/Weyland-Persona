// Persona expression sets (spec §10): labels, folders, outfit and image picking. Pure: no DOM, no fetch.

/** The Registrar's 28 labels, in its page order (also core's and registrar-expressions' defaults). */
export const EXPRESSION_LABELS = Object.freeze([
    'admiration', 'amusement', 'anger', 'annoyance', 'approval', 'caring', 'confusion',
    'curiosity', 'desire', 'disappointment', 'disapproval', 'disgust', 'embarrassment',
    'excitement', 'fear', 'gratitude', 'grief', 'joy', 'love', 'nervousness', 'neutral',
    'optimism', 'pride', 'realization', 'relief', 'remorse', 'sadness', 'surprise',
]);

/** The Registrar's three variations, by its ids (also the folder names its downloads use). */
export const OUTFITS = Object.freeze([
    { id: 'clothed', title: 'Clothed Expressions' },
    { id: 'underwear', title: 'Underwear Expressions' },
    { id: 'nude', title: 'Nude Expressions' },
].map(Object.freeze));
export const OUTFIT_IDS = Object.freeze(OUTFITS.map(o => o.id));

export const ALLOWED_TYPES = Object.freeze(['image/png', 'image/webp', 'image/avif']);
export const CROP_WIDTH = 768;
export const CROP_HEIGHT = 1280;
/** registrar-expressions' live lookup: `<base><name>/<outfit>`. */
export const MANIFEST_BASE = 'https://registrar.weybooru.com/expressions/';
/** Next to the WeyPhone downloads (`Registrar-<id>`), but never matching their cleanup's `Registrar-<digits>`. */
export const FOLDER_PREFIX = 'Registrar-Persona-';
/** registrar-expressions classifies nothing shorter than this. */
export const MIN_MOOD_TEXT = 8;

/** FNV-1a (32-bit) as 8 hex digits: short and stable, enough to keep two personas' folders apart. */
function shortHash(text) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, '0');
}

/**
 * The persona's sprite folder (under characters/), from its avatar file name; null without one.
 * The readable part keeps only [A-Za-z0-9_-]; the hash of the full name keeps personas apart whose names
 * clean up the same ("a.png" / "a.webp", "Ölaf" / "Ülaf", or "Alex" / "alex" on a case-blind disk).
 */
export function personaFolder(avatarId) {
    const raw = String(avatarId ?? '').trim().normalize('NFC');
    if (!raw) return null;
    const readable = raw.replace(/\.[A-Za-z0-9]+$/, '').replace(/[^A-Za-z0-9_-]/g, '_').replace(/^[_-]+|[_-]+$/g, '').slice(0, 60);
    return `${FOLDER_PREFIX}${readable || 'persona'}-${shortHash(raw)}`;
}

export function outfitFolder(avatarId, outfit) {
    const folder = personaFolder(avatarId);
    return folder && OUTFIT_IDS.includes(outfit) ? `${folder}/${outfit}` : null;
}

export function isAllowedImage(file) {
    return Boolean(file) && ALLOWED_TYPES.includes(String(file.type ?? '').toLowerCase());
}

/** File extension for an encoded crop: WebP when the browser made one, PNG otherwise. */
export function extensionFor(blobType) {
    return String(blobType ?? '').toLowerCase() === 'image/webp' ? 'webp' : 'png';
}

// --- Copies of registrar-expressions' outfit rules (index.js normalizeOutfit / getActiveOutfit), read-only ---

function isTruthy(value) {
    const s = String(value ?? '').trim().toLowerCase();
    return s === 'true' || s === '1' || s === 'yes' || s === 'on';
}

/** The hide-NSFW switch: the chat's NSFW variable wins over the global one. */
export function isHideNsfw(localVars, globalVars) {
    const local = localVars?.NSFW;
    if (local !== undefined) return isTruthy(local);
    const global = globalVars?.NSFW;
    if (global !== undefined) return isTruthy(global);
    return false;
}

export function normalizeOutfit(outfitName) {
    const name = String(outfitName || '').trim().toLowerCase();
    if (!name) return 'clothed';
    if (/(^|[\s_-])(nude|naked|bare|topless|bottomless)([\s_-]|$)/u.test(name)) return 'nude';
    if (/(^|[\s_-])(underwear|lingerie|bikini|swimsuit|bra|pant(ie|y)s?)([\s_-]|$)/u.test(name)) return 'underwear';
    return 'clothed';
}

/**
 * The scene's outfit, as registrar-expressions gives its side characters: the main character's portrait folder
 * (`Kris/Lingerie`), else `[LG]` / `[NK]` in the model's last reply, else regular. Hidden NSFW is always Clothed.
 * @param {{ leftFolder?: string, lastReply?: string, hideNsfw?: boolean }} scene leftFolder only when the left portrait shows
 * @returns {'clothed'|'underwear'|'nude'}
 */
export function sceneOutfit({ leftFolder = '', lastReply = '', hideNsfw = false } = {}) {
    if (hideNsfw) return 'clothed';
    const parts = String(leftFolder || '').split('/').map(p => p.trim()).filter(Boolean);
    const leftOutfit = parts.length >= 2 ? parts[1] : '';
    if (leftOutfit && !['Male', 'Female', 'Other'].includes(leftOutfit)) return normalizeOutfit(leftOutfit);
    const reply = String(lastReply || '');
    if (reply.includes('[LG]')) return 'underwear';
    if (reply.includes('[NK]')) return 'nude';
    return 'clothed';
}

// --- Images ---

/** @typedef {{ label: string, path: string }} Sprite as core's /api/sprites/get lists it (label lowercased) */

export function countImages(sets) {
    return OUTFIT_IDS.reduce((sum, id) => sum + (Array.isArray(sets?.[id]) ? sets[id].length : 0), 0);
}

/**
 * The image to show: the outfit, else Clothed; the mood, else neutral (registrar-expressions' fallbacks).
 * @param {Record<string, Sprite[]>} sets
 * @returns {{ path: string, outfit: string, emotion: string } | null}
 */
export function pickExpression(sets, outfit, emotion) {
    const outfits = [...new Set([OUTFIT_IDS.includes(outfit) ? outfit : 'clothed', 'clothed'])];
    const mood = String(emotion || '').trim().toLowerCase() || 'neutral';
    const emotions = [...new Set([mood, 'neutral'])];
    for (const fit of outfits) {
        for (const lab of emotions) {
            const found = (sets?.[fit] ?? []).find(sprite => sprite?.path && String(sprite.label).toLowerCase() === lab);
            if (found) return { path: found.path, outfit: fit, emotion: lab };
        }
    }
    return null;
}

/** `{ name, outfit }` from a registrar-expressions manifest URL, or null for any other URL. */
export function parseManifestUrl(url) {
    const text = String(url ?? '');
    if (!text.startsWith(MANIFEST_BASE)) return null;
    const rest = text.slice(MANIFEST_BASE.length).split(/[?#]/)[0];
    const parts = rest.split('/');
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
    try {
        return { name: decodeURIComponent(parts[0]), outfit: decodeURIComponent(parts[1]) };
    } catch {
        return null;
    }
}

/** Names as lore matches them: case-insensitive, accents kept (composed and decomposed forms compare equal). */
export function sameName(a, b) {
    const fold = (s) => String(s ?? '').normalize('NFC').trim().toLowerCase();
    return fold(a) !== '' && fold(a) === fold(b);
}

// --- Mood ---

/** Last user message and last model reply, read from a copy of the chat (system messages skipped). */
export function lastMessages(messages) {
    const list = Array.isArray(messages) ? messages : [];
    let user = '';
    let reply = '';
    for (let i = list.length - 1; i >= 0 && (!user || !reply); i--) {
        const m = list[i];
        if (!m || m.is_system) continue;
        if (m.is_user && !user) user = String(m.mes ?? '');
        if (!m.is_user && !reply) reply = String(m.mes ?? '');
    }
    return { user, reply };
}

/** Text worth classifying, or '' (too short: neutral). Core samples long text itself. */
export function moodText(text) {
    const trimmed = String(text ?? '').trim();
    return trimmed.length >= MIN_MOOD_TEXT ? trimmed : '';
}

/** A classifier label we can show: one of the known labels (plus custom ones core may return), else neutral. */
export function moodLabel(raw) {
    const label = String(raw ?? '').trim().toLowerCase();
    return label || 'neutral';
}

/** `body[expressions-sides]` for the phone layout, from which portraits show. */
export function sidesValue(left, right) {
    if (left && right) return 'both';
    if (left) return 'left';
    if (right) return 'right';
    return null;
}

/**
 * The persona subbot a Registrar lookup name stands for: the full name first, else the one subbot whose first
 * name it is (registrar-expressions retries a full-name label by first name, and the model often writes just
 * that). Two subbots sharing that first name match neither, rather than guessing.
 * @template {{ name: string }} T
 * @param {T[]} subbots
 * @param {string} name
 * @returns {T|null}
 */
export function matchPersona(subbots, name) {
    const list = Array.isArray(subbots) ? subbots : [];
    const full = list.find(subbot => sameName(subbot.name, name));
    if (full) return full;
    const firstName = (text) => String(text ?? '').trim().split(/\s+/)[0];
    if (firstName(name) !== String(name ?? '').trim()) return null;
    const byFirst = list.filter(subbot => sameName(firstName(subbot.name), name));
    return byFirst.length === 1 ? byFirst[0] : null;
}
