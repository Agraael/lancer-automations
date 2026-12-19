import { api } from '../../../../../api.js';

export const items = {
    "ms_pattern_b_hex_charges": {
        itemType: "mech_system",
        reactions: [{
            ...api.presets.ownActivation(),
            onlyOnSourceMatch: false,
            triggerOther: true,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                if (triggerData.item?.uuid !== item.uuid)
                    return false;
                if (triggerData.deployable?.actor?.system?.type === 'Mine')
                    return true;
                return triggerData.actionName === "Frag Grenade" && triggerData.triggeringToken?.id === reactorToken.id;
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const isCharacter = token => !!token?.actor && token.actor.type !== 'deployable';

                if (triggerData.deployable?.actor?.system?.type !== 'Mine')
                {
                    await api.openForceCheckCard({
                        tokenA: reactorToken,
                        skill: "AGI",
                        range: [{ val: 5, type: "Range" }, { val: 1, type: "Blast" }],
                        saveVs: reactorToken,
                        filter: isCharacter,
                        title: "FRAG GRENADE",
                        description: '<span class="la-card-stakes-fail">Fail:</span> 1d6 Explosive · <span class="la-card-stakes-pass">Pass:</span> half damage',
                        halfDamageOnSave: { value: "1d6", type: "Explosive", title: "Frag Grenade" },
                        onRun: async ({ blastCenters }) =>
                        {
                            if (blastCenters[0])
                                await api.playGrenadeFX(reactorToken, blastCenters[0].center);
                        }
                    });
                    return;
                }

                const mine = triggerData.triggeringToken;
                const walker = canvas.tokens.get(triggerData.extraData?.mineTriggeredBy) ?? null;
                const caught = api.getTokensInRange(mine, { range: 1, includeDeployables: false, filter: isCharacter });

                if (walker && isCharacter(walker) && !caught.some(token => token.id === walker.id))
                    caught.push(walker);

                if (caught.length)
                {
                    await api.executeSaveVsEffect(caught, {
                        stat: "AGI",
                        title: "Explosive Mine - Agility Save",
                        origin: reactorToken,
                        cardTitle: "EXPLOSIVE MINE - AGILITY SAVE",
                        halfDamageOnSave: { value: "2d6", type: "Explosive", title: "Explosive Mine", area: { range: [{ type: "Burst", val: 1 }], at: mine } }
                    });
                }
            }
        }, {
            ...api.presets.ownDeploy(),
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                for (const mine of (triggerData.deployedTokens ?? []))
                {
                    if (mine?.actor?.system?.type === 'Mine')
                        await api.setActionOverlay(mine.actor, mine.actor.name, { range: [{ type: "Burst", val: 1 }], ignoresLineOfSight: true });
                }
            }
        }]
    },
};
