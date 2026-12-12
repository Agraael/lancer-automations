// TAH hover-triggered range pulse + weapon-row range resolution.
// (Persistent GAA-based range auras were removed; range toggles now proxy the Advanced Measure tool.)

import { getMaxWeaponReach_WithBonus, getActorMaxThreat, getMaxItemRanges_WithBonus, weaponPulseRange } from '../tools/misc-tools.js';
import { getModuleSetting } from '../tools/settings-utils.js';
import { getLAFlag } from '../tools/flag-utils.js';
import { isWeaponItem } from '../utils/lancer-token.js';
import { getActorMaxReach_WithBonus, getActorReachBands_WithBonus, getWeaponReachRange, weaponIgnoresLineOfSight, thrownValue } from '../tools/weapon-bonus-utils.js';
import { rangePulse, RANGE_PULSE_PRIORITY, RANGE_GLOW } from '../interactive/canvas.js';
import { resolveDeployRangeCount } from '../interactive/deployables.js';
import { resolveGrantedActionRange } from '../interactive/action-overlays.js';
import { hoverSightlines, clearHoverSightlines } from '../vision/sightlines.js';
import { hostileObservers } from '../combat/hide-check.js';

const _rangePreviewOwnerByTokenId = new Map();
const hoverPulseOwner = tokenId => `tah-hover:${tokenId}`;

export async function activateRangePreview(token, range, ownerEl = null, glowColor = RANGE_GLOW.manual, los = false, freeRange = 0)
{
    if (!token || range == null)
        return;

    const radius = Math.max(1, range);
    rangePulse.setRange(hoverPulseOwner(token.id), { token, range: radius, includeSelf: false, priority: RANGE_PULSE_PRIORITY.HOVER, glowColor, los, freeRange });
    if (ownerEl)
        _rangePreviewOwnerByTokenId.set(token.id, ownerEl);
}

export function deactivateRangePreview(token)
{
    if (!token)
        return;
    _rangePreviewOwnerByTokenId.delete(token.id);
    rangePulse.clear(hoverPulseOwner(token.id));
}

export function transferRangePreviewOwner(fromEl, toEl)
{
    for (const [tokenId, ownerEl] of _rangePreviewOwnerByTokenId)
    {
        if (ownerEl === fromEl)
            _rangePreviewOwnerByTokenId.set(tokenId, toEl);
    }
}

// Drop previews whose source row left the DOM (its column closed).
export function cleanupDetachedRangePreviews()
{
    for (const [tokenId, ownerEl] of _rangePreviewOwnerByTokenId)
    {
        if (ownerEl?.isConnected)
            continue;
        rangePulse.clear(hoverPulseOwner(tokenId));
        _rangePreviewOwnerByTokenId.delete(tokenId);
    }
}

/** Sensor range for an actor (synchronous). */
export function getSensorRange(actor)
{
    if (!actor)
        return 10;
    if (actor.type === 'pilot')
        return 5;
    return actor.system?.sensor_range ?? 10;
}

/**
 * Preview range declared by an automation that has no range data on the item itself.
 * @param {any} item
 * @param {any} actor
 * @returns {number|null}
 */
function resolveHudRange(item, actor)
{
    const flag = getLAFlag(item, 'hudRange');
    if (flag === 'sensors')
        return getSensorRange(actor);

    const value = Number(flag);
    return value > 0 ? Math.max(1, value) : null;
}

// Fixed range-1 melee/utility actions; no card range preview for these.
export const FIXED_MELEE_ACTIONS = new Set(['ram', 'ramming speed', 'grapple', 'improvised attack', 'pick up weapon', 'pickup weapon']);

/**
 * @param {string|undefined} actionName
 * @param {any} actor
 * @param {any|null} item
 * @returns {Promise<number|null>} range to preview, or null for no preview
 */
export async function getAttackRange(actionName, actor, item)
{
    const name = (actionName ?? '').toLowerCase().trim();
    if (name === 'basic attack' || name === 'damage')
        return null;
    if (FIXED_MELEE_ACTIONS.has(name))
        return 1;

    if (name === 'skirmish' || name === 'barrage')
    {
        const input = item ?? actor;
        if (!input)
            return 1;
        return Math.max(1, getActorMaxReach_WithBonus(input));
    }

    if (name === 'thrown' || name === 'throw')
    {
        const input = item ?? actor;
        if (!input)
            return 1;
        return Math.max(1, await getMaxWeaponReach_WithBonus(input));
    }

    if (item)
    {
        const reach = await getMaxWeaponReach_WithBonus(item);
        if (reach > 0)
            return Math.max(1, reach);
    }

    return null;
}

/**
 * Glow color matching the kind of range being previewed.
 * @param {string|undefined} category
 * @param {string|undefined} actionName
 * @param {any|null} item
 */
export function getRangeGlowForAction(category, actionName, item)
{
    const name = (actionName ?? '').toLowerCase().trim();
    if (name === 'overwatch')
        return RANGE_GLOW.threat;
    if (category === 'Deployables')
        return RANGE_GLOW.deploy;
    if (category === 'Tech' || getLAFlag(item, 'hudRange') === 'sensors')
        return RANGE_GLOW.sensor;
    if (FIXED_MELEE_ACTIONS.has(name) || name === 'thrown' || name === 'throw')
        return RANGE_GLOW.weapon;
    if (isWeaponItem(item))
        return RANGE_GLOW.weapon;
    if (name === 'skirmish' || name === 'barrage')
        return RANGE_GLOW.reach;
    return RANGE_GLOW.manual;
}

/**
 * Every range is bound by line of sight; only Arcing and Seeking weapons lift that.
 * @returns {boolean}
 */
export function usesLineOfSight(category, item, profile)
{
    const tags = [...(item?.system?.tags ?? []), ...(profile?.tags ?? []), ...(item?.currentProfile?.tags ?? [])];
    return !tags.some(tag => tag?.lid === 'tg_arcing' || tag?.lid === 'tg_seeking');
}

/**
 * A merged reach only needs sight beyond its best Arcing/Seeking weapon.
 * @returns {{ los: boolean, freeRange: number }}
 */
export function getPreviewLosInfo(category, action, actor, item, profile)
{
    const name = (action?.name ?? '').toLowerCase().trim();

    // Bands for this one weapon. The actor-wide call would lend it every other weapon's Arcing.
    if (isWeaponItem(item) && !action?.activation)
    {
        const reach = getWeaponReachRange(item, actor);
        const freeRange = weaponIgnoresLineOfSight(item) ? reach : 0;
        return { los: reach > freeRange, freeRange };
    }

    if (name === 'skirmish' || name === 'barrage')
    {
        const { max, freeMax } = getActorReachBands_WithBonus(item ?? actor);
        return { los: max > freeMax, freeRange: freeMax };
    }

    if (action?.ignoresLineOfSight)
        return { los: false, freeRange: 0 };
    return { los: usesLineOfSight(category, item, profile), freeRange: 0 };
}

async function getItemMaxReach(item, actor)
{
    const ranges = await getMaxItemRanges_WithBonus(item, actor);
    return Math.max(weaponPulseRange(ranges), ranges.Deploy ?? 0);
}

async function computePreviewRange(category, action, actor, item, profile, deployLid)
{
    const actionName = action?.name;
    const base = await computePreviewRangeBase(category, action ?? null, actor, item, profile, deployLid);
    // item rows carry no action; their own activation is named after the item
    const grantName = actionName ?? item?.name;
    return grantName ? resolveGrantedActionRange(actor, grantName, base) : base;
}

function pulseRangeOf(rangeEntries, tags = [])
{
    const ranges = {};
    for (const { type, val: value } of rangeEntries)
        ranges[type] = Math.max(ranges[type] ?? 0, Number(value) || 0);
    ranges.Thrown = Math.max(ranges.Thrown ?? 0, thrownValue(tags));
    const max = weaponPulseRange(ranges);
    return max > 0 ? Math.max(1, max) : null;
}

async function computePreviewRangeBase(category, action, actor, item, profile, deployLid)
{
    const actionName = action?.name;

    if (category === 'Deployables')
    {
        if (deployLid)
            return resolveDeployRangeCount(item ?? null, deployLid, actor).range;

        const deployRange = getLAFlag(item,'deployRange') ?? 1;
        return Math.max(1, deployRange);
    }

    if (action?.range?.length)
    {
        const ownRange = pulseRangeOf(action.range);
        if (ownRange != null)
            return ownRange;
    }

    if (profile?.range?.length)
        return pulseRangeOf(profile.range, profile.all_tags ?? profile.tags);

    const hudRange = resolveHudRange(item, actor);
    if (hudRange != null)
        return hudRange;

    // A weapon's nested action (real activation, not the attack rows) never inherits the weapon's reach.
    const nestedWeaponAction = !!action?.activation && isWeaponItem(item);

    if (item && !nestedWeaponAction)
    {
        const reach = await getItemMaxReach(item, actor);
        if (reach > 0)
            return Math.max(1, reach);
    }

    if (category === 'Tech')
        return getSensorRange(actor);

    if (category === 'Actions')
    {
        const name = (actionName ?? '').toLowerCase().trim();
        if (name === 'overwatch')
            return Math.max(1, await getActorMaxThreat(actor));
        if (name === 'search')
            return getSensorRange(actor);
        if (name === 'disengage')
            return 1;
        if (name === 'eject')
            return 6;
        return null;
    }

    if (category === 'Attacks')
        return getAttackRange(actionName, actor, null);
    return null;
}

/**
 * Called by _openCol for every row that carries hoverData.
 * @param {{ actor: any, item?: any, action?: { name: string, activation?: string }, category?: string, profile?: any, token?: any, isEntering: boolean, isLeaving: boolean, el?: any, deployLid?: string, weapons?: any[] }} data
 */
export async function onHudRowHover({ actor, item, action, category, profile, token, isEntering, el, deployLid, weapons })
{
    if (!token)
        return;

    if (action?.name === 'Hide' && !item)
    {
        if (isEntering)
            hoverSightlines(token, hostileObservers(token).filter(hostile => hostile.visible), { single: true, share: false });
        else
            clearHoverSightlines({ share: false });
    }

    if (!getModuleSetting('tah.rangePreview'))
        return;

    if (isEntering && weapons?.length)
    {
        let max = 0;
        let freeMax = 0;

        for (const weapon of weapons)
        {
            const reach = getWeaponReachRange(weapon, actor);
            max = Math.max(max, reach);
            if (weaponIgnoresLineOfSight(weapon))
                freeMax = Math.max(freeMax, reach);
        }

        if (max > 0)
            await activateRangePreview(token, Math.max(1, max), el, RANGE_GLOW.reach, max > freeMax, freeMax);
        return;
    }

    if (isEntering)
    {
        const range = await computePreviewRange(category, action ?? null, actor, item ?? null, profile ?? null, deployLid);

        if (range != null)
        {
            const losInfo = getPreviewLosInfo(category, action ?? null, actor, item ?? null, profile ?? null);
            await activateRangePreview(token, range, el, getRangeGlowForAction(category, action?.name, item ?? null), losInfo.los, losInfo.freeRange);
        }
    }
    else
        deactivateRangePreview(token);
}
