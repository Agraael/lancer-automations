import { getActionCostBonuses, bonusUsageState, isBonusApplicable, bonusFrequencyFree, burnBonusFrequency, consumeBonusUse, refundBonusUse, bonusRestorePoint, restoreBonus, setBonusFrequencyUsed, WEAPON_FILTER_FIELDS } from '../bonuses/genericBonuses.js';
import { getHeatMitigation } from '../activations/flow-wraps.js';
import { SNAPSHOT_FLOWS, sameActionName } from '../tah/tape-changes.js';
import { activationSpendKinds } from '../tools/action-economy.js';
import { spawnConsumeFeedback } from '../tah/consume-feedback.js';
import { MODULE_ID } from '../tools/constants.js';

export const COST_ACTIVATIONS = ['Free', 'Protocol', 'Quick', 'Full', 'Reaction'];
let _bonusMemo = null;

function costBonuses(actor)
{
    if (_bonusMemo?.actor !== actor)
    {
        _bonusMemo = { actor, list: getActionCostBonuses(actor) };
        queueMicrotask(() =>
        {
            _bonusMemo = null;
        });
    }
    return _bonusMemo.list;
}

function withoutWeaponFilters(bonus)
{
    const copy = { ...bonus };
    for (const field of WEAPON_FILTER_FIELDS)
        delete copy[field];
    return copy;
}

function costOptionOf(bonus, actor)
{
    const state = { actor, data: {} };
    const usage = bonusUsageState(bonus, state);
    return {
        id: bonus.id,
        bonus,
        actor,
        action: bonus.actionKind ? `Any ${bonus.actionKind}` : bonus.action,
        cost: bonus.cost,
        mode: bonus.mode === 'replace' ? 'replace' : 'add',
        heat: bonus.heat ? String(bonus.heat) : '',
        source: bonus.name ?? '',
        ready: isBonusApplicable(withoutWeaponFilters(bonus), new Set(), state, { ignoreFrequency: true }),
        available: bonusFrequencyFree(bonus, state) && usage.usesLeft !== 0,
        usage,
    };
}

const spends = kind => activation => activationSpendKinds(activation).includes(kind);
const KIND_MATCH = {
    'Quick': spends('quick'),
    'Full': spends('full'),
    'Quick Tech': activation => ['Quick Tech', 'Invade'].includes(activation),
    'Full Tech': activation => activation === 'Full Tech',
    'Protocol': spends('protocol'),
    'Reaction': spends('reaction'),
};

function coversAction(bonus, actionName, activation)
{
    if (bonus.actionKind)
        return !!KIND_MATCH[bonus.actionKind]?.(activation ?? '') && bonus.cost !== activation;
    return sameActionName(bonus.action, actionName);
}

export function getActionCostOptions(actorOrToken, actionName, activation = null)
{
    const actor = actorOrToken?.actor ?? actorOrToken;
    if (!actor || !actionName)
        return [];
    return costBonuses(actor)
        .filter(bonus => COST_ACTIVATIONS.includes(bonus.cost) && coversAction(bonus, actionName, activation))
        .map(bonus => costOptionOf(bonus, actor))
        .filter(option => option.ready);
}

export function getCostOptionsByCost(actorOrToken, cost)
{
    const actor = actorOrToken?.actor ?? actorOrToken;
    if (!actor)
        return [];
    return costBonuses(actor)
        .filter(bonus => bonus.cost === cost && bonus.action && !bonus.actionKind)
        .map(bonus => costOptionOf(bonus, actor))
        .filter(option => option.ready && option.available);
}

export function costOptionCoversWeapon(option, actor, weapon)
{
    return !option?.bonus || isBonusApplicable(option.bonus, new Set(), { actor, item: weapon, data: {} }, { ignoreFrequency: true });
}

async function applyCostHeat(actor, formula, source)
{
    if (!(actor?.is_mech?.() || actor?.is_npc?.()))
        return 0;

    const { immune, multiplier } = getHeatMitigation(actor);
    if (immune)
        return 0;

    const roll = await new Roll(String(formula)).evaluate();
    if (roll.dice.length)
        await roll.toMessage(/** @type {any} */ ({ speaker: ChatMessage.getSpeaker({ actor }), flavor: `${source}: Heat` }));

    const heat = Math.ceil(roll.total * multiplier);
    if (heat > 0)
        await actor.update({ 'system.heat.value': (actor.system.heat?.value ?? 0) + heat });
    return Math.max(0, heat);
}

const FREQ_FEEDBACK = { turn: 'perTurn', round: 'perRound', combat: 'perScene', mission: 'perMission' };

function sendCostFeedback(actor, before, after, { linked = false } = {})
{
    const changes = [];
    if (before.frequency && !linked && before.used !== after.used)
        changes.push({ type: FREQ_FEEDBACK[before.frequency], pre: before.used, post: after.used });
    if (before.usesLeft !== null && before.usesLeft !== after.usesLeft)
        changes.push({ type: 'uses', pre: before.usesLeft, post: after.usesLeft ?? 0 });

    for (const change of changes)
    {
        spawnConsumeFeedback(actor, change.type, change.pre, change.post);
        game.socket.emit(`module.${MODULE_ID}`, { action: 'costOptionFeedback', payload: { actorUuid: actor.uuid, ...change } });
    }
}

export async function spendCostOption(actorOrToken, option)
{
    const actor = actorOrToken?.actor ?? actorOrToken;
    const bonus = getActionCostBonuses(actor).find(entry => entry.id === option?.id);
    if (!bonus)
        return null;

    const before = bonusUsageState(bonus, { actor });
    const spent = { id: bonus.id, actorUuid: actor.uuid };

    if (bonus.frequency)
        spent.frequency = !!(await burnBonusFrequency(bonus, { actor }));

    if (typeof bonus.uses === 'number')
    {
        const restore = bonusRestorePoint(actor, bonus.id);
        spent.use = !!(await consumeBonusUse(actor, bonus));
        if (spent.use && restore && !getActionCostBonuses(actor).some(entry => entry.id === bonus.id))
            spent.restore = restore;
    }

    const after = bonusUsageState(bonus, { actor });
    sendCostFeedback(actor, before, { ...after, usesLeft: before.usesLeft === null ? null : Math.max(0, before.usesLeft - 1) }, { linked: !!bonus.linkedCounter });

    if (bonus.heat)
    {
        spent.stressBefore = actor.system?.stress?.value ?? null;
        spent.heat = await applyCostHeat(actor, bonus.heat, bonus.name ?? bonus.action);
    }

    return spent;
}

export async function refundCostOption(actorOrToken, spent)
{
    const actor = (spent?.actorUuid ? fromUuidSync(spent.actorUuid) : null) ?? actorOrToken?.actor ?? actorOrToken;
    if (!actor || !spent?.id)
        return;

    if (spent.restore)
        await restoreBonus(actor, spent.restore);
    else if (spent.use)
        await refundBonusUse(actor, spent.id);
    if (spent.frequency)
        await setCostOptionUsed(actor, { id: spent.id }, false);
    if (spent.heat > 0)
        await actor.update({ 'system.heat.value': Math.max(0, (Number(actor.system?.heat?.value) || 0) - spent.heat) });
}

async function recordCostSpent(flow, spent)
{
    const tapeId = flow?.state?.la_extraData?.tapeId;
    if (!spent || !tapeId)
        return;

    const { patchTapeEntry } = await import('../tah/action-tape.js');
    await patchTapeEntry(flow.state.actor, tapeId, { costSpent: spent });
}

export async function setCostOptionUsed(actorOrToken, option, used)
{
    const actor = actorOrToken?.actor ?? actorOrToken;
    const bonus = getActionCostBonuses(actor).find(entry => entry.id === option?.id);
    if (!bonus?.frequency)
        return;

    const before = bonusUsageState(bonus, { actor });
    await setBonusFrequencyUsed(bonus, { actor }, used);
    sendCostFeedback(actor, before, bonusUsageState(bonus, { actor }), { linked: !!bonus.linkedCounter });
}

export function initActionCosts()
{
    for (const name of SNAPSHOT_FLOWS)
    {
        Hooks.on(`lancer.postFlow.${name}`, (flow, success) =>
        {
            const option = flow?.state?.la_extraData?.costOption;
            if (success && option && flow.state.actor)
            {
                spendCostOption(flow.state.actor, option)
                    .then(spent => recordCostSpent(flow, spent))
                    .catch(error => console.error('lancer-automations | Action Cost spend failed', error));
            }
        });
    }
}
