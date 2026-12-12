import { api } from '../../../../api.js';

const guerillaWarfareAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.selfTrigger(["onAttack"]),
        outOfCombat: false,
        awaitActivationCompletion: true,
        evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            return !!triggerData.weapon && api.hasStatus(reactorToken, 'hidden');
        },
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            if (!await api.consumeGate(reactorToken, 'guerilla_warfare', { rounds: 1 }))
                return;
            await api.injectBonusToFlowState(triggerData.flowState, {
                name: "Guerilla Warfare",
                type: "damage",
                damage: [{ val: "1d6", type: "Variable" }]
            });
        }
    }]
};

export const items = {
    "npcf_guerilla_warfare_ranger_maxt": guerillaWarfareAutomation,
};
