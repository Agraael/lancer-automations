import { api } from '../../../../../api.js';

export const items = {
    "ms_rapid_burst_jump_jet_system": {
        itemType: "mech_system",
        reactions: [{
            ...api.presets.selfTrigger(["onActivation"]),
            outOfCombat: false,
            evaluate: function (triggerType, triggerData, reactorToken, item)
            {
                return triggerData.actionName === "Boost" && !item.system?.destroyed && !item.system?.disabled;
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await api.applyEffectsToTokens({
                    tokens: [reactorToken],
                    effectNames: ['flying'],
                    note: item.name,
                    duration: api.untilEndOfTurn(reactorToken, 0)
                }, { rapidBurstSource: item.id, fallsAtTurnEnd: true });
            }
        }, {
            ...api.presets.selfTrigger(["onPostMove"]),
            outOfCombat: false,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const leg = triggerData.moveLeg;
                if (!leg?.boosted || !leg.endsBoost)
                    return false;
                return api.findEffectsOnToken(reactorToken, 'flying', { extraFlags: { rapidBurstSource: item.id } }).length > 0;
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await api.removeEffectsByNameFromTokens({
                    tokens: [reactorToken],
                    effectNames: ['flying'],
                    extraFlags: { rapidBurstSource: item.id }
                });

                const terrainAPI = globalThis.terrainHeightTools;
                const ground = terrainAPI ? api.getRestingElevationUnderToken(reactorToken, terrainAPI) : 0;

                if ((reactorToken.document?.elevation ?? 0) <= ground)
                    return;
                if (api.findEffectOnToken(reactorToken, "hover"))
                    return;
                if (api.findEffectsOnToken(reactorToken, "flying").some(effect => !api.getLAFlag(effect, 'fallsAtTurnEnd')))
                    return;
                if (api.findEffectOnToken(reactorToken, "climber") && api.hasTallerSolidAdjacent(reactorToken, terrainAPI))
                    return;

                await api.promptFall(reactorToken, item);
            }
        }]
    },
};
