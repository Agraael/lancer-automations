import { api } from '../../../../api.js';

const chaffLaunchersAutomation = {
    itemType: "npc_feature",
    reactions: [
        {
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                await api.ensureLinkedBonus({
                    items: [item],
                    bonusData: {
                        id: `chaff-launchers-${item.id}`,
                        name: "Chaff Launchers",
                        type: "difficulty",
                        val: 1,
                        applyToTargetter: true,
                        rollTypes: ["attack"],
                        condition: (state) =>
                        {
                            if (!state?.data?.acc_diff?.weapon?.engaged)
                                return false;

                            const attackType = api.getWeaponType(state.item) || state.data?.attack_type || 'Ranged';
                            return !attackType.includes('Melee');
                        }
                    },
                    addOptions: { duration: 'constant' }
                });
            }
        },
        {
            ...api.presets.selfTrigger(["onActivation"]),
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName)
            {
                return triggerData.actionName === "Boost";
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                if (api.findEffectsOnToken(reactorToken, "cover_soft", { extraFlags: { chaffLaunchersSource: reactorToken.id } }).length)
                    return;
                await triggerData.startRelatedFlow();
                await api.applyEffectsToTokens({
                    tokens: [reactorToken],
                    effectNames: ["cover_soft"],
                    note: "Chaff Launchers",
                    duration: api.untilStartOfTurn(reactorToken)
                }, { chaffLaunchersSource: reactorToken.id });
            }
        }
    ]
};

export const items = {
    "npc-rebake_npcf_chaff_launchers_ronin": chaffLaunchersAutomation,
};
