import { api } from '../../../../api.js';

/** @type {AutomationGroup} */
const heavyFrameAutomation = {
    itemType: "npc_feature",
    reactions: [
        {
            ...api.presets.selfTrigger(["onPreInvoluntaryMove"]),
            isReaction: false,
            checkReaction: false,
            evaluate: function (triggerType, triggerData, reactorToken)
            {
                const moverSize = triggerData.sourceToken?.actor?.system?.size;
                const ownSize = reactorToken.actor?.system?.size;
                return Number.isFinite(moverSize) && Number.isFinite(ownSize) && moverSize < ownSize;
            },
            activationCode: function (triggerType, triggerData, reactorToken)
            {
                triggerData.cancelTriggeredMove(`${reactorToken.name} has Heavy Frame and cannot be moved by a smaller actor.`);
            }
        },
        {
            ...api.presets.selfTrigger(["onPreStatusApplied"]),
            isReaction: false,
            checkReaction: false,
            evaluate: function (triggerType, triggerData, reactorToken)
            {
                return triggerData.statusId === 'prone';
            },
            activationCode: function (triggerType, triggerData, reactorToken)
            {
                const ownSize = reactorToken.actor?.system?.size ?? '?';
                triggerData.cancelChange(
                    `${reactorToken.name} has Heavy Frame: it can only be knocked Prone by an actor of Size ${ownSize} or larger. Confirm to block it, Ignore to let it through.`,
                    "HEAVY FRAME"
                );
            }
        }
    ]
};

export const items = {
    "ubrg_npcf_heavy_frame_bridgelayer": heavyFrameAutomation,
};
