// Core modules are imported by absolute URL on purpose: core's index.html sets <base href="/">,
// so these are the same module instances core loaded, wherever this extension is installed.
import { extension_prompt_types, saveSettings } from '/script.js';
import * as personas from '/scripts/personas.js';
import { power_user, persona_description_positions } from '/scripts/power-user.js';
import * as wi from '/scripts/world-info.js';

import { MODULE_NAME } from './lib/format.js';
import { createStore } from './lib/store.js';
import { createController } from './lib/controller.js';
import { createMuseWriter } from './lib/museBox.js';
import { refreshMuseBox } from './lib/museRefresh.js';
import { createKeyMatcher } from './lib/keyMatch.js';
import { exemptSpeciesEntries } from './lib/groupExemption.js';
import { buildSubbotEntries } from './lib/subbot.js';
import { mountPanel } from './lib/ui/panel.js';
import { SAVE, REPAIR } from './lib/ui/copy.js';
import { mountSettingsDrawer, repairQuestion } from './lib/ui/settingsDrawer.js';
import { mountPopout } from './lib/ui/popout.js';
import { mountSubbotBadges } from './lib/ui/subbotBadges.js';
import { EXPRESSION_LABELS, OUTFIT_IDS, countImages, isHideNsfw, matchPersona } from './lib/expressions/core.js';
import { answerManifest, installManifestBridge } from './lib/expressions/bridge.js';
import { createExpressionStorage } from './lib/expressions/storage.js';
import { createPersonaSide } from './lib/expressions/personaSide.js';
import { openExpressionWindow } from './lib/ui/expressionWindow.js';

const LOG_PREFIX = `[${MODULE_NAME}]`;
const SPECIES_PROMPT_KEY = 'Weyland-Persona-species';
const EXPRESSION_TOTAL = EXPRESSION_LABELS.length * OUTFIT_IDS.length;
/** Enough of the chat for the last user message and model reply; always a copy, never the live array. */
const CHAT_TAIL = 50;

const { eventSource, eventTypes, substituteParams, setExtensionPrompt } = SillyTavern.getContext();

function logError(what, error) {
    console.error(`${LOG_PREFIX} ${what} failed.`, error);
}

/** True while our own dispatchInput runs, so the description listener can tell our writes from others'. */
let selfWriting = false;

/** Writes through core's own textarea + input handler, which updates and saves the persona. */
function dispatchInput(id, value) {
    const element = document.getElementById(id);
    if (!element) throw new Error(`#${id} not found`);
    element.value = value;
    const wasSelfWriting = selfWriting;
    selfWriting = true;
    try {
        element.dispatchEvent(new Event('input', { bubbles: true }));
    } finally {
        selfWriting = wasSelfWriting;
    }
}

function setSpeciesScanText(text) {
    setExtensionPrompt(SPECIES_PROMPT_KEY, text, extension_prompt_types.NONE, 0, true);
}

let panel = { render() {}, setExpressionCount() {} };
let badges = { refresh() {} };

const host = {
    getActiveId: () => personas.user_avatar,
    getPersonaNames: () => power_user.personas,
    // For the active persona core's active value, not the shared textarea, which can be stale mid-switch.
    getNativeTextOf: (id) => (id === personas.user_avatar
        ? power_user.persona_description : power_user.persona_descriptions?.[id]?.description) ?? '',
    /** Text the server already has: shown here too, so this window's own saves agree with it. */
    adoptNativeText: (id, text) => {
        if (host.getNativeTextOf(id) === text) return;
        if (id === personas.user_avatar) dispatchInput('persona_description', text);
        else if (power_user.persona_descriptions?.[id]) power_user.persona_descriptions[id].description = text;
    },
    reportSaveError: (error) => {
        logError('Saving the persona', error);
        toastr.error(SAVE.failed, SAVE.title);
    },
    reportReadError: (error) => logError('Reading MuseBox notes', error),
    reportRepairError: (error) => logError('Fixing an old persona', error),
    reportConflict: () => toastr.warning(SAVE.conflict, SAVE.title),
    isPositionDefault: () => power_user.persona_description_position === persona_description_positions.IN_PROMPT,
    lockPosition: () => dispatchInput('persona_description_position', String(persona_description_positions.IN_PROMPT)),
    setSpeciesScanText,
    saveSettings: () => SillyTavern.getContext().saveSettingsDebounced(),
    /** Resolves to true once settings are on disk; core reports a failure by returning something else. */
    saveSettingsNow: () => saveSettings(),
    renderFields: (record) => panel.render(record),
    refreshMuseBox: (id) => {
        try {
            refreshMuseBox(document.querySelector('iframe[title="MuseBox"]')?.contentWindow, power_user.personas[id] ?? '');
        } catch (error) {
            logError('Refreshing MuseBox', error);
        }
    },
};

const store = createStore(() => SillyTavern.getContext().extensionSettings);

/** MuseBox's own save endpoint: an empty payload reads, a version plus library saves (409 = changed meanwhile). */
async function museRequest(payload = {}) {
    const response = await fetch('/api/settings/musebox', {
        method: 'POST',
        headers: SillyTavern.getContext().getRequestHeaders(),
        body: JSON.stringify(payload),
        cache: 'no-store',
    });
    if (response.status === 404) return null;
    if (!response.ok && response.status !== 409) throw new Error(`MuseBox save failed (${response.status})`);
    return { ...(await response.json()), conflict: response.status === 409 };
}

const write = createMuseWriter({
    request: museRequest,
    getLocalText: host.getNativeTextOf,
    getName: (id) => power_user.personas[id],
    saveNow: host.saveSettingsNow,
});
const controller = createController({ store, host, write, readMuse: () => museRequest() });

// --- Expression sets (spec §10) ---

const expressionStorage = createExpressionStorage({
    fetchImpl: (...args) => window.fetch(...args),
    getHeaders: (options) => SillyTavern.getContext().getRequestHeaders(options),
});

// Option D: registrar-expressions' live Registrar lookup is answered for persona subbots with uploads.
try {
    installManifestBridge(window, (url) => answerManifest(url, {
        findPersona: (name) => {
            const found = matchPersona(controller.getSubbots(reservedNames()), name);
            return found ? { id: found.id } : null;
        },
        listSets: (id) => expressionStorage.listSets(id),
    }));
} catch (error) {
    logError('Adding persona expressions to roleplay', error);
}

const personaSide = createPersonaSide({
    getActive: () => {
        const id = personas.user_avatar;
        if (!id || !Object.hasOwn(power_user.personas ?? {}, id)) return null;
        return { id, enabled: store.get(id)?.sideExpressions === true };
    },
    listSets: (id) => expressionStorage.listSets(id),
    readScene: () => {
        const context = SillyTavern.getContext();
        return {
            messages: (SillyTavern.getContext().chat ?? []).slice(-CHAT_TAIL),
            chatOpen: Boolean(context.chatId),
            hideNsfw: isHideNsfw(context.chatMetadata?.variables, context.extensionSettings?.variables?.global),
        };
    },
    // Only asked once registrar-expressions' portraits are mounted, so core's expressions module is already loaded
    // (registrar-expressions depends on it): the same instance, never a disabled extension started by us.
    loadClassifier: () => import('/scripts/extensions/expressions/index.js').then((module) => {
        if (typeof module.getExpressionLabel !== 'function') throw new Error('getExpressionLabel not found');
        return module.getExpressionLabel;
    }),
});

function schedulePersonaSide() {
    try {
        personaSide.schedule();
    } catch (error) {
        logError('Updating the persona expression', error);
    }
}

let countRequest = 0;
/** The "n / 84" next to Upload Expressions, for the active persona. */
function updateExpressionCount(knownSets = null) {
    const id = personas.user_avatar;
    const thisRequest = ++countRequest;
    if (knownSets) {
        panel.setExpressionCount(countImages(knownSets), EXPRESSION_TOTAL);
        return;
    }
    panel.setExpressionCount(null);
    if (!id || !Object.hasOwn(power_user.personas ?? {}, id)) return;
    expressionStorage.listSets(id).then((sets) => {
        if (thisRequest === countRequest && personas.user_avatar === id) panel.setExpressionCount(countImages(sets), EXPRESSION_TOTAL);
    }).catch((error) => logError('Counting the persona expressions', error));
}

/** The open Upload Expressions window, if any; it edits the persona it was opened for. */
let expressionWindow = null;

function openExpressions() {
    const id = personas.user_avatar;
    const name = power_user.personas?.[id];
    if (!id || !name) return;
    try {
        expressionWindow = openExpressionWindow({
            personaName: name,
            avatarId: id,
            storage: expressionStorage,
            getCropper: () => globalThis.Cropper,
            onChanged: (sets) => {
                if (personas.user_avatar === id) updateExpressionCount(sets);
                schedulePersonaSide();
            },
        });
    } catch (error) {
        logError('Opening the expressions window', error);
    }
}

const matcher = createKeyMatcher({
    substituteParams,
    parseRegexFromString: wi.parseRegexFromString,
    getCaseSensitive: () => wi.world_info_case_sensitive,
    getMatchWholeWords: () => wi.world_info_match_whole_words,
});

/** Refreshes are held until APP_READY: core writes #your_name while settings are still loading. */
let appReady = false;
let refreshQueued = false;

function refreshBadges() {
    try {
        badges.refresh();
    } catch (error) {
        logError('Updating the subbot badges', error);
    }
}

function safeRefresh() {
    // A persona switch (a script or slash command; the window covers the persona list) closes the window.
    if (expressionWindow && expressionWindow.avatarId !== personas.user_avatar) {
        expressionWindow.close();
        expressionWindow = null;
    }
    try {
        controller.refresh();
    } catch (error) {
        logError('Refreshing the persona', error);
    }
    refreshBadges();
    updateExpressionCount();
    schedulePersonaSide();
}

function queueRefresh() {
    if (!appReady || refreshQueued) return;
    refreshQueued = true;
    queueMicrotask(() => {
        refreshQueued = false;
        safeRefresh();
    });
}

panel = mountPanel({
    onEdit: (patch) => {
        try {
            controller.edit(patch);
        } catch (error) {
            logError('Saving the persona fields', error);
        }
        if ('subbot' in patch) refreshBadges();
        if ('sideExpressions' in patch) schedulePersonaSide();
    },
    onOpenExpressions: openExpressions,
});

try {
    badges = mountSubbotBadges({ isSubbot: (id) => store.get(id)?.subbot === true });
} catch (error) {
    logError('Adding the subbot badges', error);
}

/** Extension settings: rewrites personas an older version and MuseBox left in a mixed layout, after asking. */
async function repairPersonas() {
    try {
        const names = controller.findOldPersonas().map(({ name }) => name);
        if (!names.length) {
            toastr.success(REPAIR.nothing, REPAIR.title);
            return;
        }
        const { callGenericPopup, POPUP_TYPE, POPUP_RESULT } = SillyTavern.getContext();
        if (await callGenericPopup(repairQuestion(names), POPUP_TYPE.CONFIRM) !== POPUP_RESULT.AFFIRMATIVE) return;
        const { fixed, failed } = await controller.repairOldPersonas();
        if (fixed.length) toastr.success(REPAIR.fixed(fixed), REPAIR.title, { escapeHtml: true });
        if (failed.length) toastr.error(REPAIR.failed(failed), REPAIR.title, { escapeHtml: true });
    } catch (error) {
        logError('Fixing old personas', error);
    }
}

try {
    mountSettingsDrawer({ onRepair: repairPersonas });
} catch (error) {
    logError('Adding the extension settings', error);
}

// Desktop pop-out: moves core's Persona Management block (with the fields above) into a floating window.
try {
    mountPopout();
} catch (error) {
    logError('Adding the Pop Out button', error);
}

// Core's setPersonaDescription() rewrites #your_name on every persona switch, right after
// repopulating the native description, so this is the persona-change signal.
const yourName = document.getElementById('your_name');
if (yourName) {
    new MutationObserver(queueRefresh).observe(yourName, { childList: true, characterData: true, subtree: true });
} else {
    console.warn(`${LOG_PREFIX} #your_name not found; persona switches won't reload the fields.`);
}

// Anything else that writes the native description through core's input path (e.g. the official QR set's
// LALib `/dom action=value … [id="persona_description"]`) leaves the fields stale: reload them, native wins.
// Bound with jQuery so writers using jQuery's .trigger('input') are seen too (native dispatches reach it as well).
// Our own writes are skipped: a refresh then would re-render trimmed values while the user types.
const nativeDescription = $('#persona_description');
if (nativeDescription.length) {
    nativeDescription.on('input', () => {
        if (!selfWriting) queueRefresh();
    });
} else {
    console.warn(`${LOG_PREFIX} #persona_description not found; outside edits won't reload the fields.`);
}

// Capture phase, so this runs before core's own duplicate handler on the same button.
document.getElementById('persona_duplicate_button')?.addEventListener('click', () => {
    try {
        controller.noteDuplicateClicked();
    } catch (error) {
        logError('Noting the persona duplicate', error);
    }
}, true);

eventSource.on(eventTypes.APP_READY, () => {
    appReady = true;
    safeRefresh();
    controller.convertAll();
});

/** Puts the species scan text back after core's clearChat() dropped every extension prompt. Not a refresh. */
function reapplySpeciesScanText() {
    try {
        setSpeciesScanText(controller.getActiveSpecies());
    } catch (error) {
        logError('Restoring the species scan text', error);
    }
}

// CHAT_CHANGED covers core's pre-cache scan after a chat change; GENERATION_AFTER_COMMANDS covers
// clearChat() calls that emit no CHAT_CHANGED (e.g. saving a character, assistant-chat import),
// and runs before the generation's World Info scan.
eventSource.on(eventTypes.CHAT_CHANGED, reapplySpeciesScanText);
eventSource.on(eventTypes.GENERATION_AFTER_COMMANDS, reapplySpeciesScanText);

/** Typed text and Notes saved in MuseBox go out with the next message, but never hold up a reply for long. */
eventSource.on(eventTypes.GENERATION_AFTER_COMMANDS, (type, options, dryRun) => Promise.race([
    dryRun ? controller.flush() : controller.beforeReply(), new Promise(resolve => setTimeout(resolve, 3000)),
]));

// The right-side persona portrait follows the last user message (mood) and the scene (outfit).
for (const type of ['MESSAGE_SENT', 'MESSAGE_RECEIVED', 'MESSAGE_EDITED', 'MESSAGE_DELETED', 'MESSAGE_SWIPED', 'MESSAGE_UPDATED', 'CHAT_CHANGED', 'SETTINGS_UPDATED']) {
    if (eventTypes[type]) eventSource.on(eventTypes[type], schedulePersonaSide);
}

/** Names that must never be subbots: the user, {{char}}, and every member of the current group chat. */
function reservedNames() {
    const { name1, name2, groupId, groups, characters } = SillyTavern.getContext();
    const members = groupId ? groups?.find(g => String(g.id) === String(groupId))?.members ?? [] : [];
    const memberNames = members.map(avatar => characters?.find(c => c.avatar === avatar)?.name);
    return [name1, name2, ...memberNames].filter(Boolean);
}

// Runs exactly once per payload: the entries are fresh per-scan copies, and a second pass
// would stack another synthetic-group suffix onto the same entries.
eventSource.on(eventTypes.WORLDINFO_ENTRIES_LOADED, ({ globalLore, characterLore, chatLore, personaLore }) => {
    try {
        const lists = [globalLore, characterLore, chatLore, personaLore].filter(Array.isArray);
        exemptSpeciesEntries(lists, controller.getActiveSpecies(), matcher, substituteParams);
    } catch (error) {
        logError('Exempting species lore from inclusion groups', error);
    }
    // Opted-in non-active personas as subbots: added in memory to this scan only, never to a lorebook.
    try {
        if (!Array.isArray(globalLore)) return;
        const subbots = controller.getSubbots(reservedNames());
        globalLore.push(...buildSubbotEntries(subbots, wi.newWorldInfoEntryTemplate));
    } catch (error) {
        logError('Adding persona subbots', error);
    }
});
