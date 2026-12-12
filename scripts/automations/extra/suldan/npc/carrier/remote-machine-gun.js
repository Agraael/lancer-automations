import { api } from '../../../../api.js';

export const items = {
    "npc_carrier_RemoteMachineGun": {
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.selfTrigger(["onHit"]),
            onlyOnSourceMatch: true,
            outOfCombat: false,
            actionType: "Free Action",
            frequency: "Unlimited",
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const targets = triggerData.hitTokens;
                if (!targets.length)
                    return;

                await api.applyEffectsToTokens({
                    tokens: targets,
                    effectNames: ["impaired"],
                    note: "Remote Machine Gun",
                    duration: { label: 'end', turns: 1, rounds: 0 },
                    checkEffectCallback: (token) =>
                        api.findEffectsOnToken(token, 'impaired', { extraFlags: { RemoteMachineGunID: reactorToken.id } }).length > 0
                }, {
                    RemoteMachineGunID: reactorToken.id
                });
            }
        }, {
            ...api.presets.selfTrigger(["onDestroyed"]),
            outOfCombat: false,
            actionType: "Free Action",
            frequency: "Unlimited",
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                for (const token of canvas.tokens.placeables)
                {
                    for (const effect of api.findEffectsOnToken(token, 'impaired', { extraFlags: { RemoteMachineGunID: reactorToken.id } }))
                        await effect.delete();
                }
            }
        }, {
            triggers: ["onMove"],
            triggerSelf: false,
            triggerOther: true,
            outOfCombat: false,
            actionType: "Free Action",
            frequency: "Unlimited",
            autoActivate: true,
            ...api.presets.codeInstead(),
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const mover = triggerData.triggeringToken;
                const effect = api.findEffectsOnToken(mover, 'impaired', { extraFlags: { RemoteMachineGunID: reactorToken.id } })[0];

                if (!effect)
                    return false;
                if (triggerData.moveInfo?.isInvoluntary)
                    return false;
                return Math.max(triggerData.distanceMoved ?? 0, api.getIntentionalMoveData(mover)?.moved ?? 0) > 1;
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const mover = triggerData.triggeringToken;
                const effect = api.findEffectsOnToken(mover, 'impaired', { extraFlags: { RemoteMachineGunID: reactorToken.id } })[0];

                if (effect)
                {
                    await effect.delete();
                    await api.executeDamageRoll(reactorToken, [mover], api.getTier(reactorToken) + 1, "Kinetic", "Remote Machine Gun");
                }
            }
        }]
    },
};
