import { api } from '../../../../api.js';

/** @type {AutomationGroup} */
const reboundAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.reaction(["onPreDamage"]),
        checkUsage: true,
        evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            if (!triggerData.isTarget)
                return false;
            if (triggerData.flowState?.data?.invade)
                return false;
            return triggerData.isRangedAttack();
        },
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const attacker = triggerData.triggeringToken;

            const ask = await triggerData.askToActivate({
                title: "REBOUND",
                description: `Use <b>Rebound</b> against <b>${attacker?.name ?? 'the attacker'}</b>'s attack?`
            });

            if (!ask.confirmed)
                return;

            const owner = api.asOwner(reactorToken, {
                title: "REBOUND",
                description: `Waiting for <b>${reactorToken.name}</b> to roll…`,
                item,
                relatedToken: attacker
            });

            const result = await owner.rollCard({
                title: "REBOUND",
                roll: "1d6",
                originToken: reactorToken,
                relatedToken: attacker,
                item
            });

            if (!result)
                return;

            if (result.total >= 4)
            {
                await api.injectBonusToFlowState(triggerData.flowState, {
                    name: "Rebound",
                    type: "target_modifier",
                    subtype: "half_damage",
                    applyTo: [reactorToken.id]
                });

                const weapon = triggerData.weapon;
                if (weapon && attacker)
                    api.afterFlow(triggerData, () => api.attackRollWith(weapon, [attacker], { fxSourceToken: reactorToken }));
            }
            else
            {
                api.afterFlow(triggerData, async () =>
                {
                    const boost = await api.askCard({
                        title: "REBOUND",
                        description: `Boost towards <b>${attacker?.name ?? 'the attacker'}</b>?`,
                        yesText: "Boost",
                        yesIcon: "fas fa-forward",
                        item,
                        originToken: reactorToken,
                        relatedToken: attacker,
                        owner: reactorToken
                    });

                    if (!boost.confirmed)
                        return;
                    await api.asOwner(reactorToken).boostMove(reactorToken, {
                        title: "REBOUND",
                        description: "Boost towards the attacker."
                    });
                });
            }
        }
    }]
};

export const items = {
    "npc-rebake_npcf_rebound_ronin": reboundAutomation,
};
