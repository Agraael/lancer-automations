import { api } from '../../../../api.js';

const emergencyVentAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.selfTrigger(["onHeatGain", "onStatusApplied"]),
        awaitActivationCompletion: true,
        evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            if (triggerType === 'onHeatGain')
                return (triggerData.currentHeat ?? 0) > (reactorToken.actor.system.heat?.max ?? 0);
            return ['jammed', 'stunned'].includes(triggerData.statusId);
        },
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            if (api.findEffectsOnToken(reactorToken, "invisible", { extraFlags: { emergencyVentSource: reactorToken.id } }).length)
                return;
            await triggerData.startRelatedFlow();
            await api.applyEffectsToTokens({
                tokens: [reactorToken],
                effectNames: ["invisible"],
                note: "Emergency Vent",
                duration: api.untilStartOfTurn(reactorToken)
            }, { emergencyVentSource: reactorToken.id });
        }
    }]
};

export const items = {
    "npc-rebake_npcf_emergency_vent_scourer": emergencyVentAutomation,
};
