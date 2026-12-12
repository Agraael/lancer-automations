import { api } from '../../../../api.js';

export const items = {
    "npc-rebake_npcf_marker_rifle_scout": {
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.selfTrigger(["onHit"]),
            onlyOnSourceMatch: true,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await api.applyEffectsToTokens({
                    tokens: triggerData.hitTokens,
                    effectNames: ["lockon"],
                });
                await api.applyEffectsToTokens({
                    tokens: triggerData.hitTokens,
                    effectNames: ["shredded"],
                    duration: { label: 'end', turns: 1, rounds: 0 }
                });
            }
        }]
    },
};
