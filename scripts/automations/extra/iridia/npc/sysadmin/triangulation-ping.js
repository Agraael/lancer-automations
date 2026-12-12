import { api } from '../../../../api.js';

export const items = {
    "moff_triangulation_ping_sysadmin": {
        itemType: "npc_feature",
        reactions: [{
            name: "Triangulation Ping",
            triggers: ["onTechAttack"],
            actionType: "Free Action",
            frequency: "Unlimited",
            triggerSelf: false,
            triggerOther: true,
            outOfCombat: false,
            autoActivate: true,
            ...api.presets.codeInstead(),
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const triggerer = triggerData.triggeringToken;

                if (api.isFriendly(reactorToken, triggerer))
                    return false;

                const sensors = reactorToken.actor.system.sensor_range;
                const dist = triggerData.distanceToTrigger;

                if (dist > sensors)
                    return false;

                return api.checkGate(reactorToken, 'triangulation_ping', triggerer);
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const triggerer = triggerData.triggeringToken;

                if (!await api.consumeGate(reactorToken, 'triangulation_ping', { subject: triggerer }))
                    return;
                await api.executeSaveVsEffect([triggerer], {
                    stat: "SYS",
                    title: "Triangulation Ping Save",
                    origin: reactorToken,
                    effects: ["lockon"],
                    note: "Failed Triangulation Ping Save"
                });
            }
        }]
    },
};
