import { api } from '../../../../api.js';

/** @type {AutomationGroup} */
const squadUndersizeAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.setup(),
        onInit: async function (token, item, api)
        {
            await api.ensureLinkedBonus({
                items: [item],
                bonusData: {
                    id: `squad_undersize_${item.id}`,
                    name: "Undersize",
                    type: "multi",
                    bonuses: [
                        { type: "target_modifier", subtype: "no_cover", applyToTargetter: true },
                        { type: "target_modifier", subtype: "soft_cover", applyToTargetter: true }
                    ]
                },
                addOptions: { duration: 'constant' }
            });
        }
    }]
};

export const items = {
    "npcf_undersize_squad": squadUndersizeAutomation,
};
