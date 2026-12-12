# API - Interactive Tools & Deployment

[Back to API Reference](API_REFERENCE.md) · Feature guide: [Interactive Tools](feature/INTERACTIVE_TOOLS.md)

---

## Selection

<details id="chooseToken">
<summary><b><code>chooseToken</code></b> <sup>async</sup> → <code>Array&lt;Token&gt; | null</code></summary>

<br>

```js
const targets = await api.chooseToken(casterToken, options)
```

```js
const picked = await api.chooseToken(casterToken, {
    title: 'PICK ALLY',
    range: 5,
    includeSelf: false,
    count: 1
});
const target = picked?.[0];
if (!target) return;
```

```js
const caught = await api.chooseToken(casterToken, {
    title: 'BLAST 1',
    range: 10,
    pattern: 'blast',
    areaRange: 1,
    allowEmptyConfirm: true
});
```

```js
const selected = await api.chooseToken(ownerToken, {
    title: 'RECALL DEPLOYABLE',
    selection: deployedTokens,
    includeSelf: false,
    count: 1
});
```

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| **inside `options`** | | | |
| <kbd>range</kbd> | `number\|"sensors"` | `null` | Max range for advisory highlight. `"sensors"` = caster's sensor range |
| <kbd>count</kbd> | `number` | `1` | Targets to pick (-1 for unlimited) |
| <kbd>disposition</kbd> | `"friendly"\|"hostile"` | `null` | Same as `filter` on the token's disposition toward the caster: advisory under `soft` (the default), a hard exclusion with `soft: false` |
| <kbd>filter</kbd> | `(token: Token) => boolean` | `null` | Excludes tokens when returning false |
| <kbd>filterWarning</kbd> | `string` | `null` | Warning text shown under a selected token when it fails `filter` in soft mode |
| <kbd>soft</kbd> | `boolean` | `true` | Range and filter are advisory: invalid tokens can still be clicked. Cursor hover goes orange, the target's card entry gets an amber warning banner listing why. Set `false` to hard-block invalid selections. |
| <kbd>includeSelf</kbd> | `boolean` | `true` | Caster is selectable |
| <kbd>selection</kbd> | `Token[]` | `null` | Restrict picking to these tokens |
| <kbd>preSelected</kbd> | `Token[]` | `[]` | Start with these selected. Ignored in blast mode. Trimmed to `count` with a warning if longer |
| <kbd>allowEmptyConfirm</kbd> | `boolean` | `false` | Confirming with nothing selected resolves `[]` instead of `null` |
| <kbd>warnHidden</kbd> | `boolean` | `true` | Warn under a picked HIDDEN hostile |
| <kbd>pattern</kbd> | `"token"\|"blast"\|"burst"\|"cone"\|"line"` | `"token"` | Pick tokens directly, or place an area that captures them |
| <kbd>areaRange</kbd> | `number` | `null` | Area size in spaces. Required when `pattern` is not `"token"`, must be >= 1 or the call resolves `null` |
| <kbd>areaCount</kbd> | `number` | `1` | Areas to place. `0` counts as `1` |
| <kbd>size</kbd> | `number` | `1` | Line width in cells, perpendicular to the line, and its vertical height when `elevationAware`. `"line"` only |
| <kbd>elevationAware</kbd> | `boolean` | setting | Area respects elevation. Falls back to the `tah.areaElevationAware` setting |
| <kbd>autoElevation</kbd> | `boolean` | `true` | Area sits on the ground elevation under its center |
| <kbd>propagation</kbd> | `boolean` | `false` | Area spreads cell to cell from its origin and tall terrain blocks it. Needs `elevationAware` |
| <kbd>los</kbd> | `boolean` | `true` | Range pulse clipped by line of sight. Needs the `rangePulseLos` setting |
| <kbd>title</kbd> | `string` | `"SELECT TARGETS"` | Card header |
| <kbd>description</kbd> | `string` | `""` | Card description |
| <kbd>icon</kbd> | `string` | `"fas fa-crosshairs"` | FontAwesome icon |
| <kbd>headerClass</kbd> | `string` | `""` | Extra CSS class |
| <kbd>urgent</kbd> | `boolean` | `false` | Show the card immediately instead of waiting in the card queue |
| <kbd>autoConfirm</kbd> | `boolean` | `false` | Resolve as soon as `count` tokens are selected, no Confirm click |

`casterToken` is the measuring origin for `range` and disposition checks.

Generic range failures render as `Out of range (X > Y)`. Filter failures render as `filterWarning` (or `Invalid target` if omitted).

Hidden tokens are included for GMs and excluded for players. Not an option.

</details>

<details id="pickItem">
<summary><b><code>pickItem</code></b> <sup>async</sup> → <code>Item | null</code></summary>

<br>

```js
const item = await api.pickItem(items, options)
```

Pick an item from a list via a Choice Card.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>items</kbd> | `Array<Item>` | *required* | Array of items to choose from |
| **inside `options`** | | | |
| <kbd>title</kbd> | `string` | `"PICK ITEM"` | Card title |
| <kbd>description</kbd> | `string` | `"Select an item:"` | Subtitle text |
| <kbd>icon</kbd> | `string` | `"fas fa-box"` | FontAwesome class |
| <kbd>formatText</kbd> | `(item: Item) => string` | `null` | Button label per item. Defaults to the item name |

```js
const weapon = await api.pickItem(actor.items.filter(i => i.type === 'mech_weapon'), { title: 'PICK WEAPON' });
```

</details>

<details id="getWeapons">
<summary><b><code>getWeapons</code></b> → <code>any[]</code><br><b><code>reloadOneWeapon</code></b> <sup>async</sup> → <code>Promise&lt;any | null&gt;</code><br><b><code>rechargeSystem</code></b> <sup>async</sup> → <code>Promise&lt;any | null&gt;</code><br><b><code>findItemByLid</code></b> → <code>any | null</code></summary>

<br>

```js
api.getWeapons(entity)                                // → Array<Item> - all weapons on an actor
await api.reloadOneWeapon(actorOrToken, targetName?)   // → Item|null - pick & reload a Loading weapon
await api.rechargeSystem(actorOrToken, targetName?)    // → Item|null - pick & recharge a depleted system
api.findItemByLid(actorOrToken, lid)                   // → Item|null - find item by Lancer ID
```

**Params:** <kbd>actorOrToken</kbd> / <kbd>entity</kbd> `Actor|Token|TokenDocument` · <kbd>lid</kbd> `string` · <kbd>targetName</kbd> `string` picker notification label

All accept `Actor` | `Token` | `TokenDocument`. `reloadOneWeapon`/`rechargeSystem` open a picker (`targetName?` is only the notification label). All four are documented on this page only.

</details>

<details id="findAura">
<summary><b><code>findAura</code></b> → <code>object | null</code><br><b><code>getTokensInAura</code></b> → <code>Token[] | null</code><br><b><code>toggleAura</code></b> <sup>async</sup> → <code>Promise&lt;boolean|null&gt;</code></summary>

<br>

```js
api.findAura(actorOrToken, auraName)                   // → object|null - find Grid-Aware Aura by name
api.getTokensInAura(actorOrToken, auraName)            // → Token[]|null - who is standing in it
await api.toggleAura(actorOrToken, auraName, on?)      // → boolean|null - flip/set aura's enabled state
```

**Params:** <kbd>actorOrToken</kbd> `Actor|Token|TokenDocument` · <kbd>auraName</kbd> `string`

`toggleAura`'s `on?` sets state (omit to flip), and it is the one function here with a full entry in [API_HOWTO](API_HOWTO.md).

`getTokensInAura` reads GAA's live occupancy, so it is elevation aware and skips drag previews. `null` means it could not be resolved (GAA off, or no such aura), unlike `[]` for an empty aura.

</details>

<details id="getTokenOwnerUserId">
<summary><b><code>getTokenOwnerUserId</code></b> → <code>Array&lt;string&gt;</code><br><b><code>getActiveGMId</code></b> → <code>string | null</code></summary>

<br>

```js
api.getTokenOwnerUserId(token)
api.getActiveGMId()
```

`getTokenOwnerUserId` returns the user IDs that own a token. Checks active non-GM players first, falls back to the active GM. Always an array, empty only when no GM is active either.

`getActiveGMId` is the active GM's user id, `null` when no GM is online. It is the usual `userIdControl` or `sendMessageToReactor` target for GM work.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>token</kbd> | `Token` | The token to check |

```js
const [userId] = api.getTokenOwnerUserId(target);
```

</details>

<details id="asOwner">
<summary><b><code>asOwner</code></b> → <code>object</code></summary>

<br>

```js
api.asOwner(token, wait)
```

Runs one interactive call on the client that controls `token`: its active player owner, else the active GM. Local when that is you. Available: `rollCard`, `chooseToken`, `placeZone`, `moveTokenRuler`, `boostMove`, `knockBackToken`, `attackWith`, `executeDamageRoll`, `executeItemActivation`, `executeSimpleActivation`, `executeStatRoll`, `activateGeneralAction`, `usePrepared`.

Arguments and results cross as data: tokens, actors, items and rolls are rebuilt, functions in options are dropped, a returned `flow` is not sent back.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>token</kbd> | `Token` | Whose controller runs the call |
| <kbd>wait</kbd> | `{ title, description, item, relatedToken }` | Optional. Waiting card shown here while the call runs remotely |

```js
const result = await api.asOwner(reactorToken).rollCard({ title: "REBOUND", roll: "1d6", originToken: reactorToken, item });
```

</details>

## Cards & Prompts

<details id="openHaseContestCard">
<summary><b><code>openHaseContestCard</code></b> <sup>async</sup> → <code>{ completed, winner, loser, winnerToken, loserToken, tie, results } | null</code></summary>

<br>

```js
const result = await api.openHaseContestCard(options)
```

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| **inside `opts`** | | | |
| <kbd>tokenA</kbd> | `Token` | `null` | Contender A |
| <kbd>skillA</kbd> | `string` | `null` | Contender A stat: `HULL` / `AGI` / `SYS` / `ENG` / `GRIT` |
| <kbd>tokenB</kbd> | `Token` | `null` | Contender B |
| <kbd>skillB</kbd> | `string` | `null` | Contender B stat |
| <kbd>title</kbd> | `string` | `"HASE Contest"` | Chat title, passed to the contest roll |
| <kbd>cardTitle</kbd> | `string` | `"HASE CONTEST"` | Header of the setup card |
| <kbd>description</kbd> | `string` | `""` | Text on the setup card |
| <kbd>cancelText</kbd> | `string` | `""` | Label of the card's cancel button. Empty keeps the default |
| <kbd>sendToOwner</kbd> | `boolean` | `true` | Route each roll to its token owner |
| <kbd>accuracy1</kbd> / <kbd>difficulty1</kbd> / <kbd>flatModifier1</kbd> | `number` | `0` | Pre-fill contender A's HASE HUD. `2` variants do the same for B |
| <kbd>sourceItem</kbd> | `Item\|string` | `null` | Item the check belongs to. Forwarded to [`executeContestedCheck`](API_COMBAT.md#executeContestedCheck) |
| <kbd>sourceAction</kbd> | `string` | `null` | Action the check belongs to. Forwarded the same way |
| <kbd>extraData</kbd> | `Object` | `null` | Merged into both rolls' `la_extraData` |

Card to set up and run a HASE contest between two tokens. Returns the [`executeContestedCheck`](API_COMBAT.md) result, or `null` if cancelled. Pre-set fields stay editable, and any missing token/skill is prompted for.

```js
const result = await api.openHaseContestCard({ tokenA, skillA: 'HULL', tokenB, skillB: 'AGI', title: 'Grapple' });
```

</details>

<details id="openForceCheckCard">
<summary><b><code>openForceCheckCard</code></b> <sup>async</sup> → <code>{ completed, results, targets, area } | null</code></summary>

<br>

```js
const result = await api.openForceCheckCard(options)
```

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| **inside `opts`** | | | |
| <kbd>tokenA</kbd> | `Token` | `null` | Caster for the pickers' range pulse |
| <kbd>skill</kbd> | `string` | `"HULL"` | Stat every target rolls: `HULL` / `AGI` / `SYS` / `ENG` |
| <kbd>range</kbd> | `number\|Array` | `null` | Preset range on the target picker. A ranges array with an area (`[{ type: 'Range', val: 5 }, { type: 'Blast', val: 1 }]`) opens the area picker |
| <kbd>saveVs</kbd> | `Token\|Actor` | `null` | Save target. Empty = plain check |
| <kbd>targets</kbd> | `Token[]` | `null` | Pre-picked rollers |
| <kbd>sendToOwner</kbd> | `boolean` | `true` | Route each roll to its token owner |
| <kbd>accuracy</kbd> / <kbd>difficulty</kbd> / <kbd>flatModifier</kbd> | `number \| ((rollerToken: Token) => number)` | `0` | Pre-fill each roller's HASE HUD |
| <kbd>filter</kbd> | `(token: Token) => boolean` | `null` | Which picked tokens roll |
| <kbd>against</kbd> | `string\|string[]` | `[]` | Save tags, see [`executeForceCheck`](API_COMBAT.md#executeForceCheck) |
| <kbd>title</kbd> / <kbd>description</kbd> | `string` | `null` / `''` | Card header and stakes line |
| <kbd>onRun</kbd> | `({ targets, blastCenters }) => any` | `null` | Runs when the checks are sent, before the rolls. `blastCenters`: `[{ center, tokenIds }]` |
| <kbd>halfDamageOnSave</kbd> | `{ value, type?, title? }` | `null` | After the rolls, this damage on every roller, halved for the ones that passed. With an area `range`, it is area damage and the placed area is drawn |

The `saveVs` token never rolls, even inside the area. `area` in the result is the placed area (`null` without one), ready for [`executeDamageRoll`](API_COMBAT.md#executeDamageRoll)'s `area`. `targets` in the result lists every picked token, so check it for `saveVs` and roll that one with `executeForceCheck`.

Card to force HASE checks: targets are picked as for an attack roll, the save target as for a stat-roll save. Returns the [`executeForceCheck`](API_COMBAT.md) result, or `null` if cancelled.

```js
const result = await api.openForceCheckCard({ tokenA: casterToken, skill: 'ENG', range: 5, saveVs: casterToken });
```

</details>

<details id="promptFall">
<summary><b><code>promptFall</code></b> <sup>async</sup> → <code>Promise&lt;void&gt;</code></summary>

<br>

```js
await api.promptFall(token, item)
```

FALLING? card to the GM. Yes makes `token` fall, with the fall FX. `item` (optional) shows on the card.

</details>

<details id="startChoiceCard">
<summary><b><code>startChoiceCard</code></b> <sup>async</sup> → <code>{ choiceIdx, responderIds } | null</code></summary>

<br>

```js
await api.startChoiceCard(options)
```

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| **inside `options`** | | | |
| <kbd>mode</kbd> | `string` | `"or"` | `"or"` (pick one), `"and"` (confirm all), `"vote"` (live tally), `"vote-hidden"` (hidden tally) |
| <kbd>choices</kbd> | `Array<Object>` | `[]` | List of choice objects (see below) |
| <kbd>title</kbd> | `string` | `"CHOICE"` | Card header |
| <kbd>description</kbd> | `string` | `""` | Subtitle text |
| <kbd>icon</kbd> | `string` | `"fas fa-list"` | FontAwesome class |
| <kbd>headerClass</kbd> | `string` | `""` | Optional CSS class |
| <kbd>userIdControl</kbd> | `string\|string[]\|null` | `null` | User IDs for broadcast/vote targets |
| <kbd>owner</kbd> | `Token` | `null` | Routes control to that token's owner, active-GM fallback. An explicit `userIdControl` wins |
| <kbd>originToken</kbd> | `Token` | `null` | Token the card is attributed to |
| <kbd>relatedToken</kbd> | `Token` | `null` | Second token shown on the card |
| <kbd>item</kbd> | `Item` | `null` | Source item shown on the card |
| <kbd>traceData</kbd> | `Object` | `null` | Trigger data carried through for tracing |
| <kbd>forceSocket</kbd> | `boolean` | `false` | Always route through the socket, even for the local user |
| <kbd>urgent</kbd> | `boolean` | `false` | Show immediately instead of waiting in the card queue |
| <kbd>cancelKey</kbd> | `string` | `null` | Lets [`cancelChoiceCardByKey`](#startWaitCard) close the card, shown or still queued. Local cards only |

**Choice Object:**
```js
{ text: "Label", icon: "fas fa-check", data: { id: 1 }, callback: async (data) => { ... } }
```

For vote modes, `userIdControl` lists the voters. A single ID string is accepted and normalized to an array, and inactive users are dropped. The creator sees all votes and confirms the winner. Vote modes ignore `owner` and `cancelKey`.

</details>

<details id="startWaitCard">
<summary><b><code>startWaitCard</code></b> → <code>{ remove: () => void }</code><br><b><code>cancelChoiceCardByKey</code></b> → <code>void</code></summary>

<br>

```js
const wait = api.startWaitCard(options)
api.cancelChoiceCardByKey(cancelKey)
```

`startWaitCard` shows a "waiting for X" card right away, outside the queue, until you call `remove()`.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| **inside `options`** | | | |
| <kbd>title</kbd> | `string` | `"WAITING"` | Card header |
| <kbd>description</kbd> | `string` | `""` | Card text |
| <kbd>waitMessage</kbd> | `string` | `"Waiting for response…"` | Status line |
| <kbd>originToken</kbd> / <kbd>relatedToken</kbd> | `Token` | `null` | Tokens shown on the card |
| <kbd>item</kbd> | `Item` | `null` | Source item shown on the card |
| <kbd>onCancel</kbd> | `() => void` | no-op | Runs when the card's Cancel button is clicked. The card stays until `remove()` |

`cancelChoiceCardByKey` closes the `startChoiceCard` started with that `cancelKey`, as if cancelled: it resolves `null` and no choice callback runs. A queued card resolves `null` without showing. An unknown or settled key does nothing.

```js
const wait = api.startWaitCard({ title: 'MOVING TARGET', onCancel: () => wait.remove() });
wait.remove();

api.cancelChoiceCardByKey('rebound-ask');
```

</details>

<details id="openChoiceMenu">
<summary><b><code>openChoiceMenu</code></b> <sup>async</sup> → <code>void</code></summary>

<br>

```js
await api.openChoiceMenu()
```

GM dialog that configures and broadcasts a choice card or vote to the active users.

| Mode | Behavior |
|:-----|:---------|
| **Vote** | Each recipient gets a vote card. GM sees live tally, picks winner. |
| **Hidden Vote** | Same, but voters can't see each other's selections. |
| **Pick One (OR)** | First player to click wins. Others dismissed. |
| **Pick All (AND)** | Every recipient must confirm before flow resolves. |

</details>

<details id="startVoteCard">
<summary><b><code>startVoteCard</code></b> <sup>async</sup> → <code>{ choiceIdx, responderIds } | null</code></summary>

<br>

```js
const done = await api.startVoteCard(options)
```

Every listed voter gets a card and casts one choice. Only the caller sees the tally and can confirm to close the vote. Resolves `{ choiceIdx, responderIds }` on confirm (the winning index and the users who voted), `null` if dismissed.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| **inside `options`** | | | |
| <kbd>choices</kbd> | `Array<{ text, icon?, callback?, data? }>` | `[]` | The options voters pick from |
| <kbd>title</kbd> | `string` | card default | Card header |
| <kbd>description</kbd> | `string` | `""` | Subtitle text |
| <kbd>icon</kbd> | `string` | none | FontAwesome class |
| <kbd>headerClass</kbd> | `string` | `""` | Extra CSS class |
| <kbd>userIdControl</kbd> | `string\|string[]\|null` | `null` | Voter user IDs |
| <kbd>hidden</kbd> | `boolean` | `false` | Voters cannot see each other's counts |

```js
await api.startVoteCard({
    title: 'NEXT MISSION',
    choices: [{ text: 'Assault' }, { text: 'Recon' }],
    userIdControl: game.users.filter(u => !u.isGM).map(u => u.id)
});
```

</details>

<details id="confirmCard">
<summary><b><code>confirmCard</code></b> <sup>async</sup> → <code>boolean</code><br><b><code>askCard</code></b> <sup>async</sup> → <code>{ confirmed, responderIds }</code><br><b><code>pickCard</code></b> <sup>async</sup> → <code>entry | null</code></summary>

<br>

```js
const ok = await api.confirmCard({ title, description, confirmText, confirmIcon, ... })
const ask = await api.askCard({ title, description, yesText, noText, owner, ... })
const entry = await api.pickCard(entries, { label, entryIcon, title, description, ... })
```

Sugar over `startChoiceCard`. Extra options (`owner`, `originToken`, `relatedToken`, `item`, `userIdControl`, ...) pass through.

`confirmCard` shows a single button (`confirmText`, default `"Confirm"`). Resolves `true` when clicked, `false` on dismiss.

`askCard` shows two buttons (`yesText`/`noText`, default `"Use"`/`"Skip"`, plus `yesIcon`/`noIcon`). The interrupt `preConfirm` shape: `return (await api.askCard({...})).confirmed`.

`pickCard` maps `entries` to buttons and resolves the picked entry (dismiss = `null`).

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| **inside `options`** | | | |
| <kbd>confirmText</kbd> | `string` | `"Confirm"` | `confirmCard` button label |
| <kbd>confirmIcon</kbd> | `string` | `null` | `confirmCard` button icon |
| <kbd>yesText</kbd> / <kbd>noText</kbd> | `string` | `"Use"` / `"Skip"` | `askCard` button labels |
| <kbd>yesIcon</kbd> / <kbd>noIcon</kbd> | `string` | `"fas fa-check"` / `"fas fa-times"` | `askCard` button icons |
| <kbd>owner</kbd> | `Token` | `null` | Routes control to that token's owner, active-GM fallback. An explicit `userIdControl` wins |
| <kbd>label</kbd> | `string\|(entry) => string` | `entry.name` | `pickCard` button text: property name or function |
| <kbd>entryIcon</kbd> | `string\|(entry) => string` | `null` | `pickCard` button icon: fixed or per entry |

```js
const { confirmed } = await api.askCard({ title: 'BRACE?', yesText: 'Brace', noText: 'Pass', owner: reactorToken });
```

</details>

<details id="rollCard">
<summary><b><code>rollCard</code></b> <sup>async</sup> → <code>{ total, formula, roll } | null</code></summary>

<br>

```js
const result = await api.rollCard({ title, roll, originToken, relatedToken, item })
```

Card with an editable roll input (preset by `roll`, default `"1d20"`). Rolls to chat as `originToken`. `null` on cancel. Shows on the calling client, use [`asOwner`](#asOwner) to show it to the token's owner.

```js
const result = await api.rollCard({ title: "REBOUND", roll: "1d6", originToken: reactorToken, item });
```

</details>

## Zones & Templates

<details id="placeZone">
<summary><b><code>placeZone</code></b> <sup>async</sup> → <code>Array&lt;{ x, y, template }&gt; | null</code></summary>

<br>

```js
await api.placeZone(casterToken, options)
```

`casterToken` is the range-measurement origin. Each entry carries the placed `MeasuredTemplateDocument` as `template`, and it drops straight into `tokensInTemplate`. `null` on cancel, or when nothing was placed.

Passing `x` and `y` places the zone at that world point directly and skips the card entirely.

Placing by hand keeps the tokens you had selected.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| **inside `options`** | | | |
| <kbd>range</kbd> | `number` | `null` | Max range highlight |
| <kbd>rangeOrigin</kbd> | `{x, y}\|Token` | `null` | Override the range-measurement origin |
| <kbd>soft</kbd> | `boolean` | `true` | Out-of-range placements warn but stay, like [`chooseToken`](#chooseToken). `false` refuses them and asks again |
| <kbd>los</kbd> | `boolean` | `true` | Range highlight clipped by line of sight, and a placement out of sight warns like one out of range. Needs the `rangePulseLos` setting |
| <kbd>size</kbd> | `number` | `1` | Zone size |
| <kbd>type</kbd> | `string` | `"Blast"` | `"Blast"`, `"Burst"`, `"Cone"`, `"Line"` |
| <kbd>fillColor</kbd> | `string` | `"#ff6400"` | Template color |
| <kbd>borderColor</kbd> | `string` | `"#964611ff"` | Template border. That default only applies on the no-templatemacro fallback, templatemacro's own default is `#000000` |
| <kbd>texture</kbd> | `string` | `null` | Optional texture path |
| <kbd>count</kbd> | `number` | `1` | Number of zones (-1 for unlimited) |
| <kbd>x</kbd> / <kbd>y</kbd> | `number` | `null` | World point for direct placement, no card |
| <kbd>elevation</kbd> | `number` | caster's elevation | Base elevation of the zone |
| <kbd>elevationAware</kbd> | `boolean` | `true` | Zone only contains tokens inside its elevation band |
| <kbd>autoElevation</kbd> | `boolean` | `true` | Zone sits on the ground elevation under it instead of the caster's |
| <kbd>attachToToken</kbd> | `TokenDocument\|string` | `null` | Attach the template to that token so it follows it |
| <kbd>tmacGraphics</kbd> | `Object` | `null` | templatemacro graphics-state overrides, merged over `preset` |
| <kbd>useCustomRender</kbd> | `boolean` | `true` | Render in templatemacro's Advanced Mode. `false` opts out |
| <kbd>hooks</kbd> | `Object` | `{}` | templatemacro hooks (see below) |
| <kbd>dangerous</kbd> | `Object` | `null` | `{ damageType, damageValue }`: ENG check on entry/turn start |
| <kbd>statusEffects</kbd> | `Array` | `[]` | Status effect IDs applied to tokens inside |
| <kbd>difficultTerrain</kbd> | `Object` | `null` | `{ movementPenalty, isFlatPenalty }`: Lancer Automations Ruler movement cost |
| <kbd>centerLabel</kbd> | `string` | `""` | Text at center of template on canvas |
| <kbd>preset</kbd> | `string` | `null` | Template Macro library preset (name or id): its graphics and actions become the zone's base look |
| <kbd>title</kbd> | `string` | `"PLACE ZONE"` | Card header |
| <kbd>expires</kbd> | `Object` | `null` | `{ on: 'ownerTurnStart'\|'ownerTurnEnd', originToken?, turns? }`: template auto-deletes on that combat event (default origin = caster, and `turns` > 1 survives that many occurrences) |
| <kbd>key</kbd> | `string` | `null` | Stamps the placed templates with this key for the caster, for [`findZones`](#findZones) and `clearZones` |
| <kbd>replace</kbd> | `boolean` | `false` | With `key`: delete the caster's zones with that key before placing. Cancelling the new placement still leaves them deleted |
| <kbd>deferCreate</kbd> | `boolean` | `false` | Blast only: placing only marks the spots, the templates are created on Confirm |
| <kbd>onConfirm</kbd> | `(spots: Array<{ x, y, template }>) => any` | `null` | Runs on Confirm, before deferred templates are created (`template` is `null` then) |

`hooks`, `dangerous`, `statusEffects`, `difficultTerrain`, `centerLabel` and `preset` all need templatemacro. Without it the zone falls back to a plain Lancer template and those options are ignored.

<details>
<summary><b>Custom Logic via <code>hooks</code></b></summary>

Each hook entry supports two formats:

| Format | Description |
|:-------|:------------|
| `{ command: string, asGM: boolean }` | JS code stored in template flags (persists across reloads) |
| `{ function: Function, asGM: boolean }` | Saved as source, so it must be a self-contained `function` expression, not an arrow. The placing client runs it in memory. Other clients and reloads run the saved body with `context` as `this` |

Both formats **stack**.

**Trigger List:** `created`, `deleted`, `moved`, `hidden`, `revealed`, `entered`, `left`, `through`, `staying`, `turnStart`, `turnEnd`.

**Available Variables:** `template`, `scene`, `token`, `context` (`this` in command strings).

</details>

**Examples:**
```js
placeZone(token, { size: 2, dangerous: { damageType: "kinetic", damageValue: 5 } });

placeZone(token, { size: 2, statusEffects: ["impaired", "lockon"] });

placeZone(token, { size: 2, difficultTerrain: { movementPenalty: 1, isFlatPenalty: true } });

api.placeZone(token, {
    size: 2,
    hooks: {
        entered: {
            function: function (template, scene, token) {
                const api = game.modules.get('lancer-automations').api;
                api.applyEffectsToTokens({ tokens: [token], effectNames: ["impaired"] });
            },
            asGM: true
        }
    }
});
```

</details>

<details id="findZones">
<summary><b><code>findZones</code></b> → <code>MeasuredTemplateDocument[]</code><br><b><code>clearZones</code></b> <sup>async</sup> → <code>Promise&lt;number&gt;</code></summary>

<br>

```js
api.findZones(owner, key)
await api.clearZones(owner, key)
```

**Params:** <kbd>owner</kbd> `Token|TokenDocument` the caster · <kbd>key</kbd> `string` the `key` given to `placeZone`

`findZones` returns the zones that token placed with that key, on the viewed scene. The match is on the token id, so unlinked copies keep separate zones. `clearZones` deletes them, through the GM when you can't, and returns how many it found.

```js
if (api.findZones(reactorToken, 'rift').length === 0) return false;
await api.clearZones(reactorToken, 'rift');
```

</details>

<details id="smokeZoneGraphics">
<summary><b><code>smokeZoneGraphics</code></b> → <code>Object</code><br><b><code>healCloudGraphics</code></b> → <code>Object</code></summary>

<br>

```js
api.smokeZoneGraphics()
api.healCloudGraphics()
```

The "Smoke" preset's templatemacro graphics state (animated JB2A smoke fill, grey outline, above tokens), ready for `placeZone`'s `tmacGraphics`. Picks whichever JB2A module is installed. `healCloudGraphics` is the same for the blue healing cloud of the "Nanite Cloud" preset.

**Example:**
```js
await api.placeZone(token, { size: 2, tmacGraphics: api.smokeZoneGraphics() });
```

</details>

<details id="tokensInTemplate">
<summary><b><code>tokensInTemplate</code></b> → <code>Array&lt;Token&gt;</code></summary>

<br>

```js
const targets = api.tokensInTemplate(templateOrResult)
```

Actor-bearing Tokens currently inside a template. Wraps templatemacro's `findContained` (elevation/terrain-aware, multi-cell + donut templates). Returns `[]` if templatemacro is inactive.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>templateOrResult</kbd> | `MeasuredTemplateDocument \| MeasuredTemplate \| { template }` | A template document, its placeable, or a `placeZone` result |

```js
const [tpl] = await api.placeZone(casterToken, { size: 1, type: "Blast" });
const targets = api.tokensInTemplate(tpl);
if (targets.length) await api.executeDamageRoll(casterToken, targets, 5, "explosive", "Javelin Missile");
```

</details>

## Placement & Movement

<details id="placeToken">
<summary><b><code>placeToken</code></b> <sup>async</sup> → <code>Promise&lt;Array&lt;TokenDocument&gt;|null&gt;</code></summary>

<br>

```js
await api.placeToken(options)
```

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| **inside `options`** | | | |
| <kbd>actor</kbd> | `Actor\|Array<Actor>\|Array<{actor, extraData}>` | `null` | Single Actor, Array of Actors, or Array of `{actor, extraData}`. Array shows selector. |
| <kbd>range</kbd> | `number` | `null` | Placement range |
| <kbd>los</kbd> | `boolean` | `true` | Placement range clipped and checked by line of sight. Needs the `rangePulseLos` setting |
| <kbd>cells</kbd> | `Array<string \| {col, row}>` | `null` | Allowed cells, as `"col,row"` keys or offsets. Only these light up, within `range` when it is set. Others warn but still place |
| <kbd>count</kbd> | `number` | `1` | Total tokens to place |
| <kbd>extraData</kbd> | `Object` | `{}` | Token data overrides, deep-merged over the prototype token, so nested flags merge key by key |
| <kbd>origin</kbd> | `Token\|{x: number, y: number}` | `null` | Measurement origin |
| <kbd>onSpawn</kbd> | `(newTokenDoc: TokenDocument, origin: Token) => void \| Promise<void>` | `null` | Runs once per spawned token, awaited |
| <kbd>title</kbd> | `string` | `"PLACE TOKEN"` | Card header |
| <kbd>noCard</kbd> | `boolean` | `false` | Skip info card |
| <kbd>disposition</kbd> | `number` | `null` | Token disposition override |
| <kbd>team</kbd> | `string` | `null` | token-factions team override |
| <kbd>elevation</kbd> | `number` | `null` | Placement elevation |

```js
await api.placeToken({ actor: turretActor, origin: casterToken, range: 2 });
```

</details>

<details id="moveToken">
<summary><b><code>moveToken</code></b> <sup>async</sup> → <code>TokenDocument | TokenDocument[] | null</code></summary>

<br>

```js
await api.moveToken(token, options)
```

Moves the token straight to `destination`, no picker. Without `destination`, opens `moveTokenRuler` with the same options, and `teleport` becomes the `blink` action. Token arrays only work without `destination`.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>token</kbd> | `Token \| Token[]` | *required* | The token(s) to move |
| **inside `options`** | | | |
| <kbd>destination</kbd> | `{x: number, y: number}` | `null` | Center point (world coords), snapped to the grid. If omitted, interactive picker. |
| <kbd>teleport</kbd> | `boolean` | `false` | Move as the `blink` action (teleport animation, recorded as teleport) |
| <kbd>action</kbd> | `string` | `null` | Movement action key (see below). Animates the move as that type, forced (ignores walls/cost). Takes precedence over `teleport`. |
| <kbd>range</kbd> | `number` | `-1` | Max movement budget (interactive mode), soft warning only |
| <kbd>cost</kbd> | `number` | `null` | Fixed movement cost recorded instead of the measured one |
| <kbd>free</kbd> | `boolean` | `false` | Interactive mode: free movement, no cap consumption, involuntary |
| <kbd>urgent</kbd> | `boolean` | `false` | Interactive mode: jump the card queue |
| <kbd>canBeBlocked</kbd> | `boolean` | `false` | Direct mode: stop the move before blocking token bodies |
| <kbd>disengage</kbd> | `boolean` | `false` | The move ignores engagement and provokes no reactions, see [`moveTokenRuler`](#moveTokenRuler) |
| <kbd>title</kbd> | `string` | `"TELEPORT"` / `"MOVE"` | Card header (interactive mode). Defaults to TELEPORT when `teleport` is on |
| <kbd>description</kbd> | `string` | `"Select destination."` | Card description |
| <kbd>icon</kbd> | `string` | none | FontAwesome class for the card |
| <kbd>headerClass</kbd> | `string` | `""` | Extra CSS class on the card header |

**`action` keys** (the same actions the `M` movement-type wheel offers):

| Key | Wheel label | Availability |
|:----|:------------|:-------------|
| `walk` | Walk | always |
| `fly` | Fly | always |
| `climb` | Climb | always |
| `jump` | Jump | always |
| `blink` | Teleport | always |
| `ignore` | Ignore Elevation | always |
| `crawl` | Crawl | only while prone |
| `forced` | Forced | GM only |

`swim` and `burrow` are disabled by the Lancer system. `displace` is the internal fallback for unknown keys. The API forwards `action` straight to `token.document.move`, so it accepts any key in `CONFIG.Token.movement.actions`. `canSelect` only governs the wheel, not code-driven moves.

```js
await api.moveToken(token, { teleport: true, range: 5 });
```

</details>

<details id="moveTokenRuler">
<summary><b><code>moveTokenRuler</code></b> <sup>async</sup> → <code>TokenDocument | TokenDocument[] | Array&lt;{token, path}&gt; | null</code></summary>

<br>

```js
await api.moveTokenRuler(tokenOrTokens, options)
```

Interactive drag-ruler with pathfinding: Ctrl+click adds a waypoint, right-click removes the last one, Confirm commits. Several tokens are planned in turn and committed together. Used by `knockBackToken`, `boostMove` and `moveToken` without `destination`.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>tokenOrTokens</kbd> | `Token \| Token[]` | *required* | The token(s) to move. Return matches the input shape |
| **inside `options`** | | | |
| <kbd>range</kbd> | `number` | `-1` | Max movement budget in grid units (-1 = unlimited), soft warning only |
| <kbd>free</kbd> | `boolean` | `false` | Free movement: no cap consumption, involuntary |
| <kbd>disengage</kbd> | `boolean` | `false` | The move ignores engagement and provokes no reactions. `moveInfo.isDisengaged` is true on its move triggers |
| <kbd>action</kbd> | `string` | `null` | Movement action key, same table as `moveToken`. Teleport and forced actions ignore walls and cost |
| <kbd>cost</kbd> | `number` | `null` | Fixed movement cost recorded instead of the measured path cost |
| <kbd>title</kbd> | `string` | `"MOVE"` | Card header |
| <kbd>description</kbd> | `string` | `"Select destination."` | Card description |
| <kbd>icon</kbd> | `string` | none | FontAwesome class for the card |
| <kbd>headerClass</kbd> | `string` | `""` | Extra CSS class on the card header |
| <kbd>urgent</kbd> | `boolean` | `false` | Jump the card queue |
| <kbd>planOnly</kbd> | `boolean` | `false` | Resolve the planned paths without moving. Returns `Array<{token, path}>` |
| <kbd>awayFrom</kbd> | `Token \| {x, y}` | `null` | Lights only the spaces directly away from this token or point. Others warn but still work |
| <kbd>presets</kbd> | `Record<tokenId, {x, y}>` | `{}` | Destination already picked per token, top-left in pixels. Confirm accepts it as is: a straight path, not checked against range or `awayFrom` |
| <kbd>stayAdjacentTo</kbd> | `Token` | `null` | A click must pick a space next to this token, otherwise it warns and is refused |

Returns the moved document(s), the plans with `planOnly`, or `null` on cancel.

</details>

<details id="boostMove">
<summary><b><code>boostMove</code></b> <sup>async</sup> → <code>TokenDocument | null</code></summary>

<br>

```js
await api.boostMove(token, options)
```

Triggers the Boost action, then opens the ruler move with that Boost's full length as the budget (Speed, Boost bonuses and opt-in extras taken at the Boost). With a free Boost option up, it first asks which to spend. It calls the ruler directly, not `moveToken`, so card options pass through but `destination`, `teleport`, `action` and `canBeBlocked` do not apply.

</details>

<details id="knockBackToken">
<summary><b><code>knockBackToken</code></b> <sup>async</sup> → <code>Array</code></summary>

<br>

```js
await api.knockBackToken(tokens, distance, options)
```

Knockback with the drag-ruler picker: plan a destination per token, Confirm commits all as forced moves (`onInvoluntaryMove` fires per token). Returns the planned moves, `[]` on cancel.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>tokens</kbd> | `Token \| Token[]` | *required* | Tokens to knock back |
| <kbd>distance</kbd> | `number` | *required* | Knockback distance in spaces (-1 = unlimited) |
| **inside `options`** | | | |
| <kbd>title</kbd> | `string` | `"KNOCKBACK"` | Card header |
| <kbd>description</kbd> | `string` | `"Select destination for each token."` | Card description |
| <kbd>triggeringToken</kbd> | `Token` | `null` | The token causing the move (for `onInvoluntaryMove` trigger) |
| <kbd>actionName</kbd> | `string` | `""` | Source action name (enables `onlyOnSourceMatch`) |
| <kbd>item</kbd> | `Item` | `null` | Source item |
| <kbd>asVoluntary</kbd> | `boolean` | `false` | If true, moves go through the voluntary path (`onPreMove`/`onMove` fire, no `onInvoluntaryMove`). |
| <kbd>setElevation</kbd> | `boolean` | `false` | Set destination elevation from the terrain under it |
| <kbd>icon</kbd> | `string` | `"fas fa-arrow-right"` | FontAwesome class for the card |
| <kbd>headerClass</kbd> | `string` | `""` | Extra CSS class on the card header |
| <kbd>urgent</kbd> | `boolean` | `true` | Pass `false` to wait in the card queue |
| <kbd>awayFrom</kbd> | `Token \| {x, y}` | `null` | Point of origin, see `moveTokenRuler` |
| <kbd>presets</kbd> / <kbd>stayAdjacentTo</kbd> | | | Passed to `moveTokenRuler`, see there. Grapple uses them to drag a held token |

```js
await api.knockBackToken([target], 3, { triggeringToken: reactorToken, awayFrom: reactorToken });
```

</details>

<details id="revertMovement">
<summary><b><code>revertMovement</code></b> <sup>async</sup> → <code>boolean</code></summary>

<br>

```js
await api.revertMovement(token, destination)
```

Reverts one step of the token's movement history. If the token has no movement history and `destination` is provided, moves there instead.

The boolean is not success. It means the history is now clean, 0 or 1 waypoints left. So `false` means the step was reverted and more history remains behind it: one call undoes one step, and the intended use is a loop. Nothing left to revert returns `true`. Not owning the token returns `false` with a warning.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>token</kbd> | `Token` | *required* | The token to revert |
| <kbd>destination</kbd> | `{x, y}` | `null` | Override destination (world coordinates) |

```js
while (!await api.revertMovement(token))
    await new Promise(resolve => setTimeout(resolve, 250));
```

</details>


---

## Deployables & Thrown Weapons

<details id="addDeployableSpec">
<summary><b><code>addDeployableSpec</code></b> <sup>async</sup> → <code>string | null</code><br><b><code>getDeployableSpecs</code></b> → <code>Object[]</code><br><b><code>updateDeployableSpec</code></b> <sup>async</sup> → <code>string | null</code><br><b><code>removeDeployableSpec</code></b> <sup>async</sup> → <code>Promise&lt;any&gt;</code></summary>

<br>

```js
await api.addDeployableSpec(target, spec, opts)
api.getDeployableSpecs(target)
await api.updateDeployableSpec(target, lid, patch)
await api.removeDeployableSpec(target, lid)
```

Defines a deployable from plain data, no LCP or compendium needed. The spec is stored on the holder and its LID is listed like `addExtraDeploymentLids`, so it deploys, links and fires `onDeploy` like an LCP deployable. `addDeployableSpec` returns the LID and skips the write when the stored spec is the same, so it is safe in `onInit`.

The first deploy creates a world actor "Name [Owner]" in the **Deployable Folder** (`deployableFolderName`). Players without actor creation rights go through the GM. Later deploys reuse that actor, and a changed spec updates it on the next deploy.

**Spec:** an LCP v2 deployable object (`name`, `type`, `detail`, `activation`, `deactivation`, `recall`, `redeploy`, `instances`, `hp`, `armor`, `evasion`, `edef`, `heatcap`, `save`, `size`, `speed`, `actions`, `tags`, `counters`) plus:

| Key | Type | Default | Description |
|:----|:-----|:--------|:------------|
| <kbd>lid</kbd> | `string` | `la_dep_<name>` | Deployable LID |
| <kbd>img</kbd> | `string` | type icon | Actor image |
| <kbd>tokenImg</kbd> | `string` | `img` | Token image |
| <kbd>extraActions</kbd> | `Array` | `[]` | Extra actions on the deployable, same entries as [`addExtraActions`](API_HUD.md#addExtraActions) |

`hp` takes a number or a formula with `{grit}` / `{ll}`. `type` is `Deployable`, `Drone` or `Mine`.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>target</kbd> | `Item\|Actor\|Token` | Holder. Token/Actor stores on the actor |
| <kbd>spec</kbd> | `Object` | Deployable spec |
| <kbd>opts</kbd> | `{ tier?, range?, count? }` | Same as the `addExtraDeploymentLids` entry opts |
| <kbd>lid</kbd> | `string` | Spec LID |
| <kbd>patch</kbd> | `Object` | Keys merged into the stored spec |

`removeDeployableSpec` also removes the LID and its opts. The world actor it created stays.

```js
onInit: async function (token, item, api) {
    for (const tier of [1, 2, 3])
        await api.addDeployableSpec(item, {
            lid: `la_dep_engineer_turret_t${tier}_npc`,
            name: "Engineer Turret",
            type: "Deployable",
            size: 0.5,
            hp: [5, 8, 10][tier - 1],
            evasion: 10,
            edef: 10,
            activation: "Quick",
            actions: [{ name: "Turret Attack", activation: "Free", detail: "Attack the nearest hostile within Range 10." }]
        }, { tier });
}
```

</details>

<details id="registerDeployables">
<summary><b><code>registerDeployables</code></b> → <code>void</code><br><b><code>findDeployableSpec</code></b> → <code>Object | null</code></summary>

<br>

```js
api.registerDeployables(specs)
api.findDeployableSpec(lid, { item, actor })
```

`registerDeployables` registers specs in memory, keyed by LID. Call it from a startup script: it runs on every client at ready, and the registry is empty after a reload. Items still list the LIDs with `addExtraDeploymentLids`.

`findDeployableSpec` returns the spec a LID resolves to: on the item, then the actor, then the actor's items, then the registry.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>specs</kbd> | `Object<string, Object>` | Specs keyed by LID. A spec's own `lid` wins over its key |
| <kbd>lid</kbd> | `string` | Deployable LID |
| <kbd>item</kbd> / <kbd>actor</kbd> | `Item` / `Actor` | Holders to search |

```js
api.registerDeployables({
    la_dep_miner_pulverizer_charge_t1_npc: { name: "Pulverizer Charge", type: "Mine", size: 0.5, hp: 1, evasion: 10, edef: 10 }
});
```

</details>

<details id="createDeployableActor">
<summary><b><code>createDeployableActor</code></b> <sup>async</sup> → <code>Actor | null</code><br><b><code>buildDeployableData</code></b> → <code>Object</code></summary>

<br>

```js
await api.createDeployableActor(spec, { owner })
api.buildDeployableData(spec)
```

`createDeployableActor` creates the owner's world actor for a spec without placing a token, or returns the existing one, updated when the spec changed. `buildDeployableData` returns the actor data a spec builds, without creating anything.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>spec</kbd> | `Object` | Deployable spec, see [`addDeployableSpec`](#addDeployableSpec) |
| <kbd>owner</kbd> | `Actor` | *required*. Owner actor |

</details>

<details id="addExtraDeploymentLids">
<summary><b><code>addExtraDeploymentLids</code></b> <sup>async</sup> → <code>Promise&lt;any&gt;</code><br><b><code>addExtraDeploymentActor</code></b> <sup>async</sup> → <code>Promise&lt;any&gt;</code><br><b><code>removeExtraDeploymentActor</code></b> <sup>async</sup> → <code>Promise&lt;any&gt;</code></summary>

<br>

```js
await api.addExtraDeploymentLids(target, lids)
await api.addExtraDeploymentActor(target, actors)
await api.removeExtraDeploymentActor(target, actors)
```

Item / Actor / Token target. Item stores on itself and feeds `getItemDeployables`. Token/Actor stores on the actor and feeds `getActorDeployables`. Both apply the tier gate with the actor as owner.

**NPC tier:** gate each entry to a tier (1-3, unset = all tiers), either:

- inline: `addExtraDeploymentLids(item, [{ lid: 'dep_drone_t1', tier: 1 }, { lid: 'dep_drone_t2', tier: 2 }])`
- or separately: `setExtraDeployableOpts(target, key, { tier })`

Entries are deduped by LID, so per-tier entries need distinct LIDs. Legacy: with no explicit tiers, 3 LIDs on an NPC still read positionally as T1/T2/T3.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>target</kbd> | `Item\|Actor\|Token` | Holder |
| <kbd>lids</kbd> | `string\|Array<string\|{lid,tier?,range?,count?}>` | LID(s), or `{ lid, ...opts }` to gate/size each inline |
| <kbd>actors</kbd> | `Actor\|string\|Array<Actor\|string>` | Actor doc(s) or UUID(s) |

```js
await api.addExtraDeploymentLids(actor, ['dep_turret_drone']);
```

</details>

<details id="getActorDeployables">
<summary><b><code>getActorDeployables</code></b> → <code>string[]</code><br><b><code>getLinkedDeployables</code></b> → <code>string[]</code></summary>

<br>

```js
api.getActorDeployables(tokenOrActor)
api.getLinkedDeployables(source)   // Item/Actor/Token, combined LIDs+UUIDs
```

**Params:** <kbd>tokenOrActor</kbd> / <kbd>source</kbd> `Item|Actor|Token`

`getActorDeployables` reads the actor-stored entries, tier-gated. `getLinkedDeployables` returns the combined LIDs and UUIDs for any holder. `getAllItemDeployables` reads the item flags only, ungated.

</details>

<details id="getExtraDeployableOpts">
<summary><b><code>getExtraDeployableOpts</code></b> → <code>{ range?, count?, tier?, ownMove?, speed?, ownActions? } | null</code><br><b><code>setExtraDeployableOpts</code></b> <sup>async</sup> → <code>Promise&lt;any&gt;</code></summary>

<br>

```js
api.getExtraDeployableOpts(target, key)
await api.setExtraDeployableOpts(target, key, opts)
```

Per-deployable settings keyed by LID or UUID. `opts` is a patch merged into the stored entry, and a `null` or `''` value removes that key.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>target</kbd> | `Item\|Actor\|Token` | Holder |
| <kbd>key</kbd> | `string` | LID or actor UUID |
| **inside `opts`** | | |
| <kbd>range</kbd> | `number` | Placement range. Wins over the `deployRange` flag |
| <kbd>count</kbd> | `number` | How many to place. Wins over `deployCount` and the deployable's `instances` |
| <kbd>tier</kbd> | `1\|2\|3` | NPC owner tier gate |
| <kbd>ownMove</kbd> | `boolean` | Moves on its own: the deployable has its own movement while its owner is in a started combat, reset at the owner's turn start |
| <kbd>speed</kbd> | `number` | With `ownMove`. Empty uses the deployable's own speed, else the owner's |
| <kbd>ownActions</kbd> | `boolean` | Own actions: its actions are paid by the deployable, not the owner |

`ownMove`, `speed` and `ownActions` are read from the granting item first, then the owner actor, keyed by the deployable's LID.

```js
await api.setExtraDeployableOpts(actor, 'dep_turret_drone', { count: 2, range: 3 });
await api.setExtraDeployableOpts(item, 'dep_turret_drone', { ownMove: true, ownActions: true });
```

</details>

<details id="setHidePrimaryAction">
<summary><b><code>setHidePrimaryAction</code></b> <sup>async</sup> → <code>Promise&lt;any&gt;</code><br><b><code>isPrimaryActionHidden</code></b> → <code>boolean</code></summary>

<br>

```js
await api.setHidePrimaryAction(itemOrUuid, hidden)   // hidden defaults to true
api.isPrimaryActionHidden(item)
```

Hides an item's primary (base) action row in the HUD, leaving only its deployables / extra actions. Also toggleable via the item's Extra Config dialog ("Hide primary action" checkbox). Applies to mech systems and NPC features.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>itemOrUuid</kbd> | `Item\|string` | Item doc or its UUID |
| <kbd>hidden</kbd> | `boolean` | `true` (default) hides, `false` restores |

`isPrimaryActionHidden` takes the `item` doc.

```js
await api.setHidePrimaryAction(item, true);
```

</details>

<details id="promptLinkOrUnlinkActor">
<summary><b><code>promptLinkOrUnlinkActor</code></b> <sup>async</sup> → <code>Promise&lt;void&gt;</code></summary>

<br>

```js
await api.promptLinkOrUnlinkActor(ownerToken)
```

Picker that toggles the deployable-owner link flag (`ownerActorUuid` + `ownerName`) on the picked token. Already-linked tokens show as invalid with a click-to-unlink warning.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>ownerToken</kbd> | `Token` | Owner |

</details>

<details id="getItemDeployables">
<summary><b><code>getItemDeployables</code></b> → <code>string[]</code></summary>

<br>

```js
api.getItemDeployables(item, actor)
```

Effective deployable LIDs for an item: `system.deployables` (`system.core_system.deployables` on frames) + extra flags, tier-gated for NPC owners, honoring `tier_override`:

- Explicit `tier` opts win.
- No explicit tiers = legacy 1-or-3 positional slice.

`getAllItemDeployables(item)` = same list unfiltered. `linkTierGate(entry, actor, item?)` / `getOwnerTier(actor, item?)` expose the gate.

| Param | Type | Description |
|:------|:-----|:------------|
| <kbd>item</kbd> | `Item` | The item document |
| <kbd>actor</kbd> | `Actor` | Optional. Owner actor (needed for NPC tier selection) |

</details>

<details id="placeDeployable">
<summary><b><code>placeDeployable</code></b> <sup>async</sup> → <code>Promise&lt;TokenDocument[] | null&gt;</code></summary>

<br>

```js
await api.placeDeployable(options)
```

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| **inside `options`** | | | |
| <kbd>deployable</kbd> | `Actor\|string\|Object\|Array` | *required* | LID, Actor, [spec](#addDeployableSpec), or array (shows selector) |
| <kbd>ownerActor</kbd> | `Actor` | *required* | Owner |
| <kbd>systemItem</kbd> | `Item` | `null` | Parent item |
| <kbd>consumeUse</kbd> | `boolean` | `false` | Consumes system use |
| <kbd>fromCompendium</kbd> | `boolean` | `false` | Creates new actor if not in world |
| <kbd>width</kbd> | `number` | `null` | Width override |
| <kbd>height</kbd> | `number` | `null` | Height override |
| <kbd>range</kbd> | `number` | `deployRange` flag, else `1` | Placement range. The option wins over the flag. With neither, a Drone uses the owner's Sensors (5 for a pilot) |
| <kbd>count</kbd> | `number` | `deployCount` flag, else the deployable's `instances`, else `1` | Total to place. The option wins over the flag |
| <kbd>at</kbd> | `Token\|Object` | `null` | Measurement origin |
| <kbd>title</kbd> | `string` | `"DEPLOY"` | Card title |
| <kbd>description</kbd> | `string` | `""` | Card text |
| <kbd>noCard</kbd> | `boolean` | `false` | Auto-confirm |
| <kbd>disposition</kbd> | `number` | owner's | Token disposition of a deployable actor this call creates |
| <kbd>team</kbd> | `string` | owner's | Token Factions team of a deployable actor this call creates |
| <kbd>elevationOffset</kbd> | `number` | `deployElevationOffset` flag, else `0` | Added to the ground elevation at the placement |

A LID resolves to the owner's world actor first, then a spec ([`findDeployableSpec`](#registerDeployables) order, starting with `systemItem`), then the compendium.

A spec with no world actor for this owner yet creates one, named "Name [Owner]", in the Deployable Folder. A user without actor creation rights gets it through the GM.

```js
await api.placeDeployable({ deployable: 'dep_turret_drone', ownerActor: actor, range: 2 });
await api.placeDeployable({ deployable: { name: "Smoke Drone", type: "Drone", hp: 5 }, ownerActor: actor });
```

</details>

<details id="beginDeploymentCard">
<summary><b><code>beginDeploymentCard</code></b> <sup>async</sup> → <code>true | null</code><br><b><code>deployWeaponToken</code></b> <sup>async</sup> → <code>Array&lt;TokenDocument&gt; | null</code></summary>

<br>

```js
await api.beginDeploymentCard({ actor, item, deployableOptions: [] })
await api.deployWeaponToken(weapon, ownerActor, originToken, options)
```

`beginDeploymentCard` resolves all deployable LIDs on an item and opens a `placeDeployable` session with an actor selector. It resolves `true` on confirm and `null` otherwise, never `false`. `deployWeaponToken` deploys a weapon as a token on the map, for thrown weapons.

**`beginDeploymentCard` options:**

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| **inside `options`** | | | |
| <kbd>actor</kbd> | `Actor` | *required* | Owner of the deployables |
| <kbd>item</kbd> | `Item` | *required* | Item whose deployable LIDs are resolved. Missing it warns and returns `null` |
| <kbd>deployableOptions</kbd> | `Array` | `[]` | Per-index `{ range, count }` overrides, matching the resolved LID order. The LID lookup still runs. First range wins, counts sum |

**`deployWeaponToken` positional args:** <kbd>weapon</kbd> `Item` · <kbd>ownerActor</kbd> `Actor` · <kbd>originToken</kbd> `Token`

**`deployWeaponToken` options:**

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| **inside `options`** | | | |
| <kbd>range</kbd> | `number` | `1` | Placement range |
| <kbd>at</kbd> | `Token\|Object` | `null` | Measurement origin |
| <kbd>title</kbd> | `string` | `"DEPLOY WEAPON"` | Card header |
| <kbd>description</kbd> | `string` | `""` | Card description |

```js
await api.beginDeploymentCard({ actor, item });
```

</details>

<details id="openDeployableMenu">
<summary><b><code>openDeployableMenu</code></b> <sup>async</sup> → <code>void</code><br><b><code>openThrowMenu</code></b> <sup>async</sup> → <code>void</code><br><b><code>openItemBrowser</code></b> <sup>async</sup> → <code>string | null</code></summary>

<br>

```js
await api.openDeployableMenu(actor)      // open deployable management menu
await api.openThrowMenu(actor)            // open throw weapon menu
await api.openItemBrowser(targetInput)    // open item browser
```

`openThrowMenu(actor?)` defaults to the controlled token's actor. `openItemBrowser(targetInput)` fills a jQuery input with the picked item and returns its LID.

</details>

<details id="recallDeployable">
<summary><b><code>recallDeployable</code></b> <sup>async</sup> → <code>{ deployableName, deployableId } | null</code><br><b><code>pickupWeaponToken</code></b> <sup>async</sup> → <code>{ weaponName, weaponId } | null</code></summary>

<br>

```js
await api.recallDeployable(ownerToken)    // recall a deployed token
await api.pickupWeaponToken(ownerToken)   // pick up a thrown weapon token
```

Both take the owner token (`ownerToken`) and open a picker over that owner's deployed or thrown tokens. `null` on cancel or when there is nothing to pick.

</details>

<details id="removeDeployableToken">
<summary><b><code>removeDeployableToken</code></b> <sup>async</sup> → <code>Promise&lt;void&gt;</code><br><b><code>pickUpThrownWeapon</code></b> <sup>async</sup> → <code>{ weaponName, weaponId }</code></summary>

<br>

```js
await api.removeDeployableToken(token)
await api.pickUpThrownWeapon(thrownToken)
```

**Params:** <kbd>token</kbd> / <kbd>thrownToken</kbd> `Token`, the placeable, not a TokenDocument

No picker: they act on the token you pass. `removeDeployableToken` deletes it. `pickUpThrownWeapon` turns the weapon back on in its owner's sheet and deletes the token.

- A player's call goes to the GM without waiting, and does nothing when no GM is online.
- Neither checks that the token is a deployable or a thrown weapon.
- Undo on the action tape puts the token back.

```js
await api.pickUpThrownWeapon(thrownToken);
```

</details>

---

## Hard Cover

<details id="spawnHardCover">
<summary><b><code>spawnHardCover</code></b> <sup>async</sup> → <code>Array&lt;TokenDocument&gt; | null</code></summary>

<br>

```js
await api.spawnHardCover(originToken, options)
```

Places tokens of a shared "Template Hard Cover" deployable actor, created on first use.

| Param | Type | Default | Description |
|:------|:-----|:--------|:------------|
| <kbd>originToken</kbd> | `Token` | *required* | Measurement origin |
| **inside `options`** | | | |
| <kbd>range</kbd> | `number` | `null` | Placement range, `null` = unlimited |
| <kbd>cells</kbd> | `Array<string \| {col, row}>` | `null` | Allowed cells, see [`placeToken`](#placeToken) |
| <kbd>count</kbd> | `number` | `1` | Number of hard covers |
| <kbd>size</kbd> | `number` | `1` | Token size in cells, 1 or 2. HP scales with it, 10 x size |
| <kbd>name</kbd> | `string` | `"Hard Cover"` | Display name |
| <kbd>title</kbd> | `string` | `"PLACE HARD COVER"` | Card header |
| <kbd>description</kbd> | `string` | `""` | Card description |

```js
await api.spawnHardCover(casterToken, { count: 2, range: 3, name: 'Rampart Wall' });
```

`api.hardCoverTokenFlags()` returns the LA token flags of this hard cover (solid, blocks line of sight per your LOS setting). Set them on any token to make it act the same.

```js
for (const [key, value] of Object.entries(api.hardCoverTokenFlags()))
    await api.setLAFlag(token.document, key, value);
```

</details>
