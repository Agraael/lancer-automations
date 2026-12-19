import * as actionFX from '../fx/actionFX.js';
import { gainAction, weaponSkirmishable } from '../tools/misc-tools.js';
import { grantQuickOnly } from '../combat/action-extras.js';
import { getModuleSetting } from '../tools/settings-utils.js';
import { getLAFlags } from '../tools/flag-utils.js';
import { deleteRouted } from '../tools/routed-update.js';
import { MODULE_ID } from '../tools/constants.js';
import { applyStandingUp } from '../tools/movement-tools.js';
import { resolveGrantedActionRange } from '../interactive/action-overlays.js';
import { deployableSettings } from '../interactive/deployable-settings.js';
import { localize, localizeFormat } from '../tools/string-utils.js';
import { isOverwatchSpent } from '../combat/overwatch.js';
import { laSequence } from '../fx/sequence.js';

const CODE_INSTEAD = /** @type {const} */ ({ activationType: "code", activationMode: "instead" });

const REVEAL_HIDDEN_PART = /** @type {const} */ ({
    effectDescription: "You lose HIDDEN after you attack, take a hostile action, Boost or take a reaction. Dismiss this if a talent or system keeps you hidden.",
    actionType: "Automation",
    frequency: "Unlimited",
    triggerSelf: true,
    triggerOther: false,
    autoActivate: false,
    outOfCombat: false,
    reminderAudience: "owner",
    reminderButton: "LA.hide.reveal",
    ...CODE_INSTEAD,
    activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
    {
        await api.revealHidden(reactorToken, triggerData.actionName ?? '');
    }
});

function overwatchWeaponRules(api, reactorToken, mover)
{
    const distance = mover ? api.getTokenDistance(reactorToken, mover) : 0;

    const isOrdnance = (weapon) =>
        [...(weapon.system?.active_profile?.tags ?? []), ...(weapon.system?.all_base_tags ?? []), ...(weapon.system?.tags ?? [])]
            .some(tag => tag.lid === 'tg_ordnance');

    const weaponFilter = (weapon) =>
    {
        if (isOrdnance(weapon))
            return false;
        if (distance <= 0)
            return true;

        const ranges = api.getMaxWeaponRanges_WithBonus(weapon);
        return (ranges.Threat || 1) >= distance;
    };

    const filterReason = weapon => localize(isOrdnance(weapon) ? 'LA.choiceCard.ordnanceNoOverwatch' : 'LA.choiceCard.outOfThreat');
    return { weaponFilter, filterReason };
}

async function pickOverwatchWeapon(reactorToken, mover)
{
    const api = game.modules.get(MODULE_ID).api;
    const { weaponFilter, filterReason } = overwatchWeaponRules(api, reactorToken, mover);

    const fire = await api.startChoiceCard({
        title: localize('LA.dialogTitle.overwatchCaps'),
        icon: api.getActivationIcon("reaction"),
        description: localizeFormat('LA.reaction.overwatchPrompt', { mover: mover.name, reactor: reactorToken.name }),
        originToken: reactorToken,
        relatedToken: mover,
        choices: [
            { text: localize('LA.tokenHud.label.skirmish'), icon: 'modules/lancer-automations/icons/skirmish.svg' },
            { text: "Let pass", icon: "fas fa-times" }
        ]
    });

    if (fire?.choiceIdx !== 0)
        return null;

    const groups = await api.choseFiringOrder(reactorToken.actor, {
        title: 'SKIRMISH',
        originToken: reactorToken,
        relatedToken: mover,
        filterPredicate: weapon => weaponSkirmishable(weapon) && weaponFilter(weapon),
        filterReason: weapon => (weaponSkirmishable(weapon) ? filterReason(weapon) : localize('LA.choiceCard.barrageOnly')),
    });

    const first = groups?.[0]?.[0];
    if (!first)
        return null;

    const mountIndex = (reactorToken.actor.system?.loadout?.weapon_mounts ?? []).findIndex(mount => (mount.slots ?? []).some(slot => (slot.weapon?.value?.id ?? slot.weapon?.id) === first.id));
    return mountIndex >= 0 ? { mountIndex, firstWeaponId: first.id } : { weaponId: first.id };
}

async function joinMechCombat(pilotTokenDoc, mechToken)
{
    const combatant = mechToken?.combatant;
    const combat = combatant?.combat ?? combatant?.parent;

    if (!pilotTokenDoc || !combat || pilotTokenDoc.inCombat)
        return;

    if (combat.isOwner)
        await pilotTokenDoc.toggleCombatant({ active: true, combat });
    else
        game.socket.emit(`module.${MODULE_ID}`, { action: 'joinCombat', payload: { sceneId: pilotTokenDoc.parent.id, tokenId: pilotTokenDoc.id, combatId: combat.id } });
}

const externalItemAutomations = {};
const externalGeneralAutomations = {};

export function registerExternalItemAutomations(automations)
{
    Object.assign(externalItemAutomations, automations);
    Hooks.callAll('lancer-automations.clearCaches');
}

export function registerExternalGeneralAutomations(automations)
{
    Object.assign(externalGeneralAutomations, automations);
    Hooks.callAll('lancer-automations.clearCaches');
}

export function getDefaultItemAutomationRegistry()
{
    const builtInDefaults = {
        "ms_custom_paint_job": {
            category: "LA - Item (v2 LCP)/Core/Mech/GMS/System",
            itemType: "mech_system",
            reactions: [{
                name: "Custom Paint Job",
                triggers: ["onPreStructure"],
                triggerSelf: true,
                triggerOther: false,
                outOfCombat: true,
                autoActivate: true,
                awaitActivationCompletion: true,
                ...CODE_INSTEAD,
                evaluate: function (triggerType, triggerData, reactorToken, item)
                {
                    return triggerData.triggeringToken?.id === reactorToken.id
                        && !item.system?.destroyed && !item.system?.disabled;
                },
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const preConfirm = async () =>
                    {
                        const result = await api.startChoiceCard({
                            title: localize('LA.dialogTitle.customPaintJob'),
                            item,
                            originToken: reactorToken,
                            choices: [
                                { text: "Use",
                                    icon: "fas fa-dice-d6",
                                    callback: async () =>
                                    {} },
                                { text: "Skip",
                                    icon: "fas fa-times",
                                    callback: async () =>
                                    {} }
                            ]
                        });

                        if (result?.choiceIdx !== 0)
                            return false;

                        const roll = await new Roll("1d6").evaluate();
                        await roll.toMessage({
                            speaker: ChatMessage.getSpeaker({ actor: reactorToken.actor }),
                            flavor: `<b>Custom Paint Job</b>`
                        });
                        if (roll.total >= 6)
                            return true;
                        ChatMessage.create({
                            speaker: ChatMessage.getSpeaker({ actor: reactorToken.actor }),
                            content: localizeFormat('LA.reaction.paintJobFailed', { roll: roll.total })
                        });
                        return false;
                    };

                    const postChoice = async () =>
                    {
                        await item.update({ "system.disabled": true });
                        await reactorToken.actor.update({ "system.hp.value": 1 });
                        ChatMessage.create({
                            speaker: ChatMessage.getSpeaker({ actor: reactorToken.actor }),
                            content: localize('LA.reaction.content.customPaintJobSuccessTheHit')
                        });
                    };

                    triggerData.cancelStructure(
                        "Custom Paint Job - scratched the paint.",
                        "CUSTOM PAINT JOB", false,
                        null, preConfirm, postChoice,
                        { item, originToken: reactorToken }
                    );
                }
            }]
        }
    };

    // Limitless (Ultra/Veteran): grants the "Overcharge (NPC)" extra action.
    /** @type {AutomationGroup} */
    const limitlessOvercharge = {
        category: "NPC",
        itemType: "npc_feature",
        reactions: [{
            triggers: [],
            triggerSelf: false,
            triggerOther: false,
            autoActivate: false,
            activationType: "none",
            onInit: async function (token, item, api)
            {
                if (!api || !item)
                    return;
                await api.addExtraActions(item, [{
                    name: "Overcharge (NPC)",
                    activation: "Free",
                    icon: "systems/lancer/assets/icons/overcharge.svg",
                    detail: item.system.effect
                }]);
            }
        }]
    };

    builtInDefaults["npcf_limitless_ultra"] = { ...limitlessOvercharge, category: "LA - Item (v2 LCP)/Core/NPC/Ultra" };
    builtInDefaults["npcf_limitless_veteran"] = { ...limitlessOvercharge, category: "LA - Item (v2 LCP)/Core/NPC/Veteran" };
    builtInDefaults["npc-rebake_npcf_limitless_ultra"] = { ...limitlessOvercharge, category: "LA - Item (v2 LCP)/NPC Rebake/NPC/Ultra" };
    builtInDefaults["npc-rebake_npcf_limitless_veteran"] = { ...limitlessOvercharge, category: "LA - Item (v2 LCP)/NPC Rebake/NPC/Veteran" };

    /** @type {AutomationGroup} */
    const treadsOrHover = {
        category: "NPC",
        itemType: "npc_feature",
        reactions: [{
            triggers: [],
            triggerSelf: false,
            triggerOther: false,
            autoActivate: false,
            activationType: "none",
            onInit: async function (token, item, api)
            {
                if (!api || !item)
                    return;

                const legacySurefoot = /** @type {any[]} */ (Array.from(item.effects ?? []))
                    .filter(effect => getLAFlags(effect)?.isItemTemplate === true && getLAFlags(effect)?.treadsOrHoverSourceId);

                if (legacySurefoot.length)
                    await item.deleteEmbeddedDocuments("ActiveEffect", legacySurefoot.map(effect => effect.id));

                await api.ensureLinkedBonus({
                    items: [item],
                    bonusData: { id: 'treads-or-hover', name: "Treads or Hover", type: 'movement', subtype: 'surefoot' },
                    addOptions: { duration: 'constant' }
                });
            }
        }]
    };

    builtInDefaults["npcf_treads_or_hover_vehicle"] = { ...treadsOrHover, category: "LA - Item (v2 LCP)/Core/NPC/Vehicle" };

    /** @type {AutomationGroup} */
    const limitedMeleeAttacks = {
        category: "NPC",
        itemType: "npc_feature",
        reactions: [{
            triggers: [],
            triggerSelf: false,
            triggerOther: false,
            autoActivate: false,
            activationType: "none",
            onInit: async function (token, item, api)
            {
                await api.lockActorAction(item, "Grapple");
                await api.lockActorAction(item, "Improvised Attack");
            }
        }]
    };

    builtInDefaults["npcf_limited_melee_attacks_ship"] = { ...limitedMeleeAttacks, category: "LA - Item (v2 LCP)/Core/NPC/Ship" };
    builtInDefaults["npcf_limited_melee_vehicle"] = { ...limitedMeleeAttacks, category: "LA - Item (v2 LCP)/Core/NPC/Vehicle" };

    /** @type {AutomationGroup} */
    const noManipulators = {
        category: "NPC",
        itemType: "npc_feature",
        reactions: [{
            triggers: [],
            triggerSelf: false,
            triggerOther: false,
            autoActivate: false,
            activationType: "none",
            onInit: async function (token, item, api)
            {
                await api.lockActorAction(item, "Grapple");
                await api.lockActorAction(item, "Handle");
            }
        }]
    };

    builtInDefaults["npcf_no_manipulators_ship"] = { ...noManipulators, category: "LA - Item (v2 LCP)/Core/NPC/Ship" };
    builtInDefaults["npcf_no_manipulators_vehicle"] = { ...noManipulators, category: "LA - Item (v2 LCP)/Core/NPC/Vehicle" };

    /** @type {AutomationGroup} */
    const limitedHandling = {
        category: "NPC",
        itemType: "npc_feature",
        reactions: [{
            triggers: ["onInitActivation"],
            triggerSelf: true,
            triggerOther: false,
            autoActivate: true,
            outOfCombat: true,
            awaitActivationCompletion: true,
            checkReaction: false,
            ...CODE_INSTEAD,
            evaluate: function (triggerType, triggerData)
            {
                return triggerData.actionName === 'Standing Up';
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                triggerData.cancelAction(
                    "Limited Handling: no adjacent ally to clear Prone.",
                    "LIMITED HANDLING",
                    false,
                    api.getTokenOwnerUserId(reactorToken),
                    async () =>
                    {
                        const ask = await api.askCard({
                            title: localize('LA.dialogTitle.limitedHandling'),
                            description: localizeFormat('LA.reaction.limitedHandlingPrompt', { name: reactorToken.name }),
                            item,
                            originToken: reactorToken,
                            owner: reactorToken,
                            yesText: "Ally adjacent",
                            yesIcon: "fas fa-user-check",
                            noText: "No ally"
                        });

                        return !ask.confirmed;
                    }
                );
            }
        }, {
            triggers: [],
            triggerSelf: false,
            triggerOther: false,
            autoActivate: false,
            activationType: "none",
            onInit: async function (token, item, api)
            {
                if (!api || !item)
                    return;

                await api.ensureLinkedBonus({
                    items: [item],
                    bonusData: { id: 'limited-handling', name: "Limited Handling", type: 'movement', subtype: 'straight_line' },
                    addOptions: { duration: 'constant' }
                });
            }
        }]
    };

    builtInDefaults["npcf_limited_handling_vehicle"] = { ...limitedHandling, category: "LA - Item (v2 LCP)/Core/NPC/Vehicle" };

    const _veterancyBonuses = (item, api) => api.getLinkedBonuses(item).filter(template => template.addOptions?.veterancyBonus === true);

    const _clearVeterancy = async (item, api) =>
    {
        for (const template of _veterancyBonuses(item, api))
            await api.unlinkBonusFromItem({ items: [item], templateId: template.id });
    };

    const _pickVeterancy = async (reactorToken, item, api, current) =>
    {
        const skills = [
            { text: "Hull", icon: "cci cci-hull", rollType: "hull" },
            { text: "Agility", icon: "cci cci-agility", rollType: "agility" },
            { text: "Systems", icon: "cci cci-systems", rollType: "systems" },
            { text: "Engineering", icon: "cci cci-engineering", rollType: "engineering" }
        ];

        const choices = skills.map(skill => ({
            text: skill.text,
            icon: skill.icon,
            callback: async () =>
            {
                await _clearVeterancy(item, api);
                await api.linkBonusToItem({
                    items: [item],
                    bonusData: {
                        name: `Veterancy (${skill.text})`,
                        val: 1,
                        type: "accuracy",
                        rollTypes: [skill.rollType]
                    },
                    addOptions: { duration: 'constant', veterancyBonus: true, veterancySkill: skill.text }
                });
            }
        }));

        await api.startChoiceCard({
            title: localize('LA.dialogTitle.veterancy'),
            description: current
                ? `Currently <b>${current}</b>. Choose a new skill for ${reactorToken.name}:`
                : `Choose a skill for ${reactorToken.name}:`,
            choices,
            originToken: reactorToken,
            owner: reactorToken,
            item,
            icon: "cci cci-rank-veteran"
        });
    };

    /** @type {AutomationGroup} */
    const veterancyVeteran = {
        category: "NPC",
        itemType: "npc_feature",
        reactions: [{
            triggers: ["onEnterCombat"],
            triggerSelf: true,
            triggerOther: false,
            autoActivate: true,
            ...CODE_INSTEAD,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                return !_veterancyBonuses(item, api).length;
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await _pickVeterancy(reactorToken, item, api, null);
            }
        }, {
            triggers: ["onActivation"],
            onlyOnSourceMatch: true,
            triggerSelf: true,
            triggerOther: false,
            outOfCombat: true,
            autoActivate: true,
            ...CODE_INSTEAD,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const current = _veterancyBonuses(item, api)[0]?.addOptions?.veterancySkill ?? null;
                await _pickVeterancy(reactorToken, item, api, current);
            }
        }, {
            triggers: ["onExitCombat"],
            triggerSelf: true,
            triggerOther: false,
            autoActivate: true,
            ...CODE_INSTEAD,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await _clearVeterancy(item, api);
            }
        }]
    };

    builtInDefaults["npcf_veterancy_veteran"] = { ...veterancyVeteran, category: "LA - Item (v2 LCP)/Core/NPC/Veteran" };
    builtInDefaults["npc-rebake_npcf_veterancy_veteran"] = { ...veterancyVeteran, category: "LA - Item (v2 LCP)/NPC Rebake/NPC/Veteran" };

    return { ...(getModuleSetting('enableLaSossisDefault') === false ? {} : builtInDefaults), ...externalItemAutomations };
}

export function getDefaultGeneralAutomationRegistry()
{
    const builtInDefaults = {
        "Overwatch": {
            category: "LA - General",
            reactions: [{
                comments: "Reaction Skirmish",
                triggers: ["onMove"],
                triggerDescription: "A hostile character starts any movement inside one of your weapons' THREAT",
                effectDescription: "Trigger OVERWATCH, immediately using that weapon to SKIRMISH against that character as a reaction, before they move",
                isReaction: true,
                triggerOther: true,
                actionType: "Reaction",
                outOfCombat: false,
                enabled: false,
                frequency: "1/Round",
                requireCanProvoke: true,
                evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const mover = triggerData.triggeringToken;
                    if (!mover)
                        return false;
                    return api.checkOverwatchCondition(reactorToken, mover, triggerData.startPos);
                },
                ...CODE_INSTEAD,
                activationCode: function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    api.executeSimpleActivation(reactorToken.actor, {
                        title: "Overwatch",
                        action: {
                            name: "Overwatch",
                            activation: "Reaction",
                        },
                        detail: localize('LA.reaction.overwatchDetail')
                    });
                }
            }, {
                comments: "Overwatch v2",
                triggers: ["onPreMove"],
                triggerSelf: false,
                triggerOther: true,
                outOfCombat: false,
                enabled: false,
                actionType: "Reaction",
                frequency: "1/Round",
                isReaction: true,
                checkReaction: true,
                requireCanProvoke: true,
                autoActivate: true,
                awaitActivationCompletion: true,
                ...CODE_INSTEAD,
                evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const mover = triggerData.triggeringToken;
                    if (!mover)
                        return false;
                    if (triggerData.moveInfo?.isInvoluntary || isOverwatchSpent(reactorToken))
                        return false;
                    if (api.isFriendly(reactorToken, mover))
                        return false;

                    const ranges = api.getMaxWeaponRanges_WithBonus(reactorToken);
                    const maxThreat = ranges.Threat || 1;
                    const distance = api.getTokenDistance(reactorToken, mover);

                    if (distance < 1 || maxThreat < distance)
                        return false;
                    return !getModuleSetting('lancerLos') || api.hasLineOfSight(reactorToken, mover);
                },
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const mover = triggerData.triggeringToken;
                    if (!mover)
                        return;

                    const preConfirm = async () =>
                    {
                        const fireWith = await api.asOwner(reactorToken, {
                            title: localize('LA.dialogTitle.overwatchCaps'),
                            description: localizeFormat('LA.reaction.overwatchPrompt', { mover: mover.name, reactor: reactorToken.name }),
                            relatedToken: mover
                        }).pickOverwatchWeapon(reactorToken, mover);

                        if (fireWith)
                        {
                            await triggerData.startRelatedFlowToReactor(null, { moverTokenId: mover.id, ...fireWith });
                            await api.startChoiceCard({
                                title: localizeFormat('LA.dialogTitle.waitingOverwatch', { name: reactorToken.name.toUpperCase() }),
                                description: localizeFormat('LA.reaction.overwatchWaiting', { reactor: reactorToken.name, mover: mover.name }),
                                originToken: reactorToken,
                                icon: api.getActivationIcon("reaction"),
                                relatedToken: mover,
                                owner: reactorToken,
                                choices: [{ text: "Finished", icon: "fas fa-check" }]
                            });
                        }

                        return false;
                    };

                    const postChoice = async () =>
                    {};

                    triggerData.cancelTriggeredMove?.(
                        `<b>${reactorToken.name}</b> triggers Overwatch against <b>${mover.name}</b>.`,
                        true,
                        api.getTokenOwnerUserId(mover),
                        preConfirm,
                        postChoice,
                        { originToken: reactorToken, relatedToken: mover }
                    );
                }
            }, {
                comments: "Overwatch v2",
                triggers: ["onActivation"],
                triggerSelf: true,
                triggerOther: false,
                outOfCombat: true,
                enabled: false,
                actionType: "Reaction",
                frequency: "Other",
                autoActivate: true,
                onlyOnSourceMatch: true,
                ...CODE_INSTEAD,
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const extra = triggerData.extraData ?? {};
                    const moverId = extra.moverTokenId ?? null;
                    const mover = moverId ? canvas.tokens.get(moverId) ?? null : null;
                    const { weaponFilter, filterReason } = overwatchWeaponRules(api, reactorToken, mover);
                    const weaponItem = extra.weaponId ? reactorToken.actor.items.get(extra.weaponId) : null;

                    const bypassMount = extra.mountIndex == null
                        ? (weaponItem ? { slots: [{ weapon: { value: weaponItem } }] } : null)
                        : reactorToken.actor.system?.loadout?.weapon_mounts?.[extra.mountIndex] ?? null;

                    const firstWeapon = extra.firstWeaponId ? reactorToken.actor.items.get(extra.firstWeaponId) : null;
                    await api.executeSkirmish(reactorToken.actor, bypassMount, mover, weaponFilter, { noFX: true, asReaction: true, filterReason, firstWeapon });
                }
            }]
        },
        "Brace": {
            category: "LA - General",
            reactions: [{
                triggers: ["onPreDamage"],
                triggerDescription: "You are hit by an attack and damage is about to be rolled.",
                effectDescription: "You count as having RESISTANCE to all damage, burn, and heat from the triggering attack, and until the end of your next turn, all other attacks against you are made at +1 difficulty. Due to the stress of bracing, you cannot take reactions until the end of your next turn and on that turn, you can only take one quick action – you cannot OVERCHARGE, move normally, take full actions, or take free actions.",
                actionType: "Reaction",
                frequency: "Other",
                isReaction: true,
                checkReaction: true,
                triggerOther: true,
                triggerSelf: false,
                evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    if (reactorToken.actor?.type !== 'mech')
                        return false;
                    if (!triggerData.targets?.some(target => target?.id === reactorToken.id))
                        return false;
                    if (api.findEffectOnToken(reactorToken, "brace"))
                        return false;

                    const flowData = triggerData.flowState?.data;
                    const currentHP = reactorToken.actor?.system?.hp?.value ?? 0;

                    const hitResult = flowData?.hit_results?.find(result => result.target?.id === reactorToken.id);

                    if (hitResult && !hitResult.hit && !hitResult.crit)
                    {
                        const reliableVal = Number(flowData?.reliable_val) || 0;
                        return reliableVal > 0 && reliableVal >= currentHP / 2;
                    }

                    let damageEntries = [...(flowData?.damage ?? []), ...(flowData?.bonus_damage ?? [])];
                    const weapon = triggerData.weapon;

                    if (damageEntries.length === 0 && weapon)
                    {
                        if (weapon.type === 'npc_feature')
                            damageEntries = weapon.system?.damage?.[(triggerData.triggeringToken?.actor?.system?.tier || 1) - 1] ?? [];
                        else
                            damageEntries = weapon.system?.active_profile?.damage ?? weapon.system?.damage ?? [];
                    }

                    let maxDamage = 0;

                    for (const dmg of damageEntries)
                    {
                        try
                        {
                            maxDamage += new Roll(String(dmg.val ?? 0)).evaluateSync({ maximize: true }).total ?? 0;
                        }
                        catch
                        {
                            maxDamage += Number(dmg.val) || 0;
                        }
                    }

                    return maxDamage >= currentHP / 2;
                },
                ...CODE_INSTEAD,
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    await api.executeSimpleActivation(reactorToken.actor, {
                        title: "Brace",
                        action: {
                            name: "Brace",
                            activation: "Reaction",
                        },
                        detail: localize('LA.reaction.youCountAsHavingResistanceTo')
                    });
                }
            }, {
                triggers: ["onActivation"],
                comments: "Apply Brace Status",
                triggerDescription: "You are hit by an attack and damage has been rolled.",
                effectDescription: "You count as having RESISTANCE to all damage, burn, and heat from the triggering attack, and until the end of your next turn, all other attacks against you are made at +1 difficulty. Due to the stress of bracing, you cannot take reactions until the end of your next turn and on that turn, you can only take one quick action – you cannot OVERCHARGE, move normally, take full actions, or take free actions.",
                onlyOnSourceMatch: true,
                autoActivate: true,
                ...CODE_INSTEAD,
                actionType: "Reaction",
                frequency: "Other",
                isReaction: true,
                checkReaction: true,
                triggerSelf: true,
                triggerOther: false,
                outOfCombat: true,
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const validTokens = await api.applyEffectsToTokens({
                        tokens: [reactorToken],
                        effectNames: "brace",
                        note: "brace",
                        duration: { label: 'end', turns: 1, rounds: 0 }
                    });

                    if (!validTokens || validTokens.length === 0)
                        return;

                    const weaponFx = game.modules.get("lancer-weapon-fx");
                    if (!weaponFx?.active || typeof Sequencer === 'undefined')
                        return;

                    await Sequencer.Preloader.preloadForClients(["modules/lancer-weapon-fx/soundfx/PPC_Charge.ogg", "jb2a.shield.01.intro.blue", "modules/lancer-automations/FX/svg/Brace.svg"]);
                    validTokens.forEach(token =>
                    {
                        let sequence = laSequence()
                            .sound()
                            .file("modules/lancer-weapon-fx/soundfx/PPC_Charge.ogg")
                            .volume(weaponFx.api.getEffectVolume(0.7))
                            .effect()
                            .file("jb2a.shield.01.intro.blue")
                            .xray(true)
                            .scaleToObject(2)
                            .filter("Glow", { color: 0x4169E1 })
                            .playbackRate(1.3)
                            .atLocation(token)
                            .waitUntilFinished(-400)
                            .effect()
                            .file("modules/lancer-automations/FX/svg/Brace.svg")
                            .xray(true)
                            .attachTo(token, { align: "bottom-left", edge: "inner", offset: { x: -0.07, y: -0.07 }, gridUnits: true })
                            .scaleIn(0.01, 500)
                            .scale(0.09)
                            .scaleOut(0.01, 900)
                            .filter("Glow", { distance: 2, color: 0x000000 })
                            .aboveInterface()
                            .duration(3000)
                            .fadeIn(400)
                            .fadeOut(800);

                        sequence.play();
                    });
                }
            }, {
                triggers: ["onStatusApplied", "onStatusRemoved"],
                comments: "Add bonuses while Braced",
                autoActivate: true,
                ...CODE_INSTEAD,
                triggerSelf: true,
                triggerOther: false,
                outOfCombat: true,
                evaluate: function (triggerType, triggerData, reactorToken, item, activationName)
                {
                    return triggerData.statusId === 'brace';
                },
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const BRACE_BONUS_ID = 'brace-difficulty-applyToTargetter';
                    const BRACE_HALF_ID = 'brace-halfDamage-applyToTargetter';
                    const BRACE_RESIST_ID = 'brace-resistance';

                    if (triggerType === 'onStatusApplied')
                    {
                        await api.addConstantBonus(reactorToken.actor, {
                            id: BRACE_BONUS_ID,
                            name: "Brace",
                            type: "difficulty",
                            val: 1,
                            rollTypes: ["attack"],
                            applyToTargetter: true
                        });
                        await api.addConstantBonus(reactorToken.actor, {
                            id: BRACE_HALF_ID,
                            name: "Brace",
                            type: "target_modifier",
                            subtype: "half_damage",
                            rollTypes: ["damage"],
                            applyToTargetter: true
                        });
                        // Fallback for bracing after the roll: damageCalc reads it at apply time.
                        await api.addConstantBonus(reactorToken.actor, {
                            id: BRACE_RESIST_ID,
                            name: "Brace",
                            type: "resistance",
                            damageTypes: ["all", "heat", "infection"]
                        });
                    }
                    else if (triggerType === 'onStatusRemoved')
                        await api.removeConstantBonus(reactorToken.actor, bonus => [BRACE_BONUS_ID, BRACE_HALF_ID, BRACE_RESIST_ID].includes(bonus.id));
                }
            }, {
                triggers: ["onDamage"],
                comments: "Consume Brace resistance once it has halved a damage roll",
                autoActivate: true,
                ...CODE_INSTEAD,
                triggerSelf: false,
                triggerOther: true,
                outOfCombat: true,
                evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    if (triggerData.target?.id !== reactorToken.id)
                        return false;
                    if (!triggerData.flowState?.la_extraData?.bonusUsage?.candidates?.['brace-halfDamage-applyToTargetter'])
                        return false;
                    return api.getConstantBonuses(reactorToken.actor).some(bonus => ['brace-resistance', 'brace-halfDamage-applyToTargetter'].includes(bonus.id));
                },
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    await api.removeConstantBonus(reactorToken.actor, bonus => ['brace-halfDamage-applyToTargetter', 'brace-resistance'].includes(bonus.id));
                }
            }],
        },
        "Flight": {
            category: "LA - General",
            comments: "Prone Immunity / Falling Check",
            triggers: ["onStatusApplied", "onStructure", "onStress"],
            triggerDescription: "Protects flying characters from incompatible statuses and triggers saves on structure/stress.",
            effectDescription: "Flying grants immunity to Prone. Immobilized or Stunned removes Flying. Structure or Stress requires an AGILITY save or begin falling.",
            isReaction: false,
            checkReaction: false,
            autoActivate: true,
            triggerSelf: true,
            triggerOther: false,
            outOfCombat: true,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName)
            {
                const isFlying = reactorToken.actor?.effects.some(effect =>
                    effect.statuses?.has('flying') && !effect.disabled
                );

                if (!isFlying)
                    return false;

                if (triggerType === 'onStatusApplied')
                    return ['prone', 'immobilized', 'stunned'].includes(triggerData.statusId);
                if (triggerType === 'onStructure' || triggerType === 'onStress')
                    return true;
                return false;
            },
            ...CODE_INSTEAD,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                if (triggerType === 'onStatusApplied')
                {
                    if (triggerData.statusId === 'prone')
                        await api.triggerEffectImmunity(reactorToken, ["Prone"], "Flying");
                    else
                    {
                        const statusName = triggerData.statusId.charAt(0).toUpperCase() + triggerData.statusId.slice(1);
                        await api.startChoiceCard({
                            title: localizeFormat('LA.dialogTitle.flyingStatus', { status: statusName }),
                            description: localizeFormat('LA.reaction.flyingReceivedStatus', { name: reactorToken.name, status: statusName }),
                            originToken: reactorToken,
                            owner: reactorToken,
                            choices: [
                                {
                                    text: localize('LA.reaction.removeFlying'),
                                    icon: "fas fa-arrow-down",
                                    callback: async () =>
                                    {
                                        await api.removeEffectsByNameFromTokens({ tokens: [reactorToken], effectNames: ["Flying"], notify: true });
                                    }
                                },
                                { text: "Ignore", icon: "fas fa-times" }
                            ]
                        });
                    }
                }

                if (triggerType === 'onStructure' || triggerType === 'onStress')
                {
                    const label = triggerType === 'onStructure' ? 'Structure damage' : 'Stress';
                    await api.startChoiceCard({
                        title: localizeFormat('LA.dialogTitle.flyingStatus', { status: label }),
                        description: localizeFormat('LA.reaction.flyingTookDamage', { name: reactorToken.name, damage: label }),
                        originToken: reactorToken,
                        choices: [
                            {
                                text: localize('LA.reaction.rollAgiSave'),
                                icon: "fas fa-dice-d20",
                                callback: async () =>
                                {
                                    const result = await api.executeStatRoll(reactorToken.actor, "AGI", `AGILITY Save (${label} while Flying)`, 10, { sourceAction: "Flying", rollTypes: ['save'] });
                                    if (result.completed && !result.passed)
                                        await api.removeEffectsByNameFromTokens({ tokens: [reactorToken], effectNames: ["Flying"], notify: true });
                                }
                            },
                            { text: "Skip", icon: "fas fa-times" }
                        ]
                    });
                }
            }
        },
        "Lock On": {
            category: "LA - General",
            comments: "Apply Lock On Status",
            triggers: ["onActivation"],
            onlyOnSourceMatch: true,
            ...CODE_INSTEAD,
            actionType: "Quick Action",
            triggerSelf: true,
            triggerOther: false,
            autoActivate: true,
            outOfCombat: true,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const sensors = reactorToken?.actor?.system?.sensor_range ?? 10;
                const sensorRange = resolveGrantedActionRange(reactorToken?.actor, 'Lock On', sensors) ?? sensors;

                const targets = await api.chooseToken(reactorToken, {
                    range: sensorRange,
                    glow: 'sensor',
                    count: 1,
                    title: localize('LA.dialogTitle.lockOnSelectTarget'),
                    description: sensorRange !== sensors ? `Choose a target within Range ${sensorRange}` : `Choose a target within Sensors (${sensorRange})`,
                    filter: token => token.actor?.type !== 'deployable',
                });

                if (!targets || targets.length === 0)
                    return;

                await api.applyEffectsToTokens({
                    tokens: targets,
                    effectNames: ["lockon"],
                    note: "Lock On"
                });

                const weaponFx = game.modules.get("lancer-weapon-fx");
                if (!weaponFx?.active || typeof Sequencer === 'undefined')
                    return;

                await Sequencer.Preloader.preloadForClients([
                    "modules/lancer-weapon-fx/soundfx/LockOn.ogg",
                    "jb2a.zoning.inward.square.once.redyellow.01.01",
                ]);


                for (const target of targets)
                {
                    let sequence = laSequence()
                        .sound()
                        .file("modules/lancer-weapon-fx/soundfx/LockOn.ogg")
                        .volume(weaponFx.api.getEffectVolume(0.8))
                        .effect()
                        .file("modules/lancer-automations/FX/svg/Lockon.svg")
                        .xray(true)
                        .attachTo(target, { align: "bottom-left", edge: "inner", offset: { x: -0.07, y: -0.07 }, gridUnits: true })
                        .scaleIn(0.01, 500)
                        .scale(0.09)
                        .scaleOut(0.01, 900)
                        .filter("Glow", { distance: 2, color: 0x000000 })
                        .aboveInterface()
                        .duration(3000)
                        .fadeIn(400)
                        .fadeOut(800)
                        .effect()
                        .file("jb2a.zoning.inward.square.once.redyellow.01.01")
                        .xray(true)
                        .atLocation(target)
                        .scaleToObject(1.6);

                    sequence.play();
                }

            }
        },
        "Bolster": {
            category: "LA - General",
            reactions: [{
                triggers: ["onActivation"],
                comments: "Grant Bolster to Ally",
                onlyOnSourceMatch: true,
                ...CODE_INSTEAD,
                actionType: "Quick Action",
                triggerSelf: true,
                triggerOther: false,
                autoActivate: true,
                outOfCombat: true,
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const chosen = await api.chooseToken(reactorToken, {
                        count: 1,
                        range: reactorToken.actor.system.sensor_range,
                        glow: 'sensor',
                        filter: (target) => !api.findEffectOnToken(target, "bolster")
                    });

                    if (!chosen || chosen.length === 0)
                        return;

                    const targets = chosen;

                    const validTargets = await api.applyEffectsToTokens({
                        tokens: targets,
                        effectNames: "bolster",
                        note: "Bolster",
                        duration: { label: 'end', turns: 1, rounds: 0 }
                    });

                    if (!validTargets || validTargets.length === 0)
                        return;

                    const result = { targets: validTargets, effects: validTargets.map(target => api.findEffectOnToken(target, "bolster")) };

                    const weaponFx = game.modules.get("lancer-weapon-fx");
                    if (!weaponFx?.active || typeof Sequencer === 'undefined')
                        return result;

                    await Sequencer.Preloader.preloadForClients([
                        "modules/lancer-weapon-fx/soundfx/TechPrepare.ogg",
                        "jb2a.zoning.inward.circle.once.bluegreen.01.01",
                    ]);

                    validTargets.forEach(target =>
                    {
                        let sequence = laSequence()
                            .sound()
                            .file("modules/lancer-weapon-fx/soundfx/TechPrepare.ogg")
                            .volume(weaponFx.api.getEffectVolume(0.7))
                            .effect()
                            .file("modules/lancer-automations/FX/svg/Bolster.svg")
                            .xray(true)
                            .attachTo(target, { align: "bottom-left", edge: "inner", offset: { x: -0.07, y: -0.07 }, gridUnits: true })
                            .scaleIn(0.01, 500)
                            .scale(0.09)
                            .scaleOut(0.01, 900)
                            .filter("Glow", { distance: 2, color: 0x000000 })
                            .aboveInterface()
                            .duration(3000)
                            .fadeIn(400)
                            .fadeOut(800)
                            .effect()
                            .file("jb2a.zoning.inward.circle.once.bluegreen.01.01")
                            .xray(true)
                            .scaleToObject(1.5)
                            .filter("Glow", { color: 0x36c11a })
                            .playbackRate(1.3)
                            .atLocation(target)
                            .waitUntilFinished(-400);

                        sequence.play();
                    });
                    return result;
                }
            }, {
                triggers: ["onInitCheck", "onCheck"],
                comments: "Consume Bolster for Accuracy",
                triggerSelf: true,
                triggerOther: false,
                autoActivate: true,
                outOfCombat: true,
                awaitActivationCompletion: true,
                ...CODE_INSTEAD,
                evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    return !!api.findEffectOnToken(reactorToken, "bolster");
                },
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    if (triggerType === 'onInitCheck')
                    {
                        triggerData.flowState.injectBonus({
                            name: "Bolster",
                            type: "accuracy",
                            val: 2
                        });

                    }
                    else if (triggerType === 'onCheck')
                    {
                        await api.removeEffectsByNameFromTokens({
                            tokens: [reactorToken],
                            effectNames: ["bolster"]
                        });
                    }
                }
            }]
        },
        "Aid": {
            category: "LA - General",
            reactions: [{
                triggers: ["onActivation"],
                onlyOnSourceMatch: true,
                ...CODE_INSTEAD,
                actionType: "Quick Action",
                triggerSelf: true,
                triggerOther: false,
                autoActivate: true,
                outOfCombat: true,
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const chosen = await api.chooseToken(reactorToken, {
                        count: 1,
                        range: 1,
                        filter: (token) => !api.findEffectOnToken(token, "Aided")
                    });

                    if (!chosen || chosen.length === 0)
                        return;

                    const validTargets = await api.applyEffectsToTokens({
                        tokens: chosen,
                        effectNames: ["Aided"],
                        note: "Aid",
                        duration: { label: 'end', turns: 1, rounds: 0 }
                    });

                    if (!validTargets || validTargets.length === 0)
                        return;

                    const weaponFx = game.modules.get("lancer-weapon-fx");
                    if (!weaponFx?.active || typeof Sequencer === 'undefined')
                        return;

                    await Sequencer.Preloader.preloadForClients([
                        "modules/lancer-automations/FX/audio/aid.wav",
                        "jb2a.healing_generic.400px.blue",
                    ]);

                    validTargets.forEach(target =>
                    {
                        let sequence = laSequence()
                            .sound()
                            .file("modules/lancer-automations/FX/audio/aid.wav")
                            .volume(weaponFx.api.getEffectVolume(0.7))
                            .effect()
                            .file("modules/lancer-automations/FX/svg/Aid.svg")
                            .xray(true)
                            .attachTo(target, { align: "bottom-left", edge: "inner", offset: { x: -0.07, y: -0.07 }, gridUnits: true })
                            .scaleIn(0.01, 500)
                            .scale(0.09)
                            .scaleOut(0.01, 900)
                            .filter("Glow", { distance: 2, color: 0x000000 })
                            .aboveInterface()
                            .duration(3000)
                            .fadeIn(400)
                            .fadeOut(800)
                            .effect()
                            .file("jb2a.healing_generic.400px.blue")
                            .xray(true)
                            .scaleToObject(1.5)
                            .playbackRate(1.3)
                            .atLocation(target)
                            .waitUntilFinished(-400);

                        sequence.play();
                    });
                }
            }]
        },
        "Stabilize": {
            category: "LA - General",
            triggers: ["onActivation"],
            onlyOnSourceMatch: true,
            ...CODE_INSTEAD,
            triggerSelf: true,
            triggerOther: false,
            autoActivate: true,
            outOfCombat: true,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                return !!api.findEffectOnToken(reactorToken, "Aided");
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await api.removeEffectsByNameFromTokens({
                    tokens: [reactorToken],
                    effectNames: ["Aided"]
                });
                ui.notifications.info(localizeFormat('LA.notify.stabilizesAided', { name: reactorToken.name }));
            }
        },
        "Fragment Signal": {
            category: "LA - General",
            comments: "Impair/Slow on Invade Hit",
            triggers: ["onInvadeHit"],
            onlyOnSourceMatch: true,
            ...CODE_INSTEAD,
            actionType: "Quick Action",
            triggerSelf: true,
            triggerOther: false,
            autoActivate: true,
            outOfCombat: true,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const targets = triggerData.targets;
                if (!targets || targets.length === 0)
                    return;

                const targetTokens = targets.map(target => target.target);

                const actor = reactorToken.actor;

                const effects = actor.type === 'npc'
                    ? ["impaired"]
                    : ["slow", "impaired"];

                await api.applyEffectsToTokens({
                    tokens: targetTokens,
                    effectNames: effects,
                    duration: { label: 'end', turns: 1, rounds: 0 }
                });
            }
        },
        "Ram": {
            category: "LA - General",
            reactions: [{
                triggers: ["onActivation"],
                comments: "Execute Ram Attack",
                onlyOnSourceMatch: true,
                ...CODE_INSTEAD,
                actionType: "Quick Action",
                triggerSelf: true,
                triggerOther: false,
                autoActivate: true,
                outOfCombat: true,
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const chosen = await api.chooseToken(reactorToken, {
                        count: 1,
                        range: 1,
                        filter: (token) => token.actor.system.size <= reactorToken.actor.system.size,
                        filterWarning: "Target is larger than you"
                    });

                    if (!chosen || chosen.length === 0)
                        return;
                    chosen[0].setTarget(true, { releaseOthers: true, groupSelection: false });
                    await actionFX.queueActionFx(() => actionFX.playRamFX(reactorToken, chosen[0]), reactorToken, 'ram');
                    await api.executeBasicAttack(reactorToken.actor, {
                        title: "Ram",
                        attack_type: "Melee",
                        action: { name: "Ram", activation: "Quick" },
                        effect: localize('LA.reaction.makeAMeleeAttackAgainstAn'),
                        tags: [{ lid: 'tg_knockback', val: 1 }]
                    }, { tapeRecorded: true, rollTypes: ['ram'] });
                }
            }, {
                triggers: ["onHit"],
                comments: "Apply Knockback and Prone",
                onlyOnSourceMatch: true,
                ...CODE_INSTEAD,
                triggerSelf: true,
                triggerOther: false,
                autoActivate: true,
                outOfCombat: true,
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const targets = triggerData.targets;
                    if (!targets || targets.length === 0)
                        return;

                    const targetTokens = targets.map(target => target.target);

                    await api.applyEffectsToTokens({
                        tokens: targetTokens,
                        effectNames: ["prone"],
                        note: "Ram by " + reactorToken.name,
                        duration: { label: 'end', turns: 1, rounds: 0, overrideTurnOriginId: reactorToken.id },
                    });
                }
            }]
        },
        "Fall": {
            category: "LA - General",
            reactions: [{
                triggers: ["onTurnEnd"],
                comments: "Check for Airborne Falling",
                triggerDescription: "At the end of your turn, if you are airborne without Flying or have Flying but haven't moved at least 1 space, you begin falling.",
                effectDescription: "You fall, taking AP kinetic damage based on the distance fallen (3 damage per 3 spaces, max 9).",
                isReaction: false,
                checkReaction: false,
                autoActivate: true,
                triggerSelf: true,
                triggerOther: false,
                evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const terrainAPI = globalThis.terrainHeightTools;
                    const elevation = reactorToken.document?.elevation || 0;
                    const maxGroundHeight = terrainAPI ? api.getRestingElevationUnderToken(reactorToken, terrainAPI) : 0;

                    if (elevation <= maxGroundHeight)
                        return false;

                    // Hover: airborne without movement requirement.
                    if (api.findEffectOnToken(reactorToken, "hover"))
                        return false;

                    // Climber holding onto an adjacent solid taller than the token.
                    if (api.findEffectOnToken(reactorToken, "climber") && api.hasTallerSolidAdjacent(reactorToken, terrainAPI))
                        return false;

                    const isFlying = api.findEffectsOnToken(reactorToken, "flying").some(effect => !api.getLAFlag(effect, 'fallsAtTurnEnd'));

                    if (!isFlying)
                        return true;

                    const movedDistance = api.getCumulativeMoveData(reactorToken.document.id)?.moved ?? 0;
                    return movedDistance < 1;
                },
                ...CODE_INSTEAD,
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    await api.promptFall(reactorToken, item);
                }
            }, {
                triggers: ["onDamage"],
                comments: "Ground Impact",
                isReaction: false,
                onlyOnSourceMatch: true,
                checkReaction: false,
                autoActivate: true,
                triggerSelf: true,
                triggerOther: false,
                ...CODE_INSTEAD,
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName)
                {
                    reactorToken.setTarget(false, { releaseOthers: true, groupSelection: false });

                    await actionFX.queueActionFx(() => actionFX.playFallImpactFX(reactorToken), reactorToken, 'fallImpact');
                }
            }]
        },
        "Down and Out": {
            category: "LA - General",
            comments: "Pilot Down and Out at 0 HP",
            triggers: ["onHpLoss"],
            triggerDescription: "When a pilot drops to 0 HP",
            effectDescription: "The pilot becomes Down and Out.",
            isReaction: false,
            checkReaction: false,
            autoActivate: true,
            triggerSelf: true,
            triggerOther: false,
            outOfCombat: true,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                return reactorToken.actor?.type === 'pilot' && (triggerData.currentHP ?? 1) <= 0 && !api.hasStatus(reactorToken, 'downandout');
            },
            ...CODE_INSTEAD,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await api.applyEffectsToTokens({ tokens: [reactorToken], effectNames: ['downandout'], duration: { label: 'indefinite' } });
            }
        },
        "Immovable": {
            category: "LA - General",
            comments: "Cancel involuntary movement on IMMOVABLE tokens",
            triggers: ["onPreInvoluntaryMove"],
            triggerDescription: "When a character would be moved involuntarily",
            effectDescription: "IMMOVABLE characters cannot be moved.",
            isReaction: false,
            checkReaction: false,
            autoActivate: true,
            triggerSelf: true,
            triggerOther: false,
            outOfCombat: true,
            evaluate: function (triggerType, triggerData, reactorToken)
            {
                return triggerData.triggeringToken?.id === reactorToken.id && !!reactorToken.actor?.statuses?.has('immovable');
            },
            ...CODE_INSTEAD,
            activationCode: function (triggerType, triggerData, reactorToken)
            {
                triggerData.cancelTriggeredMove(localizeFormat('LA.notify.immovableBlocked', { name: reactorToken.name }));
            }
        },
        "Engagement": {
            category: "LA - General",
            comments: "Update Engagement Status",
            triggers: ["onUpdate", "onTokenCreated", "onTokenRemoved", "onTokenVisibility"],
            triggerDescription: "When a character moves",
            effectDescription: "Keeps the engaged status updated as characters move and appear, during combat only. Combat start sets it, combat end clears it.",
            isReaction: false,
            checkReaction: false,
            autoActivate: true,
            awaitActivationCompletion: true,
            triggerSelf: true,
            triggerOther: false,
            outOfCombat: true,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                if (triggerType === "onUpdate")
                    return api.isPositionChange(triggerData.change);

                if (triggerType === "onTokenCreated" || triggerType === "onTokenRemoved" || triggerType === "onTokenVisibility")
                    return true;
                return false;
            },
            ...CODE_INSTEAD,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                if (triggerType === "onUpdate" || triggerType === "onTokenCreated" || triggerType === "onTokenRemoved" || triggerType === "onTokenVisibility")
                {
                    const excludeTokenId = triggerType === "onTokenRemoved" ? triggerData.triggeringToken?.id : undefined;
                    api.updateAllEngagements({ excludeTokenId });
                }
            }
        },
        "Wreck Cover": {
            category: "LA - General",
            comments: "Update Wreck Hard Cover",
            triggers: ["onUpdate", "onTokenCreated", "onTokenRemoved", "onTokenVisibility"],
            triggerDescription: "When a character or a wreck moves, appears or is removed",
            effectDescription: "Characters inside a wreck, not taller than it, get Hard Cover. It is removed when they leave.",
            isReaction: false,
            checkReaction: false,
            autoActivate: true,
            awaitActivationCompletion: true,
            triggerSelf: true,
            triggerOther: false,
            outOfCombat: true,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                if (triggerType === "onUpdate")
                    return api.isPositionChange(triggerData.change);
                return triggerType === "onTokenCreated" || triggerType === "onTokenRemoved" || triggerType === "onTokenVisibility";
            },
            ...CODE_INSTEAD,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const excludeTokenId = triggerType === "onTokenRemoved" ? triggerData.triggeringToken?.id : undefined;
                await api.updateWreckCover({ excludeTokenId });
            }
        },
        "Engagement Interrupt Movement": {
            category: "LA - General",
            reactions: [{
                comments: "Stop Movement on Engagement",
                triggers: ["onPreMove"],
                triggerDescription: "When a character moves",
                effectDescription: "Targets of equal or greater size stop the character's movement.",
                isReaction: false,
                checkReaction: false,
                autoActivate: true,
                awaitActivationCompletion: true,
                triggerSelf: true,
                triggerOther: false,
                outOfCombat: false,
                enabled: false,
                evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    if (!game.combat?.active)
                        return false;

                    const moveInfo = triggerData.moveInfo;
                    if (!moveInfo?.pathHexes || moveInfo.pathHexes.length === 0)
                        return false;
                    if (moveInfo.isTeleport || moveInfo.isModified || moveInfo.isDisengaged)
                        return false;

                    if (api.findEffectOnToken(reactorToken, "hidden") ||
                        api.findEffectOnToken(reactorToken, "disengage") ||
                        api.findEffectOnToken(reactorToken, "intangible") ||
                        reactorToken.actor?.effects.some(effect => effect.statuses?.has("hidden") || effect.statuses?.has("disengage") || effect.statuses?.has("intangible")))

                        return false;


                    const isAlreadyEngaged = api.findEffectOnToken(reactorToken, "engaged") ||
                        reactorToken.actor?.effects.some(effect => effect.statuses?.has("engaged"));

                    if (isAlreadyEngaged)
                        return false;

                    return true;
                },
                ...CODE_INSTEAD,
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const moveInfo = triggerData.moveInfo;
                    const allTokens = canvas.tokens.placeables;
                    const mover = reactorToken;

                    const historyStart = Math.max(1, moveInfo.pathHexes.historyStartIndex);
                    let stoppedBy = null;
                    let interceptIndex = -1;

                    // Mover Z per step: flying/hover uses end elevation; walking uses THT terrain top so engagement tracks ground height.
                    const is3D = (() =>
                    {
                        return !!getModuleSetting('count3DDistance');
                    })();

                    const terrainAPI = globalThis.terrainHeightTools;
                    const sceneGridDist = canvas.scene?.grid?.distance ?? 1;
                    const fallbackZ = mover.document.elevation ?? 0;

                    const isFlying = !!api.findEffectOnToken(mover, "flying")
                        || !!mover.actor?.effects?.some(effect => effect.statuses?.has("flying") && !effect.disabled);

                    const endZ = triggerData.elevationToMove ?? fallbackZ;

                    const terrainTopAt = (cx, cy) =>
                    {
                        try
                        {
                            const gridOffset = canvas.grid.getOffset({ x: cx, y: cy });
                            return api.getHexGroundElevation(gridOffset.j, gridOffset.i, terrainAPI, { excludeTokenId: mover.id });
                        }
                        catch
                        {
                            return null;
                        }
                    };

                    const moverZAt = (step) =>
                    {
                        if (isFlying)
                            return endZ;
                        if (!terrainAPI)
                            return fallbackZ;

                        const top = terrainTopAt(step.cx, step.cy);
                        return (top == null) ? fallbackZ : top;
                    };

                    const scanEnd = Math.min(moveInfo.pathHexes.length, historyStart + triggerData.distanceToMove);

                    for (let stepIndex = historyStart; stepIndex < scanEnd; stepIndex++)
                    {
                        const stepPos = moveInfo.pathHexes[stepIndex];
                        if (!stepPos)
                            continue;

                        const moverZ = is3D ? moverZAt(stepPos) : null;

                        for (const other of allTokens)
                        {
                            if (!api.canEngage(mover, other))
                                continue;

                            const planar = api.getMinGridDistance(mover, other, stepPos, false);
                            let total = planar;

                            if (moverZ !== null)
                            {
                                const otherZ = other.document.elevation ?? 0;
                                total = Math.max(planar, Math.round(Math.abs(moverZ - otherZ) / sceneGridDist));
                            }

                            if (total <= 1)
                            {
                                if (other.actor?.system?.size >= mover.actor?.system?.size)
                                {
                                    stoppedBy = other;
                                    interceptIndex = stepIndex;
                                    break;
                                }
                            }
                        }

                        if (stoppedBy)
                            break;
                    }

                    if (stoppedBy && interceptIndex < moveInfo.pathHexes.length - 1)
                    {
                        const pt = moveInfo.pathHexes.getPathPositionAt(interceptIndex);
                        const interceptPoint = pt || moveInfo.pathHexes[interceptIndex];
                        await triggerData.changeTriggeredMove(interceptPoint, { stopTokenId: stoppedBy.id }, `Stopped by Engagement (${stoppedBy.name})`, true);
                    }
                }
            }]
        },
        "Disengage": {
            category: "LA - General",
            comments: "Apply Disengage Status",
            triggers: ["onActivation"],
            effectDescription: "Until the end of your current turn, you ignore engagement and your movement does not provoke reactions.",
            actionType: "Full Action",
            onlyOnSourceMatch: true,
            triggerSelf: true,
            triggerOther: false,
            autoActivate: true,
            outOfCombat: true,
            ...CODE_INSTEAD,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await api.applyEffectsToTokens({
                    tokens: [reactorToken],
                    effectNames: ["Disengage"],
                    duration: api.untilEndOfTurn(reactorToken, 0)
                });
                await actionFX.queueActionFx(() => actionFX.playDisengageFX(reactorToken), reactorToken, 'disengage');
            }
        },
        "Reactor Meltdown": {
            category: "LA - General",
            reactions: [{
                triggers: ["onActivation"],
                comments: "Meltdown status",
                onlyOnSourceMatch: true,
                ...CODE_INSTEAD,
                triggerSelf: true,
                triggerOther: false,
                autoActivate: true,
                outOfCombat: true,
                evaluate: function (triggerType, triggerData)
                {
                    if (!triggerData.actionData?.flowState?.la_extraData?.selectedTurns)
                    {
                        ui.notifications.warn(localize('LA.notify.reactorMeltdownNoTurnCountProvided'));
                        return false;
                    }

                    return true;
                },
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const selectedTurns = triggerData.actionData.flowState.la_extraData.selectedTurns;

                    const validTokens = await api.applyEffectsToTokens({
                        tokens: [reactorToken],
                        effectNames: "reactor_meltdown",
                        duration: { label: 'end', turns: selectedTurns, rounds: 0 }
                    });

                    if (validTokens.length > 0)
                        ui.notifications.warn(localizeFormat('LA.notify.meltdownInitiated', { turns: selectedTurns, plural: selectedTurns > 1 ? 's' : '' }));
                }
            }, {
                triggers: ["onStatusRemoved"],
                comments: "Trigger explosion",
                triggerSelf: true,
                triggerOther: false,
                autoActivate: true,
                outOfCombat: true,
                evaluate: function (triggerType, triggerData)
                {
                    return triggerData.statusId === 'reactor_meltdown';
                },
                ...CODE_INSTEAD,
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    await api.startChoiceCard({
                        mode: "or",
                        title: localize('LA.dialogTitle.reactorExplosion'),
                        icon: "cci cci-boom",
                        description: localize('LA.reaction.triggerTheExplosion'),
                        owner: reactorToken,
                        choices: [{
                            text: localize('LA.reaction.triggerReactorExplosion'),
                            icon: "cci cci-boom",
                            callback: async () =>
                            {
                                await api.executeReactorExplosion(reactorToken);
                            }
                        }]
                    });
                }
            }]
        },
        "Eject": {
            category: "LA - General",
            comments: "Eject pilot from mech",
            triggers: ["onActivation"],
            triggerDescription: "A pilot ejects from their mech as a quick action.",
            effectDescription: "The pilot is placed within range of the mech. The mech becomes IMPAIRED.",
            actionType: "Quick Action",
            onlyOnSourceMatch: true,
            triggerSelf: true,
            triggerOther: false,
            autoActivate: true,
            outOfCombat: true,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName)
            {
                const mechActor = reactorToken.actor;

                if (mechActor?.type !== 'mech')
                {
                    ui.notifications.warn(localize('LA.notify.ejectThisActionMustBeUsedBy'));
                    return false;
                }

                const pilotRef = mechActor.system.pilot;
                const pilotId = pilotRef ? (typeof pilotRef === 'object' ? pilotRef.id : pilotRef) : null;

                const pilotActor = pilotId
                    ? (pilotId.startsWith('Actor.') ? fromUuidSync(pilotId) : game.actors.get(pilotId))
                    : null;

                if (!pilotActor)
                {
                    ui.notifications.warn(localizeFormat('LA.notify.ejectNoPilot', { name: mechActor.name }));
                    return false;
                }

                return true;
            },
            ...CODE_INSTEAD,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const mechActor = reactorToken.actor;

                const pilotRef = mechActor.system.pilot;
                const pilotId = typeof pilotRef === 'object' ? pilotRef.id : pilotRef;
                const pilotActor = pilotId.startsWith('Actor.') ? fromUuidSync(pilotId) : game.actors.get(pilotId);

                const placed = await api.placeToken({
                    actor: pilotActor,
                    range: 6,
                    origin: reactorToken,
                    count: 1,
                    title: localize('LA.dialogTitle.ejectPlacePilot'),
                    description: localizeFormat('LA.reaction.ejectPlace', { pilot: pilotActor.name, mech: mechActor.name })
                });

                if (!placed || placed.length === 0)
                    return;

                await joinMechCombat(placed[0], reactorToken);
                await actionFX.queueActionFx(() => actionFX.playEjectFX(reactorToken, placed[0]), reactorToken, 'eject');

                await api.applyEffectsToTokens({
                    tokens: [reactorToken],
                    effectNames: ['impaired'],
                    note: 'Eject'
                });

                ui.notifications.info(localizeFormat('LA.notify.ejected', { pilot: pilotActor.name, mech: mechActor.name }));
            }
        },
        "Shut Down": {
            category: "LA - General",
            comments: "Apply Shutdown Effects",
            triggers: ["onActivation"],
            onlyOnSourceMatch: true,
            actionType: "Quick Action",
            triggerSelf: true,
            triggerOther: false,
            autoActivate: true,
            outOfCombat: true,
            ...CODE_INSTEAD,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await api.applyEffectsToTokens({
                    tokens: [reactorToken],
                    effectNames: ["shutdown", "stunned"],
                    duration: { label: "indefinite" }
                });

                const weaponFx = game.modules.get("lancer-weapon-fx");
                if (!weaponFx?.active || typeof Sequencer === 'undefined')
                    return;

                await actionFX.queueActionFx(() => actionFX.playShutDownFX(reactorToken), reactorToken, 'shutDown');
            }
        },
        "Boot Up": {
            category: "LA - General",
            comments: "Remove Shutdown Effects",
            triggers: ["onActivation"],
            onlyOnSourceMatch: true,
            actionType: "Full Action",
            triggerSelf: true,
            triggerOther: false,
            autoActivate: true,
            outOfCombat: true,
            ...CODE_INSTEAD,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await api.removeEffectsByNameFromTokens({
                    tokens: [reactorToken],
                    effectNames: ["shutdown", "stunned"]
                });
                await actionFX.queueActionFx(() => actionFX.playBootUpFX(reactorToken), reactorToken, 'bootUp');
            }
        },
        "Standing Up": {
            category: "LA - General",
            comments: "Clear Prone, grant standard-move speed",
            triggers: ["onActivation"],
            onlyOnSourceMatch: true,
            actionType: "Movement",
            triggerSelf: true,
            triggerOther: false,
            autoActivate: true,
            outOfCombat: true,
            ...CODE_INSTEAD,
            activationCode: async function (triggerType, triggerData, reactorToken)
            {
                await applyStandingUp(reactorToken);
            }
        },
        "Hide": {
            category: "LA - General",
            reactions: [{
                comments: "Apply Hidden Effect",
                triggers: ["onActivation"],
                onlyOnSourceMatch: true,
                actionType: "Quick Action",
                triggerSelf: true,
                triggerOther: false,
                autoActivate: true,
                outOfCombat: true,
                ...CODE_INSTEAD,
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    await api.applyEffectsToTokens({
                        tokens: [reactorToken],
                        effectNames: ["hidden"],
                        duration: { label: "indefinite" }
                    });

                    await actionFX.queueActionFx(() => actionFX.playHideFX(reactorToken), reactorToken, 'hide');
                }
            }, {
                comments: "Check the Hide rule",
                triggers: ["onInitActivation"],
                onlyOnSourceMatch: true,
                actionType: "Automation",
                triggerSelf: true,
                triggerOther: false,
                autoActivate: true,
                outOfCombat: true,
                awaitActivationCompletion: true,
                ...CODE_INSTEAD,
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const check = api.hideCheck(reactorToken);

                    triggerData.cancelAction(
                        game.i18n.localize('LA.hide.blocked'),
                        game.i18n.localize('LA.hide.title'),
                        false,
                        api.getTokenOwnerUserId(reactorToken),
                        async () => !(await api.showHideCard(reactorToken, check))
                    );
                }
            }]
        },
        "Reveal Hidden?": {
            category: "LA - General",
            reactions: [{
                ...REVEAL_HIDDEN_PART,
                comments: "After an attack",
                triggers: ["onAttack"],
                evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    return api.loseHiddenLine(reactorToken, 'attack', triggerData.actionName);
                }
            }, {
                ...REVEAL_HIDDEN_PART,
                comments: "After a tech attack or Invade",
                triggers: ["onTechAttack"],
                evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    return api.loseHiddenLine(reactorToken, 'tech', triggerData.actionName);
                }
            }, {
                ...REVEAL_HIDDEN_PART,
                comments: "After any activation",
                triggers: ["onPostActivation"],
                evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    return triggerData.actionName !== 'Hide' && api.loseHiddenLine(reactorToken, 'activation', triggerData.actionName);
                }
            }, {
                ...REVEAL_HIDDEN_PART,
                comments: "When a hostile sees you",
                triggers: ["onPostMove", "onPostInvoluntaryMove", "onStatusRemoved"],
                triggerOther: true,
                reminderAudience: "gm",
                evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    if (!reactorToken.actor?.statuses?.has('hidden'))
                        return false;

                    if (triggerType === 'onStatusRemoved')
                    {
                        const lostOwn = ['invisible', 'cover_soft'].includes(triggerData.statusId) && triggerData.triggeringToken?.id === reactorToken.id;
                        if (!lostOwn && triggerData.statusId !== 'blinded')
                            return false;
                    }

                    const seenBy = api.seenByHostiles(reactorToken);
                    return seenBy.length > 0 && api.loseHiddenLine(reactorToken, 'seen', seenBy.map(hostile => hostile.name).join(', '));
                }
            }]
        },
        "Mine Stealth": {
            category: "LA - General",
            comments: "Mines start Hidden",
            triggers: [],
            triggerSelf: false,
            triggerOther: false,
            autoActivate: false,
            activationType: "none",
            onInit: async function (token, item, api)
            {
                if (!api || !token.actor)
                    return;
                if (token.actor.type !== "deployable" || token.actor.system?.type !== "Mine")
                    return;
                if (token.actor.statuses?.has("hidden"))
                    return;
                await api.applyEffectsToTokens({
                    tokens: [token],
                    effectNames: ["hidden"],
                    note: "Mine Stealth",
                    duration: { label: "indefinite" }
                });
            }
        },
        "Mine Arming": {
            category: "LA - General",
            comments: "Arm Mines at end of any turn (one-time per token)",
            triggers: ["onTurnEnd"],
            triggerSelf: true,
            triggerOther: true,
            autoActivate: true,
            ...CODE_INSTEAD,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const actor = reactorToken.actor;
                if (actor?.type !== "deployable" || actor.system?.type !== "Mine")
                    return false;
                // One-shot per token: skip if already armed before, even if status was removed.
                if (api.getTokenFlags(reactorToken.document, 'wasArmed'))
                    return false;
                return true;
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await api.applyEffectsToTokens({
                    tokens: [reactorToken],
                    effectNames: [{
                        name: "Armed",
                        icon: "modules/lancer-automations/icons/land-mine.svg",
                        isCustom: true
                    }],
                    note: "Mine Armed",
                    duration: { label: "permanent" }
                });
                await api.addTokenFlags(reactorToken.document, { wasArmed: true });
            }
        },
        "Mine Detonation": {
            category: "LA - General",
            comments: "Remove a mine once its detonation has resolved",
            triggers: ["onPostActivation"],
            triggerSelf: true,
            triggerOther: false,
            autoActivate: true,
            outOfCombat: true,
            ...CODE_INSTEAD,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const actor = reactorToken.actor;
                if (actor?.type !== "deployable" || actor.system?.type !== "Mine")
                    return false;
                return !!triggerData.extraData?.mineTriggeredBy || triggerData.actionName === "Detonate" || triggerData.actionName === actor.name
                    || triggerData.actionName === deployableSettings(reactorToken).activationAction;
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                if (canvas.tokens.get(reactorToken.id))
                    await api.removeDeployableToken(reactorToken);
            }
        },
        // Tunable via api.addActorFlags: mineDetectionRadius, mineDetectionDisposition, customMineDetection.
        "Mine Zone": {
            category: "LA - General",
            comments: "Mine trigger zone aura with ENTER macro (Detonate / Disarm / Let pass)",
            reactions: [
                {
                    triggers: ["onStatusApplied"],
                    triggerSelf: true,
                    triggerOther: false,
                    autoActivate: true,
                    outOfCombat: true,
                    ...CODE_INSTEAD,
                    evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                    {
                        if (triggerData.statusId !== "armed")
                            return false;

                        const actor = reactorToken.actor;
                        if (actor?.type !== "deployable" || actor.system?.type !== "Mine")
                            return false;
                        return !api.getActorFlags(actor, "customMineDetection");
                    },
                    activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                    {
                        if (api.findAura(reactorToken, "LA_MineZone"))
                            return;

                        const radius = String(api.getActorFlags(reactorToken.actor, "mineDetectionRadius") ?? 1);
                        const disposition = api.getActorFlags(reactorToken.actor, "mineDetectionDisposition") ?? "ALL";
                        await api.createAura(reactorToken, api.scaleAuraStroke({
                            name: "LA_MineZone",
                            unified: false,
                            radius,
                            lineWidth: 3,
                            lineColor: "#ffd600",
                            lineOpacity: 0.9,
                            lineDashSize: 8,
                            lineGapSize: 6,
                            lineDashOffsetAnimation: -10,
                            fillType: 0,
                            nonOwnerVisibility: { default: true },
                            macros: [{
                                mode: "ENTER",
                                targetTokens: disposition,
                                function: function (token, parent, aura, options)
                                {
                                    if (options?.isInit || options?.isPreview)
                                        return;
                                    if (!game.users.activeGM?.isSelf)
                                        return;

                                    const mine = parent;
                                    const mover = token;

                                    if (!mine?.actor || !mover || mine.id === mover.id)
                                        return;
                                    if ((mover.document?.elevation ?? 0) !== (mine.document?.elevation ?? 0))
                                        return;

                                    if (!api)
                                        return;
                                    if (!api.findEffectOnToken(mine, "armed"))
                                        return;

                                    const detonate = async () =>
                                    {
                                        await api.removeEffectsByNameFromTokens({
                                            tokens: [mine],
                                            effectNames: ["Armed"]
                                        });
                                        await api.executeSimpleActivation(mine.actor, {
                                            title: mine.name + " Detonates",
                                            action: { name: "Detonate", activation: "Free" },
                                            detail: mine.actor.system?.detail || (mine.name + " triggers.")
                                        }, { mineTriggeredBy: mover.id, sourceTokenId: mine.id });
                                    };

                                    api.startChoiceCard({
                                        title: game.i18n.localize('LA.dialogTitle.mineTriggerZone'),
                                        description: game.i18n.format('LA.reaction.mineEntered', { mover: mover.name, mine: mine.name }),
                                        originToken: mine,
                                        relatedToken: mover,
                                        userIdControl: game.user.id,
                                        choices: [
                                            { text: "Detonate", icon: "fas fa-bomb", callback: detonate },
                                            {
                                                text: game.i18n.localize('LA.reaction.tryDisarmSys'),
                                                icon: "fas fa-screwdriver",
                                                callback: async () =>
                                                {
                                                    const result = await api.executeStatRoll(
                                                        mover.actor,
                                                        "SYS",
                                                        "DISARM " + mine.name,
                                                        10,
                                                        { sendToOwner: true, sourceAction: "Disarm" }
                                                    );

                                                    if (result?.passed)
                                                    {
                                                        await api.removeEffectsByNameFromTokens({
                                                            tokens: [mine],
                                                            effectNames: ["Armed"]
                                                        });
                                                        ChatMessage.create({
                                                            speaker: ChatMessage.getSpeaker({ actor: mover.actor }),
                                                            content: "<b>" + mover.name + "</b> disarmed <b>" + mine.name + "</b>."
                                                        });
                                                    }
                                                    else if (result?.completed)
                                                        await detonate();
                                                }
                                            },
                                            { text: "Let pass", icon: "fas fa-times" }
                                        ]
                                    });
                                }
                            }]
                        }));
                    }
                },
                {
                    triggers: ["onStatusRemoved"],
                    triggerSelf: true,
                    triggerOther: false,
                    autoActivate: true,
                    outOfCombat: true,
                    ...CODE_INSTEAD,
                    evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                    {
                        if (triggerData.statusId !== "armed")
                            return false;
                        return !api.getActorFlags(reactorToken.actor, "customMineDetection");
                    },
                    activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                    {
                        for (let i = 0; i < 10; i++)
                        {
                            await api.deleteAuras(reactorToken, { name: "LA_MineZone" });
                            if (!api.findAura(reactorToken, "LA_MineZone"))
                                break;
                        }
                    }
                }
            ]
        },
        "Squeeze": {
            category: "LA - General",
            comments: "Toggle Squeeze/Prone",
            triggers: ["onActivation"],
            onlyOnSourceMatch: true,
            actionType: "Free Action",
            triggerSelf: true,
            triggerOther: false,
            autoActivate: true,
            outOfCombat: true,
            ...CODE_INSTEAD,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const squeezeProne = api.findEffectOnToken(reactorToken, effect =>
                    effect.statuses?.has("prone") &&
                    getLAFlags(effect)?.squeezeSource === reactorToken.id
                );

                if (squeezeProne)
                {
                    await api.removeEffectsByNameFromTokens({
                        tokens: [reactorToken],
                        effectNames: ["prone"],
                        extraFlags: { squeezeSource: reactorToken.id }
                    });
                }
                else
                {
                    await api.applyEffectsToTokens({
                        tokens: [reactorToken],
                        effectNames: ["prone"],
                        duration: { label: "indefinite" }
                    }, { squeezeSource: reactorToken.id });
                }
            }
        },
        "Pickup Weapon": {
            category: "LA - General",
            comments: "Pick up a thrown weapon",
            triggers: ["onActivation"],
            onlyOnSourceMatch: true,
            actionType: "Free Action",
            triggerSelf: true,
            triggerOther: false,
            autoActivate: true,
            outOfCombat: true,
            ...CODE_INSTEAD,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const thrownToken = canvas.tokens.get(triggerData.extraData?.pickupTokenId ?? '');

                if (thrownToken)
                    await api.pickUpThrownWeapon(thrownToken);
                else
                    await api.pickupWeaponToken(reactorToken);
            }
        },
        "Recall Deployable": {
            category: "LA - General",
            comments: "Recall a deployed token",
            triggers: ["onActivation"],
            onlyOnSourceMatch: true,
            actionType: "Quick Action",
            triggerSelf: true,
            triggerOther: false,
            autoActivate: true,
            outOfCombat: true,
            ...CODE_INSTEAD,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const recalled = canvas.tokens.get(triggerData.extraData?.recallTokenId ?? '');
                if (recalled)
                    await api.removeDeployableToken(recalled);
            }
        },
        "Dismount": {
            category: "LA - General",
            comments: "Place pilot adjacent to mech",
            triggers: ["onActivation"],
            onlyOnSourceMatch: true,
            actionType: "Full Action",
            triggerSelf: true,
            triggerOther: false,
            autoActivate: true,
            outOfCombat: true,
            evaluate: function (triggerType, triggerData, reactorToken)
            {
                const mechActor = reactorToken.actor;

                if (mechActor?.type !== 'mech')
                {
                    ui.notifications.warn(localize('LA.notify.dismountThisActionMustBeUsedBy'));
                    return false;
                }

                const pilotRef = mechActor.system.pilot;
                const pilotId = pilotRef ? (typeof pilotRef === 'object' ? pilotRef.id : pilotRef) : null;

                const pilotActor = pilotId
                    ? (pilotId.startsWith('Actor.') ? fromUuidSync(pilotId) : game.actors.get(pilotId))
                    : null;

                if (!pilotActor)
                {
                    ui.notifications.warn(localizeFormat('LA.notify.dismountNoPilot', { name: mechActor.name }));
                    return false;
                }

                return true;
            },
            ...CODE_INSTEAD,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const mechActor = reactorToken.actor;
                const pilotRef = mechActor.system.pilot;
                const pilotId = typeof pilotRef === 'object' ? pilotRef.id : pilotRef;
                const pilotActor = pilotId.startsWith('Actor.') ? fromUuidSync(pilotId) : game.actors.get(pilotId);

                const placed = await api.placeToken({
                    actor: pilotActor,
                    range: 1,
                    origin: reactorToken,
                    count: 1,
                    title: localize('LA.dialogTitle.dismountPlacePilot'),
                    description: localizeFormat('LA.reaction.dismountPlace', { pilot: pilotActor.name, mech: mechActor.name })
                });

                if (placed && placed.length > 0)
                {
                    await joinMechCombat(placed[0], reactorToken);
                    await actionFX.queueActionFx(() => actionFX.playDismountFX(reactorToken), reactorToken, 'dismount');
                }
            }
        },
        "Scan": {
            category: "LA - General",
            triggers: ["onActivation"],
            onlyOnSourceMatch: true,
            actionType: "Quick Action",
            triggerSelf: true,
            triggerOther: false,
            autoActivate: true,
            outOfCombat: true,
            ...CODE_INSTEAD,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await api.executeScanOnActivation(reactorToken);
            }
        },
        "Search": {
            category: "LA - General",
            triggers: ["onActivation"],
            onlyOnSourceMatch: true,
            actionType: "Quick Action",
            triggerSelf: true,
            triggerOther: false,
            autoActivate: true,
            outOfCombat: true,
            ...CODE_INSTEAD,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const isPilot = reactorToken.actor?.type === 'pilot';
                const range = isPilot ? 5 : (reactorToken.actor?.system?.sensor_range ?? null);

                const targets = await api.chooseToken(reactorToken, {
                    title: localize('LA.dialogTitle.searchCaps'),
                    count: 1,
                    range,
                    includeHidden: true,
                    warnHidden: false
                });

                if (!targets?.length)
                    return;

                const targetToken = targets[0];
                await actionFX.queueActionFx(() => actionFX.playSearchFX(reactorToken, targetToken), reactorToken, 'search');
                const checkTitle = isPilot ? "SEARCH - Skill Check" : "SEARCH - SYSTEMS vs AGILITY";

                const result = await api.openHaseContestCard({
                    tokenA: reactorToken,
                    skillA: "SYS",
                    tokenB: targetToken,
                    skillB: "AGI",
                    title: checkTitle,
                    sendToOwner: true,
                    sourceAction: "Search",
                    extraData: { rollTypes: ['search'] },
                });

                if (!result?.completed)
                    return;

                const found = result.winner === reactorToken.actor;

                if (found)
                {
                    await api.removeEffectsByNameFromTokens({ tokens: [targetToken], effectNames: ["hidden"] });
                    ui.notifications.info(localizeFormat('LA.notify.searchFound', { searcher: reactorToken.name, target: targetToken.name }));
                    await actionFX.queueActionFx(() => actionFX.playSearchFoundFX(targetToken), targetToken, 'search');
                }
                else
                    await actionFX.queueActionFx(() => actionFX.playSearchFailFX(targetToken), targetToken, 'search');

                await api.handleTrigger('onSearch', { triggeringToken: reactorToken, target: targetToken, hitTokens: [targetToken], found });
            }
        }

    };

    builtInDefaults["Mount"] = {
        category: "LA - General",
        triggers: ["onActivation", "onStatusRemoved"],
        triggerDescription: "Manual / dismount.",
        effectDescription: "Pilot mounts mech.",
        triggerSelf: true,
        onlyOnSourceMatch: true,
        triggerOther: false,
        outOfCombat: true,
        autoActivate: true,
        frequency: "Other",
        actionType: "Quick Action",
        ...CODE_INSTEAD,
        evaluate: function (triggerType, triggerData, reactorToken)
        {
            if (triggerType === "onActivation")
                return reactorToken.actor?.type === 'pilot';

            if (triggerType === "onStatusRemoved")
            {
                const effectName = triggerData.effect?.name ?? triggerData.statusId ?? "";
                return reactorToken.id === triggerData.triggeringToken?.id
                    && effectName.startsWith("Mount:");
            }

            return false;
        },
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            if (triggerType === "onActivation")
            {
                if (reactorToken.actor?.type !== 'pilot')
                    return;

                const pilotName = reactorToken.actor.name;
                const pilotActorId = reactorToken.actor.id;

                const targets = await api.chooseToken(reactorToken, {
                    range: 1,
                    includeSelf: false,
                    filter: (token) => token.actor?.type === 'mech' || token.actor?.type === 'npc',
                    title: localize('LA.dialogTitle.mountCaps'),
                    description: localizeFormat('LA.reaction.mountPrompt', { pilot: pilotName }),
                    icon: "cci cci-pilot"
                });

                const mechToken = targets?.[0];
                if (!mechToken)
                    return;

                await actionFX.queueActionFx(() => actionFX.playMountFX(reactorToken, mechToken), reactorToken, 'mount');

                const isOwnMech = mechToken.actor?.system?.pilot?.value?.id === pilotActorId;

                if (!isOwnMech)
                {
                    await api.setEffect(
                        mechToken.id,
                        { name: `Mount: ${pilotName}`, isCustom: true },
                        { label: 'indefinite' },
                        `${pilotName} is mounted`,
                        reactorToken.id,
                        { pilotActorId }
                    );
                }

                await deleteRouted(reactorToken.document);
            }

            if (triggerType === "onStatusRemoved")
            {
                // Respawn pilot on dismount
                const pilotActorId = getLAFlags(triggerData.effect)?.pilotActorId;
                if (!pilotActorId)
                    return;

                const pilotActor = game.actors.get(pilotActorId);
                if (!pilotActor)
                    return;

                const placed = await api.placeToken({
                    actor: pilotActor,
                    origin: reactorToken,
                    range: 1,
                    count: 1,
                    title: localize('LA.dialogTitle.dismountCaps'),
                    description: localizeFormat('LA.reaction.dismountPrompt', { pilot: pilotActor.name, mech: reactorToken.name }),
                    icon: "cci cci-pilot"
                });

                await joinMechCombat(placed?.[0], reactorToken);
            }
        }
    };

    builtInDefaults["Jockey"] = {
        category: "LA - General",
        triggers: ["onActivation"],
        actionType: "Full Action",
        onlyOnSourceMatch: true,
        triggerSelf: true,
        triggerOther: false,
        autoActivate: true,
        outOfCombat: true,
        ...CODE_INSTEAD,
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const targets = await api.chooseToken(reactorToken, {
                range: 1,
                includeSelf: false,
                filter: (token) => token.actor?.type === 'mech' || token.actor?.type === 'npc',
                title: localize('LA.dialogTitle.jockeyCaps'),
                description: localize('LA.reaction.chooseTheAdjacentMechTo'),
                icon: "modules/lancer-automations/icons/rope-dart.svg"
            });

            const mechToken = targets?.[0];
            if (!mechToken)
                return;
            await actionFX.queueActionFx(() => actionFX.playJockeyFX(reactorToken, mechToken), reactorToken, 'jockey');

            const result = await api.openHaseContestCard({
                tokenA: reactorToken,
                skillA: "GRIT",
                tokenB: mechToken,
                skillB: "HULL",
                title: localize('LA.dialogTitle.jockeyGritVsHull'),
                sendToOwner: true,
                sourceAction: "Jockey",
            });

            if (!result?.completed)
                return;

            if (result.winner !== reactorToken.actor)
            {
                ui.notifications.info(localizeFormat('LA.notify.jockeyFailed', { name: reactorToken.name, mech: mechToken.name }));
                return;
            }

            const choice = await api.startChoiceCard({
                title: localize('LA.dialogTitle.jockeyCaps'),
                description: localizeFormat('LA.reaction.jockeyClimbs', { name: reactorToken.name, mech: mechToken.name }),
                originToken: reactorToken,
                relatedToken: mechToken,
                choices: [
                    {
                        text: `Distract <span style="color:#aaa;font-size:0.85em;">-IMPAIR + SLOW</span>`,
                        icon: "modules/lancer-automations/icons/rope-dart.svg",
                        callback: async () =>
                        {
                            await api.applyEffectsToTokens({
                                tokens: [mechToken],
                                effectNames: ['impaired', 'slow'],
                                duration: { label: 'end', turns: 1, rounds: 0 }
                            });
                        }
                    },
                    {
                        text: `Shred <span style="color:#aaa;font-size:0.85em;">-2 Heat</span>`,
                        icon: "systems/lancer/assets/icons/white/condition_shredded.svg",
                        callback: async () =>
                        {
                            await api.executeDamageRoll(reactorToken, [mechToken], '2', 'Heat', `${reactorToken.name} - Jockey (Shred)`);
                        }
                    },
                    {
                        text: `Damage <span style="color:#aaa;font-size:0.85em;">-4 Kinetic</span>`,
                        icon: "systems/lancer/assets/icons/melee.svg",
                        callback: async () =>
                        {
                            await api.executeDamageRoll(reactorToken, [mechToken], '4', 'Kinetic', `${reactorToken.name} - Jockey (Damage)`);
                        }
                    },
                ]
            });

            if (choice?.choiceIdx == null)
                return;

            await api.moveToken(reactorToken, { destination: { x: mechToken.center.x, y: mechToken.center.y } });
        }
    };

    builtInDefaults["Boost"] = {
        category: "LA - General",
        triggers: ["onActivation"],
        triggerDescription: "You use the Boost action",
        effectDescription: "Increases your movement cap by your SPEED",
        actionType: "Quick Action",
        onlyOnSourceMatch: true,
        triggerSelf: true,
        triggerOther: false,
        autoActivate: true,
        outOfCombat: true,
        evaluate: function (_triggerType, _triggerData, _reactorToken, _item, _activationName, _api)
        {
            return true;
        },
        ...CODE_INSTEAD,
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            await gainAction(reactorToken, 'move');
        }
    };

    builtInDefaults["Overcharge"] = {
        category: "LA - General",
        triggers: ["onActivation"],
        actionType: "Free",
        onlyOnSourceMatch: true,
        triggerSelf: true,
        triggerOther: false,
        autoActivate: true,
        outOfCombat: true,
        ...CODE_INSTEAD,
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            await grantQuickOnly(reactorToken.actor);
        }
    };

    builtInDefaults["Fragment Signal (NPC)"] = builtInDefaults["Fragment Signal"];

    builtInDefaults["Overcharge (NPC)"] = {
        category: "LA - General",
        triggers: ["onActivation"],
        onlyOnSourceMatch: true,
        triggerSelf: true,
        triggerOther: false,
        autoActivate: true,
        outOfCombat: true,
        actionType: "Free",
        ...CODE_INSTEAD,
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const roll = await new Roll("1d6").evaluate();
            await roll.toMessage({
                flavor: `${reactorToken.name} - Overcharge Heat`,
                speaker: ChatMessage.getSpeaker({ token: reactorToken.document })
            });

            const heatGained = roll.total;
            const currentHeat = reactorToken.actor.system?.heat?.value ?? 0;
            await reactorToken.actor.update({ "system.heat.value": currentHeat + heatGained });
            await grantQuickOnly(reactorToken.actor);

            await actionFX.queueActionFx(() => actionFX.playOverchargeNpcFX(reactorToken), reactorToken, 'overchargeNpc');
        }
    };

    return { ...builtInDefaults, ...externalGeneralAutomations };
}

export const AutomationsAPI = {
    pickOverwatchWeapon,
    registerDefaultItemAutomations: registerExternalItemAutomations,
    registerDefaultGeneralAutomations: registerExternalGeneralAutomations,
    // LEGACY NAMES, kept for published automations and user scripts. See the note on AutomationManager.
    registerDefaultItemReactions: registerExternalItemAutomations,
    registerDefaultGeneralReactions: registerExternalGeneralAutomations
};
