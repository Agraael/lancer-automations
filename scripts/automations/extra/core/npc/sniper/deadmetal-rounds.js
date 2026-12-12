import { api } from '../../../../api.js';

export const items = {
    "npcf_deadmetal_rounds_sniper": {
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.ownActivation(),
            actionType: "Quick Action",
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const rifle = api.findItemByLid(reactorToken.actor, "npcf_anti_materiel_rifle_sniper");

                if (rifle?.system?.loaded === false)
                    await api.setItemResource(rifle, true);
                await api.addGlobalBonus(reactorToken.actor, {
                    id: `deadmetal-rounds-${reactorToken.id}`,
                    name: "Deadmetal Rounds",
                    type: "range",
                    rangeType: "Line",
                    rangeMode: "change",
                    val: 20,
                    itemLids: ["npcf_anti_materiel_rifle_sniper"]
                }, {
                    duration: "indefinite",
                    consumption: {
                        trigger: "onAttack",
                        itemLid: "npcf_anti_materiel_rifle_sniper"
                    }
                });
            }
        }]
    },
};
