import { api } from '../../../../api.js';

export const items = {
    "pg_patch": {
        itemType: "pilot_gear",
        reactions: [{
            ...api.presets.ownActivation(),
            reactionPath: "actions[0]",
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const targets = await api.chooseToken(reactorToken, {
                    range: 1,
                    count: 1,
                    includeSelf: true,
                    soft: false,
                    filter: target => target.actor?.type === 'pilot' && !api.hasStatus(target, 'downandout'),
                    filterWarning: "Pilots only, no effect on Down and Out",
                    title: "PATCH",
                    description: "Yourself or an adjacent pilot regains half their max HP.",
                    icon: "fas fa-kit-medical"
                });

                const target = targets?.[0];
                const hp = target?.actor?.system?.hp;

                if (!hp)
                    return;

                await api.updateTokenSystem(target, { 'system.hp.value': Math.min(hp.max, hp.value + Math.ceil(hp.max / 2)) });
            }
        }]
    },
};
