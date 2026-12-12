# API - Combat & Weapons

[Back to API Reference](API_REFERENCE.md) · Feature guide: [Gameplay Automation](feature/GAMEPLAY_AUTOMATION.md)

Every flow function here returns `{ completed: false }` and does nothing when its Lancer flow class is missing or the input is invalid. Check `completed` before chaining on a result.

---

## Attacks

<details id="attackWith">
<summary><b><code>attackWith</code></b> <sup>async</sup> → <code>Promise&lt;{ completed: boolean; flow?: any; reloaded?: boolean }&gt;</code><br><b><code>attackRollWith</code></b> <sup>async</sup> → <code>Promise&lt;{ completed: boolean; flow?: any }&gt;</code><br><b><code>hitWith</code></b> <sup>async</sup> → <code>Promise&lt;{ completed: boolean; flow?: any }&gt;</code><br><b><code>damageWith</code></b> <sup>async</sup> → <code>Promise&lt;{ completed: boolean; flow?: any }&gt;</code></summary>

<br>

```js
await api.attackWith(weapon, targets?, { reloadIfEmpty?, fxSourceToken? })   // target + start the weapon attack flow
await api.attackRollWith(weapon, targets?, { fxSourceToken?, title? })       // repeat the weapon's attack roll only
await api.hitWith(weapon, targets, damageOptions?)                           // declare a hit: onHit trigger + the weapon's damage flow
await api.damageWith(weapon, targets?, damageOptions?)                       // the weapon's damage flow alone
```

**Params:** <kbd>reloadIfEmpty</kbd> `boolean` (default `false`) · <kbd>fxSourceToken</kbd> `Token` (default `null`) · <kbd>title</kbd> `string` card title override

`attackWith` sets the given tokens as targets then starts the weapon's attack flow. `reloadIfEmpty: true` reloads instead and returns `{ reloaded: true }` when the weapon is unloaded. `fxSourceToken` plays the lancer-weapon-fx effect from that token instead of the attacker (the roll stays the attacker's), for reflected shots, turrets and drones.

`attackRollWith` repeats the weapon's attack roll as a basic attack with the weapon's stats (tier-resolved for NPC features) and carries its damage/tags to the damage roll. It skips the weapon-fire mechanics: no loading gate, no self-heat, no item updates. Rebound uses it.

The chain is attack > hit > damage:

- `attackWith` runs all three stages.
- `hitWith` runs the last two. It fires `onHit` with the upcoming damage flow as its flowState, then rolls the weapon's damage.
- `damageWith` runs the last one.

`damageOptions` override the damage flow data and take the same keys as [`executeDamageRoll`](#executeDamageRoll)'s `options` (defaults: the weapon's tier-resolved damage and tags).

</details>

<details id="getTier">
<summary><b><code>getTier</code></b> → <code>number</code><br><b><code>tierValue</code></b> → <code>any</code></summary>

<br>

```js
api.getTier(tokenOrActor)                                     // → 1-3
api.tierValue(tokenOrActor, [t1, t2, t3])                     // → value for the actor's tier
```

**Params:** <kbd>tokenOrActor</kbd> `Token|Actor` · <kbd>values</kbd> `[any, any, any]` per-tier values

`tierValue(reactorToken, [4, 6, 8])` replaces tier ladders and clamped index picks.

</details>

<details id="afterFlow">
<summary><b><code>afterFlow</code></b> → <code>boolean</code></summary>

<br>

```js
api.afterFlow(triggerData, callback)                          // run callback after the trigger's flow completes
```

**Params:** <kbd>triggerData</kbd> the trigger's data object · <kbd>callback</kbd> `(flow, success) => any`

`afterFlow` runs the callback once the trigger's flow completes or aborts, after its card printed. It's one-shot, matched to that exact flow. Use it for anything that must not interleave with the flow (follow-up attacks, moves).

</details>

<details id="executeBasicAttack">
<summary><b><code>executeBasicAttack</code></b> <sup>async</sup> → <code>{completed, flow}</code></summary>

<br>

```js
await api.executeBasicAttack(actor, options, extraData)
```

Starts a `BasicAttackFlow`.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>actor</kbd> | `Actor` | *required* | The actor making the attack |
| <kbd>extraData</kbd> | `Object` | `{}` | Injected into `state.la_extraData`. `noDamage: true` removes the card's damage button and the auto damage roll |
| **inside `options`** | | | |
| <kbd>targets</kbd> | `Token\|Token[]` | `null` | Who is attacked. Avoids touching `setTarget` |
| <kbd>tags</kbd> | `Array` | `undefined` | Weapon tags carried onto the attack card |
| <kbd>damage</kbd> | `Array` | `undefined` | Damage list carried onto the card, so its damage button rolls pre-filled |
| <kbd>fxSourceToken</kbd> | `Token` | `null` | Play the lancer-weapon-fx effect from this token instead of the attacker |
| <kbd>fxItem</kbd> | `Item` | `null` | Item whose FX the flow should use |
| <kbd>item</kbd> | `Item` | `null` | Roots the flow on this item, so it uses the item's stats and triggers see it as `weapon`. Forces non-tech classification |

Those six are consumed here. Any other key is forwarded to the `BasicAttackFlow` constructor.

```js
await api.executeBasicAttack(actor, {
    targets: targetToken,
    damage: [{ type: 'Energy', val: '1d6' }]
});
```

</details>

<details id="executeTechAttack">
<summary><b><code>executeTechAttack</code></b> <sup>async</sup> → <code>{completed, flow}</code></summary>

<br>

```js
await api.executeTechAttack(target, options, extraData)
```

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>target</kbd> | `Actor\|Item` | *required* | The actor or item initiating the tech attack |
| <kbd>extraData</kbd> | `Object` | `{}` | Injected state data |
| **inside `options`** | | | |
| <kbd>targets</kbd> | `Token\|Token[]` | `null` | Who is attacked |
| <kbd>damage</kbd> | `Array` | `undefined` | Damage list carried onto the attack card |

Any other key is forwarded to the flow constructor.

```js
await api.executeTechAttack(actor, { targets: [target] });
```

</details>

<details id="executeSkirmish">
<summary><b><code>executeSkirmish</code></b> <sup>async</sup> → <code>void</code></summary>

<br>

```js
await api.executeSkirmish(actorOrToken, bypassMount, preTarget, weaponFilter, options)
```

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>actorOrToken</kbd> | `Actor\|Token\|TokenDocument` | *required* | The actor or token performing the skirmish |
| <kbd>bypassMount</kbd> | `Object` | `null` | Mount object to skip mount selection |
| <kbd>preTarget</kbd> | `Token` | `null` | Pre-selected target token |
| <kbd>weaponFilter</kbd> | `(weapon: Item) => boolean` | `null` | Filter for available weapons |
| **inside `options`** | | | |
| <kbd>noFX</kbd> | `boolean` | `false` | Skip the skirmish FX |
| <kbd>firstWeapon</kbd> | `Item` | `null` | With `bypassMount`: fire this weapon first. Pass the actor's own item. It also skips the Aux bonus damage question |
| <kbd>filterReason</kbd> | `(weapon: Item) => string` | `null` | Text on the weapon rows that `weaponFilter` refuses |

```js
await api.executeSkirmish(token, null, targetToken);
await api.executeSkirmish(token.actor, bypassMount, mover, null, { firstWeapon });
```

</details>

<details id="executeBarrage">
<summary><b><code>executeBarrage</code></b> <sup>async</sup> → <code>void</code></summary>

<br>

```js
await api.executeBarrage(actorOrToken, bypassMount, preTarget, options)
```

Runs a Barrage: attacks with either two different mounts or one superheavy mount. Prompts for the mounts unless `bypassMount` supplies them.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>actorOrToken</kbd> | `Actor\|Token\|TokenDocument` | *required* | The acting entity |
| <kbd>bypassMount</kbd> | `Object\|Array` | `null` | Mounts to use, skipping selection |
| <kbd>preTarget</kbd> | `Token` | `null` | Pre-targeted before each attack flow |
| **inside `options`** | | | |
| <kbd>firstWeapon</kbd> | `Item` | `null` | With `bypassMount`: fire this weapon first on its mount. Pass the actor's own item. Every other mount with two or more usable weapons asks which one fires first |

```js
await api.executeBarrage(token, null, targetToken);
```

</details>

<details id="choseFiringOrder">
<summary><b><code>choseFiringOrder</code></b> <sup>async</sup> → <code>Item[][] | null</code><br><b><code>choseBonusWeapons</code></b> <sup>async</sup> → <code>Item[][] | null</code><br><b><code>mountPickChoices</code></b> → <code>object[]</code></summary>

<br>

```js
await api.choseFiringOrder(actorOrToken, options)
await api.choseBonusWeapons(actor, mounts, options)
api.mountPickChoices(actor, filterPredicate?, allowedMountTypes?, filterReason?)
```

The weapon pickers behind Skirmish and Barrage.

`choseFiringOrder` opens the pick card. It returns one array per picked mount, in pick order, with the clicked weapon first. `[]` with a warning when the actor has no weapons, `null` on cancel. On an NPC or a pilot each weapon is its own group.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>actorOrToken</kbd> | `Actor\|Token` | *required* | Who fires |
| **inside `options`** | | | |
| <kbd>count</kbd> | `number` | `1` | Max mounts. Above 1, rows toggle and a FIRE button confirms |
| <kbd>filterPredicate</kbd> | `(weapon) => boolean` | `null` | A mech mount is pickable only when all its weapons pass |
| <kbd>title</kbd> | `string` | `"CHOOSE MOUNT"` / `"CHOOSE WEAPON"` | Card header |
| <kbd>selectionValidator</kbd> | `(items) => { valid, message, level }` | `null` | Checks a selection. It is also called on what-if selections to lock rows, so keep it free of side effects |
| <kbd>filterReason</kbd> | `(weapon) => string` | `null` | Text on refused rows |

`choseBonusWeapons` takes `mounts` as `Array<{ label, weapons: Item[] }>` and asks which weapon gets the bonus damage, only on a mount with two or more usable Auxiliary weapons and nothing else. The picked weapon moves to the front, other mounts come back unchanged. Cancelling any card returns `null`.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| **inside `options`** | | | |
| <kbd>firstWeapon</kbd> | `Item` | `null` | Its mount is not asked. Every other mount with two or more usable weapons asks which one fires first, whatever their size |
| <kbd>title</kbd> | `string` | `"CHOOSE WEAPON"` | Header of the firing order card. The bonus damage card keeps its own |

`mountPickChoices` builds the pick card rows without showing anything: `{ item, id, selectable, disabled, warn, text, pickRows, ... }` per mount (mech) or weapon. `allowedMountTypes` is a list of mount types to keep, mech only.

```js
const mounts = await api.choseFiringOrder(actor, { count: 2, filterPredicate: weaponBarrageable, title: 'BARRAGE' });
```

</details>

<details id="executeInvade">
<summary><b><code>executeInvade</code></b> <sup>async</sup> → <code>Promise&lt;void&gt;</code></summary>

<br>

```js
await api.executeInvade(actorOrToken, bypassChoice, extraData)
```

For a mech or an NPC, rolls the Invade tech attack first, then asks which invade to use on each target hit. A missed target gets none. Other actor types pick the invade first, then roll.

**Params:** <kbd>actorOrToken</kbd> `Actor|Token` · <kbd>bypassChoice</kbd> `Object` optional invade option, already picked in the card · <kbd>extraData</kbd> `Object` merged into `state.la_extraData`

```js
await api.executeInvade(token);
```

</details>

<details id="beginWeaponAttackFlow">
<summary><b><code>beginWeaponAttackFlow</code></b> <sup>async</sup> → <code>{completed, flow?}</code></summary>

<br>

```js
await api.beginWeaponAttackFlow(weapon, options, extraData)
```

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>weapon</kbd> | `Item` | *required* | The weapon item to attack with |
| <kbd>extraData</kbd> | `Object` | `{}` | Injected state data |
| **inside `options`** | | | |
| <kbd>targets</kbd> | `Token\|Token[]` | `null` | Who is attacked |

Any other key is forwarded to the flow constructor.

Pass `targets` rather than calling `setTarget` yourself.

```js
await api.beginWeaponAttackFlow(weapon, { targets: [target] });
```

</details>

<details id="executeDamageRoll">
<summary><b><code>executeDamageRoll</code></b> <sup>async</sup> → <code>{completed, flow}</code></summary>

<br>

```js
await api.executeDamageRoll(attacker, targets, damageValue, damageType, title, options, extraData)
```

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>attacker</kbd> | `Token\|Actor` | *required* | The attacker |
| <kbd>targets</kbd> | `Array<Token>` | *required* | Damage targets |
| <kbd>damageValue</kbd> | `number\|string` | `null` | Base damage |
| <kbd>damageType</kbd> | `string` | `null` | kinetic, energy, explosive, burn, heat, infection, variable. Case-insensitive, and anything unrecognized silently becomes Kinetic |
| <kbd>title</kbd> | `string` | `"Damage Roll"` | Roll title |
| <kbd>options</kbd> | `Object` | `{}` | Flow options (see below) |
| <kbd>extraData</kbd> | `Object` | `{}` | Injected state data |

**`options` keys** (all merged onto the `DamageRollFlow`'s flow data, not its state. `extraData` is what goes to `state.la_extraData`):

| Key | Type | Default | Meaning |
|:----|:-----|:--------|:--------|
| <kbd>ap</kbd> | `boolean` | `false` | Armor Piercing. |
| <kbd>paracausal</kbd> | `boolean` | `false` | Damage can't be reduced (bypasses armor **and** resistances). |
| <kbd>overkill</kbd> | `boolean` | `false` | Overkill: the flow rerolls 1s on the damage dice (self-heat per reroll). |
| <kbd>reliable</kbd> | `boolean` | `false` | Reliable. |
| <kbd>half_damage</kbd> | `boolean` | `false` | Halve all damage dealt. |
| <kbd>add_burn</kbd> | `boolean` | `true` | Whether Burn-type damage also accumulates on the target's burn track. |
| <kbd>invade</kbd> | `boolean` | `false` | Flags the roll as an Invade tech-attack (passed to Lancer flow). |
| <kbd>has_normal_hit</kbd> | `boolean` | `true` | At least one normal (non-crit) hit exists -> rolls normal damage. |
| <kbd>has_crit_hit</kbd> | `boolean` | `false` | At least one crit exists -> rolls crit damage. |
| <kbd>tags</kbd> | `Array` | `[]` | Weapon tags that shape the roll (Overkill/Reliable/AP...). Element: `{ lid, val?, name?, description? }`. |
| <kbd>bonus_damage</kbd> | `Array` | `[]` | Extra damage entries added to the roll. Element: `{ type, val }` where `type` is a DamageType (`"Kinetic"`/`"Energy"`/`"Explosive"`/`"Heat"`/`"Burn"`/`"Variable"`) and `val` a formula string. |
| <kbd>hit_results</kbd> | `Array` | `[]` | Per-target hit outcomes that decide which targets take damage (chained damage rolls carry these instead of user targets). Element: `{ target: Token, total: string, hit: boolean, crit: boolean, usedLockOn?: boolean }`. |
| <kbd>targeting</kbd> | `Object` | - | See below. |
| <kbd>area</kbd> | `Object` | - | See below. |

**`options.targeting`** `{ range?: number, pattern?: "target"|"blast"|"cone"|"line"|"burst", size?: number }`: opens the damage HUD with the targeting picker already engaged on that shape. Without it, the picker auto-engages only on weaponless rolls that start with no target. An area pattern makes the damage [AoE](API_REFERENCE.md#immunity-subtypes).

**`options.area`** `{ range, at }`: the damage is [AoE](API_REFERENCE.md#immunity-subtypes) and the HUD opens with that area drawn. `range` is a ranges array with a Blast or Burst, `at` a token (Burst or Blast) or a point (Blast). Also takes the `area` returned by [`openForceCheckCard`](API_INTERACTIVE.md#openForceCheckCard).

```js
await api.executeDamageRoll(reactorToken, failed, 2, "Energy", "Stormfall", { area: { range: [{ type: "Burst", val: 2 }], at: reactorToken } });
```

```js
await api.executeDamageRoll(reactorToken, [target], 2, 'Heat', 'Ring of Fire');
```

</details>

## Checks & Saves

<details id="executeStatRoll">
<summary><b><code>executeStatRoll</code></b> <sup>async</sup> → <code>{completed, total, roll, passed}</code></summary>

<br>

```js
await api.executeStatRoll(actor, stat, title, target, extraData)
```

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>actor</kbd> | `Actor` | *required* | The actor making the roll |
| <kbd>stat</kbd> | `string` | *required* | `"HULL"`, `"AGI"`, `"SYS"`, `"ENG"`, `"GRIT"` |
| <kbd>title</kbd> | `string` | auto | Roll title |
| <kbd>target</kbd> | `number\|"token"\|Token\|TokenDocument` | `10` | Pass threshold or `"token"` for interactive choice |
| <kbd>extraData</kbd> | `Object` | `{}` | `{ targetStat: "HULL" }` reads that HASE stat off the target as the DC. `sourceItemUuid` / `sourceAction` attribute the roll, surfacing as `item` / `actionName` on `onInitCheck` and `onCheck`. `sendToOwner` routes the roll to the owning player, `cardTitle` / `cardDescription` set the card text. Every other key is merged into `state.la_extraData` |

`extraData.accuracy` / `extraData.difficulty` / `extraData.flatModifier` pre-fill the HASE HUD, the way a weapon's tags pre-fill an attack. They are added to whatever the HUD already computed and stay editable by the roller. No bonus needed for a one-off +1 Difficulty.

`passed` is `total >= target`. A number target is that number. A token target is the aggressor and resolves at roll time to its SAVE, falling back to 10. `extraData.targetStat` reads a HASE stat off it instead. If the flow does not complete, only `{ completed: false }` comes back.

```js
await api.executeStatRoll(actor, 'SYS', 'Blind', witchToken, { difficulty: 1 });
```

</details>

<details id="executeSaveVsEffect">
<summary><b><code>executeSaveVsEffect</code></b> <sup>async</sup> → <code>Array&lt;{ target, passed, result }&gt;</code></summary>

<br>

```js
await api.executeSaveVsEffect(targets, options)
```

Save-or-effect over a target list: each target rolls the save (owner-routed by default, in parallel), failures get `effects` and/or `onFail`, passes get `onPass`.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>targets</kbd> | `Token\|Token[]` | *required* | Rollers |
| **inside `options`** | | | |
| <kbd>stat</kbd> | `string` | *required* | `"HULL"` / `"AGI"` / `"SYS"` / `"ENG"` / `"GRIT"` |
| <kbd>title</kbd> | `string` | *required* | Roll title |
| <kbd>origin</kbd> | `number\|Token` | `10` | DC, or the token forcing the save (its SAVE is the DC) |
| <kbd>effects</kbd> | `string\|Object\|Array` | `null` | Applied on fail (`applyEffectsToTokens` shape). Each one also tags the save, so a bonus with `rollTypes: ['prone']` applies to saves against Prone |
| <kbd>against</kbd> | `string\|string[]` | `[]` | Extra save tags for a fail applied in `onFail` (`'knockback'`) |
| <kbd>duration</kbd> | `Object` | `{ label: 'indefinite' }` | Forwarded to the effect application |
| <kbd>note</kbd> | `string` | `title` | Note on the applied effects. Falls back to `title` |
| <kbd>extraFlags</kbd> | `Object` | `{}` | Identity flags stamped on the applied effects |
| <kbd>cardTitle</kbd> / <kbd>cardDescription</kbd> | `string \| ((target: Token) => string)` | `null` | Owner card text. Description can be per target |
| <kbd>sendToOwner</kbd> | `boolean` | `true` | Route each roll to its owner |
| <kbd>onFail</kbd> / <kbd>onPass</kbd> | `(target: Token, result: { passed: boolean, total: number }) => void \| Promise<void>` | `null` | Per-target extras |
| <kbd>accuracy</kbd> / <kbd>difficulty</kbd> / <kbd>flatModifier</kbd> | `number \| ((target: Token) => number)` | `0` | Pre-fill each roller's HASE HUD. Pass a function for a per-target value |
| <kbd>halfDamageOnSave</kbd> | `{ value, type?, title?, area? }` | `null` | Afterwards roll this damage on ALL targets, halved for the ones that saved. Requires a Token `origin`. `area` as in [`executeDamageRoll`](#executeDamageRoll) |

`halfDamageOnSave` uses `origin` as the attacker of the follow-up damage roll. A numeric `origin` (including the default `10`) leaves no attacker, so the damage roll is skipped with a warning. Pass the source token when you use it.

```js
await api.executeSaveVsEffect(targets, {
    stat: 'SYS', title: 'Blind', origin: witchToken, effects: ['blinded'],
    difficulty: (target) => api.inDangerZone(target) ? 1 : 0,
});
```

</details>

<details id="executeContestedCheck">
<summary><b><code>executeContestedCheck</code></b> <sup>async</sup> → <code>{ completed, winner, loser, winnerToken, loserToken, tie, results }</code></summary>

<br>

```js
const res = await api.executeContestedCheck(input1, stat1, input2, stat2, options)
```

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>input1</kbd> | `Actor\|Token` | *required* | First contender |
| <kbd>stat1</kbd> | `string` | *required* | `"HULL"` / `"AGI"` / `"SYS"` / `"ENG"` / `"GRIT"` |
| <kbd>input2</kbd> | `Actor\|Token` | *required* | Second contender |
| <kbd>stat2</kbd> | `string` | *required* | Second contender's stat |
| **inside `options`** | | | |
| <kbd>title</kbd> | `string` | `"Contested Check"` | Card header |
| <kbd>sendToOwner</kbd> | `boolean` | `true` | Roll on each contender's owner client |
| <kbd>accuracy1</kbd> / <kbd>accuracy2</kbd> | `number` | `0` | Accuracy dice pre-filled on that side's HASE HUD |
| <kbd>difficulty1</kbd> / <kbd>difficulty2</kbd> | `number` | `0` | Difficulty dice pre-filled on that side's HASE HUD |
| <kbd>flatModifier1</kbd> / <kbd>flatModifier2</kbd> | `number` | `0` | Flat modifier pre-filled on that side's HASE HUD |
| <kbd>sourceItem</kbd> | `Item\|string` | `null` | Item the check belongs to, surfaced as `item` on `onInitCheck` / `onCheck` |
| <kbd>sourceAction</kbd> | `string` | `null` | Action the check belongs to, surfaced as `actionName` |
| <kbd>extraData</kbd> | `object` | `null` | Extra keys merged into both rolls' `la_extraData` |

Rolls both stats, posts an outcome card, plays the win/loss FX. The result:

- A tie goes to `input1`, the one who started the contest: it is the `winner`, and `tie` is `true`.
- `results` always holds both `{ actor, stat, total, roll }`.
- When either roll does not complete, the result is `{ completed: false, winner: null, loser: null, tie: false, results }`, with no `winnerToken`/`loserToken` keys at all.

[`openHaseContestCard`](API_INTERACTIVE.md) returns the `executeContestedCheck` result.

```js
const res = await api.executeContestedCheck(tokenA, 'HULL', tokenB, 'AGI', { title: 'Grapple', difficulty2: 1 });
if (res.winnerToken === tokenA)
    ui.notifications.info(`${tokenA.name} wins the grapple`);
```

</details>

<details id="executeForceCheck">
<summary><b><code>executeForceCheck</code></b> <sup>async</sup> → <code>{ completed, results }</code></summary>

<br>

```js
const res = await api.executeForceCheck(skill, targets, options)
```

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>skill</kbd> | `string` | *required* | `"HULL"` / `"AGI"` / `"SYS"` / `"ENG"` |
| <kbd>targets</kbd> | `Token[]` | user targets | The tokens that roll |
| **inside `options`** | | | |
| <kbd>saveVs</kbd> | `Token\|Actor` | `null` | Makes it a save vs that actor's SAVE, pre-targeted in the roller's HUD |
| <kbd>sendToOwner</kbd> | `boolean` | `true` | Roll on each target's owner client |
| <kbd>title</kbd> | `string` | `""` | Card header |
| <kbd>accuracy</kbd> / <kbd>difficulty</kbd> / <kbd>flatModifier</kbd> | `number\|(rollerToken) => number` | `0` | Pre-filled on the roller's HASE HUD. Per-roller when given a function |
| <kbd>against</kbd> | `string\|string[]` | `[]` | Save tags for what the save protects against (`'prone'`), matched by a bonus's `rollTypes`. Only with `saveVs` |

Sends each target its HASE check (owner rolls, or the GM if unowned), then posts a PASS/FAIL summary. `openForceCheckCard` returns the `executeForceCheck` result.

```js
await api.executeForceCheck('ENG', [target], { saveVs: witchToken, title: 'Petrify' });
```

</details>

## Activations & Actions

<details id="executeItemActivation">
<summary><b><code>executeItemActivation</code></b> <sup>async</sup> → <code>{completed, flow?}</code></summary>

<br>

```js
await api.executeItemActivation(item, options, extraData)
```

Runs an item's activation flow. The item's own automation fires. `activateGeneralAction` is the equivalent for registry actions that belong to no item.

The flow class is picked in this order:

1. `flowName`, if given.
2. `CoreActiveFlow`, for a frame with `path: "system.core_system"`.
3. `TalentFlow` or `ActivationFlow`, for a talent.
4. `BondPowerFlow`, for a bond.
5. `ActivationFlow`, if there is a `path` or the item has any actions (`system.actions.0` when no path is given).
6. `SystemFlow`, for a mech system, weapon mod, or non-weapon NPC feature.
7. `WeaponAttackFlow`, for a weapon.

If none match it errors and returns `{ completed: false }`.

`triggerData.startRelatedFlow` is close to this dispatch but not the same:

- It tries weapons before actions.
- It prefers a Reaction action over `actions.0`.
- It has no `CoreActiveFlow` branch.
- It falls back to a simple activation card instead of erroring.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>item</kbd> | `Item` | *required* | The item to activate |
| <kbd>extraData</kbd> | `Object` | `{}` | Merged onto `flow.state.la_extraData` before the flow begins |
| **inside `options`** | | | |
| <kbd>path</kbd> | `string` | `null` | Sets `action_path`, to pick one action on a multi-action item. On a talent, `ranks[N]` for the rank card or `ranks[N].actions[M]` for its action. On a bond, `powers[N]` |
| <kbd>flowName</kbd> | `string` | `null` | Forces a specific flow class instead of the dispatched one |

```js
const { completed } = await api.executeItemActivation(item, {}, { fromReaction: true });
```

</details>

<details id="executeSimpleActivation">
<summary><b><code>executeSimpleActivation</code></b> <sup>async</sup> → <code>{completed, flow}</code></summary>

<br>

```js
await api.executeSimpleActivation(actor, options, extraData)
```

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>actor</kbd> | `Actor\|Token` | *required* | Acting actor, or a token to take the actor from |
| <kbd>options</kbd> | `{ title?: string, action?: { name, activation }, detail?: string, tags?: Array }` | `{}` | Card fields |
| <kbd>extraData</kbd> | `Object` | `{}` | Injected state data. An `item` here roots the flow on that item instead of the actor |

```js
await api.executeSimpleActivation(actor, {
    title: 'Vent Coolant',
    action: { name: 'Vent', activation: 'Quick' },
    detail: 'Clear 2 heat.'
});
```

</details>

<details id="activateGeneralAction">
<summary><b><code>activateGeneralAction</code></b> <sup>async</sup> → <code>{completed, flow}</code></summary>

<br>

```js
await api.activateGeneralAction(actorOrToken, name)
```

**Params:** <kbd>actorOrToken</kbd> `Actor|Token` · <kbd>name</kbd> `string` registry action name

Triggers a general action (Brace, Boost, ...) from its registry definition: activation type and card text come from the registry, and the action's automation fires. For an item's action use `executeItemActivation`.

```js
await api.activateGeneralAction(reactorToken, 'Brace');
```

</details>

<details id="executeExtraActionCombat">
<summary><b><code>executeExtraActionCombat</code></b> <sup>async</sup> → <code>{completed, flow}</code></summary>

<br>

```js
await api.executeExtraActionCombat(actorOrToken, action, sourceItem?, options?)
```

Fires an extra action's combat mode:

- `action.laCombat === 'attack'` rolls a to-hit:
    - a tech attack when `activation` is `Invade`/`Quick Tech`/`Full Tech`
    - else a basic attack with a full acc_diff from its weapon `tags` + `accuracy`/`difficulty`/`attack_bonus`/`attack_type`
- `'damage'` rolls `action.damage` with no to-hit.

See the `ExtraAction` shape in [HUD API](API_HUD.md).

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>actorOrToken</kbd> | `Actor\|Token` | *required* | The attacker |
| <kbd>action</kbd> | `ExtraAction` | *required* | The extra action (must have `laCombat`) |
| <kbd>sourceItem</kbd> | `Item\|null` | `null` | Owning item, if any (tech attacks route through it) |
| **inside `options`** | | | |
| <kbd>targets</kbd> | `Token[]` | user targets | Who is attacked, instead of the user's current targets |
| <kbd>fxSourceToken</kbd> | `Token` | `null` | Play the FX from this token. Basic-attack branch only |
| <kbd>fxItem</kbd> | `Item` | `null` | Item whose FX to use. Basic-attack branch only |

```js
await api.executeExtraActionCombat(actor, {
    name: 'Turret Shot',
    activation: 'Quick',
    laCombat: 'attack',
    attack_bonus: 2,
    damage: [{ type: 'Kinetic', val: '1d3' }]
});
```

</details>

<details id="afterFx">
<summary><b><code>afterFx</code></b> → <code>void</code></summary>

<br>

```js
api.afterFx(callback)
```

Runs `callback` at flow end, right after lancer-weapon-fx starts its sequence (or immediately at flow end if there is no FX). Use in trigger code whose printed cards should land after the FX.

The queue only drains on the flows lancer-weapon-fx binds: `WeaponAttackFlow`, `BasicAttackFlow`, `TechAttackFlow`, `ActivationFlow`, `SystemFlow`, `CoreActiveFlow`, `OverchargeFlow`, `FullRepairFlow`, `StructureFlow`, `SecondaryStructureFlow`, `OverheatFlow`, `CascadeFlow`. Stat rolls and damage rolls are deliberately excluded, since automations nest them inside an outer flow. A callback queued from one of those runs when the outer flow ends, not when the roll does.

```js
api.afterFx(() => api.executeDamageRoll(reactorToken, targets, 4, 'Heat', 'Tear Down'));
```

</details>

## Meltdown & Rest

<details id="executeReactorMeltdown">
<summary><b><code>executeReactorMeltdown</code></b> <sup>async</sup> → <code>Promise&lt;void&gt;</code><br><b><code>executeReactorExplosion</code></b> <sup>async</sup> → <code>Promise&lt;void&gt;</code></summary>

<br>

```js
await api.executeReactorMeltdown(tokenOrActor, turns)
await api.executeReactorExplosion(token)
```

`executeReactorMeltdown` starts the meltdown countdown, and `turns` skips the turn-picker dialog. `executeReactorExplosion` runs the explosion itself: a Burst 2 picker around the token to confirm which tokens are caught, then the damage.

**Params:** <kbd>tokenOrActor</kbd> `Token|Actor` · <kbd>turns</kbd> `number` countdown length · <kbd>token</kbd> `Token` the exploding mech

```js
await api.executeReactorMeltdown(token, 2);
```

</details>

<details id="executeRest">
<summary><b><code>executeRest</code></b> <sup>async</sup> → <code>Promise&lt;void&gt;</code><br><b><code>executeDowntime</code></b> <sup>async</sup> → <code>Promise&lt;void&gt;</code><br><b><code>openAddReserveDialog</code></b> <sup>async</sup> → <code>Promise&lt;void&gt;</code></summary>

<br>

```js
await api.executeRest(token)
await api.executeDowntime()
await api.openAddReserveDialog(tokenOrActor)
```

The out-of-combat flows, same as their TAH entries: the Rest card, the downtime activity builder, and the add-a-reserve dialog. Feature guide: [Gameplay Automation](feature/GAMEPLAY_AUTOMATION.md).

**Params:** <kbd>token</kbd> `Token` the resting mech, or a pilot token with an active mech · <kbd>tokenOrActor</kbd> `Token|Actor` the pilot's mech

```js
await api.executeRest(token);
```

</details>

## Reinforcements, Leaving & Prepare

Feature guide: [Gameplay Automation](feature/GAMEPLAY_AUTOMATION.md#reinforcement). These are not flow functions, each returns its own value.

<details id="scheduleReinforcement">
<summary><b><code>scheduleReinforcement</code></b> <sup>async</sup> → <code>string | null</code><br><b><code>toggleReinforcementBar</code></b> → <code>void</code></summary>

<br>

```js
await api.scheduleReinforcement(options)
api.toggleReinforcementBar()
```

`scheduleReinforcement` plans a unit for the encounter. Nothing is placed until it lands. GM only: anyone else gets a warning and `null`, and so does a call with no combat.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| **inside `options`** | | | |
| <kbd>actor</kbd> | `Actor\|string` | `null` | Actor or actor uuid to land |
| <kbd>token</kbd> | `Token\|TokenDocument` | `null` | Plan from a placed token instead. The token is copied, then deleted from the scene, and `x`, `y`, `elevation`, `tokenData`, `snap` and `scene` are ignored |
| <kbd>x</kbd> / <kbd>y</kbd> | `number` | `0` | Landing point, the token's center |
| <kbd>elevation</kbd> | `number` | `0` | Landing elevation |
| <kbd>round</kbd> | `number` | next round | Round it is due |
| <kbd>clock</kbd> | `string` | `null` | World clock `lid`. The unit is due when that clock fills, and `round` is ignored |
| <kbd>visibility</kbd> | `'secret'\|'exact'\|'full'` | `'exact'` | What players see: nothing, the marker only, or the unit |
| <kbd>teamHidden</kbd> | `boolean` | `false` | Hide its team or disposition from players |
| <kbd>tokenData</kbd> | `Object` | `{}` | Token overrides for this unit only |
| <kbd>snap</kbd> | `boolean` | `true` | Snap the point to the grid |
| <kbd>combat</kbd> | `Combat` | `game.combat` | Encounter that holds the plan |
| <kbd>scene</kbd> | `Scene` | `canvas.scene` | Scene it lands on |

Returns the entry id. At round change, due units go on the GM's card, where each one lands or waits a round.

`toggleReinforcementBar` opens or closes the DROP ON MAP bar for `game.combat`. Opening it needs a GM and a combat. While it is open, an actor dropped on the map is planned instead of placed.

```js
const id = await api.scheduleReinforcement({ actor: data.uuid, x: data.x, y: data.y, round: game.combat.round + 2, visibility: 'full' });
```

</details>

<details id="getReinforcements">
<summary><b><code>getReinforcements</code></b> → <code>object[]</code><br><b><code>updateReinforcement</code></b> <sup>async</sup> → <code>void</code><br><b><code>removeReinforcement</code></b> <sup>async</sup> → <code>void</code><br><b><code>landReinforcements</code></b> <sup>async</sup> → <code>TokenDocument[]</code></summary>

<br>

```js
api.getReinforcements(combat?)
await api.updateReinforcement(id, changes, combat?)
await api.removeReinforcement(id, combat?)
await api.landReinforcements(ids, combat?)
```

An entry: `{ id, actorUuid, tokenData, sceneId, round, clock, visibility, teamHidden }`. `combat` defaults to `game.combat`.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>id</kbd> | `string` | Entry id |
| <kbd>changes</kbd> | `Object` | Deep-merged into the entry |
| <kbd>ids</kbd> | `string[]` | Entries to land |

- `getReinforcements` returns the whole plan, `secret` entries included, to any caller. `[]` with no combat. Change entries through `updateReinforcement`, not on the returned array.
- `updateReinforcement`, `removeReinforcement` and `landReinforcements` are GM only.
- An invalid `visibility` in `changes` skips the whole update. Changing `round` does not clear `clock`.
- `removeReinforcement` drops the entry and touches no token.
- `landReinforcements` lands the entries now, due or not. A compendium actor is imported into the world first. A taken spot moves the unit to the nearest free one. Landed tokens join the combat, leave the plan, and get a chat message, whispered to the GMs when every landed entry is `secret`.

```js
const due = api.getReinforcements().filter(entry => !entry.clock && entry.round <= game.combat.round);
await api.landReinforcements(due.map(entry => entry.id));
```

</details>

<details id="toggleLeaving">
<summary><b><code>toggleLeaving</code></b> <sup>async</sup> → <code>void</code></summary>

<br>

```js
await api.toggleLeaving(tokens)
```

**Params:** <kbd>tokens</kbd> `Array<Token|TokenDocument>`, always an array

Toggles the Leaving status on the tokens you own in `game.combat`, and skips the others. If any of them is not leaving, all of them start leaving. If all are, all stop. At the next round change the GM's card lists them, and the confirmed ones leave by the nearest map edge, out of the scene and the encounter.

```js
await api.toggleLeaving([token]);
```

</details>

<details id="usePrepared">
<summary><b><code>usePrepared</code></b> <sup>async</sup> → <code>void</code></summary>

<br>

```js
await api.usePrepared(token, target?)
```

**Params:** <kbd>token</kbd> `Token` the preparer · <kbd>target</kbd> `Token` optional, used by a prepared Skirmish

Takes the token's prepared action now, as a Reaction. Does nothing when the token has no prepared action. It runs locally, so use `asOwner` to run it on the preparer's client.

```js
await api.asOwner(holder, { title, relatedToken: source }).usePrepared(holder, source);
```

</details>


---

## Weapon & Item Details

Processed weapon/item info, with active actor bonuses applied (e.g. Accuracy, Threat).

<details id="getItemTags_WithBonus">
<summary><b><code>getItemTags_WithBonus</code></b> <sup>async</sup> → <code>Array&lt;Object&gt;</code></summary>

<br>

```js
await api.getItemTags_WithBonus(item, actor)
```

Effective tag list for one item.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>item</kbd> | `Item` | *required* | The item to inspect |
| <kbd>actor</kbd> | `Actor` | `item.parent` | The actor whose bonuses should be applied |

```js
const tags = await api.getItemTags_WithBonus(weapon);
const isSmart = tags.some(t => t.lid === 'tg_smart');
```

</details>

<details id="getActorMaxThreat">
<summary><b><code>getActorMaxThreat</code></b> → <code>number</code></summary>

<br>

```js
api.getActorMaxThreat(actor)
```

Returns the highest Threat range across all weapons held by the actor, accounting for active bonuses. Floored at 1, so a ranged-only actor still reads 1. It is 0 only for a deployable, or an actor with no weapons at all.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>actor</kbd> | `Actor` | The actor to inspect |

```js
if (api.getTokenDistance(reactorToken, moverToken) <= api.getActorMaxThreat(reactorToken.actor))
    return true;
```

</details>

<details id="getMaxWeaponRanges_WithBonus">
<summary><b><code>getMaxWeaponRanges_WithBonus</code></b> → <code>Record&lt;string, number&gt;</code></summary>

<br>

```js
api.getMaxWeaponRanges_WithBonus(input)
```

Max range value per range type, across every weapon in the input.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>input</kbd> | `Actor\|Token\|Item\|Array` | The source(s) to scan for weapons |

```js
const ranges = api.getMaxWeaponRanges_WithBonus(actor);
const threat = ranges.Threat ?? 1;
```

</details>

<details id="getMaxWeaponReach_WithBonus">
<summary><b><code>getMaxWeaponReach_WithBonus</code></b> <sup>async</sup> → <code>number</code></summary>

<br>

```js
await api.getMaxWeaponReach_WithBonus(input)
```

Highest reach across all scanned weapons, the same number as the Advanced Measure **Max Reach**. A weapon's `Blast`, `Burst`, `Cone` or `Line` size adds to its `Range`, never to its `Threat`. The `tg_thrown` tag counts as reach on its own.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>input</kbd> | `Actor\|Token\|Item\|Array` | The source(s) to scan for weapons |

```js
const reach = await api.getMaxWeaponReach_WithBonus(reactorToken);
```

</details>

<details id="getMaxItemRanges_WithBonus">
<summary><b><code>getMaxItemRanges_WithBonus</code></b> <sup>async</sup> → <code>Object</code></summary>

<br>

```js
await api.getMaxItemRanges_WithBonus(item, actor)
```

Single item's max range per type, with bonuses, e.g. `{ Range: 10, Thrown: 5, Deploy: 8 }`. Also folds in action ranges, `tg_thrown` (`Thrown`) and `deployRange` (`Deploy`).

**Params:** <kbd>item</kbd> `Item` · <kbd>actor</kbd> `Actor` (optional, defaults to `item.parent`).

```js
const ranges = await api.getMaxItemRanges_WithBonus(item);
const throwRange = ranges.Thrown ?? 0;
```

</details>

<details id="getWeaponProfiles_WithBonus">
<summary><b><code>getWeaponProfiles_WithBonus</code></b> → <code>Array&lt;Object&gt;</code></summary>

<br>

```js
api.getWeaponProfiles_WithBonus(weapon, actor)[weapon.system.selected_profile_index ?? 0].range
```

All profiles with bonuses merged into `range`/`damage` (`base_range`/`base_damage` keep the originals).

**Params:** <kbd>weapon</kbd> `Item` · <kbd>actor</kbd> `Actor` (optional, defaults to `weapon.parent`).

```js
const profile = api.getWeaponProfiles_WithBonus(weapon)[weapon.system.selected_profile_index ?? 0];
```

</details>

<details id="getSensorRange_WithBonus">
<summary><b><code>getSensorRange_WithBonus</code></b> → <code>number</code></summary>

<br>

```js
api.getSensorRange_WithBonus(actor)
```

Actor's effective sensor range (`system.sensor_range`, else `10`), plus any `Sensor` range-type bonuses.

**Params:** <kbd>actor</kbd> `Actor|Token`.

```js
const inSensors = api.getTokenDistance(reactorToken, target) <= api.getSensorRange_WithBonus(reactorToken);
```

</details>

<details id="hasTag">
<summary><b><code>hasTag</code></b> <sup>async</sup> → <code>boolean</code></summary>

<br>

```js
await api.hasTag(item, 'smart')
```

**Params:** <kbd>item</kbd> `Item` · <kbd>tagLid</kbd> `string` tag LID · <kbd>actor</kbd> `Actor` (optional, defaults to `item.parent`) whose bonuses apply

True if the item has the tag (bonus-aware). Accepts the LID with or without `tg_`, so `'smart'` and `'tg_smart'` both work.

```js
if (!await api.hasTag(weapon, 'smart')) return false;
```

</details>

---

#### Simple lookups

| Function | Returns | Description |
|:---------|:--------|:------------|
| `getWeaponType(item)` | `string` | Weapon subtype (e.g. `"Superheavy Rifle"`, `"Melee"`). Synchronous, no bonuses. |
| `getWeaponSize(item)` | `string\|null` | `"Auxiliary"`, `"Main"`, `"Heavy"` or `"Superheavy"`. Reads the size on mech weapons and the start of `weapon_type` on NPC weapons. `null` when the item has none. |
| `getItemType(item)` | `string` | Lancer item type (e.g. `"Weapon"`, `"System"`, `"mech_weapon"`). |
| `getActivationIcon(actionOrActivation)` | `string\|null` | Icon path or CSS class, `null` when nothing matches. Accepts `"reaction"`, `"quick"`, `"full"`, `"protocol"`, `"free"`, `"invade"` or an action object. An action with `tech_attack: true` (or a "tech" activation) gets the tech icons, and an action whose name contains "grenade" gets the grenade icon. |
