import { api } from '../../../../api.js';

export const items = {
    "pg_corrective": {
        itemType: "pilot_gear",
        reactions: [{
            ...api.presets.ownActivation(),
            reactionPath: "actions[0]",
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const targets = await api.chooseToken(reactorToken, {
                    range: 1,
                    count: 1,
                    includeSelf: false,
                    soft: false,
                    filter: target => target.actor?.type === 'pilot' && api.hasStatus(target, 'downandout'),
                    filterWarning: "Down and Out pilots only",
                    title: "CORRECTIVE",
                    description: "An adjacent Down and Out pilot wakes up at 1 HP.",
                    icon: "fas fa-kit-medical"
                });

                const target = targets?.[0];
                if (!target)
                    return;

                await api.removeEffectsByNameFromTokens({ tokens: [target], effectNames: ['downandout'] });
                await api.updateTokenSystem(target, { 'system.hp.value': 1 });
            }
        }]
    },
};
