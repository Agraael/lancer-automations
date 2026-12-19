import { api } from '../../../../api.js';

export const items = {
    "pg_frag_grenades": {
        itemType: "pilot_gear",
        reactions: [{
            ...api.presets.ownActivation(),
            reactionPath: "actions[0]",
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const outcome = await api.openForceCheckCard({
                    tokenA: reactorToken,
                    skill: "AGI",
                    range: [{ val: 5, type: "Range" }, { val: 1, type: "Blast" }],
                    saveVs: reactorToken,
                    filter: token => !!token?.actor && token.actor.type !== 'deployable',
                    title: "FRAG GRENADE",
                    description: '<span class="la-card-stakes-fail">Fail:</span> 2 Explosive',
                    onRun: async ({ blastCenters }) =>
                    {
                        if (blastCenters[0])
                            await api.playGrenadeFX(reactorToken, blastCenters[0].center);
                    }
                });

                const failed = (outcome?.results ?? []).filter(entry => entry.completed && !entry.passed && entry.token).map(entry => entry.token);
                if (failed.length)
                    await api.executeDamageRoll(reactorToken, failed, 2, "Explosive", "Frag Grenade", outcome?.area ? { area: outcome.area } : {});
            }
        }]
    },
};
