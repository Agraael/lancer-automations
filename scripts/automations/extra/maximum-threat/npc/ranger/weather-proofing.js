import { api } from '../../../../api.js';

const weatherProofingAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.setup(),
        onInit: async function (token, item, api)
        {
            await api.ensureLinkedEffect({
                items: [item],
                effectNames: ['surefoot'],
                note: item.name,
                duration: { label: 'permanent' }
            });
        }
    }]
};

export const items = {
    "npcf_weather_proofing_ranger_maxt": weatherProofingAutomation,
};
