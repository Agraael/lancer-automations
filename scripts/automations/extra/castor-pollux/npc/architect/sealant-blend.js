import { api } from '../../../../api.js';

export const items = {
    "cap_npc_architect_sealant_blend": {
        itemType: "npc_feature",
        reactions: [
            {
                ...api.presets.selfTrigger(["onHit"]),
                evaluate: function (triggerType, triggerData, reactorToken)
                {
                    return triggerData.weapon?.system?.lid === "cap_npc_architect_slurry_cannon";
                },
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    api.afterFx(() => api.executeSaveVsEffect(triggerData.hitTokens, {
                        stat: "HULL",
                        title: "Sealant Blend - Hull Save",
                        origin: reactorToken,
                        cardTitle: "SEALANT BLEND - HULL SAVE",
                        cardDescription: (target) => `<b>${target.name}</b> must pass a Hull save or become Immobilized until they spend a Quick Action to Break Free.`,
                        effects: ['immobilized'],
                        note: "Sealant Blend",
                        extraFlags: {
                            sealantBlendSourceId: reactorToken.id,
                            grantActions: [{
                                name: "Break Free (Sealant)",
                                activation: "Quick",
                                detail: "Break free from the Sealant Blend immobilization."
                            }]
                        }
                    }));
                }
            }
        ]
    },
};

export const generals = {
    "Break Free (Sealant)": {
        ...api.presets.ownActivation(),
        actionType: "Quick Action",
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const immEffects = api.findEffectsOnToken(reactorToken, 'immobilized', { hasFlags: ['sealantBlendSourceId'] });

            if (immEffects.length === 0)
            {
                ui.notifications.warn(game.i18n.format('LA.notify.noSealantToBreak', { name: reactorToken.name }));
                return;
            }

            for (const effect of immEffects)
                await effect.delete();
            ui.notifications.info(game.i18n.format('LA.notify.brokeFreeFromSealant', { name: reactorToken.name }));
        }
    },
};
