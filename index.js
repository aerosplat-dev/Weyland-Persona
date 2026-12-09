// Core modules are imported by absolute URL on purpose: core's index.html sets <base href="/">,
// so these are the same module instances core loaded, wherever this extension is installed.
import { extension_prompt_types } from '/script.js';
import * as personas from '/scripts/personas.js';
import { power_user, persona_description_positions } from '/scripts/power-user.js';
import * as wi from '/scripts/world-info.js';

import { MODULE_NAME } from './lib/format.js';
import { createStore } from './lib/store.js';
import { createController } from './lib/controller.js';
import { createKeyMatcher } from './lib/keyMatch.js';
import { exemptSpeciesEntries } from './lib/groupExemption.js';
import { buildSubbotEntries } from './lib/subbot.js';
import { mountPanel } from './lib/ui/panel.js';
import { mountPopout } from './lib/ui/popout.js';
import { mountSubbotBadges } from './lib/ui/subbotBadges.js';

const LOG_PREFIX = `[${MODULE_NAME}]`;
const SPECIES_PROMPT_KEY = 'Weyland-Persona-species';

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

let panel = { render() {} };
let badges = { refresh() {} };

const host = {
    getActiveId: () => personas.user_avatar,
    getPersonaNames: () => power_user.personas,
    // Core's active value, not the shared textarea, which can be stale mid-switch.
    getNativeText: () => power_user.persona_description ?? '',
    getNativeTextOf: (id) => power_user.persona_descriptions?.[id]?.description ?? '',
    writeNativeText: (text) => dispatchInput('persona_description', text),
    isPositionDefault: () => power_user.persona_description_position === persona_description_positions.IN_PROMPT,
    lockPosition: () => dispatchInput('persona_description_position', String(persona_description_positions.IN_PROMPT)),
    setSpeciesScanText,
    saveSettings: () => SillyTavern.getContext().saveSettingsDebounced(),
    renderFields: (record) => panel.render(record),
};

const store = createStore(() => SillyTavern.getContext().extensionSettings);
const controller = createController({ store, host });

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
    try {
        controller.refresh();
    } catch (error) {
        logError('Refreshing the persona', error);
    }
    refreshBadges();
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
    },
});

try {
    badges = mountSubbotBadges({ isSubbot: (id) => store.get(id)?.subbot === true });
} catch (error) {
    logError('Adding the subbot badges', error);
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
