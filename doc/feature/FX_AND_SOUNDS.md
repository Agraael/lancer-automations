# FX, Visuals and Sounds

[← Back to Home](../index.md)

The cosmetic and feedback layer: visual effects on statuses, animations when actions fire, cues that make elevation readable, and sounds for most table events. All optional.

---

## Settings

<p align="center">
  <img src="../img/fs-settings-statuses.png" width="45%"/>
  <img src="../img/fs-settings-sounds.png" width="45%"/>
</p>

The **Statuses & FX** tab for the visuals, and the **Sounds** tab for audio.

---

## Status effect visuals

<img align="right" src="../img/fs-status-fx.png" width="45%"/>

Each status gets a Token Magic FX overlay (Token Magic FX must be installed), applied and cleared with the status itself:

- a danger-zone glow
- flames for burn
- code leaking off the outline for infection
- an overshield outline
- chains for immobilized
- film grain for stunned

Every one has its own toggle under **Visual effects**, all under a single master switch. **Old Burn and Infection Effects** (off by default, needs a reload) brings back the old outline glow for those two.

<br clear="right"/>

<img align="right" src="../img/fs-lowquality.png" width="45%"/>

**Low-Quality Status FX** swaps the heaviest effects (Danger Zone, Core Power, and Jammed) for cheap outline versions. The glow and bloom filters they normally use are GPU-hungry.

**Remove Statuses on Death** clears a token's statuses when its structure hits 0.

<br clear="right"/>

---

## Auto-status icons

Some statuses are applied straight from the actor's numbers. Each has its own toggle under **Auto-status icons**.

- The danger-zone overlay at heat ≥ 50%.
- Burn, overshield, infection, and cascading whenever those values rise above zero.

---

## Guardian / Bulwark aura

<img align="right" src="../img/fs-guardian.png" width="45%"/>

Corner marks are drawn on the footprint of tokens with **Guardian** or **Bulwark**. **`guardianBulwarkAuraMode`** sets it to always on, combat-only (default), or off.

<br clear="right"/>

---

## Ground shadow and terrain relief

<img src="../vid/fs-elevation-cues.gif" width="70%"/>

Two cues make height readable from straight above: one drawn on the tokens, one on the terrain.

### Token ground shadow

**Ground shadow strength** (**`tokenGroundShadowOpacity`**, default 0 = off) casts each token's own silhouette on the ground, thrown further and blurred softer the higher it stands.

- A token resting on whatever is beneath it casts nothing, so a shadow always means "this is above the ground it sits on".
- Solid terrain counts as ground, so a mech standing on a plateau casts none until it leaves the plateau.
- **Ground shadow distance** (**`tokenGroundShadowThrow`**, default 9) is the pixels of offset per grid cell of elevation on a grid of 100.

### Terrain relief

On the terrain side, [my Terrain Height Tools fork](https://github.com/Agraael/FoundryVTT-Terrain-Height-Tools) adds:

- **Tanaka contours** (**`terrainTanaka`**), which draw every drop as a highlight where it faces the light and a shadow where it faces away.
- **drop shading** (**`terrainDropBand`**), which shades the ground beside a drop, reaching further the further it falls.

Both are off by default and both are marked experimental there.

The token shadow takes its direction from the fork's sun angle (**`terrainExtrusionSunAngle`**), so the tokens and the terrain are lit from the same side. Without the fork, the shadow uses 225 degrees.

---

## Action FX

<img align="right" src="../img/fs-action-fx.png" width="45%"/>

When an action runs, a matching animation plays through Sequencer:

- a slash on a skirmish
- a downdraft on boost
- an impact on ram
- smoke on hide, and so on

Toggle the lot with **Enable Action FX**. They need both Sequencer and Lancer Weapon FX installed. Without either, they're skipped.

<br clear="right"/>

---

## Default weapon effects

**Additional Default Weapon Effects** (`weaponFxDefaults`, Visual effects section, on by default) plays LA's own effects for basic attacks and for weapons Lancer Weapon FX has no effect for.

- Needs Lancer Weapon FX active.
- Only for attacks that used LA targeting.
- Works with the free JB2A pack.
- **Weapon FX Volume** (Weapon FX audio section, per client) sets the volume of their sounds.

---

## Dice So Nice

**Dice So Nice: Dice First** (`diceFirst`, **Combat & Movement → Attacks**, off by default) plays the 3D dice at the roll, before automations and the chat card. It covers attacks, tech attacks, checks, damage, structure, overheat, burn checks and rerolls.

**Dice First: Continue Early (ms)** (`diceFirstLead`, 1000 by default) lets automations and the card go on this long before the dice animation ends. 0 waits for the full animation.

---

## Damage feedback

<p align="center">
  <video src="https://raw.githubusercontent.com/Agraael/lancer-automations/main/doc/vid/fs-damage-feedback.mp4" controls muted loop width="70%"></video>
</p>

Applying damage plays an impact sprite and sound on the target per damage type: one impact per 3 damage inflicted, staggered, each at a random spot on the token.

Armor-absorbed damage plays a clank instead, and overshield hits have their own impact.

---

## JB2A free-pack fallback

Many of the action animations use JB2A. If you only have the free pack, the module substitutes free-pack equivalents (tinting them to match) so the effects still play instead of failing on a missing asset.

**`debugForceJb2aFree`** forces that path even when the Patreon pack is installed.

---

## Sounds

<img align="right" src="../img/fs-sounds.png" width="45%"/>

Most things at the table make a sound: HUD clicks, token hover / select / target, damage by type, stat changes, action FX, and wreck explosions.

Each family has a master volume, and every event inside it can be muted on its own. Click the speaker icon next to an event to preview it.

<br clear="right"/>

---

## Notable options

| Option | What it does |
|:--|:--|
| **Roll Result FX** | Miss and crit overlays on attacks, success and fail pulses on H.A.S.E. |
| **UI Sounds** | Volume of TAH hover/click sounds. |
| **Token Feedback** | Volume of token feedback sounds (hover, select, target, drag, move, elevation key). |
| **Damage / Stat Feedback** | Volume of damage, HP/heat/burn/overshield/infection sounds. |
| **Item Name on Action Badges** | The action badge banner shows the item name instead of the action type. |
| **Weapon FX Above Tokens** | Since Sequencer 4, some Lancer Weapon FX render behind tokens. This lifts them back above token art. |
