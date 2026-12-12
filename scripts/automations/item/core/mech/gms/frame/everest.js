import { api } from '../../../../../api.js';

export const items = {
    "mf_standard_pattern_i_everest": {
        itemType: "frame",
        reactions: [{
            name: "Power Up",
            ...api.presets.setup(),
            outOfCombat: true,
            onInit: async function (token, item, api)
            {
                await api.ensureLinkedBonus({
                    items: [item],
                    bonusData: {
                        id: `everest_power_up_${item.id}`,
                        name: "Power Up",
                        type: "accuracy",
                        val: 1,
                        condition: (state, actor) => actor?.system?.statuses?.core_power_active === true
                    },
                    addOptions: { duration: 'constant' }
                });
                await api.ensureLinkedBonus({
                    items: [item],
                    bonusData: {
                        id: `everest_power_up_boost_${item.id}`,
                        name: "Power Up",
                        type: "action_cost",
                        action: "Boost",
                        cost: "Free",
                        mode: "add",
                        frequency: "turn",
                        linkedCounter: { itemId: item.id },
                        condition: (state, actor) => actor?.system?.statuses?.core_power_active === true
                    },
                    addOptions: { duration: 'constant' }
                });
            }
        }, {
            name: "Initiative",
            ...api.presets.ownActivation(),
            reactionPath: "traits[0]",
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await api.addGlobalBonus(reactorToken.actor, {
                    id: `everest_initiative_${item.id}`,
                    name: "Initiative",
                    type: "action_cost",
                    actionKind: "Quick",
                    cost: "Free",
                    mode: "add",
                    uses: 1
                }, { duration: 'indefinite', origin: reactorToken });
            }
        }]
    },
};
