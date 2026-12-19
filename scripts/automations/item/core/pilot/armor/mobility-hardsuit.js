import { api } from '../../../../api.js';

export const items = {
    "pg_mobility_hardsuit": {
        itemType: "pilot_armor",
        reactions: [{
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                await api.addExtraActions(item, [{
                    name: "Fly",
                    activation: "Free",
                    detail: "Fly until the end of this turn. End your turn on the ground or another surface, or begin falling."
                }]);
            }
        }, {
            ...api.presets.ownActivation(),
            reactionPath: "extraActions.Fly",
            outOfCombat: false,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await api.applyEffectsToTokens({
                    tokens: [reactorToken],
                    effectNames: ['flying'],
                    note: item.name,
                    duration: api.untilEndOfTurn(reactorToken, 0)
                }, { mobilityHardsuitSource: item.id, fallsAtTurnEnd: true });
            }
        }]
    },
};
