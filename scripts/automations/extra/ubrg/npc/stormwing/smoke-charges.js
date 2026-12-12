import { api } from '../../../../api.js';

const smokeChargesAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.setup(),
        onInit: async function (token, item, api)
        {
            await api.addItemFlags(item, { hudRange: 5 });
        }
    }, {
        ...api.presets.ownActivation(),
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            await api.placeZone(reactorToken, {
                range: 5,
                size: 2,
                type: "Blast",
                tmacGraphics: api.smokeZoneGraphics(),
                statusEffects: ["cover_soft"],
                title: "SMOKE CHARGES",
                description: "Place a Blast 2 smoke zone within Range 5.",
                icon: "fas fa-smog",
                centerLabel: "Smoke",
                expires: { on: 'ownerTurnEnd', turns: 2 }
            });
        }
    }]
};

export const items = {
    "ubrg_npcf_smoke_charges_stormwing": smokeChargesAutomation,
};
