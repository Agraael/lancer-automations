import { api } from '../../../../api.js';

export const items = {
    "cap_npc_architect_protector": {
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                await api.ensureLinkedEffect({
                    items: [item],
                    effectNames: ['terrain_immunity', 'guardian'],
                    note: "Architect Protector",
                    duration: { label: 'permanent' }
                });
            }
        }]
    },
};
