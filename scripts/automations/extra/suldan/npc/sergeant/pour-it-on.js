import { api } from '../../../../api.js';

export const items = {
    "npc_sergeant_PourItOn": {
        itemType: "npc_feature",
        reactions: [{
            onInit: async function (token, item, api)
            {
                await api.addItemFlags(item, { hudRange: 'sensors' });
            },
            ...api.presets.ownActivation(),
            actionType: "Quick Action",
            frequency: "Unlimited",
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const targets = await api.chooseToken(reactorToken, {
                    range: 'sensors',
                    count: 1,
                    disposition: 'friendly',
                    title: "POUR IT ON",
                    description: "Select an ally within Sensors. Their next ranged or melee attack deals +1d6 bonus damage on hit.",
                    icon: "fas fa-fire"
                });

                const target = targets?.[0];
                if (!target)
                    return;

                await api.addGlobalBonus(target.actor, {
                    name: "Pour It On",
                    type: "damage",
                    damage: [{ val: "1d6", type: "Variable" }],
                    rollTypes: ["melee", "ranged"],
                    uses: 1
                }, {
                    origin: reactorToken,
                    consumption: {
                        trigger: ["onDamage", "onMiss"],
                        role: "source",
                        evaluate: "return triggerType !== 'onMiss' || !(triggerData.flowState?.data?.hit_results ?? []).some(result => result.hit || result.crit);"
                    }
                });
            }
        }]
    },
};
