import { api } from '../../../../api.js';

export const items = {
    "nrfaw-npc_npcf_cqb_training_strider": {
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                for (const status of ["slowed", "grappled"])
                {
                    await api.ensureLinkedBonus({
                        items: [item],
                        bonusData: {
                            id: `cqb-training-${status}-immunity-${item.id}`,
                            name: "CQB Training",
                            type: "immunity",
                            subtype: "effect",
                            effects: [status]
                        },
                        addOptions: { duration: 'constant' }
                    });
                }
            }
        }]
    },
};
