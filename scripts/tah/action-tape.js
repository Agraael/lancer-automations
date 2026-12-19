import { getLAFlag } from '../tools/flag-utils.js';
import { localize, localizeFormat } from '../tools/string-utils.js';
import { currentTurnKey } from '../bonuses/duration-builders.js';
import { htmlToElement } from '../tools/dom-utils.js';
import { renderLATemplateSync } from '../tools/template-utils.js';
import { getActivationIcon } from '../tools/misc-tools.js';
import { weaponTypeIcon, getDeployableIcon } from './item-helpers.js';
import { socketRequestWithAck } from '../socket.js';
import { TAPE_FLAG, applyTapeOp } from './tape-store.js';
import { MODULE_ID } from '../tools/constants.js';
import { getChipMoved, getMoveDataList, boostBandUsed, removeBoostCast, boostExtraUsed, removeBoostExtraByTape } from '../movement/move-tracking.js';
import { getModuleSetting } from '../tools/settings-utils.js';
import { planChangesUndo, removeAppliedEffects } from './tape-changes.js';
import { EXTRA_USED_KEYS, actionExtrasUsed, extrasUsedUpdate, settleSlots, slotLedger, withdrawSlots, quickOnlyGranted, withdrawQuickOnly } from '../combat/action-extras.js';
import { tapeToken } from '../interactive/deployable-owner.js';
import { stripDeployOwner } from '../interactive/detail-renderers.js';
import { TAPE_COLORS, tapeType } from './tape-colors.js';

export { TAPE_COLORS, tapeType };

const _rowIcons = new Map();

/**
 * Icon the HUD draws for a named action row. Filled as the HUD builds its rows, so the tape always
 * shows the same file the row does instead of a second guess at it.
 * @param {string} actionName
 * @param {string|null|undefined} icon
 */
export function noteRowIcon(actionName, icon)
{
    const key = String(actionName ?? '').toLowerCase().trim();
    if (key && icon)
        _rowIcons.set(key, icon);
}

/**
 * Icon path for the tape, resolved the way the item's own HUD row resolves it.
 * @param {any} item
 * @param {{name?: string, activation?: string, tech_attack?: boolean}|null} action
 * @param {any} [deployable]
 * @returns {string|null} Icon path, or null when nothing fits.
 */
export function tapeIcon(item, action, deployable = null)
{
    const row = _rowIcons.get(String(action?.name ?? '').toLowerCase().trim());
    if (row)
        return row;

    if (deployable)
        return getDeployableIcon(deployable);

    const type = String(item?.type ?? '');

    const isWeapon = type.includes('weapon')
        || (type === 'npc_feature' && String(item?.system?.type ?? '').toLowerCase() === 'weapon');

    if (isWeapon)
        return weaponTypeIcon(item);

    return getActivationIcon(action ?? {}) ?? item?.img ?? null;
}

/**
 * The combatant for a token in the running combat.
 * @param {any} token
 * @returns {any|null}
 */
export function combatantFor(token)
{
    const tokenId = token?.document?.id ?? token?.id ?? null;
    if (!tokenId || !game.combat?.active)
        return null;
    return game.combat.combatants.find(/** @param {any} entry */ entry => entry.tokenId === tokenId) ?? null;
}

/**
 * Every action the token has taken this combat, oldest first.
 * @param {any} token
 * @returns {Array<any>}
 */
export function getTape(token)
{
    return getLAFlag(combatantFor(token), TAPE_FLAG, []) ?? [];
}

/**
 * Rounds that carry at least one entry, ascending.
 * @param {any} token
 * @returns {number[]}
 */
export function tapeRounds(token)
{
    return [...new Set(getTape(token).map(entry => entry.round))].sort((left, right) => left - right);
}

/**
 * Combatant flags are GM-owned, so players hand the change to the executor GM.
 * @param {any} combatant
 * @param {{kind: 'append', entry: any}|{kind: 'patch', id: string, data: any}|{kind: 'remove', id: string}} op
 * @returns {Promise<any>}
 */
async function sendTapeOp(combatant, op)
{
    if (game.user.isGM)
        return applyTapeOp(combatant, op);
    return socketRequestWithAck('combatAction', {
        method: 'tapeOp',
        combatId: game.combat.id,
        combatantId: combatant.id,
        op
    });
}

/**
 * Append one action to the token's tape. No-op out of combat.
 * @param {any} token
 * @param {{id?: string, name: string, activation?: string, item?: any, deployable?: any, icon?: string|null, type?: string, tracker?: {before: any, after: any}|null, move?: boolean, moveKind?: 'move'|'free'|'forced'|'manual', boost?: boolean, changes?: any, created?: {sceneId: string, tokenId: string, name: string}[]}} action
 * @returns {Promise<string|null>} The entry id, shared with the Battle Log event of the same action.
 */
function deployableChipName(deployableActor, name)
{
    const label = stripDeployOwner(deployableActor.name);
    const action = stripDeployOwner(name);
    return action === label ? label : `${label}: ${action}`;
}

export async function recordAction(source, action)
{
    const token = tapeToken(source);
    const combatant = combatantFor(token);
    if (!combatant || !action?.name)
        return null;

    const subject = token !== source ? source?.actor : null;

    const entry = {
        id: action.id ?? foundry.utils.randomID(),
        name: subject ? deployableChipName(subject, action.name) : action.name,
        type: action.type ?? tapeType(action.activation, action.name),
        icon: action.icon
            ?? (subject ? getDeployableIcon({ type: subject.system?.type }) : null)
            ?? tapeIcon(action.item ?? null, { name: action.name, activation: action.activation }, action.deployable ?? null),
        activation: action.activation ?? '',
        round: game.combat.round ?? 1,
        turn: currentTurnKey(),
        at: Date.now()
    };

    if (subject)
        entry.subject = subject.uuid;
    if (subject && source?.document?.id)
        entry.subjectToken = source.document.id;

    if (action.tracker)
        entry.tracker = action.tracker;

    if (action.move)
    {
        entry.move = true;
        entry.moveKind = action.moveKind ?? 'move';
    }

    if (action.boost)
        entry.boost = true;
    if (action.changes)
        entry.changes = action.changes;
    if (action.costSpent)
        entry.costSpent = action.costSpent;
    if (action.created?.length)
        entry.created = action.created;
    await sendTapeOp(combatant, { kind: 'append', entry });
    return entry.id;
}

const _undoBusy = new Set();
const _undoneChips = new Set();

export function wasUndone(id)
{
    return !!id && _undoneChips.has(id);
}

Hooks.on('lancer-automations.movementHistoryCleared', (token) =>
{
    settleMoveChips(token, []).catch(err => console.warn('lancer-automations | settleMoveChips failed', err));
});

export function currentTurnChips(token)
{
    const turn = currentTurnKey();
    return getTape(token).filter(entry => entry.turn === turn);
}

export function moverTurnChips(token)
{
    const owner = tapeToken(token);
    const moverId = owner === token ? null : (token?.document?.id ?? null);
    return currentTurnChips(owner).filter(entry => !entry.move || (entry.subjectToken ?? null) === moverId);
}

function chipMover(token, entry)
{
    return entry.subjectToken ? (canvas.tokens?.get(entry.subjectToken) ?? null) : token;
}

export function ordnanceWindowClosed(token, anchorId = null)
{
    const combatant = combatantFor(token);
    if (!combatant || game.combat?.combatant?.id !== combatant.id)
        return false;

    const chips = currentTurnChips(token);
    const anchor = chips.findIndex(entry => entry.id === anchorId);
    return chips.slice(0, anchor < 0 ? chips.length : anchor).some(entry =>
    {
        const type = tapeType(entry.activation, entry.name);
        return type !== 'protocol' && type !== 'overcharge' && entry.moveKind !== 'forced' && entry.moveKind !== 'manual';
    });
}

export async function settleMoveChips(token, remainingMoves)
{
    const owner = tapeToken(token);
    const emptied = moverTurnChips(token).filter(entry => entry.move && !remainingMoves.some(move => move.chipId === entry.id));

    for (const entry of emptied.reverse())
    {
        const { update } = trackerRefund(owner, entry);
        if (Object.keys(update).length)
            await owner.actor.update(update);
        await removeTapeEntry(owner, entry.id);
    }
}

export async function patchTapeEntry(source, id, data)
{
    const combatant = combatantFor(tapeToken(source));
    if (!combatant || !id)
        return;
    await sendTapeOp(combatant, { kind: 'patch', id, data });
}

export async function noteTriggerResults(source, id, trackerBefore, effects, removed, tokens)
{
    const token = tapeToken(source);
    const after = token?.actor?.system?.action_tracker ?? {};
    const data = {};
    const budget = slotLedger(token?.actor) - trackerBefore.slots;

    if (budget > 0)
        data.grant = { budget };

    const quickOnly = quickOnlyGranted(token?.actor) - trackerBefore.quickOnly;
    if (quickOnly > 0)
        data.grant = { ...(data.grant ?? {}), quickOnly };
    if (!trackerBefore?.reaction && after.reaction)
        data.grant = { ...(data.grant ?? {}), reaction: true };
    if (effects?.length)
        data.effects = effects;
    if (removed?.length)
        data.removed = removed;
    if (tokens?.length)
        data.tokens = tokens;
    if (Object.keys(data).length)
        await patchTapeEntry(token, id, data);
}

async function restoreRemovedTokens(records)
{
    for (const record of records ?? [])
    {
        if (record.weaponUuid)
            await (await fromUuid(record.weaponUuid))?.update({ 'system.disabled': true });

        const scene = game.scenes.get(record.sceneId);
        if (!scene || !record.data)
            continue;
        if (game.user.isGM)
            await scene.createEmbeddedDocuments('Token', [record.data]);
        else
            game.socket.emit(`module.${MODULE_ID}`, { action: 'createTokens', payload: { sceneId: record.sceneId, tokenDataArray: [record.data] } });
    }
}

async function removeCreatedTokens(records)
{
    for (const record of records ?? [])
    {
        const tokenDoc = game.scenes.get(record.sceneId)?.tokens.get(record.tokenId);
        if (!tokenDoc)
            continue;

        if (game.user.isGM)
            await tokenDoc.delete();
        else
            game.socket.emit(`module.${MODULE_ID}`, { action: 'recallDeployable', payload: { sceneId: record.sceneId, tokenId: record.tokenId } });
    }
}

async function restoreRemovedEffects(removed)
{
    for (const record of removed ?? [])
    {
        const parent = record?.parentUuid ? await fromUuid(record.parentUuid) : null;
        if (!parent?.createEmbeddedDocuments || !record.data)
            continue;
        if (game.user.isGM || parent.isOwner)
            await parent.createEmbeddedDocuments('ActiveEffect', [record.data]);
        else
            await socketRequestWithAck('createActorEffects', { uuid: record.parentUuid, effects: [record.data] });
    }
}

function actionBudget(tracker)
{
    return (tracker?.full ? 1 : 0) + (tracker?.quick ? 1 : 0);
}

function trackerSpend(record)
{
    if (!record?.before || !record?.after)
        return null;

    const extras = Object.fromEntries(EXTRA_USED_KEYS.map(key => [key, Math.max(0, (Number(record.after.extras?.[key]) || 0) - (Number(record.before.extras?.[key]) || 0))]));
    return {
        units: Math.max(0, actionBudget(record.before) - actionBudget(record.after) + extras.slots),
        reaction: !!record.before.reaction && !record.after.reaction,
        protocol: !!record.before.protocol && !record.after.protocol,
        move: (Number(record.before.move) || 0) > (Number(record.after.move) || 0),
        extras,
    };
}

function canEditTape(token)
{
    return game.user.isGM || !!token?.actor?.isOwner;
}

function trackerRefund(token, entry)
{
    const spend = trackerSpend(entry.tracker);
    const now = token.actor?.system?.action_tracker ?? {};
    const used = actionExtrasUsed(token.actor);
    const update = {};
    const back = [];
    let usedChanged = false;

    if (spend?.units)
    {
        const settled = settleSlots(token.actor, now, spend.units);

        if (settled.fields.full !== !!now.full || settled.fields.quick !== !!now.quick || settled.used.slots !== used.slots)
        {
            update['system.action_tracker.full'] = settled.fields.full;
            update['system.action_tracker.quick'] = settled.fields.quick;
            used.slots = settled.used.slots;
            usedChanged = true;
            back.push(localize(spend.units >= 2 ? 'LA.tape.back.full' : 'LA.tape.back.quick'));
        }
    }

    if (spend?.reaction && !now.reaction)
    {
        update['system.action_tracker.reaction'] = true;
        back.push(localize('LA.tape.back.reaction'));
    }

    if (spend?.extras?.reaction)
    {
        used.reaction = Math.max(0, used.reaction - spend.extras.reaction);
        usedChanged = true;
        const label = localize('LA.tape.back.reaction');
        if (!back.includes(label))
            back.push(label);
    }

    if (spend?.extras?.quickOnly)
    {
        used.quickOnly = Math.max(0, used.quickOnly - spend.extras.quickOnly);
        usedChanged = true;
        back.push(localize('LA.tape.back.quick'));
    }

    if (spend?.move && !(Number(now.move) > 0))
        update['system.action_tracker.move'] = Number(entry.tracker.before.move) || 0;
    if (usedChanged)
        Object.assign(update, extrasUsedUpdate(used));

    const otherSpend = getTape(token).some(other =>
    {
        if (other.id === entry.id || other.turn !== entry.turn)
            return false;

        const spent = trackerSpend(other.tracker);
        return !!spent && (spent.units > 0 || spent.move || spent.extras.quickOnly > 0);
    });

    const freedProtocol = !!spend && (spend.protocol || spend.units > 0 || spend.move || spend.extras.quickOnly > 0);

    if (freedProtocol && !now.protocol && !otherSpend)
    {
        update['system.action_tracker.protocol'] = true;
        back.push(localize('LA.tape.back.protocol'));
    }

    return { update, back, used };
}

function planUndo(token, entry)
{
    if (entry.type === 'move' && !entry.move && !entry.boost)
        return { reason: 'LA.tape.undoNever' };
    if (entry.turn !== currentTurnKey())
        return { reason: 'LA.tape.undoEarlierTurn' };

    if (entry.move)
    {
        const mover = chipMover(token, entry);
        const lastMovementId = mover?.document?._source?._movementHistory?.at(-1)?.movementId ?? null;
        if (!lastMovementId)
            return { reason: 'LA.tape.undoNoMovement' };

        const lastMove = getMoveDataList(mover).find(move => move.movementId === lastMovementId);
        if (lastMove?.chipId !== entry.id)
            return { reason: 'LA.tape.undoLaterMove' };
        return { kind: 'move', label: localize('LA.tape.undoMove') };
    }

    if (entry.boost && boostBandUsed(token, entry.id))
        return { reason: 'LA.tape.undoBoostUsed' };
    if (!entry.boost && boostExtraUsed(token, entry.id))
        return { reason: 'LA.tape.undoBoostUsed' };

    const { update, back, used } = trackerRefund(token, entry);
    const now = token.actor?.system?.action_tracker ?? {};

    if (entry.grant?.budget)
    {
        const withdrawn = withdrawSlots(token.actor, {
            full: update['system.action_tracker.full'] ?? now.full,
            quick: update['system.action_tracker.quick'] ?? now.quick
        }, used, entry.grant.budget);

        if (!withdrawn)
            return { reason: 'LA.tape.undoGrantUsed' };
        Object.assign(update, withdrawn);
    }

    if (entry.grant?.quickOnly)
    {
        const withdrawn = withdrawQuickOnly(token.actor, used, entry.grant.quickOnly);
        if (!withdrawn)
            return { reason: 'LA.tape.undoGrantUsed' };
        Object.assign(update, withdrawn);
    }

    if (entry.grant?.reaction && now.reaction)
        update['system.action_tracker.reaction'] = false;

    if ((entry.tokens ?? []).some(record => record.weaponUuid && fromUuidSync(record.weaponUuid)?.system?.disabled === true))
        return { reason: 'LA.tape.undoThrownAgain' };
    back.push(...(entry.tokens ?? []).map(record => record.name).filter(Boolean));

    const removed =[...(entry.changes?.removedEffects ?? []), ...(entry.removed ?? [])];
    const subject = entry.subject ? fromUuidSync(entry.subject) : null;
    const changesActor = entry.subject ? subject : token.actor;
    const restore = planChangesUndo(changesActor ?? token.actor, changesActor ? entry.changes : null, entry.effects, removed);

    if (restore.reason)
        return { reason: restore.reason };

    const cost = entry.costSpent;
    const stress = token.actor?.system?.stress?.value;

    if (cost?.heat > 0 && typeof cost.stressBefore === 'number' && typeof stress === 'number' && stress < cost.stressBefore)
        return { reason: 'LA.tape.undoOverheated' };

    const plan = /** @type {any} */ ({ kind: 'action', update, items: restore.items, removed });

    if (entry.subject && subject)
        plan.subjectUpdate = { actor: subject, update: restore.actorUpdate };
    else
        Object.assign(update, restore.actorUpdate);

    back.push(...restore.back.map(part => localize(part)));
    if (cost?.heat > 0 && !restore.back.includes('LA.tape.back.heat'))
        back.push(localize('LA.tape.back.heat'));
    if (cost?.use && !restore.back.includes('LA.tape.back.uses'))
        back.push(localize('LA.tape.back.uses'));

    const listFormat = new Intl.ListFormat(game.i18n.lang, { type: 'conjunction' });
    const createdNames = (entry.created ?? []).map(record => record.name).filter(Boolean);
    const removedNames = createdNames.length ? listFormat.format(createdNames) : null;

    if (!back.length)
        return { ...plan, label: removedNames ? localizeFormat('LA.tape.undoRemovesOnly', { removed: removedNames }) : localize('LA.tape.undoPlain') };

    const what = listFormat.format(back);
    return { ...plan, label: removedNames ? localizeFormat('LA.tape.undoRemoves', { what, removed: removedNames }) : localizeFormat('LA.tape.undo', { what }) };
}

export async function undoTapeEntry(token, id)
{
    const busyKey = token?.document?.id ?? token?.id;
    if (!busyKey || _undoBusy.has(busyKey))
        return false;
    _undoBusy.add(busyKey);

    try
    {
        return await undoNow(token, id);
    }
    finally
    {
        _undoBusy.delete(busyKey);
    }
}

async function undoNow(token, id)
{
    const entry = getTape(token).find(candidate => candidate.id === id);
    if (!entry || !canEditTape(token))
        return false;

    const plan = /** @type {any} */ (planUndo(token, entry));
    if (!plan || plan.reason)
        return false;

    if (plan.kind === 'move')
    {
        await game.modules.get(MODULE_ID)?.api?.revertMovement?.(chipMover(token, entry));
        return true;
    }

    const update = { ...plan.update };

    if (!entry.boost)
        await removeBoostExtraByTape(token, id);
    if (entry.boost)
    {
        await removeBoostCast(token, id);
        const moveSpent = currentTurnChips(token).some(other => other.id !== id && trackerSpend(other.tracker)?.move);
        update['system.action_tracker.move'] = moveSpent ? 0 : (token.actor?.system?.speed ?? 0);
    }

    if (Object.keys(update).length)
        await token.actor.update(update, { laActionExtras: true });
    if (plan.subjectUpdate && Object.keys(plan.subjectUpdate.update).length)
        await plan.subjectUpdate.actor.update(plan.subjectUpdate.update);
    for (const { item, update: itemUpdate } of plan.items ?? [])
        await item.update(itemUpdate);
    await removeAppliedEffects(entry.effects);
    await restoreRemovedEffects(plan.removed);
    await restoreRemovedTokens(entry.tokens);
    await removeCreatedTokens(entry.created);

    if (entry.costSpent)
    {
        const { refundCostOption } = await import('../combat/action-costs.js');
        await refundCostOption(token.actor, entry.costSpent);
    }

    _undoneChips.add(id);
    await removeTapeEntry(token, id);
    Hooks.callAll('lancer-automations.battelog.actionUndo', { token, tapeId: id });
    return true;
}

export async function revertLastAction(token)
{
    if (!canEditTape(token))
    {
        ui.notifications.warn(localizeFormat('LA.notify.cannotRevertNotOwner', { name: token?.name ?? '?' }));
        return false;
    }

    const entry = currentTurnChips(token).at(-1);

    if (!entry)
    {
        ui.notifications.info(localizeFormat('LA.notify.nothingToRevert', { name: token.name }));
        return false;
    }

    const plan = planUndo(token, entry);

    if (plan.reason)
    {
        ui.notifications.warn(localizeFormat('LA.notify.revertBlocked', { name: entry.name, reason: localize(plan.reason) }));
        return false;
    }

    return undoTapeEntry(token, entry.id);
}

function tapeMenuItems(token, id)
{
    const entry = getTape(token).find(candidate => candidate.id === id);
    if (!entry)
        return [];

    const items = [];
    const plan = planUndo(token, entry);

    if (!plan.reason)
        items.push({ name: plan.label, icon: '<i class="fas fa-rotate-left"></i>', callback: () => undoTapeEntry(token, id) });
    else if (plan.reason !== 'LA.tape.undoNever')
        items.push({ name: localizeFormat('LA.tape.undoBlocked', { reason: localize(plan.reason) }), icon: '<i class="fas fa-ban"></i>', classes: 'la-tape-menu-off', callback: () => null });
    items.push({ name: localize('LA.tape.remove'), icon: '<i class="fas fa-trash"></i>', callback: () => removeTapeEntry(token, id) });
    return items;
}

function chipInk(entry)
{
    if (entry.move && entry.moveKind === 'free')
        return getModuleSetting('speedProvider.colorFreeMovement', '#ffffff') || '#ffffff';
    if (entry.move && entry.moveKind === 'forced')
        return getModuleSetting('speedProvider.colorForceMovement', '#8B5CF6') || '#8B5CF6';
    if (trackerSpend(entry.tracker)?.extras.quickOnly)
        return TAPE_COLORS.overcharge;
    return TAPE_COLORS[entry.type] ?? TAPE_COLORS.other;
}

const _viewRound = new Map();

/**
 * Round the tape is currently showing for a token. Follows the live round until the user pages away,
 * and snaps back as soon as the combat moves on.
 * @param {string} tokenId
 * @param {number} current
 * @returns {number}
 */
function viewRoundFor(tokenId, current)
{
    const stored = _viewRound.get(tokenId);

    if (!stored || stored.current !== current)
    {
        _viewRound.set(tokenId, { current, view: current });
        return current;
    }

    return stored.view;
}

/**
 * Glyph markup for a tape entry. Icon paths become tinted masks, font classes stay font classes.
 * @param {any} entry
 * @returns {string}
 */
function tapeGlyph(entry)
{
    const icon = entry?.icon;
    if (!icon)
        return '';
    if (String(icon).endsWith('.svg') || /\.(png|webp|jpe?g)$/i.test(String(icon)))
        return `<span class="la-tape-ico" style="mask-image:url('${icon}');-webkit-mask-image:url('${icon}');"></span>`;
    return `<i class="${icon} la-tape-ico-font"></i>`;
}

/**
 * The tape element for a token, or null when there is nothing to show.
 * @param {any} token
 * @returns {JQuery|null}
 */
export function buildActionTape(source)
{
    const token = tapeToken(source);
    if (!token || !game.combat?.active || !combatantFor(token))
        return null;

    const current = game.combat.round ?? 1;
    const tokenId = token.document?.id ?? token.id;
    const view = viewRoundFor(tokenId, current);
    const entries = getTape(token).filter(entry => entry.round === view);
    const firstRound = Math.min(1, ...tapeRounds(token));

    const bar = $(htmlToElement(`<div id="la-action-tape" class="la-action-tape${view === current ? '' : ' la-tape-past'}"></div>`));
    const back = $(htmlToElement(`<button type="button" class="la-tape-nav" aria-label="${localize('LA.tape.previousTurn')}">◀</button>`));
    const forward = $(htmlToElement(`<button type="button" class="la-tape-nav" aria-label="${localize('LA.tape.nextTurn')}">▶</button>`));
    back.prop('disabled', view <= firstRound);
    forward.prop('disabled', view >= current);

    const page = (delta) =>
    {
        const next = Math.min(current, Math.max(firstRound, view + delta));
        _viewRound.set(tokenId, { current, view: next });
        const fresh = buildActionTape(token);
        if (fresh)
            bar.replaceWith(fresh);
    };

    back.on('click', (event) =>
    {
        event.stopPropagation(); page(-1);
    });
    forward.on('click', (event) =>
    {
        event.stopPropagation(); page(1);
    });

    bar.append(back);
    bar.append(htmlToElement(`<span class="la-tape-round">R${view}</span>`));

    const strip = $(htmlToElement(`<div class="la-tape-strip"></div>`));
    if (!entries.length)
        strip.append(htmlToElement(`<span class="la-tape-empty">${localize('LA.tape.noActions')}</span>`));

    const editable = canEditTape(token);
    const turn = currentTurnKey();

    for (const entry of entries)
    {
        const ink = chipInk(entry);
        const moved = entry.move && entry.turn === turn ? getChipMoved(chipMover(token, entry) ?? token, entry.id) : null;

        const chip = $(htmlToElement(renderLATemplateSync('tah/tape-chip.html', { id: entry.id, ink, name: entry.name, glyph: tapeGlyph(entry), hasMove: moved !== null, moved })));

        if (!editable)
        {
            chip.on('contextmenu', (event) =>
            {
                event.preventDefault();
                event.stopPropagation();
            });
        }

        strip.append(chip);
    }

    bar.append(strip);
    bar.append(forward);

    if (editable)
    {
        const MenuClass = /** @type {any} */ (foundry.applications.ux.ContextMenu).implementation;

        const menu = new MenuClass(bar[0], '.la-tape-chip', [], {
            jQuery: false,
            fixed: true,
            onOpen: (target) =>
            {
                menu.menuItems = tapeMenuItems(token, target.dataset.entryId);
            },
        });
    }

    setTimeout(() =>
    {
        const node = strip[0];
        if (node)
            node.scrollLeft = node.scrollWidth;
    }, 0);

    return bar;
}

/**
 * Drop one entry from the token's tape.
 * @param {any} token
 * @param {string} id
 * @returns {Promise<any|null>} The removed entry, or null when it was already gone.
 */
export async function removeTapeEntry(token, id)
{
    const combatant = combatantFor(token);
    if (!combatant)
        return null;

    const removed = getLAFlag(combatant, TAPE_FLAG, []).find(entry => entry.id === id) ?? null;
    if (!removed)
        return null;
    await sendTapeOp(combatant, { kind: 'remove', id });
    return removed;
}
