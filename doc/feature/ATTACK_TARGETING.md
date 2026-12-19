# Advanced Targeting and Measurement

[← Back to Home](../index.md)

With **Attack HUD Target Picker** (**`attackTargeting`**) on, the attack HUD gains a picker for choosing your target or placing your area straight from the accuracy/difficulty dialog. Whatever you pick becomes a normal Foundry target the roll reads as usual.

There's also a standalone **measure toolbar** (**Shift+R**) with the same shapes, marks and range readouts, usable any time. See [Advanced Measure tool](#advanced-measure-tool) below.

---

## Settings

The first three are in **Combat & Movement → Targeting**, the last in **Ruler & Measures → Advanced Measure**.

| Setting | What it does |
|:--|:--|
| **Attack HUD Target Picker** (**`attackTargeting`**) | **Off**, **Picker**, or **Picker, auto-start** (default), which opens the picker the moment an attack starts with no target set. |
| **Clear Targets After Roll** (**`clearTargetsAfterRoll`**) | Clears your targets after the roll. Off by default, so targets stay. |
| **Damage HUD Target Picker** (**`enableDamageTargeting`**) | The same picker on the damage HUD. Hold Shift for multiple. |
| **Tool cursors** (**`rulerToolCursor`**) | Swaps the cursor and plays a sound while the measure and target tools are active. |

---

## The targeting buttons

<img align="right" src="../img/at-buttons.png" width="45%"/>

When the attack HUD opens, a targeting button joins its range row:

- A simple-range weapon gets a **Range N** button.
- A melee weapon gets **Threat N**.
- A tech attack gets **Sensors N**.
- An area-of-effect (AoE) weapon gets one button per pattern, **Blast / Burst / Cone / Line**, in place of the system's template buttons. Below them sits an **Elevation / Terrain / Spread** toggle row, plus **Line of sight** when [range pulse LOS](./VISION.md#range-pulse-line-of-sight) is on.

A weapon with both a Range and a Threat, when the two differ, also gets a swap arrow to flip the label between them.

Click a button to start picking, click it again (or right-click, or Esc) to stop. A right drag moves the camera without stopping.

<br clear="right"/>

---

## Single-target picking

<img align="right" src="../img/at-single.png" width="45%"/>

**There is no range gate: the button's range is only a label.**

The cursor highlights what's under it: blue over a token, red over empty ground. Click a token to target it, hold **Shift** to keep targeting more. Esc, a right-click or clicking the button again stops picking.

<br clear="right"/>

<img align="right" src="../img/at-stack.png" width="45%"/>

Where tokens overlap, a small picker lists them to choose from.

<br clear="right"/>

---

## Hit chance and damage

Each targeted token gets a live **hit chance** and **damage range** label. **`targetInfoDisplay`** sets who sees them: **No**, **GM only**, or **GM and players** (default).

<img src="../vid/at-hitchance.gif" width="70%"/>

---

## Throwing

| Throwing | Landing |
|:---------|:--------|
| Tick the **Thrown** box in the HUD to throw the weapon. Any melee weapon can be thrown. With a Thrown tag, the button becomes **Throw N** and previews the throw distance. Without the tag it keeps its normal range. Clear the box to go back to a normal attack. | Rolling the attack lands the weapon on the field as a token and disables it on the sheet until you [pick it back up](./INTERACTIVE_TOOLS.md). |
| <img src="../img/at-throw.png" width="100%"/> | <img src="../img/at-throw-placed.png" width="100%"/> |

---

## Area templates

<img align="right" src="../img/at-area.png" width="45%"/>

Placing a template catches every token inside it as a target.

- **Blast** drops a disk on the hovered cell.
- **Burst** centers on the token under the cursor.
- **Cone** and **Line** start on the cell under the cursor. A line also tilts into a slope.

Hold **Shift** while placing to stack more shapes onto the same target set.

To aim a **Cone** or **Line**:

- Press on the cell where it starts, drag toward the target, and release.
- Press on a token and drag out to start it on the cell next to that token.
- A click without a drag places it with its current facing.
- Esc or a right-click during the drag drops the aim and keeps the shape.

<br clear="right"/>

<img src="../vid/at-drag-aim.gif" width="70%"/>

---

## Elevation, terrain, spread

<img align="right" src="../img/at-elevation.png" width="45%"/>

The toggle row controls the 3-D side. With all three off, the area is flat.

- **Elevation** catches tokens by vertical overlap and lets tall terrain block the shape.
- **Terrain** sits the area on the Terrain Height Tools ground beneath it.
- **Spread** floods the area out from its origin, so it can't reach over terrain into a pocket behind.

<br clear="right"/>

---

## Keybinds

| Key | Does |
|:--|:--|
| **E / Q** | Raise and lower the area's elevation. |
| **W / S** | Tilt a line. |
| **Z** | Reset the elevation offset, rotation and tilt. |
| **Left drag** | Aim a cone or line. |
| **Right-click** | Stop placing. A right drag moves the camera. |

The keys are rebindable under Configure Controls → Lancer Automations.

---

## After the roll

Closing the HUD stops the picker and clears its shapes. Your targets stay on after the roll, unless **Clear Targets After Roll** is on.

Your in-progress aiming can also be shown to other players, see [Share Interactive Tools](./INTERACTIVE_TOOLS.md).

---

## Advanced Measure tool

A measure toolbar for each player, usable any time outside an attack. **Shift+R**, or its button under the Ruler, opens it above the macro bar. It greys out while an attack, damage or HASE HUD is open.

### Shapes

**Blast**, **Burst**, **Cone** and **Line** arm a shape. Set its size and the **Elevation**, **Terrain** and **Spread** toggles in the panel above.

- A click drops a shape, a drag aims a cone or line.
- A click inside a shape removes it.
- A right-click stops placing.

With no shape armed, tokens move and drag as usual.

### Range sources

**Threat**, **Sensor**, **Max Reach**, **Weapon** or **Manual** pulses that range around the reference token: the token you hover, else your selection. Click the active source again to turn it off.

- **Manual** opens a range stepper, **Weapon** opens your weapon list.
- **Max Reach** is your furthest weapon reach. A weapon's Blast, Burst, Cone or Line size adds to its Range, never to its Threat.
- [Range pulse LOS](./VISION.md#range-pulse-line-of-sight) clips the pulse, with a **Sight** toggle per source in the list.

**Right-click** a source, or a weapon in the list, to pin its ring on the token. Pins stay after you move on or close the toolbar, until you unpin them or change scene. The TAH range toggles make the same pins.

### Marks

**Shift+click** marks a token or a hex in white, **Shift+drag** paints. A marked token is measured from like a selected one, and a marked hex gets the Manual pulse. Marks never target, and while the toolbar is open Shift+click no longer adds to your selection.

### Other toggles

- **Movement reach**: the reference token's movement in the ruler's speed tiers, for one token or a whole selection.
- **Tactical distance labels**: distances from the reference token.
- **Eye**: [line of sight](./VISION.md#lancer-line-of-sight) to your marks, or to your targets when nothing is marked. [What the colors mean](./VISION.md#reading-the-sightlines).

<img src="../vid/at-measure-move.gif" width="70%"/>

<img src="../vid/at-measure-move-multi.gif" width="70%"/>

### Keys

| Key | Does |
|:--|:--|
| **Shift+G** (**Clear**) | Removes your shapes and marks, keeps the rest. |
| **✕**, **Shift+R**, **Esc** | Closes the toolbar. Esc stops placing a shape first. |
| **T** | Steps through the range sources. |
| **?** | Full keybind list, read from your bindings. |

Reopening brings back your shapes, marks and source, with no shape armed. Changing scene clears everything.

---

## Notable options

| Option | What it does |
|:--|:--|
| **HASE Chance Labels** | Live success % over the roller during stat rolls, saves, and contests. |
| **Range Preview While Attacking** | Pulse the attacker's weapon/tech range on the canvas when an attack card prints. |
