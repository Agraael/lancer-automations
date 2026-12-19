import { api } from '../../../../../api.js';

export const items = {
    "cb_universal_compatibility": {
        itemType: "core_bonus",
        reactions: [{
            ...api.presets.selfTrigger(["onActivation"]),
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                return triggerData.flowState?.name === 'CoreActiveFlow';
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await api.startChoiceCard({
                    title: "UNIVERSAL COMPATIBILITY",
                    description: "Free action: restore all HP, cool all Heat, and roll 1d20. On a 20, regain 1 CP.",
                    item,
                    owner: reactorToken,
                    choices: [{
                        text: "Use",
                        icon: "fas fa-plug",
                        callback: async () =>
                        {
                            await api.executeSimpleActivation(reactorToken.actor, {
                                title: item.name,
                                action: { name: item.name, activation: "Free" },
                                detail: item.system?.effect ?? ""
                            }, { sourceTokenId: reactorToken.id });

                            await api.updateTokenSystem(reactorToken, {
                                'system.hp.value': reactorToken.actor.system.hp.max,
                                'system.heat.value': 0
                            });

                            const roll = await new Roll("1d20").evaluate();
                            await roll.toMessage({ speaker: ChatMessage.getSpeaker({ token: reactorToken.document }), flavor: item.name });

                            if (roll.total === 20)
                                await api.updateTokenSystem(reactorToken, { 'system.core_energy': 1 });
                        }
                    }, {
                        text: "Skip",
                        icon: "fas fa-times"
                    }]
                });
            }
        }]
    },
};
