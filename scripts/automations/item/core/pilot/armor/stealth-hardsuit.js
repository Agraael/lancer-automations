import { api } from '../../../../api.js';

export const items = {
    "pg_stealth_hardsuit": {
        itemType: "pilot_armor",
        reactions: [{
            ...api.presets.ownActivation(),
            reactionPath: "actions[0]",
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await api.applyEffectsToTokens({
                    tokens: [reactorToken],
                    effectNames: ['invisible'],
                    note: item.name,
                    duration: { label: 'indefinite' }
                }, { consumption: { trigger: 'onDamage', role: 'target' } });
            }
        }]
    },
};
