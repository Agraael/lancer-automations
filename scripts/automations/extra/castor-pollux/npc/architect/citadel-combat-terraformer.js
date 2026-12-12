import { api } from '../../../../api.js';
import { zoneGraphics } from '../../../../shared/shared.js';

const RIFT_ZONE_GRAPHICS = zoneGraphics({
    lineType: 1,
    lineColor: "#654321",
    fillColor: "#8b4513",
    fillOpacity: 0.35,
    fillTexture: "modules/jb2a_patreon/Library/Generic/Fire/ScorchedEarth_02_Black_800x800.webm",
    fillTextureOffsetAnimation: null,
    fillTextureScale: { x: 20, y: 10 },
    fillTextureSourceColor: true,
    fillTextureRotateWithTemplate: true
});

const SHARP_ZONE_GRAPHICS = zoneGraphics({
    lineType: 1,
    lineColor: "#8b4513",
    fillColor: "#ffb866",
    fillOpacity: 0.6,
    fillTexture: "modules/jb2a_patreon/Library/Generic/Ice/IceSpikesRadialLoop_01_Regular_White_1000x1000.webm",
    fillTextureOffsetAnimation: null,
    fillTextureScale: { x: 45, y: 45 }
});

export const items = {
    "cap_npc_architect_citadel_combat_terraformer": {
        itemType: "npc_feature",
        reactions: [
        // R0: onInit - inject four sub-actions
            {
                ...api.presets.setup(),
                onInit: async function (token, item, api)
                {
                    const sensors = token.actor.system.sensor_range;
                    await api.addExtraActions(item, [
                        { name: "Print",
                            activation: "Quick Action",
                            recharge: 4,
                            charged: true,
                            range: [{ val: 3, type: "Range" }],
                            detail: "Recharge 4+: Place up to 3 blocks of size 1 hard cover within Range 3, or one block of Size 2 cover." },
                        { name: "Rift",
                            activation: "Quick Action",
                            range: [{ val: 5, type: "Range" }, { val: 5, type: "Line" }],
                            detail: "Choose a Line 5 area in Range 5. At the start of its next turn the area collapses. Objects and terrain in the area are destroyed. Characters must pass an Agility save or become Immobilized and gain soft cover until they pass a Hull save as a quick action." },
                        { name: "Sharpen",
                            activation: "Quick Action",
                            range: [{ val: sensors, type: "Sensor" }, { val: 1, type: "Blast" }],
                            detail: "A Blast 1 area in Sensors becomes difficult terrain until the end of the scene or this action is used again. Characters that fall Prone in the area take {3/5/7} Kinetic damage." },
                        { name: "Tremor",
                            activation: "Quick Action",
                            range: [{ val: sensors, type: "Sensor" }, { val: 1, type: "Blast" }],
                            detail: "All characters in a Blast 1 area in Sensors must pass a Hull save or be knocked Prone. Objects and terrain in the area take 10 AP Kinetic damage." }
                    ]);
                }
            },
            // R0b: onActivation of base system - choice card for sub-actions
            {
                ...api.presets.ownActivation(),
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const extraActions = api.getItemFlags(item, 'extraActions') || [];

                    const chosenAction = await api.pickCard(extraActions, {
                        label: (action) => action.recharge ? `${action.name} ${action.charged !== false ? '▣' : '□'}` : action.name,
                        title: "CITADEL COMBAT TERRAFORMER",
                        description: "Choose an action:",
                        originToken: reactorToken
                    });

                    if (chosenAction)
                        await api.executeSimpleActivation(reactorToken.actor, { title: chosenAction.name, action: chosenAction, detail: chosenAction.detail ?? '' }, { item, freeUse: true });
                }
            },
            // R1: onActivation "Print" - place hard covers
            {
                ...api.presets.ownActivation(),
                reactionPath: "extraActions.Print",
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    await api.startChoiceCard({
                        title: "PRINT",
                        description: "Choose cover configuration:",
                        originToken: reactorToken,
                        choices: [
                            {
                                text: "3\u00d7 Size 1 Hard Cover",
                                callback: async () =>
                                {
                                    await api.spawnHardCover(reactorToken, {
                                        range: 3,
                                        count: 3,
                                        name: "Printed Cover",
                                        title: "PRINT",
                                        description: "Place Size 1 hard cover within Range 3."
                                    });
                                }
                            },
                            {
                                text: "1\u00d7 Size 2 Hard Cover",
                                callback: async () =>
                                {
                                    await api.spawnHardCover(reactorToken, {
                                        range: 3,
                                        count: 1,
                                        size: 2,
                                        name: "Printed Cover (Size 2)",
                                        title: "PRINT",
                                        description: "Place Size 2 hard cover within Range 3."
                                    });
                                }
                            }
                        ]
                    });
                }
            },
            // R2: onActivation "Rift" - place Line 5 zone
            {
                ...api.presets.ownActivation(),
                reactionPath: "extraActions.Rift",
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    await api.placeZone(reactorToken, {
                        range: 5,
                        size: 5,
                        type: "Line",
                        fillColor: "#8b4513",
                        borderColor: "#654321",
                        tmacGraphics: RIFT_ZONE_GRAPHICS,
                        title: "RIFT",
                        centerLabel: "Rift",
                        key: 'rift'
                    });
                }
            },
            // R3: onActivation "Sharpen" - Blast 1 difficult terrain
            {
                ...api.presets.ownActivation(),
                reactionPath: "extraActions.Sharpen",
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const sensors = reactorToken.actor.system.sensor_range;
                    const damage = api.tierValue(reactorToken, [3, 5, 7]);
                    await api.placeZone(reactorToken, {
                        range: sensors,
                        size: 1,
                        type: "Blast",
                        fillColor: "#A0522D",
                        borderColor: "#8B4513",
                        difficultTerrain: { movementPenalty: 1, isFlatPenalty: true },
                        tmacGraphics: SHARP_ZONE_GRAPHICS,
                        title: "SHARPEN",
                        description: `Blast 1 difficult terrain. Prone characters take ${damage} Kinetic.`,
                        centerLabel: "Sharp",
                        key: 'sharpen',
                        replace: true
                    });
                }
            },
            // R3b: onStatusApplied - Sharpen prone damage
            {
                triggers: ["onStatusApplied"],
                triggerSelf: true,
                triggerOther: true,
                autoActivate: true,
                outOfCombat: true,
                ...api.presets.codeInstead(),
                evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    if (triggerData.statusId !== 'prone' || api.hasMovementTrait(triggerData.triggeringToken, 'terrain_immunity'))
                        return false;
                    return api.findZones(reactorToken, 'sharpen')
                        .some(zone => api.tokensInTemplate(zone).some(token => token.id === triggerData.triggeringToken?.id));
                },
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const damage = api.tierValue(reactorToken, [3, 5, 7]);
                    await api.asOwner(reactorToken).executeDamageRoll(reactorToken, [triggerData.triggeringToken], damage, "Kinetic", "Sharpen - Prone Damage");
                }
            },
            // R4: onActivation "Tremor" - Blast 1, Hull saves, Prone + AP
            {
                ...api.presets.ownActivation(),
                reactionPath: "extraActions.Tremor",
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const isCharacter = (token) => token?.actor?.type !== 'deployable';

                    const outcome = await api.openForceCheckCard({
                        tokenA: reactorToken,
                        skill: "HULL",
                        range: [{ val: reactorToken.actor.system.sensor_range, type: "Range" }, { val: 1, type: "Blast" }],
                        saveVs: reactorToken,
                        filter: isCharacter,
                        against: ['prone'],
                        title: "TREMOR",
                        description: '<span class="la-card-stakes-fail">Fail:</span> Prone · Objects and terrain take 10 AP Kinetic'
                    });

                    const failed = (outcome?.results ?? []).filter(entry => entry.completed && !entry.passed).map(entry => entry.token);
                    if (failed.length > 0)
                        await api.applyEffectsToTokens({ tokens: failed, effectNames: ['prone'] });

                    // 10 AP Kinetic to all deployables in one roll
                    const deployables = (outcome?.targets ?? []).filter(token => !isCharacter(token));

                    if (deployables.length > 0)
                    {
                        await api.executeDamageRoll(
                            reactorToken, deployables, 10, "Kinetic",
                            "Tremor - Objects & Terrain", { ap: true, area: outcome?.area }
                        );
                    }
                }
            },
            // R5: onTurnStart - Rift collapse
            {
                ...api.presets.selfTrigger(["onTurnStart"]),
                evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    return api.findZones(reactorToken, 'rift').length > 0;
                },
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    for (const templateDoc of api.findZones(reactorToken, 'rift'))
                    {
                        const contained = api.tokensInTemplate(templateDoc);
                        const characters = contained.filter(t => t.actor.type !== 'deployable');
                        const deployables = contained.filter(t => t.actor.type === 'deployable');

                        // Destroy deployables (HP to 0)
                        for (const dep of deployables)
                            await dep.actor.update({ "system.hp.value": 0 });

                        await api.executeSaveVsEffect(characters, {
                            stat: "AGI",
                            title: "Rift Collapse - Agility Save",
                            origin: reactorToken,
                            cardTitle: "RIFT COLLAPSE - AGILITY SAVE",
                            cardDescription: (target) => `<b>${target.name}</b> must pass an Agility save or become Immobilized with soft cover until they pass a Hull save (Quick Action).`,
                            effects: ['immobilized', 'cover_soft'],
                            note: "",
                            duration: { label: 'unlimited' },
                            extraFlags: {
                                riftSourceId: reactorToken.id,
                                grantActions: [{
                                    name: "Break Free (Rift)",
                                    activation: "Quick",
                                    detail: "Make a Hull save to end the Rift's Immobilized and soft cover."
                                }]
                            }
                        });

                        ChatMessage.create({
                            content: `<b>${reactorToken.name} - RIFT COLLAPSE</b><br>Objects and terrain in the Rift area are destroyed.`,
                            speaker: ChatMessage.getSpeaker({ token: reactorToken })
                        });
                        await templateDoc.delete();
                    }
                }
            },
            {
                ...api.presets.selfTrigger(["onExitCombat"]),
                evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    return api.findZones(reactorToken, 'sharpen').length > 0;
                },
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    for (const templateDoc of api.findZones(reactorToken, 'sharpen'))
                        await templateDoc.delete();
                }
            }]
    },
};

export const generals = {
    "Break Free (Rift)": {
        ...api.presets.ownActivation(),
        actionType: "Quick Action",
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const rift = reactorToken.actor?.effects?.find(effect => api.getLAFlags(effect)?.riftSourceId);

            if (!rift)
            {
                ui.notifications.warn(game.i18n.format('LA.notify.noRiftToBreak', { name: reactorToken.name }));
                return;
            }

            const riftSourceId = api.getLAFlags(rift).riftSourceId;
            await api.executeSaveVsEffect([reactorToken], {
                stat: "HULL",
                title: "Rift - Hull Save",
                origin: canvas.tokens.get(riftSourceId) ?? 10,
                cardTitle: "RIFT - HULL SAVE",
                cardDescription: (target) => `<b>${target.name}</b> makes a Hull save to break free from the Rift.`,
                onPass: (target) => api.removeEffectsByNameFromTokens({
                    tokens: [target],
                    effectNames: ['immobilized', 'cover_soft'],
                    extraFlags: { riftSourceId }
                })
            });
        }
    },
};
