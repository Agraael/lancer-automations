# Token Action HUD (TAH)

[← Back to Home](../index.md) · Token bars: [Token Display](./TOKEN_DISPLAY.md)

Custom action menu attached to the token: actions, weapons, systems, frame abilities, talents, skills, statuses, scan glossary, and an action log. Beta. On by default.

---

## Enabling and opening

<img align="right" src="../img/hud-overview.png" width="40%"/>

It's on by default, from the **Enable Token Action HUD** setting (**`tahEnabled`**, needs a reload). It attaches near the top-left of the screen, and its settings live in the **Token Action HUD** tab.

- Categories open on **hover** by default, or on click with **Open Menus** (**`tah.openMode`**).
- To move it, see [HUD position](#search-favorites-macros-and-hud-position).

<br clear="right"/>

<img src="../img/hud-settings.png" width="70%"/>

---

## The header

The bar at the top of the HUD shows:

- the **token name** ("N TOKENS" when several are selected). Click it to open the actor sheet. Names past 500 px are cut and scroll on hover.
- a **license chip** before the name: LL for pilots and their mechs, T for NPCs.
- a **combat toggle** (the swords icon) to add or remove the token from combat. In combat it turns red, joined to the chip.
- an optional **team / disposition stripe** at the end of the bar (`tah.showDisposition`). It uses Token Factions teams if installed, otherwise the disposition. Hover it to show the label.
- a **portrait** above the bar: token art, actor portrait, or none. It's set per actor type (**Mech / Pilot / NPC / Deployable Portrait**), and overridable per token in the L.A tab of the token config.

---

## Stats bar

A compact readout under the header:

- **HP**, structure, overshield, repairs, and **movement** (used/cap in combat, or speed outside it).
- **Heat**, stress, pilot bond stress, overcharge, and reaction, with burn and infection at the end.
- Heat turns amber with the Danger Zone icon from half the cap, with red stripes at the cap. HP gets the same stripes at 10% or less.

Rest on the bar to slide out a **secondary row**: armor, evasion, e-defense, tech attack, save, sensor range, and core power.

<img src="../img/hud-stats.png" width="70%"/>

---

## Combat bar

<img align="right" src="../img/hud-combat-bar.png" width="35%"/>

Appears while combat is running:

- **Activation pips**: click to spend one (start your turn), right-click to toggle availability by hand.
- An **end-turn** button. Right-click ends the turn *and* gives back one activation.
- **Action-status icons** (protocol / move / full / quick / reaction / free) you can toggle.
- Buttons to **reset actions**, **revert your last move**, and **clear movement history**. Movement itself is in [Movement](./MOVEMENT.md).

<br clear="right"/>

---

## Action menus

The left column lists categories. Opening one cascades its items out to the right. Which categories appear depends on the actor (mech / NPC / pilot / deployable).

<img src="../img/hud-menus.png" width="45%"/>

| Category | Holds |
|----------|-------|
| **Actions** | Basic quick and full actions, an **Attacks** submenu (below), plus your quick / full / reaction / protocol / free actions, **Activations** (items with the Activation type), and a Deactivate group for active items |
| **Attacks** (in Actions) | Skirmish, Barrage, Ram, Grapple, Improvised Attack (mech / NPC), Fight (pilot), End Grapple (while you hold someone), Break Free (while you're held), then a Tools group: Basic Attack, Damage, Throw Weapon, Pickup Weapon |
| **Weapons** | Equipped weapons, grouped by mount (mech) or listed flat (NPC / pilot) |
| **Tech** | Basic Tech, Scan, Lock On, Bolster, Invade |
| **Systems** | Equipped systems (mech) or system features (NPC) |
| **Frame** | Core system, traits, integrated systems, built-ins (mech). Stats, traits, class features (NPC) |
| **Pilot / Pilot Gear** | Pilot stats, talents, gear, skills |
| **Talents / Skills** | Talent ranks and skill checks |
| **Deployables** | Deploy, recall, and link buttons, plus the actor's deployables |
| **Resources** | Counter cells for resources, extra trackables, and ammo |
| **Utility** | Six submenus: **Gameplay** (full repair, structure, overheat, resurrect, recharge, reload, generate scan, Effect Manager, reinforcement, leave battlefield, hide/reveal), **Movement** (knockback, teleport, fall, revert, reset history), **Measures** (see below), **Log**, **Glossary**, and **Misc** (Vote, Downtime, Reserve, Rest, Add Extra) |
| **Statuses** | Opens the status panel (below) |
| **Macros** | Your pinned macros (`tah.macroList`), right-click a slot to edit it |

- Counters show their value with ▲ ▼ arrows.
- An action with two costs (e.g. Quick or Full) asks which one to spend.

See also: movement actions → [Movement](./MOVEMENT.md), resurrect → [Wrecks](./WRECK.md), reinforcement and scan → [Gameplay Automation](./GAMEPLAY_AUTOMATION.md).

---

## Item interaction

<img align="right" src="../img/hud-popup.png" width="45%"/>

Right-click any item for a **detail popup** with its description, tags, range / activation, and action-type icon.

- Items with v3 LCP data (from Lancer NPC Import) also show that data as chips under the matching text, like on the sheets.
- Rows with a popup show a small triangle in their corner on hover.
- Clicking a weapon in the Weapons menu doesn't attack: use the **Attack** button in its popup. With the free move key (V) on, the click rolls a plain attack.

<br clear="right"/>

<img align="right" src="../img/hud-automation-indicator.png" width="45%"/>

**Automation indicator**: a tiny triangle on the menu row, and ⚡ in the popup header, mean the item or action has automation.

<br clear="right"/>

<img align="right" src="../img/hud-extra-action-dot.png" width="45%"/>

**Extra-action dot**: an orange ● before an action's name means it was added by Add Extra or an automation, not by the system.

<br clear="right"/>

**Disable / destroy toggles** appear on items that support them (grayed when off, colored when on).

**Status badges** show an item as available, active, destroyed (striped), or locked by a status (faded). Clicking a locked item still fires it, with a warning.

---

## Status panel

<img align="right" src="../img/hud-status-panel.png" width="45%"/>

Press **Shift+Z** (or click the Statuses row) to open it. Search and toggle statuses on a grid: left-click adds or increments a stack, right-click removes one. When a status comes from several sources, a sub-manager lets you adjust each one.

The panel also has:

- the token's **bonuses** with the item or actor they come from. A trash button removes one, an eye button turns off a [v3 data bonus](./EFFECTS_AND_BONUSES.md#bonuses-from-v3-lcp-data).
- a link to the **Effect Manager** (see [Effects & Bonuses](./EFFECTS_AND_BONUSES.md)).
- a **clear-all-effects** button.
- a **Custom** group for your custom statuses (with Temporary Custom Statuses installed), a **+ New status** tile, and your Effect Manager presets.

<br clear="right"/>

---

## Log panel

The token's last ~40 action cards, newest first. Click one to expand the full card again.

<img src="../img/hud-log.png" width="70%"/>

---

## Glossary panel

The scans you've run, with portraits and names, searchable by name. Click one to open its scan journal entry. The scan tools themselves are in [Gameplay Automation](./GAMEPLAY_AUTOMATION.md).

<img src="../img/hud-glossary.png" width="70%"/>

---

## Search, favorites, macros, and HUD position

<img align="right" src="../img/hud-search.png" width="35%"/>

**Search**: press **Shift+F** (or click the search icon in the Menu band) to filter every category at once. Matches update as you type, and Enter uses the selected one, or the first.

<br clear="right"/>

<img align="right" src="../img/hud-favorites.png" width="35%"/>

**Favorites**: Ctrl+right-click an item to pick its wheel (1 to 3). The star in the Menu band gathers your favorites, and **Shift+X** opens or closes that column.

<br clear="right"/>

<img align="right" src="../vid/hud-action-wheel.gif" width="35%"/>

**Action Wheel**: press **F** on a selected token to get your favorites as a wheel around it. Click to use, right-click for details, hover for the range preview. **Tab** cycles through the wheels that have favorites.

<br clear="right"/>

**Status Wheel**: press **G** for the token's statuses and your starred ones. Click to apply, right-click to remove. The second page holds constant and v3 data bonuses: right-click removes a constant bonus, or turns a data bonus off and on.

**Wheel size**: *Wheel Radius Offset* under Opening & Layout moves the ring in or out.

<img align="right" src="../img/hud-macro-slot.png" width="45%"/>

**Macro slots**: right-click a slot in the Macros row to open its edit dialog, then drop a macro from the hotbar onto the drop zone to assign it.

<br clear="right"/>

<img align="right" src="../img/hud-lock.png" width="35%"/>

**HUD position**: the HUD starts locked. Hover the title bar to show the 🔒, click it to unlock, then drag the HUD where you want it. ↺ puts it back at the default spot. It locks again when you select another token.

<br clear="right"/>

---

## Keyboard control

With **`tah.keyboardNav`** on (default), you can drive the whole HUD from the keyboard:

| Key | Does |
|:--|:--|
| **Shift+WASD** | Moves a cursor through the menus: up/down within a column, left/right into a submenu or back out. The first press starts from the row under the mouse. |
| **Shift+1** to **Shift+9** | Jump to that row (small numbers mark them). |
| **Shift+E** | Activates the focused row (left-click). |
| **Shift+Q** | Opens its context action (right-click). |
| **Escape** | Closes the popup, then the cursor. |

The cursor clears after a spell of no input, **`tah.keyboardNavResetDelay`** sets how long it lingers. The nav keys are rebindable under **TAH: Move / Activate / Context / Row / Back Out** in Foundry's Configure Controls.

Bare W/A/S/D/Q/E nudge the selected token. Turn on **`tah.preventWasdMovement`** to block that during nav.

---

## Range previews and measures

<img align="right" src="../vid/hud-range-hover.gif" width="35%"/>

**Hover preview**: hovering a weapon or action pulses its range on the canvas (`tah.rangePreview`). The attack card can pulse the attacker's range too (`tah.rangePreviewOnAttackCard`). Works standalone, no extra module needed.

<br clear="right"/>

<img align="right" src="../vid/hud-measures.gif" width="35%"/>

**Range measures**: toggles in the Utility → Measures menu, run through the [Advanced Measure tool](./ATTACK_TARGETING.md#advanced-measure-tool).

- **Threat**, **Sensors** and **Max Reach** pin a range ring on the token. It stays until you toggle it off, even with the measure toolbar closed.
- **Custom** lets you set a size and pin it the same way.
- **Movement** turns on the toolbar's movement reach, when the Lancer ruler is on.

<br clear="right"/>

**3D Areas by Default** (`tah.areaElevationAware`): not a measure, it's the default for the area pickers (blast, cone, and the like). When on, areas become 3D volumes that clip to terrain.

---

## Narrative mode

With **`tah.narrativeMode`** on (default), the HUD still shows when no token is selected, linked to one of your pilots (pick it from the header). It shows the pilot categories: pilot, skills, resources, utility, macros, plus the world [clocks](./CLOCKS.md).

---

## Combat Carousel

<img src="../img/hud-carousel.png" width="100%"/>

Combatants as cards in team lanes at the top of the screen. Turn it on with **Enable Combat Carousel** (`combatCarousel`) in the **Combat & Movement** tab.

- Lanes use the teams from [my Token Factions fork](https://github.com/Agraael/foundryvtt-token-factions), otherwise dispositions.
- Card bars follow the canvas [visibility rules](./TOKEN_DISPLAY.md#visibility-and-defaults).
- Controls work like Carousel Combat Tracker. Double-click a card to activate it, double-click the acting card to end its turn.
- **Add Event** (GM) adds a timed entry that expires after its duration in rounds.
- Planned [reinforcements](./GAMEPLAY_AUTOMATION.md#reinforcement) get their own slots, and deployables show as chips under their owner's card.
- Clicking a card you don't own pans to that token.
- **Leave Battlefield** is in its menu, and the **DROP ON MAP** bar opens from it.

Per-player options: **Portrait Size**, **Carousel Length**, **Deck Max Overlap** (overlap before the strip scrolls) and **Deck Slide**.

---

## Notable options

| Option | What it does |
|:--|:--|
| **Token HUD buttons** | One toggle each for the buttons on Foundry's own token HUD: Status Effects, Combat State, Target State, and Revert Last Movement / Reset Movement History. |
| **Custom Status HUD Button** | Mirrors the Temporary Custom Statuses setting: adds its status button to Foundry's token HUD. |
| **Narrative TAH** | When no token is selected, show a narrative HUD linkable to a pilot. |
| **TAH Above Actor Sheets** (`tah.aboveActorSheets`) | Keep the TAH on top of open actor sheets. |
| **Show Team / Disposition Indicator** | Colored stripe on the title bar: team if Token Factions advanced teams is active, otherwise disposition. |
| **Open Menus** | Open categories on hover or on click. |
| **Hover Close Delay (seconds)** (`tah.hoverCloseDelay`) | How long the HUD stays open after the mouse leaves. |
| **Max items per column** (`tah.maxColumnItems`) | Rows per column before it scrolls (20 by default, 0 = no cap, top menu never capped). |
| **HUD Scale** | Size of the Token Action HUD, its popups and the measure toolbar. |
| **Mech / Pilot / NPC / Deployable Portrait** | Artwork above the name bar, per actor type: none, token art, or actor portrait. Tokens can override it in the L.A tab. |
| **Mechs Use Pilot Art** | Draw the linked pilot's image instead of the mech's. |
| **Portrait Scale** | Size of the portrait. |
| **Weapon Range Preview** | Show weapon range on the map when hovering items in the HUD. Works standalone, no extra module needed. |
| **Aid / Handle / Interact / Squeeze Actions** (`tah.showAidHandleInteractSqueeze`) | Show these actions in the Actions category. They come from PPG (Prototype Pattern Group). |
