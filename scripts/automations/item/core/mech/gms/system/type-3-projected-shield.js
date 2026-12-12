import { api } from '../../../../../api.js';

function shieldedPair(triggerData, reactorToken, item)
{
    const bonusId = `projected_shield_${item.id}`;
    const bonus = api.getGlobalBonuses(reactorToken.actor).find(entry => entry.id === bonusId);
    const nomineeId = bonus?.applyTo?.[0];
    const attacker = triggerData.triggeringToken;

    if (!nomineeId || !attacker || !api.isBonusUsedInFlow(triggerData.flowState, bonusId))
        return null;

    const targetIds = new Set((triggerData.targets ?? []).map(target => target?.id));
    if (attacker.id === reactorToken.id && targetIds.has(nomineeId))
        return { attacker, defender: canvas.tokens.get(nomineeId) };
    if (attacker.id === nomineeId && targetIds.has(reactorToken.id))
        return { attacker, defender: reactorToken };
    return null;
}

export const items = {
    "ms_type_3_projected_shield": {
        itemType: "mech_system",
        reactions: [{
            ...api.presets.ownActivation(),
            reactionPath: "actions[0]",
            outOfCombat: false,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const [nominee] = (await api.chooseToken(reactorToken, {
                    count: 1,
                    includeSelf: false,
                    soft: false,
                    filter: target => target.actor?.type !== 'deployable' && api.hasLineOfSight(reactorToken, target),
                    filterWarning: "Needs a character in line of sight",
                    title: "PROJECT SHIELD",
                    description: "Nominate a character in line of sight. Ranged and melee attacks between you gain +2 Difficulty until the start of your next turn."
                })) ?? [];

                if (!nominee)
                    return;

                await api.addGlobalBonus(reactorToken.actor, {
                    id: `projected_shield_${item.id}`,
                    name: "Project Shield",
                    type: "difficulty",
                    val: 2,
                    rollTypes: ["melee", "ranged", "nexus"],
                    applyTo: [nominee.id],
                    applyToTargetter: "both"
                }, { duration: 'start', durationTurns: 0, origin: reactorToken, refresh: true });
                await api.actionFX.playBarrierFX(reactorToken, nominee);
            }
        }, {
            ...api.presets.selfTrigger(["onAttack"]),
            triggerOther: true,
            outOfCombat: false,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                return !!shieldedPair(triggerData, reactorToken, item);
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const pair = shieldedPair(triggerData, reactorToken, item);
                if (pair?.defender)
                    await api.actionFX.playBarrierFX(pair.attacker, pair.defender);
            }
        }]
    },
};
