import { api } from '../../../../api.js';

const harpyTurbojetsAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.setup(),
        outOfCombat: true,
        onInit: async function (token, item, api)
        {
            await api.ensureLinkedBonus({
                items: [item],
                bonusData: {
                    id: `harpy_turbojets_${item.id}`,
                    name: item.name,
                    type: "movement_extra",
                    subtype: "boost",
                    val: "speed",
                    defaultOff: true,
                    boostItem: item.system.lid
                },
                addOptions: { duration: 'constant' }
            });
        }
    }]
};

export const items = {
    "ubrg_npcf_harpy_turbojets_stormwing": harpyTurbojetsAutomation,
};
