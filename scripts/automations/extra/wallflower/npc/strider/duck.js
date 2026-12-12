import { api } from '../../../../api.js';

export const items = {
    "nrfaw-npc_npcf_marksman_kit_duck_strider": {
        itemType: "npc_feature",
        reactions: [{
            triggers: ["onHit"],
            triggerSelf: false,
            triggerOther: true,
            outOfCombat: true,
            autoActivate: true,
            checkReaction: true,
            checkUsage: true,
            actionType: "Reaction",
            ...api.presets.codeInstead(),
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                return triggerData.distanceToTrigger > 8 && triggerData.isTarget && triggerData.isRangedAttack();
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await api.startChoiceCard({
                    title: "DUCK STRIDER",
                    description: `${triggerData.triggeringToken?.name ?? "An attacker"} hit you from long range! Duck to evade?`,
                    owner: reactorToken,
                    item: item,
                    icon: api.getActivationIcon("reaction"),
                    relatedToken: reactorToken,
                    originToken: triggerData.triggeringToken,
                    choices: [
                        { text: "Duck!",
                            icon: api.getActivationIcon("reaction"),
                            callback: async () =>
                            {
                                const data = triggerData.actionData.flowState.data;
                                const index = (data.hit_results ?? []).findIndex(result => result.target?.id === reactorToken.id);

                                if (index >= 0)
                                {
                                    for (const result of [data.hit_results[index], data.attack_results?.[index]])
                                    {
                                        if (!result)
                                            continue;
                                        result.hit = false;
                                        result.crit = false;
                                    }

                                    await api.applyEffectsToTokens({
                                        tokens: [reactorToken],
                                        effectNames: ["resistance_all"],
                                        duration: { label: 'anyTurnEnd', turns: 1, rounds: 0 }
                                    });
                                }

                                await triggerData.startRelatedFlow();
                            } },
                        { text: "Ignore", icon: "fas fa-times", value: "ignore" },
                    ],
                });
            },
        }]
    },
};
