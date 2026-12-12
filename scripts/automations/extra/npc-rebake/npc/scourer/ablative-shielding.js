import { api } from '../../../../api.js';

const ablativeShieldingAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.setup(),
        onInit: async function (token, item, api)
        {
            await api.ensureLinkedBonus({
                items: [item],
                bonusData: {
                    id: `ablative_shielding_${item.id}`,
                    name: "Ablative Shielding",
                    type: "resistance",
                    damageTypes: ["Energy"]
                },
                addOptions: { duration: 'constant' }
            });
        }
    }]
};

export const items = {
    "npc-rebake_npcf_ablative_shielding_scourer": ablativeShieldingAutomation,
};
