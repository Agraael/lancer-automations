import { api } from '../../../../api.js';

/** @type {AutomationGroup} */
const heavyAssaultShieldAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.selfTrigger(["onHit"]),
        onlyOnSourceMatch: true,
        evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            return (triggerData.hitTokens ?? []).length > 0;
        },
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            api.afterFx(async () =>
            {
                await api.executeSaveVsEffect(triggerData.hitTokens, {
                    stat: "HULL",
                    title: "Heavy Assault Shield",
                    origin: reactorToken,
                    cardTitle: "HEAVY ASSAULT SHIELD - HULL SAVE",
                    cardDescription: (target) => `<b>${target.name}</b> must pass a Hull save or be knocked <b>Prone</b>.`,
                    effects: ['prone'],
                    note: "Heavy Assault Shield"
                });
            });
        }
    }]
};

export const items = {
    "npc-rebake_npcf_heavy_assault_shield_bastion": heavyAssaultShieldAutomation,
};
