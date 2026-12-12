import { api } from '../../../../api.js';

export const items = {
    "npcf_quick_march_commander": {
        itemType: "npc_feature",
        reactions: [{
            onInit: async function (token, item, api)
            {
                await api.addItemFlags(item, { hudRange: 'sensors' });
            },
            ...api.presets.ownActivation(),
            actionType: "Protocol",
            frequency: "1/Round",
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const targets = await api.chooseToken(reactorToken, {
                    count: 1,
                    includeSelf: false,
                    disposition: 'friendly',
                    filter: token => api.hasLineOfSight(reactorToken, token),
                    filterWarning: "No line of sight",
                    title: "QUICK MARCH",
                    description: `Select an ally within line of sight. They may Boost.`,
                    icon: "fas fa-running"
                });

                const target = targets?.[0];
                if (!target)
                    return;

                await api.executeSimpleActivation(target.actor, {
                    action: { name: "Boost", activation: "Quick" }
                }, { freeUse: true });
            }
        }]
    },
};
