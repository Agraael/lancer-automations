import { api } from '../../../../api.js';

/** @type {AutomationGroup} */
const witchBlindAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.selfTrigger(["onTechHit"]),
        onlyOnSourceMatch: true,
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const targets = triggerData.hitTokens;
            if (!targets.length)
                return;
            api.afterFx(async () =>
            {
                await api.executeDamageRoll(reactorToken, targets, api.tierValue(reactorToken, [2, 3, 4]), "Heat", "Blind");
                await api.executeSaveVsEffect(targets, {
                    stat: "SYS",
                    title: "Blind",
                    origin: reactorToken,
                    difficulty: (target) => api.inDangerZone(target) ? 1 : 0,
                    cardTitle: "BLIND - SYSTEMS SAVE",
                    cardDescription: (target) => `<b>${target.name}</b> must pass a Systems save or be <b>Blinded</b>; on a success they are <b>Impaired</b> instead.`,
                    onFail: (target) => api.applyEffectsToTokens({
                        tokens: [target], effectNames: ['blinded'], note: "Blind", duration: api.untilEndOfTurn(target)
                    }),
                    onPass: (target) => api.applyEffectsToTokens({
                        tokens: [target], effectNames: ['impaired'], note: "Blind", duration: api.untilEndOfTurn(target)
                    })
                });
            });
        }
    }]
};

export const items = {
    "npc-rebake_npcf_blind_witch": witchBlindAutomation,
};
