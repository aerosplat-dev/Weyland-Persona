// Option D (spec §10): answers registrar-expressions' live Registrar lookup for persona subbots that have
// uploaded expressions. Everything else goes to the network untouched; any error falls through too.

import { OUTFIT_IDS, countImages, parseManifestUrl } from './core.js';

const INSTALLED = Symbol.for('Weyland-Persona.manifestBridge');

/**
 * The bridge's answer for one request: a Response, or undefined to let the request through.
 * @param {string} url
 * @param {{
 *   findPersona: (name: string) => ({ id: string } | null),
 *   listSets: (id: string) => Promise<Record<string, {label: string, path: string}[]>>,
 *   makeResponse?: (body: string|null, init: ResponseInit) => Response,
 * }} deps
 * @returns {Promise<Response|undefined>}
 */
export async function answerManifest(url, { findPersona, listSets, makeResponse = (body, init) => new Response(body, init) }) {
    const parsed = parseManifestUrl(url);
    if (!parsed || !OUTFIT_IDS.includes(parsed.outfit)) return undefined;
    const persona = findPersona(parsed.name);
    if (!persona) return undefined;
    const sets = await listSets(persona.id);
    // A persona without uploads keeps today's behaviour.
    if (!countImages(sets)) return undefined;
    const list = (sets[parsed.outfit] ?? []).map(({ label, path }) => ({ label, path }));
    // An empty outfit is a miss, so registrar-expressions falls back to Clothed itself (never a stranger's set).
    if (!list.length) return makeResponse(null, { status: 404, statusText: 'Not Found' });
    return makeResponse(JSON.stringify(list), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

/**
 * Wraps `target.fetch` once. Only requests to the Registrar manifest base are looked at.
 * @param {{ fetch: typeof fetch }} target usually window
 * @param {(url: string) => Promise<Response|undefined>} answer
 * @returns {boolean} false when already installed or there is no fetch
 */
export function installManifestBridge(target, answer) {
    const original = target?.fetch;
    if (typeof original !== 'function' || original[INSTALLED]) return false;
    const wrapped = function (input, init) {
        const args = [input, init].slice(0, Math.max(arguments.length, 1));
        let url = '';
        try {
            url = typeof input === 'string' ? input : String(input?.url ?? input ?? '');
        } catch {
            url = '';
        }
        if (!parseManifestUrl(url)) return Reflect.apply(original, target, args);
        return (async () => {
            try {
                const response = await answer(url);
                if (response) return response;
            } catch (error) {
                console.warn('[Weyland-Persona] Persona expression lookup failed; asking the Registrar instead.', error);
            }
            return Reflect.apply(original, target, args);
        })();
    };
    wrapped[INSTALLED] = true;
    target.fetch = wrapped;
    return true;
}
