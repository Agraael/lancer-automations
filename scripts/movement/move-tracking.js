import { moveTokenTo } from "./move-api.js";
import { getModuleSetting } from "../tools/settings-utils.js";
import { getLAFlag, getLAFlags } from "../tools/flag-utils.js";
import { MODULE_ID, BOOST_DETAIL } from "../tools/constants.js";
import { isForceFreeMovement, straightFlipFor } from "./keybindings.js";
import { parseAction } from "./movement-actions.js";
import { consumeAction, executeSimpleActivation, executeItemActivation, isItemUsable } from "../tools/misc-tools.js";
import { recordAction, moverTurnChips, settleMoveChips } from "../tah/action-tape.js";
import { movesOnItsOwn, ownMoveCapOf } from "../interactive/deployable-owner.js";
import * as actionFX from "../fx/actionFX.js";
import { handleTrigger } from "../activations/automation-engine.js";
import { cancelRulerDrag, startChoiceCard, askCard, getTokenOwnerUserId, drawMovementTrace } from "../interactive/index.js";
import { splitPathAtCosts, legUsable, measurePathCost, trimPathToPosition } from "./path-replay.js";
import { straightLineBlock } from "./straight-line.js";
import { findEffectOnToken } from "../bonuses/flagged-effects.js";
import { getBoostOfferMode } from "../setup/settings-register.js";

import { localize, localizeFormat, escapeHtml } from '../tools/string-utils.js';
import { getActionCostOptions } from '../combat/action-costs.js';
import { armCostOption } from '../tah/tape-changes.js';
import { planCapCard, planSteps } from './boost-card-plan.js';
import { getV3DataBonuses, flattenBonuses, addGlobalBonus, removeGlobalBonus, consumeBonusUse, refundBonusUse, bonusFrequencyFree, bonusUsageState, burnBonusFrequency } from '../bonuses/genericBonuses.js';
import { resolvePilot } from '../utils/lancer-token.js';
// Bridges multi-segment moves where preUpdateToken fires per-segment.
export const _moveHistoryCache = new Map();
const _pendingMoveChips = new Map();
const _pendingPostMoves = new Map();
const _POST_MOVE_TTL_MS = 60000;
/** @type {Record<string, string>} */
const MOVE_CHIP_NAMES = { move: 'Move', free: 'Free Movement', forced: 'Forced Movement', manual: 'Manual Move' };

Hooks.on('updateToken', (document, change, options, userId) =>
{
    const updateOptions = /** @type {any} */ (options);
    if (userId === game.user.id && !updateOptions?.isUndo && !updateOptions?.laResetMoveCache)
        return;

    const flags = getLAFlags(change);
    if (flags && ('moveHistory' in flags || '-=moveHistory' in flags))
        _moveHistoryCache.delete(document.id);
});

Hooks.on('deleteToken', document => _moveHistoryCache.delete(document.id));

// Per-mover action stack for chained move/activation sequences. New push wipes that token's previous one.
/**
 * @typedef {Object} MoveStackFrame
 * @property {'awaitMove'|'awaitActivation'} kind
 * @property {string} [matchActionName]
 * @property {() => Promise<void>} [onSatisfy]
 */
/**
 * @typedef {Object} MoveStack
 * @property {string} tokenId
 * @property {number} cursor
 * @property {MoveStackFrame[]} frames
 * @property {ReturnType<typeof setTimeout>} [_timer]
 */
/** @type {Map<string, MoveStack>} */
const _activeMoveStacks = new Map();
const _MOVE_STACK_TIMEOUT_MS = 5000;
const _MOVE_STACK_INTER_DELAY_MS = 1000;
// Auto boost has no card to wait behind, so it needs its own pause for the cancelled drag to settle.
const _AUTO_ACCEPT_DELAY_MS = 300;

export function _isActiveMoveStackFor(tokenId)
{
    return _activeMoveStacks.has(tokenId);
}

export function _wipeMoveStack(tokenId)
{
    const stack = _activeMoveStacks.get(tokenId);
    if (!stack)
        return;
    if (/** @type {any} */ (globalThis)._laStackDebug && stack.cursor < stack.frames.length)
        console.log('lancer-automations | laStack | wiped early', { tokenId, cursor: stack.cursor, frames: stack.frames.length, at: new Error().stack?.split('\n')[2]?.trim() });
    if (stack._timer)
        clearTimeout(stack._timer);
    _activeMoveStacks.delete(tokenId);
}

function _pushMoveStack(tokenId, frames)
{
    _wipeMoveStack(tokenId);
    /** @type {MoveStack} */
    const stack = { tokenId, cursor: 0, frames };
    stack._timer = setTimeout(() => _wipeMoveStack(tokenId), _MOVE_STACK_TIMEOUT_MS);
    _activeMoveStacks.set(tokenId, stack);
}

export async function _advanceMoveStack(kind, tokenId, cancelled, ctx = {})
{
    const stackDebug = /** @type {any} */ (globalThis)._laStackDebug;
    const stack = _activeMoveStacks.get(tokenId);

    if (!stack)
    {
        if (stackDebug)
            console.log('lancer-automations | laStack | skip', { kind, tokenId, reason: 'no-stack', actionName: ctx.actionName });
        return;
    }

    const frame = stack.frames[stack.cursor];

    if (!frame || frame.kind !== kind)
    {
        if (stackDebug)
            console.log('lancer-automations | laStack | skip', { kind, cursor: stack.cursor, frameKind: frame?.kind, actionName: ctx.actionName });
        return;
    }

    if (frame.matchActionName && ctx.actionName !== frame.matchActionName)
    {
        if (stackDebug)
            console.log('lancer-automations | laStack | skip', { kind, cursor: stack.cursor, want: frame.matchActionName, got: ctx.actionName });
        return;
    }

    if (cancelled)
    {
        if (stackDebug)
            console.log('lancer-automations | laStack | wipe-on-cancel', { kind, cursor: stack.cursor });
        _wipeMoveStack(tokenId); return;
    }

    if (stackDebug)
        console.log('lancer-automations | laStack | advance', { kind, cursor: stack.cursor, actionName: ctx.actionName, hasSatisfy: !!frame.onSatisfy });

    const onSatisfy = frame.onSatisfy;
    stack.cursor++;
    // Wall-clock safety timer: reset on progress.
    if (stack._timer)
        clearTimeout(stack._timer);
    stack._timer = setTimeout(() => _wipeMoveStack(tokenId), _MOVE_STACK_TIMEOUT_MS);
    if (stack.cursor >= stack.frames.length)
        _wipeMoveStack(tokenId);

    if (onSatisfy)
    {
        try
        {
            // Inter-action grace period: lets async side-effects from the just-completed frame settle before the next fires.
            await new Promise(resolve => setTimeout(resolve, _MOVE_STACK_INTER_DELAY_MS));
            const satisfied = await onSatisfy();
            if (stackDebug)
                console.log('lancer-automations | laStack | onSatisfy done', { cursor: stack.cursor - 1, result: satisfied });
        }
        catch (err)
        {
            console.error('lancer-automations | move stack onSatisfy failed', err); _wipeMoveStack(tokenId);
        }
    }
}

function _getMoveHistoryDoc(tokenOrId)
{
    if (typeof tokenOrId === 'string')
        return canvas.tokens.get(tokenOrId)?.document ?? null;
    return tokenOrId?.document ?? tokenOrId ?? null;
}

function _getMoveHistoryData(tokenOrId)
{
    const doc = _getMoveHistoryDoc(tokenOrId);
    return getLAFlag(doc,'moveHistory') ?? { moves: [] };
}

function _writeMoveHistory(tokenDoc, data, capOf = null)
{
    if (!tokenDoc)
        return;

    const tokenId = tokenDoc.id ?? tokenDoc._id;
    if (tokenId)
        _moveHistoryCache.set(tokenId, data);
    foundry.utils.setProperty(tokenDoc.flags, 'lancer-automations.moveHistory', data);
    const update = { 'flags.lancer-automations.moveHistory': data };
    if (capOf)
        Object.assign(update, _capUpdate(tokenDoc, capOf(tokenDoc)));
    if (tokenDoc.isOwner)
        tokenDoc.update(update);
}

function _capUpdate(tokenDoc, value)
{
    foundry.utils.setProperty(tokenDoc.flags, 'lancer-automations.movementCap', value);
    return { 'flags.lancer-automations.movementCap': value };
}

function _writeMovementCap(tokenDoc, value)
{
    if (!tokenDoc)
        return;

    const update = _capUpdate(tokenDoc, value);
    if (tokenDoc.isOwner)
        tokenDoc.update(update);
}

export function clearMoveData(tokenOrId)
{
    const doc = _getMoveHistoryDoc(tokenOrId);
    if (!doc)
        return;

    const tokenId = doc.id ?? doc._id;
    if (tokenId)
        _moveHistoryCache.delete(tokenId);
    foundry.utils.setProperty(doc.flags, 'lancer-automations.moveHistory', null);
    const update = { 'flags.lancer-automations.-=moveHistory': null };
    if (_isCombatant(doc))
        Object.assign(update, _capUpdate(doc, _turnStartCap(doc, doc)));
    if (doc.isOwner)
        doc.update(update);
}

export async function clearMoveTracking(tokenOrId)
{
    const doc = _getMoveHistoryDoc(tokenOrId);
    if (!doc)
        return;

    const tokenId = doc.id ?? doc._id;
    if (tokenId)
        _moveHistoryCache.delete(tokenId);

    const hadHistory = getLAFlag(doc,'moveHistory') != null;
    const hadCap = getLAFlag(doc,'movementCap') != null;
    foundry.utils.setProperty(doc.flags, 'lancer-automations.moveHistory', null);
    foundry.utils.setProperty(doc.flags, 'lancer-automations.movementCap', null);

    if ((hadHistory || hadCap) && doc.isOwner)
    {
        await doc.update({
            'flags.lancer-automations.-=moveHistory': null,
            'flags.lancer-automations.-=movementCap': null,
        });
    }
}

// Tag a Boost so reverting the move it enabled drops the leg it granted.
export async function recordBoostCast(tokenOrId, speed, tapeId = null, free = false)
{
    const doc = _getMoveHistoryDoc(tokenOrId);
    if (!doc)
        return;

    const data = getLAFlag(doc,'moveHistory') ?? { moves: [] };
    const once = [];
    const actor = doc.actor;
    _standingExtras(actor, null, once);
    const cast = { atMoveIndex: (data.moves ?? []).length, speed, extra: once.reduce((sum, bonus) => sum + _extraValue(bonus, doc), 0) };

    if (tapeId)
        cast.tapeId = tapeId;
    if (free)
        cast.free = true;
    if (once.length)
        cast.sources = once.map(bonus => ({ label: bonus.name ?? '', value: _extraValue(bonus, doc), ...(bonus.id ? { bonusId: bonus.id } : {}), ...(bonus.tapeId ? { tapeId: bonus.tapeId } : {}) }));

    const boostCasts = [...(data.boostCasts ?? []), cast];
    _writeMoveHistory(doc, { ...data, boostCasts }, getMovementCap);
    for (const bonus of once)
        await consumeBonusUse(actor, bonus).catch(err => console.warn('lancer-automations | boost extra consume failed', err));
}

function _parkBoostExtra(doc, value, label, tapeId = null)
{
    if (!doc.actor || !value)
        return Promise.resolve();
    const bonus = { type: 'movement_extra', subtype: 'boost', val: value, name: label || localize('LA.tokenHud.col.extra'), uses: 1, ...(tapeId ? { id: `boost_extra_${tapeId}`, tapeId } : {}) };
    return addGlobalBonus(doc.actor, bonus, { duration: 'end', durationTurns: 0 })
        .catch(err => console.warn('lancer-automations | boost extra bonus failed', err));
}

export function boostExtraUsed(tokenOrId, tapeId)
{
    const casts = _getMoveHistoryData(tokenOrId).boostCasts ?? [];
    const castIndex = casts.findIndex(cast => (cast.sources ?? []).some(source => source.tapeId === tapeId));
    if (!tapeId || castIndex < 0)
        return false;

    const band = getMovementBands(tokenOrId).filter(entry => entry.granted)[1 + castIndex];
    const value = casts[castIndex].sources.filter(source => source.tapeId === tapeId).reduce((sum, source) => sum + (Number(source.value) || 0), 0);
    return !!band && getIntentionalMoveData(tokenOrId).cost > band.max - value + 1e-9;
}

export async function removeBoostExtraByTape(tokenOrId, tapeId)
{
    const doc = _getMoveHistoryDoc(tokenOrId);
    if (!doc || !tapeId)
        return;

    const data = getLAFlag(doc,'moveHistory') ?? { moves: [] };
    let changed = false;
    const boostCasts = (data.boostCasts ?? []).map(cast =>
    {
        const hits = (cast.sources ?? []).filter(source => source.tapeId === tapeId);
        if (!hits.length)
            return cast;
        changed = true;
        return { ...cast, extra: (Number(cast.extra) || 0) - hits.reduce((sum, source) => sum + (Number(source.value) || 0), 0), sources: cast.sources.filter(source => source.tapeId !== tapeId) };
    });

    if (changed)
        _writeMoveHistory(doc, { ...data, boostCasts }, getMovementCap);

    const bonusId = `boost_extra_${tapeId}`;
    if (doc.actor && (getLAFlag(doc.actor, 'global_bonuses') ?? []).some(bonus => bonus.id === bonusId))
        await removeGlobalBonus(doc.actor, bonusId).catch(err => console.warn('lancer-automations | boost extra removal failed', err));
}

export async function removeBoostCast(tokenOrId, tapeId)
{
    const doc = _getMoveHistoryDoc(tokenOrId);
    if (!doc || !tapeId)
        return null;

    const data = getLAFlag(doc,'moveHistory') ?? { moves: [] };
    const cast = (data.boostCasts ?? []).find(candidate => candidate.tapeId === tapeId);

    if (!cast)
        return null;
    _writeMoveHistory(doc, { ...data, boostCasts: data.boostCasts.filter(candidate => candidate !== cast) }, getMovementCap);

    const named = cast.sources ?? [];

    for (const source of named)
    {
        if (!(source.bonusId && await refundBonusUse(doc.actor, source.bonusId)))
            await _parkBoostExtra(doc, Number(source.value) || 0, source.label, source.tapeId ?? null);
    }

    await _parkBoostExtra(doc, (Number(cast.extra) || 0) - named.reduce((sum, source) => sum + (Number(source.value) || 0), 0), '');
    return cast;
}

export function boostBandUsed(tokenOrId, tapeId)
{
    const castIndex = (_getMoveHistoryData(tokenOrId).boostCasts ?? []).findIndex(cast => cast.tapeId === tapeId);
    if (castIndex < 0)
        return false;

    const granted = getMovementBands(tokenOrId).filter(band => band.granted);
    const band = granted[1 + castIndex];

    if (!band)
        return false;

    const total = granted.at(-1)?.max ?? 0;
    return getIntentionalMoveData(tokenOrId).cost > total - band.size + 1e-9;
}

const _cardBoosts = new Set();
const _boostAsks = new Map();

/**
 * Engine-side leg grant on every Boost, so the cap never depends on the toggleable Boost activation.
 * @param {Token} token
 * @param {string} actionName
 * @param {boolean} isEnd
 * @param {string|null} [tapeId]
 */
export async function noteActivation(token, actionName, isEnd, tapeId = null, item = null, cost = null)
{
    if (isEnd)
        return;
    if (actionName === 'Boost')
    {
        await recordBoostCast(token, tokenSpeed(token), tapeId, cost === 'Free');
        if (!_cardBoosts.has(token.id))
        {
            const ask = _askBoostExtras(token).catch(err => console.warn('lancer-automations | boost extra prompt failed', err));
            _boostAsks.set(token.id, ask);
            ask.finally(() => _boostAsks.get(token.id) === ask && _boostAsks.delete(token.id));
        }
    }
    else if (item)
        _applyItemBoostExtra(token, item, tapeId);
}

export function boostAsksSettled(token)
{
    return _boostAsks.get(token?.id) ?? Promise.resolve();
}

export function getFreeBoostOptions(actor)
{
    return _freeBoostOptions(actor);
}

function _freeBoostOptions(actor)
{
    if (!actor)
        return [];

    return getActionCostOptions(actor, 'Boost', 'Quick')
        .filter(option => option.cost === 'Free' && option.mode === 'add' && option.available)
        .sort((first, second) => Number(!!first.bonus?.actionKind) - Number(!!second.bonus?.actionKind));
}

function _optInBoostBonuses(actor)
{
    const api = game.modules.get(MODULE_ID)?.api;
    if (!actor || !api)
        return [];
    return flattenBonuses([...(api.getGlobalBonuses?.(actor) ?? []), ...(api.getConstantBonuses?.(actor) ?? [])])
        .filter(bonus => bonus.type === 'movement_extra' && (bonus.subtype ?? 'boost') === 'boost' && (bonus.defaultOff || bonus.optional));
}

function _extraValue(bonus, holder)
{
    return bonus.val === 'speed' ? tokenSpeed(holder) : Number(bonus.val) || 0;
}

function _boostItemOf(actor, bonus)
{
    const ref = bonus.boostItem ?? bonus.optional?.itemId;
    if (!ref)
        return null;
    return actor.items.get(ref) ?? actor.items.find(item => item.system?.lid === ref) ?? undefined;
}

function _bonusUsable(bonus, actor)
{
    const state = { actor, data: {} };
    return bonusFrequencyFree(bonus, state) && bonusUsageState(bonus, state).usesLeft !== 0;
}

function _recordBoostExtra(token, bonus, label, tapeId = null)
{
    const value = _extraValue(bonus, token);
    const where = recordMovementExtra(token, value, { leg: 'boost', nextIfSpent: true, label, unique: true, tapeId });
    if (!where)
        return;
    ChatMessage.create({
        content: `<div class="lancer-chat-message"><b>${escapeHtml(token.name)} - ${escapeHtml(label)}</b><br>${localizeFormat(`LA.movement.boostExtra.${where}`, { value })}</div>`,
        speaker: ChatMessage.getSpeaker({ token: token.document })
    });
}

async function _useBoostExtra(token, extra)
{
    const actor = token.actor;
    if (extra.itemId)
    {
        const item = actor?.items.get(extra.itemId);
        return !!item && !!(await executeItemActivation(item))?.completed;
    }

    const bonus = _optInBoostBonuses(actor).find(entry => entry.id === extra.bonusId);
    if (!bonus || !_bonusUsable(bonus, actor))
        return false;
    if (bonus.frequency)
        await burnBonusFrequency(bonus, { actor });
    if (typeof bonus.uses === 'number')
        await consumeBonusUse(actor, bonus);
    _recordBoostExtra(token, bonus, extra.label);
    return true;
}

const PRICE_TAGS = new Set(['tg_recharge', 'tg_limited', 'tg_heat_self', 'tg_loading']);
const WHITE_ITEM_ICONS = new Set(['npc_feature', 'mech_system', 'mech_weapon', 'talent', 'core_bonus', 'frame', 'npc_class', 'npc_template', 'bond', 'license', 'skill', 'deployable']);

export function getOptionalBoostExtras(tokenOrId, cast = undefined)
{
    const token = typeof tokenOrId === 'string' ? canvas.tokens?.get(tokenOrId) : tokenOrId;
    const actor = token?.actor;
    const bonuses = _optInBoostBonuses(actor);
    if (!bonuses.length)
        return [];

    const target = cast === undefined ? (getLAFlag(token.document,'moveHistory')?.boostCasts ?? []).at(-1) ?? null : cast;
    const extras = [];

    for (const bonus of bonuses)
    {
        const item = _boostItemOf(actor, bonus);
        if (item === undefined || (item ? !isItemUsable(item) : !_bonusUsable(bonus, actor)))
            continue;

        const label = bonus.name || item?.name || localize('LA.tokenHud.col.extra');
        const value = _extraValue(bonus, token);
        if (value <= 0 || _boostHasSource(actor, target, label))
            continue;

        const priced = item ? (item.system?.tags ?? []).some(tag => PRICE_TAGS.has(tag?.lid)) : !!bonus.frequency || typeof bonus.uses === 'number';
        const icon = `systems/lancer/assets/icons/white/${WHITE_ITEM_ICONS.has(item?.type) ? item.type : 'generic_item'}.svg`;
        extras.push({ bonusId: bonus.id, item, itemId: item?.id ?? null, label, value, priced, icon });
    }

    return extras;
}

function _applyItemBoostExtra(token, item, tapeId)
{
    const actor = token.actor;
    const bonus = _optInBoostBonuses(actor).find(entry => _boostItemOf(actor, entry)?.id === item.id);
    if (bonus)
        _recordBoostExtra(token, bonus, bonus.name || item.name, tapeId);
}

async function _askBoostExtras(token)
{
    for (const extra of getOptionalBoostExtras(token))
    {
        const ask = await askCard(/** @type {any} */ ({
            title: String(extra.label).toUpperCase(),
            description: localizeFormat('LA.movement.boostExtraAsk', { name: escapeHtml(extra.label), value: extra.value }),
            item: extra.item,
            originToken: token,
            owner: token
        }));
        if (ask?.confirmed)
            await _useBoostExtra(token, extra);
    }
}

export function hasBoostExtra(tokenOrId, label)
{
    const doc = _getMoveHistoryDoc(tokenOrId);
    const lastCast = (getLAFlag(doc,'moveHistory')?.boostCasts ?? []).at(-1);
    return _boostHasSource(doc?.actor, lastCast, label) || _boostHasSource(doc?.actor, null, label);
}

function _boostHasSource(actor, cast, label)
{
    if (cast)
        return (cast.sources ?? []).some(source => source.label === label);

    const once = [];
    _standingExtras(actor, null, once);
    return once.some(bonus => bonus.name === label);
}

/**
 * Add movement to one leg. `leg` picks which:
 * 'standard' the normal move, 'boost' the latest granted boost (a one-use Boost bonus for the next one if none yet, or with `nextIfSpent` once its movement is used up),
 * 'current' whichever granted leg the spent distance sits in.
 * `label` names the source, and the bonus. `unique` skips it when that Boost already has `label`.
 * `tapeId` ties it to that tape entry, so undoing the entry removes it.
 * @param {Token|TokenDocument|string} tokenOrId
 * @param {number} value - Spaces to add, may be negative.
 * @param {{ leg?: 'standard'|'boost'|'current', nextIfSpent?: boolean, label?: string, unique?: boolean, tapeId?: string }} [options]
 * @returns {'standard'|'boost'|'pending'|'duplicate'|undefined}
 */
export function recordMovementExtra(tokenOrId, value, options = {})
{
    const doc = _getMoveHistoryDoc(tokenOrId);
    const amount = Number(value) || 0;

    if (!doc || !amount)
        return;

    const leg = options.leg ?? 'current';
    const data = getLAFlag(doc,'moveHistory') ?? { moves: [] };
    const boostCasts = [...(data.boostCasts ?? [])];
    const withSource = sources => (options.label ? [...(sources ?? []), { label: options.label, value: amount, ...(options.tapeId ? { tapeId: options.tapeId } : {}) }] : sources);

    let target = leg;
    if (leg === 'current')
        target = _grantedLegAt(tokenOrId, getIntentionalMoveData(tokenOrId).cost);

    const usage = options.nextIfSpent && boostCasts.length ? getMovementUsage(tokenOrId) : null;
    const spent = !!usage && usage.used >= usage.cap;
    const live = target === 'boost' && boostCasts.length && !spent;

    if (options.unique && options.label && target === 'boost' && _boostHasSource(doc.actor, live ? boostCasts.at(-1) : null, options.label))
        return 'duplicate';
    if (live)
    {
        const last = boostCasts.length - 1;
        boostCasts[last] = { ...boostCasts[last], extra: (Number(boostCasts[last].extra) || 0) + amount, sources: withSource(boostCasts[last].sources) };
        _writeMoveHistory(doc, { ...data, boostCasts }, getMovementCap);
        return 'boost';
    }
    if (target === 'boost')
    {
        _parkBoostExtra(doc, amount, options.label, options.tapeId ?? null);
        return 'pending';
    }
    _writeMoveHistory(doc, { ...data, standardExtra: (Number(data.standardExtra) || 0) + amount }, getMovementCap);
    return 'standard';
}

// Which granted leg kind a distance falls in. Past the last granted leg counts as that leg.
function _grantedLegAt(tokenOrId, distance)
{
    const granted = getMovementBands(tokenOrId).filter(band => band.granted);
    if (!granted.length)
        return 'standard';

    const band = granted.find(entry => distance < entry.max) ?? granted[granted.length - 1];
    return band.name === 'standard' ? 'standard' : 'boost';
}

// Both scopes in one pass: this runs per ruler waypoint, so the bonus lists are read once.
function _standingExtras(actor, boostParts = null, onceBonuses = null)
{
    const totals = { standard: 0, boost: 0, once: 0 };
    if (!actor)
        return totals;

    const dataRows = getV3DataBonuses(actor, ['movement_extra']);
    const nerveweave = _nerveweaveItem(actor, dataRows);
    totals.boost = nerveweave ? 2 : 0;
    if (nerveweave)
        boostParts?.push({ label: nerveweave.name, value: 2 });
    const api = game.modules.get(MODULE_ID)?.api;

    const all = flattenBonuses([
        ...(api?.getGlobalBonuses?.(actor) ?? []),
        ...(api?.getConstantBonuses?.(actor) ?? []),
        ...dataRows.map(row => (row.bonus.name || !boostParts ? row.bonus : { ...row.bonus, name: row.item?.name }))
    ]);

    for (const bonus of all)
    {
        const isLegacyBoost = bonus.type === 'speed_boost_extra';
        if ((!isLegacyBoost && bonus.type !== 'movement_extra') || bonus.defaultOff || bonus.optional)
            continue;

        const scope = isLegacyBoost ? 'boost' : (bonus.subtype ?? 'boost');
        const value = _extraValue(bonus, actor);
        const once = scope === 'boost' && bonus.uses != null;
        if (once && Number(bonus.uses) <= 0)
            continue;

        if (once)
        {
            totals.once += value;
            onceBonuses?.push(bonus);
        }
        else if (scope === 'standard' || scope === 'boost')
            totals[scope] += value;
        if (scope === 'boost')
            boostParts?.push({ label: bonus.name ?? '', value, waiting: once });
    }

    return totals;
}

function _nerveweaveItem(actor, dataRows = [])
{
    if (!actor?.is_mech?.())
        return null;

    const pilot = resolvePilot(actor);
    const nerveweave = pilot?.items?.find(item => item.system?.lid === 'cb_integrated_nerveweave');
    return nerveweave && !dataRows.some(row => row.item?.id === nerveweave.id) ? nerveweave : null;
}

const LIMITLESS_LIDS = new Set([
    'npcf_limitless_ultra',
    'npcf_limitless_veteran',
    'npc-rebake_npcf_limitless_ultra',
    'npc-rebake_npcf_limitless_veteran'
]);

export function canOvercharge(actor)
{
    if (actor?.is_npc?.())
    {
        const extras = getLAFlag(actor,'extraActions') || [];
        if (extras.some(action => action.name === 'Overcharge (NPC)'))
            return true;
        return !!actor.itemTypes?.npc_feature?.some(feature => LIMITLESS_LIDS.has(feature.system?.lid));
    }

    return !!actor?.is_mech?.();
}

const STUNNED_SET = ['stunned', 'immobilized', 'shutdown', 'downandout', 'dazed', 'preparing'];
const NO_BOOST_SET = ['prone', 'slow', 'grappling', 'grappled'];

function _hasLiveStatus(actor, statusId)
{
    if (!actor?.statuses?.has(statusId))
        return false;

    const api = game.modules.get(MODULE_ID)?.api;
    return !api?.checkEffectImmunities?.(actor, statusId)?.length;
}

/** Speed after prone halving. */
export function tokenSpeed(token)
{
    const actor = token?.actor ?? token;
    let speed = ownMoveCapOf(token) ?? actor?.system?.speed ?? 0;

    if (actor?.statuses?.has('prone'))
        speed = Math.floor(speed / 2);
    return speed;
}

/**
 * Spaces the next Boost would grant, 0 when boosting is not legal.
 * @returns {number}
 */
export function getNextBoostSize(tokenOrId)
{
    const token = typeof tokenOrId === 'string' ? canvas.tokens?.get(tokenOrId) : tokenOrId;
    const actor = token?.actor;

    if (!actor || STUNNED_SET.some(statusId => _hasLiveStatus(actor, statusId)))
        return 0;
    if (NO_BOOST_SET.some(statusId => _hasLiveStatus(actor, statusId)))
        return 0;

    const standing = _standingExtras(actor);
    return tokenSpeed(token) + standing.boost + standing.once;
}

export function getWaitingBoostExtra(tokenOrId)
{
    const token = typeof tokenOrId === 'string' ? canvas.tokens?.get(tokenOrId) : tokenOrId;
    return _standingExtras(token?.actor).once;
}

export function getNextBoostParts(tokenOrId)
{
    const total = getNextBoostSize(tokenOrId);
    if (!total)
        return null;

    const token = typeof tokenOrId === 'string' ? canvas.tokens?.get(tokenOrId) : tokenOrId;
    const extras = [];
    _standingExtras(token.actor, extras);
    return { total, speed: tokenSpeed(token), extras: extras.filter(part => part.value) };
}

/**
 * Every movement leg for this turn, in order, as cumulative bands.
 * Granted legs are what the token has actually paid for; pending ones are previews.
 * A Boost paid with a free Boost option stays 'boost', and each free Boost still open adds its own 'boost' preview.
 * A 'boost-extra' band is an opt-in extra that could add to the Boost before it, with its `label`, `bonusId`, paying `itemId`, `priced` and pin `icon`.
 * @returns {Array<{ name: string, size: number, max: number, granted: boolean, label?: string, bonusId?: string, itemId?: string|null, priced?: boolean, icon?: string }>}
 */
export function getMovementBands(tokenOrId)
{
    const token = typeof tokenOrId === 'string' ? canvas.tokens?.get(tokenOrId) : tokenOrId;
    const actor = token?.actor;

    if (!actor)
        return [];
    if (STUNNED_SET.some(statusId => _hasLiveStatus(actor, statusId)))
        return [];

    const speed = tokenSpeed(token);
    const data = _getMoveHistoryData(tokenOrId);
    const slowed = NO_BOOST_SET.some(statusId => _hasLiveStatus(actor, statusId));

    const bands = [];
    let acc = 0;

    const push = (name, size, granted, extra = null) =>
    {
        acc += Math.max(0, size);
        bands.push({ name, size: Math.max(0, size), max: acc, granted, ...extra });
    };
    const pushExtras = cast =>
    {
        for (const extra of getOptionalBoostExtras(token, cast))
            push('boost-extra', extra.value, false, { label: extra.label, bonusId: extra.bonusId, itemId: extra.itemId, priced: extra.priced, icon: extra.icon });
    };

    const standing = _standingExtras(actor);
    push('standard', speed + standing.standard + (Number(data.standardExtra) || 0), true);

    const boostBase = speed + standing.boost;
    const casts = data.boostCasts ?? [];
    let actionBoosts = 0;

    for (const cast of casts)
    {
        push(cast.free || !actionBoosts ? 'boost' : 'over-boost', boostBase + (Number(cast.extra) || 0), true);
        if (!cast.free)
            actionBoosts++;
    }

    const previews = slowed ? 0 : (actionBoosts ? 0 : 1) + _freeBoostOptions(actor).length;
    for (let index = 0; index < previews; index++)
        push('boost', boostBase + (index ? 0 : standing.once), false);

    const lastSpent = !previews && casts.length && _intentionalTotals(data.moves).cost >= acc - 1e-9;
    if (previews)
        pushExtras(null);
    else if (!slowed && casts.length && !lastSpent)
        pushExtras(casts.at(-1));
    if (!slowed && canOvercharge(actor) && actionBoosts <= 1)
    {
        push('over-boost', boostBase + (previews ? 0 : standing.once), false);
        if (lastSpent)
            pushExtras(null);
    }

    return bands;
}

export function legMaxima(bands)
{
    return bands.filter((band, index) => bands[index + 1]?.name !== 'boost-extra').map(band => band.max);
}

export function undoMoveData(tokenOrId, _distance, movementId = null)
{
    const doc = _getMoveHistoryDoc(tokenOrId);
    if (!doc)
        return;

    const data = getLAFlag(doc,'moveHistory') ?? { moves: [] };
    const moves = data.moves || [];

    const removed = movementId
        ? moves.flatMap((move, index) => (move.movementId === movementId ? [index] : []))
        : (moves.length ? [moves.length - 1] : []);

    if (!removed.length)
        return;

    const logIds = removed.map(index => moves[index]?.logId).filter(Boolean);
    if (logIds.length)
        Hooks.callAll('lancer-automations.battelog.moveUndo', { tokenId: doc.id, logIds });

    let boostCasts = data.boostCasts ?? [];
    for (const index of [...removed].reverse())
        boostCasts = boostCasts.map(cast => (cast.atMoveIndex > index ? { ...cast, atMoveIndex: cast.atMoveIndex - 1 } : cast));

    const remaining = moves.filter((move, index) => !removed.includes(index));
    _writeMoveHistory(doc, { ...data, moves: remaining, boostCasts }, getMovementCap);
    const token = doc.object ?? canvas.tokens?.get(doc.id);
    if (!token)
        return Promise.resolve();
    return settleMoveChips(token, remaining).catch(err => console.warn('lancer-automations | settleMoveChips failed', err));
}

function _sanctionedSpend(tokenOrId)
{
    return (_getMoveHistoryData(tokenOrId).moves ?? [])
        .filter(move => move.isDrag && !move.isFreeMovement && !move.capBypass)
        .reduce((acc, move) => acc + (move.movementCost ?? move.distanceMoved ?? 0), 0);
}

export function getMovementUsage(tokenOrId)
{
    const data = _getMoveHistoryData(tokenOrId);
    const lastCast = (data.boostCasts ?? []).at(-1);
    return {
        used: _intentionalTotals(data.moves).cost,
        cap: getMovementCap(tokenOrId),
        legStart: lastCast ? _intentionalTotals((data.moves ?? []).slice(0, lastCast.atMoveIndex)).cost : 0
    };
}

export function getChipMoved(tokenOrId, chipId)
{
    return (_getMoveHistoryData(tokenOrId).moves ?? [])
        .filter(move => move.chipId === chipId)
        .reduce((acc, move) => acc + (move.movementCost ?? move.distanceMoved ?? 0), 0);
}

export function getCumulativeMoveData(tokenOrId)
{
    const data = _getMoveHistoryData(tokenOrId);
    return (data.moves || []).filter(move => !move.isFreeMovement).reduce(
        (acc, move) => ({ moved: acc.moved + move.distanceMoved, cost: acc.cost + (move.movementCost ?? move.distanceMoved) }),
        { moved: 0, cost: 0 }
    );
}

function _intentionalTotals(moves)
{
    return (moves || []).filter(move => move.isDrag && !move.isFreeMovement).reduce(
        (acc, move) => ({ moved: acc.moved + move.distanceMoved, cost: acc.cost + (move.movementCost ?? move.distanceMoved) }),
        { moved: 0, cost: 0 }
    );
}

export function getIntentionalMoveData(tokenOrId)
{
    return _intentionalTotals(_getMoveHistoryData(tokenOrId).moves);
}

// Derived: the granted legs, never below sanctioned spend. Bypass walks (Ignore, cap system off) read as over-cap.
export function getMovementCap(tokenOrId)
{
    const doc = _getMoveHistoryDoc(tokenOrId);
    if (!doc)
        return 0;
    // No resolvable actor (token off-canvas) leaves the cached number as the only answer.
    if (!doc.actor)
        return getLAFlag(doc,'movementCap') ?? 0;

    const granted = getMovementBands(tokenOrId).filter(band => band.granted);
    const total = granted.length ? granted[granted.length - 1].max : 0;
    return Math.max(total, _sanctionedSpend(tokenOrId));
}

function _capSystemOff()
{
    try
    {
        return getBoostOfferMode() === 'off';
    }
    catch
    {
        return true;
    }
}

// Used by the token-ruler overlay to look up which past waypoints belong to free/debug moves.
export function getMoveDataList(tokenOrId)
{
    const data = _getMoveHistoryData(tokenOrId);
    return data.moves || [];
}

export function getMovementHistory(tokenOrId)
{
    const data = _getMoveHistoryData(tokenOrId);
    const moves = data.moves || [];

    if (moves.length === 0)
        return { exists: false };

    let totalMoved = 0;
    let totalCost = 0;
    let intentionalRegularMoved = 0;
    let intentionalRegularCost = 0;
    let intentionalFreeMoved = 0;
    let intentionalFreeCost = 0;
    let unintentionalMoved = 0;
    let unintentionalCost = 0;
    const startPosition = moves[0].startPos;

    for (const move of moves)
    {
        const moved = move.distanceMoved;
        const cost = move.movementCost ?? move.distanceMoved;
        totalMoved += moved;
        totalCost += cost;

        if (move.isDrag)
        {
            if (move.isFreeMovement)
            {
                intentionalFreeMoved += moved;
                intentionalFreeCost += cost;
            }
            else
            {
                intentionalRegularMoved += moved;
                intentionalRegularCost += cost;
            }
        }
        else
        {
            unintentionalMoved += moved;
            unintentionalCost += cost;
        }
    }

    return {
        exists: true,
        totalMoved,
        totalCost,
        intentional: {
            total: intentionalRegularMoved + intentionalFreeMoved,
            totalCost: intentionalRegularCost + intentionalFreeCost,
            regular: intentionalRegularMoved,
            regularCost: intentionalRegularCost,
            free: intentionalFreeMoved,
            freeCost: intentionalFreeCost
        },
        unintentional: unintentionalMoved,
        unintentionalCost,
        nbBoostUsed: (data.boostCasts ?? []).length,
        startPosition,
        movementCap: getMovementCap(tokenOrId)
    };
}

// Turn reset: legs and hand adjustments are per-turn, the cap itself is derived.
export function initMovementCap(token)
{
    const doc = _getMoveHistoryDoc(token);
    if (!doc || !_isCombatant(doc))
        return;

    const data = getLAFlag(doc,'moveHistory');
    if (data?.boostCasts?.length || data?.standardExtra || data?.pendingExtra)
        _writeMoveHistory(doc, { ...data, boostCasts: [], standardExtra: 0, pendingExtra: 0 }, tokenDoc => _turnStartCap(tokenDoc, token));
    else
        _writeMovementCap(doc, _turnStartCap(doc, token));
}

function _isCombatant(doc)
{
    const tokenId = doc.id ?? doc._id;
    return !!game.combat?.combatants.find(combatant => combatant.token?.id === tokenId) || movesOnItsOwn(doc);
}

function _turnStartCap(doc, effectSource)
{
    return findEffectOnToken(effectSource, 'immobilized') ? 0 : getMovementCap(doc);
}

export function increaseMovementCap(tokenOrId, value)
{
    recordMovementExtra(tokenOrId, value, { leg: 'current' });
}

function _clearCapRuler(token)
{
    try
    {
        token.document.stopMovement?.();
    }
    catch (err)
    {
        console.warn('lancer-automations | stopMovement after cap cancel failed', err);
    }

    try
    {
        token.ruler?.clear?.();
    }
    catch (err)
    {
        console.warn('lancer-automations | ruler clear after cap cancel failed', err);
    }

    token.document.update({}, { animate: false, diff: false, noHook: true })
        .then(() => token.renderFlags?.set?.({ refreshRuler: true, refreshState: true }))
        .catch(err => console.warn('lancer-automations | ruler teardown after cap cancel failed', err));
}

/** Cancels a cap-exceeding move, then offers Boost&Move (any actor) or Overcharge+Boost&Move (mech-only); each accepted offer pushes a move stack. */
export function _handleMovementCapExceeded(token, ctx)
{
    const { options, change, startPos, endPos, moveInfo, moveToMovementCost, moveIsFreeMovement, triggerData, intentPath, intentEndPos } = ctx;
    const boostMode = getBoostOfferMode();
    const boostOffer = boostMode === 'yes' || boostMode === 'auto';
    const autoBoost = boostMode === 'auto';
    const isTokenInCombat = !!game.combat?.combatants.find(combatant => combatant.token?.id === token.id);

    if (options.ignoreMovementCap
        || boostMode === 'off'
        || !isTokenInCombat || moveIsFreeMovement || moveToMovementCost <= 0)

        return;


    const history = getMovementHistory(token);
    const spent = history.exists ? history.intentional.regularCost : 0;
    // the gate stays armed past bypass walks even though the cap itself excludes them
    const cap = Math.max(getMovementCap(token), spent);

    if (!(spent <= cap && spent + moveToMovementCost > cap))
        return;

    let freeKey = '[free movement key]';

    try
    {
        const freeCode = game.keybindings.get(MODULE_ID,'freeMovement')?.[0]?.key;
        if (freeCode)
            freeKey = foundry.helpers?.interaction?.KeyboardManager?.getKeycodeDisplayString?.(freeCode) ?? freeCode.replace(/^Key/, '');
    }
    catch
    { /* not registered yet */ }

    const isMech = token.actor?.type === 'mech';
    // Limitless NPCs store the extra action on the feature item, not the actor
    const findOverchargeExtra = (holder) => (getLAFlag(holder,'extraActions') || []).find(action => action.name === 'Overcharge (NPC)');

    const npcOvercharge = !isMech && token.actor?.type === 'npc'
        ? findOverchargeExtra(token.actor) ?? token.actor.items.map(findOverchargeExtra).find(Boolean) ?? null
        : null;

    // tier-split judges per tier leg. Otherwise regions/trigger silents may chunk the commit, so the whole remaining intent decides
    const tierSplit = !!getModuleSetting('splitMovementAtSpeedTiers');

    const lastLegOpts = tierSplit
        ? { isDrag: true, useRuler: true }
        : { _skipBoostOffer: true, ignoreMovementCap: true, isDrag: true, useRuler: true };

    const intentCost = tierSplit ? null : measurePathCost(token, intentPath ?? [], startPos);
    const need = spent + (intentCost ?? moveToMovementCost);
    const previews = getMovementBands(token).filter(band => !band.granted && band.size > 0);
    const cardPlan = planCapCard({ cap, spent, need, previews, freeLeft: _freeBoostOptions(token.actor).length });

    const overchargeActionName = isMech ? 'Overcharge' : 'Overcharge (NPC)';

    options.ignoreMovementCap = true;
    triggerData.cancelTriggeredMove._engineCancel = true;

    triggerData.cancel();
    cancelRulerDrag(token, moveInfo);

    const finalX = intentEndPos?.x ?? change.x ?? endPos.x;
    const finalY = intentEndPos?.y ?? change.y ?? endPos.y;
    const finalElev = intentEndPos?.elevation ?? change.elevation;
    const capOriginalAction = options.movement?.[token.id]?.waypoints?.find(waypoint => waypoint?.action)?.action;
    const finalDest = { x: finalX, y: finalY, elevation: finalElev, action: capOriginalAction };
    const origWaypoints = intentPath ?? [];
    const finalPath = origWaypoints.length ? origWaypoints : [finalDest];

    const fireBoost = async (free = false) =>
    {
        const option = free ? _freeBoostOptions(token.actor)[0] : null;
        if (option)
            armCostOption(token.actor, { ...option, names: ['Boost'] });
        _cardBoosts.add(token.id);
        try
        {
            return await executeSimpleActivation(token.actor, {
                title: 'Boost',
                action: { name: 'Boost', activation: 'Quick' },
                detail: BOOST_DETAIL,
            });
        }
        finally
        {
            _cardBoosts.delete(token.id);
        }
    };

    const fireOvercharge = async () =>
    {
        if (isMech)
        {
            const OverchargeFlow = game.lancer?.flows?.get?.('OverchargeFlow');

            if (OverchargeFlow)
            {
                const flow = new OverchargeFlow(token.actor.uuid);
                await flow.begin();
            }

            return;
        }

        // NPC path: fire 'Overcharge (NPC)' action; its built-in reaction handles it.
        await executeSimpleActivation(token.actor, {
            title: 'Overcharge (NPC)',
            action: { name: 'Overcharge (NPC)', activation: 'Protocol' },
            detail: npcOvercharge?.detail || '',
        });
    };

    // Auto picks the first choice, but only after yielding: the legs must not fire inside preUpdateToken.
    const offerChoice = async (cardOptions, askAnyway = false) =>
    {
        if (!autoBoost || askAnyway)
            return startChoiceCard(cardOptions);
        await new Promise(resolve => setTimeout(resolve, _AUTO_ACCEPT_DELAY_MS));
        return { choiceIdx: 0 };
    };

    const computeMid = (/** @type {number} */ cost) =>
    {
        const ratio = moveToMovementCost > 0 ? Math.max(0, cost / moveToMovementCost) : 0;

        const snapped = token.getSnappedPosition({
            x: startPos.x + (endPos.x - startPos.x) * ratio,
            y: startPos.y + (endPos.y - startPos.y) * ratio,
        });

        if (capOriginalAction)
            snapped.action = capOriginalAction;
        return snapped;
    };

    const legsFor = (cuts) =>
    {
        if (cuts.length === 1)
        {
            const sameHex = Math.round(endPos.x) === Math.round(startPos.x) && Math.round(endPos.y) === Math.round(startPos.y);
            const snapMid = cuts[0] > 0 && !sameHex ? computeMid(cuts[0]) : null;
            const capLegs = cuts[0] > 0 ? splitPathAtCosts(token, origWaypoints, startPos, [cuts[0]], capOriginalAction) : null;
            const splitTail = !!(capLegs && capLegs[1]?.length);
            const usePathSplit = splitTail && legUsable(capLegs[0], startPos);
            return [usePathSplit ? capLegs[0] : (splitTail ? null : snapMid), splitTail ? capLegs[1] : (snapMid ? finalDest : finalPath)];
        }

        const lead = cuts[0] > 0;
        const raw = splitPathAtCosts(token, origWaypoints, startPos, lead ? cuts : cuts.slice(1), capOriginalAction);
        const tail = raw?.slice(lead ? 1 : 0) ?? [];
        const prevEnd = lead ? (raw?.[0]?.at(-1) ?? startPos) : startPos;

        if (tail.length === cuts.length && tail.every(leg => leg?.length) && legUsable(tail[0], prevEnd))
            return [lead && legUsable(raw[0], startPos) ? raw[0] : null, ...tail];
        return [lead ? computeMid(cuts[0]) : null, ...cuts.slice(1).map(cost => computeMid(cost)), finalDest];
    };

    const fireItems = async (extras) =>
    {
        const stack = _activeMoveStacks.get(token.id);
        if (stack?._timer)
            clearTimeout(stack._timer);

        try
        {
            for (const extra of extras)
            {
                if (!await _useBoostExtra(token, extra))
                    return false;
            }
            return true;
        }
        finally
        {
            if (stack && _activeMoveStacks.get(token.id) === stack)
                stack._timer = setTimeout(() => _wipeMoveStack(token.id), _MOVE_STACK_TIMEOUT_MS);
        }
    };

    const capOpts = { _skipBoostOffer: true, ignoreMovementCap: true, isDrag: true, useRuler: true };

    const runPlan = async (plan) =>
    {
        const { frames, start } = planSteps(plan, legsFor, {
            move: (leg, final) => _rulerMove(token, leg, final ? lastLegOpts : capOpts),
            boost: free => fireBoost(free),
            overcharge: fireOvercharge,
            overchargeName: overchargeActionName,
            items: fireItems,
            abort: () => _clearCapRuler(token),
        });

        if (!start)
        {
            _clearCapRuler(token);
            return;
        }

        _pushMoveStack(token.id, frames);
        await start();
    };

    if (cardPlan && boostOffer && !options._skipBoostOffer)
    {
        const overchargeCard = cardPlan.kind === 'overcharge';

        (async () =>
        {
            const moveTrace = drawMovementTrace(token, finalDest, null, { path: origWaypoints });
            let result;

            try
            {
                result = await offerChoice({
                    title: localize(overchargeCard ? 'LA.dialogTitle.overchargeBoostMove' : 'LA.dialogTitle.boostAndMove'),
                    icon: overchargeCard ? 'systems/lancer/assets/icons/macro-icons/overcharge.svg' : 'modules/lancer-automations/icons/speedometer.svg',
                    description: localizeFormat(cardPlan.desc.key, cardPlan.desc.data),
                    originToken: token,
                    userIdControl: getTokenOwnerUserId(token),
                    traceData: { tokenId: token.id, endPos: finalDest, newEndPos: null, path: origWaypoints },
                    choices: [
                        ...cardPlan.choices.map(choice => ({ text: choice.text, icon: choice.icon })),
                        { text: 'Ignore', icon: 'fas fa-forward' },
                    ]
                }, cardPlan.askAnyway);
            }
            finally
            {
                if (moveTrace?.parent)
                    moveTrace.parent.removeChild(moveTrace);
                moveTrace?.destroy();
            }

            const choiceIdx = /** @type {any} */ (result)?.choiceIdx;

            if (choiceIdx === cardPlan.choices.length)
            {
                // Ignore: do the move anyway, bypassing the cap (and any further offer).
                await _rulerMove(token, finalPath, capOpts);
                return;
            }

            const picked = cardPlan.choices[choiceIdx];
            if (picked)
                await runPlan(picked.plan);
            else
                _clearCapRuler(token);
        })();
    }
    else
    {
        try
        {
            token.document.stopMovement?.();
        }
        catch
        { /* idle */ }

        triggerData.cancelTriggeredMove(localizeFormat(cardPlan ? 'LA.movement.exceedsCapNoOffer' : 'LA.movement.exceedsCapNoCover', { need, cap, key: freeKey }));
    }
}

export function _handleLineBlocked(token, { options, startPos, moveInfo, triggerData, intentPath, intentEndPos })
{
    if (options.lancerLineBlockChecked || options._skipBoostOffer || options.ignoreMovementCap || !intentPath?.length)
        return false;

    const doc = token.document;
    const action = intentPath.find(waypoint => waypoint?.action)?.action;
    const startWaypoint = { x: startPos.x, y: startPos.y, elevation: startPos.elevation, width: doc.width, height: doc.height, shape: doc.shape, action, checkpoint: true };
    const block = straightLineBlock(doc, [startWaypoint, ...intentPath]);

    if (!block)
        return false;

    triggerData.cancel();
    cancelRulerDrag(token, moveInfo);

    const stopsAtStart = Math.round(block.free.x) === Math.round(startPos.x) && Math.round(block.free.y) === Math.round(startPos.y);
    const stopPath = stopsAtStart ? null : (trimPathToPosition(token, intentPath, startPos, block.free, action) ?? [{ ...block.free, action }]);
    const { _movement, _movementArguments, movement, _laTeleFxPlayed, ...cleanOptions } = options;
    const replayOptions = { ...cleanOptions, isDrag: true, useRuler: true, lancerLineBlockChecked: true };

    (async () =>
    {
        const trace = drawMovementTrace(token, intentEndPos, block.free, { path: intentPath, newPath: stopPath ?? [] });
        let result;

        try
        {
            result = await startChoiceCard({
                title: localize('LA.dialogTitle.lineBlocked'),
                icon: 'fas fa-ban',
                description: localize('LA.movement.lineBlocked'),
                originToken: token,
                userIdControl: getTokenOwnerUserId(token),
                traceData: { tokenId: token.id, endPos: intentEndPos, newEndPos: block.free, path: intentPath, newPath: stopPath ?? [] },
                choices: [
                    { text: localize('LA.movement.stopAtBlock'), icon: 'fas fa-hand' },
                    { text: 'Ignore', icon: 'fas fa-forward' }
                ]
            });
        }
        finally
        {
            if (trace?.parent)
                trace.parent.removeChild(trace);
            trace?.destroy();
        }

        const choiceIdx = /** @type {any} */ (result)?.choiceIdx;

        if (choiceIdx === 0 && stopPath)
            await _rulerMove(token, stopPath, replayOptions);
        else if (choiceIdx === 1)
            await _rulerMove(token, intentPath, replayOptions);
        else
            _clearCapRuler(token);
    })();

    return true;
}

/** Move a token from code. `useRuler` routes through Token.move() (Lancer cost rules apply); else TokenDocument.update for an exact land. */
export async function _rulerMove(token, destination, extraOpts = {})
{
    const { useRuler, ...passthroughOpts } = extraOpts;

    if (useRuler)
        await moveTokenTo(token, destination, passthroughOpts);
    else
    {
        const endPoint = Array.isArray(destination) ? destination[destination.length - 1] : destination;
        const update = { x: endPoint.x, y: endPoint.y };

        if (endPoint.elevation !== undefined)
            update.elevation = endPoint.elevation;
        // No implicit isDrag; caller opts in via passthroughOpts for cap consumption.
        await token.document.update(update, passthroughOpts);
    }
}

export function _computeMoveData(options, startPos, endPos, elevationFallback = 0, tokenDoc = null)
{
    const isFreeMovement = !!options.lancerFreeMovement || isForceFreeMovement() || (tokenDoc ? _moveHasFreeAction(tokenDoc, options) : false);
    const sceneDist = canvas.scene?.grid?.distance ?? 1;

    // Knockback/teleport set a forced cost via these options.
    if (options.lancerSegmentDistance !== undefined)
    {
        const distanceMoved = Math.max(0, Math.round(options.lancerSegmentCost - (options.lancerTerrainPenalty ?? 0)));
        const movementCost = Math.round(options.lancerSegmentCost);
        return { distanceMoved, movementCost, isFreeMovement, costOverridden: true };
    }

    const moveOp = options?._movement?.[tokenDoc?.id];

    if (moveOp?.passed)
    {
        const cost = Number(moveOp.passed.cost);
        const dist = Number(moveOp.passed.distance);

        if (Number.isFinite(cost))
        {
            const movementCost = Math.round(cost / sceneDist);
            const distanceMoved = Number.isFinite(dist) ? Math.round(dist / sceneDist) : movementCost;
            return { distanceMoved, movementCost, isFreeMovement };
        }
    }

    if (tokenDoc?.measureMovementPath)
    {
        try
        {
            const wpStart = {
                x: startPos.x,
                y: startPos.y,
                elevation: startPos.elevation ?? tokenDoc.elevation ?? 0,
                width: tokenDoc.width,
                height: tokenDoc.height
            };

            const wpEnd = {
                x: endPos.x,
                y: endPos.y,
                elevation: endPos.elevation ?? wpStart.elevation,
                width: tokenDoc.width,
                height: tokenDoc.height
            };

            const result = tokenDoc.measureMovementPath([wpStart, wpEnd]);
            const cost = Number(result?.cost) || 0;
            const terrainPenalty = Number(result?.lancerTerrainPenalty) || 0;
            const movementCost = Math.round(cost / sceneDist);
            const distanceMoved = Math.max(0, Math.round((cost - terrainPenalty) / sceneDist));
            return { distanceMoved, movementCost, isFreeMovement };
        }
        catch
        { /* fall through */ }
    }

    const dist2D = Math.round(canvas.grid.measurePath([startPos, endPos], {}).distance / sceneDist);
    const distanceMoved = dist2D + Math.floor(elevationFallback);
    return { distanceMoved, movementCost: distanceMoved, isFreeMovement };
}

export function _moveHasForcedAction(document, options)
{
    const executedWaypoints = options?._movement?.[document.id]?.passed?.waypoints;
    const requestWaypoints = options?.movement?.[document.id]?.waypoints;

    const requestForced = (Array.isArray(requestWaypoints) && requestWaypoints.some(waypoint => waypoint?.action === 'forced'))
        || (Array.isArray(options?.waypoints) && options.waypoints.some(waypoint => waypoint?.action === 'forced'))
        || !!options?.forceUnintentional;

    if (Array.isArray(executedWaypoints))
    {
        const executedForced = executedWaypoints.some(waypoint => waypoint?.action === 'forced');

        if (requestForced && !executedForced)
        {
            console.warn('lancer-automations | forced marker on request channels but not in executed path', {
                tokenId: document.id,
                movementId: options._movement[document.id].id,
                requestWaypoints,
                topLevelWaypoints: options.waypoints,
                forceUnintentional: options.forceUnintentional
            });
        }

        return executedForced;
    }

    return requestForced;
}

export function _moveHasFreeAction(document, options)
{
    const executedWaypoints = options?._movement?.[document.id]?.passed?.waypoints;
    if (Array.isArray(executedWaypoints))
        return executedWaypoints.some(waypoint => parseAction(waypoint?.action).free);

    const requestWaypoints = options?.movement?.[document.id]?.waypoints;
    return Array.isArray(requestWaypoints) && requestWaypoints.some(waypoint => parseAction(waypoint?.action).free);
}

export function _moveHasTeleportAction(document, options)
{
    const movementActions = CONFIG.Token?.movement?.actions;
    const isTeleportAction = (actionKey) => !!movementActions?.[actionKey]?.teleport;
    const executedWaypoints = options?._movement?.[document.id]?.passed?.waypoints;

    if (Array.isArray(executedWaypoints))
        return executedWaypoints.some(waypoint => isTeleportAction(waypoint?.action));
    if (options?.teleport)
        return true;

    const requestWaypoints = options?.movement?.[document.id]?.waypoints;
    return Array.isArray(requestWaypoints) && requestWaypoints.some(waypoint => isTeleportAction(waypoint?.action));
}

/** Gate for onUpdate reactions: the update moved the token (x, y or elevation). */
export function isPositionChange(change)
{
    return change?.x !== undefined || change?.y !== undefined || change?.elevation !== undefined;
}

export function takePostMove(options)
{
    const postMove = _pendingPostMoves.get(options?._laPostMove) ?? null;
    _pendingPostMoves.delete(options?._laPostMove);
    return postMove;
}

function _battleLogMove(tokenId, options, move, endPos, kind, moveLeg)
{
    try
    {
        Hooks.callAll('lancer-automations.battelog.move', { tokenId, event: _battleLogMoveEvent(tokenId, options, move, endPos, kind, moveLeg) });
    }
    catch (err)
    {
        console.error('lancer-automations | battle-log move capture failed:', err);
    }
}

function _battleLogMoveEvent(tokenId, options, move, endPos, kind, moveLeg)
{
    const sceneDist = canvas.scene?.grid?.distance ?? 1;
    const passed = options._movement?.[tokenId]?.passed?.waypoints ?? [];
    const points = [move.startPos, ...(passed.length ? passed : [endPos])];
    const elevations = points.map(point => Number(point?.elevation ?? 0));
    const actions = [...new Set(passed.map(waypoint => parseAction(waypoint?.action).base).filter(Boolean))];
    let climb = 0;
    let drop = 0;

    for (let index = 1; index < elevations.length; index++)
    {
        const step = elevations[index] - elevations[index - 1];
        if (step > 0)
            climb += step;
        else
            drop -= step;
    }

    const flat = canvas.grid.measurePath(points.map(point => ({ x: point.x, y: point.y })), {});

    const event = {
        logId: move.logId,
        movementId: move.movementId,
        kind,
        actions,
        teleport: move.isTeleport,
        distance: move.distanceMoved,
        cost: move.movementCost,
        horizontal: Math.round((Number(flat?.distance) || 0) / sceneDist),
        fromElevation: elevations[0],
        toElevation: elevations.at(-1),
        climb,
        drop,
        path: points.map(point => [Math.round(point.x), Math.round(point.y), Number(point?.elevation ?? 0)]),
    };

    if (moveLeg)
    {
        event.legStart = moveLeg.start;
        event.legEnd = moveLeg.end;
        event.boosted = moveLeg.boosted;
    }

    if (options.lancerDisengage)
        event.disengaged = true;
    if (options.lancerInvoluntarySourceId)
        event.sourceId = options.lancerInvoluntarySourceId;
    if (options.lancerInvoluntaryActionName)
        event.cause = options.lancerInvoluntaryActionName;

    return event;
}

export async function handleTokenMove(document, change, options, userId)
{
    const threshold = canvas.grid.size / 2;
    const hasElevationChange = change.elevation !== undefined && change.elevation !== document.elevation;
    const hasXChange = change.x !== undefined && Math.abs(change.x - document.x) >= threshold;
    const hasYChange = change.y !== undefined && Math.abs(change.y - document.y) >= threshold;

    if (!hasElevationChange && !hasXChange && !hasYChange)
        return true;
    if (options.isUndo)
        return true;

    const token = canvas.tokens.get(document.id);
    if (!token)
        return;

    const startPos = { x: document.x, y: document.y, elevation: document.elevation };
    const endPos = { x: change.x ?? document.x, y: change.y ?? document.y, elevation: change.elevation ?? document.elevation };
    const newElevation = change.elevation ?? document.elevation;

    const v13Method = options.movement?.[document.id]?.method;
    const isForceMovement = _moveHasForcedAction(document, options);

    const isDrag = !isForceMovement && (
        'rulerSegment' in options || options.isDrag || v13Method === 'dragging'
    );

    const isTeleport = _moveHasTeleportAction(document, options);

    if (isTeleport && isDrag && !options._laTeleFxPlayed)
    {
        options._laTeleFxPlayed = true;
        actionFX.playTeleportMoveFX(token, startPos, endPos);
    }

    const { distanceMoved, movementCost, isFreeMovement, costOverridden } = _computeMoveData(options, startPos, endPos, newElevation, document);

    const moveInfo = {
        isInvoluntary: !isDrag,
        isTeleport,
        isDisengaged: !!options.lancerDisengage,
        pathHexes: options.lancerPathHexes || [],
        isModified: options.isModified || false,
        extraData: Object.keys(options).reduce((acc, key) =>
        {
            if (!['isDrag', 'isUndo', 'isModified', 'rulerSegment', 'teleport', 'animation'].includes(key))
                acc[key] = options[key];
            return acc;
        }, {})
    };

    // History/cap only apply to actual combatants of the active combat; non-combatants start fresh.
    const tokenDoc = document.document;
    const tokenId = tokenDoc.id ?? tokenDoc._id;
    const inCombat = (!!game.combat?.active && !!game.combat.combatants.find(combatant => combatant.token?.id === tokenId)) || movesOnItsOwn(token);

    if (!inCombat
        && (getLAFlag(tokenDoc,'moveHistory') != null
            || getLAFlag(tokenDoc,'movementCap') != null))

        clearMoveTracking(tokenDoc);

    const existingData = (inCombat ? (_moveHistoryCache.get(tokenId) ?? getLAFlag(tokenDoc,'moveHistory')) : null) ?? { moves: [] };
    const existingMoves = existingData.moves || [];

    // Use movementCost (not raw distance) so terrain penalty counts toward the boost threshold.
    const prevIntentional = existingMoves
        .filter(move => move.isDrag && !move.isFreeMovement && !move.isForceMovement)
        .reduce((acc, move) => acc + (move.movementCost ?? move.distanceMoved), 0);

    let chipId = null;
    /** @type {'move'|'free'|'forced'|'manual'|null} */
    let chipKind = null;
    let newChip = false;
    let firstChip = false;
    const isKeyMove = !isDrag && !isForceMovement && v13Method === 'keyboard';

    if (inCombat && (isDrag || isForceMovement || isKeyMove))
    {
        chipKind = isForceMovement ? 'forced' : (isKeyMove ? 'manual' : (isFreeMovement ? 'free' : 'move'));
        const turnChips = moverTurnChips(token);
        const lastChip = turnChips.at(-1);
        const pendingChips = _pendingMoveChips.get(tokenId) ?? [];
        const latest = pendingChips.at(-1) ?? (lastChip?.move ? { id: lastChip.id, kind: lastChip.moveKind ?? 'move' } : null);
        chipId = latest?.kind === chipKind ? latest.id : null;

        if (!chipId)
        {
            newChip = true;
            firstChip = chipKind === 'move'
                && !turnChips.some(entry => entry.move && (entry.moveKind ?? 'move') === 'move')
                && !pendingChips.some(pending => pending.kind === 'move');
            chipId = foundry.utils.randomID();
        }
    }

    // id from the live movement op; updateToken stamps the fallback.
    const newData = {
        ...existingData,
        moves: [...existingMoves, {
            movementId: options._movement?.[tokenId]?.id ?? null,
            logId: foundry.utils.randomID(),
            chipId,
            distanceMoved,
            movementCost,
            isDrag,
            isFreeMovement,
            isForceMovement,
            isTeleport,
            costOverridden: costOverridden === true,
            capBypass: options.ignoreMovementCap === true || _capSystemOff(),
            straightFlip: straightFlipFor(tokenDoc),
            startPos
        }]
    };

    if (inCombat)
    {
        _moveHistoryCache.set(tokenId, newData);
        foundry.utils.setProperty(tokenDoc.flags, 'lancer-automations.moveHistory', newData);
        const isLastSegment = !options.rulerSegment || options.lastRulerSegment === true;
        if (tokenDoc.isOwner && isLastSegment)
            foundry.utils.setProperty(change, 'flags.lancer-automations.moveHistory', newData);

        if (newChip)
        {
            const pendingChip = { id: chipId, kind: chipKind };
            _pendingMoveChips.set(tokenId, [...(_pendingMoveChips.get(tokenId) ?? []), pendingChip]);
            const spend = firstChip && token.actor?.type !== 'deployable' ? consumeAction(token, 'move').catch(() => null) : Promise.resolve(null);
            spend
                .then(tracker => recordAction(token, { id: chipId, name: MOVE_CHIP_NAMES[chipKind], activation: 'Move', icon: 'mdi mdi-arrow-right-bold-hexagon-outline', tracker, move: true, moveKind: chipKind }))
                .finally(() => _pendingMoveChips.set(tokenId, (_pendingMoveChips.get(tokenId) ?? []).filter(pending => pending !== pendingChip)));
        }

        if (isForceMovement && !isFreeMovement && !options.isUndo)
            Hooks.callAll('lancer-automations.battelog.involuntaryMove', { token, distance: distanceMoved });
    }

    const loggedMove = newData.moves.at(-1);
    const logKind = isForceMovement ? 'forced' : (isDrag ? (isFreeMovement ? 'free' : 'move') : 'manual');

    if (!(isDrag || isForceMovement) || options.IgnoreOnMove)
    {
        if (inCombat)
            _battleLogMove(tokenId, options, loggedMove, endPos, logKind, null);
        return;
    }

    moveInfo.isFreeMovement = isFreeMovement;
    moveInfo.movementCost = movementCost;
    let moveLeg = null;

    if (isDrag && inCombat && !isFreeMovement)
    {
        const spentBefore = prevIntentional;
        const spentAfter = prevIntentional + (movementCost ?? distanceMoved);
        const bands = getMovementBands(token);
        const legBands = bands.filter(band => band.size > 0);
        const startBand = legBands.find(band => spentBefore < band.max - 1e-9) ?? null;
        const endBand = legBands.find(band => spentAfter <= band.max + 1e-9) ?? null;
        const castIndex = endBand?.granted && endBand.name !== 'standard' ? bands.filter(band => band.granted).indexOf(endBand) - 1 : -1;
        const boostCast = castIndex >= 0 ? (_getMoveHistoryData(token).boostCasts ?? [])[castIndex] ?? null : null;
        moveLeg = {
            start: startBand?.name ?? null,
            end: endBand?.name ?? null,
            boosted: endBand?.name === 'boost' || endBand?.name === 'over-boost' || endBand?.name === 'boost-extra',
            granted: endBand?.granted === true,
            spentBefore,
            spentAfter,
            boostId: boostCast ? boostCast.tapeId ?? `boost-${castIndex}` : null,
            endsBoost: !!boostCast && spentAfter >= endBand.max - 1e-9
        };
    }

    if (inCombat)
        _battleLogMove(tokenId, options, loggedMove, endPos, logKind, moveLeg);

    const moveData = { triggeringToken: token, distanceMoved, elevationMoved: newElevation, startPos, endPos, isDrag, moveInfo, moveLeg, ...(isDrag ? {} : _involuntaryMoveData(options)) };
    const postMoveKey = foundry.utils.randomID();

    options._laPostMove = postMoveKey;
    _pendingPostMoves.set(postMoveKey, { trigger: isDrag ? 'onPostMove' : 'onPostInvoluntaryMove', data: { ...moveData } });
    setTimeout(() => _pendingPostMoves.delete(postMoveKey), _POST_MOVE_TTL_MS);

    await handleTrigger(isDrag ? 'onMove' : 'onInvoluntaryMove', moveData);

    const pendingWaypointCount = options._movement?.[token.id]?.pending?.waypoints?.length ?? 0;
    if (isDrag && pendingWaypointCount === 0)
        _advanceMoveStack('awaitMove', token.id, false);
}

export function _involuntaryMoveData(options)
{
    return {
        sourceToken: options.lancerInvoluntarySourceId ? canvas.tokens.get(options.lancerInvoluntarySourceId) ?? null : null,
        actionName: options.lancerInvoluntaryActionName ?? '',
        item: options.lancerInvoluntaryItemUuid ? fromUuidSync(options.lancerInvoluntaryItemUuid) : null
    };
}
