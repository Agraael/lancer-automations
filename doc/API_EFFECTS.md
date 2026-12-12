# API - Effects & Bonuses

[Back to API Reference](API_REFERENCE.md)

---

## Apply & Remove

<details id="applyEffectsToTokens">
<summary><b><code>applyEffectsToTokens</code></b> <sup>async</sup> → <code>Array&lt;Token&gt;</code></summary>

<br>

```js
await api.applyEffectsToTokens(options, extraOptions)
```

**`options` Object:**

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| **inside `options`** | | | |
| <kbd>tokens</kbd> | `Array<Token>` | *required* | Targets |
| <kbd>effectNames</kbd> | `string\|{ name?: string; icon?: string; isCustom?: boolean }\|Array` | *required* | `"prone"` or `{ name, icon, isCustom }`. `isCustom: true` marks a Temporary-Custom-Statuses effect, not a built-in status |
| <kbd>note</kbd> | `string` | `""` | Flavor note |
| <kbd>duration</kbd> | `Object` | `{}` | `{ label, turns, rounds, overrideTurnOriginId }` - `label` is a [duration label](API_REFERENCE.md#duration-labels). `turns` is the count for turn labels, `rounds` the count for round labels. When `overrideTurnOriginId` is set, duration ticks down from that token's turn instead of the target's |
| <kbd>checkEffectCallback</kbd> | `(token: Token, effectData: object) => boolean` | `null` | Dup-check predicate `(token, effectData) => boolean`. Returning `true` blocks the apply with a warning |
| <kbd>notify</kbd> | `Object\|boolean` | `true` | Notification config `{ prefixText, source, whisper }` (or `true`) |
| <kbd>refresh</kbd> | `boolean` | `false` | If the effect already exists, reset its duration instead of blocking. Stack untouched |

**`extraOptions` Object:**
`{ stack?: number, linkedBonusId?: string, consumption?: object, statDirect?: object, changes?: Array, ...customFlags }`

- `consumption` → [Concepts: Consumption](API_REFERENCE.md#consumption).
- `linkedBonusId`, `statDirect`, and any extra `...customFlags` → [Concepts: Effect flags](API_REFERENCE.md#effect-flags). Extra keys (e.g. `suppressSourceId`) are stored as-is in `flags['lancer-automations']` on each created effect and become removal filters via `extraFlags` in `removeEffectsByNameFromTokens`.

Those extra keys are also the effect's identity on apply. An existing effect of the same name only stacks when every one of them matches. A mismatch is treated as a distinct effect and a new one is created.

```js
await api.applyEffectsToTokens(
    { tokens: hitTokens, effectNames: ['lockon'] },
    { stack: 2 }
);
```

</details>

<details id="applyMark">
<summary><b><code>applyMark</code></b> <sup>async</sup> → <code>Promise&lt;Token[]&gt;</code><br><b><code>findMarkedTokens</code></b> → <code>Token[]</code><br><b><code>clearMarks</code></b> <sup>async</sup> → <code>Promise&lt;Token[]&gt;</code></summary>

<br>

```js
await api.applyMark(sourceToken, targets, { effect, note, duration, flagKey, extraOptions })
api.findMarkedTokens(sourceToken, effectName, { flagKey })   // → Token[]
await api.clearMarks(sourceToken, effectName, { flagKey })   // → Token[] cleared
```

**Params:** <kbd>targets</kbd> `Token[]` · <kbd>effectName</kbd> `string` the mark's effect name

Source-stamped effect lifecycle: `applyMark` applies the effect with `{ [flagKey]: sourceToken.id }` stamped on it, `findMarkedTokens` scans the scene for tokens carrying it, `clearMarks` sweeps them all. The Suppress / Engineer's Mark / Sniper's Mark pattern.

See `findEffectFrom` and `findEffectsOnToken` for the lookup side.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| **inside `options`** | | | |
| <kbd>effect</kbd> | `string\|{ name, icon, isCustom }` | *required* | What to apply |
| <kbd>note</kbd> / <kbd>duration</kbd> | `string` / `Object` | `""` / indefinite | Forwarded to `applyEffectsToTokens` |
| <kbd>flagKey</kbd> | `string` | `'markSourceId'` | Stamp key. Pass a feature-specific one to keep marks independent |
| <kbd>extraOptions</kbd> | `Object` | `{}` | Extra flags stamped alongside |

```js
await api.applyMark(reactorToken, [target], { effect: 'Suppress', flagKey: 'suppressSourceId' });
const marked = api.findMarkedTokens(reactorToken, 'Suppress', { flagKey: 'suppressSourceId' });
await api.clearMarks(reactorToken, 'Suppress', { flagKey: 'suppressSourceId' });
```

</details>

<details id="removeEffectsByName">
<summary><b><code>removeEffectsByName</code></b> <sup>async</sup> → <code>void</code></summary>

<br>

```js
await api.removeEffectsByName(targetID, effectName, originID, extraFlags)
```

Single-token version of `removeEffectsByNameFromTokens`. Deletes through the GM when you do not own the token.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>targetID</kbd> | `string` | *required* | The token ID to remove effects from |
| <kbd>effectName</kbd> | `string\|{ name: string }` | *required* | Effect name to match and remove |
| <kbd>originID</kbd> | `string` | `null` | Only remove effects whose stored `originID` flag matches |
| <kbd>extraFlags</kbd> | `Object` | `null` | Key/value pairs that must ALL match the effect's `flags['lancer-automations']` data |

```js
await api.removeEffectsByName(target.id, 'Suppress', reactorToken.id);
```

</details>

<details id="removeEffectsByNameFromTokens">
<summary><b><code>removeEffectsByNameFromTokens</code></b> <sup>async</sup> → <code>Array&lt;Token|TokenDocument&gt;</code></summary>

<br>

```js
await api.removeEffectsByNameFromTokens(options)
```

Use `deleteEffect` instead for one specific effect by ID.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| **inside `options`** | | | |
| <kbd>tokens</kbd> | `Array<Token\|TokenDocument>` | *required* | Tokens to remove from |
| <kbd>effectNames</kbd> | `string\|{ name?: string; icon?: string; isCustom?: boolean }\|Array` | *required* | Effect name(s) to match and remove |
| <kbd>originId</kbd> | `string` | `null` | Only remove effects whose stored `originID` flag matches this value |
| <kbd>extraFlags</kbd> | `Object` | `null` | Key/value pairs that must ALL match the effect's `flags['lancer-automations']` data |
| <kbd>notify</kbd> | `Object\|boolean` | `true` | Notification config |

`originId` and `extraFlags` are independent filters, both applied when provided.

**Example:**
```js
await api.removeEffectsByNameFromTokens({
    tokens: [targetToken],
    effectNames: ["Suppress", "impaired"],
    extraFlags: { suppressSourceId: reactorToken.id }
});
```

</details>

<details id="deleteEffect">
<summary><b><code>deleteEffect</code></b> <sup>async</sup> → <code>Promise&lt;void&gt;</code></summary>

<br>

```js
await api.deleteEffect(token, effect)
```

Deletes one active effect by object or ID, no name matching. Routes through the GM socket automatically for non-GM users.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>token</kbd> | `Token\|TokenDocument\|string` | The token (or its ID) that owns the effect |
| <kbd>effect</kbd> | `ActiveEffect\|string` | The effect (or its ID) to delete |

**Example:**
```js
const effects = api.getAllEffects(target);
await api.deleteEffect(target, effects[0]);
```

</details>

<details id="deleteAllEffects">
<summary><b><code>deleteAllEffects</code></b> <sup>async</sup> → <code>Promise&lt;void&gt;</code><br><b><code>executeEffectManager</code></b> <sup>async</sup> → <code>Promise&lt;void&gt;</code></summary>

<br>

```js
await api.deleteAllEffects(tokens)     // Removes ALL active effects from the provided tokens
await api.executeEffectManager(options) // Opens the Effect Manager UI
```

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>tokens</kbd> | `Array<Token\|TokenDocument>` | Tokens to clear (`deleteAllEffects`) |

`executeEffectManager(options)`: `options` is `{ item?, actor?, forcePrototype?, initialTab?, preset? }`. The first three pre-select the target:

- `item`: an item's prototype.
- `actor`: an actor's active token, or the actor prototype when it has none.
- `actor` + `forcePrototype`: the actor prototype.

`initialTab` opens on a named tab: `'standard'`, `'custom'`, `'bonus'`, `'manage'`.

`preset` is `{ category, name, apply? }`: opens one of your saved presets (`category` is `'standard'`, `'custom'` or `'bonus'`, `name` matched exactly) with its form filled. `apply: true` applies it without showing the dialog, on the pre-selected target, or on every controlled token when several are selected.

```js
await api.deleteAllEffects([token]);
```

</details>

<details id="untilEndOfTurn">
<summary><b><code>untilEndOfTurn</code></b><br><b><code>untilStartOfTurn</code></b><br><b><code>untilEndOfRound</code></b><br><b><code>untilStartOfRound</code></b><br><b><code>untilEndOfEncounter</code></b> → <code>object</code><br><b><code>currentTurnKey</code></b> → <code>string|null</code></summary>

<br>

```js
api.untilEndOfTurn(token, turns = 1)
api.untilStartOfTurn(token, turns = 1)
api.untilEndOfRound(rounds = 1)
api.untilStartOfRound(rounds = 1)
api.untilEndOfEncounter()
api.currentTurnKey()
```

`untilEndOfTurn` / `untilStartOfTurn` build the "until the end of *their* next turn" duration: the token becomes the turn origin, and the end count is bumped by one when it is already that token's turn.

`untilEndOfRound` / `untilStartOfRound` count rounds including the current one: `untilEndOfRound(1)` ends at the end of this round, `untilStartOfRound(1)` at the start of the next. `untilEndOfEncounter` ends when the combat ends.

`currentTurnKey` returns a key for "the turn this happened on", so a later turn-end handler can tell whether it is looking at the same turn. Each activation of a combatant gets its own key. `null` out of combat.

```js
await api.applyEffectsToTokens({ tokens: [target], effectNames: ['slow'], duration: api.untilEndOfTurn(target) });
```

</details>

---

## Find & Query

<details id="findEffectOnToken">
<summary><b><code>findEffectOnToken</code></b> → <code>ActiveEffect | undefined</code></summary>

<br>

```js
api.findEffectOnToken(token, identifier, options)
```

First match by name or predicate. The string form uses the house name rules: exact name, custom-status originalName, effect flags, loose includes, status id. It delegates to `findEffectsOnToken`, which is the one to use for all matches.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>token</kbd> | `Token\|TokenDocument` | The token to search |
| <kbd>identifier</kbd> | `string\|((e: ActiveEffect) => boolean)` | Effect name (string) or predicate `(effect) => boolean` |
| <kbd>options</kbd> | `{ extraFlags, hasFlags, excludeId }` | Name form only, same filters as `findEffectsOnToken` |

**Example:**
```js
const cover = api.findEffectOnToken(target, "Soft Cover");
const stacked = api.findEffectOnToken(target, e => (e.flags?.statuscounter?.value ?? 0) > 1);
```

</details>

<details id="findEffectsOnToken">
<summary><b><code>findEffectsOnToken</code></b> → <code>any[]</code></summary>

<br>

```js
api.findEffectsOnToken(token, effectName, options)
```

Every matching effect on one token, same loose name rules as `findEffectOnToken`. Use it for flag filters or all matches rather than the first.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>token</kbd> | `Token\|TokenDocument` | *required* | The token to search |
| <kbd>effectName</kbd> | `string` | *required* | Name or status id |
| **inside `options`** | | | |
| <kbd>extraFlags</kbd> | `Object` | `{}` | Module flags that must match exactly |
| <kbd>hasFlags</kbd> | `string[]` | `[]` | Flag keys that must be present, any value |
| <kbd>excludeId</kbd> | `string` | `null` | Effect id to skip, for `onStatusRemoved` "is any other left?" checks |

```js
const others = api.findEffectsOnToken(token, 'Overshield', { excludeId: effect.id });
```

</details>

<details id="findEffectFrom">
<summary><b><code>findEffectFrom</code></b> → <code>ActiveEffect | undefined</code></summary>

<br>

```js
api.findEffectFrom(token, effectName, sourceToken)
```

The `originID` variant. It matches the duration origin stamp:

- `overrideTurnOriginId` for `applyEffectsToTokens`
- `origin` for `addGlobalBonus`
- the bearer itself by default

It finds an effect by applier only when that applier was passed as the origin. Use `findEffectsOnToken` with `extraFlags` instead when the source was stamped by `applyMark`'s `flagKey`.

The name match here is exact. The loose house name rules do not apply.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>token</kbd> | `Token` | The token carrying the effect |
| <kbd>effectName</kbd> | `string` | Exact effect name |
| <kbd>sourceToken</kbd> | `Token` | The token stamped as duration origin |

```js
const eff = api.findEffectFrom(target, 'Lock On', reactorToken);
```

</details>

<details id="hasStatus">
<summary><b><code>hasStatus</code></b> → <code>boolean</code></summary>

<br>

```js
api.hasStatus(tokenOrActor, ...statusIds)
```

True when any of the given status ids is active.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>tokenOrActor</kbd> | `Token\|TokenDocument\|Actor` | Whose statuses to read |
| <kbd>statusIds</kbd> | `...(string\|string[])` | Status ids, or arrays of them. Matches if any is present |

Takes status **ids** (`'cover_hard'`), not display names. For effects by name, or for flag filters, use [`findEffectOnToken`](#findEffectOnToken).

```js
if (api.hasStatus(target, 'prone', 'cover_hard', 'cover_soft'))
    return;
```

</details>

<details id="isConditionStatus">
<summary><b><code>isConditionStatus</code></b> → <code>boolean</code></summary>

<br>

```js
api.isConditionStatus(statusId)
```

**Params:** <kbd>statusId</kbd> `string`

True when the status id is a Lancer condition (Immobilized, Impaired, Jammed, Lock On, Shredded, Slowed, Stunned, and any LCP status typed as a condition).

```js
const conditions = api.getAllEffects(target).filter(effect => [...effect.statuses].some(api.isConditionStatus));
```

</details>

<details id="inDangerZone">
<summary><b><code>inDangerZone</code></b> → <code>boolean</code></summary>

<br>

```js
api.inDangerZone(tokenOrActor)
```

**Params:** <kbd>tokenOrActor</kbd> `Token|Actor`

True when heat is at or above half the heat cap. Same rule the `onHeatGain` trigger reports as `inDangerZone`.

```js
const difficulty = api.inDangerZone(target) ? 1 : 0;
```

</details>

<details id="getAllEffects">
<summary><b><code>getAllEffects</code></b> → <code>Array&lt;ActiveEffect&gt;</code></summary>

<br>

```js
api.getAllEffects(target)
```

Returns all active effects on the target, including unflagged player-added ones.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>target</kbd> | `Token\|TokenDocument\|Actor` | The target to inspect |

```js
const names = api.getAllEffects(token).map(e => e.name);
```

</details>

---

## Charges & Immunity

An effect's charges live in a single counter, `flags.statuscounter.value`. The `stack` extra option, a bonus's `uses`, and "charges" here all write and read that one number.

<details id="consumeEffectCharge">
<summary><b><code>consumeEffectCharge</code></b> <sup>async</sup> → <code>boolean</code></summary>

<br>

```js
await api.consumeEffectCharge(effect)
```

Decrements the counter by 1. If it reaches 0, the effect is deleted. Grouped effects (via [`consumption`](API_REFERENCE.md#consumption)`.groupId`) share a counter and are all deleted together.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>effect</kbd> | `ActiveEffect` | The effect to consume a charge from |

Returns `true` if consumed, `false` for a null or unparented effect and for an effect with no consumption data. A non-GM who does not own the actor gets `true` as soon as the GM socket request is sent, before the GM has acted on it.

```js
const eff = api.findEffectOnToken(token, 'Shield Charges');
if (eff) await api.consumeEffectCharge(eff);
```

</details>

<details id="triggerEffectImmunity">
<summary><b><code>triggerEffectImmunity</code></b> <sup>async</sup> → <code>void</code></summary>

<br>

```js
await api.triggerEffectImmunity(token, effectNames, source, notify)
```

Removes the named effects from the token and announces immunity in chat.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>token</kbd> | `Token\|TokenDocument` | *required* | The immune token |
| <kbd>effectNames</kbd> | `string\|Array<string>` | *required* | Effect name(s) to remove |
| <kbd>source</kbd> | `Item\|string` | `""` | Source of immunity (item or text) |
| <kbd>notify</kbd> | `boolean` | `true` | Post chat notification |

```js
await api.triggerEffectImmunity(target, ['impaired'], reactorToken, true);
```

</details>

<details id="checkEffectImmunities">
<summary><b><code>checkEffectImmunities</code></b> → <code>Array&lt;string&gt;</code></summary>

<br>

```js
api.checkEffectImmunities(actor, effectIdOrName, effect, state, tokens)
api.getEffectImmunityBonuses(actor, effectIdOrName, effect, state, tokens)
```

Returns an array of source names (e.g. `["Immunity Bonus", "Armor Plating"]`), empty when the actor is not immune. Test `.length`: the empty array is truthy. `getEffectImmunityBonuses` returns the bonus objects instead.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>actor</kbd> | `Actor` | *required* | The actor to check |
| <kbd>effectIdOrName</kbd> | `string` | *required* | Effect ID or name to check immunity for |
| <kbd>effect</kbd> | `ActiveEffect` | `null` | Optional effect object for additional context |
| <kbd>state</kbd> | `Object` | `null` | Optional flow state |
| <kbd>tokens</kbd> | `Object` | `{}` | `{ ownerTokenId, otherToken }`, the bearer and whoever applied the status |

Called bare it returns the unfiltered list. Most status applications have no applier, a token HUD click included, so `applyToCondition` is often skipped here.

```js
if (api.checkEffectImmunities(target.actor, 'prone').length) return;
```

</details>


---

## Global & Constant Bonuses

<details id="addGlobalBonus">
<summary><b><code>addGlobalBonus</code></b> <sup>async</sup> → <code>string</code> (Bonus ID)</summary>

<br>

```js
const bonusId = await api.addGlobalBonus(actor, bonusData, options)
```

Returns `undefined` if `actor` is falsy.

**`options` Object:**

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>duration</kbd> | `string` | `'indefinite'` | A [duration label](API_REFERENCE.md#duration-labels). A string here, unlike the effect APIs where `duration` is an object. `'constant'` goes to `addConstantBonus` |
| <kbd>durationTurns</kbd> | `number` | `1` | Origin turns until the effect ends, for `'start'` / `'end'`. See below |
| <kbd>durationRounds</kbd> | `number` | `1` | Rounds for `'roundStart'` / `'roundEnd'`, counting the current one |
| <kbd>origin</kbd> | `Token\|TokenDocument\|string` | the actor's token | Whose turns `durationTurns` counts |
| <kbd>consumption</kbd> | `ConsumptionConfig` | `null` | A [Consumption](API_REFERENCE.md#consumption) config |
| <kbd>refresh</kbd> | `boolean` | `false` | Re-add an existing bonus id in place instead of blocking: values replaced, linked effect's duration reset |
| <kbd>icon</kbd> | `string` | per bonus type | Image path for the linked effect, overriding the type's default icon |
| <kbd>forcePrototype</kbd> | `boolean` | `false` | Ignore the scene token and write the effect on the actor itself, so spawned tokens inherit it |
| <kbd>usesLeft</kbd> | `number` | `bonusData.uses` | Starting charge count. `uses` stays the max. Ignored with `duration: 'constant'`, and `0` is read as unset |

`durationTurns` counts origin turns until the effect ends:
- `0`: next matching trigger. If applied during origin's own turn with `duration: "end"`, ends at end of that same turn. With `duration: "start"`, it ends at start of the next turn. Off the origin's turn, `0` clamps to `1`.
- `1`: one full origin turn (default). With `duration: "end"` applied during origin's own turn, ends at end of origin's *next* turn.
- `n ≥ 2`: `n` origin turns.

Out of combat, `'start'` and `'end'` become indefinite. The prototype write (no scene token, or `forcePrototype`) keeps `'permanent'`, `'encounter'` and the round labels, and makes turn labels indefinite.

**`bonusData` Object:**

<details>
<summary>Core fields (all bonus types)</summary>

| Property | Type | Description |
|:---------|:-----|:------------|
| <kbd>id</kbd> | `string` | Optional custom ID |
| <kbd>name</kbd> | `string` | Display name |
| <kbd>type</kbd> | `string` | `"accuracy"`, `"difficulty"`, `"damage"`, `"stat"`, `"immunity"`, `"resistance"`, `"vulnerability"`, `"tag"`, `"range"`, `"multi"`, `"target_modifier"`, `"reroll"`, `"movement"`, `"movement_extra"`, `"action_cost"` |
| <kbd>val</kbd> | `number\|string` | Value for stat, accuracy, difficulty, tag, or range bonuses |
| <kbd>uses</kbd> | `number` | Charges. Written to the linked effect's counter, the same one `consumeEffectCharge` reads |
| <kbd>consumeOnUsage</kbd> | `boolean` | Burn 1 charge only when the bonus actually applies (still checked at roll time / immunity blocked / reroll accepted). Supported: accuracy, difficulty, damage, target_modifier, reroll, resistance, vulnerability, immunity (effect/crit/hit/miss/damage/provoke/terrain). An immunity, resistance or vulnerability charge burns where it is consulted, never on the bearer's own roll, so resistance burns at damage-apply time. Default true, except immunity, resistance and vulnerability, which default false. The `Auto-consume on:` triggers burn regardless and take precedence. |
| <kbd>frequency</kbd> | `"round" \| "turn" \| "combat"` | Applies once per round / turn / combat, then stops until the window passes. Gated with the [gate API](API_FLAGS.md#consumeGate) under the key `bonus:<id>`, burned where the bonus is actually consulted. Out of combat, gates never block, so the bonus always applies |
| <kbd>rollTypes</kbd> | `Array` | `["attack"]`, `["check"]`, etc. |
| <kbd>condition</kbd> | `string\|fn` | `(state, actor, data, context) => boolean`. **Per-bonus** gate: if false, the whole bonus is skipped. On an `immunity`, `actor` is the other party and the owner is `context.ownerTokenId`. |
| <kbd>applyToCondition</kbd> | `string\|fn` | `(target, state, reactorToken, entry) => boolean`. **Per-target** gate for `accuracy`, `difficulty`, `target_modifier` and every filtered `immunity`. `reactorToken` is the owner, `target` the Token rolled against. On an immunity `target` is the other party instead, and `entry` is `null`. Skipped, not failed, when there is no other party. Must be synchronous. Serialized via `@@fn:`, so it survives reloads. |
| <kbd>itemLids</kbd> | `Array` | LID filters |
| <kbd>applyTo</kbd> | `Array` | Token ID filters. Static, set at bonus creation. For a dynamic per-target gate, see `applyToCondition`. |
| <kbd>applyToTargetter</kbd> | `boolean` \| `"both"` | `true`: reverse direction, the bonus sits on the defender and applies to anyone rolling against it, never to the owner's own rolls. `condition` then runs in the attacker's flow (`state.actor` is the attacker, the owner is `context.ownerTokenId`) and `applyTo` filters attacker token IDs instead. How Brace grants its +1 difficulty. `"both"`: applies to the owner's own rolls and to rolls against the owner, `applyTo` filters both sides. How Type-3 Projected Shield works. Not for `stat` or `range`. |
| <kbd>tier</kbd> | `1\|2\|3` | Gate to an NPC owner tier. Unset = any. Non-NPC owners ignore it |

</details>

<details>
<summary>Immunity fields (type: "immunity")</summary>

| Property | Type | Description |
|:---------|:-----|:------------|
| <kbd>subtype</kbd> | `string` | One of the [immunity subtypes](API_REFERENCE.md#immunity-subtypes) |
| <kbd>effects</kbd> | `Array` | Only for `subtype: "effect"`. List of effect/status names (e.g. `["Prone", "Immobilized"]`) |
| <kbd>damageTypes</kbd> | `Array` | Only for `subtype: "damage"`. List of damage types (e.g. `["Energy", "Kinetic"]`). `"all"` covers every type, and `"variable"` is treated the same way. `"AoE"` covers every type of [area damage](API_REFERENCE.md#immunity-subtypes). `"all"`, `"variable"` and `"AoE"` include Infection only while the Infection integration setting is on |

`"provoke"` acts like permanent DISENGAGE. No extra fields required.

Filters honoured per subtype:

| Subtype | Honoured |
|:--------|:---------|
| `damage`, `crit`, `hit`, `miss` | `rollTypes`, `itemLids`, `condition`, `applyToCondition` |
| `effect`, `provoke` | `condition`, `applyToCondition` |

`itemLids` filters the other party's weapon. `applyTo` and `applyToTargetter` are ignored.

</details>

<details>
<summary>Resistance and vulnerability fields (type: "resistance" / "vulnerability")</summary>

| Property | Type | Description |
|:---------|:-----|:------------|
| <kbd>damageTypes</kbd> | `Array` | Same values as damage immunity, `"AoE"` included |

A `resistance` halves its types after armor. A `vulnerability` doubles them after armor, so the two cancel out on the same type. Shredded and Cannot Be Reduced remove armor and resistance, not vulnerability.

Both honour `rollTypes`, `itemLids`, `condition` and `applyToCondition`, with the roles of an immunity:

- `itemLids` filters the other party's weapon.
- `applyTo` and `applyToTargetter` are ignored.

A filtered resistance is not written to `system.resistances`, so it no longer shows as a checked resistance on the sheet. The `"AoE"` entry of a resistance is never written there either.

</details>

<details>
<summary>Movement fields (type: "movement")</summary>

| Property | Type | Description |
|:---------|:-----|:------------|
| <kbd>subtype</kbd> | `string` | `"climber"`, `"terrain_immunity"`, `"surefoot"`, `"phasing"` or `"straight_line"` |

Works like the status of the same name, with no token icon. `terrain_immunity` also brings up the dangerous terrain card, `surefoot` only waives difficult terrain. No filters are honoured. Uses and `frequency` only apply to `terrain_immunity`, spent on the dangerous terrain card.

The old immunity subtypes `elevation`, `terrain` and `obstacle` are read as `climber`, `terrain_immunity` and `phasing`, with a deprecation warning.

</details>

<details>
<summary>Movement extra fields (type: "movement_extra")</summary>

| Property | Type | Description |
|:---------|:-----|:------------|
| <kbd>subtype</kbd> | `string` | `"boost"` (default) lengthens every Boost, `"standard"` lengthens the Standard Move |
| <kbd>val</kbd> | `number \| "speed"` | Spaces added to each matching move. `"speed"` adds the token's Speed |
| <kbd>defaultOff</kbd> | `boolean` | Boost only. Opt-in: never added by itself. The ruler shows it as an orange band, and the Boost & Move card and the ask at each Boost offer it |
| <kbd>boostItem</kbd> | `string` | With `defaultOff`. Item LID or id. Using the extra activates this item, which pays its Recharge, uses and Heat. Without it, the bonus's own `uses` and `frequency` are the price |

Feeds both the ruler bands and the movement cap through
[`getMovementBands`](API_MOVEMENT.md#getMovementBands). Use it for standing effects ("your boosts are longer").
A Boost bonus with `uses` only lengthens the next Boosts, one use each.
For a one-shot on a single move use `recordMovementExtra` instead. The legacy type id `speed_boost_extra` is
read as `movement_extra` with `subtype: "boost"`.

```js
await api.ensureLinkedBonus({
    items: [item],
    bonusData: { id: `harpy_turbojets_${item.id}`, name: item.name, type: "movement_extra", subtype: "boost", val: "speed", defaultOff: true, boostItem: item.system.lid },
    addOptions: { duration: 'constant' }
});
```

</details>

<details>
<summary>Action cost fields (type: "action_cost")</summary>

| Property | Type | Description |
|:---------|:-----|:------------|
| <kbd>action</kbd> | `string` | The action's name, as on its TAH row (`"Boost"`, `"Skirmish"`, `"Lock On"`) |
| <kbd>actionKind</kbd> | `string` | Instead of `action`, any action of a kind: `"Quick"`, `"Full"`, `"Quick Tech"`, `"Full Tech"`, `"Protocol"`, `"Reaction"` |
| <kbd>cost</kbd> | `string` | `"Free"`, `"Protocol"`, `"Quick"`, `"Full"` or `"Reaction"` |
| <kbd>mode</kbd> | `string` | `"add"` (default) offers the cost as a second choice, `"replace"` replaces the action's cost |
| <kbd>heat</kbd> | `string` | Heat taken each time this cost is used: `"2"`, `"1d6"` |
| <kbd>weaponTypes</kbd> | `Array<string>` | Skirmish and Barrage only. Weapon types allowed at this cost (`["melee"]`) |
| <kbd>linkedCounter</kbd> | `{ itemId }` | Spends the item's own per-round, turn, encounter or mission counter (the one matching `frequency`) instead of a separate one |

The TAH row gets a cost menu, the detail popup a button per option. `uses` and `frequency` limit it. A `"Free"` option on a named action also gets its own row in Free Actions.

```js
await api.ensureLinkedBonus({
    items: [item],
    bonusData: { id: `everest_power_up_boost_${item.id}`, name: "Power Up", type: "action_cost", action: "Boost", cost: "Free", frequency: "turn", linkedCounter: { itemId: item.id } },
    addOptions: { duration: 'constant' }
});
```

</details>

<details>
<summary>Target modifier fields (type: "target_modifier")</summary>

| Property | Type | Description |
|:---------|:-----|:------------|
| <kbd>subtype</kbd> | `string` | Attack: `"invisible"`, `"no_invisible"`, `"no_cover"`, `"soft_cover"`, `"hard_cover"`. Damage: `"ap"`, `"half_damage"`, `"paracausal"`, `"crit"`, `"hit"`, `"miss"` |
| <kbd>applyToCondition</kbd> | `string\|fn` | Per-target gate, see the core fields. Also runs on the damage card and on each toggle. |

`"no_invisible"` forces `plugins.invisibility.data = 0` on the target, bypassing `"invisible"`.

**Example: ignore invisibility only within range 3**
```js
await api.addConstantBonus(actor, {
    id: 'lesser-sight',
    name: 'Lesser Sight',
    type: 'target_modifier',
    subtype: 'no_invisible',
    applyToCondition: (target, state, reactorToken) => {
        const api = game.modules.get('lancer-automations')?.api;
        return api?.getTokenDistance(reactorToken, target) <= 3
            && target?.actor?.effects?.some(e => e.statuses?.has('invisible'));
    }
});
```

</details>

<details>
<summary>Tag fields (type: "tag")</summary>

| Property | Type | Description |
|:---------|:-----|:------------|
| <kbd>tagId</kbd> | `string` | Tag LID to add, override or remove (e.g. `"tg_inaccurate"`) |
| <kbd>tagName</kbd> | `string` | Display name, used only when the tag is added new |
| <kbd>tagMode</kbd> | `string` | `"add"` adds `val` to the tag's value, `"override"` sets it |
| <kbd>removeTag</kbd> | `boolean` | If true, negates the tag instead of adding it |

</details>

<details>
<summary>Range fields (type: "range")</summary>

| Property | Type | Description |
|:---------|:-----|:------------|
| <kbd>rangeType</kbd> | `string` | `"Range"`, `"Threat"`, `"Line"`, `"Blast"`, `"Burst"`, `"Cone"` |
| <kbd>rangeMode</kbd> | `string` | `"add"` (default, accepts negative val), `"override"` (set existing or create), or `"change"` (replace all ranges with a single entry) |

</details>

<details>
<summary>Reroll fields (type: "reroll")</summary>

| Property | Type | Description |
|:---------|:-----|:------------|
| <kbd>subtype</kbd> | `string` | `"retry"` (default), `"highest"`, `"lowest"`, or `"choose"`. See resolution table below. |
| <kbd>rollTypes</kbd> | `Array<string>` | `"attackRoll"`, `"techAttackRoll"`, `"damageRoll"`, `"skillRoll"`, `"structureRoll"`, `"stressRoll"`. Empty = all. |

Offered via a choice card before `onRoll` fires. Consumed only on **Use** (Keep leaves the charge). `frequency` burns on Use as well.

Filters honoured: `itemLids`, `itemId`, `condition`, `frequency`. `itemLids` / `itemId` match the rolling item, so they never pass on skill, structure or stress rolls. `applyTo`, `applyToTargetter` and `applyToCondition` are ignored.

| Subtype | Resolution after the alt roll runs |
|:--------|:-----------------------------------|
| `"retry"` | Replace original with the alt (current default behavior). |
| `"highest"` | Auto-keep `max(originalTotal, altTotal)`. Stacking gives best-of-N+1. |
| `"lowest"`  | Auto-keep `min(originalTotal, altTotal)`. Stacking gives worst-of-N+1. |
| `"choose"`  | Second card prompts `Original (X)` / `Alt (Y)` and the user picks. |

**Stacking:** when an actor has multiple `reroll` bonuses matching a roll, they fire sequentially, each operating on the *current* total. Candidates are sorted by subtype priority (`retry` → `highest`/`lowest` → `choose`). Damage rolls deep-snapshot `damage_results`/`reliable_results`/`targets`, so "keep original" restores the full breakdown.

</details>

<details>
<summary>Multi / Damage fields</summary>

| Property | Type | Description |
|:---------|:-----|:------------|
| <kbd>bonuses</kbd> | `Array` | Only for `type: "multi"`. Array of sub-bonus objects. |
| <kbd>damage</kbd> | `Array` | Damage bonus. Shape depends on `damageMode`: `[{ type, val }]` for `add`/`add_base`/`replace`, `[{ from, to }]` for `change_type` (use `from: "all"` as a fallback catch-all, and specific `from` types win over `"all"`). |
| <kbd>damageMode</kbd> | `string` | `"add"` (default, adds bonus damage rows in the Bonus Damage section), `"add_base"` (appends extra damage rows to the weapon's Base Damage), `"replace"` (weapon's base damage is fully replaced), `"change_type"` (weapon's damage values kept, types remapped). All modes except `add` are actor-wide only. `applyTo` is stripped on save for those. |
| <kbd>stat</kbd> | `string` | Property path (e.g. `system.hp.max`) |
| <kbd>statMode</kbd> | `string` | `"add"` (default, adds `val` to the current stat) or `"replace"` (sets the stat to `val`). Reversal preserves any damage / healing taken during the effect (delta-based, see [`statDirect`](API_REFERENCE.md#effect-flags)). |

</details>

</details>

<details id="removeGlobalBonus">
<summary><b><code>removeGlobalBonus</code></b> <sup>async</sup> → <code>boolean</code></summary>

<br>

```js
await api.removeGlobalBonus(actor, bonusIdOrPredicate, skipEffectRemoval)
```

Removes one or more global bonuses from an actor. Also deletes linked active effects unless `skipEffectRemoval` is true.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>actor</kbd> | `Actor` | *required* | The actor to modify |
| <kbd>bonusIdOrPredicate</kbd> | `string\|((bonus) => boolean)` | *required* | Bonus ID string, or predicate `(bonus) => boolean` to match multiple |
| <kbd>skipEffectRemoval</kbd> | `boolean` | `false` | If true, keeps the linked active effects |

**Example:**
```js
await api.removeGlobalBonus(actor, "defense-net-abc123");

await api.removeGlobalBonus(token.actor, b => b.context?.ownerTokenId === reactorToken.id);
```

</details>

<details id="getGlobalBonuses">
<summary><b><code>getGlobalBonuses</code></b> → <code>any[]</code><br><b><code>getGlobalBonus</code></b> → <code>object|null</code></summary>

<br>

```js
const all    = api.getGlobalBonuses(actor)        // → Array<BonusData> (empty if falsy)
const single = api.getGlobalBonus(actor, bonusId)  // → BonusData | null
```

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>actor</kbd> | `Actor` | The actor to inspect |
| <kbd>bonusId</kbd> | `string` | The bonus ID (for `getGlobalBonus` only) |

`getGlobalBonuses` drops bonuses gated to a `tier` other than the NPC owner's. `getGlobalBonus` does not: a by-id lookup returns the bonus whatever its tier gate.

```js
const bonus = api.getGlobalBonus(actor, 'lightning-reflexes');
```

</details>

<details id="isBonusUsedInFlow">
<summary><b><code>isBonusUsedInFlow</code></b> → <code>boolean</code></summary>

<br>

```js
api.isBonusUsedInFlow(flowState, bonusId)
```

True when the bonus applied to this roll: collected by the flow, not unticked in the roll HUD, and for an `applyTo` bonus, aimed at a matching target. Same check that spends `uses` and frequency after the roll. Read it once the roll HUD is confirmed, e.g. from `onAttack`.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>flowState</kbd> | `FlowState` | `triggerData.flowState` |
| <kbd>bonusId</kbd> | `string` | The bonus ID |

```js
if (api.isBonusUsedInFlow(triggerData.flowState, `projected_shield_${item.id}`))
    await api.actionFX.playBarrierFX(triggerData.triggeringToken, reactorToken);
```

</details>

<details id="addConstantBonus">
<summary><b><code>addConstantBonus</code></b> <sup>async</sup> → <code>Promise&lt;void&gt;</code><br><b><code>getConstantBonuses</code></b> → <code>any[]</code><br><b><code>removeConstantBonus</code></b> <sup>async</sup> → <code>Promise&lt;void&gt;</code></summary>

<br>

```js
await api.addConstantBonus(actor, bonusData)              // same bonusData shape as addGlobalBonus
const bonuses = api.getConstantBonuses(actor)              // → Array<BonusData> (empty if falsy)
await api.removeConstantBonus(actor, bonusIdOrPredicate)   // string ID or predicate
```

Constant bonuses are permanent (stored in flags, not linked to an active effect). Auto-generates an `id` if not provided. `getConstantBonuses` drops bonuses gated to a `tier` other than the NPC owner's.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>target</kbd> / <kbd>actor</kbd> | `Actor` | The actor to modify/inspect |
| <kbd>bonusData</kbd> | `Object` | Same shape as `addGlobalBonus` |
| <kbd>bonusIdOrPredicate</kbd> | `string\|((bonus) => boolean)` | Bonus ID or predicate `(bonus) => boolean` |

> When the target is an **item** or a **prototype actor**, use `linkBonusToItem` / `linkBonusToActor` instead.

```js
await api.addConstantBonus(actor, { name: 'Core Power', type: 'accuracy', val: 1, rollTypes: ['attack'] });
await api.removeConstantBonus(actor, (b) => b.name === 'Core Power');
```

</details>

---

## Attach to items and prototype actors

Statuses and bonuses can be attached directly to an **item** or a **prototype actor** instead of a token. The entry lives on the source doc, and applies to the token's actor on item-add, token-spawn, or re-enable. It's cleaned up on remove / destroy / disable. Charges persist across the cycle.

<details id="linkEffectToItem">
<summary><b><code>linkEffectToItem</code></b><br><b><code>linkEffectToActor</code></b><br><b><code>ensureLinkedEffect</code></b> <sup>async</sup> → <code>Array</code></summary>

<br>

```js
await api.linkEffectToItem({ items, effectNames, note, duration }, extraOptions)
await api.linkEffectToActor({ actors, effectNames, note, duration }, extraOptions)
await api.ensureLinkedEffect({ items, effectNames, note, duration }, extraOptions)  // idempotent
```

Attaches a status to each source doc. Fires immediately on any active tokens.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| **inside `options`** | | | |
| <kbd>items</kbd> / <kbd>actors</kbd> | `Array` | *required* | Source docs |
| <kbd>effectNames</kbd> | `string\|Object\|Array` | *required* | Same shape as `applyEffectsToTokens` |
| <kbd>note</kbd> | `string` | `""` | Flavor note |
| <kbd>duration</kbd> | `Object` | `{}` (permanent) | `{ label, turns?, rounds? }` |

`extraOptions` keys are stored on the source template, where `ensureLinkedEffect` matches on them. They are not copied to the effects created from the template, except `changes`. `extraOptions.tier` (1-3) gates materialization to NPC owners of that tier.

`ensureLinkedEffect` is `linkEffectToItem` that skips effects the item already carries as a template (match = effect name + every `extraOptions` flag). The onInit way to link: no hand-written guard needed.

```js
await api.ensureLinkedEffect({ items: [item], effectNames: ['resistance_kinetic'] });
```

</details>

<details id="unlinkEffectFromItem">
<summary><b><code>unlinkEffectFromItem</code></b><br><b><code>unlinkEffectFromActor</code></b> <sup>async</sup> → <code>Array</code></summary>

<br>

```js
await api.unlinkEffectFromItem({ items, effectName, extraFlags })
await api.unlinkEffectFromActor({ actors, effectName, extraFlags })
```

Removes the entry from the source doc. Every effect that came from it is removed from active tokens too.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| **inside `options`** | | | |
| <kbd>items</kbd> / <kbd>actors</kbd> | `Item[]` / `Actor[]` | `[]` | Source docs to unlink from |
| <kbd>effectName</kbd> | `string` | `""` | Name of the linked effect |
| <kbd>extraFlags</kbd> | `Object` | `null` | Must match the linked entry's flags |

```js
await api.unlinkEffectFromItem({ items: [item], effectName: 'resistance_kinetic' });
```

</details>

<details id="linkBonusToItem">
<summary><b><code>linkBonusToItem</code></b><br><b><code>linkBonusToActor</code></b><br><b><code>ensureLinkedBonus</code></b> <sup>async</sup> → <code>Array</code></summary>

<br>

```js
await api.linkBonusToItem({ items, bonusData, addOptions }, extraOptions)
await api.linkBonusToActor({ actors, bonusData, addOptions }, extraOptions)
await api.ensureLinkedBonus({ items, bonusData, addOptions }, extraOptions)  // idempotent, needs bonusData.id
```

Attaches a bonus to each source doc. Applies immediately on active tokens. Each call returns one `{ item, templateId }` (or `{ actor, templateId }`) pair per source doc. Keep the `templateId`, it is what `unlinkBonusFromItem` / `unlinkBonusFromActor` take.

The `duration` in `addOptions` decides how it shows up:

- `'constant'`: passive, invisible, no token icon (same as `addConstantBonus`).
- anything else (`'permanent'`, `'indefinite'`, `'end'`, `'start'`, `'roundEnd'`, `'roundStart'`, `'encounter'`): full bonus with icon, uses / consumption, and duration tracking (same as `addGlobalBonus`).

`bonusData` and `addOptions` shapes match `addGlobalBonus`.

`ensureLinkedBonus` is `linkBonusToItem` that skips items already carrying a template with the same `bonusData.id`. The onInit way to link a bonus.

```js
await api.ensureLinkedBonus({ items: [item], bonusData: { id: 'smart-rounds', type: 'accuracy', val: 1, rollTypes: ['attack'] } });
```

</details>

<details id="unlinkBonusFromItem">
<summary><b><code>unlinkBonusFromItem</code></b><br><b><code>unlinkBonusFromActor</code></b> <sup>async</sup> → <code>Array</code></summary>

<br>

```js
await api.unlinkBonusFromItem({ items, templateId })
await api.unlinkBonusFromActor({ actors, templateId })
```

Removes the entry from the source doc. Every bonus that came from it is removed from active tokens too. Charge counts are saved back to the source first, so a re-link picks them back up.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| **inside `options`** | | | |
| <kbd>items</kbd> / <kbd>actors</kbd> | `Item[]` / `Actor[]` | `[]` | Source docs to unlink from |
| <kbd>templateId</kbd> | `string` | *required* | The id of the link itself, from the `link*` call's return value |

`templateId` is generated per link, not taken from `bonusData.id`. Passing `bonusData.id` matches nothing and the call is a silent no-op. When you no longer hold the return value, read it off the source with `getLinkedBonuses`.

```js
const [{ templateId }] = await api.linkBonusToItem({ items: [item], bonusData: { id: 'smart-rounds', type: 'accuracy', val: 1 } });
await api.unlinkBonusFromItem({ items: [item], templateId });

const template = api.getLinkedBonuses(item).find(t => t.bonusData?.id === 'smart-rounds');
await api.unlinkBonusFromItem({ items: [item], templateId: template.id });
```

</details>

<details id="getLinkedEffects">
<summary><b><code>getLinkedEffects</code></b> → <code>any[]</code><br><b><code>getLinkedBonuses</code></b> → <code>any[]</code></summary>

<br>

```js
api.getLinkedEffects(source)   // → ActiveEffect[]  status templates on Item or Actor
api.getLinkedBonuses(source)   // → Object[]        bonus templates on Item or Actor
```

**Params:** <kbd>source</kbd> `Item|Actor`

Returns the LINKED entries only, not merged with runtime state on the actor. A bonus entry is `{ id, bonusData, addOptions }`, where `id` is the link's `templateId` and the bonus you passed in is under `bonusData`.

```js
const hasTemplate = api.getLinkedBonuses(item).some(t => t.bonusData?.id === 'smart-rounds');
```

</details>

<details>
<summary>Manual apply / cleanup helpers <sup>all async</sup></summary>

<br>

```js
await api.applyItemTemplatesToTokens(item, tokens)         // apply the item's statuses to given tokens
await api.applyActorTemplatesToTokens(actor, tokens)       // apply the actor's statuses to given tokens
await api.applyItemBonusTemplatesToTokens(item, tokens)    // apply the item's bonuses
await api.applyActorBonusTemplatesToTokens(actor, tokens)  // apply the actor's bonuses
await api.cleanupItemBonusesFromActor(item, actor)          // remove bonuses that came from this item
await api.cleanupActorBonusesFromTokens(actor)              // remove bonuses that came from this actor
```

The lifecycle hooks call these for you. Only reach for them if you need to force a pass from custom code. All safe to call repeatedly, they skip anything already applied.

Args: `item`/`actor` source doc. The `apply*` helpers also take `tokens` (`Array<Token|TokenDocument>`). `cleanupItemBonusesFromActor(item, actor)` and `cleanupActorBonusesFromTokens(actor)`.

</details>

---

## Flow State Data Injection

During an active flow (attack, check, etc.), `triggerData` contains a `flowState` object. Inject ephemeral bonuses or share variables across triggers for the flow's lifespan.

<details>
<summary><b><code>flowState.injectBonus</code></b><br><b><code>flowState.injectFlowExtraData</code></b><br><b><code>flowState.getFlowExtraData</code></b></summary>

<br>

```js
triggerData.flowState.injectBonus(bonus)            // add ephemeral bonus to current flow
triggerData.flowState.injectFlowExtraData(extraData) // merge into state.la_extraData
triggerData.flowState.getFlowExtraData()             // read la_extraData
```

- **`injectBonus`**: ephemeral bonus (e.g. an accuracy bonus) applied to this flow's rolls, discarded when the flow completes.
- **`injectFlowExtraData`**: merges into `state.la_extraData`, passing variables between trigger phases (e.g. `onHit` to `onDamage`).
- **`getFlowExtraData`**: reads `la_extraData` back.

</details>

<details id="injectBonusToFlowState">
<summary><b><code>injectBonusToFlowState</code></b> <sup>async</sup> → <code>Promise&lt;void&gt;</code></summary>

<br>

```js
await api.injectBonusToFlowState(state, bonus)
```

The standalone form of `flowState.injectBonus`, for when you hold the flow state rather than a `triggerData`. Pushes the bonus onto `state.la_extraData.flow_bonus`, generating an `id` if you didn't supply one. Does nothing if `state` is missing.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>state</kbd> | `Object` | The flow state, e.g. `triggerData.flowState` |
| <kbd>bonus</kbd> | `Object` | Same shape as `addGlobalBonus`. Gets an `id` if absent |

```js
await api.injectBonusToFlowState(triggerData.flowState, {
    id: `lightning-reflexes-${reactorToken.id}`,
    name: 'Lightning Reflexes',
    type: 'immunity',
    subtype: 'hit'
});
```

</details>

---

## Immunity, Resistance and Vulnerability Queries

<details id="getImmunityBonuses">
<summary><b><code>getImmunityBonuses</code></b><br><b><code>getResistanceBonuses</code></b><br><b><code>getVulnerabilityBonuses</code></b><br><b><code>getMovementBonuses</code></b> → <code>any[]</code><br><b><code>checkDamageResistances</code></b><br><b><code>checkDamageVulnerabilities</code></b> → <code>string[]</code><br><b><code>applyDamageImmunities</code></b> → <code>Array&lt;{ type: string; val: any }&gt;</code><br><b><code>consumeResistanceUse</code></b><br><b><code>consumeVulnerabilityUse</code></b><br><b><code>consumeMovementUse</code></b> <sup>async</sup> → <code>boolean</code></summary>

<br>

```js
api.getImmunityBonuses(actor, subtype?, state)                        // → Array<object>
api.getResistanceBonuses(actor, state)                                // → Array<object>
api.getVulnerabilityBonuses(actor, state)                             // → Array<object>
api.checkDamageResistances(actor, damageType, allowedIds, aoe)        // → Array<string>
api.checkDamageVulnerabilities(actor, damageType, allowedIds, aoe)    // → Array<string>
api.applyDamageImmunities(actor, damages, state, bonuses, aoe)        // → Array<object>
await api.consumeResistanceUse(actor, state, { damageTypes, bonuses, aoe })
await api.consumeVulnerabilityUse(actor, state, { damageTypes, bonuses, aoe })
```

**Params:** <kbd>actor</kbd> `Actor | Token` · <kbd>subtype</kbd> `string` immunity subtype, omit for all · <kbd>damageType</kbd> `string` · <kbd>damages</kbd> `Array<{type, val}>`

| Function | Description |
|:---------|:------------|
| `getImmunityBonuses` | Returns the actor's immunity bonuses of the given [subtype](API_REFERENCE.md#immunity-subtypes), or every immunity bonus when <kbd>subtype</kbd> is omitted. A Token resolves to its actor. Unknown subtypes log a console warning. **No filters are applied**, so this is the raw list. |
| `getResistanceBonuses`, `getVulnerabilityBonuses` | The actor's resistance or vulnerability bonuses, raw like `getImmunityBonuses`. |
| `checkDamageResistances` | Source **names** of the resistance bonuses matching the damage type, not the bonus objects. Empty when there is no resistance. <kbd>allowedIds</kbd> (`string[]`, default `null`) keeps a bonus with filters only when its id is listed, which is how a decision made during the damage flow reaches apply time. `null` filters nothing. <kbd>aoe</kbd> (`boolean`, default `false`) lets `"AoE"` entries match. |
| `checkDamageVulnerabilities` | Same as `checkDamageResistances`, for vulnerability bonuses. |
| `consumeResistanceUse`, `consumeVulnerabilityUse` | Burn the frequency gate and, with `consumeOnUsage`, one charge of the matching bonuses. <kbd>damageTypes</kbd> keeps the bonuses covering one of these types, <kbd>bonuses</kbd> supplies a prefiltered list, <kbd>aoe</kbd> lets `"AoE"` entries match. `true` when something was spent. |
| `applyDamageImmunities` | Takes an array of damage objects `{type, val}` and returns a copy with the immune types zeroed. Both `val` and `amount` are zeroed where present. With no immunities it returns the array it was given, not a copy. <kbd>bonuses</kbd> (`object[]`, default `null`) supplies a prefiltered list instead of re-reading the flags. <kbd>aoe</kbd> (`boolean`, default `false`) lets `"AoE"` entries zero every type. |

`getImmunityBonuses` takes <kbd>state</kbd> only to fold in flow-scoped bonuses. To apply a bonus's own filters, use one of the three helpers below.

```js
api.getMovementBonuses(actor, subtype?, state)                        // → Array<object>
await api.consumeMovementUse(actor, subtype, state, { bonuses })      // → boolean
```

`getMovementBonuses` returns the actor's [movement bonuses](#addGlobalBonus) of one subtype, or all of them, raw like `getImmunityBonuses`. `consumeMovementUse` burns their frequency gate and, with `consumeOnUsage`, one charge. `true` when something was spent.

```js
const resist = api.checkDamageResistances(target.actor, 'Energy');
if (resist.length) console.log(`Resisted by ${resist.join(', ')}`);
```

</details>

<details id="getApplicableImmunityBonuses">
<summary><b><code>getApplicableImmunityBonuses</code></b><br><b><code>getAttackImmunityBonuses</code></b><br><b><code>getGateImmunityBonuses</code></b> → <code>any[]</code></summary>

<br>

```js
api.getApplicableImmunityBonuses(actor, subtype, state, { flowType, ownerTokenId, otherToken })
api.getAttackImmunityBonuses(actor, subtype, attackerActor, state, { defenderToken, attackerToken })
api.getGateImmunityBonuses(actor, subtype, { ownerToken, otherToken, state })
```

`getImmunityBonuses` minus the bonuses their own filters reject.

| Function | Use |
|:---------|:----|
| `getApplicableImmunityBonuses` | Inside a flow. Runs every filter. <kbd>flowType</kbd> picks the tag set (default `"damage"`). |
| `getAttackImmunityBonuses` | `crit`, `hit`, `miss`. Adds `flowType: "attack"` and rebinds `state.actor` to the attacker. |
| `getGateImmunityBonuses` | Outside a flow, for `effect` and `provoke`. Runs only the two code fields, `condition` and `applyToCondition`. |

<kbd>ownerToken</kbd> is the bearer and becomes `reactorToken`. <kbd>otherToken</kbd> becomes `applyToCondition`'s `target`.

Missing context skips a gate rather than failing it. With no context at all, the raw list comes back unfiltered.

```js
const immune = api.getAttackImmunityBonuses(target.actor, 'crit', state.actor, state, {
    defenderToken: target,
    attackerToken: attacker
});
if (immune.length)
    await api.consumeImmunityUse(target.actor, 'crit', state, { bonuses: immune });
```

</details>

<details id="hasCritImmunity">
<summary><b><code>hasCritImmunity</code></b><br><b><code>hasHitImmunity</code></b><br><b><code>hasMissImmunity</code></b> <sup>async</sup> → <code>boolean</code></summary>

<br>

```js
await api.hasCritImmunity(actor, attackerActor, state, tokens)
await api.hasHitImmunity(actor, attackerActor, state, tokens)
await api.hasMissImmunity(actor, attackerActor, state, tokens)
```

Returns `true` if the actor has any applicable immunity bonus of the corresponding subtype. Thin wrappers over [`getAttackImmunityBonuses`](#getApplicableImmunityBonuses), which returns the bonuses themselves when you need to burn the right charge.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>actor</kbd> | `Actor` | *required* | The actor to check |
| <kbd>attackerActor</kbd> | `Actor` | `null` | The attacker. Without it nothing is filtered and any bonus counts |
| <kbd>state</kbd> | `Object` | `null` | Optional flow state |
| <kbd>tokens</kbd> | `Object` | `{}` | `{ defenderToken, attackerToken }`. Needed for `condition` to reach `reactorToken` and for `applyToCondition` to run at all |

```js
if (await api.hasHitImmunity(target.actor, attackerActor, triggerData.flowState)) return;
```

</details>
