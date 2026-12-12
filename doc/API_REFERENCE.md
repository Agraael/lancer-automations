# API Reference

[← Back to Home](index.md)

## Documentation Files

| File | Contents |
|------|----------|
| **[Automation System](AUTOMATION_SYSTEM.md)** | How the automation engine works: trigger lifecycle, filters, callbacks, activation modes, sockets, cancel/modify, flow injection, registration, caches |
| **[Combat API](API_COMBAT.md)** | Combat & execution flows, weapon/item details |
| **[Spatial API](API_SPATIAL.md)** | Distance & grid math, coordinate helpers, faction/disposition, cell data, debug overlays |
| **[Effects API](API_EFFECTS.md)** | Status effect management, global/constant bonuses, immunities, flow state injection |
| **[Interactive API](API_INTERACTIVE.md)** | Token picker, zones, knockback, choice/vote cards, deployables, thrown weapons, hard cover |
| **[Items API](API_ITEMS.md)** | Item tags, resource management, activated items, auto-consume config |
| **[Flags API](API_FLAGS.md)** | Item/token/actor flags, once-per-round/turn gates, flow flags |
| **[HUD API](API_HUD.md)** | Extra actions, action locks, and combat overlays in the Token Action HUD, world clocks |
| **[Movement API](API_MOVEMENT.md)** | Movement tracking, history, movement cap |
| **[Token Display API](API_TOKEN_DISPLAY.md)** | Extra token stat bars |
| **[API How-To](API_HOWTO.md)** | Registration, user helpers, how-tos, Grid-Aware Auras wrapper |
| **[Macros](MACROS.md)** | The shipped `L.A -` macro compendium |

---

## Accessing the API

```javascript
const api = game.modules.get('lancer-automations').api;
```

Or via hook:
```javascript
Hooks.on('lancer-automations.ready', (api) => {
});
```

---

## Fundamentals

### Shared Types

Source: [`scripts/typing/types.d.ts`](../scripts/typing/types.d.ts).

<details id="CancelFunction">
<summary><b><code>CancelFunction</code></b> → <code>Promise&lt;void&gt;</code></summary>

<br>

```ts
(reasonText?, title?, allowConfirm?, userIdControl?, preConfirm?, postChoice?, opts?) => Promise<void>
.wait(): Promise<void>
```

Used by `cancelAttack`, `cancelTechAttack`, `cancelCheck`, `cancelAction`, `cancelChange`, `cancelStructure`, `cancelStress`, `cancelStructureOutcome`, `cancelStressOutcome`. Aborts synchronously, so call it before any `await` in your `activationCode`.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>reasonText</kbd> | `string` | per-trigger | Card description |
| <kbd>title</kbd> | `string` | per-trigger | Card header |
| <kbd>allowConfirm</kbd> | `boolean` | `true` | `false` cancels with no card |
| <kbd>userIdControl</kbd> | `string \| string[] \| null` | `null` | Who sees the card. `null` = active GM |
| <kbd>preConfirm</kbd> | `(() => Promise<boolean>) \| null` | `null` | Asked first. Truthy lets the confirmation card proceed. The ignore path runs only when every registered `preConfirm` returns falsy |
| <kbd>postChoice</kbd> | `((chose: boolean) => Promise<void>) \| null` | `null` | `chose` is `true` if it stayed cancelled |
| <kbd>opts</kbd> | `{ item?, originToken?, relatedToken? }` | `{}` | Documents shown on the card |

The ignore path re-runs the original action. Reactors already in `_cancelledBy` are skipped on the redo, so a reactor that already cancelled is not asked again. `.wait()` resolves after the card and any redo.

`cancelStructureOutcome` and `cancelStressOutcome` are the exception. They render no Ignore choice, and their ignore path does nothing.

</details>

<details id="CancelMoveFunction">
<summary><b><code>CancelMoveFunction</code></b><br><b><code>ChangeMoveFunction</code></b> → <code>Promise&lt;void&gt;</code></summary>

<br>

```ts
cancelTriggeredMove(reasonText?, allowConfirm?, userIdControl?, preConfirm?, postChoice?, opts?)
changeTriggeredMove(position: {x: number, y: number}, extraData?, reasonText?, allowConfirm?, userIdControl?, preConfirm?, postChoice?, opts?)
```

`CancelFunction` params minus `title`. A rerouted move is a new move, so reactors may evaluate it again.

</details>

<details id="ModifyValueFunction">
<summary><b><code>ModifyValueFunction</code></b><br><b><code>RerollFunction</code></b><br><b><code>ChangeRollFunction</code></b> → <code>Promise&lt;void&gt;</code></summary>

<br>

```ts
modifyHpChange(newValue: number, reasonText?, allowConfirm?, userIdControl?, preConfirm?, postChoice?, opts?)
modifyHeatChange(newValue: number, ...same)
modifyRoll(newTotal: number) => void
reroll(reasonText?, subtype?, title?, allowConfirm?, userIdControl?, opts?)
changeRoll(newTotal: number, reasonText?, title?, allowConfirm?, userIdControl?, preConfirm?, postChoice?, opts?)
```

`modifyHpChange` and `modifyHeatChange` both expose `.wait()`. `modifyRoll` is structure/stress only and shows no card. `subtype` defaults to `'retry'`.

Trailing params behave as on `CancelFunction` for `modifyHpChange`, `modifyHeatChange` and `changeRoll`. `reroll` has no positional `preConfirm` / `postChoice` slots, pass them inside `opts`.

</details>

<details id="ActivationCallback">
<summary><b><code>ActivationCallback</code></b> - shape of <code>evaluate</code> and <code>activationCode</code></summary>

<br>

```ts
(triggerType: TriggerType, triggerData: TriggerData, reactorToken: Token,
 item: Item | null, activationName: string, api: LancerAutomationsAPI) => any
```

`item` is `null` for general automations.

</details>

<details id="actionData">
<summary><b><code>actionData</code></b><br><b><code>flowState</code></b> - the recurring payload objects</summary>

<br>

| `actionData` field | Type |
|:------|:-----|
| <kbd>type</kbd> | `string` (`"action"` / `"attack"` for a basic attack / `"weapon"` / `"tech"` / `"damage"`) |
| <kbd>title</kbd> | `string` |
| <kbd>action</kbd> | `{ name: string, activation: string }` on `"action"`, `{ name: string }` on the others |
| <kbd>detail</kbd> | `string` |
| <kbd>tags</kbd> | `Array<{ lid: string, val?: string }>` |
| <kbd>attack_type</kbd> | `string`, `"attack"` / `"weapon"` / `"damage"` only |
| <kbd>isInvade</kbd> | `boolean`, `"tech"` only |
| <kbd>deployable</kbd> | `{ actor: Actor, lid: string } \| null`, `"action"` only |
| <kbd>flowState</kbd> | `FlowState` |

`flowState` is the Lancer flow `state`: `state.data` (e.g. `data.damage`, `data.bonus_damage`), `state.la_extraData`, `state.injectFlowExtraData(obj)`, `state.getFlowExtraData()`, `state.actor`, `state.item`.

</details>

<br>

### Trigger Types & Data

Every trigger passes a data object:

- All objects receive `distanceToTrigger` and `canTriggerReaction` (reactor to triggering token).
- Cancellable triggers also get `_cancelledBy`.
- Attack-carrying triggers also get `isRangedAttack()`. Item-less basic attacks report Melee, but `isRangedAttack()` counts them as ranged past 1 hex from every target.

`Tag` is `{ lid: string, val?: string }`. `ActionData` and `FlowState` are defined above.

---

#### Attack Triggers

<details id="onInitAttack"><summary><b><code>onInitAttack</code></b> - attack initiated, before Attack HUD</summary>

```js
{
    triggeringToken: Token,
    weapon: Item,
    targets: Array<Token>,
    actionName: string,
    tags: Array<Tag>,
    actionData: ActionData,
    cancelAttack: CancelFunction,
    flowState: FlowState
}
```

</details>

<details id="onAttack"><summary><b><code>onAttack</code></b> - attack HUD confirmed, before the roll</summary>

```js
{
    triggeringToken: Token,
    weapon: Item,
    targets: Array<Token>,
    attackType: string,
    actionName: string,
    tags: Array<Tag>,
    actionData: ActionData,
    flowState: FlowState
}
```

</details>

<details id="onHit"><summary><b><code>onHit</code></b> - attack hit</summary>

```js
{
    triggeringToken: Token,
    weapon: Item,
    targets: Array<{ target: Token, roll: Roll, crit: boolean }>,
    attackType: string,
    actionName: string,
    tags: Array<Tag>,
    actionData: ActionData,
    flowState: FlowState
}
```

</details>

<details id="onMiss"><summary><b><code>onMiss</code></b> - attack missed</summary>

```js
{
    triggeringToken: Token,
    weapon: Item,
    targets: Array<{ target: Token, roll: Roll }>,
    attackType: string,
    actionName: string,
    tags: Array<Tag>,
    actionData: ActionData,
    flowState: FlowState
}
```

</details>

<details id="onPreDamage"><summary><b><code>onPreDamage</code></b> - once per damage roll, before the damage HUD builds</summary>

Mutate `triggerData.flowState.data.damage` or `.bonus_damage` to alter base damage types/values before the player rolls.

```js
{
    triggeringToken: Token,
    weapon: Item,
    targets: Array<Token>,
    hitTokens: Array<Token>,
    attackType: string,
    actionName: string,
    tags: Array<Tag>,
    actionData: ActionData,
    cancelDamage: CancelFunction,
    flowState: FlowState
}
```

`cancelDamage` aborts the whole damage roll, so no damage card is printed. It is flow-wide, not per target: to spare one target of several, set that entry's `hit` to `false` in `flowState.data.hit_results` instead.

</details>

<details id="onDamage"><summary><b><code>onDamage</code></b> - damage rolled, per target, before the card prints (HP unchanged, see `onHpLoss`)</summary>

```js
{
    triggeringToken: Token,
    weapon: Item,
    target: Token,
    damages: Array<number>,
    types: Array<string>,
    isCrit: boolean,
    isHit: boolean,
    attackType: string,
    actionName: string,
    tags: Array<Tag>,
    actionData: ActionData,
    flowState: FlowState
}
```

</details>

---

#### Tech Triggers

<details id="onInitTechAttack"><summary><b><code>onInitTechAttack</code></b> - before Tech HUD</summary>

```js
{
    triggeringToken: Token,
    techItem: Item,
    targets: Array<Token>,
    actionName: string,
    isInvade: boolean,
    tags: Array<Tag>,
    actionData: ActionData,
    cancelTechAttack: CancelFunction,
    flowState: FlowState
}
```

</details>

<details id="onTechAttack"><summary><b><code>onTechAttack</code></b> - tech HUD confirmed, before the roll</summary>

```js
{
    triggeringToken: Token,
    techItem: Item,
    targets: Array<Token>,
    actionName: string,
    isInvade: boolean,
    tags: Array<Tag>,
    actionData: ActionData,
    flowState: FlowState
}
```

</details>

<details id="onTechHit"><summary><b><code>onTechHit</code></b> - tech attack hit</summary>

```js
{
    triggeringToken: Token,
    techItem: Item,
    targets: Array<{ target: Token, roll: Roll, crit: boolean }>,
    actionName: string,
    isInvade: boolean,
    tags: Array<Tag>,
    actionData: ActionData,
    flowState: FlowState
}
```

</details>

<details id="onTechMiss"><summary><b><code>onTechMiss</code></b> - tech attack missed</summary>

```js
{
    triggeringToken: Token,
    techItem: Item,
    targets: Array<{ target: Token, roll: Roll }>,
    actionName: string,
    isInvade: boolean,
    tags: Array<Tag>,
    actionData: ActionData,
    flowState: FlowState
}
```

</details>

<details id="onInvadeHit"><summary><b><code>onInvadeHit</code></b> - a chosen invade landed</summary>

```js
{
    triggeringToken: Token,
    techItem: Item | null,
    targets: Array<{ target: Token, roll: Roll, crit: boolean }>,
    actionName: string,
    isInvade: true,
    tags: Array<Tag>,
    actionData: ActionData,
    flowState: FlowState
}
```

Fires after the Invade roll, once per chosen invade, with the hit targets that got it. `techItem` is the invade's item, `null` for Fragment Signal. It does not fire for a missed target, or when the invade could not be spent (destroyed, out of uses, uncharged). Pilot and deployable invades pick before the roll and never fire it.

`onTechHit` still fires on the Invade roll itself, with no item. Automations on an invade option go on `onInvadeHit`.

</details>

---

#### Movement Triggers

<details id="onPreMove"><summary><b><code>onPreMove</code></b> - before movement is finalized</summary>

```js
{
    triggeringToken: Token,
    distanceToMove: number,
    elevationToMove: number,
    startPos: { x, y },
    endPos: { x, y },
    isDrag: boolean,
    moveInfo: {
        isInvoluntary: boolean,
        isTeleport: boolean,
        isUndo: boolean,
        isModified: boolean,
        pathHexes: Array<{ x, y, cx, cy, isHistory, hexes }>
    },
    cancel: () => void,
    cancelTriggeredMove: CancelMoveFunction,
    changeTriggeredMove: ChangeMoveFunction
}
```

</details>

<details id="onMove"><summary><b><code>onMove</code></b> - movement completed</summary>

```js
{
    triggeringToken: Token,
    distanceMoved: number,
    elevationMoved: number,
    startPos: { x, y },
    endPos: { x, y },
    isDrag: boolean,
    moveInfo: {
        isInvoluntary: boolean,
        isTeleport: boolean,
        pathHexes: Array<Object>,
        isFreeMovement: boolean,
        movementCost: number,
        isModified: boolean,
        extraData: Record<string, any>
    },
    moveLeg: {
        start: string | null,
        end: string | null,
        boosted: boolean,
        granted: boolean,
        spentBefore: number,
        spentAfter: number,
        boostId: string | null,
        endsBoost: boolean
    } | null
}
```

`moveLeg` names the movement band the leg started and ended in (`standard`, `boost`, `boost-extra`, `over-boost`), with the movement spent either side. It is `null` out of combat and on free movement. `boosted` is true when the move ends inside a Boost. `boostId` is the same for every move made with that Boost, so a once-per-Boost effect can skip repeats. `endsBoost` is true when the move used that Boost's last space.

</details>

<details id="onPostMove"><summary><b><code>onPostMove</code></b> - movement animation finished</summary>

Same payload as `onMove`, fired once the token has arrived. `onPostInvoluntaryMove` is the same for involuntary moves. For "after you Boost", use `onPostMove` with `moveLeg.boosted`.

</details>

<details id="onInvoluntaryMove"><summary><b><code>onInvoluntaryMove</code></b> - before each involuntary per-token move, cancellable</summary>

```js
{
    triggeringToken: Token,
    token: Token,
    distance: number,
    actionName: string,
    item: Item,
    destination: { x: number, y: number },
    cancel: (reason?: string) => void
}
```

- `cancel(reason?)` synchronously skips this specific token's move. Other tokens in the batch still proceed.
- Does **not** fire when `knockBackToken()` is called with `{ asVoluntary: true }`. In that mode the move goes through `onPreMove`/`onMove` like a regular drag.
- `actionName` and `item` are passed from the caller (e.g. `"Grapple"`), used by `onlyOnSourceMatch`.

</details>

---

#### Deployment & Placement Triggers

<details id="onDeploy"><summary><b><code>onDeploy</code></b> - deployable or weapon token placed on the map</summary>

```js
{
    triggeringToken: Token,
    item: Item,
    deployedTokens: Array<TokenDocument | Token>,
    deployType: "deployable" | "throw",
    distanceToTrigger: number,
    canTriggerReaction?: boolean
}
```

`deployedTokens` holds TokenDocuments from the throw and deploy flows, but the manual drop path passes canvas Tokens. Read through `.document ?? entry` if you need one shape.

</details>

---

#### Turn Events

<details id="onTurnStart"><summary><b><code>onTurnStart</code></b> / <b><code>onTurnEnd</code></b></summary>

```js
{ triggeringToken: Token }
```

</details>

<details id="onCombatStart"><summary><b><code>onCombatStart</code></b> / <b><code>onCombatEnd</code></b></summary>

```js
{ combat: Combat }
```

`onCombatStart` fires on Begin Combat, before round 1's `onRoundStart`. `onCombatEnd` fires on End Combat, only if the combat had started.

</details>

<details id="onRoundStart"><summary><b><code>onRoundStart</code></b> - once at the start of every round, including round 1</summary>

```js
{ combat: Combat, round: number }
```

</details>

<details id="onRoundEnd"><summary><b><code>onRoundEnd</code></b> - once at the end of every round, before the next <code>onRoundStart</code></summary>

```js
{ combat: Combat, round: number }
```

`round` is the round that ended.

</details>

<details id="onEnterCombat"><summary><b><code>onEnterCombat</code></b> / <b><code>onExitCombat</code></b> - token added to / removed from the combat tracker</summary>

```js
{ triggeringToken: Token }
```

</details>

---

#### Status Effect Triggers

<details id="onPreStatusApplied"><summary><b><code>onPreStatusApplied</code></b> - before a status is applied</summary>

```js
{
    triggeringToken: Token,
    statusId: string,
    effect: ActiveEffect,
    cancelChange: CancelFunction
}
```

</details>

<details id="onPreStatusRemoved"><summary><b><code>onPreStatusRemoved</code></b> - before a status is removed</summary>

```js
{
    triggeringToken: Token,
    statusId: string,
    effect: ActiveEffect,
    cancelChange: CancelFunction
}
```

</details>

<details id="onStatusApplied"><summary><b><code>onStatusApplied</code></b> / <b><code>onStatusRemoved</code></b></summary>

```js
{
    triggeringToken: Token,
    statusId: string,
    effect: ActiveEffect
}
```

</details>

---

#### Structure & Stress Triggers

<details id="onPreStructure"><summary><b><code>onPreStructure</code></b> - before the structure roll, can cancel the flow</summary>

```js
{
    triggeringToken: Token,
    remainingStructure: number,
    cancelStructure: CancelFunction,
    flowState: FlowState
}
```

</details>

<details id="onStructure"><summary><b><code>onStructure</code></b> - after the structure roll</summary>

```js
{
    triggeringToken: Token,
    remainingStructure: number,
    rollResult: number,
    rollDice: number[],
    cancelStructureOutcome: CancelFunction,
    modifyRoll: (newTotal: number) => void,
    flowState: FlowState
}
```

</details>

<details id="onPreStress"><summary><b><code>onPreStress</code></b> - before the overheat roll, can cancel the flow</summary>

```js
{
    triggeringToken: Token,
    remainingStress: number,
    cancelStress: CancelFunction,
    flowState: FlowState
}
```

</details>

<details id="onStress"><summary><b><code>onStress</code></b> - after the overheat roll</summary>

```js
{
    triggeringToken: Token,
    remainingStress: number,
    rollResult: number,
    rollDice: number[],
    cancelStressOutcome: CancelFunction,
    modifyRoll: (newTotal: number) => void,
    flowState: FlowState
}
```

</details>

<details id="onRoll"><summary><b><code>onRoll</code></b> - between a roll resolving and its chat card printing</summary>

Fires for `attackRoll`, `techAttackRoll`, `damageRoll`, `skillRoll`, `structureRoll`, `stressRoll`.

```js
{
    triggeringToken: Token,
    rollType: string,
    roll: Roll,
    total: number,
    success: boolean,
    targets: Array<Object> | undefined,
    item: Item,
    isReroll: boolean,
    rerollCount: number,
    reroll: RerollFunction,
    changeRoll: ChangeRollFunction,
    flowState: FlowState
}
```

- `reroll()` re-runs the Lancer flow step that produced the roll. `changeRoll(newTotal)` sets the total (and recomputes hit/crit for attack flows). Both cascade: after either call, `onRoll` re-fires so later reactions see the new state.
- No engine-level reroll cap. Reactions that reroll should gate themselves via `api.setFlowFlag(triggerData, '_myReactionRerolled')` + `api.getFlowFlag` in `evaluate`.
- `success` rule: attack/tech = any hit, skill = total >= 10, damage/structure/stress = undefined.
- `targets` is `undefined` (not an empty array) on `skillRoll`, `structureRoll` and `stressRoll`.
- `changeRoll` on structure/stress only updates `roll._total` (title/desc stay stale, prefer `reroll()`).

</details>

<details id="onDestroyed"><summary><b><code>onDestroyed</code></b> - token delete when <code>structure.value &lt;= 0 || stress.value &lt;= 0</code></summary>

`triggeringToken` may be a fallback `{ document, id, name, actor }` object if the canvas token is already gone.

```js
{ triggeringToken: Token }
```

</details>

<details id="onFullRepair"><summary><b><code>onFullRepair</code></b> - after a successful Full Repair</summary>

Fires once per repaired actor, after its onInit automations re-run. Ignores `outOfCombat`. Skipped when the actor has no token on the scene.

```js
{ triggeringToken: Token }
```

</details>

<details id="onTokenCreated"><summary><b><code>onTokenCreated</code></b> - any token placed on the canvas (100ms delay, same timing as onInit)</summary>

```js
{
    triggeringToken: Token,
    distanceToTrigger: number,
    canTriggerReaction: boolean
}
```

</details>

<details id="onTokenRemoved"><summary><b><code>onTokenRemoved</code></b> - any token deletion (unconditional, unlike onDestroyed)</summary>

Fires before the token leaves `canvas.tokens`, and not at all if it is already gone.

```js
{
    triggeringToken: Token,
    distanceToTrigger: number,
    canTriggerReaction: boolean
}
```

</details>

<details id="onTokenVisibility"><summary><b><code>onTokenVisibility</code></b> - token <code>hidden</code> flag toggled (GM eye icon)</summary>

```js
{
    triggeringToken: Token,
    isHidden: boolean,
    distanceToTrigger: number,
    canTriggerReaction: boolean
}
```

</details>

---

#### HP & Heat Triggers

<details id="onPreHpChange"><summary><b><code>onPreHpChange</code></b> - before HP changes, can cancel or modify the value</summary>

```js
{
    triggeringToken: Token,
    previousHP: number,
    newHP: number,
    delta: number,
    cancelHpChange: CancelFunction,
    modifyHpChange: ModifyValueFunction
}
```

</details>

<details id="onHpGain"><summary><b><code>onHpGain</code></b> - after HP increases</summary>

```js
{
    triggeringToken: Token,
    hpChange: number,
    currentHP: number,
    maxHP: number
}
```

</details>

<details id="onHpLoss"><summary><b><code>onHpLoss</code></b> - after HP decreases</summary>

```js
{
    triggeringToken: Token,
    hpLost: number,
    currentHP: number
}
```

</details>

<details id="onPreHeatChange"><summary><b><code>onPreHeatChange</code></b> - before heat changes, can cancel or modify the value</summary>

```js
{
    triggeringToken: Token,
    previousHeat: number,
    newHeat: number,
    delta: number,
    cancelHeatChange: CancelFunction,
    modifyHeatChange: ModifyValueFunction
}
```

</details>

<details id="onHeatGain"><summary><b><code>onHeatGain</code></b> - after heat increases</summary>

```js
{
    triggeringToken: Token,
    heatChange: number,
    currentHeat: number,
    inDangerZone: boolean
}
```

</details>

<details id="onHeatLoss"><summary><b><code>onHeatLoss</code></b> - after heat decreases</summary>

```js
{
    triggeringToken: Token,
    heatCleared: number,
    currentHeat: number
}
```

</details>

---

#### Stat & Activation Triggers

<details id="onInitCheck"><summary><b><code>onInitCheck</code></b> - before the check roll</summary>

```js
{
    triggeringToken: Token,
    statName: string,
    checkAgainstToken: Token,
    targetVal: number,
    item: Item | null,
    actionName: string | null,
    cancelCheck: CancelFunction,
    flowState: FlowState
}
```

`item` / `actionName` are null unless the caller stamped `sourceItemUuid` / `sourceAction`.

</details>

<details id="onCheck"><summary><b><code>onCheck</code></b> - check result</summary>

```js
{
    triggeringToken: Token,
    statName: string,
    roll: Roll,
    total: number,
    success: boolean,
    checkAgainstToken: Token,
    targetVal: number,
    item: Item | null,
    actionName: string | null,
    flowState: FlowState
}
```

</details>

<details id="onSearch"><summary><b><code>onSearch</code></b> - Search resolved</summary>

```js
{
    triggeringToken: Token,
    target: Token,
    hitTokens: Token[],
    found: boolean
}
```

</details>

<details id="onInitActivation"><summary><b><code>onInitActivation</code></b> - before item/action activates, before resource use</summary>

```js
{
    triggeringToken: Token,
    actionType: string,
    actionName: string,
    item: Item,
    actionData: ActionData,
    deployable: { actor: Actor, lid: string } | null,
    endActivation: false,
    cancelAction: CancelFunction,
    flowState: FlowState
}
```

</details>

<details id="onActivation"><summary><b><code>onActivation</code></b> - item/action fired</summary>

`extraData` carries anything injected via `startRelatedFlowToReactor` / flow-state injection. A profile switch from the TAH fires this trigger with the profile name as `actionName`. A switch on the sheet does not. Mod activations carry `extraData.hostWeapon`.

Ending an activation fires `onEndActivation` instead, never this trigger.

`reactionJustConsumed` is `true` when this activation is what spent the actor's Reaction, which is how a self-reactor with `checkReaction` on still passes its own gate here.

```js
{
    triggeringToken: Token,
    actionType: string,
    actionName: string,
    item: Item,
    actionData: ActionData,
    deployable: { actor: Actor, lid: string } | null,
    reactionJustConsumed: boolean,
    endActivation: false,
    extraData: Record<string, any>,
    flowState: FlowState
}
```

</details>

<details id="onInitEndActivation"><summary><b><code>onInitEndActivation</code></b> - before an activation is ended</summary>

Fires when the end action from `setItemAsActivated` runs, in place of `onInitActivation`. `cancelAction` only suppresses the end card, the item is already marked inactive by then.

```js
{
    triggeringToken: Token,
    actionType: string,
    actionName: string,
    item: Item,
    actionData: ActionData,
    deployable: { actor: Actor, lid: string } | null,
    endActivation: true,
    cancelAction: CancelFunction,
    flowState: FlowState
}
```

</details>

<details id="onEndActivation"><summary><b><code>onEndActivation</code></b> - an activation was ended</summary>

Fires when the end action from `setItemAsActivated` runs, in place of `onActivation`. This is where teardown belongs.

```js
{
    triggeringToken: Token,
    actionType: string,
    actionName: string,
    item: Item,
    actionData: ActionData,
    deployable: { actor: Actor, lid: string } | null,
    reactionJustConsumed: boolean,
    endActivation: true,
    extraData: Record<string, any>,
    flowState: FlowState
}
```

</details>

<details id="onPostActivation"><summary><b><code>onPostActivation</code></b> - after the <code>onActivation</code> sweep</summary>

Fires once every `onActivation` automation has run, with the same payload plus `results`: whatever each awaited automation returned from `activationCode`, keyed by its name. An automation that returns nothing is absent. Two reactors firing the same name give an array.

Not in `results`: manual activations from a reminder, which resolve later, and automations with `awaitActivationCompletion: false`. This trigger only reads what happened, it cannot cancel or change the activation.

```js
{
    triggeringToken: Token,
    actionType: string,
    actionName: string,
    item: Item,
    actionData: ActionData,
    deployable: { actor: Actor, lid: string } | null,
    reactionJustConsumed: boolean,
    endActivation: false,
    extraData: Record<string, any>,
    flowState: FlowState,
    results: Record<string, any>
}
```

</details>

<details id="onPostEndActivation"><summary><b><code>onPostEndActivation</code></b> - after the <code>onEndActivation</code> sweep</summary>

Same as `onPostActivation` for the end action, with `endActivation: true`.

</details>

<details id="onUpdate"><summary><b><code>onUpdate</code></b> - token document update, after it settles (movement animation done, final ruler segment only)</summary>

```js
{
    triggeringToken: Token,
    document: TokenDocument,
    change: Record<string, any>,
    options: Record<string, any>,
    distanceToTrigger: number | null
}
```

Fires only when `x`, `y` or `elevation` changes. The hook waits for `movementAnimationPromise` and skips non-final ruler segments, so `distanceToTrigger` is the settled end-of-move distance. Engagement runs on this trigger.

</details>

---

#### Custom Triggers

<details id="dispatchCustomTrigger"><summary><b><code>dispatchCustomTrigger</code></b> → <code>Promise&lt;void&gt;</code> - fire your own trigger name</summary>

```js
api.dispatchCustomTrigger(name, data)
```

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>name</kbd> | `string` | Not a built-in name, not `onInit*` |
| <kbd>data</kbd> | `object` | Becomes `triggerData`. Add `triggeringToken` for the self/other, disposition and distance filters |

Listen via the editor's **Custom** field or `triggers: ["myTrigger"]`. Always fires, in or out of combat. Not cancellable, no consumption.

</details>

---

### Callback Signatures

Shared params: `triggerType: TriggerType`, `triggerData: TriggerData`, `reactorToken: Token`, `item: Item | null` (null for general automations), `activationName: string`, `api: LancerAutomationsAPI`.

| Callback | Signature | Returns |
|:---------|:----------|:--------|
| `evaluate` | `(triggerType, triggerData, reactorToken, item, activationName, api)` | `boolean`, always **synchronous**, a Promise counts as false |
| `activationCode` | `(triggerType, triggerData, reactorToken, item, activationName, api)` | `Promise<void>` |
| `onInit` | `(token: Token, item: Item, api: LancerAutomationsAPI)` | `Promise<void>`, runs when a token carrying the item is created |
| `onMessage` | `(triggerType, data: any, reactorToken, item, activationName, api)` | `Promise<any>`, runs on the client targeted by `sendMessageToReactor`, the result goes back to a `wait: true` caller |

<details id="debugActivation">
<summary><b><code>debugActivation</code></b> → <code>Object</code></summary>

<br>

```js
triggerData.debugActivation(label?)
api.debugActivation(triggerType, triggerData, reactorToken, item, activationName, label?)
```

Console-logs everything the current callback received, including the helper functions the trigger provides, and returns the same summary object. Available in `evaluate` and `activationCode`.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>label</kbd> | `string` | activation name | Heading on the console group |

Debug mode and breakpoints: [Automation Engine - Debugging an automation](feature/AUTOMATION_ENGINE.md#debugging-an-automation).

</details>

---

## Concepts

### Consumption

Charge-consumption config attached to an effect. Pass it as `extraOptions.consumption` on `applyEffectsToTokens`, or `options.consumption` on `addGlobalBonus`.

The charge count is not part of the config but sits beside it: `extraOptions.stack` on `applyEffectsToTokens`, `bonusData.uses` on `addGlobalBonus`.

`consumeEffectCharge(effect)` decrements the effect's `statuscounter` on each matching trigger and deletes the effect at 0. `grouped` / `groupId` make several effects share one counter (deleted together).

| Field | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>trigger</kbd> | `TriggerType \| TriggerType[]` | *required* | Trigger(s) that consume a charge |
| <kbd>originId</kbd> | `string` | bearer token id | Only consume if this token is involved |
| <kbd>role</kbd> | `"source" \| "target"` | either | How the origin must be involved: caused the trigger, or was one of its targets |
| <kbd>grouped</kbd> | `boolean` | `false` | Share one counter across all effects in this call (auto-fills `groupId`) |
| <kbd>groupId</kbd> | `string` | auto | Shared counter id across calls |
| <kbd>evaluate</kbd> | `string` | `null` | Extra gate, the source of a `(triggerType, triggerData, effectBearerToken, effect) => boolean` function. Saved in the effect's flags, so a real function is dropped |
| <kbd>itemLid</kbd> | `string` | - | Only consume for this item source. Comma-separated for several LIDs |
| <kbd>itemId</kbd> | `string` | - | Only consume for this exact item document id |
| <kbd>actionName</kbd> | `string` | - | Only consume for this action name, e.g. `"Boost"` |
| <kbd>minDistance</kbd> | `number` | - | Only consume if `distanceMoved` is at least this. Movement triggers only |
| <kbd>checkType</kbd> | `string` | - | Only consume for this roll title, e.g. `"AGI Check"` or `"AGI Save (>= 12)"`. Matched whole against the card title, not a stat name |
| <kbd>checkAbove</kbd> | `number` | - | Only consume if the roll total is at or above this |
| <kbd>checkBelow</kbd> | `number` | - | Only consume if the roll total is at or below this |
| <kbd>statusId</kbd> | `string` | - | Status triggers only. Only consume for this status id. Comma-separated for several |

**Resistance that lasts 3 hits** (Dispersal Shield). One counter shared by all three resistance effects, so they vanish together on the third hit:

```js
await api.applyEffectsToTokens({
    tokens: [target],
    effectNames: ["resistance_kinetic", "resistance_energy", "resistance_explosive"],
    note: "Dispersal Shield"
}, {
    stack: 3,
    consumption: { trigger: "onDamage", originId: target.id, grouped: true }
});
```

**+1 accuracy on the next attack only**, spent when it hits:

```js
await api.addGlobalBonus(target.actor, { name: "Squad Leader", val: 1, type: "accuracy", rollTypes: ["attack"] },
    { duration: "roundEnd", origin: reactorToken, consumption: { trigger: "onHit" } });
```

**Only spend on a failed AGI check**, using the gate:

```js
consumption: {
    trigger: "onCheck",
    checkType: "AGI Check",
    evaluate: "(triggerType, data, token, effect) => data.success === false"
}
```

**One die, several possible uses** (Leadership die). Bonuses added in separate calls share one `groupId`: whichever consumes first removes them all.

```js
const groupId = foundry.utils.randomID();

await api.addGlobalBonus(actor, { name: "Leadership (Accuracy)", type: "accuracy", val: 1, rollTypes: ["attack"] },
    { consumption: { trigger: "onAttack", groupId } });

await api.addGlobalBonus(actor, { name: "Leadership (Damage)", type: "damage", damage: [{ val: "1d6", type: "Kinetic" }] },
    { consumption: { trigger: "onDamage", groupId } });
```

`addGlobalBonus` copies only the trigger filters. It drops `originId`, `role`, `grouped` and `statusId`, silently. Without `originId` the engine falls back to the bearer token at trigger time, so each bearer consumes on its own. When the bearer can also be a target of the trigger, gate with `evaluate`, e.g. `"(t, data, bearer) => data.triggeringToken?.id === bearer.id"`.

### Reaction economy

Two separate keys, both opt-in, at different scopes:
- **`checkReaction`** (automation config, default off): the availability **gate**, opt-in per automation. When set, the automation is skipped if the reactor has no Reaction left this round.
- **`consumeReaction`** (world setting, default off): what **spends** a Reaction, opt-in per world. When a `Reaction`-type action fires, it decrements `system.action_tracker.reaction` by 1.

A reactor that just spent its own Reaction still passes its own `checkReaction` gate on that same trigger, so an automation can react to the action that consumed the Reaction.

### Effect flags

Every effect this module creates stores its metadata under `flags['lancer-automations']`. Any extra keys you pass in `extraOptions` (beyond reserved meta keys like `stack` / `consumption` / `changes`) are copied there as-is: `extraFlags` on `removeEffectsByName*` deletes an effect only if ALL supplied keys equal the stored values.

Two keys the module manages itself:
- **`linkedBonusId`**: ties an effect to a bonus so removing one removes the other.
- **`statDirect`**: stat-reversal metadata `{ key, value, preBonusValue }` used to restore a current-resource stat by its delta when the effect ends.

### extraData / la_extraData

Ad-hoc state that round-trips through a flow. Pass it in (`startRelatedFlowToReactor(userId, extraData)`, or `flowState.injectFlowExtraData(extraData)` mid-flow). It is merged onto `state.la_extraData` and resurfaces as `triggerData.extraData` on the downstream `onActivation`. Read it back inside a flow with `flowState.getFlowExtraData()`.

### Immunity subtypes

Immunity bonuses (`type: "immunity"`) carry exactly one `subtype`. The engine only recognises these values. All resolve through `getImmunityBonuses(actor, subtype)`:

| Subtype | Checked by | Extra fields |
|:--------|:-----------|:-------------|
| `effect` | `checkEffectImmunities` | `effects: [names]` |
| `damage` | `applyDamageImmunities` | `damageTypes: [types]`, `"all"` for every type |
| `crit` | `hasCritImmunity` | - |
| `hit` | `hasHitImmunity` | - |
| `miss` | `hasMissImmunity` | - |
| `provoke` | engagement + reaction gate | - |

The old movement subtypes `elevation`, `terrain` and `obstacle` are now the [`movement`](API_EFFECTS.md#addGlobalBonus) bonus type (`climber`, `terrain_immunity`, `phasing`). The old names still work, with a deprecation warning.

Resistance and vulnerability are bonus types of their own, `{ type: "resistance", damageTypes }` and `{ type: "vulnerability", damageTypes }`, checked by `checkDamageResistances` (halves) and `checkDamageVulnerabilities` (doubles, after armor).

`"AoE"` in `damageTypes` (damage immunity, resistance, vulnerability) covers every type of area damage. Damage is area damage when the damage roll's targeting shape is Blast, Burst, Cone or Line. Without that shape, `executeDamageRoll`'s `targeting.pattern` or `area`, or the attack's shape decides, then the weapon's area ranges (weapon mods and range bonuses included).

### Duration labels

Accepted `duration.label` values:
- `start` / `end`: tick down at the origin token's turn start or turn end. `turns` counts those turns.
- `roundStart` / `roundEnd`: end at the start or end of a round. `rounds` counts rounds including the current one: `roundEnd` with `rounds: 1` ends this round, `roundStart` with `rounds: 1` at the start of the next. `round` and `"1 Round"` are read as `roundEnd`.
- `encounter`: ends when its combat ends. Applied with no combat, it ends when the next combat on that scene ends.
- `indefinite`: never expires by time. `unlimited` is a retired alias, still accepted and normalized to `indefinite`.
- `permanent`: never expires by time and [survives a Full Repair](feature/SYSTEM_ADDITIONS.md#permanent-statuses).
- `constant`: bonus only, passive and invisible, no token icon or counter (same as `addConstantBonus`).

Turn, round and encounter durations only expire in combat, and all three are removed when their combat ends. Each stack keeps its own duration, so an expiry removes only its own stacks.

A turn duration whose origin token never takes a turn counts the turns of the origin's owner (deployables), or else the holder's turns. When the origin leaves the combat, is deleted or is defeated, its pending turn durations become `roundEnd` of the current round.

### Stat codes

HASE-plus-grit keys used by stat rolls and checks: `HULL`, `AGI`, `SYS`, `ENG`, `GRIT`.

---

### Automation Object Structure

One entry in an automation group's `reactions` array. Interface: `ReactionConfig` in [`types.d.ts`](../scripts/typing/types.d.ts).

| Field | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>triggers</kbd> | `(TriggerType \| string)[]` | *required* | Trigger names this entry listens to. Any non built-in name is a [custom trigger](#dispatchCustomTrigger) |
| <kbd>name</kbd> | `string` | `""` | Display name in the manager, and the key that matches an entry to its saved user settings |
| <kbd>enabled</kbd> | `boolean` | `true` | Master toggle |
| <kbd>awaitActivationCompletion</kbd> | `boolean` | `true` | Required to intercept `onPreMove`, `onInitActivation`, `onInitEndActivation`, `onInitAttack`, `onInitTechAttack`, `onInitCheck`. The engine tests `!== false`, so a code-registered entry awaits unless you opt out. The manager's checkbox writes an explicit value and starts unchecked |
| <kbd>triggerDescription</kbd> | `string` | `""` | Header text on the activation card |
| <kbd>effectDescription</kbd> | `string` | `""` | Body text on the activation card |
| <kbd>comments</kbd> | `string` | `""` | Author notes. Never shown in play |
| <kbd>actionType</kbd> | `"Automation" \| "Reaction" \| "Free Action" \| "Quick Action" \| "Full Action" \| "Protocol" \| "Other"` | `"Automation"` | Lancer action type. `"Reaction"` is what spends a reaction |
| <kbd>frequency</kbd> | `string` | `""` | Display-only text |
| <kbd>triggerSelf</kbd> | `boolean` | `false` | React to own actions |
| <kbd>triggerOther</kbd> | `boolean` | `true` | React to others' actions (includes targets) |
| <kbd>triggerTarget</kbd> | `boolean` | `false` | React when the reactor is one of the event's targets, even with `triggerOther` off. Target-capable triggers only |
| <kbd>checkReaction</kbd> | `boolean` | `false` | Skip if the reactor has no Reaction left this round. Plain truthy check, so omitting it leaves the gate off |
| <kbd>requireCanProvoke</kbd> | `boolean` | `false` | Skip unless the trigger source can provoke the reactor (engagement, provoke immunity). Used by Overwatch |
| <kbd>checkUsage</kbd> | `boolean` | `false` | Item entries only. Skip when the item is unloaded, uncharged, out of uses, or past its `tg_turn` / `tg_round` limit |
| <kbd>isReaction</kbd> | `boolean` | `false` | Legacy flag. Marks the entry as a Lancer Reaction in the manager UI, read only when `actionType` is not set |
| <kbd>outOfCombat</kbd> | `boolean` | `false` | Also fire outside combat. Bypassed for `onCombatStart`, `onCombatEnd`, `onEnterCombat`, `onExitCombat`, `onTurnStart`, `onTurnEnd`, `onRoundStart`, `onRoundEnd`, `onFullRepair` and custom triggers, which always fire |
| <kbd>onlyOnSourceMatch</kbd> | `boolean` | `false` | Fire only when the triggering action has this entry's name (general) or comes from this item, deployable or actor (item) |
| <kbd>dispositionFilter</kbd> | `Array<"hostile" \| "friendly" \| "neutral" \| "secret">` | `[]` | Restrict by disposition toward the trigger |
| <kbd>reactionPath</kbd> | `string` | `""` | Action path, e.g. `extraActions.Print`. Also gates availability: `ranks[N]` needs the talent at rank N+1, `profiles[N]` needs that weapon profile selected |
| <kbd>evaluate</kbd> | `ActivationCallback \| string` | - | Gate. Always synchronous, a Promise counts as false |
| <kbd>activationType</kbd> | `"code" \| "macro" \| "flow" \| "none"` | `"flow"` | What runs |
| <kbd>activationMode</kbd> | `"instead" \| "after"` | item: `"instead"`, general: `"after"` | `after` also fires the automation's own flow/card. Macro/code only |
| <kbd>sceneReactor</kbd> | `"off" \| "add" \| "only"` | `"off"` | General only. Evaluate once as the active scene on the GM client. `add` keeps the per-token passes, `only` replaces them |
| <kbd>sceneId</kbd> | `string` | `""` | General only. Limit the automation to this scene id, empty for every scene |
| <kbd>activationCode</kbd> | `ActivationCallback \| string` | - | The body, for `activationType: "code"` |
| <kbd>activationMacro</kbd> | `string` | `""` | Macro name, for `activationType: "macro"` |
| <kbd>autoActivate</kbd> | `boolean` | `false` | Run immediately, with no reminder |
| <kbd>onInit</kbd> | `((token, item, api) => Promise<void>) \| string` | - | Runs on token creation. Scene reactors: also on scene load, `token` is the scene stand-in |
| <kbd>onMessage</kbd> | `((triggerType, data, reactorToken, item, activationName, api) => Promise<any>) \| string` | - | Runs on the client targeted by `sendMessageToReactor` |

The group wrapper (`ReactionGroup`) is `{ category?: string, itemType?: string, enabled?: boolean, reactions: ReactionConfig[] }`.

A whole group, as registered by an item LID:

```js
api.registerDefaultItemReactions({
    "npcf_suppress_archer": {
        category: "NPC",
        itemType: "npc_feature",
        reactions: [{
            triggers: ["onActivation"],
            onlyOnSourceMatch: true,
            triggerSelf: true,
            autoActivate: true,
            outOfCombat: true,
            actionType: "Quick Action",
            activationType: "code",
            activationMode: "instead",
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api) {
                const targets = await api.chooseToken(reactorToken, { range: 10, count: 1 });
                if (targets?.length)
                    await api.applyMark(reactorToken, targets, { effect: "impaired" });
            }
        }]
    }
});
```

A setup-only entry (no trigger, runs once per token) uses `triggers: []` with `activationType: "none"` and an `onInit`.

<details id="presets"><summary><b><code>presets</code></b> → <code>object</code> - common field sets for an entry</summary>

Spread a preset first, then override what differs. Each call returns a new object.

| Preset | Sets |
|:-------|:-----|
| <kbd>ownActivation()</kbd> | `onActivation` trigger, `onlyOnSourceMatch`, self only, `autoActivate`, `outOfCombat`, code instead |
| <kbd>ownDeploy()</kbd> | `selfTrigger(["onDeploy"])` plus `onlyOnSourceMatch` |
| <kbd>selfTrigger(triggers)</kbd> | `triggers`, `actionType: "Automation"`, self only, `autoActivate`, `outOfCombat`, code instead |
| <kbd>reaction(triggers)</kbd> | `triggers`, `actionType: "Reaction"`, `frequency: "1/Round"`, others only, combat only, `autoActivate`, `awaitActivationCompletion`, `checkReaction`, code instead |
| <kbd>setup(onInit)</kbd> | No triggers, `activationType: "none"`, `onInit` when passed |
| <kbd>codeInstead()</kbd> | `activationType: "code"`, `activationMode: "instead"` |

```js
reactions: [{
    ...api.presets.setup(),
    onInit: async function (token, item, api) {
        await api.addItemFlags(item, { hudRange: 10 });
    }
}, {
    ...api.presets.ownActivation(),
    actionType: "Protocol",
    activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api) {
        await api.chooseToken(reactorToken, { count: 1, range: 1 });
    }
}]
```

</details>
