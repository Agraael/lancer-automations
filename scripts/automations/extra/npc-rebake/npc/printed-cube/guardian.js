import { api } from '../../../../api.js';

/** @type {AutomationGroup} */
const barricadeCubeGuardianAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.setup(),
        onInit: async function (token, item, api)
        {
            await api.ensureLinkedEffect({
                items: [item],
                effectNames: [{
                    name: "Guardian",
                    isCustom: true,
                    icon: "modules/lancer-automations/icons/guarded-tower.svg",
                    description: "All characters can use you as hard cover."
                }],
                note: item.name,
                duration: { label: 'permanent' }
            });
        }
    }]
};

export const items = {
    "npc-rebake-npcf_guardian_barricade_cube": barricadeCubeGuardianAutomation,
};
