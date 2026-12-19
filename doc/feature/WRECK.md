# Wrecks

[← Back to Home](../index.md)

When a token dies, the module leaves a wreck where it stood. Per category and per token you set what it is (token or flat tile), whether it blocks the field, and how it looks and sounds. Wrecks can be resurrected back into the original.

---

## Settings

The **Wrecks** tab.

<img src="../img/wr-settings.png" width="70%"/>

---

## On death

<img align="right" src="../img/wr-wreck.png" width="45%"/>

When a token's structure hits 0, the module drops its wreck in place and clears the original.

- The dead token leaves the combat tracker (**`enableRemoveFromCombat`**).
- A destroyed squad is marked **MIA** (**`squadLostOnDeath`**).

<br clear="right"/>

---

## Per-category behaviour

The dead token gets an auto-detected category: **Mech**, **Vehicle** (any NPC carrying a VEHICLE template), **Human / Pilot / Squad**, **Monstrosity**, or **Biological**. In the per-category table, each one's wreck can be a **Token** (a wreck actor with its own HP), a flat **Tile**, or **Skip**ped, along with the terrain it leaves.

**Token** mode uses a world actor named **Template Wreck**, a deployable the module creates by itself the first time it needs one. Nothing to set up.

---

## Wreck terrain

What a wreck leaves on its footprint is set per category (**Wreck Difficult Terrain**), so mech hulls can clog the field while corpses don't.

| Choice | What it does |
|:--|:--|
| **Difficult terrain (movement +1, hard cover)** | The wreck token itself becomes difficult terrain. Needs the **Token** wreck mode. Default for mechs, vehicles and monstrosities. |
| **THT Difficult Terrain** | Paints the THT terrain type set by **`wreckTerrainType`** under the wreck (needs Terrain Height Tools). It's erased when the wreck is deleted. |
| **Nothing** | Leaves nothing. Default for humans and biologicals. |

A difficult terrain wreck needs no other module:

- It's passable, and costs 1 extra movement per space entered on the Lancer ruler.
- Characters inside it that are not taller than it get **hard cover**, removed when they leave. That's the **Wreck Cover** automation, in **LA - General**.
- LA draws it on its footprint, with **Wreck Terrain Color** and **Wreck Terrain Opacity**.
- It shows in the terrain stack viewer of [my THT fork](https://github.com/Agraael/FoundryVTT-Terrain-Height-Tools).

Any token can be difficult terrain the same way: tick **Difficult Terrain** in the Movement section of its Token Config **L.A** tab.

---

## Per-token config

A single token can override its category in the Token Config **L.A** tab:

- its wreck mode and terrain
- a custom wreck image, effect, and sound
- the tile scale
- whether the image, sound, and effect play at all

The image, effect, and sound fields also accept a **folder** path: a random file from it is picked on each death.

<img src="../img/wr-token-config.png" width="55%"/>

---

## Resurrect

Resurrect brings the original token back, fully restored, and deletes the wreck. No macro needed.

- Wreck **tiles**: the **Resurrect** button in the **Tile HUD**.
- Wreck **tokens**: the **Resurrect** entry in the LA token HUD, under **Utility → Gameplay**.

---

## FX & sound

- **`enableWreckAnimation`**: the explosion animation.
- **`wreckMasterVolume`**: the explosion sound volume, 0 mutes it.
- **`disableHumanDeathSound`**: keeps corpses quiet.

---

## Custom wreck assets

**`wreckAssetsPath`** points to a folder of your own wreck images, effects, and sounds. Left blank, it falls back to `modules/lancer-automations/wrecks`. Lay the folder out like this:

```
<wreckAssetsPath>/
├── s1/
│   ├── vehicle/
│   ├── human/
│   ├── squad/
│   ├── monstrosity/
│   └── biological/
├── s2/
│   └── ... same subfolders
├── s3/
│   └── ... same subfolders
├── effects/
│   └── ... same subfolders
└── audio/
    └── ... same subfolders
```

- `s1`, `s2` and `s3` hold the wreck images for size-1, size-2 and size-3 tokens. Size 4+ falls back to `s3`.
- `effects` holds the explosion animations and `audio` the explosion sounds, both with the same category subfolders.
- **Mech assets go directly in the parent folder, not in a subfolder**: mech images in `s1` / `s2` / `s3`, mech effects in `effects`, mech sounds in `audio`.

<img src="../img/wr-folders.png" width="70%"/>

On a wreck, the module picks a random file from the folder that matches the token's category (and size, for images):

- Pilot uses the human folder.
- Empty folders fall back: squad → human → biological, monstrosity → biological, vehicle → the bare `s{size}` mech pool.
- A per-token image, effect, or sound set in the Token Config L.A tab overrides all of it.

---

## Notable options

| Option | What it does |
|:--|:--|
| **Wreck Automation** | Automate wrecking on structure reaching 0. |
| **Wreck Terrain Color** | Color of the marking on difficult terrain tokens, wrecks included. |
| **Wreck Terrain Opacity** | Strength of the marking. 0 hides it. |
