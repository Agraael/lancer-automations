import { api } from '../../../../api.js';

export const items = {
    "npcf_voice_of_authority_commander": {
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.reaction(["onRoll"]),
            checkUsage: true,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                if (!['attackRoll', 'techAttackRoll', 'skillRoll'].includes(triggerData.rollType))
                    return false;
                if (triggerData.success !== false)
                    return false;
                if (api.hasStatus(reactorToken, 'jammed'))
                    return false;
                if (api.getFlowFlag(triggerData, '_voiceOfAuthorityUsed'))
                    return false;
                return api.isFriendly(reactorToken, triggerData.triggeringToken);
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const ally = triggerData.triggeringToken;

                const ask = await triggerData.askToActivate({
                    title: "VOICE OF AUTHORITY",
                    description: [`Let <b>${ally?.name ?? 'the ally'}</b> reroll?`, triggerData.rollSummary].filter(Boolean).join('<br>')
                }, { wait: false });

                if (!ask.confirmed)
                    return;

                api.setFlowFlag(triggerData, '_voiceOfAuthorityUsed');
                await triggerData.reroll(`${reactorToken.name} offers a reroll.`, 'retry');
            }
        }]
    },
};
