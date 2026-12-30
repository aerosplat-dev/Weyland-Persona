# Weyland-Persona

Structured personas for Weyland Tavern, and World Info that knows the persona's species.

Open **Persona Management**. The **Current Persona** panel now has fields instead of one free-text
box: **Full Name**, **Age**, **Gender**, **Pronouns**, **Species**, **Degree**, then **Room** (with an
**Exclude** checkbox) and **Appearance**. Further down, **Subbot Extras** holds **Use as subbot when
inactive**, **Personality**, **Relationships**, **History** and the persona's expressions. Hover the ⓘ icons for guidance. The native Persona Description box and the Position selector are hidden; the
token counter stays and counts the whole persona. On a wide screen, drag the line between the
persona list and Current Persona (or focus it and use the arrow keys) to change how the width is
shared; the split is remembered on this device.

## How it works

**The same persona as MuseBox.** The fields and MuseBox show one and the same persona, so you can edit it
in either place:

- **Appearance** is MuseBox's Appearance box.
- **Personality**, **Relationships** and **History** are kept in the persona's Notes in MuseBox, as `[Personality]`,
  `[Relationships]` and `[History]` sections.
- The other fields are MuseBox's Persona box, written as header lines (`SPECIES: Elf`) and a
  `[Room Description]` section. Edit all of it there freely: press Save and the fields follow.
- Text that fits no field, such as a line you added yourself, shows up in an extra **Other** box. A section
  with a name of your own stays inside the section above it.
- Outfits and sprites belong to MuseBox. The outfit your persona wears is sent after Appearance.

**Include in Active Persona.** MuseBox's Ten-Minute Rule says a persona should hold only what others could notice
within ten minutes of meeting them, so Personality, Relationships and History are left out while you play as the
persona. Tick **Include in Active Persona** on one to send it with every message: it then moves from Notes into the
Persona box, and back when you untick it. Subbots always get all three.

**Your other notes stay private.** Only text under those three headers is used. A `[Header]` of your own at the start
of a line, such as `[Plot Ideas]`, ends the section above it and is never shown here or sent. Notes without a header belong at the top:
anything written below `[History]` counts as History. Notes aren't in MuseBox's JSON exports or the
persona **Backup** button's file, MuseBox's Puppet doesn't read them, and Ask Muse sees them only with **+ Notes**.

**Fixing old personas.** Personas from older versions of this extension are put in the current format when the page
loads. If one still shows leftover tags such as `[{{user}}'s PERSONALITY]`, or its text ended up in the wrong field,
open **Extensions** > **Weyland Persona** and press **Fix Old Persona Formatting**. It lists the personas it would rewrite
and asks first; the others are left alone.

If the same field is changed in MuseBox or another window while you type in it here, that version is kept
and you get a notice. An open MuseBox picks up your changes by itself: if it was showing that persona, it
goes back to its persona list. Unsaved changes there are left alone; saving them after you changed the same
persona here is refused with "Newer version saved elsewhere". Copy them, then reopen MuseBox for the current text.

An excluded Room is never lost: its text stays stored until you untick Exclude. Age is stored as
`{{getvar::NNYO}}`, so it scales with the scenario's school year; only whole numbers from 19 to 90 are
accepted. The persona's Position is locked to the default slot. With the extension disabled, the persona
simply shows in the native box.

**Species in World Info scanning.** The Species field is added to every World Info scan as
scan-only text (never sent to the model), so lore keyed on that species loads as if the species had
been mentioned in chat, from the official Weyland lorebooks or your own. Hybrids such as
"Demonid (Incubus)" match each word.

**Inclusion-group exemption.** An entry that would activate on the species text alone is moved,
for that scan only, from its inclusion group into a per-species synthetic group. The persona's own
species lore then loads without using up its group's single slot, so another species mentioned in
chat can still load, and two variants keyed on the same word still compete as their group intends.
Only the per-scan entry copies are changed; lorebook files are never written.

**Personas as subbots.** Tick **Use as subbot when inactive** on a persona to make it an NPC while you play
another persona. It gets a line in an always-loaded `[MORE CHARACTERS]` roster (name, species,
gender, age, degree, plus the subbot-only Room / Location and Summary fields), and its whole persona
loads whenever its name (or `!name`) comes up in the last two messages, like Weyland's own subbots.
`{{user}}` in its text becomes its own name and Room / Location shows under Degree. The active
persona and a persona named like the current character are never subbots. Nothing is written to
a lorebook: the entries are added in memory to each scan. Summary keeps to one line of up to 100
characters, with a live counter. Personas with Use as subbot when inactive on show a red **S** on their avatar in
the persona list.

**Expressions.** **Upload Expressions** (in Subbot Extras) opens a window laid out like a
Registrar character's expression page: Clothed, Underwear and Nude sets of the same 28 expressions.
Click a tile or drop an image on it, crop it to 768 x 1280 and press **Upload**; each image is saved
straight away, and the × on a tile removes it. PNG, WebP and AVIF are accepted. Like the Pop Out, the
window keeps the Weyland colours whichever theme you use; on a computer you can drag it by its title bar
and resize it from the corner. On a phone it fills
the screen and each set becomes a swipe carousel. The count next to the button shows how many of the
84 images the persona has. Images are stored next to the downloaded Registrar sets, in the `characters`
folder, as `Registrar-Persona-` followed by the avatar file name and a short code.

- **As a subbot:** with **Use as subbot when inactive** on, Registrar Expressions shows the persona's images when
  it speaks in roleplay as `__Name:__` (the first name alone works too, unless two persona subbots
  share it), just as it does for a Registrar character. Uploads or removals
  show after a page reload once that name has already appeared.
- **On the right while you play the persona:** tick **Show on right while active** and
  the right-hand side-character portrait shows your active persona instead of a side character. The
  mood comes from your last message (read by the same classifier the expressions extension uses); the
  outfit follows the main character's portrait, like Registrar side characters. When NSFW is hidden,
  only Clothed images are used. A missing expression falls back to Neutral, and a missing outfit to
  Clothed.

**Pop Out (desktop).** The **Pop Out** button in the Persona Management header moves the whole
panel (persona list, Current Persona fields and Global Settings) into a floating Weyland window you
can drag by its title bar and resize from the corner. Drag the line between the persona list and
the persona details (or focus it and use the arrow keys) to change how the width is shared. Close
the window, or press **Dock** in the drawer, to put the panel back. The window remembers its size,
position and its own split on this device. Like the other Weyland windows, it keeps the Weyland colours
whichever theme you use. It isn't offered on phones or touch screens.

## Tests

```sh
timeout 120 node --max-old-space-size=512 --test
```

Run from this folder. Two tests compare with the installed Weyland Tavern; from a copy elsewhere, set
`WEYLAND_ROOT` to its `SillyTavern` folder. The tests cover everything under `lib/`; `index.js` imports core modules by
absolute URL and only runs inside SillyTavern.
