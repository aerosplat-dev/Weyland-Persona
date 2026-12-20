// The active persona in the right-hand side-character slot (spec §10). registrar-expressions keeps running
// unchanged; while ours shows, our CSS hides its right portrait and ours sits in the same spot, built from its
// classes. DOM is touched only inside createPersonaSide()'s functions, so this module imports cleanly in Node.

import { countImages, lastMessages, moodLabel, moodText, pickExpression, sceneOutfit, sidesValue } from './core.js';

export const SIDE_BODY_CLASS = 'wtp-persona-side';
const HIDDEN_CLASS = 'wtp-hidden';
const CONTAINER_ID = 'registrar-expressions-container';
const HOLDER_ID = 'wtp-persona-side-holder';
const IMG_ID = 'wtp-persona-side';
const THEIR_LEFT_IMG_ID = 'registrar-expression-left';
const THEIR_RIGHT_IMG_ID = 'registrar-expression-right';
const LEFT_BASE_IMG_ID = 'expression-image';
const LEFT_BASE_HOLDER_ID = 'expression-holder';
const SIDES_ATTRIBUTE = 'expressions-sides';
const CLASSIFIER_CACHE_MAX = 100;

const isShown = (img) => Boolean(img) && String(img.getAttribute('style') ?? '').includes('display: block');
const titleCase = (s) => String(s).replace(/\w\S*/g, (t) => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase());

/**
 * What the slot should show, or null for "leave the side character alone".
 * @param {{ sets: object, messages: object[], leftFolder?: string, hideNsfw?: boolean, classify: (text: string) => Promise<string> }} input
 * @returns {Promise<{ path: string, outfit: string, emotion: string } | null>}
 */
export async function resolvePersonaSide({ sets, messages, leftFolder = '', hideNsfw = false, classify }) {
    if (!countImages(sets)) return null;
    const { user, reply } = lastMessages(messages);
    const outfit = sceneOutfit({ leftFolder, lastReply: reply, hideNsfw });
    const text = moodText(user);
    let emotion = 'neutral';
    if (text) {
        try {
            emotion = moodLabel(await classify(text));
        } catch {
            emotion = 'neutral';
        }
    }
    return pickExpression(sets, outfit, emotion);
}

/**
 * Reads the mood of a text with core's classifier, loaded on first use. One request per text, even while
 * refreshes overlap; finished labels are kept (up to the cache size), failures forgotten so a later refresh retries.
 * @param {{ loadClassifier: () => Promise<(text: string, api: number) => Promise<string>>, max?: number }} deps
 * @returns {(text: string) => Promise<string>}
 */
export function createMoodReader({ loadClassifier, max = CLASSIFIER_CACHE_MAX }) {
    let classifierPromise = null;
    const moods = new Map();

    function getClassifier() {
        if (!classifierPromise) {
            classifierPromise = loadClassifier().catch((error) => {
                classifierPromise = null;
                throw error;
            });
        }
        return classifierPromise;
    }

    return function classify(text) {
        if (moods.has(text)) return moods.get(text);
        const pending = (async () => {
            const getLabel = await getClassifier();
            // 0 is core's local classifier, the one registrar-expressions uses for its side characters.
            return moodLabel(await getLabel(text, 0));
        })();
        if (moods.size >= max) moods.delete(moods.keys().next().value);
        moods.set(text, pending);
        pending.catch(() => {
            if (moods.get(text) === pending) moods.delete(text);
        });
        return pending;
    };
}

/**
 * @param {{
 *   doc?: Document,
 *   getActive: () => ({ id: string, enabled: boolean } | null),
 *   listSets: (id: string) => Promise<object>,
 *   readScene: () => ({ messages: object[], chatOpen: boolean, hideNsfw: boolean }),
 *   loadClassifier: () => Promise<(text: string, api: number) => Promise<string>>,
 *   debounceMs?: number,
 * }} deps
 */
export function createPersonaSide({ doc = globalThis.document, getActive, listSets, readScene, loadClassifier, debounceMs = 300 }) {
    let latestRun = 0;
    let timer = null;
    let showing = false;
    const classify = createMoodReader({ loadClassifier });
    let observed = null;

    function readLeftFolder() {
        const img = doc.getElementById(LEFT_BASE_IMG_ID);
        if (!img?.getAttribute('src')) return '';
        return img.getAttribute('data-sprite-folder-name') ?? '';
    }

    function holderIn(container) {
        let holder = doc.getElementById(HOLDER_ID);
        if (!holder) {
            const img = doc.createElement('img');
            img.id = IMG_ID;
            img.className = 'registrar-expression-img';
            img.alt = '';
            holder = doc.createElement('div');
            holder.id = HOLDER_ID;
            holder.className = `registrar-expression-holder registrar-expression-right ${HIDDEN_CLASS}`;
            holder.append(img);
        }
        if (holder.parentElement !== container) container.append(holder);
        return holder;
    }

    /** Keeps the phone layout's both/left/right in step with what is actually on screen. */
    function applySides() {
        const body = doc.body;
        const left = isShown(doc.getElementById(THEIR_LEFT_IMG_ID));
        const right = showing || isShown(doc.getElementById(THEIR_RIGHT_IMG_ID));
        const value = sidesValue(left, right);
        if (value === null) {
            if (body.hasAttribute(SIDES_ATTRIBUTE)) body.removeAttribute(SIDES_ATTRIBUTE);
        } else if (body.getAttribute(SIDES_ATTRIBUTE) !== value) {
            body.setAttribute(SIDES_ATTRIBUTE, value);
        }
    }

    /** registrar-expressions rewrites the attribute on every refresh, and the main portrait sets the outfit. */
    function observe() {
        const theirLeft = doc.getElementById(THEIR_LEFT_IMG_ID);
        const leftBase = doc.getElementById(LEFT_BASE_HOLDER_ID);
        if (observed && observed.theirLeft === theirLeft && observed.leftBase === leftBase) return;
        observed?.observers.forEach(o => o.disconnect());
        const observers = [];
        const sides = new MutationObserver(() => { if (showing) applySides(); });
        sides.observe(doc.body, { attributes: true, attributeFilter: [SIDES_ATTRIBUTE] });
        observers.push(sides);
        if (theirLeft) {
            const left = new MutationObserver(() => { if (showing) applySides(); });
            left.observe(theirLeft, { attributes: true, attributeFilter: ['style'] });
            observers.push(left);
        }
        if (leftBase) {
            const outfit = new MutationObserver(schedule);
            outfit.observe(leftBase, { attributes: true, subtree: true, attributeFilter: ['src', 'data-sprite-folder-name'] });
            observers.push(outfit);
        }
        observed = { theirLeft, leftBase, observers };
    }

    function paint(container, result) {
        const img = doc.getElementById(IMG_ID);
        if (!container || !result) {
            const wasShowing = showing;
            showing = false;
            doc.body.classList.remove(SIDE_BODY_CLASS);
            if (img) {
                img.removeAttribute('style');
                img.removeAttribute('src');
                img.parentElement?.classList.add(HIDDEN_CLASS);
            }
            if (wasShowing) applySides();
            return;
        }
        const holder = holderIn(container);
        const own = holder.querySelector(`#${IMG_ID}`);
        if (own.getAttribute('src') !== result.path) own.setAttribute('src', result.path);
        own.setAttribute('title', titleCase(result.emotion));
        own.setAttribute('style', 'display: block;');
        holder.classList.remove(HIDDEN_CLASS);
        showing = true;
        doc.body.classList.add(SIDE_BODY_CLASS);
        observe();
        applySides();
    }

    async function refresh() {
        const thisRun = ++latestRun;
        const container = doc.getElementById(CONTAINER_ID);
        let result = null;
        try {
            const active = getActive();
            const scene = readScene();
            if (container && active?.enabled && scene?.chatOpen) {
                result = await resolvePersonaSide({
                    sets: await listSets(active.id),
                    messages: scene.messages,
                    leftFolder: readLeftFolder(),
                    hideNsfw: scene.hideNsfw,
                    classify,
                });
            }
        } catch (error) {
            console.warn('[Weyland-Persona] Showing the persona expression failed.', error);
            result = null;
        }
        // Only the newest refresh paints: an older one could finish last and paint the previous message's mood.
        if (thisRun !== latestRun) return;
        paint(container, result);
    }

    function schedule() {
        // A refresh already under way belongs to the state before this change: it must not paint.
        latestRun++;
        clearTimeout(timer);
        timer = setTimeout(() => {
            timer = null;
            refresh();
        }, debounceMs);
    }

    return { refresh, schedule, isShowing: () => showing };
}
