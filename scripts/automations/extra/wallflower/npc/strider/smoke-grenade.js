import { api } from '../../../../api.js';

export const items = {
    "nrfaw-npc_npcf_sapper_kit_smoke_grenade_strider": {
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                await api.addItemFlags(item, { hudRange: 5 });
            }
        }, {
            ...api.presets.ownActivation(),
            actionType: "Quick Action",
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {

                await api.placeZone(reactorToken, {
                    range: 5,
                    size: 1,
                    type: "Blast",
                    tmacGraphics: api.smokeZoneGraphics(),
                    statusEffects: ["cover_soft"],
                    title: "SMOKE GRENADE",
                    description: "Place a Blast 1 smoke zone within Range 5.",
                    icon: "fas fa-smog",
                    centerLabel: "Smoke"
                });
            }
        }]
    },
};
