import { api } from '../../../../api.js';

export const items = {
    "npcf_stealth_scanner_specialist_maxt": {
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                if (!api.getActionOverlay(item, "Lock On"))
                    await api.setActionOverlay(item, "Lock On", { range: [{ type: "Range", val: 10 }] });
            }
        }]
    },
};
