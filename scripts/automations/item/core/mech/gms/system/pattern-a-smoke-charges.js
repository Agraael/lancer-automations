import { api } from '../../../../../api.js';

export const items = {
    "ms_pattern_a_smoke_charges": {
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
                return triggerData.actionName === "Smoke Grenade" && triggerData.triggeringToken?.id === reactorToken.id;
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                if (triggerData.deployable?.actor?.system?.type !== 'Mine')
                {
                    await api.placeZone(reactorToken, {
                        range: 5,
                        size: 2,
                        type: "Blast",
                        tmacGraphics: api.smokeZoneGraphics(),
                        statusEffects: ["cover_soft"],
                        title: "SMOKE GRENADE",
                        description: "Place a Blast 2 smoke zone within Range 5.",
                        icon: "fas fa-smog",
                        centerLabel: "Smoke",
                        expires: { on: 'ownerTurnEnd', turns: 2 },
                        deferCreate: true,
                        onConfirm: async (spots) =>
                        {
                            if (spots[0])
                                await api.playGrenadeFX(reactorToken, spots[0], { kind: 'smoke', size: 5 });
                        }
                    });
                    return;
                }

                const mine = triggerData.triggeringToken;
                const walker = canvas.tokens.get(triggerData.extraData?.mineTriggeredBy) ?? null;
                const origin = walker && api.isTokenInCombat(walker) ? walker : reactorToken;
                const originTurn = game.combat?.combatant?.token?.id === origin.id;

                await api.playMineDetonationFX(mine, { kind: 'smoke', size: 7 });

                await api.placeZone(reactorToken, {
                    x: mine.center.x,
                    y: mine.center.y,
                    elevation: mine.document.elevation ?? 0,
                    size: 3,
                    type: "Burst",
                    tmacGraphics: api.smokeZoneGraphics(),
                    statusEffects: ["cover_soft"],
                    title: "SMOKE MINE",
                    icon: "fas fa-smog",
                    centerLabel: "Smoke",
                    expires: { on: 'ownerTurnEnd', originToken: origin, turns: originTurn ? 2 : 1 }
                });
            }
        }, {
            ...api.presets.ownDeploy(),
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                for (const mine of (triggerData.deployedTokens ?? []))
                {
                    if (mine?.actor?.system?.type !== 'Mine')
                        continue;

                    await api.addActorFlags(mine.actor, { mineDetectionDisposition: "FRIENDLY", mineFxDisabled: true });
                    await api.setActionOverlay(mine.actor, mine.actor.name, { range: [{ type: "Burst", val: 3 }], ignoresLineOfSight: true });
                }
            }
        }]
    },
};
