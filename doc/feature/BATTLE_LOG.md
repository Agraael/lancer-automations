# Battle Log

[← Back to Home](../index.md)

This is the first patron-requested feature. Well, sort of. I extrapolated a lot, and maybe went a bit too hard with it. It grows bit by bit, so it is not perfect yet.

So what is it? It tries to track everything that happens during a combat and hand you back a cool-ass recap at the end, like an XCom game.

<img src="../vid/bl-recap.gif" width="80%"/>

---

## Settings

The **Battle Log** tab:

- **Enable Battle Log** (on by default)
- **Disable awards**
- **Theme music**: a default, or one per outcome

---

## Ending a combat

When a combat ends, the GM gets a card first:

1. Pick the outcome: **SUCCESS**, **PARTIAL**, or **FAILURE**.
2. Add whatever detail lines you want.
3. Set the **MVP** (leave it blank and it auto-picks from the awards).
4. Hit broadcast and the sequence plays for everyone.

---

## A word on accuracy

It is not magic. The log relies entirely on Foundry's encounter system: the combat, its rounds, and its turns. For it to see anything you need to:

- put every token in the encounter, players included
- start the combat
- advance rounds and turns as you play

A token outside the encounter is not tracked, and skipping rounds or turns throws off the per-round stats and the telemetry charts.

Because of how Foundry works, I can't tell whether you fired something on purpose or by accident. So the more accurately you play, the more accurate the recap.

### What it tracks

Kills, assists, accuracy, damage, movement, and saves, per token, so every grunt in a squad gets its own line.

- An item counts as "used" the moment it hits the chat.
- An assist is a hit or damage you landed on an enemy someone else finished off: the last blow is the kill and everyone else who hurt it gets the assist.

### What it can't see

Anything done by hand is invisible to it.

- HP edited on the sheet has no source, so nobody gets credit for that damage.
- A mech only counts as destroyed when it loses its last structure or stress through the roll, or gets deleted at 0. Toggling a destroyed status yourself does nothing.

To see what was actually recorded, hit **Telemetry debug** in the Battle Log tab. It lists every tracked token, puts a skull on the destroyed ones, and shows the event feed round by round.

---

## Squad

<img src="../vid/bl-squad.gif" width="80%"/>

One card per pilot. Each shows:

- the mech's HP and heat, structure and stress pips
- damage dealt and taken (physical/heat split in the tooltip)
- distance moved, kills and assists
- favorite weapon and most-used action
- save rates, repairs spent, core power used or held, and any gear lost

Accuracy has its own breakdown: ranged, melee, and tech hit rates, crits, and how much you dodged or blocked.

### Awards

Up top sit the awards, medals for how the fight went:

- most kills (**EXECUTIONER**)
- most physical damage (**HEAVY HITTER**)
- most assists (**SUPPORT**)
- best weapon hit rate, three shots minimum (**SHARPSHOOTER**)
- best tech hit rate (**HACKER**)
- most attacks dodged (**GHOST**), and more

- Each has a threshold, so it only shows when someone earns it.
- Each is worth 1 to 3 points depending on how hard it is. The **MVP** is whoever ends up with the highest total, damage dealt breaking a tie. A GM pick overrides that.

Not your thing? Flip **Disable awards**.

---

## Encounter

<img src="../vid/bl-encounter.gif" width="80%"/>

The enemy side. Each hostile gets a card with:

- whether it died and on which round
- who landed the kill and who assisted
- its tier, size, and frame

The nastiest ones pick up a **NEMESIS** or **TOP THREAT** badge.

---

## Telemetry

<img src="../vid/bl-telemetry.gif" width="80%"/>

The nerd tab: per-round line charts of the squad's HP, heat, damage, and kills/assists, from R0 (the start of combat) to the last round. Click a name to isolate one pilot, or toggle the squad total.

---

## Notable options

| Option | What it does |
|:--|:--|
| **Friendly mechs count as squad** | Squad membership normally means owned by a player. This also counts FRIENDLY mechs that no player owns, so GM-run pilots and solo testing still show up in the log. |
| **Default theme** | Played for all outcomes unless a specific one is set below. |
| **Success theme** | Overrides the default when the mission outcome is SUCCESS. |
| **Failure theme** | Overrides the default when the mission outcome is FAILURE. |
| **Partial theme** | Overrides the default when the mission outcome is PARTIAL. |
