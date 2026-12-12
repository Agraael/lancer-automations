import { api } from '../../../../api.js';

/** @type {AutomationGroup} */
const collapsePlatingAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.setup(),
        onInit: async function (token, item, api)
        {
            await api.ensureLinkedBonus({
                items: [item],
                bonusData: {
                    id: `collapse_plating_${item.id}`,
                    name: "Collapse Plating",
                    type: "resistance",
                    damageTypes: ["Kinetic"]
                },
                addOptions: { duration: 'constant' }
            });
        }
    }]
};

export const items = {
    "ubrg_npcf_collapse_plating_miner": collapsePlatingAutomation,
};
