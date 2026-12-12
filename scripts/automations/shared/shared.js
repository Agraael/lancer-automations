import { api } from '../api.js';

function whiteIcon(img)
{
    return String(img ?? '').replace('lancer/assets/icons/', 'lancer/assets/icons/white/');
}

const OWNER_ONLY_AURA_VISIBILITY = {
    onlyEnabledInCombat: true,
    ownerVisibility:    { default: true,  hovered: true,  controlled: true,  dragging: true,  targeted: true,  turn: true  },
    nonOwnerVisibility: { default: false, hovered: false, controlled: false, dragging: false, targeted: false, turn: false }
};

const ZONE_GRAPHICS_BASE = {
    useCustomRender: true,
    lineType: 2,
    lineWidth: 2,
    lineOpacity: 0.5,
    lineDashSize: 15,
    lineGapSize: 10,
    borderOpacity: 0.5,
    fillType: 2,
    fillSize: 0.5,
    fillOpacity: 1,
    fillTextureOffset: { x: 0, y: 0 },
    fillTextureOffsetAnimation: { x: 15, y: 15 },
    fillTextureCentered: true,
    fillTextureScaleWithSize: true,
    fillTextureSourceColor: false,
    fillTextureRotation: 0,
    fillTextureRotateWithTemplate: false,
    aboveTokens: false
};

function zoneGraphics(overrides)
{
    return { ...ZONE_GRAPHICS_BASE, ...overrides };
}

const SEALANT_ZONE_GRAPHICS = zoneGraphics({
    lineColor: "#ffffff",
    lineOpacity: 0.55,
    fillColor: "#fef1fc",
    fillOpacity: 0.6,
    fillTexture: "modules/jb2a_patreon/Library/Generic/Lava/Spout001/LavaSpoutLoop001_001_White_600x600.webm",
    fillTextureScale: { x: 60, y: 60 }
});

/** @type {AutomationGroup} */
const suppressArcherAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.setup(),
        onInit: async function (token, item, api)
        {
            await api.addItemFlags(item, { hudRange: 10 });
        }
    }, {
        name: "Suppress",
        triggers: ["onActivation", "onEndActivation", "onDamage", "onStatusApplied", "onDestroyed", "onMove", "onInvoluntaryMove"],
        triggerSelf: true,
        triggerOther: true,
        outOfCombat: true,
        actionType: "Quick Action",
        frequency: "Unlimited",
        autoActivate: true,
        ...api.presets.codeInstead(),
        evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            if (triggerType === "onActivation" || triggerType === "onEndActivation")
                return triggerData.triggeringToken?.id === reactorToken.id && triggerData.item?.system?.lid === item?.system?.lid;

            if (triggerType === "onDamage")
            {
                if (triggerData.target?.id !== reactorToken.id)
                    return false;
                return api.findEffectsOnToken(triggerData.triggeringToken, "Suppress", { extraFlags: { suppressSourceId: reactorToken.id } }).length > 0;
            }

            if (triggerType === "onMove" || triggerType === "onInvoluntaryMove")
            {
                const target = api.findMarkedTokens(reactorToken, "Suppress", { flagKey: 'suppressSourceId' })[0];
                const moverId = triggerData.triggeringToken?.id;

                if (!target || (moverId !== reactorToken.id && moverId !== target.id))
                    return false;
                return !api.hasLineOfSight(reactorToken, target);
            }

            if (triggerType === "onStatusApplied")
            {
                if (triggerData.triggeringToken?.id !== reactorToken.id)
                    return false;

                const statusId = (triggerData.statusId || '').toLowerCase();
                const effectName = (triggerData.effect?.name || '').toLowerCase();
                return statusId.includes('stunned') || statusId.includes('jammed') || effectName.includes('stunned') || effectName.includes('jammed');
            }

            if (triggerType === "onDestroyed")
                return triggerData.triggeringToken?.id === reactorToken.id;
            return false;
        },
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const removeSuppressFromAll = async () =>
            {
                const marked = api.findMarkedTokens(reactorToken, "Suppress", { flagKey: 'suppressSourceId' });

                if (marked.length)
                {
                    await api.removeEffectsByNameFromTokens({
                        tokens: marked,
                        effectNames: ["Suppress", "impaired"],
                        extraFlags: { suppressSourceId: reactorToken.id }
                    });
                }
            };

            if (triggerType === "onActivation" || triggerType === "onEndActivation")
            {
                if (triggerType === "onEndActivation")
                {
                    await removeSuppressFromAll();
                    return;
                }

                // Remove existing suppress from previous activation
                await removeSuppressFromAll();

                // Choose new target
                const targets = await api.chooseToken(reactorToken, {
                    range: 10,
                    includeHidden: false,
                    filter: target => api.hasLineOfSight(reactorToken, target),
                    filterWarning: "No line of sight",
                    title: "SUPPRESS",
                    description: "Select a target within Range 10 to suppress.",
                    icon: "fas fa-crosshairs"
                });

                const target = targets?.[0];

                if (!target)
                {
                    await api.endItemActivation(item, reactorToken);
                    return;
                }

                // Apply suppress and impaired
                await api.applyEffectsToTokens({
                    tokens: [target],
                    effectNames: [
                        {
                            name: "Suppress",
                            icon: whiteIcon(item.img),
                            isCustom: true,
                            description: "Impaired. Moving lets the Archer interrupt with an attack."
                        },
                        "impaired"
                    ],
                    note: "Suppressed by Archer"
                }, {
                    suppressSourceId: reactorToken.id,
                    suppressSourceName: reactorToken.name
                });

                await api.setItemAsActivated(item, reactorToken, "Free", "Deactivate Suppress", { blockAction: false });
            }
            else
            {
                await removeSuppressFromAll();
                await api.endItemActivation(item, reactorToken);
            }
        }
    }]
};

const SUPPRESS_LIDS = ['npc-rebake_npcf_suppress_archer', 'npcf_suppress_archer'];

/** @type {AutomationGroup} */
const movingTargetArcherAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.reaction(["onPreMove"]),
        outOfCombat: true,
        requireCanProvoke: true,
        evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const mover = triggerData.triggeringToken;
            if (!mover)
                return false;
            return api.findEffectsOnToken(mover, "Suppress", { extraFlags: { suppressSourceId: reactorToken.id } }).length > 0;
        },
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const mover = triggerData.triggeringToken;
            if (!mover)
                return;

            const preConfirm = async () =>
            {
                await triggerData.askToActivate({
                    title: "INTERRUPT MOVEMENT?",
                    icon: api.getActivationIcon("reaction"),
                    description: `<b>${mover.name}</b> is suppressed by <b>${reactorToken.name}</b>. Its movement can be interrupted.`,
                    originToken: mover,
                    relatedToken: reactorToken,
                    yesText: "Interrupt",
                    yesIcon: "fas fa-crosshairs",
                    noText: "Let pass"
                }, { extraData: { movingTargetMoverId: mover.id } });
                return false;
            };

            triggerData.cancelTriggeredMove?.(
                `<b>${reactorToken.name}</b> is interrupting <b>${mover.name}</b>'s movement.`,
                true,
                api.getTokenOwnerUserId(mover),
                preConfirm,
                null,
                { item, originToken: reactorToken, relatedToken: mover }
            );
        }
    }, {
        ...api.presets.ownActivation(),
        actionType: "Reaction",
        frequency: "1/Round",
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const moverId = triggerData.extraData?.movingTargetMoverId;
            const mover = moverId ? canvas.tokens.get(moverId) ?? null : null;
            const suppress = SUPPRESS_LIDS.map(lid => api.findItemByLid(reactorToken.actor, lid)).find(Boolean);
            const rangedOnly = weapon => !String(api.getWeaponType(weapon) ?? '').toLowerCase().includes('melee');

            if (suppress)
                await api.endItemActivation(suppress, reactorToken);
            await api.executeSkirmish(reactorToken.actor, null, mover, rangedOnly, { asReaction: true });
        }
    }]
};

/** @type {AutomationGroup} */
const sealantGunAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.setup(),
        onInit: async function (token, item, api)
        {
            await api.addItemFlags(item, { hudRange: 5 });
        }
    }, {
        name: "Sealant Gun",
        ...api.presets.ownActivation(),
        actionType: "Quick Action",
        frequency: "Unlimited",
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const targets = await api.chooseToken(reactorToken, {
                range: 5,
                count: 1,
                filter: target => api.hasLineOfSight(reactorToken, target),
                filterWarning: "No line of sight",
                title: "SEALANT GUN",
                description: "Select a character within Range 5.",
                icon: "fas fa-sticky-note"
            });

            const target = targets?.[0];
            if (!target)
                return;

            const isFriendly = api.isFriendly(reactorToken, target);

            if (isFriendly)
            {
                // Allied Path: Clear Burn, Apply Slowed
                await api.removeEffectsByNameFromTokens({ tokens: [target], effectNames: ['burn'] });
                await api.updateTokenSystem(target, { 'system.burn': 0 });
                await api.applyEffectsToTokens({
                    tokens: [target],
                    effectNames: ["slow"],
                    note: "Sealant Gun (Allied)",
                    duration: { label: 'end', turns: 1, rounds: 0 }
                });
            }
            else
            {
                // Hostile/Neutral Path: Save, Apply Slowed on fail, Always Place Zone
                await api.executeSaveVsEffect([target], {
                    stat: "AGI",
                    title: "Sealant Gun Save",
                    origin: reactorToken,
                    effects: ["slow"],
                    note: "Sealant Gun (Hostile)",
                    duration: { label: 'end', turns: 1, rounds: 0 }
                });
                // Burst 1 centered on target
                await api.placeZone(target, {
                    x: target.center.x,
                    y: target.center.y,
                    size: 1,
                    type: "Burst",
                    fillColor: "#e83bd1",
                    borderColor: "#000000",
                    difficultTerrain: { movementPenalty: 1, isFlatPenalty: true },
                    tmacGraphics: SEALANT_ZONE_GRAPHICS,
                    title: "Sealant",
                    icon: "fas fa-sticky-note",
                    centerLabel: "Sealant"
                });
            }
        }
    }]
};

const ENGINEER_MARK_NAME = "Engineer's Mark";

function engineerTurretSpec(tier, rebake, fortified = false)
{
    const detail = rebake
        ? "<p>Self-constructing turret deployed by an Engineer Rebake (up to 2 within Range 3, max 6 total). At the end of the Engineer's turn, attacks the nearest hostile character within Range 10.</p><p>All turrets are destroyed when the Engineer is destroyed. If the Engineer becomes Jammed or Stunned, turrets are disabled for the duration.</p>"
        : "<p>Self-constructing turret deployed by an Engineer (1 to adjacent space, max 6 total). On the Engineer's turn, attacks the nearest hostile character within Range 10.</p><p>All turrets are disabled if the Engineer is destroyed.</p>";

    return {
        lid: rebake ? `la_dep_engineer_rebake_turret_t${tier}_npc` : `la_dep_engineer_turret_t${tier}_npc`,
        name: "Engineer Turret",
        type: "Deployable",
        tags: [{ lid: "tg_drone" }],
        size: fortified ? 1 : 0.5,
        hp: rebake ? 1 : [5, 8, 10][tier - 1],
        evasion: 10,
        edef: 10,
        armor: 0,
        speed: 0,
        activation: "Quick",
        detail,
        actions: [{
            name: "Turret Attack (Auto)",
            activation: "Free",
            detail: `${rebake ? "At the end of" : "On"} the Engineer's turn, attack the nearest hostile within Range 10.<br><b>+${tier} vs Evasion, ${3 + tier} Kinetic damage.</b>`
        }]
    };
}

function engineerTurrets(ownerToken, api, lids)
{
    const ownerUuid = ownerToken?.actor?.uuid;
    if (!ownerUuid)
        return [];
    return (canvas.tokens?.placeables ?? []).filter(token =>
        lids.includes(token.actor?.system?.lid)
        && api.getLAFlag(token.document,'ownerActorUuid') === ownerUuid);
}

async function applyTurretAttackOverlay(api, reactorToken, deployedTokens)
{
    const tier = api.getTier(reactorToken);

    for (const deployedToken of deployedTokens)
    {
        if (!deployedToken?.actor)
            continue;
        await api.setActionOverlay(deployedToken.actor, "Turret Attack (Auto)", {
            laCombat: "attack",
            attack_bonus: tier,
            attack_type: "Ranged",
            damage: [{ val: String(3 + tier), type: "Kinetic" }]
        });
    }
}

function turretAttackAutomation(lids, jamDisables)
{
    return {
        ...api.presets.selfTrigger(["onTurnEnd"]),
        evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            return !jamDisables || !api.hasStatus(reactorToken, 'jammed', 'stunned');
        },
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const freeChoice = !jamDisables && api.findEffectsOnToken(reactorToken, ENGINEER_MARK_NAME).length > 0;

            for (const turret of engineerTurrets(reactorToken, api, lids))
            {
                const overlay = api.getActionOverlay(turret.actor, "Turret Attack (Auto)");
                if (!overlay || api.hasStatus(turret, 'shutdown'))
                    continue;

                const target = freeChoice
                    ? (await api.chooseToken(turret, {
                        count: 1,
                        range: 10,
                        includeSelf: false,
                        filter: other => api.hasLineOfSight(turret, other),
                        filterWarning: "No line of sight",
                        title: "ENGINEER'S MARK",
                        description: `Choose the target ${turret.name} attacks within Range 10.`
                    }))?.[0]
                    : api.getTokensInRange(turret, {
                        range: 10,
                        disposition: 'hostile',
                        includeDeployables: false,
                        filter: other => !api.hasStatus(other, 'hidden') && api.hasLineOfSight(turret, other)
                    })[0];

                if (target)
                    await api.executeExtraActionCombat(turret, { ...overlay, name: "Turret Attack (Auto)" }, null, { targets: [target], fxSourceToken: turret });
            }
        }
    };
}

function restockDroneHealInfo(droneToken)
{
    const lid = String(droneToken?.actor?.system?.lid ?? '');
    const isRebake = lid.includes('rebake');
    const tier = Number(lid.match(/_t([123])_/)?.[1] ?? 1);
    return { isRebake, healAmount: (isRebake ? [5, 8, 10] : [5, 10, 15])[tier - 1] };
}

function restockDroneSpec(tier, rebake)
{
    const heal = (rebake ? [5, 8, 10] : [5, 10, 15])[tier - 1];
    const defense = rebake ? 10 : [10, 12, 14][tier - 1];
    const effect = rebake ? `either regain ${heal} HP or reload one Loading weapon` : `regain ${heal} HP`;
    return {
        lid: rebake ? `la_dep_support_rebake_restock_drone_t${tier}_npc` : `la_dep_support_restock_drone_t${tier}_npc`,
        name: "Restock Drone",
        type: "Drone",
        size: 0.5,
        hp: [5, 8, 10][tier - 1],
        evasion: defense,
        edef: defense,
        armor: 0,
        speed: 0,
        activation: "Quick",
        detail: `<p>This drone can be deployed hovering in a space within Range 5. The next time an allied character moves through or next to the drone, it clamps on and discharges its reserves, letting them ${effect}.</p>`
    };
}

/** @type {AutomationGroup} */
const restockDroneSupportAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.ownDeploy(),
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const deployedTokens = triggerData.deployedTokens;
            if (!deployedTokens?.length)
                return;

            const deployedToken = deployedTokens[0];
            if (!deployedToken)
                return;

            await api.createAura(deployedToken, {
                name: "Restock Drone Zone",
                radius: 1,
                elevationAware: true,
                disposition: 1, // Allied
                height: { top: null, bottom: null },
                shape: {
                    type: "cylinder",
                    radius: 1
                },
                macros: [{
                    mode: "ENTER",
                    function: async (token, parent, aura, options) =>
                    {
                        const lancerApi = api;
                        if (!lancerApi || !options.hasEntered || options.isInit)
                            return;
                        if (lancerApi.getActiveGMId() !== game.user.id)
                            return;
                        if (!lancerApi.isFriendly(parent, token))
                            return;

                        const { healAmount, isRebake } = lancerApi.helpers.restockDrone.healInfo(parent);

                        // Find any loading weapons the entered token has that are unloaded
                        const weapons = lancerApi.getWeapons(token);

                        const unloadedWeapons = weapons.filter(i =>
                            i.system.tags?.some(tag => tag.lid === "tg_loading") &&
                            i.system.loaded === false
                        );

                        const choices = [
                            {
                                text: `Regain ${healAmount} HP`,
                                icon: "fas fa-heart",
                                callback: async () =>
                                {
                                    const currentHP = token.actor.system.hp.value;
                                    const maxHP = token.actor.system.hp.max;
                                    const newHP = Math.min(maxHP, currentHP + healAmount);
                                    await token.actor.update({ "system.hp.value": newHP });
                                    await parent.document.delete();
                                }
                            }
                        ];

                        if (isRebake && unloadedWeapons.length > 0)
                        {
                            choices.push({
                                text: "Reload a Loading Weapon",
                                icon: "fas fa-sync",
                                callback: async () =>
                                {
                                    const chosenWeapon = await lancerApi.reloadOneWeapon(token);
                                    if (chosenWeapon)
                                        await parent.document.delete();
                                }
                            });
                        }

                        await lancerApi.startChoiceCard({
                            title: "RESTOCK DRONE",
                            description: `${token.name} entered the Restock Drone's zone. Choose an interaction:`,
                            choices: choices,
                            icon: "fas fa-battery-full",
                            owner: token
                        });
                    }
                }]
            });
        }
    }, {
        ...api.presets.setup(),
        onInit: async function (token, item, api)
        {
            await api.addItemFlags(item, { deployRange: 5 });

            const isRebake = item.system.lid?.includes('rebake') || item.name.toLowerCase().includes("rebake");

            if (isRebake)
            {
                await api.addExtraDeploymentLids(item, [
                    { lid: "la_dep_support_rebake_restock_drone_t1_npc", tier: 1 },
                    { lid: "la_dep_support_rebake_restock_drone_t2_npc", tier: 2 },
                    { lid: "la_dep_support_rebake_restock_drone_t3_npc", tier: 3 }
                ]);
            }
            else
            {
                await api.addExtraDeploymentLids(item, [
                    { lid: "la_dep_support_restock_drone_t1_npc", tier: 1 },
                    { lid: "la_dep_support_restock_drone_t2_npc", tier: 2 },
                    { lid: "la_dep_support_restock_drone_t3_npc", tier: 3 }
                ]);
            }

            await api.setHidePrimaryAction(item);
        }
    }]
};

/** @type {AutomationGroup} */
const insulatedAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.setup(),
        onInit: async function (token, item, api)
        {
            await api.ensureLinkedBonus({
                items: [item],
                bonusData: {
                    id: `insulated_${item.id}`,
                    name: "Insulated",
                    type: "multi",
                    bonuses: [
                        { type: "immunity", subtype: "effect", effects: ["burn"] },
                        { type: "immunity", subtype: "damage", damageTypes: ["Burn"] }
                    ]
                },
                addOptions: { duration: 'constant' }
            });
        }
    }]
};

/** @type {AutomationGroup} */
const regenerativeShieldingAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.setup(),
        onInit: async function (token, item, api)
        {
            await api.ensureLinkedBonus({
                items: [item],
                bonusData: {
                    id: `regenerative_shielding_${item.id}`,
                    name: "Regenerative Shielding",
                    type: "multi",
                    bonuses: [
                        { type: "immunity", subtype: "effect", effects: ["slow", "impaired"] },
                        { type: "immunity", subtype: "crit" }
                    ]
                },
                addOptions: { duration: 'constant' }
            });
        }
    }]
};

// Defense Net & Ring of Fire


const DEFENSE_NET_LOCKOUT = "Defense Net Offline";

async function teardownDefenseNet(reactorToken, item, api, forced = false, lockout = false, notify = true)
{
    const cleanup = async () =>
    {
        const affected = api.getTokensInAura(reactorToken, 'Defense Net') ?? [];

        await api.removeEffectsByNameFromTokens({
            tokens: affected,
            effectNames: ['shredded'],
            extraFlags: { ringOfFireSource: reactorToken.id }
        });

        await api.removeEffectsByNameFromTokens({
            tokens: [reactorToken],
            effectNames: ['immobilized'],
            extraFlags: { defenseNetSource: reactorToken.id }
        });

        for (const token of [reactorToken, ...affected])
            await api.removeGlobalBonus(token.actor, bonus => bonus.context?.ownerTokenId === reactorToken.id);

        const deletedAuras = await api.deleteAuras(reactorToken, { name: 'Defense Net' });

        if (deletedAuras.length && game.modules.get('sequencer')?.active)
        {
            for (const aura of deletedAuras)
                Sequencer.EffectManager.endEffects({ origin: aura.id });
        }

        if (forced)
            await api.endItemActivation(item, reactorToken);

        if (lockout)
        {
            await api.applyEffectsToTokens({
                tokens: [reactorToken],
                effectNames: [{
                    name: DEFENSE_NET_LOCKOUT,
                    isCustom: true,
                    icon: whiteIcon(item.img),
                    description: "Defense Net can't be reactivated until the end of this character's next turn."
                }],
                note: "Defense Net offline",
                duration: api.untilEndOfTurn(reactorToken)
            });
        }
    };

    await cleanup();

    if (forced && notify)
    {
        await api.startChoiceCard({
            title: 'DEFENSE NET - FORCED OFFLINE',
            description: `<b>${reactorToken.name}</b>'s Defense Net has been forcibly shut down.`,
            icon: 'fas fa-shield-alt',
            mode: 'or',
            choices: [{ text: 'Acknowledged', icon: 'fas fa-check' }]
        });
    }
}

const RING_OF_FIRE_LIDS = ['npcf_ring_of_fire_aegis', 'npc-rebake_npcf_ring_of_fire_aegis'];

// Driven by the Defense Net aura; registered so the HUD marks it automated.
/** @type {AutomationGroup} */
const ringOfFireAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.setup()
    }]
};

function hasRingOfFire(parent, la)
{
    return RING_OF_FIRE_LIDS.some(lid => la.findItemByLid(parent.actor, lid));
}

// Heat is once per round per victim; shredded tracks presence so it comes back on re-entry.
async function applyRingOfFire(token, parent, la, gated = true)
{
    if (!gated || await la.consumeOncePerRound(parent, 'ring_of_fire', token))
        await la.executeDamageRoll(parent, [token], 2, 'Heat', 'Ring of Fire');
    await la.applyEffectsToTokens(
        { tokens: [token], effectNames: ['shredded'], duration: { label: 'indefinite' } },
        { ringOfFireSource: parent.id }
    );
}

function buildRingOfFireTurnStartCallback()
{
    return async (token, parent) =>
    {
        const la = api;
        if (!la || !token?.actor || !parent?.actor)
            return;
        if (!la.helpers.ringOfFire.has(parent, la) || !la.isHostile(parent, token))
            return;
        await la.helpers.ringOfFire.apply(token, parent, la, false);
    };
}

async function applyDefenseNetBonuses(token, reactorToken, api)
{
    const defNetCondition = (_state, actor) =>
    {
        const bonuses = api.getGlobalBonuses(actor);
        return !bonuses.some(bonus => bonus.context?.ownerTokenId === reactorToken.id);
    };

    /** @type {any[]} */
    const subBonuses = [
        { type: 'difficulty', val: 2, applyToTargetter: true, condition: defNetCondition },
        { type: 'immunity', subtype: 'crit', applyToTargetter: true, condition: defNetCondition }
    ];

    if (token.id !== reactorToken.id && api.isFriendly(reactorToken, token))
    {
        subBonuses.push({ type: 'immunity', subtype: 'effect', effects: ['impaired', 'slow'] });
        await api.removeEffectsByNameFromTokens({ tokens: [token], effectNames: ['impaired', 'slow'] });
    }

    await api.addGlobalBonus(token.actor, {
        id: `defense-net-${reactorToken.id}`,
        name: 'Defense Net',
        type: 'multi',
        bonuses: subBonuses,
        context: { ownerTokenId: reactorToken.id }
    }, { duration: 'indefinite' });
}

function buildDefenseNetAuraCallback()
{
    return async (token, parent, aura, options) =>
    {
        if (options.isPreview)
            return;

        const la = api;
        if (!la)
            return;

        if (options.hasEntered)
            await la.helpers.defenseNet.apply(token, parent, la);
        else
            await la.removeGlobalBonus(token.actor, b => b.context?.ownerTokenId === parent.id);

        if (!la.helpers.ringOfFire.has(parent, la) || !la.isHostile(parent, token))
            return;

        if (options.hasEntered)
            await la.helpers.ringOfFire.apply(token, parent, la);
        else
        {
            await la.removeEffectsByNameFromTokens({
                tokens: [token],
                effectNames: ['shredded'],
                extraFlags: { ringOfFireSource: parent.id }
            });
        }
    };
}

/**
 * @returns {AutomationGroup}
 */
function buildDefenseNetAutomation(radius, isRebake = false)
{

    /** @type {AutomationConfig[]} */
    const automations = [
        {
            ...api.presets.selfTrigger(["onActivation", "onEndActivation"]),
            actionType: "Full Action",
            onlyOnSourceMatch: true,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                if (triggerType === "onEndActivation")
                {
                    await teardownDefenseNet(reactorToken, item, api, false);
                    return;
                }

                await api.setItemAsActivated(item, reactorToken, "Protocol", "Collapse the Defense Net");
                await api.applyEffectsToTokens(
                    { tokens: [reactorToken], effectNames: ['immobilized'], duration: { label: 'unlimited' } },
                    { defenseNetSource: reactorToken.id }
                );

                const aura = await api.createAura(reactorToken, {
                    name: 'Defense Net',
                    radius,
                    elevationAware: true,
                    macros: [
                        { function: buildDefenseNetAuraCallback() },
                        { function: buildRingOfFireTurnStartCallback(), mode: 'TARGET_TURN_START' }
                    ]
                });

                await applyDefenseNetBonuses(reactorToken, reactorToken, api);

                if (aura && game.modules.get('sequencer')?.active)
                {
                    const tokenSize = reactorToken.document.width;
                    const diameter = (radius + 0.33 + tokenSize) * 2 * (canvas.grid.size || 100);
                    new Sequence()
                        .effect()
                        .file("jb2a.shield.03.loop.white")
                        .attachTo(reactorToken)
                        .size(diameter)
                        .persist()
                        .origin(aura.id)
                        .play();
                }
            }
        },
        {
            ...api.presets.selfTrigger(["onStatusApplied", "onDestroyed"]),
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                if (!api.isItemActivated(reactorToken, item))
                    return false;
                return triggerType === "onDestroyed" || ['stunned', 'jammed'].includes(triggerData.statusId);
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const destroyed = triggerType === "onDestroyed";
                await teardownDefenseNet(reactorToken, item, api, true, isRebake && !destroyed, !destroyed);
            }
        }
    ];

    if (isRebake)
    {
        automations.push(
            {
                ...api.presets.selfTrigger(["onHeatGain"]),
                evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    if (!api.isItemActivated(reactorToken, item))
                        return false;

                    const actor = reactorToken.actor;
                    return (triggerData.currentHeat ?? 0) > (actor.system?.heat?.max ?? Infinity);
                },
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    await teardownDefenseNet(reactorToken, item, api, true, true);
                }
            },
            {
                triggers: ["onMiss", "onTechMiss"],
                triggerSelf: false,
                triggerOther: true,
                autoActivate: true,
                outOfCombat: true,
                ...api.presets.codeInstead(),
                evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    if (!api.isItemActivated(reactorToken, item))
                        return false;

                    const inNet = token => api.getGlobalBonuses(token.actor)
                        .some(bonus => bonus.context?.ownerTokenId === reactorToken.id);

                    const attacker = triggerData.triggeringToken;
                    if (attacker && inNet(attacker))
                        return false;
                    return triggerData.hitTokens.some(inNet);
                },
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    api.afterFx(() => api.executeDamageRoll(
                        triggerData.triggeringToken ?? reactorToken,
                        [reactorToken],
                        2, 'Heat', 'Defense Net - Miss'
                    ));
                }
            },
            {
                ...api.presets.selfTrigger(["onInitActivation"]),
                onlyOnSourceMatch: true,
                evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    return !!api.findEffectOnToken(reactorToken, DEFENSE_NET_LOCKOUT);
                },
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    triggerData.cancelAction("Defense Net can't be reactivated until the end of this character's next turn.", "DEFENSE NET");
                }
            }
        );
    }

    return { itemType: "npc_feature", reactions: automations };
}

/** @type {AutomationGroup} */
const lesserSightAutomation = {
    itemType: "npc_feature",
    reactions: [
        // R0: onInit - constant target_modifier bonus bypassing invisibility within 3
        {
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                await api.ensureLinkedBonus({
                    items: [item],
                    bonusData: {
                        id: `lesser-sight-no-invisible-${item.id}`,
                        name: "Lesser Sight",
                        type: "target_modifier",
                        subtype: "no_invisible",
                        applyToCondition: (target, state, reactorToken) =>
                        {
                            if (!reactorToken || !target)
                                return false;

                            const laApi = api;
                            if (!laApi)
                                return false;
                            if (laApi.getTokenDistance(reactorToken, target) > 3)
                                return false;
                            return target.actor?.effects?.some(effect => effect.statuses?.has('invisible'));
                        }
                    },
                    addOptions: { duration: 'constant' }
                });
            }
        },
        // R1: onInitActivation - block Hide for hostile within range 3
        {
            triggers: ["onInitActivation"],
            triggerSelf: false,
            triggerOther: true,
            autoActivate: true,
            outOfCombat: true,
            awaitActivationCompletion: true,
            checkReaction: false,
            ...api.presets.codeInstead(),
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                if (triggerData.actionName !== 'Hide')
                    return false;

                const token = triggerData.triggeringToken;
                if (!token?.actor)
                    return false;
                if (!api.isHostile(reactorToken, token))
                    return false;
                return (triggerData.distanceToTrigger ?? Infinity) <= 3;
            },
            activationCode: async function (triggerType, triggerData, reactorToken)
            {
                triggerData.cancelAction(`Cannot Hide - within Lesser Sight of ${reactorToken.name}.`);
            }
        }
    ]
};

/** @type {AutomationGroup} */
const guardianTraitAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.setup(),
        onInit: async function (token, item, api)
        {
            await api.ensureLinkedEffect({
                items: [item],
                effectNames: ['guardian'],
                note: item.name,
                duration: { label: 'permanent' }
            });
        }
    }]
};

function _damageEntryFor(triggerData, target)
{
    return (triggerData.flowState?.data?.targets ?? []).find(candidate => candidate?.target?.id === target?.id) ?? null;
}

function _queueAfterDamage(triggerData, target, spec)
{
    const entry = _damageEntryFor(triggerData, target);
    if (!entry)
        return false;
    entry.laAfterApply = [...(entry.laAfterApply ?? []), spec];
    return true;
}

const ringOfFireAutomations = Object.fromEntries(RING_OF_FIRE_LIDS.map(lid => [lid, ringOfFireAutomation]));

const smokeLaunchersAutomations = (function ()
    {
        /** @type {AutomationGroup} */
        const smokeLaunchers = {
            itemType: "npc_feature",
            reactions: [{
                ...api.presets.ownActivation(),
                actionType: "Quick Action",
                usesPerRound: 1,
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    await api.placeZone(reactorToken, {
                        range: 5,
                        size: 2,
                        count: 2,
                        type: "Blast",
                        tmacGraphics: api.smokeZoneGraphics(),
                        statusEffects: ["cover_soft"],
                        title: "SMOKE LAUNCHERS",
                        description: "Place one or two Blast 2 smoke zones within Range 5.",
                        icon: "fas fa-smog",
                        centerLabel: "Smoke",
                        expires: { on: 'ownerTurnStart' }
                    });
                }
            }]
        };

        return {
            "nrfaw-npc_carrier_SmokeLaunchers": smokeLaunchers,
            "npc_carrier_SmokeLaunchers": smokeLaunchers
        };
    })();

const nanoRepairCloudAutomations = (function ()
    {
        /** @type {AutomationGroup} */
        const nanoRepairCloud = {
            itemType: "npc_feature",
            reactions: [
                {
                    ...api.presets.setup(),
                    onInit: async function (token, item, api)
                    {
                        await api.addItemFlags(item, { hudRange: 'sensors' });
                        await api.ensureAura(item, {
                            name: "Nano-Repair Cloud",
                            radius: 1,
                            elevationAware: true,
                            lineColor: "#7ec0ee",
                            lineWidth: 2,
                            lineOpacity: 0.7,
                            fillColor: "#7ec0ee",
                            fillOpacity: 0.05,
                            ...OWNER_ONLY_AURA_VISIBILITY
                        });
                    }
                },
                {
                    triggers: ["onRoll"],
                    triggerSelf: false,
                    triggerOther: true,
                    outOfCombat: true,
                    autoActivate: true,
                    awaitActivationCompletion: true,
                    ...api.presets.codeInstead(),
                    evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                    {
                        if (triggerData.rollType !== 'skillRoll')
                            return false;
                        if (triggerData.isReroll)
                            return false;

                        const ally = triggerData.triggeringToken;
                        if (!ally?.actor || ally.actor.type === 'deployable')
                            return false;
                        if (!api.isFriendly(reactorToken, ally))
                            return false;
                        if (api.getMinGridDistance(reactorToken, ally) > 1)
                            return false;
                        return true;
                    },
                    activationCode: async function (triggerType, triggerData, reactorToken)
                    {
                        await triggerData.reroll(`${reactorToken.name} - Nano-Repair Cloud`, 'highest', 'NANO-REPAIR CLOUD', true);
                    }
                }
            ]
        };

        return {
            "npcf_nano_repair_cloud_support": nanoRepairCloud,
            "npc-rebake_npcf_nano-repair_cloud_support": nanoRepairCloud
        };
    })();

const lightningReflexesAutomations = Object.fromEntries([
        "npcf_lightning_reflexes_veteran",
        "npc-rebake_npcf_lightning_reflexes_veteran"
    ].map(lid => [lid, {
        itemType: "npc_feature",
        reactions: [{
            triggers: ["onAttack"],
            onlyOnSourceMatch: false,
            triggerSelf: false,
            triggerOther: true,
            autoActivate: true,
            outOfCombat: true,
            actionType: "Automation",
            ...api.presets.codeInstead(),
            evaluate: function (triggerType, triggerData)
            {
                return triggerData.isTarget;
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const weaponSize = api.getWeaponSize(triggerData.flowState?.item);
                const isHeavyOrSuperheavy = weaponSize === "Heavy" || weaponSize === "Superheavy";

                if (!isHeavyOrSuperheavy)
                    return;

                const result = await api.asOwner(reactorToken, {
                    title: "LIGHTNING REFLEXES",
                    description: `Waiting for <b>${reactorToken.name}</b>'s player to roll…`,
                    item
                }).rollCard({
                    title: "LIGHTNING REFLEXES",
                    description: `<b>${reactorToken.name}</b> is hit by a heavy weapon - roll 1d6, on 5+ avoid the hit!`,
                    roll: "1d6",
                    allowEdit: false,
                    originToken: reactorToken,
                    item
                });

                if (result?.total >= 5)
                {
                    api.injectBonusToFlowState(triggerData.flowState, {
                        id: `lightning-reflexes-${reactorToken.id}`,
                        name: "Lightning Reflexes",
                        type: "immunity",
                        subtype: "hit"
                    });
                }
            }
        }]
    }]));

const feignDeathAutomations = Object.fromEntries([
        "npcf_feign_death_veteran",
        "npc-rebake_npcf_feign_death_veteran"
    ].map(lid => [lid, {
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.selfTrigger(["onDestroyed"]),
            actionType: "Automation",
            evaluate: function (triggerType, triggerData, reactorToken)
            {
                return !api.getLAFlag(reactorToken.document,"feign_death");
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const gmUserId = api.getActiveGMId();
                await api.startChoiceCard({
                    title: "FEIGN DEATH",
                    description: `Does <b>${reactorToken.name}</b> feign death?`,
                    item,
                    originToken: reactorToken,
                    userIdControl: gmUserId,
                    choices: [{
                        text: "Feign Death",
                        icon: "fas fa-skull",
                        callback: async () =>
                        {
                            const tokenData = reactorToken.document.toObject();
                            tokenData.hidden = true;
                            foundry.utils.setProperty(tokenData, "flags.lancer-automations.feign_death", true);
                            const [newTokenDoc] = await canvas.scene.createEmbeddedDocuments("Token", [tokenData]);
                            await (/** @type {any} */(newTokenDoc.actor)).update({
                                "system.hp.value": 1,
                                "system.structure.value": 1,
                                "system.stress.value": 1
                            });
                        }
                    }]
                });
            }
        }]
    }]));

const climberAutomations = Object.fromEntries([
        "npc-rebake_npcf_climber_sniper",
        "moff_climber_infiltrator",
        "npcf_climber_sniper",
        "ubrg_npcf_climber_spider",
        "ubrg_npcf_climber_ghul"
    ].map(lid => [lid, {
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                await api.ensureLinkedEffect({
                    items: [item],
                    effectNames: ['climber'],
                    note: "Climber",
                    duration: { label: 'permanent' }
                });
            }
        }]
    }]));

api.registerUserHelper('ringOfFire.has', hasRingOfFire);

api.registerUserHelper('ringOfFire.apply', applyRingOfFire);

api.registerUserHelper('defenseNet.apply', applyDefenseNetBonuses);

api.registerUserHelper('restockDrone.healInfo', restockDroneHealInfo);

export {
    whiteIcon,
    zoneGraphics,
    suppressArcherAutomation,
    movingTargetArcherAutomation,
    sealantGunAutomation,
    ENGINEER_MARK_NAME,
    engineerTurretSpec,
    engineerTurrets,
    applyTurretAttackOverlay,
    turretAttackAutomation,
    restockDroneSpec,
    restockDroneSupportAutomation,
    insulatedAutomation,
    regenerativeShieldingAutomation,
    buildDefenseNetAutomation,
    lesserSightAutomation,
    guardianTraitAutomation,
    _damageEntryFor,
    _queueAfterDamage,
    ringOfFireAutomations,
    smokeLaunchersAutomations,
    nanoRepairCloudAutomations,
    lightningReflexesAutomations,
    feignDeathAutomations,
    climberAutomations,
};
