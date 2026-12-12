import { api } from '../../../../api.js';

export const items = {
    "npcf_volley_rainmaker": {
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                await api.addItemFlags(item, { hudRange: 20 });
            }
        }, {
            ...api.presets.ownActivation(),
            actionType: "Full Action",
            awaitActivationCompletion: true,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const damageVal = api.tierValue(reactorToken, [4, 6, 8]);

                const targets = await api.chooseToken(reactorToken, {
                    range: 20,
                    count: -1,
                    filter: token => api.hasLineOfSight(reactorToken, token),
                    filterWarning: "No line of sight",
                    title: "VOLLEY - RAINMAKER",
                    description: "Pick characters within Range 20 and line of sight.",
                    icon: item.img,
                    item,
                    originToken: reactorToken
                });

                if (!targets || !targets.length)
                    return;

                const wfx = game.modules.get("lancer-weapon-fx")?.api;

                if (wfx && globalThis.Sequencer)
                {
                    await Sequencer.Preloader.preloadForClients([
                        "modules/lancer-weapon-fx/soundfx/Missile_Launch.ogg",
                        "modules/lancer-weapon-fx/soundfx/Missile_Travel.ogg",
                        "jb2a.pack_hound_missile",
                        "jb2a.explosion.01.orange",
                        "modules/lancer-weapon-fx/soundfx/Missile_Impact.ogg"
                    ]);

                    const sequence = new Sequence();

                    for (let i = 0; i < targets.length; i++)
                    {
                        const target = targets[i];
                        sequence
                            .sound()
                            .file("modules/lancer-weapon-fx/soundfx/Missile_Launch.ogg")
                            .volume(wfx.getEffectVolume(0.5));
                        sequence
                            .sound()
                            .file("modules/lancer-weapon-fx/soundfx/Missile_Travel.ogg")
                            .volume(wfx.getEffectVolume(0.5))
                            .timeRange(700, 2000);
                        sequence
                            .effect()
                            .xray(wfx.isEffectIgnoreFogOfWar())
                            .aboveInterface(wfx.isEffectIgnoreLightingColoration())
                            .file("jb2a.pack_hound_missile")
                            .atLocation(reactorToken)
                            .stretchTo(target)
                            .name(`rainmakerImpact${i}`)
                            .waitUntilFinished(-3200);
                        sequence
                            .effect()
                            .xray(wfx.isEffectIgnoreFogOfWar())
                            .aboveInterface(wfx.isEffectIgnoreLightingColoration())
                            .file("jb2a.explosion.01.orange")
                            .atLocation(`rainmakerImpact${i}`)
                            .scale(0.8)
                            .zIndex(1)
                            .waitUntilFinished(-1300);
                        sequence
                            .sound()
                            .file("modules/lancer-weapon-fx/soundfx/Missile_Impact.ogg")
                            .volume(wfx.getEffectVolume(0.5))
                            .waitUntilFinished(-8500);
                    }

                    await sequence.play();
                }

                await api.executeSaveVsEffect(targets, {
                    stat: "AGI",
                    title: "Rainmaker - Agility Save",
                    origin: reactorToken,
                    cardTitle: "RAINMAKER - AGILITY SAVE",
                    cardDescription: (target) => `<b>${target.name}</b> takes <b>${damageVal} Explosive</b>, half on a successful Agility save.`,
                    halfDamageOnSave: { value: damageVal, type: "Explosive", title: `${item.name} - Rainmaker Volley` }
                });
            }
        }]
    },
};
