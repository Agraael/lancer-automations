import { api } from '../../../../api.js';

export const items = {
    "npc_sergeant_CoordinatedManeuvers": {
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.ownActivation(),
            awaitActivationCompletion: true,
            onInit: async function (token, item, api)
            {
                await api.addItemFlags(item, { hudRange: 'sensors' });
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const chosen = await api.chooseToken(reactorToken, {
                    count: 2,
                    range: 'sensors',
                    includeSelf: false,
                    disposition: 'friendly',
                    filterWarning: "Target is not a friendly ally",
                    title: "COORDINATED MANEUVERS",
                    description: "Pick up to 2 allied characters within Sensors. Each moves up to 3 spaces, ignoring engagement and reactions.",
                    item,
                    originToken: reactorToken
                });

                if (!chosen || chosen.length === 0)
                    return;

                for (const ally of chosen)
                    await api.asOwner(ally).moveTokenRuler(ally, { range: 3, cost: 0, disengage: true, title: `COORDINATED MANEUVERS - ${ally.name}`, description: "Move up to 3 spaces in any direction. Ignores engagement, no reactions." });
            }
        }]
    },
};
