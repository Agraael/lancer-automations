import { api } from '../../../../api.js';

/** @type {AutomationGroup} */
const witchBlurAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.setup(),
        onInit: async function (token, item, api)
        {
            await api.ensureLinkedBonus({
                items: [item],
                bonusData: {
                    id: `witch_blur_${item.id}`,
                    name: "Blur",
                    type: "target_modifier",
                    subtype: "invisible",
                    applyToTargetter: true,
                    applyToCondition: (target, state) =>
                        !!api?.inDangerZone(state?.actor)
                },
                addOptions: { duration: 'constant' }
            });
        }
    }]
};

export const items = {
    "npc-rebake_npcf_blur_witch": witchBlurAutomation,
};
