# Weyland-Persona: structured personas and persona-aware World Info

**Date:** 2026-11-19

## Why

A Weyland Tavern persona today is one free-text box. Two things go wrong because of that.

1. **The persona's species never reaches World Info.** World Info only scans chat history (plus
   per-entry opt-in sources). Species keywords rarely come up naturally in roleplay, so the
   species lore the model needs to judge when the persona's species matters is usually missing.
   The per-entry "Persona Description" matching toggle can't fix this: it's per entry, and the
   official Weyland lorebooks must never be modified by users.
2. **Personas have no structure.** Name, age, species, etc. are typed ad hoc. Age in particular
   should scale with the scenario's school year, which only works through Weyland's
   `{{getvar::NNYO}}` macros, and most users don't know they exist.

Also: persona history usually lives in a persona-bound lorebook, away from the persona page; and
the persona block has a start marker (the official "Persona Marker") but no end marker, unlike NPC
character info.

## Goals

- The persona's species is part of every World Info scan, so matching entries in **any** active
  lorebook (official or user-made) activate as if the species had been mentioned in chat.
- The persona's own species lore loads **outside** its inclusion group, so it never stops another
  species' lore (mentioned in chat) from loading, and never loads twice.
- A structured persona editor (Full Name, Age, Gender, Pronouns, Species, Degree, Description,
  Personality, Room, Relationships, History) whose output is one assembled persona block in a fixed format, closed by
  an end marker.
- **Backward compatible by construction:** the assembled block is stored in SillyTavern's native
  persona description. The on-disk format of personas doesn't change. With the extension disabled,
  the assembled text simply shows up in the native box, and everything that reads the native
  description (core prompt building, Text Completion, Weyland-LTM, WeyPhone, WorldInfoMonitor,
  native persona Backup/Restore, the official Persona Marker QR) sees the full block.

## Non-goals

- **No change to how `{{user}}` resolves.** `{{user}}` stays the persona's top-level name. Full
  Name is only text inside the persona block.
- **No keyword/vector loading for Personality, Room, Relationships or History.** All four are plain always-on text when
  filled in and not excluded. Deep, dynamically-loaded history belongs in SillyTavern's native
  persona-bound lorebook (globe button), which this extension leaves alone.
- **No per-persona Position choice.** Weyland's prompt works best with the persona in its default
  slot, directly after the official Persona Marker, so the extension locks it there (operator
  decision).
- **No changes to the official Persona Marker.** It is set by the official `PP&PPPLimiters` QR on
  chat change. It goes stale after a mid-chat persona switch; that's existing official behaviour,
  out of scope.

## Anti-goals (would make this a failure even if it "works")

- **Modifying any lorebook file**, or the cached in-memory World Info data shared with the editor.
  All World Info changes are per-scan, on the per-scan entry copies only.
- **Transient swaps of persona state during generation.** The native description holds the
  assembled block persistently, written only in response to the user's edits / reconciliation.
  Never temporarily swap `power_user.persona_description` around a generation: debounced settings
  saves can persist the swapped value (the same class of bug as this project's past chat-array
  autosave incident).
- **Losing user text.** Excluded sections are never discarded, including when native text wins a
  reconciliation (§4).
- **Loading an entry twice**, or letting the persona's species crowd another species out of its
  inclusion group.
- **Touching core SillyTavern or other extensions' source.** Runtime DOM additions/hiding in the
  persona panel are fine; editing `index.html`/`personas.js`/`world-info.js` is not.

## Constraints

- Client-side SillyTavern extension, fork core version 1.13.3. Uses only events/APIs that exist
  there.
- Lives in `SillyTavern/data/default-user/extensions/Weyland-Persona/` as its **own nested git
  repo** (never commit to the parent WeylandTavern repo). It must not hardcode its install path
  (no `'third-party/Weyland-Persona'` strings); derive it at runtime (e.g. from `import.meta.url`)
  so it keeps working if later promoted to the bundled tree.
- House conventions: `MODULE_NAME` constant = manifest `display_name`, used as log/toastr prefix and
  `extension_settings` key; `defaultSettings` + `getSettings()` that `structuredClone()`s and
  back-fills; one unique DOM prefix (`wtp-`); `manifest.json` with `author: "Weyland University"`,
  semver `1.0.0`, `auto_update: false`.
- UI uses SillyTavern's own CSS classes (`text_pole`, `menu_button`, inline labels, etc.) so it
  matches whatever theme is active. No bespoke modal.

## Design

### 1. Species in World Info scanning

- The Species field's text (trimmed) is registered as a scan-only extension prompt:
  `setExtensionPrompt(<key>, species, extension_prompt_types.NONE, 0, /*scan*/ true)`.
  `checkWorldInfo` (`public/scripts/world-info.js` ~4320) adds every `scan: true` extension prompt
  to the scan buffer, for every entry and independent of each entry's scan depth. Position `NONE`
  means it is never placed in the prompt sent to the LLM.
- Effect on the official lorebook: a Kitsune persona makes "kitsune" visible to every scan, so
  `Kitsune Lore` (keyword-activated) loads. If `{{char}}` carries the Kitsune tag, `Kitsune Lore`'s
  own tag-exclude filter blocks it and the constant `Kitsune Trait` already covers it. No tag logic
  in this extension.
- A custom species ("Moth Folk") is scanned the same way and matches whatever the user's own
  lorebooks key on it. If nothing matches, nothing happens.
- The extension prompt is updated whenever the active persona changes, the Species field changes,
  or the chat changes; cleared when there is no species.
- This part needs the extension enabled (with it disabled, Species is just text in the block).

### 2. Inclusion-group exemption for the persona's species

- On `WORLDINFO_ENTRIES_LOADED` (emitted in `getSortedEntries()` ~4203 with
  `{ globalLore, characterLore, chatLore, personaLore }`), for each entry in all four arrays that
  has a non-empty `group`: if the entry **would activate on the species text alone** — a primary
  key matches the species text (haystack = species text, needle = key) **and** its secondary keys
  pass its `selectiveLogic` (AND_ANY / AND_ALL / NOT_ANY / NOT_ALL, `world-info.js` ~4526–4580)
  against the species text alone — move it out of its group(s) into a per-scan synthetic group named
  after the original group **and the first of its keys that matched**
  (`<group>::wtp::<matched key, lowercased>`, one per original group name, preserving
  `groupOverride`/`groupWeight`) *(my call)*.
  - Entries matched by **different** species words land in different synthetic groups, so a hybrid
    species loads every matching lore: "Kitsune Draconid" → `Kitsune Lore` and `Draconid Lore`,
    although both live in "Species Lore".
  - Entries matched by the **same** word still compete with each other exactly as their group
    intended: the `Vampire` group's Summer-focused (prioritized) and generic trait variants are
    both keyed `vampire`, so only the prioritized one loads. A plain "delete `group`" would let such
    variants double-load.
  - Entries with no inclusion group (e.g. `Incubus and Succubus Lore`) need nothing; they activate
    normally from the scan text.
  - Worked example, species "Demonid (Incubus)": the whole-word scan finds `demonid` and `incubus`
    (parentheses count as word boundaries). `Demonid Lore` (Species Lore group) moves to
    `Species Lore::wtp::demonid`; `Incubus and Succubus Lore` (no group) just activates. Each is
    still blocked by its own tag-exclude filter if `{{char}}` carries the matching tag.
  - Secondary keys matter: `Eastern Draconid Lore` is primary `eastern` AND ANY secondary
    (`draconid`, `drake`, `dragon`, ...). Species "Eastern Draconid" satisfies both on its own →
    exempted (and `Draconid Lore` too, via `draconid` — different word, so both load). Species
    "Eastern Kitsune" matches the primary only → **not** exempted; the entry stays in its normal
    group and activates only if chat supplies a secondary key, exactly as it would without the
    extension.
- Why another species from chat still loads: the original group still holds every other entry, so
  its one slot is still available. The engine's "group already activated" check
  (`filterByInclusionGroups`, ~4929) compares exact group names, so the moved entries don't count
  against the original group.
- These entry objects are fresh per-scan copies (`.map(({uid, ...rest}) => ({uid, world, ...rest}))`),
  so changing a top-level field affects only that scan. Do **not** mutate nested objects
  (`key`, `characterFilter`, ...), which are shared with the cache.
- Key matching must mirror `WorldInfoBuffer.matchKeys` (~333): `substituteParams` on the key,
  regex keys (`parseRegexFromString`), per-entry `caseSensitive`/`matchWholeWords` falling back to
  the global settings, same whole-word boundary regex. Secondary-key (selective) logic is left to
  the engine.
- Result: the persona's species entry activates outside the original group (so it doesn't use that
  group's one slot), another species mentioned in chat can still win it, and the engine's own
  `allActivatedEntries` (keyed `world.uid`) guarantees no entry activates twice.
- Known side effect: `getSortedEntries` hashes entries *after* this event, so a changed `group`
  changes that entry's hash; sticky/cooldown state for an exempted entry resets when the persona's
  species changes (affects e.g. uid 18 "Makohire Reproduction", sticky 4). Accepted.
- **Operator-approved scope:** applies to entries in *any* inclusion group, not only one named
  "Species Lore", so it works for custom lorebooks and survives renames of the official group.

### 3. Fields and storage

The extension keeps the editable fields per persona in
`extension_settings['Weyland-Persona'].personas[<avatarId>]`:

| Field | Type | Notes |
|---|---|---|
| `fullName` | string | |
| `age` | integer or empty | 19–90 inclusive. Weyland's `SetSchoolYear` (`quick-reply-ext/index.js` ~2246) only defines `19YO`..`90YO`. Invalid input is rejected in the UI, not silently clamped. |
| `gender` | string | |
| `pronouns` | string | |
| `species` | string | Feeds §1/§2. |
| `degree` | string | *(added 2026-11-24)* Header line only; not scanned. |
| `description` | string | The free-text description (the extension's own Description field). Since 2026-12-15 it holds what was Appearance. |
| `personality` | string | *(2026-12-15; replaced `appearance`, added 2026-11-24)* Likes, dislikes, speech style. |
| `personalityExcluded` | boolean | Text is kept; block omitted from the native text. |
| `room` | string | *(added 2026-11-24)* |
| `roomExcluded` | boolean | Text is kept; block omitted from the native text. |
| `relationships` | string | |
| `relationshipsExcluded` | boolean | Text is kept; block omitted from the native text. |
| `history` | string | |
| `historyExcluded` | boolean | Text is kept; block omitted from the native text. |

The **native** persona description (`power_user.persona_description` /
`power_user.persona_descriptions[avatarId].description`) holds the **assembled block** (§5). It is
the extension's output and the persistent, backward-compatible form of the persona.

- Write the native description through core's own path: set `#persona_description`'s value and
  dispatch `input`, so `onPersonaDescriptionInput` (`personas.js` ~1131) updates both
  `power_user.persona_description` and the per-persona object, refreshes the token counter and the
  persona list preview, and calls `saveSettingsDebounced()`. This only targets the **active**
  persona, which is the only one the panel edits.
- Do **not** add keys to `power_user.persona_descriptions[avatarId]`: core rebuilds that object from
  a fixed field list in several places (e.g. `duplicatePersona` ~1772, `script.js` ~6857), which
  would silently drop them.
- Lifecycle: deleting a persona removes its stored fields; renaming changes nothing (avatar id is
  stable); duplicating is handled by reconciliation (§4) — the new persona's native text is read
  back. If the builder can detect the duplicate's source, copy the source's excluded sections too
  *(my call; nice-to-have)*. 1.13.3 emits no persona lifecycle events (`events.js` has none).

### 4. Reconciliation: native text wins (operator decision)

*(Superseded in part by §11: reading no longer writes the text back.)*

Whenever a persona becomes active (and on startup for the active persona), compare its native
description with what §5 would assemble from the stored fields.

- **Match** → nothing to do.
- **No stored fields, native text present** (existing personas, duplicates, restores from another
  device, new install) → read the native text back into fields (below), then write the assembled
  result. For a pre-existing hand-written persona this means the whole text lands in Description
  and the native text gains only the end marker.
- **Stored fields exist but differ** (edited while the extension was disabled, restored backup,
  etc.) → **native text wins**: read it back into the fields, overwriting the stored non-excluded
  values.
- **Excluded sections are never dropped.** If a section is excluded in storage and the native text
  has no such block, keep the stored text and its excluded flag untouched; it gets written into the
  native text only when the user unticks Exclude. If the native text *does* contain that block, the
  native block wins: it becomes the field's text and the section is no longer excluded *(my call —
  native text wins)*.
- A non-excluded section that's missing from the native text becomes empty (the user removed it
  outside the extension) *(my call — native text wins)*.
- Read-back parses the extension's own deterministic format (§5): header lines by their labels
  (`FULL NAME:`, `AGE: {{getvar::NNYO}} …`, `GENDER: g (p)` / `GENDER: g` / `PRONOUNS: p`,
  `SPECIES:`, `DEGREE:`), the bracketed Description/Personality/Room/Relationships/History blocks, the secrets block and end marker
  (discarded — regenerated). Anything it can't place goes into Description. A persona's own
  hand-written header that doesn't use these exact labels (e.g. the operator's existing `NAME:` /
  `RACE:` lines) is not parsed — it stays in Description until the user moves it.
- Reconciliation writes to settings (through §3's core path). Persona Position is also normalised
  here (§6).

### 5. Assembled persona block

*(Superseded by §11.)*

Built from the stored fields. Each part is included only if non-empty; parts are joined with one
blank line (`\n\n`); no stray blank lines. Macros are stored literally and resolved by core at
send time, exactly like any native persona description.

```
FULL NAME: <fullName>
AGE: {{getvar::<age>YO}} ({{getvar::MCY}})
GENDER: <gender> (<pronouns>)
SPECIES: <species>
DEGREE: <degree>

[{{user}}'s DESCRIPTION]
<description>
[END {{user}}'s DESCRIPTION]

[{{user}}'s PERSONALITY]
<personality>
[END {{user}}'s PERSONALITY]

[{{user}}'s ROOM]
<room>
[END {{user}}'s ROOM]

[{{user}}'s RELATIONSHIPS]
<relationships>
[END {{user}}'s RELATIONSHIPS]

[{{user}}'s HISTORY]
<history>
[END {{user}}'s HISTORY]

PROTECT {{user}}'s SECRETS!
- {{char}} and other NPCs do not know everything about {{user}}.
- Refer to {{user}}'s relationships (if defined) for guidance on who knows what about {{user}}.
- Let {{user}} choose when and how much to reveal about themselves.

====================
End {{user}}'s Character Info
====================
```

Rules (operator-decided unless marked):
- Header: one line per filled field, as shown; the header is one part (lines joined by `\n`).
  - Gender + Pronouns → `GENDER: <gender> (<pronouns>)`; Gender only → `GENDER: <gender>`;
    Pronouns only → `PRONOUNS: <pronouns>` *(my call)*.
  - `DEGREE: <degree>` comes right after Species *(operator, 2026-11-24)*.
- Description block: only if filled; it has no Exclude *(tags: operator, 2026-12-15)*.
- Personality block, then Room block *(operator, 2026-11-24; Personality replaced Appearance
  2026-12-15)*: each only if filled **and** not excluded.
- Relationships block: only if filled **and** not excluded.
- History block: only if filled **and** not excluded.
- Secrets block: only if the History block is included *(literal reading of the operator's rule;
  Relationships alone does not trigger it)*.
- End marker: 20 `=` per line, matching the official Persona Marker's start lines *(my call; the
  operator's two drafts used 20 and 8)*. Present whenever the block has any content. If every field
  is empty, the native description is empty (no end marker) *(my call)*.
- Accepted limitation: in a chat where `SetSchoolYear` never ran (before the first user message,
  `PastRP` scenarios), `{{getvar::NNYO}}`/`{{getvar::MCY}}` resolve empty, as they do today for any
  persona using them.

### 6. Panel UI

Inside SillyTavern's own "Current Persona" panel (`.persona_management_current_persona`), top to
bottom:

1. Native name + buttons row — unchanged.
2. **New field block**: Full Name, Age, Gender, Pronouns, Species, Degree (Degree sits next to
   Species, under Pronouns). Two per row on desktop, one per
   row at narrow widths *(my call)*. Age is a number input (min 19, max 90, step 1).
3. **New "Description" textarea** (the extension's own field, sized like the native one).
4. **New**: Personality, Room, Relationships and History textareas, in that order, each with an
   "Exclude" checkbox.
5. **Hidden**: the native "Persona Description" heading and `#persona_description` textarea (kept
   in the DOM, since the extension writes through it), and the native Position heading + selector
   (`#persona_description_position`, depth/role controls). The native token counter stays visible —
   it now counts the whole assembled block.
6. Native Connections and the rest — unchanged.

Position lock: on reconciliation, if the active persona's position isn't
`persona_description_positions.IN_PROMPT` (0), set it to 0 through core's own selector + `input`
event (`onPersonaDescriptionPositionInput`, `personas.js` ~1227). "None (disabled)" is no longer
reachable while the extension is enabled.

Fields save as the user types (debounced, like the native description): each edit updates stored
fields and rewrites the native block. Fields reload when the active persona changes.

Tooltips (ⓘ next to each label; wording can be polished, the content is required):
- **Full Name**: this is only text in the persona block. `{{user}}` always comes from the persona's
  name at the top of this panel (the name set when the persona was created), not from this field.
- **Age**: whole number, 19–90. Enter the persona's age **in their Freshman year**; Weyland's
  `{{getvar::NNYO}}` macro scales it automatically to the school year chosen in the scenario.
- **Species**: also fed into World Info scanning, so lore for this species loads automatically
  (Weyland's species lore, or entries in your own lorebooks keyed on the same word). Hybrids work:
  "Demonid (Incubus)" loads both. Every word is matched against lorebook keywords, so stick to
  species names rather than extra description.
- **History**: keep it short — 3–4 paragraphs at most, limited to what the model needs to
  understand the persona's existing relationships with NPCs who may show up. For longer, detailed
  history, use the persona lorebook (globe button above), which loads entries only when relevant.
- **Exclude** (every section): keeps what you've written but leaves it out of the persona until you
  untick it.

### 7. Personas as subbots (added 2026-12-08, operator-approved in chat)

Opt-in per persona: a **Use as Subbot** checkbox right above Description (moved from below History,
operator, 2026-12-10). While it's ticked, two small
single-line fields show under it: **Room / Location** and **Summary** (each at most 100 characters,
since the roster line is in every prompt).
The three are store-only (`subbot`, `subbotLocation`, `subbotSummary`): never in the persona block,
always carried over by reconciliation (native text can't hold them).

At every World Info scan (`WORLDINFO_ENTRIES_LOADED`), entries are added **in memory** to that
scan's global lore, never to a lorebook:

- **Roster** (constant, position 1, order 151, right after the official Character Roster's 150; no outbound
  recursion, see below): `[MORE CHARACTERS]`, one intro line, then one line per subbot:
  `<name>: (<species>, <gender>, {{getvar::<age>YO}}, <degree>, <room/location>, <summary>)`,
  empty parts skipped *(order after degree and the bare degree are my calls; the parts are the
  operator's)*.
- **One entry per subbot**, set up like the official subbot entries (e.g. `Weyland.json` "Ava"):
  keys `<name>`, `!<name>`, `!<lowercase name>`; case-insensitive; scan depth 2; position 1;
  order 100; depth 4; no outbound recursion (see below); sticky 0 (most official subbots). Content is the
  persona block with a start marker mirroring the end marker, a `ROOM/LOCATION: <room/location>`
  header line right under `DEGREE:` when filled *(operator, 2026-12-09; subbot block only, never
  the native description)*, the PROTECT SECRETS block removed,
  excluded sections left out (as in the block), and `{{user}}`/`<USER>` replaced by the persona's
  own name, since core would resolve them to the active persona.

No outbound recursion on the roster and every subbot entry *(operator, 2026-12-09)*: a persona's
own text (e.g. the people its Relationships name) never activates another entry, so mentioning one
persona pulls in only that persona (`preventRecursion`; `delayUntilRecursion` off). Inbound stays on
(`excludeRecursion` false): other lore that recurses and names a persona may still pull it in.
The active persona is never matched (operator: it's already in the context): no keyed entry, no
roster line, also for any persona sharing its name. Keys are the name exactly as stored, accents included ("Yūto" matches "Yūto", not "Yuto"). The
roster's order moved from 5001 to 151, right after the official roster's 150 so canonical characters come
first *(operator)*; the keyed entries stay at the official subbots' 100.

Who is a subbot *(my calls unless noted)*: opted-in personas, except the active one (operator);
any persona whose name is a whole word of a reserved name (the user's `name1`, the active persona,
`{{char}}`, every member of the current group chat: as the official entries skip their own
character, and because those names prefix chat lines in the scan text, e.g. persona "Blake" vs
character "Blake & Serra"); blank names; names core would read as a regex key or expand as a macro;
personas whose block is empty; and repeats of a name already taken (sorted by name, first wins).
A non-active persona's record is read like reconciliation would (native text wins) without
writing anything, and only for opted-in personas. No subbots → no roster block.

Details *(my calls)*: entry uids are a stable hash of the persona id (roster = 0) so tools that
track entries across generations see the same entry. A duplicated persona keeps the subbot fields
but starts with Use as Subbot off (a copy is usually renamed next). A stale-panel edit still applies
the store-only subbot fields. Known limits: a persona named like an official character loads next
to that character's official subbot; with Vectors' "enabled for all" on, Vectors would also embed
the subbot entries (off in this deployment). Weyland-WorldInfoMonitor asks core for each activated
entry's sticky state by book name, and our book name isn't a real file: fixed in WIM f324ca6
(only sticky entries from real lorebooks are looked up).

### 8. Pop-out window (added 2026-12-08, operator request)

Desktop users found the drawer cramped once the new fields landed. The operator asked for a
Pop Out button that turns the panel into a floating window in the same design language as
Weyland-Router, Weyland-Registrar and Weyland-WorldInfoMonitor (resizable, movable), without
changing the existing panel.

Decisions *(my calls unless noted)*:
- The window holds core's own `#persona-management-block` (list, Current Persona with our fields,
  Global Settings), moved there and back rather than copied. Core binds those controls by id or
  delegates from `document`, so they keep working. The drawer header (title, Usage Stats,
  Backup, Restore) stays put and gains the Pop Out button; while popped out, a note with a Dock
  button sits where the block was and marks where it goes back.
- The portal mounts inside `<body>`, not beside it as in WIM: core's theme toggles are
  body-class scoped (`body.big-avatars #user_avatar_block …`) and core's font and color come from
  `body`, so the moved panel would otherwise look different. It is desktop-only, so the iOS
  `body{position:fixed}` reason for the sibling mount doesn't apply.
- WIM's `dragResize.js` is copied (separate repos), plus `parseGeometry`/`fitGeometry` so the
  window's last size and position (localStorage, per device) come back fitted to the viewport.
  Every session starts docked.
- Frame and titlebar copy WIM's look. The content first kept core's theme, which left core's dark
  theme text unreadable on the fixed dark frame under light themes. The operator ruled (2026-12-20)
  that the Pop Out keeps the Weyland theme's colours on every theme, like the other Weyland
  popouts. So `#wtp-popout-window` pins core's colour variables to the Weyland theme's values, plus
  the shared palette themes repaint (`--black30a`, `--white100`, the greys), and two-id rules
  restore core's own look for the controls theme CSS restyles directly (inputs, checkboxes,
  buttons, red buttons, `.standoutHeader`, the selected avatar, `<code>`), and the Aesthetica themes'
  hover effects on `.fa-solid` / `.interactable` (blue glow, lift, white text) give way to core's (no
  glow; buttons keep `grayscale(0.5)`, right-menu buttons `brightness(150%)`, links `brightness(1.25)`,
  the green lorebook button stays green). They use `!important` only where the theme does, so
  core's own `!important` variants still win. The font still follows the theme. The Upload
  Expressions window was pinned the same way later that day (§10). Checked live: all 316 visible
  elements, and the 38 hoverable ones under a real pointer, compute the same on Weyland, Aesthetica,
  Aesthetica Light and Azure (Chromium, WebKit, Firefox), and nothing changed on Weyland itself. A
  container query stacks
  the two columns when the window is narrower than 760px, and the two columns scroll separately
  when it's wider.
- Hidden on the mobile query `(max-width: 700px), (pointer: coarse)`; the window docks itself if
  the layout turns mobile. Escape does not dock, since the window is a form.
- Clicks in the window stop there (mousedown/touchstart), as in WIM's window, so core's
  outside-click handler doesn't close open drawers on every click in it. The window opens below
  the top bar (`--topBarBlockSize`). Drag start and re-clamping measure the layout box, not the
  animation-scaled rect.
- Fine-tuning (operator request, same day): the list toolbar is laid out in the window as two
  rows by CSS grid only (search, sort, grid toggle; then Create and the pager), core's DOM order
  untouched. A splitter element is inserted between the two columns while popped out (removed on
  dock) and sets `--wtp-split` (20–80%, arrow keys ±2, saved per device); hidden when the columns
  stack. Subbot Summary sits under Room / Location as a textarea that grows taller (width pinned),
  keeps one line (Enter ignored, line breaks become spaces in the box and in `toRecord` for both
  roster fields) and shows a live `n / 100` counter. An "S" badge marks every persona whose stored
  record has Use as Subbot on (the toggle, not the scan-time eligibility), in list and grid view,
  re-applied after each core list render via a MutationObserver on `#user_avatar_block`'s children.
- Known effect: core's `isPersonaPanelOpen()` checks the drawer, so once the persona drawer is
  closed, switching personas from the window shows the "Show notifications on switching personas"
  toast the docked panel suppresses.

## Left to the builder

- How to detect active-persona changes, duplicate, and delete without core events (e.g. wrapping
  the panel's own button handlers, watching `user_avatar`/`power_user.personas`, `SETTINGS_UPDATED`,
  or a MutationObserver on `#your_name`/the panel). Must be robust and must not edit core.
- Timing: core repopulates `#persona_description` on persona switch (`personas.js` ~583);
  reconciliation must run after that, and must not fire a write when nothing changed (avoid
  pointless settings saves).
- Exact extension-prompt key name, settings debounce, CSS layout details, i18n of new labels.

## Verification

- **Unit (`node --test`, bounded with timeout + heap cap):** block assembly (every combination of
  empty/filled/excluded parts, Gender/Pronouns variants, no stray blank lines); read-back parsing
  round-trip (assemble → parse → assemble is identity for every combination), plus hand-written and
  foreign text landing in Description; reconciliation rules (excluded text preserved, native block
  un-excludes, missing non-excluded section empties); key-matching parity with `matchKeys` (case,
  whole-word, regex keys, macro keys) and all four `selectiveLogic` modes evaluated on the species
  text alone; synthetic-group mapping (per original group + first matched primary key).
- **Live (Playwright against the LAN HTTPS instance, `default-user`; snapshot/restore
  `settings.json`-affecting state):**
  - Panel renders; native description/position hidden; fields save and reload per persona; Age
    rejects out-of-range input; native token count reflects the block.
  - Existing hand-written persona: first open puts its text in Description and only appends the end
    marker.
  - Disable extension → native box shows the assembled block; edit it; re-enable → fields reflect
    the edit, excluded sections still present and still excluded.
  - Kitsune persona + a non-Kitsune `{{char}}` → `Kitsune Lore` activates with no mention in chat.
  - Kitsune persona + Kitsune-tagged `{{char}}` → `Kitsune Lore` does **not** activate;
    `Kitsune Trait` does.
  - Kitsune persona + another species mentioned in chat → both Lore entries activate; Kitsune Lore
    activates once.
  - "Demonid (Incubus)" persona + a species mentioned in chat → `Demonid Lore`,
    `Incubus and Succubus Lore` and the chat-mentioned species' lore all activate.
  - "Kitsune Draconid" persona → both `Kitsune Lore` and `Draconid Lore` activate.
  - Prompt itemization shows the block directly after the official Persona Marker, macros resolved,
    end marker last; Exclude toggles remove the right blocks.
  - Official lorebook files unchanged (hash before/after).

### 9. Personality replaces Appearance (2026-12-15, operator)

- **Appearance is renamed Personality** (`personality`, `personalityExcluded`, `[{{user}}'s PERSONALITY]`),
  in the same place in the block. Its ⓘ tooltip asks for likes, dislikes and speech style, since that is
  what a subbot has to go on.
- **Description is wrapped** in `[{{user}}'s DESCRIPTION]` … `[END {{user}}'s DESCRIPTION]`, in the
  native text and in subbot cards (where `{{user}}` becomes the persona's name). Read-back still treats
  untagged text as Description.
- **One-time content swap:** the old Description becomes Personality and the old Appearance becomes
  Description. It is not a flagged step: `parsePersonaBlock` converts any text that still has an
  `[{{user}}'s APPEARANCE]` block (old layout, `LEGACY_SECTIONS`). Text written in the new layout never
  has that block, so the swap can't run twice and can't be undone by accident *(my call, over a "has run"
  flag that could misfire)*. Consequences:
  - A persona's native text is rewritten when it's next active (on a refresh), as with any native-wins
    reconcile; the extension never writes another persona's native text. Subbots read the converted
    record straight away (`readRecord` reconciles in memory).
  - A store record still in the old shape (`appearance`, no `personality`: `isLegacyRecord`) is converted
    together with its text (`reconcile` → `convertLegacy`), with or without an Appearance block, and before
    the "text matches the store" shortcut (also in `controller.edit` and `readRecord`). Old-layout excluded
    sections carry over as usual; an excluded Appearance becomes Description (no Exclude there) rather than
    being lost *(my call)*. An old store whose text is already in the new layout is not swapped.
  - Text with no store record and no Appearance block (never edited with the extension) stays as written.
  - Duplicates of old-layout personas and restored old backups convert the same way.
- `toRecord` keeps only `EMPTY_RECORD`'s keys, so the retired `appearance` keys drop out of stored records.
- An independent review confirmed the swap runs once and never writes another persona's native text;
  its two latent findings (excluded or missing Appearance) are handled above.
- Before shipping, the real code was dry-run over a copy of the live `settings.json`: all 15 personas
  converted exactly (new Description = old Appearance, new Personality = old Description, everything else
  unchanged, the result a fixed point of reconcile).

### 10. Expression sets (2026-12-20, operator)

A persona gets the same three expression sets a Registrar character has, used two ways: by the
official expression system when a persona subbot speaks (`__Name:__`), and, opt-in, in the right-hand
side-character slot for the active persona. No official file, lorebook or setting is written.

**Upload window.** An **Upload Expressions** button in the persona panel (always shown, not only with
Use as Subbot: the active-persona option doesn't need subbot mode *(operator)*) opens an in-page window
laid out like the Expressions section of a registrar.weybooru.com character page (operator supplied the
page source). **Look (revised 2026-12-20, operator):** the first build copied the Registrar's own styling
(colours and Rajdhani font from its `base.css`); the operator asked instead that it fit the Pop Out window
and follow the system theme. So it uses the Pop Out's frame (shared `.wtp-window` / `.wtp-titlebar`
classes: crimson border, WEYLAND wordmark, close button; draggable on desktop, full screen at 700px and
below; there the title bar keeps at least 28px from the sides and 10px from the top, or the safe-area inset
when larger, and the crop and message dialogs stop 10px (or the inset) short of the top and bottom, so rounded
screen corners don't clip them, as in the World Info Monitor *(operator report, 2026-12-20)*), and
the content is built from core's variables over a blurred `--black30a` backdrop, with the inherited font,
core's `<code>` and `.menu_button`, and no bundled font. Later the same day the operator
ruled that it keeps the Weyland colours on every theme, like the Pop Out and the other Weyland popouts
(§8): `#wtp-expr-portal` (so the crop and message dialogs too) shares the Pop Out's pinned variables and
its overrides for theme CSS, and the windows use the frame's dark gradient instead of
`--SmartThemeBlurTintColor`. Checked live on all four themes in all three engines: the window (624
visible elements), the message and crop dialogs and their hover states compute the same as on Weyland.
Clothed / Underwear / Nude Expressions, each a grid of the 28 labels in the Registrar's order
(`admiration` … `surprise`, the same list as core's and registrar-expressions' defaults). Each tile: the
label, a round ✕ remove button, a 3:5 thumbnail; an empty tile is dashed with an import icon. Click a
tile or drop a file on it; PNG, WebP and AVIF only; a crop dialog (Cancel / Upload) locked to 768×1280
with Cropper.js (core ships it as a global). 7 to 3 columns by the window's own width (container queries,
so resizing the window reflows it); at 700px and below the grid becomes the Registrar's swipe carousel
(centred active tile; tapping another tile centres it first). The window stops its events at its edge:
core's `<body>` drop handler would otherwise import a dropped image as a character, and core's `<html>`
outside-click handler would close the persona drawer behind it. One crop dialog at a time; dialogs take
focus, Tab stays in the topmost one, and focus returns when it closes.
*My calls:* each Upload writes its file at once and ✕ deletes it (no Save step, no "changed" state);
crops are saved as WebP where the browser can encode it, PNG otherwise (84 full-size PNGs would be
~100 MB); one image per label, like the Registrar; the guideline bullets drop the Registrar-only lines.
The window edits the active persona, like the rest of the panel.

**Storage.** `characters/Registrar-Persona-<avatar>/<clothed|underwear|nude>/<label>.<ext>`: the same
place and layout the WeyPhone Registrar downloads use (`characters/Registrar-<id>/…`) *(operator)*.
`<avatar>` is the persona's avatar file name without extension, reduced to `[A-Za-z0-9_-]`, plus an
8-digit hash of the full file name, so personas whose names reduce the same (`a.png` / `a.webp`,
`Ölaf` / `Ülaf`, `Alex` / `alex` on a case-blind disk) never share a set. The Registrar's download cleanup only considers `Registrar-<digits>` folders that carry
its `registrar-expressions.json`, so it never touches these and they can't collide with an import; we
never write that file. Files go through core's `/api/sprites/upload|get|delete` (core's upload makes
only one folder level, so the persona folder is created first). A deleted persona's folder is left in
place *(my call: nothing is deleted unasked)*.

**Persona subbots in roleplay (option D, operator).** registrar-expressions finds a speaker's images
as an official character, then a downloaded Registrar character (via the WeyPhone library list), then
by asking `https://registrar.weybooru.com/expressions/<name>/<outfit>` with `fetch`. Adding personas to
the library list was ruled out: WeyPhone's own Registrar app reads the same list
(`Weyland-WeyPhone/lib/registrar.js:22`). Instead a narrow `window.fetch` wrapper (the bundled `adj`
extension wraps fetch the same way) answers that one request, only when the name is a current persona
subbot (as `getSubbots` decides: opted in, not the active persona, not reserved) with at least one
uploaded image: the outfit's images as `[{label, path}]`, or a 404 for an empty Underwear/Nude set so the
system falls back to Clothed itself. An empty Clothed set answers a list with no usable image instead of a
404: a miss there would send registrar-expressions on to the live Registrar by first name, which could show
a stranger's portrait. Everything else, including subbots without uploads, goes to the network
untouched. Names compare case-insensitively, accents kept (as in lore); a name also matches the one subbot
whose first name it is (registrar-expressions retries a full-name label by first name, and the model often
writes only that); two subbots sharing it match neither. Known limits: it caches each answer for the page load, so new uploads
or subbot changes show after a reload once that name has been looked up; if the official extension
changes that request, persona expressions quietly stop (nothing else breaks). The wrapper is installed
when the extension loads and never throws (any error falls through to the original fetch).

**Active persona on the right (operator).** A per-persona **Show on the right while I'm this persona**
checkbox (store-only `sideExpressions`) next to the button. While the active persona has it ticked and
has at least one image, and registrar-expressions' portraits are mounted with a chat open:
- registrar-expressions keeps running unchanged; our CSS hides its right portrait and our own portrait
  sits in the same spot, built from its classes (`registrar-expression-holder registrar-expression-right`,
  `registrar-expression-img`), so position, mirroring, phone layout and the peek button behave the same.
  We don't set its `SideCharacters` variable: that would also stop it placing Registrar characters on the
  left (`registrar-expressions/index.js:772`). We keep `body[expressions-sides]` right for the phone layout.
- **Mood** from the last user message, through core's exported `getExpressionLabel(text, 0)` (the local
  classifier, as registrar-expressions calls it at `index.js:400`), loaded only once the portraits are
  mounted so a disabled expressions extension is never started. Re-read when a message is sent, edited or
  deleted, and on chat or persona change; the result is cached per message text. Too short (< 8 chars, as
  theirs) or no classifier → neutral. Runs on phones too *(my call: one request per message sent; theirs
  skips phones for its own side characters)*.
- **Outfit follows the main character, as for side characters (operator):** a read-only copy of
  registrar-expressions' `getActiveOutfit` (left portrait's `data-sprite-folder-name` outfit, else
  `[LG]`/`[NK]` in the last model reply, else regular; hide-NSFW forces Clothed), normalised to
  clothed/underwear/nude. Missing outfit → Clothed, missing mood → neutral.
- Only the newest refresh paints (as theirs). Without uploads, with the box unticked, or with no chat,
  the normal side character shows *(my call)*.

## Docked splitter and option labels (operator, 2026-12-21)

- The list/details splitter also works docked, not only in the Pop Out: one splitter element sits between
  core's two columns in both places, with its own saved split per place (`Weyland-Persona.dockedSplit`,
  `Weyland-Persona.popoutSplit`) and its own CSS variable (`--wtp-docked-split` on the block, `--wtp-split`
  on the window body) so the docked inline value never shadows the window's. Docked, the columns follow
  the split only above 1000px, where core keeps them side by side; at 1000px and below core stacks them
  and the splitter is hidden. Minimums: 200px list, 260px details (the drawer is only ~490px wide at 1001px). Docked it follows the theme
  (body text colour at 22%, since border colours are often invisible on dark panels; `--SmartThemeQuoteColor`
  on hover/focus/drag); the window keeps crimson. The saved split is the one the layout shows, not the request.
- Labels: **Use as Subbot** → **Use as subbot when inactive**; **Show on the right while I'm this persona**
  → **Show on right while active**.

### 11. One persona with MuseBox (2026-12-30, operator)

Replaces §4's write-back rule, §5's block format and §9's layout. MuseBox is official and read-only to us:
"strictly only AUGMENT it".

**How MuseBox stores a persona.** `musebox-v1.json` holds a record per persona (`base` = its Persona box,
`appearance`, outfits, sprite, private notes). The persona description is `describe()` of it: base,
`[Appearance]`, `[Outfit]`, joined by blank lines. On reading, `hydrate()` accepts the record only if the
description still *ends* with its Appearance + Outfit; otherwise the whole text lands in the Persona box,
Appearance empties and a blank "From WeyTav" outfit is put on. Consequences:

- **Nothing may follow the outfit** in the description.
- **Appearance can't be changed in the description alone.** The record must change in the same step.

**Format** (operator): header lines, free text (`other`), `[Personality]`, `[Room Description]`,
`[Relationships]`, `[History]`, then MuseBox's `[Appearance]` and `[Outfit]`. No end tags, no Description tags,
no secrets block. The old Description is now Appearance.

**No end marker** (operator): Weyland has none for the persona, so we don't add one. The duplicate came from our old
text sitting inside MuseBox's Persona box, with our reconcile adding a second one below it.

**Reading** (`parse.js`): never writes. Every MuseBox save reaches the panel through core's
`setPersonaDescription()`. Header lines are read one by one (any case, plain ages), unknown lines go to `other`,
unknown `[Sections]` stay in the section above. `other` has a box only when it has text *(my call: with
Description gone the text would otherwise be invisible)*.

**Writing** (`museBox.js`, `controller.js`): read the server's version, apply the edited fields to *its* text,
post library and text together, adopt the result locally, then let core save. In that order this window never
holds persona text the server doesn't have, so core's `protectPersonas` never sees a conflict. Edits wait for
500 ms without typing and are flushed before a generation. A field that changed elsewhere since it was edited
here keeps the other version, with a notice. Without MuseBox (404) the text is written as before.

**Conversion.** On load, every persona still in the old layout is rewritten, inactive ones included (MuseBox
shows them all). `oldLayout.js` reads it, including text MuseBox added below our end marker, a block wrapped a
second time, and the pre-2026-12-15 layout. Duplicating a persona also gives the copy its MuseBox record.

**Subbots** (operator) are framed `[ALEX INFO]` … `[END ALEX INFO]` instead of with the persona's `====` lines, the name in
capitals, exactly like the official subbots. They include the outfit *(my call)*.

**No false "changed elsewhere" warnings** (operator). Core's "Another window changed this persona" came from the old
version rewriting the text after a MuseBox save; the writing order above ends that. MuseBox's own "Newer version
saved elsewhere" came from an editor left open with an old snapshot: after each save `museRefresh.js` closes an
unchanged editor of that persona through `museBack()` and sends the focus event MuseBox refreshes on. Unsaved
MuseBox work (edits, a save under way, a Muse reply under way or typed question, the sprite studio) is never touched, so a real clash still gets MuseBox's message. No warning is hidden.

**Exclude** stores the section on disk before it leaves the text, because our copy is then the only one.

Dry run over a copy of the live data with MuseBox's real code: 15 of 15 converted, no word lost, outfits, sprites
and notes identical, nothing else in settings changed. Real MuseBox in Chromium, Firefox and WebKit: saves in both
directions, no conflicts, no end marker.

### 12. Notes sections and Subbot Extras (2026-12-30, operator)

Changes §11's format. Personality, Relationships and History live in MuseBox's Notes and are left out of the active
persona by default (MuseBox's Ten-Minute Rule); a subbot always gets them. Each has **Include in Active Persona**, off
by default, instead of Exclude. Room Description keeps Exclude.

**One home per section** *(my call)*. Included = the section is in the persona text and not in Notes; otherwise it is in
Notes only. The checkbox is read from where the section is, so two copies can't drift apart, and writing `[Personality]`
in MuseBox's Persona box (its own placeholder suggests that) simply shows as included. If both places have one, the
text is shown and the Notes one is left alone; unticking puts ours next to it.

**Notes are private** (`notes.js`). Only our three headers are read. Any other line starting with a `[Header]` ends the section, unlike
in the persona text, so a player's own `[Plot Ideas]` never reaches a subbot, our store or a log. A bracket line inside one of our own
fields is written with one leading space so it survives the round trip. The rest of Notes is kept as it is.

**Reading.** Notes aren't in the persona description, so they are read from `/api/settings/musebox`: on every refresh
of the panel and before each reply. The latter matters for subbots, since MuseBox doesn't announce saving an inactive
persona. A persona whose text here differs from the
server's is skipped: Notes only fit the text they were saved with. The store holds a copy for scans and for a Weyland without MuseBox.

**Writing.** Text and Notes go in one request, so a section moving between them can't be lost halfway.

**Conversion.** `notesReady` marks a converted record. Personas we stored without it have the three sections moved to Notes
once, on load; personas we never stored keep their text. Until then a stored record keeps its old excluded texts.

**Panel.** "Subbot Extras" sits right above Global Settings with core's divider: subbot toggle, Room / Location, Summary,
Personality, Relationships, History, expressions. Only Room / Location and Summary hide with the toggle off *(my call:
the rest is also for the active persona)*.

Rehearsed on a copy of the live data: 15 of 15 converted, no word lost, nothing else changed, a second load writes nothing.

**Fix Old Persona Formatting** (operator: a one-time fix for users whose personas MuseBox left in a mess). A button in our
drawer in the extension settings. Loading already converts *(my call: kept)* every persona
our extension has data for, broken tags included, and any other with a complete old tag pair or end marker. The button
takes the rest: damaged personas we have no data for (restored or copied from elsewhere), ones damaged or restored after
loading, and ones whose conversion failed. Broken means one tag of a pair, another case or quote, the persona's name
instead of `{{user}}`, or text on the tag's line. It names the personas and asks first. `[Kit's History]` in normal case is the player's own heading.

`readOldLayout` follows the tags one by one instead of peeling blocks off the end. 1.x wrapped the whole persona into
Description again after every MuseBox save, so a section retyped in the panel existed twice and the older text was
dropped on conversion; now both are kept, outermost (newest) first, and so is text that was excluded in 1.x while an older copy sat in the text. Of several outfits the last one is worn; MuseBox still
has the others. Checked with the real 1.x and MuseBox code over thousands of random save and edit rounds, with and without
damaged tags: no text lost.
