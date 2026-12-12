import { api } from '../../../../api.js';

export const items = {
    "npc_sergeant_AssaultCarbine": {
        itemType: "npc_feature",
        reactions: [
            // R0: onInitAttack - offer "Move 2 before attacking"
            {
                ...api.presets.selfTrigger(["onInitAttack"]),
                onlyOnSourceMatch: true,
                awaitActivationCompletion: true,
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const ask = await api.askCard({
                        title: "ASSAULT CARBINE",
                        description: `${reactorToken.name} may move 2 spaces before attacking - ignores engagement, doesn't provoke reactions.`,
                        item,
                        originToken: reactorToken,
                        owner: reactorToken,
                        yesText: "Move 2 before",
                        yesIcon: "modules/lancer-automations/icons/black/push.svg"
                    });

                    if (!ask.confirmed)
                        return;
                    await api.asOwner(reactorToken).moveTokenRuler(reactorToken, { range: 2, cost: 0, disengage: true, title: "ASSAULT CARBINE - MOVE", description: "Move 2 spaces. Ignores engagement, no reactions." });
                    api.setFlowFlag(triggerData, '_sergeantAssaultCarbineMoveUsed');
                }
            },
            // R1: onAttack - offer "Move 2 after attacking" (only if not used before)
            {
                ...api.presets.selfTrigger(["onAttack"]),
                onlyOnSourceMatch: true,
                awaitActivationCompletion: true,
                evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    return !api.getFlowFlag(triggerData, '_sergeantAssaultCarbineMoveUsed');
                },
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const ask = await api.askCard({
                        title: "ASSAULT CARBINE",
                        description: `${reactorToken.name} may move 2 spaces after attacking - ignores engagement, doesn't provoke reactions.`,
                        item,
                        originToken: reactorToken,
                        owner: reactorToken,
                        yesText: "Move 2 after",
                        yesIcon: "modules/lancer-automations/icons/black/push.svg"
                    });

                    if (!ask.confirmed)
                        return;
                    await api.asOwner(reactorToken).moveTokenRuler(reactorToken, { range: 2, cost: 0, disengage: true, title: "ASSAULT CARBINE - MOVE", description: "Move 2 spaces. Ignores engagement, no reactions." });
                }
            }
        ]
    },
};
