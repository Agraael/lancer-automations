import { api } from '../../../../api.js';

export const items = {
    "cap_npc_architect_insertion_catapult": {
        itemType: "npc_feature",
        reactions: [
        // R0: onInit - remove tg_quick_action tag (system is Protocol, not Quick)
            {
                ...api.presets.setup(),
                onInit: async function (token, item, api)
                {
                    await api.addItemFlags(item, { hudRange: 1 });
                    const tags = item.system.tags ?? [];
                    const filtered = tags.filter(t => t.lid !== 'tg_quick_action');

                    if (filtered.length !== tags.length)
                        await item.update({ 'system.tags': filtered.map(t => ({ lid: t.lid, val: t.val })) });
                }
            },
            // R1: Protocol - Immobilized + inject Throw Ally
            {
                ...api.presets.ownActivation(),
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    await api.applyEffectsToTokens({
                        tokens: [reactorToken],
                        effectNames: ['immobilized'],
                        duration: { label: 'start', turns: 1, rounds: 0 }
                    });
                    await api.addExtraActions(item, [{
                        name: "Throw Ally",
                        activation: "Quick Action",
                        detail: "Throw an adjacent ally (same size or smaller) to any space within Range 10."
                    }]);
                }
            },
            // R2: Throw Ally - pick ally, throw, collision
            {
                ...api.presets.ownActivation(),
                reactionPath: "extraActions.Throw Ally",
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const architectSize = reactorToken.actor.system.size ?? 2;

                    const allies = await api.chooseToken(reactorToken, {
                        range: 1,
                        count: 1,
                        includeSelf: false,
                        disposition: 'friendly',
                        filter: token => (token.actor?.system?.size ?? 1) <= architectSize,
                        title: "THROW ALLY",
                        description: `Choose an adjacent ally (size ${architectSize} or smaller) to throw.`
                    });

                    if (!allies?.length)
                        return;

                    const ally = allies[0];

                    const moves = await api.knockBackToken(ally, 10, {
                        title: "INSERTION CATAPULT",
                        description: "Choose destination within Range 10.",
                        triggeringToken: reactorToken,
                        item
                    });

                    const landing = moves?.find(move => move.tokenId === ally.id)?.updateData;
                    if (!landing)
                        return;

                    const adjacent = canvas.tokens.placeables.filter(token =>
                        token.id !== ally.id
                    && token.id !== reactorToken.id
                    && token.actor
                    && token.actor.type !== 'deployable'
                    && api.getMinGridDistance(ally, token, landing) <= 1
                    );

                    if (adjacent.length > 0)
                    {
                        const choices = [
                            ...adjacent.map(t => ({
                                text: t.name,
                                callback: async () =>
                                {
                                    await api.executeSaveVsEffect([t], {
                                        stat: "HULL",
                                        title: "Insertion Catapult - Hull Save",
                                        origin: reactorToken,
                                        cardTitle: "INSERTION CATAPULT - HULL SAVE",
                                        effects: ['prone'],
                                        note: "",
                                        duration: {}
                                    });
                                }
                            })),
                            { text: "No collision",
                                callback: async () =>
                                {} }
                        ];

                        await api.startChoiceCard({
                            title: "INSERTION CATAPULT - COLLISION",
                            description: `Did ${ally.name} hit a character?`,
                            originToken: reactorToken,
                            choices
                        });
                    }
                }
            },
            // R3: onStatusRemoved - clean up Throw Ally
            {
                ...api.presets.selfTrigger(["onStatusRemoved"]),
                evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    if (triggerData.statusId !== 'immobilized')
                        return false;

                    const ea = api.getItemFlags(item, 'extraActions') || [];
                    return ea.some(action => action.name === 'Throw Ally');
                },
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    await api.removeExtraActions(item, 'Throw Ally');
                }
            }]
    },
};
