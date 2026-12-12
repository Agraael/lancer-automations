import { api } from '../../../../../api.js';

export const items = {
    "ms_type_i_flight_system": {
        itemType: "mech_system",
        reactions: [{
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                await api.addExtraActions(item, [{
                    name: "Fly",
                    activation: "Free",
                    detail: "Turn flying on or off. At the end of a turn in which you moved while flying this way, take Heat equal to your Size + 1."
                }]);
            }
        }, {
            ...api.presets.ownActivation(),
            reactionPath: "extraActions.Fly",
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const extraFlags = { typeIFlightSource: item.id };

                if (api.findEffectsOnToken(reactorToken, 'flying', { extraFlags }).length)
                {
                    await api.removeEffectsByNameFromTokens({ tokens: [reactorToken], effectNames: ['flying'], extraFlags });
                    return;
                }

                await api.applyEffectsToTokens({ tokens: [reactorToken], effectNames: ['flying'], note: item.name }, extraFlags);
            }
        }, {
            ...api.presets.selfTrigger(["onMove"]),
            outOfCombat: false,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                if (game.combat?.combatant?.token?.id !== reactorToken.id)
                    return false;
                if (api.getLAFlag(reactorToken.document, 'typeIFlightFlew') === game.combat.id)
                    return false;
                return api.findEffectsOnToken(reactorToken, 'flying', { extraFlags: { typeIFlightSource: item.id } }).length > 0;
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await api.setLAFlag(reactorToken.document, 'typeIFlightFlew', game.combat?.id ?? null);
            }
        }, {
            ...api.presets.selfTrigger(["onTurnEnd"]),
            outOfCombat: false,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                return !!game.combat && api.getLAFlag(reactorToken.document, 'typeIFlightFlew') === game.combat.id;
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await api.unsetLAFlag(reactorToken.document, 'typeIFlightFlew');
                const heat = Math.ceil(Number(reactorToken.actor?.system?.size ?? 1) + 1);
                await api.executeDamageRoll(reactorToken, [reactorToken], heat, "Heat", item.name);
            }
        }]
    },
};
