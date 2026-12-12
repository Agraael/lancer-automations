import { api } from '../../../../api.js';

export const items = {
    "npc_sergeant_5RR": {
        itemType: "npc_feature",
        reactions: [{
            onInit: async function (token, item, api)
            {
                await api.addItemFlags(item, { hudRange: 'sensors' });
            },
            ...api.presets.ownActivation(),
            awaitActivationCompletion: true,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const chosen = await api.chooseToken(reactorToken, {
                    count: 2,
                    range: 'sensors',
                    includeSelf: false,
                    disposition: 'friendly',
                    filter: (token) =>
                    {
                        const combatant = game.combat?.combatants?.find(entry => entry.tokenId === token.id);
                        if (!combatant)
                            return false;

                        const acts = /** @type {any} */ (combatant).activations ?? { value: 1, max: 1 };
                        return acts.value >= acts.max;
                    },
                    filterWarning: "Ally has already acted this round",
                    title: "5RR",
                    description: "Pick up to 2 unspent allies in Sensors. Sergeant + allies each Skirmish; allies then count as having acted.",
                    item,
                    originToken: reactorToken
                });

                if (!chosen || chosen.length === 0)
                    return;

                const pending = [reactorToken, ...chosen];
                const spendReactions = game.settings.get('lancer-automations', 'consumeReaction');

                while (pending.length)
                {
                    const next = pending.length === 1
                        ? pending[0]
                        : (await api.chooseToken(reactorToken, {
                            count: 1,
                            selection: pending,
                            includeSelf: true,
                            title: "5RR",
                            description: "Who Skirmishes next?",
                            item,
                            originToken: reactorToken
                        }))?.[0];

                    if (!next)
                        break;
                    pending.splice(pending.indexOf(next), 1);

                    if (!api.hasReactionAvailable(next))
                    {
                        ui.notifications.warn(game.i18n.format('LA.notify.noReactionAvailable', { name: next.name }));
                        continue;
                    }

                    try
                    {
                        if (spendReactions)
                            await api.consumeAction(next, 'reaction');
                        await api.executeSkirmish(next.actor, null, null, null, { asReaction: true });
                    }
                    catch (e)
                    {
                        console.warn(`lancer-automations | 5RR skirmish for ${next.name} failed:`, e);
                    }
                }

                for (const ally of chosen)
                {
                    const combatant = /** @type {any} */ (game.combat?.combatants?.find(c => c.tokenId === ally.id));
                    const remaining = combatant?.activations?.value ?? 0;

                    if (combatant && remaining > 0)
                        await combatant.modifyCurrentActivations(-remaining);
                }
            }
        }]
    },
};
