import { api } from '../../../../api.js';

const perceptiveAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.setup(),
        onInit: async function (token, item, api)
        {
            await api.ensureLinkedBonus({
                items: [item],
                bonusData: {
                    id: `perceptive-${item.id}`,
                    name: "Perceptive",
                    type: "accuracy",
                    val: 1,
                    rollTypes: ["search"],
                    condition: (state) => state?.la_extraData?.sourceAction === "Search" && /sys/i.test(String(state?.data?.path ?? ''))
                },
                addOptions: { duration: 'constant' }
            });
        }
    }]
};

export const items = {
    "npcf_perceptive_ranger_maxt": perceptiveAutomation,
};
