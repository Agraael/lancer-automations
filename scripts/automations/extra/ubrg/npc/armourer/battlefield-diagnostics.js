import { api } from '../../../../api.js';

export const items = {
    "ubrg_npcf_battlefield_diagnostics_armourer": {
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.ownActivation(),
            actionType: "Quick Action",
            frequency: "Unlimited",
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const chosen = await api.chooseToken(reactorToken, {
                    range: 1,
                    count: 1,
                    includeSelf: false,
                    disposition: 'friendly',
                    filter: token => api.getWeapons(token).length > 0,
                    filterWarning: "No weapons",
                    title: "BATTLEFIELD DIAGNOSTICS",
                    description: "Choose an adjacent ally.",
                    icon: "fas fa-wrench"
                });

                const target = chosen?.[0];
                if (!target)
                    return;

                const weapons = api.getWeapons(target);
                const tagsOf = new Map();

                for (const weapon of weapons)
                    tagsOf.set(weapon.id, new Map((await api.getItemTags_WithBonus(weapon, target.actor)).map(tag => [tag.lid, Number(tag.val) || 0])));

                const unloadedWeapons = weapons.filter(weapon => tagsOf.get(weapon.id).has("tg_loading") && weapon.system.loaded === false);
                const ordnanceWeapons = weapons.filter(weapon => tagsOf.get(weapon.id).has("tg_ordnance"));

                const allowedTags = [
                    { id: "tg_ap", name: "Armor Piercing", val: 0 },
                    { id: "tg_seeking", name: "Seeking", val: 0 },
                    { id: "tg_reliable", name: "Reliable", val: 2 },
                    { id: "tg_knockback", name: "Knockback", val: 3 }
                ];

                const actionChoices = [];

                if (unloadedWeapons.length > 0)
                {
                    actionChoices.push({
                        text: "Reload a Loading Weapon",
                        icon: "fas fa-sync",
                        callback: async () =>
                        {
                            await api.reloadOneWeapon(target);
                        }
                    });
                }

                if (ordnanceWeapons.length > 0)
                {
                    actionChoices.push({
                        text: "Remove Ordnance",
                        icon: "fas fa-minus-circle",
                        callback: async () =>
                        {
                            const chosenWeapon = await api.pickItem(ordnanceWeapons, {
                                title: "CHOOSE WEAPON",
                                description: "Select which weapon loses Ordnance:",
                                icon: "fas fa-minus-circle",
                                formatText: (w) => `Remove Ordnance from ${w.name}`
                            });

                            if (chosenWeapon)
                            {
                                await api.addGlobalBonus(target.actor, {
                                    type: "tag",
                                    tagId: "tg_ordnance",
                                    name: "Remove Ordnance",
                                    removeTag: true,
                                    itemId: chosenWeapon.id
                                }, { duration: "end", origin: target });
                                ui.notifications.info(game.i18n.format('LA.notify.weaponLosesOrdnance', { name: target.name, weapon: chosenWeapon.name }));
                            }
                        }
                    });
                }

                for (const tag of allowedTags)
                {
                    const eligibleWeapons = weapons.filter((weapon) =>
                    {
                        const tags = tagsOf.get(weapon.id);
                        return !tags.has(tag.id) || (tag.val > 0 && tags.get(tag.id) < tag.val);
                    });

                    if (eligibleWeapons.length > 0)
                    {
                        const tagDisplayName = tag.val ? `${tag.name} ${tag.val}` : tag.name;
                        actionChoices.push({
                            text: `Add ${tagDisplayName}`,
                            icon: "fas fa-tag",
                            callback: async () =>
                            {
                                const chosenWeapon = await api.pickItem(eligibleWeapons, {
                                    title: "CHOOSE WEAPON",
                                    description: `Select which weapon gains ${tagDisplayName}:`,
                                    icon: "fas fa-tag",
                                    formatText: (w) => `Add ${tagDisplayName} to ${w.name}`
                                });

                                if (chosenWeapon)
                                {
                                    await api.addGlobalBonus(target.actor, {
                                        type: "tag",
                                        tagId: tag.id,
                                        tagName: tag.name,
                                        name: `Battlefield Diagnostics`,
                                        tagMode: tag.val ? "at_least" : "add",
                                        val: tag.val ? String(tag.val) : "",
                                        itemId: chosenWeapon.id
                                    }, { duration: "end", origin: target });
                                    ui.notifications.info(game.i18n.format('LA.notify.weaponGainsTag', { name: target.name, weapon: chosenWeapon.name, tag: tagDisplayName }));
                                }
                            }
                        });
                    }
                }

                if (actionChoices.length === 0)
                {
                    ui.notifications.info(game.i18n.format('LA.notify.noWeaponsToCalibrate', { name: target.name }));
                    return;
                }

                await api.startChoiceCard({
                    title: "BATTLEFIELD DIAGNOSTICS",
                    description: `Choose an upgrade for ${target.name}'s weapons:`,
                    choices: actionChoices,
                    icon: "fas fa-wrench"
                });
            }
        }]
    },
};
