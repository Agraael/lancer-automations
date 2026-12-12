// Raw event log emitted by a Lancer combat. All ids inside events are TOKEN ids.

/**
 * skill     - skill trigger from the pilot sheet
 * save      - forced HASE save, name is hull|agi|sys|eng
 * check     - voluntary HASE roll, name is hull|agi|sys|eng
 * defensive - OVERWATCH, BRACE, ... (reactions)
 * utility   - STABILIZE, PROTOCOL, SELF REPAIR, CORE POWER, ...
 * @typedef {'skill'|'save'|'check'|'defensive'|'utility'} ActionCategory
 */

/** @typedef {'kinetic'|'energy'|'explosive'|'variable'|'heat'|'burn'|'infection'} DamageType */

/**
 * @typedef {Object} DamageInstance
 * @property {DamageType} type
 * @property {number} amount
 */

/**
 * A HASE save/check, skill trigger, or resolved activation.
 * @typedef {Object} ActionEvent
 * @property {'action'} type
 * @property {number} round
 * @property {string} byId
 * @property {ActionCategory} category
 * @property {string} name                    hull|agi|sys|eng for saves and checks; label otherwise
 * @property {boolean} success
 * @property {string} [tapeId]
 */

/**
 * @typedef {Object} ActionUndoEvent
 * @property {'action-undo'} type
 * @property {number} round
 * @property {string} byId
 * @property {string} tapeId
 */

/**
 * A weapon or tech attack roll against one or more targets.
 * @typedef {Object} AttackEvent
 * @property {'attack'} type
 * @property {number} round
 * @property {string} byId
 * @property {'weapon'|'tech'} category
 * @property {string} weaponName
 * @property {'Ranged'|'Melee'|'Tech'|null} [attackType]
 * @property {boolean} [basic]                true for BASIC ATTACK / BASIC TECH (not a real weapon)
 * @property {string} [rollId]                shared by the hit and miss events of one roll
 * @property {string} [tapeId]
 * @property {Array<{targetId: string, hit: boolean, defense: 'evasion'|'edef', crit?: boolean, roll?: number}>} targets
 */

/**
 * Damage landed on a target. byId = attacker token, or the target itself when sourceless.
 * @typedef {Object} DamageEvent
 * @property {'damage'} type
 * @property {number} round
 * @property {string} byId
 * @property {string} targetId
 * @property {DamageInstance[]} damages
 * @property {number} hpLanded
 * @property {number} overshieldAbsorbed
 * @property {number} armorAbsorbed
 * @property {boolean} [manual]               GM edit detected at tick, not a damage card
 * @property {'burn'|'infection'} [dotTick]
 * @property {boolean} [dotCredit]
 */

/**
 * Undo of a damage card.
 * @typedef {Object} DamageUndoEvent
 * @property {'damage-undo'} type
 * @property {number} round
 * @property {string} byId
 * @property {string} targetId
 * @property {number} hpRestored
 * @property {number} overshieldRestored
 * @property {number} [burnRemoved]
 * @property {number} [infectionRemoved]
 * @property {boolean} [matched]
 * @property {string|null} [undoneById]
 * @property {string|null} [undonePilotTokenId]
 */

/**
 * @typedef {Object} DotAddedEvent
 * @property {'dot-added'} type
 * @property {number} round
 * @property {string|null} byId
 * @property {string} targetId
 * @property {'burn'|'infection'} kind
 * @property {number} amount
 * @property {string} [pilotTokenId]
 */

/**
 * @typedef {Object} DotChangeEvent
 * @property {'dot-change'} type
 * @property {number} round
 * @property {string} tokenId
 * @property {'burn'|'infection'} kind
 * @property {number} value
 */

/**
 * @typedef {Object} MoveEvent
 * @property {'move'} type
 * @property {number} round
 * @property {string} byId
 * @property {number} distance                grid spaces
 * @property {boolean} knockback              true = forced by an outside effect
 */

/**
 * Vitals snapshot, emitted at each turn and round end for every living combatant.
 * The recap builds the HP and heat lines from these; heatPeak is max(heat).
 * @typedef {Object} StatTickEvent
 * @property {'stat-tick'} type
 * @property {number} round
 * @property {string} tokenId
 * @property {number} hp
 * @property {number} heat
 * @property {number} structure
 * @property {number} stress
 * @property {number} burn
 * @property {number} infection
 * @property {number} overshield
 * @property {number} repairs
 */

/**
 * @typedef {Object} StructureLossEvent
 * @property {'structure-loss'} type
 * @property {number} round
 * @property {string} tokenId
 */

/**
 * @typedef {Object} StressLossEvent
 * @property {'stress-loss'} type
 * @property {number} round
 * @property {string} tokenId
 */

/**
 * A weapon or system on the combatant is destroyed, or starts cascading, during the fight.
 * @typedef {Object} GearLostEvent
 * @property {'gear-lost'} type
 * @property {number} round
 * @property {string} tokenId
 * @property {'weapon'|'system'} kind
 * @property {'destroyed'|'cascading'} [state] absent on logs written before cascading was tracked
 * @property {string} name                    display label
 */

/**
 * Fires once when the combatant is destroyed. Kill / assist are attributed at
 * death time, so killerId is null when it died un-attacked (burn, self, GM).
 * @typedef {Object} DestroyedEvent
 * @property {'destroyed'} type
 * @property {number} round
 * @property {string} tokenId
 * @property {string|null} [killerId]
 * @property {string[]} [assistIds]
 * @property {'reactor'} [cause]
 */

/**
 * @typedef {Object} RevivedEvent
 * @property {'revived'} type
 * @property {number} round
 * @property {number|null} turn
 * @property {string} tokenId
 */

/**
 * @typedef {Object} LeftEvent
 * @property {'left'} type
 * @property {number} round
 * @property {number|null} turn
 * @property {string} tokenId
 */

/**
 * @typedef {Object} MeltdownEvent
 * @property {'meltdown'} type
 * @property {number} round
 * @property {number|null} turn
 * @property {string} tokenId
 */

/**
 * @typedef {Object} StatusEvent
 * @property {'status'} type
 * @property {number} round
 * @property {string} byId
 * @property {string} targetId
 * @property {string} statusId
 * @property {string} [tapeId]
 */

/**
 * @typedef {Object} DeployEvent
 * @property {'deploy'} type
 * @property {number} round
 * @property {string} byId
 * @property {number} count
 * @property {string} name
 * @property {string} [tapeId]
 */

/**
 * One recorded move, written when it happens. Mirrors the LA move history entry (logId links them).
 * Stats still read the turn-end MoveEvent totals.
 * @typedef {Object} MovementEvent
 * @property {'movement'} type
 * @property {number} round
 * @property {number|null} turn
 * @property {string} byId
 * @property {string} logId                   same id as the move history entry
 * @property {string|null} movementId          core movement id, null when stamped later
 * @property {'move'|'free'|'forced'|'manual'} kind
 * @property {string[]} actions                movement actions in path order (walk, fly, jump, climb, forced, blink...)
 * @property {boolean} teleport
 * @property {number} distance                grid spaces
 * @property {number} cost                    grid spaces, with terrain and elevation costs
 * @property {number} horizontal              grid spaces on the flat
 * @property {number} fromElevation
 * @property {number} toElevation
 * @property {number} climb                   total rise along the path
 * @property {number} drop                    total descent along the path
 * @property {number[][]} path                [x, y, elevation] per waypoint, start first
 * @property {string|null} [legStart]          movement band at the start (standard, boost, over-boost)
 * @property {string|null} [legEnd]
 * @property {boolean} [boosted]
 * @property {boolean} [disengaged]
 * @property {string} [sourceId]              forced moves: who caused it
 * @property {string} [cause]                 forced moves: action name (Knockback...)
 */

/**
 * @typedef {Object} MoveUndoEvent
 * @property {'move-undo'} type
 * @property {number} round
 * @property {string} byId
 * @property {string[]} logIds                MovementEvent.logId values reverted
 */

/**
 * @typedef {ActionEvent
 *   | ActionUndoEvent
 *   | AttackEvent
 *   | DamageEvent
 *   | DamageUndoEvent
 *   | DotAddedEvent
 *   | DotChangeEvent
 *   | MoveEvent
 *   | MovementEvent
 *   | MoveUndoEvent
 *   | StatTickEvent
 *   | StructureLossEvent
 *   | StressLossEvent
 *   | GearLostEvent
 *   | DestroyedEvent
 *   | RevivedEvent
 *   | LeftEvent
 *   | MeltdownEvent
 *   | StatusEvent
 *   | DeployEvent
 * } TelemetryEvent
 */

/**
 * @typedef {Object} CombatantLog
 * @property {string} tokenId                 entry key; ids inside events are token ids
 * @property {string} actorId                 for render-time actor lookups
 * @property {string} [name]                  token name, captured at track time
 * @property {TelemetryEvent[]} events        chronological, each stamped with a global seq
 */

/**
 * @typedef {Object} CombatTelemetry
 * @property {number} startTime                 ms since epoch when combat opened
 * @property {number} endTime                   ms since epoch when combat closed
 * @property {number} roundCount                total rounds elapsed
 * @property {CombatantLog[]} players
 * @property {CombatantLog[]} hostiles
 * @property {CombatantLog[]} [friendlies]
 * @property {CombatantLog[]} [neutrals]
 * @property {CombatantLog[]} [secrets]
 */

export const DOT_TYPES = /** @type {DamageType[]} */ (['burn', 'infection']);
export const SAVE_KINDS = /** @type {const} */ (['hull', 'agi', 'sys', 'eng']);
export const EVENT_TYPES = ['attack', 'damage', 'damage-undo', 'action', 'action-undo', 'move', 'movement', 'move-undo', 'stat-tick', 'structure-loss', 'stress-loss', 'gear-lost', 'destroyed', 'revived', 'left', 'meltdown', 'status', 'deploy', 'dot-added', 'dot-change'];
