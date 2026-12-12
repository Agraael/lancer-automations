import { api } from '../../../../api.js';
import { zoneGraphics } from '../../../../shared/shared.js';

const SCORCHED_ZONE_GRAPHICS = zoneGraphics({
    lineColor: "#ed792c",
    fillColor: "#ff6400",
    fillTexture: "modules/jb2a_patreon/Library/Generic/Fire/ScorchedEarth_02_Orange_800x800.webm",
    fillTextureScale: { x: 25, y: 25 },
    fillTextureSourceColor: true
});

export const items = {
    "ubrg_npcf_scorcher_missile_rack_avenger": {
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.selfTrigger(["onAttack"]),
            onlyOnSourceMatch: true,
            actionType: "Free Action",
            frequency: "Unlimited",
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                for (const target of triggerData.hitTokens ?? [])
                {
                    await api.placeZone(reactorToken, {
                        range: 0,
                        rangeOrigin: target,
                        size: 0.5,
                        type: "Blast",
                        fillColor: "#ff6400",
                        borderColor: "#000000",
                        dangerous: {
                            damageType: "burn",
                            damageValue: 5
                        },
                        tmacGraphics: SCORCHED_ZONE_GRAPHICS,
                        title: "SCORCHER MISSILE",
                        description: `Place the scorched space on one of <b>${target.name}</b>'s spaces.`,
                        icon: "fas fa-fire",
                        centerLabel: "Scorched Ground"
                    });
                }
            }
        }]
    },
};
