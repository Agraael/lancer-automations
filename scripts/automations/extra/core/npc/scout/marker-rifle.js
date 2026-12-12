import { api } from '../../../../api.js';

export const items = {
    "npcf_marker_rifle_scout": {
        itemType: "npc_feature",
        reactions: [
            {
                ...api.presets.selfTrigger(["onHit"]),
                onlyOnSourceMatch: true,
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const targets = triggerData.hitTokens;

                    for (const target of targets)
                    {
                        if (!api.hasStatus(target, 'lockon'))
                            await api.applyEffectsToTokens({ tokens: [target], effectNames: ["lockon"] });
                        if (api.findEffectsOnToken(target, 'shredded', { extraFlags: { markerRifleSource: reactorToken.id } }).length > 0)
                            continue;
                        await api.applyEffectsToTokens(
                            { tokens: [target], effectNames: ["shredded"] },
                            { markerRifleSource: reactorToken.id, consumption: { trigger: "onStatusRemoved", statusId: "lockon" } }
                        );
                    }
                }
            },
            {
                triggers: ["onInitActivation"],
                triggerSelf: false,
                triggerOther: true,
                outOfCombat: true,
                autoActivate: true,
                awaitActivationCompletion: true,
                checkReaction: false,
                ...api.presets.codeInstead(),
                evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    if (triggerData.actionName !== 'Hide')
                        return false;

                    const token = triggerData.triggeringToken;
                    if (!token?.actor)
                        return false;
                    return api.findEffectsOnToken(token, 'shredded', { extraFlags: { markerRifleSource: reactorToken.id } }).length > 0;
                },
                activationCode: async function (triggerType, triggerData, reactorToken)
                {
                    triggerData.cancelAction("This unit is Marked - it cannot Hide while under Marker Rifle lock.");
                }
            },
            {
                triggers: ["onPreStatusApplied"],
                triggerSelf: false,
                triggerOther: true,
                outOfCombat: true,
                autoActivate: true,
                awaitActivationCompletion: true,
                checkReaction: false,
                ...api.presets.codeInstead(),
                evaluate: function (triggerType, triggerData, reactorToken)
                {
                    const stealthStatuses = ['invisible', 'hidden', 'stealth'];
                    if (!stealthStatuses.includes(triggerData.statusId))
                        return false;

                    const token = triggerData.triggeringToken;
                    if (!token?.actor)
                        return false;
                    return api.findEffectsOnToken(token, 'shredded', { extraFlags: { markerRifleSource: reactorToken.id } }).length > 0;
                },
                activationCode: async function (triggerType, triggerData, reactorToken)
                {
                    triggerData.cancelChange("This unit is Marked - it cannot become invisible while under Marker Rifle lock.");
                }
            }
        ]
    },
};
