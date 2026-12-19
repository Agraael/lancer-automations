/* global game, canvas, foundry, Hooks */

import { MODULE_ID } from '../tools/constants.js';
import { getLAFlag, setLAFlag, unsetLAFlag } from '../tools/flag-utils.js';
import { localize } from '../tools/string-utils.js';
import { ordnanceWindowClosed } from '../tah/action-tape.js';
import { isExecutorGM } from '../utils/lancer-token.js';
const RESTORE_FLAG = 'actionTrackerRestore';

// brace / dazed: 1 quick action only (Lancer "prefer full, then quick" spend logic means
// full=false + quick=true allows exactly one quick before quick flips to false).
const ACTION_LIMITING_EFFECTS = [
    { statusId: 'brace',                          locks: ['protocol', 'full', 'reaction', 'free'], actionLocks: ['Overcharge', 'Overcharge (NPC)'] },
    { statusId: 'dazed',                          locks: ['protocol', 'full', 'reaction', 'free'], actionLocks: ['Overcharge', 'Overcharge (NPC)'] },
    { statusId: 'stunned',                        locks: ['protocol', 'full', 'quick', 'reaction', 'free'], actionLocks: ['Overcharge', 'Overcharge (NPC)'] },
    { statusId: 'preparing',                      locks: ['protocol', 'full', 'quick', 'free'], actionLocks: ['Overcharge', 'Overcharge (NPC)', 'Prepare'] },
    { statusId: 'DeadRings_statuses_staggered',   locks: ['protocol', 'reaction', 'free'], actionLocks: ['Overcharge', 'Overcharge (NPC)'] },
    { statusId: 'slow',                           locks: [],                              actionLocks: ['Boost'] },
    { statusId: 'grappling',                      locks: [],                              actionLocks: ['Boost'] },
    { statusId: 'grappled',                       locks: [],                              actionLocks: ['Boost'] },
];

const ALL_LOCKABLE_FIELDS = ['protocol', 'full', 'quick', 'reaction', 'free'];
const STUN_LEGAL_ACTIONS = new Set(['Mount', 'Dismount', 'Eject', 'Boot Up']);
export const LIMITING_STATUS_IDS = new Set(ACTION_LIMITING_EFFECTS.map(e => e.statusId));

export function isStaleStatusSource(source)
{
    return typeof source === 'string' && (source.startsWith('status:') || LIMITING_STATUS_IDS.has(source));
}

// Manual actor-lock entries: legacy plain string, or { id, reason? }.
export function lockEntryId(entry)
{
    return typeof entry === 'string' ? entry : String(entry?.id ?? '');
}

export function lockEntryLabel(entry)
{
    if (typeof entry === 'string')
        return entry;
    return String(entry?.reason || entry?.id || '');
}

export function isOrdnanceWeapon(item)
{
    const tags = [...(item?.system?.active_profile?.tags ?? []), ...(item?.system?.all_base_tags ?? []), ...(item?.system?.tags ?? [])];
    return tags.some(tag => tag?.lid === 'tg_ordnance');
}

function getOrdnanceLocks(actor, actionName)
{
    if (!actionName)
        return [];

    const weapon = actor?.items?.find(item => item.name === actionName && isOrdnanceWeapon(item));
    const token = actor?.token?.object ?? actor?.getActiveTokens?.()?.[0];

    if (!weapon || !token || !ordnanceWindowClosed(token))
        return [];
    return [{ item: weapon, actionName, reason: localize('LA.tokenHud.ordnanceLocked'), kind: null, ordnance: true }];
}

// Item-held locks (actionLocks item flag), live only while the item is owned and active.
export function getItemActionLocks(actor, actionName = null)
{
    const out = [];

    for (const item of actor?.items ?? [])
    {
        if (item.system?.destroyed || item.system?.disabled)
            continue;

        for (const lock of (getLAFlag(item,'actionLocks') ?? []))
        {
            if (!lock?.actionName || (actionName && lock.actionName !== actionName))
                continue;
            out.push({ item, actionName: lock.actionName, reason: lock.reason ?? null, kind: lock.kind ?? null });
        }
    }

    return out;
}

function typeLockApplies(lock, activation, actionName)
{
    const types = (lock?.types ?? []).map(type => String(type).toLowerCase());
    if (!types.includes('*') && !types.includes(String(activation ?? '').toLowerCase()))
        return false;
    return !(actionName && (lock.except ?? []).some(name => String(name) === String(actionName)));
}

// Item-held type locks (actionTypeLocks item flag), live only while the item is owned and active.
export function getItemActionTypeLocks(actor, actionName = null, activation = null)
{
    if (!activation)
        return [];

    const out = [];

    for (const item of actor?.items ?? [])
    {
        if (item.system?.destroyed || item.system?.disabled)
            continue;

        for (const lock of (getLAFlag(item,'actionTypeLocks') ?? []))
        {
            if (typeLockApplies(lock, activation, actionName))
                out.push({ item, actionName, activation, reason: lock.reason ?? null, kind: lock.kind ?? null });
        }
    }

    return out;
}

// Actor-held type locks (lockedActionTypes actor flag), keyed by activation type.
export function getActorActionTypeLocks(actor, actionName = null, activation = null)
{
    if (!activation)
        return [];

    const byType = /** @type {Record<string,any[]>} */ (getLAFlag(actor,'lockedActionTypes')) ?? {};
    const out = [];

    for (const [type, entries] of Object.entries(byType))
    {
        for (const entry of (entries ?? []))
        {
            if (typeLockApplies({ types: [type], except: entry?.except }, activation, actionName))
                out.push(entry);
        }
    }

    return out;
}

export function isFieldLockExempt(actor, actionName, field)
{
    if (actionName === 'Stabilize' && actor?.statuses?.has('aided'))
        return true;
    return STUN_LEGAL_ACTIONS.has(actionName) && getFieldLockingStatuses(actor, field).every(statusId => statusId === 'stunned');
}

export function getFieldLockingStatuses(actor, field)
{
    if (!field || !actor?.statuses)
        return [];
    return ACTION_LIMITING_EFFECTS
        .filter(effect => effect.locks?.includes(field) && actor.statuses.has(effect.statusId))
        .map(effect => effect.statusId);
}

// Inverse lookup: action name -> status IDs that disable it. Built once.
const STATUS_DISABLING_ACTION = (() =>
{
    const actionToStatuses = {};

    for (const { statusId, actionLocks } of ACTION_LIMITING_EFFECTS)
    {
        for (const name of (actionLocks ?? []))
        {
            if (!actionToStatuses[name])
                actionToStatuses[name] = [];
            actionToStatuses[name].push(statusId);
        }
    }

    return actionToStatuses;
})();

export function getActionLockInfo(actor, actionName, activation = null)
{
    const statuses = (STATUS_DISABLING_ACTION[actionName] ?? []).filter(statusId => actor?.statuses?.has?.(statusId));
    const tracker = /** @type {any[]} */ ((getLAFlag(actor,'lockedActions') ?? {})[actionName] ?? []);

    const sources = [
        ...tracker.filter(entry => !isStaleStatusSource(lockEntryId(entry))),
        ...getActorActionTypeLocks(actor, actionName, activation)
    ];

    const itemLocks = [...getItemActionLocks(actor, actionName), ...getItemActionTypeLocks(actor, actionName, activation), ...getOrdnanceLocks(actor, actionName)];
    return { statuses, sources, itemLocks };
}

export function isActionDisabledByStatus(actor, actionName)
{
    const statuses = STATUS_DISABLING_ACTION[actionName];
    if (!statuses)
        return false;

    const actorStatuses = actor?.statuses;
    if (!actorStatuses)
        return false;
    return statuses.some(statusId => actorStatuses.has(statusId));
}

function _hasStatus(actor, statusId)
{
    return !!actor?.statuses?.has(statusId);
}

export function getStatusLockedFields(actor)
{
    const locked = new Set();

    for (const { statusId, locks } of ACTION_LIMITING_EFFECTS)
    {
        if (!locks?.length || !_hasStatus(actor, statusId))
            continue;
        for (const field of locks)
            locked.add(field);
    }

    return locked;
}

export async function refreshActionLimits(token, { turnStart = false } = {})
{
    const actor = token?.actor;
    if (!actor)
        return;

    const lockedFields = new Set();

    for (const { statusId, locks } of ACTION_LIMITING_EFFECTS)
    {
        if (!locks?.length)
            continue;
        if (!_hasStatus(actor, statusId))
            continue;
        for (const field of locks)
            lockedFields.add(field);
    }

    const prevRestore = getLAFlag(actor,RESTORE_FLAG) ?? {};
    const restore = { ...prevRestore };
    const tracker = actor.system?.action_tracker ?? {};
    const updates = {};

    for (const field of ALL_LOCKABLE_FIELDS)
    {
        const isLocked = lockedFields.has(field);
        const hadCapture = field in prevRestore;

        if (isLocked)
        {
            // First lock or turn-start re-capture records the current "natural" value.
            if (!hadCapture || turnStart)
                restore[field] = tracker[field] ?? false;
            if (tracker[field] !== false)
                updates[`system.action_tracker.${field}`] = false;
        }
        else if (hadCapture)
        {
            if (tracker[field] !== prevRestore[field])
                updates[`system.action_tracker.${field}`] = prevRestore[field];
            delete restore[field];
        }
    }

    const restoreChanged = !foundry.utils.objectsEqual(prevRestore, restore);
    if (restoreChanged && Object.keys(restore).length > 0)
        updates[`flags.${MODULE_ID}.${RESTORE_FLAG}`] = restore;
    if (Object.keys(updates).length > 0)
        await actor.update(updates, { _laActionLimits: true });
    if (restoreChanged && Object.keys(restore).length === 0)
        await unsetLAFlag(actor,RESTORE_FLAG);
}

function _findTokenForActor(actor)
{
    if (!actor)
        return null;
    if (actor.token)
        return actor.token.object ?? canvas.tokens.get(actor.token.id);
    return canvas.tokens.placeables.find(t => t.actor?.id === actor.id) ?? null;
}

function _resolveActorToken(effect)
{
    if (!isExecutorGM())
        return null;

    const actor = effect?.parent;
    if (!actor || actor.documentName !== 'Actor')
        return null;
    return _findTokenForActor(actor);
}

async function _cleanupStaleStatusLocks()
{
    if (!isExecutorGM())
        return;

    for (const actor of game.actors ?? [])
    {
        const locks = getLAFlag(actor,'lockedActions');
        if (!locks || typeof locks !== 'object')
            continue;

        const next = {};
        let changed = false;

        for (const [name, sources] of Object.entries(locks))
        {
            const sourcesArray = Array.isArray(sources) ? sources : [];
            const kept = sourcesArray.filter(source => !isStaleStatusSource(source));

            if (kept.length !== sourcesArray.length)
                changed = true;
            if (kept.length)
                next[name] = kept;
        }

        if (changed)
        {
            console.log(`lancer-automations | action-limits | cleanup:${actor.name} had stale status: locks`, locks, '→', next);
            if (Object.keys(next).length)
                await setLAFlag(actor,'lockedActions', next);
            else
                await unsetLAFlag(actor,'lockedActions');
        }
    }
}

const _reactionSpentAtTurnEnd = new Set();

export function registerActionLimitsHooks()
{
    Hooks.once('ready', () =>
    {
        _cleanupStaleStatusLocks();
    });
    Hooks.on('updateCombat', (combat, changed) =>
    {
        if (!game.user?.isGM || !('turn' in changed))
            return;

        _reactionSpentAtTurnEnd.clear();

        const ended = combat.combatant ? null : combat.combatants.get(combat.previous?.combatantId)?.actor;
        if (ended?.system?.action_tracker?.reaction === false)
            _reactionSpentAtTurnEnd.add(ended.uuid);
    });
    Hooks.on('createActiveEffect', async (effect) =>
    {
        const token = _resolveActorToken(effect);
        if (token)
            await refreshActionLimits(token);
    });
    Hooks.on('deleteActiveEffect', async (effect) =>
    {
        const token = _resolveActorToken(effect);
        if (token)
            await refreshActionLimits(token);
    });
    // Self-heal stale capture (e.g. effect removed via DB/migration).
    Hooks.on('updateActor', async (actor, _changes, options) =>
    {
        if (options?._laActionLimits)
            return;
        if (!isExecutorGM())
            return;

        const hasCapture = !!getLAFlag(actor,RESTORE_FLAG);
        const hasLimiting = ACTION_LIMITING_EFFECTS.some(e => e.locks?.length && _hasStatus(actor, e.statusId));

        if (!hasCapture && !hasLimiting)
            return;

        const token = _findTokenForActor(actor);
        if (token)
            await refreshActionLimits(token);
    });
    // Catch Lancer's turn-start refill (and any other actor.update touching action_tracker)
    // BEFORE commit so locked fields land at false in the same write. No blink.
    Hooks.on('preUpdateActor', (actor, changes, options) =>
    {
        if (options?._laActionLimits)
            return;

        const trackerChange = /** @type {any} */ (foundry.utils.getProperty(changes, 'system.action_tracker'));
        if (!trackerChange)
            return;

        if (trackerChange.reaction === true && _reactionSpentAtTurnEnd.delete(actor.uuid))
            trackerChange.reaction = false;

        const lockedFields = new Set();

        for (const { statusId, locks } of ACTION_LIMITING_EFFECTS)
        {
            if (!locks?.length)
                continue;
            if (!_hasStatus(actor, statusId))
                continue;
            for (const field of locks)
                lockedFields.add(field);
        }

        if (!lockedFields.size)
            return;

        const prevRestore = getLAFlag(actor,RESTORE_FLAG) ?? {};
        const restore = { ...prevRestore };
        let restoreChanged = false;

        for (const field of lockedFields)
        {
            if (!(field in trackerChange))
                continue;

            if (restore[field] !== trackerChange[field])
            {
                restore[field] = trackerChange[field];
                restoreChanged = true;
            }

            trackerChange[field] = false;
        }

        if (restoreChanged)
            foundry.utils.setProperty(changes, `flags.${MODULE_ID}.${RESTORE_FLAG}`, restore);
    });
}
