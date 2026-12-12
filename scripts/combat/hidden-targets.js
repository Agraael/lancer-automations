import { isHostile } from './overwatch.js';
import { getTargetModifierBonuses, getFlowTags } from '../bonuses/genericBonuses.js';
import { isAoeDamage } from '../tools/weapon-bonus-utils.js';
import { localize } from '../tools/string-utils.js';

export const HIDDEN_FILL = 0xffaa00;

export function isAreaAttack(state)
{
    return !!state && isAoeDamage(state);
}

export function attackFlowType(state)
{
    return state?.name === 'TechAttackFlow' || state?.data?.acc_diff?.weapon?.tech ? 'tech_attack' : 'attack';
}

export function hiddenFromActor(actorToken, target, { state = null, flowType = null } = {})
{
    if (!actorToken || !target?.actor || target.id === actorToken.id)
        return false;
    if (!target.actor.statuses?.has('hidden') || !isHostile(actorToken, target))
        return false;

    const tags = state && flowType ? [...getFlowTags(flowType, state)] : ['all'];
    return getTargetModifierBonuses(actorToken.actor, 'no_hidden', { ownerToken: actorToken, otherToken: target, state, tags }).length === 0;
}

export function hiddenMapLabel(chanceFor, actorToken, { state = null, attack = false } = {})
{
    return (token) =>
    {
        const hidden = hiddenFromActor(actorToken, token, { state, flowType: attack ? attackFlowType(state) : null }) && !isAreaAttack(state);
        return hidden ? { label: localize('LA.hide.mapLabel'), fill: HIDDEN_FILL } : (chanceFor?.(token) ?? null);
    };
}
