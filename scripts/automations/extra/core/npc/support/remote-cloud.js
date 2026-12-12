import { api } from '../../../../api.js';

async function _remoteCloudHealHookFn(template, scene, token)
{
    const data = api.getLAFlag(template,'remoteCloud');
    if (!api || !data || !token?.actor || token.actor.type === 'deployable')
        return;

    const reactorActor = await fromUuid(data.reactorUuid);
    const reactorTok = reactorActor?.getActiveTokens?.()?.[0];

    if (!reactorTok || !api.isFriendly(reactorTok, token))
        return;
    if (game.combat?.started && game.combat.combatant?.token?.id !== token.id)
        return;
    if (!await api.consumeOncePerRound(reactorTok, 'remote_cloud', token))
        return;

    const hp = token.actor.system.hp;
    const healed = Math.min(hp.max, hp.value + data.heal);

    if (healed > hp.value)
        await token.actor.update({ 'system.hp.value': healed });
}

export const items = {
    "npcf_remote_cloud_support": {
        itemType: "npc_feature",
        reactions: [
            {
                onInit: async function (token, item, api)
                {
                    await api.addItemFlags(item, { hudRange: 5 });
                },
                ...api.presets.ownActivation(),
                actionType: "Full Action",
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const result = await api.placeZone(reactorToken, {
                        range: 5,
                        size: 2,
                        type: "Blast",
                        fillColor: "#7ec0ee",
                        borderColor: "#1e90ff",
                        tmacGraphics: api.healCloudGraphics(),
                        title: "REMOTE CLOUD",
                        description: "Place a Blast 2 nanite cloud within Range 5.",
                        icon: "fas fa-cloud-meatball",
                        centerLabel: "Cloud",
                        expires: { on: 'ownerTurnStart' },
                        hooks: {
                            entered: { function: _remoteCloudHealHookFn, asGM: true },
                            turnStart: { function: _remoteCloudHealHookFn, asGM: true }
                        }
                    });

                    const template = (Array.isArray(result) ? result : [result])[0]?.template;

                    if (template)
                    {
                        await api.setLAFlag(template,'remoteCloud', {
                            heal: api.tierValue(reactorToken, [2, 4, 6]),
                            reactorUuid: reactorToken.actor.uuid
                        });
                    }
                }
            }
        ]
    },
};
