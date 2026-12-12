import { api } from '../../../../../api.js';

export const items = {
    "ms_stable_structure": {
        itemType: "mech_system",
        reactions: [{
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                await api.ensureLinkedBonus({
                    items: [item],
                    bonusData: {
                        id: `stable_structure_${item.id}`,
                        name: "Stable Structure",
                        type: "accuracy",
                        val: 1,
                        rollTypes: ["prone", "knockback"]
                    },
                    addOptions: { duration: 'constant' }
                });
            }
        }]
    },
};
