# Weyland-Persona Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A SillyTavern extension that gives personas structured fields, stores the assembled persona block in the native persona description, feeds the persona's species into World Info scanning, and exempts the persona's own species lore from inclusion-group competition.

**Architecture:** Pure logic lives in `lib/` (block format, read-back parser, reconciliation, settings store, WI key matching, group exemption, and a host-agnostic controller), all unit-tested in Node. `lib/ui/panel.js` builds the DOM. `index.js` is thin glue: it imports core modules by absolute URL, adapts them into the controller's `host` interface, and subscribes to events.

**Tech Stack:** Plain ES modules, no build step, no dependencies; `node --test` for unit tests; Playwright for live verification.

**Spec:** `docs/specs/2026-11-19-persona-design.md` (same repo). Read it before any task.

## Global Constraints

- Repo root: `SillyTavern/data/default-user/extensions/Weyland-Persona/` (its own git repo, branch `main`). Run `git rev-parse --show-toplevel` before every commit; it must print that folder. Never commit in the parent WeylandTavern repo.
- SillyTavern core 1.13.3. Never edit core, other extensions, lorebooks, QuickReplies, or character cards.
- No hardcoded install path: no `third-party/` string anywhere. Core modules are imported only by absolute URL (`/script.js`, `/scripts/world-info.js`, `/scripts/personas.js`, `/scripts/power-user.js`) and only from `index.js`. Everything under `lib/` must import in Node with no browser globals at import time.
- `MODULE_NAME = 'Weyland-Persona'` (= manifest `display_name`, `extension_settings` key, log prefix `[Weyland-Persona]`). DOM id/class prefix `wtp-`.
- `manifest.json`: `display_name: "Weyland-Persona"`, `author: "Weyland University"`, `version: "1.0.0"`, `auto_update: false`, `js: "index.js"`, `css: "style.css"`, `loading_order: 150`, `minimum_client_version: "1.13.3"`, `homePage: "https://github.com/aerosplat-dev/Weyland-Persona"`.
- The native description is written **only** by setting `#persona_description`'s value and dispatching `input` (core's `onPersonaDescriptionInput` does the save). Never assign `power_user.persona_description` directly; never swap it around a generation.
- World Info changes happen only on the per-scan entry copies passed to `WORLDINFO_ENTRIES_LOADED`, top-level `group` field only. Never mutate `key`, `keysecondary`, `characterFilter`, never save a lorebook.
- Never touch `context.chat` or `chat_metadata`. No `innerHTML`/`outerHTML`/`insertAdjacentHTML` (build DOM with `createElement`/`textContent`). No `position: fixed`.
- Tests: always run bounded: `timeout 120 node --max-old-space-size=512 --test` from the repo root.
- Commit identity is already set in the repo config (Aerosplat noreply). End every commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Persona switches that don't go through the panel** (chat-locked persona applied on chat change, startup): fields, native text and species scan text must follow the new active persona, and a refresh with nothing changed must not write or save. → Task 5 tests `refresh is idempotent` and `species follows the active persona`.
2. **User text that contains the extension's own markers** (e.g. an old assembled block pasted into Description): repeated refreshes must be stable, not grow or loop. → Task 5 test `description containing our markers is stable across refreshes`.
3. **No real persona active** (avatar not in `power_user.personas`, personas not loaded yet): do nothing except clear the species scan text, and never prune the store. → Task 5 tests `non-persona avatar` and `empty persona list never prunes`.
4. **Species text with regex-special characters or macros** (`Moth (Folk) [Variant]`, `{{user}}`): matching must not throw and must keep whole-word semantics. → Task 4 test `species with regex-special characters`.
5. **Age input outside the macro range or not an integer** (`18`, `91`, `21.5`, `abc`): must never produce `{{getvar::18YO}}`. → Task 1 test `normalizeAge rejects out-of-range and non-integers`.

---

## File Structure

| File | Responsibility |
|---|---|
| `manifest.json`, `package.json` | Extension manifest; `{"private":true,"type":"module","scripts":{"test":"node --test"}}` |
| `lib/format.js` | Record shape, copy constants, `assemblePersonaBlock`, `normalizeAge` |
| `lib/parse.js` | `parsePersonaBlock` (read-back) |
| `lib/reconcile.js` | `reconcile(previous, nativeText)` — native-wins rules |
| `lib/store.js` | `getSettings`, `createStore` over `extension_settings` |
| `lib/keyMatch.js` | `createKeyMatcher` — parity with core `matchKeys` + selective logic |
| `lib/groupExemption.js` | `exemptSpeciesEntries` |
| `lib/controller.js` | `createController` — refresh/edit/duplicate/prune orchestration over an injected `host` |
| `lib/ui/copy.js` | Labels and tooltip copy |
| `lib/ui/panel.js` | `mountPanel` — builds fields, hides native controls |
| `index.js` | Glue: core imports, host adapter, event wiring |
| `style.css` | Panel layout |
| `test/*.test.js` | Unit tests, `imports.test.js`, `invariants.test.js` |
| `README.md` | What it does, how to test |

---

### Task 1: Scaffold, block format, and repo guards

**Files:**
- Create: `manifest.json`, `package.json`, `lib/format.js`, `test/format.test.js`, `test/imports.test.js`, `test/invariants.test.js`

**Interfaces:**
- Produces (`lib/format.js`):
  - `MODULE_NAME = 'Weyland-Persona'`
  - `AGE_MIN = 19`, `AGE_MAX = 90`
  - `EMPTY_RECORD` (frozen): `{ fullName:'', age:null, gender:'', pronouns:'', species:'', description:'', relationships:'', relationshipsExcluded:false, history:'', historyExcluded:false }`
  - `END_MARKER = "====================\nEnd {{user}}'s Character Info\n===================="` (20 `=` per line)
  - `SECRETS_BLOCK = "PROTECT {{user}}'s SECRETS!\n- {{char}} and other NPCs do not know everything about {{user}}.\n- Refer to {{user}}'s relationships (if defined) for guidance on who knows what about {{user}}.\n- Let {{user}} choose when and how much to reveal about themselves."`
  - `RELATIONSHIPS_OPEN = "[{{user}}'s RELATIONSHIPS]"`, `RELATIONSHIPS_CLOSE = "[END {{user}}'s RELATIONSHIPS]"`, `HISTORY_OPEN = "[{{user}}'s HISTORY]"`, `HISTORY_CLOSE = "[END {{user}}'s HISTORY]"`
  - `toRecord(partial) -> Record` (EMPTY_RECORD merged with partial; string fields trimmed; booleans coerced)
  - `assemblePersonaBlock(record) -> string`
  - `normalizeAge(raw: string) -> { ok: true, value: number|null } | { ok: false }`

- [ ] **Step 1: Write `manifest.json` and `package.json`** with the exact values from Global Constraints.

- [ ] **Step 2: Write the failing tests in `test/format.test.js`**

```js
const full = { fullName: 'Alexander Dawson', age: 21, gender: 'Male', pronouns: 'he/him', species: 'Hellhound',
  description: 'Tall.', relationships: 'Knows Rosa.', relationshipsExcluded: false, history: 'Grew up in Ohio.', historyExcluded: false };

test('full record assembles in spec order', () => {
  assert.equal(assemblePersonaBlock(full), [
    'FULL NAME: Alexander Dawson\nAGE: {{getvar::21YO}} ({{getvar::MCY}})\nGENDER: Male (he/him)\nSPECIES: Hellhound',
    'Tall.',
    "[{{user}}'s RELATIONSHIPS]\nKnows Rosa.\n[END {{user}}'s RELATIONSHIPS]",
    "[{{user}}'s HISTORY]\nGrew up in Ohio.\n[END {{user}}'s HISTORY]",
    SECRETS_BLOCK, END_MARKER].join('\n\n'));
});
test('gender without pronouns has no parentheses', ...)            // 'GENDER: Male'
test('pronouns without gender becomes a PRONOUNS line', ...)       // 'PRONOUNS: they/them'
test('excluded history drops history and secrets', ...)            // no HISTORY_OPEN, no SECRETS_BLOCK
test('relationships alone does not add secrets', ...)
test('excluded relationships drops only that block', ...)
test('description only gets just the end marker', ...)             // 'Tall.\n\n' + END_MARKER
test('all-empty record assembles to empty string', ...)            // ''
test('whitespace-only fields count as empty and values are trimmed', ...) // {description:'  Tall.  ', species:'   '} -> 'Tall.\n\n'+END_MARKER
test('normalizeAge accepts 19..90 and blank', ...)  // ''->{ok:true,value:null}; ' 21 '->21; '19'->19; '90'->90
test('normalizeAge rejects out-of-range and non-integers', ...) // '18','91','21.5','abc','-5','1e1' -> {ok:false}
```

- [ ] **Step 3: Write `test/imports.test.js`** — imports every `.js` under `lib/` (recursively) in Node and asserts none throws; asserts `lib/ui/panel.js` and `lib/controller.js` exist once those tasks land (start the expected list empty and extend it in Tasks 5–6).

- [ ] **Step 4: Write `test/invariants.test.js`** — scans every `.js/.css/.html` outside `test/`, `docs/`, `.git/` and fails on each pattern, with the reason in the message:
  `third-party\/` (no hardcoded location), `position:\s*fixed`, `\binnerHTML\b|\bouterHTML\b|insertAdjacentHTML`, `saveWorldInfo|\/api\/worldinfo\/edit` (never write lorebooks), `\bchat_metadata\b|context\.chat\b|\.chat\.(push|splice)` (never touch the chat), `persona_description\s*=[^=]` (native text only through the textarea input path). Also: core absolute imports (`from '/`) appear only in `index.js`.

- [ ] **Step 5: Run tests — expect format tests to fail** (`assemblePersonaBlock` undefined). Run: `timeout 120 node --max-old-space-size=512 --test`

- [ ] **Step 6: Implement `lib/format.js`.** Parts are built in order (header, description, relationships, history, secrets) skipping empty ones, joined with `'\n\n'`; END_MARKER appended iff at least one part exists. Header = filled lines joined with `'\n'`. Secrets iff the history block was included. `normalizeAge` accepts only `/^\d+$/` after trim within `[AGE_MIN, AGE_MAX]`.

- [ ] **Step 7: Run tests — all pass.**

- [ ] **Step 8: Commit** `feat: block format, manifest, repo guards`

---

### Task 2: Read-back parser

**Files:**
- Create: `lib/parse.js`, `test/parse.test.js`

**Interfaces:**
- Consumes: everything exported by `lib/format.js`.
- Produces: `parsePersonaBlock(text: string) -> Record` (excluded flags always `false`).

Algorithm (not determined by the signature): normalise `\r\n` → `\n`, trim. Then strip **suffixes** in this order, each only if the remaining text ends with it: `END_MARKER`; `SECRETS_BLOCK`; a history block (last `HISTORY_OPEN + '\n'` that is at text start or preceded by `'\n\n'`, through a trailing `HISTORY_CLOSE`); then a relationships block the same way. Trim between steps. Then the **header**: the first paragraph (up to the first `'\n\n'`) is a header only if *every* line matches one of `^FULL NAME: (.+)$`, `^AGE: \{\{getvar::(\d+)YO\}\} \(\{\{getvar::MCY\}\}\)$` (with the number inside `AGE_MIN..AGE_MAX`), `^GENDER: (.+?)(?: \((.+)\))?$`, `^PRONOUNS: (.+)$`, `^SPECIES: (.+)$`; otherwise there is no header. Whatever remains (trimmed) is `description`.

- [ ] **Step 1: Write the failing tests**

```js
const records = [ /* full (Task 1 fixture), gender-only, pronouns-only, description-only, history-only, relationships-only, header-only */ ];
test('parse inverts assemble for every non-excluded record', () => {
  for (const r of records) assert.deepEqual(parsePersonaBlock(assemblePersonaBlock(r)), toRecord(r));
});
test('hand-written header stays in description', () => {
  const t = 'NAME: Alexander "{{user}}" Dawson\nAGE: {{getvar::21YO}} ({{getvar::MCY}})\nRACE: Hellhound\n\nTall.';
  assert.deepEqual(parsePersonaBlock(t), toRecord({ description: t }));
});
test('out-of-range AGE line keeps the paragraph in description', ...) // AGE {{getvar::95YO}}
test('GENDER with parentheses splits into gender and pronouns', ...)   // 'GENDER: Male (he/him)'
test('end marker alone is stripped', ...)                              // 'Tall.\n\n'+END_MARKER -> description 'Tall.'
test('history block mid-description is not treated as a block', ...)   // HISTORY_OPEN line followed by more prose
test('CRLF input parses like LF', ...)
test('empty text gives EMPTY_RECORD', ...)
```

- [ ] **Step 2: Run — fail.** `timeout 120 node --max-old-space-size=512 --test`
- [ ] **Step 3: Implement `parsePersonaBlock` in `lib/parse.js`.**
- [ ] **Step 4: Run — pass.**
- [ ] **Step 5: Commit** `feat: read assembled persona text back into fields`

---

### Task 3: Reconciliation and settings store

**Files:**
- Create: `lib/reconcile.js`, `lib/store.js`, `test/reconcile.test.js`, `test/store.test.js`

**Interfaces:**
- Consumes: `toRecord`, `assemblePersonaBlock`, `EMPTY_RECORD`, `MODULE_NAME` (format), `parsePersonaBlock` (parse).
- Produces:
  - `reconcile(previous: Record|null, nativeText: string) -> { record: Record, nativeText: string }`
  - `getSettings(extensionSettings) -> { personas: Record<avatarId, Record> }` (creates/back-fills `extensionSettings['Weyland-Persona']` from `defaultSettings = { personas: {} }` via `structuredClone`)
  - `createStore(getExtensionSettings: () => object) -> { get(id): Record|null /* clone */, set(id, record): void, prune(validIds: string[]): void /* no-op when validIds is empty */ }`

Rules (spec §4): if `previous` and `assemblePersonaBlock(previous) === nativeText` → return `previous` unchanged. Otherwise parse `nativeText`; for each of relationships/history: previous excluded **and** previous text non-empty **and** parsed text empty → keep previous text, excluded `true`; parsed text non-empty → parsed text, excluded `false`; else `''`/`false`. Returned `nativeText = assemblePersonaBlock(record)`.

- [ ] **Step 1: Write the failing tests**

```js
test('new persona with empty native stays empty', () => assert.deepEqual(reconcile(null, ''), { record: toRecord({}), nativeText: '' }));
test('hand-written native moves into description and gains the end marker', () => {
  assert.deepEqual(reconcile(null, 'Tall.'), { record: toRecord({ description: 'Tall.' }), nativeText: 'Tall.\n\n' + END_MARKER });
});
test('matching native returns previous untouched', ...)
test('excluded history survives a native-wins reconcile', ...)       // prev {history:'Secret',historyExcluded:true,description:'Old'}, native 'New' -> history 'Secret', excluded true, description 'New', nativeText has no HISTORY_OPEN
test('history block in native un-excludes the section', ...)          // prev excluded 'Secret', native has history 'Y' -> 'Y', false
test('non-excluded section missing from native becomes empty', ...)
test('edited description in native wins', ...)
test('store prune removes unknown ids and ignores an empty id list', ...)
test('store get returns a clone', ...)                                // mutating the result doesn't change the store
test('getSettings back-fills missing keys', ...)
```

- [ ] **Step 2: Run — fail.**
- [ ] **Step 3: Implement `lib/reconcile.js` and `lib/store.js`.**
- [ ] **Step 4: Run — pass.**
- [ ] **Step 5: Commit** `feat: native-wins reconciliation and per-persona store`

---

### Task 4: World Info key matching and inclusion-group exemption

**Files:**
- Create: `lib/keyMatch.js`, `lib/groupExemption.js`, `test/keyMatch.test.js`, `test/groupExemption.test.js`

**Interfaces:**
- Produces:
  - `createKeyMatcher({ substituteParams, parseRegexFromString, getCaseSensitive: () => boolean, getMatchWholeWords: () => boolean }) -> { matchKey(text, key, entry): boolean, firstActivatingKey(entry, text): string|null }`
  - `exemptSpeciesEntries(lists: object[][], speciesText: string, matcher, substituteParams) -> number` (count of entries moved)
  - `SYNTHETIC_GROUP_TAG = '::wtp::'`

`matchKey` must mirror core `WorldInfoBuffer.matchKeys` (`public/scripts/world-info.js` ~333–363) exactly — read it. Differences: no `\x01` joiners (text is the species only). Key goes through `substituteParams(key).trim()`; empty → no match. Case: `entry.caseSensitive ?? getCaseSensitive()`. Whole words: `entry.matchWholeWords ?? getMatchWholeWords()`.

`firstActivatingKey` mirrors the activation loop (~4505–4580): returns the first `entry.key` element that matches; `null` if none. If `entry.selective && Array.isArray(entry.keysecondary) && entry.keysecondary.length`, also require `selectiveLogic` (`?? 0`) to pass against the same text: `0` AND_ANY (any secondary matches), `1` NOT_ALL (any secondary fails), `2` NOT_ANY (none match), `3` AND_ALL (all match); else `null`.

`exemptSpeciesEntries`: `text = substituteParams(speciesText).trim()`; if empty → 0. For every entry in every list: skip if `disable`, `constant`, no non-empty `group`, or `!Array.isArray(entry.key)`. If `firstActivatingKey` returns `k`, set `entry.group = groups.map(g => g + SYNTHETIC_GROUP_TAG + k.toLowerCase()).join(',')` where `groups = entry.group.split(/,\s*/).filter(Boolean)`. Touch nothing else.

- [ ] **Step 1: Write the failing tests** (stub deps: `substituteParams = s => s.replaceAll('{{user}}', 'Alex')`; `parseRegexFromString` = a copy of core's function from `world-info.js` ~2735 placed in the test file; case/whole-words getters return `false`/`true` unless stated)

```js
test('hybrid matches each species word', () => assert.equal(m.firstActivatingKey({ key: ['demonid','incubus'] }, 'Demonid (Incubus)'), 'demonid'));
test('whole-word: plural does not match singular key', ...)       // 'kitsune' vs 'Kitsunes' -> null; with matchWholeWords:false -> 'kitsune'
test('case-sensitive entry respects case', ...)                    // caseSensitive:true, 'kitsune' vs 'Kitsune' -> null
test('multi-word key uses substring match', ...)                   // 'dragon girl' vs 'Dragon Girl' -> match
test('regex key', ...)                                             // '/^moth/i' vs 'Moth Folk' -> match
test('macro key is substituted', ...)                              // '{{user}}' vs 'Alex' -> match
test('AND_ANY needs a secondary on the species text', () => {
  const e = { key: ['Eastern','eastern'], keysecondary: ['draconid','drake'], selective: true, selectiveLogic: 0 };
  assert.equal(m.firstActivatingKey(e, 'Eastern Draconid'), 'Eastern');
  assert.equal(m.firstActivatingKey(e, 'Eastern Kitsune'), null);
});
test('NOT_ALL, NOT_ANY, AND_ALL', ...)                            // ['moth','dust'] on 'Moth Folk': NOT_ALL match, AND_ALL null; ['human'] NOT_ANY match; ['moth','folk'] AND_ALL match
test('non-selective entry ignores secondaries', ...)
test('species with regex-special characters', ...)                 // '(Moth) [Folk]' vs key 'moth' -> match, no throw; vs key '(moth)' -> no throw
// groupExemption.test.js
test('hybrid species splits same-group lore into separate synthetic groups', ...) // Kitsune/Draconid/Nekomimi in 'Species Lore', 'Kitsune Draconid' -> 'Species Lore::wtp::kitsune', 'Species Lore::wtp::draconid', Nekomimi unchanged
test('variants keyed on the same word stay together', ...)         // two 'Vampire' entries keyed 'vampire' -> both 'Vampire::wtp::vampire'; groupOverride/groupWeight unchanged
test('multi-group entries map every group', ...)                   // 'A, B' -> 'A::wtp::k,B::wtp::k'
test('constant, disabled, ungrouped and keyless entries are untouched', ...)
test('nested arrays are not mutated', ...)                         // key/keysecondary keep identity and contents
test('blank species changes nothing', ...)
```

- [ ] **Step 2: Run — fail.**
- [ ] **Step 3: Implement `lib/keyMatch.js` and `lib/groupExemption.js`.**
- [ ] **Step 4: Run — pass.**
- [ ] **Step 5: Commit** `feat: species key matching and inclusion-group exemption`

---

### Task 5: Controller

**Files:**
- Create: `lib/controller.js`, `test/controller.test.js`
- Modify: `test/imports.test.js` (expect `lib/controller.js`)

**Interfaces:**
- Consumes: `createStore`-shaped store (Task 3), `reconcile`, `assemblePersonaBlock`, `toRecord`.
- Produces: `createController({ store, host }) -> { refresh(): void, edit(patch: Partial<Record>): void, noteDuplicateClicked(): void, getActiveSpecies(): string }`
- `host` contract (implemented in Task 6, faked in tests):
  `getActiveId(): string`, `getPersonaNames(): Record<string,string>` (= `power_user.personas`), `getNativeText(): string`, `writeNativeText(text): void`, `isPositionDefault(): boolean`, `lockPosition(): void`, `setSpeciesScanText(text): void`, `saveSettings(): void`, `renderFields(record): void`.

Behaviour:
- `refresh()`: names = `getPersonaNames()`; id = `getActiveId()`. If id not in names → `setSpeciesScanText('')`, return. `store.prune(Object.keys(names))`. previous = `store.get(id)` ?? a matching pending duplicate seed (below) ?? `null`. `{record, nativeText} = reconcile(previous, getNativeText())`. Write `nativeText` only if it differs from `getNativeText()`. `store.set` + `saveSettings()` only if the record or native text changed. If `!isPositionDefault()` → `lockPosition()`. Always `setSpeciesScanText(record.species)` and `renderFields(record)`.
- `edit(patch)`: id must be a persona (else no-op). record = `toRecord({...current, ...patch})`; `store.set`; write native if `assemblePersonaBlock(record)` differs; `setSpeciesScanText(record.species)`; `saveSettings()`.
- `noteDuplicateClicked()`: push `{ sourceId: activeId, sourceName, knownIds: Object.keys(names), seed: store.get(activeId) }` onto an in-memory list. In `refresh`, for an id with no stored record, use and remove the first pending item where `!knownIds.includes(id)` and `names[id] === sourceName`.
- `getActiveSpecies()`: stored species of the active persona, or `''`.

- [ ] **Step 1: Write the failing tests** with a fake host that records calls.

```js
test('hand-written persona is converted once', ...)         // native 'Tall.' -> writeNativeText('Tall.\n\n'+END_MARKER), saveSettings once, setSpeciesScanText('')
test('refresh is idempotent', ...)                         // second refresh: no writeNativeText, no saveSettings
test('species follows the active persona', ...)            // switch getActiveId between two personas with species 'Kitsune' / '' -> setSpeciesScanText follows
test('non-persona avatar', ...)                             // id not in names -> only setSpeciesScanText('')
test('empty persona list never prunes', ...)                // names {} and a stored record -> record still there
test('deleted persona is pruned', ...)
test('position is locked when not default', ...)
test('editing history adds history and secrets; excluding removes both but keeps the text', ...)
test('duplicate inherits excluded sections', ...)           // source has excluded history 'Secret'; new id with same name -> record.history 'Secret', excluded true
test('description containing our markers is stable across refreshes', ...) // edit({description: 'x\n\n'+END_MARKER}); refresh twice -> second refresh writes nothing
```

- [ ] **Step 2: Run — fail.**
- [ ] **Step 3: Implement `lib/controller.js`.**
- [ ] **Step 4: Run — pass.**
- [ ] **Step 5: Commit** `feat: controller for refresh, edit, duplicate and prune`

---

### Task 6: Panel UI and glue

**Files:**
- Create: `lib/ui/copy.js`, `lib/ui/panel.js`, `index.js`, `style.css`, `README.md`
- Modify: `test/imports.test.js` (expect `lib/ui/copy.js`, `lib/ui/panel.js`)

**Interfaces:**
- Consumes: `createController`, `createStore`, `getSettings`, `createKeyMatcher`, `exemptSpeciesEntries`, `normalizeAge`, `MODULE_NAME`.
- Produces:
  - `lib/ui/copy.js`: `LABELS` and `TOOLTIPS` objects (keys: `fullName, age, gender, pronouns, species, description, relationships, history, exclude`).
  - `lib/ui/panel.js`: `mountPanel({ onEdit: (patch) => void }) -> { render(record): void }`. DOM access only inside the function.

Tooltip copy (spec §6; exact text):
- fullName: "Only text inside the persona block. {{user}} always comes from the persona's name at the top of this panel (the name set when the persona was created), not from this field."
- age: "Whole number, 19–90. Enter the persona's age in their Freshman year; Weyland's {{getvar::NNYO}} macro scales it automatically to the school year chosen in the scenario."
- species: "Also fed into World Info scanning, so lore for this species loads automatically (Weyland's species lore, or entries in your own lorebooks keyed on the same word). Hybrids work: \"Demonid (Incubus)\" loads both. Every word is matched against lorebook keywords, so stick to species names rather than extra description."
- history: "Keep it short: 3–4 paragraphs at most, limited to what the model needs to understand the persona's existing relationships with NPCs who may show up. For longer, detailed history, use the persona lorebook (globe button above), which loads entries only when relevant."
- exclude: "Keeps what you've written but leaves it out of the persona until you untick it."
- Labels: "Full Name", "Age", "Gender", "Pronouns", "Species", "Description", "Relationships", "History", "Exclude".

Panel (spec §6): inside `.persona_management_current_persona`. Add class `wtp-hidden` (`display:none !important`) to `h4[data-i18n="Persona Description"]`, `#persona_description`, `h4[data-i18n="Position"]`, `.persona_management_description_position_container`. Insert a top block (ids `wtp-full-name`, `wtp-age` type number min 19 max 90 step 1, `wtp-gender`, `wtp-pronouns`, `wtp-species`, `wtp-description` textarea rows 8) before the hidden description heading, and a lower block (`wtp-relationships` + checkbox `wtp-relationships-exclude`, `wtp-history` + checkbox `wtp-history-exclude`) right after `#persona_description`. Use core classes `text_pole`, `textarea_compact`, `checkbox_label`; tooltips as `i.fa-solid.fa-circle-info` with `title`. Two fields per row, one per row under 768px. `render()` sets values without firing `onEdit`. Invalid age → add `wtp-invalid` to the input and don't call `onEdit`; blank age → `onEdit({age:null})`.

`index.js` glue:
- From `SillyTavern.getContext()` (verified present in 1.13.3 `st-context.js`): `eventSource`, `eventTypes`, `extensionSettings`, `saveSettingsDebounced`, `substituteParams`, `setExtensionPrompt`. By absolute import: `import { extension_prompt_types } from '/script.js'`; `import * as personas from '/scripts/personas.js'` (read live `personas.user_avatar`); `import * as wi from '/scripts/world-info.js'` (`wi.parseRegexFromString`, live `wi.world_info_case_sensitive`, `wi.world_info_match_whole_words`); `import { power_user, persona_description_positions } from '/scripts/power-user.js'`. Use the same comment BackupBrowser uses explaining absolute imports.
- host: `writeNativeText` sets `#persona_description` `.value` and dispatches `new Event('input', { bubbles: true })`; `lockPosition` sets `#persona_description_position` value `String(persona_description_positions.IN_PROMPT)` and dispatches `input`; `isPositionDefault` = `power_user.persona_description_position === persona_description_positions.IN_PROMPT`; `setSpeciesScanText(t)` = `setExtensionPrompt('Weyland-Persona-species', t, extension_prompt_types.NONE, 0, true)`.
- Wiring: a `MutationObserver` on `#your_name` (`childList`, `characterData`, `subtree`) calls `controller.refresh()` in a microtask — core's `setPersonaDescription()` rewrites that element on every persona switch, right after repopulating `#persona_description`. Also refresh on `eventTypes.APP_READY`. Capture-phase `click` listener on `#persona_duplicate_button` → `controller.noteDuplicateClicked()`. `eventSource.on(eventTypes.WORLDINFO_ENTRIES_LOADED, ({ globalLore, characterLore, chatLore, personaLore }) => exemptSpeciesEntries([globalLore, characterLore, chatLore, personaLore], controller.getActiveSpecies(), matcher, substituteParams))`, wrapped in try/catch that logs `[Weyland-Persona]` and never throws.

- [ ] **Step 1: Write `lib/ui/copy.js`, `lib/ui/panel.js`, `style.css`, `index.js`.**
- [ ] **Step 2: Run the unit suite — imports and invariants pass.** `timeout 120 node --max-old-space-size=512 --test`
- [ ] **Step 3: Write `README.md`** (what it does, the four spec mechanisms in one paragraph each, how to run tests).
- [ ] **Step 4: Commit** `feat: persona panel UI and SillyTavern wiring`

---

### Task 7: Live verification

**Files:** none created in the repo (scripts go in the session scratchpad).

Follow the memory notes for live access: LAN IP (ask the operator if unknown), `https://` with self-signed cert, SillyTavern login via `/csrf-token`. Before testing, copy `data/default-user/settings.json` and hash every file in `data/default-user/worlds/`; restore `settings.json` afterwards and re-hash the lorebooks (must be unchanged). Reload the page so SillyTavern discovers the new extension.

- [ ] **Step 1: Panel** — fields render above Description; native description/heading/Position selector hidden; native token counter visible and counts the block; Age rejects 18/91; values persist after page reload and differ per persona.
- [ ] **Step 2: Conversion** — selecting an existing hand-written persona puts its whole text in Description and only appends the end marker to the native text (read `power_user.persona_description` in the page).
- [ ] **Step 3: Native wins** — disable the extension, edit the native text, re-enable, reload: fields reflect the edit; an excluded History is still present and still excluded.
- [ ] **Step 4: Species scanning** — check World Info activation (prompt itemization or `WORLD_INFO_ACTIVATED` payload) for each spec case: Kitsune persona + non-Kitsune char → `Kitsune Lore`; Kitsune-tagged char → no `Kitsune Lore`, `Kitsune Trait` present; Kitsune persona + another species in chat → both lore entries, Kitsune once; "Demonid (Incubus)" + another species → `Demonid Lore`, `Incubus and Succubus Lore` and the other species' lore; "Kitsune Draconid" → both.
- [ ] **Step 5: Prompt** — itemization shows the block right after the official Persona Marker, macros resolved, end marker last; Exclude toggles remove the right blocks.
- [ ] **Step 6: Restore** `settings.json`, confirm lorebook hashes unchanged, report results (including anything that failed) to the operator.
