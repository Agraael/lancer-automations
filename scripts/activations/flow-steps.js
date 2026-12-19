/* global canvas, ui, game, ChatMessage */

import { injectExtraDataUtility } from './flows.js';
import { getLAFlag, setLAFlag } from '../tools/flag-utils.js';
import { flowActionTitle, stripFlowTag } from '../tools/flow-title.js';
import { getModuleSetting } from '../tools/settings-utils.js';
import { accDiffTargetToken, getMinGridDistance } from '../combat/grid-helpers.js';
import { applyDamageImmunities, getApplicableImmunityBonuses, getApplicableDefenseBonuses, getAttackImmunityBonuses, convertHeatToEnergyIfHeatless, consumeImmunityUse, burnBonusUsageForFlow, bonusCoversDamage } from '../bonuses/genericBonuses.js';
import { isAoeDamage } from '../tools/weapon-bonus-utils.js';
import { consumeVulnerable } from '../bonuses/vulnerable-consume.js';
import { stampVariableTargets } from '../bonuses/variable-damage.js';
import { findEffectOnToken } from '../bonuses/flagged-effects.js';
import { getActiveGMId, startChoiceCard } from '../interactive/network.js';
import { resolveDeployableSourceItem } from '../interactive/deployables.js';
import { consumeReaction, executeExtraActionCombat } from '../tools/misc-tools.js';
import { broadcastFocus } from '../tools/auto-focus.js';
import { broadcastFloatTokenText } from '../tools/float-text.js';
import { getActionOverlay } from '../interactive/action-overlays.js';
import { consumePerFrequencyForItem, itemAllTags } from '../combat/per-frequency-tags.js';
import { getAutoConsumeDisabled } from '../interactive/extra-config.js';
import { handleTrigger, _advanceMoveStack, _wipeMoveStack, _isActiveMoveStackFor } from '../main.js';
import { noteActivation } from '../movement/move-tracking.js';
import { recordAction, noteTriggerResults, ordnanceWindowClosed } from '../tah/action-tape.js';
import { captureAppliedEffects, flowChanges } from '../tah/tape-changes.js';
import { billingActor } from '../interactive/deployable-owner.js';
import { weaponTypeIcon } from '../tah/item-helpers.js';
import { recordRollSnapshot } from '../uplink/snapshots.js';

import { localize, localizeFormat } from '../tools/string-utils.js';
import { renderLATemplate } from '../tools/template-utils.js';
import { trackerSnapshot, slotLedger, quickOnlyGranted } from '../combat/action-extras.js';
import { spendReactionForTape, runHeldReactionHook } from '../tools/action-economy.js';
import { isOrdnanceWeapon } from '../combat/action-limits.js';
import { canEngage } from '../combat/overwatch.js';
import { setTableRoll } from './reroll.js';

// Stat rolls are built on an actor, so the item/action they belong to only exists if a caller stamped it.
function checkAttribution(state)
{
    const uuid = state.la_extraData?.sourceItemUuid;
    return {
        item: uuid ? fromUuidSync(uuid) : null,
        actionName: state.la_extraData?.sourceAction ?? null
    };
}

function attackActionData(state, weapon)
{
    return {
        type: state.data?.type || "attack",
        title: state.data?.title || weapon?.name || "Attack",
        action: {
            name: state.data?.title || weapon?.name || "Attack"
        },
        detail: state.data?.effect || weapon?.system?.effect || "",
        attack_type: state.data?.attack_type || "Ranged",
        tags: state.data?.tags || weapon?.system?.tags || [],
        flowState: state
    };
}

function techActionData(state, techItem)
{
    return {
        type: state.data?.type || "tech",
        title: state.data?.title || techItem?.name || "Tech Attack",
        action: {
            name: state.data?.title || techItem?.name || "Tech Attack"
        },
        detail: state.data?.effect || techItem?.system?.effect || "",
        isInvade: state.data?.invade || false,
        tags: state.data?.tags || techItem?.system?.tags || [],
        flowState: state
    };
}

export async function onAttackStep(state)
{
    state = injectExtraDataUtility(state);
    const actor = state.actor;
    const item = state.item;
    const token = actor?.token ? canvas.tokens.get(actor.token.id) : actor?.getActiveTokens()?.[0];
    const weapon = item;
    const targetInfos = state.data?.acc_diff?.targets || [];
    const targets = targetInfos.map(accDiffTargetToken).filter(Boolean);
    broadcastFocus('attack', [token, ...targets]);
    recordRollSnapshot('attack', state);

    if (isOrdnanceWeapon(weapon))
    {
        const engaged = targets.filter(target => canEngage(token, target) && getMinGridDistance(token, target) <= 1);
        if (engaged.length)
            ui.notifications.warn(localizeFormat('LA.notify.ordnanceEngagedTarget', { weapon: weapon.name, targets: engaged.map(target => target.name).join(', ') }));
    }

    const actionData = attackActionData(state, weapon);

    if (token && !state.la_extraData?.tapeRecorded)
    {
        const tapeAction = state.la_extraData?.tapeAction ?? null;

        const tapeId = await recordAction(token, {
            name: tapeAction?.name ?? actionData.title,
            activation: tapeAction?.activation ?? state.data?.action?.activation ?? 'Quick',
            item: weapon,
            type: 'attack',
            icon: weapon ? weaponTypeIcon(weapon) : 'mdi mdi-target',
            tracker: state.la_extraData?.reactionTracker ?? null
        });

        if (tapeId)
            state.injectFlowExtraData({ tapeId });
    }

    await handleTrigger('onAttack', {
        triggeringToken: token,
        weapon,
        targets,
        attackType: actionData.attack_type,
        actionName: actionData.title,
        tags: actionData.tags,
        actionData,
        flowState: state
    });
    return true;
}

// printAttackCard serializes hit/crit into the message flag, so this has to run ahead of it.
async function announceAttackImmunity(token, label, body, bonuses, fill)
{
    broadcastFloatTokenText(token, label, fill);
    const sources = [...new Set(bonuses.map(bonus => bonus.source || bonus.name).filter(Boolean))];
    const from = sources.length ? localizeFormat('LA.flow.immunityFrom', { sources: sources.join(', ') }) : '';
    await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ token: token.document }),
        content: (await renderLATemplate('flow/chat-notice.html', { label, body, from })).trim()
    });
}

export async function hitImmunityStep(state)
{
    state = injectExtraDataUtility(state);
    const targetInfos = state.data?.acc_diff?.targets || [];
    const hitResults = state.data?.hit_results || [];
    const attackerToken = state.actor?.token ? canvas.tokens.get(state.actor.token.id) : state.actor?.getActiveTokens?.()?.[0];

    for (let index = 0; index < hitResults.length; index++)
    {
        const hitResult = hitResults[index];
        const targetToken = hitResult?.target ?? accDiffTargetToken(targetInfos[index]);
        const attackResult = state.data?.attack_results?.[index];

        if (!targetToken)
            continue;

        const immunityBonuses = (subtype) => getAttackImmunityBonuses(targetToken.actor, subtype, state.actor, state, { defenderToken: targetToken, attackerToken });

        const critImmunity = immunityBonuses('crit');

        if (critImmunity.length > 0 && (hitResult?.crit || attackResult?.crit))
        {
            if (hitResult)
                hitResult.crit = false;
            if (attackResult)
                attackResult.crit = false;
            await announceAttackImmunity(targetToken, localize('LA.flow.critImmune'), localizeFormat('LA.notify.immuneToCrits', { name: targetToken.name }), critImmunity, 0xcccccc);
            await consumeImmunityUse(targetToken.actor, 'crit', state, { bonuses: critImmunity });
        }

        const missImmunity = immunityBonuses('miss');
        const hitImmunity = immunityBonuses('hit');

        if (missImmunity.length > 0 && hitImmunity.length > 0)
        {
            await announceAttackImmunity(targetToken, localize('LA.flow.immunityWash'), localizeFormat('LA.notify.immuneMissAndHit', { name: targetToken.name }), [...missImmunity, ...hitImmunity], 0x999999);
            continue;
        }

        if (missImmunity.length > 0 && (hitResult?.miss || attackResult?.miss))
        {
            if (hitResult)
                hitResult.hit = true;
            if (attackResult)
                attackResult.hit = true;
            await announceAttackImmunity(targetToken, localize('LA.flow.missImmune'), localizeFormat('LA.notify.immuneToMiss', { name: targetToken.name }), missImmunity, 0xffa500);
            await consumeImmunityUse(targetToken.actor, 'miss', state, { bonuses: missImmunity });
        }

        if (hitImmunity.length > 0 && (hitResult?.hit || attackResult?.hit))
        {
            if (hitResult)
            {
                hitResult.hit = false;
                hitResult.crit = false;
            }

            if (attackResult)
            {
                attackResult.hit = false;
                attackResult.crit = false;
            }

            await announceAttackImmunity(targetToken, localize('LA.flow.hitImmune'), localizeFormat('LA.notify.immuneToHits', { name: targetToken.name }), hitImmunity, 0xcccccc);
            await consumeImmunityUse(targetToken.actor, 'hit', state, { bonuses: hitImmunity });
        }
    }

    return true;
}

export async function onHitMissStep(state)
{
    state = injectExtraDataUtility(state);
    const actor = state.actor;
    const weapon = state.item;
    const token = actor?.token ? canvas.tokens.get(actor.token.id) : actor?.getActiveTokens()?.[0];
    const targetInfos = state.data?.acc_diff?.targets || [];
    const hitResults = state.data?.hit_results || [];

    const actionData = attackActionData(state, weapon);

    const hitTargets = [];
    const missTargets = [];

    for (let index = 0; index < hitResults.length; index++)
    {
        const hitResult = hitResults[index];
        const targetToken = hitResult?.target ?? accDiffTargetToken(targetInfos[index]);
        const roll = hitResult?.roll || state.data?.attack_results?.[index]?.roll;

        if (!targetToken)
            continue;

        if (hitResult?.hit)
            hitTargets.push({ target: targetToken, roll: roll, crit: hitResult?.crit || false });
        else
            missTargets.push({ target: targetToken, roll: roll });
    }

    if (hitTargets.length > 0)
    {
        await handleTrigger('onHit', {
            triggeringToken: token,
            weapon,
            targets: hitTargets,
            attackType: actionData.attack_type,
            actionName: actionData.title,
            tags: actionData.tags,
            actionData,
            flowState: state
        });
    }

    if (missTargets.length > 0)
    {
        await handleTrigger('onMiss', {
            triggeringToken: token,
            weapon,
            targets: missTargets,
            attackType: actionData.attack_type,
            actionName: actionData.title,
            tags: actionData.tags,
            actionData,
            flowState: state
        });
    }

    await burnBonusUsageForFlow(state);
    return true;
}

export async function onPreDamageStep(state)
{
    state = injectExtraDataUtility(state);
    const actor = state.actor;
    const item = state.item;
    const token = actor?.token ? canvas.tokens.get(actor.token.id) : actor?.getActiveTokens()?.[0];
    const weapon = item;

    const actionData = attackActionData(state, weapon);

    return runCancellableStep(state, {
        trigger: 'onPreDamage',
        cancelKey: 'cancelDamage',
        reason: "This damage roll has been prevented.",
        title: localize('LA.dialogTitle.damagePrevented'),
        token,
        data: {
            weapon,
            targets: (state.data?.hit_results ?? []).map(hitResult => hitResult.target).filter(Boolean),
            attackType: actionData.attack_type,
            // The damage flow titles itself "<weapon> DAMAGE"; onlyOnSourceMatch compares against the item name.
            actionName: weapon?.name ?? actionData.title,
            tags: actionData.tags,
            actionData
        }
    });
}

function assertFlowTargets(tokens)
{
    const ids = tokens.filter(Boolean).map(token => token.id);
    if (!ids.length)
        return;
    /** @type {any} */ (canvas.tokens).setTargets(ids);
}

export async function assertAttackTargetsStep(state)
{
    assertFlowTargets((state.data?.acc_diff?.targets ?? []).map(accDiffTargetToken));
    return true;
}

export async function assertDamageTargetsStep(state)
{
    assertFlowTargets((state.data?.hit_results ?? []).map(hitResult => hitResult?.target));
    return true;
}

const TAG_ACTIVATIONS = {
    "tg_quick_action": "Quick",
    "tg_full_action": "Full",
    "tg_reaction": "Reaction",
    "tg_protocol": "Protocol",
    "tg_free_action": "Free"
};

export async function onDamageStep(state)
{
    state = injectExtraDataUtility(state);
    const actor = state.actor;
    const item = state.item;
    const token = actor?.token ? canvas.tokens.get(actor.token.id) : actor?.getActiveTokens()?.[0];
    const weapon = item;

    const targets = state.data?.targets || [];
    broadcastFocus('damage', [token, ...targets.map(targetInfo => targetInfo.target)]);
    recordRollSnapshot('damage', state);
    stampVariableTargets(state);

    const actionData = attackActionData(state, weapon);
    const aoe = isAoeDamage(state);
    const archaic = itemAllTags(weapon).some(tag => tag?.lid === 'tg_archaic');
    const zeroDamage = damages => damages.map(damage => ({ ...damage, ...(damage.val !== undefined ? { val: 0 } : {}), ...(damage.amount !== undefined ? { amount: 0 } : {}) }));

    for (const targetInfo of targets)
    {
        const targetToken = targetInfo.target;
        const isCrit = targetInfo.crit || false;
        const isHit = targetInfo.hit || isCrit;
        const archaicVsMech = archaic && targetToken.actor?.type === 'mech';
        let immunities = null;

        if (archaicVsMech)
        {
            targetInfo.damage = zeroDamage(targetInfo.damage ?? []);
            targetInfo.bonus_damage = Array.isArray(targetInfo.bonus_damage) ? zeroDamage(targetInfo.bonus_damage) : targetInfo.bonus_damage;
            broadcastFloatTokenText(targetToken, 'Immune', 0xcccccc);
        }

        if (targetInfo.damage && targetToken.actor)
        {
            immunities = getApplicableImmunityBonuses(targetToken.actor, 'damage', state, { ownerTokenId: targetToken.id, otherToken: token })
                .filter(bonus => bonusCoversDamage(bonus, aoe));

            targetInfo.laImmunity = immunities.map(bonus => bonus.id).filter(Boolean);
            const preTotal = targetInfo.damage.reduce((sum, damage) => sum + (Number(damage.amount ?? damage.val) || 0), 0);
            targetInfo.damage = applyDamageImmunities(targetToken.actor, targetInfo.damage, state, immunities, aoe);
            const postTotal = targetInfo.damage.reduce((sum, damage) => sum + (Number(damage.amount ?? damage.val) || 0), 0);

            if (postTotal < preTotal)
            {
                await consumeImmunityUse(targetToken.actor, 'damage', state, { bonuses: immunities });
                broadcastFloatTokenText(targetToken, 'Immune', 0xcccccc);
            }

            targetInfo.damage = convertHeatToEnergyIfHeatless(targetToken.actor, targetInfo.damage);
        }

        if (targetToken.actor)
        {
            // Rides into the damage card via printDamageCard's spread, so every client sees the same verdict.
            const resistances = getApplicableDefenseBonuses(targetToken.actor, 'resistance', state, { ownerTokenId: targetToken.id, otherToken: token })
                .filter(bonus => bonusCoversDamage(bonus, aoe) && bonus.id);

            const vulnerabilities = getApplicableDefenseBonuses(targetToken.actor, 'vulnerability', state, { ownerTokenId: targetToken.id, otherToken: token })
                .filter(bonus => bonusCoversDamage(bonus, aoe) && bonus.id);

            const typesOf = bonuses => [...new Set(bonuses.flatMap(bonus => (bonus.damageTypes ?? []).map(type => type.toLowerCase())).filter(type => type !== 'aoe' || aoe))];

            targetInfo.laResistance = resistances.map(bonus => bonus.id);
            targetInfo.laVulnerability = vulnerabilities.map(bonus => bonus.id);
            targetInfo.laAoe = aoe;
            targetInfo.laVerdict = {
                ...(archaicVsMech ? { immune: ['kinetic', 'energy', 'explosive', 'burn', 'heat', 'infection'] } : immunities ? { immune: typesOf(immunities.filter(bonus => bonus.id)) } : {}),
                resist: [...new Set([...['kinetic', 'energy', 'explosive', 'burn', 'heat', 'infection'].filter(type => targetToken.actor.system?.resistances?.[type]), ...typesOf(resistances)])],
                vulnerable: typesOf(vulnerabilities),
            };
        }

        if (Array.isArray(targetInfo.bonus_damage) && targetToken.actor)
            targetInfo.bonus_damage = convertHeatToEnergyIfHeatless(targetToken.actor, targetInfo.bonus_damage);

        const targetDamages = targetInfo.damage?.map(damage => damage.amount ?? damage.val) || [];
        const targetTypes = targetInfo.damage?.map(damage => damage.type) || [];

        if (targetDamages.length > 0)
        {
            await handleTrigger('onDamage', {
                triggeringToken: token,
                weapon,
                target: targetToken,
                damages: targetDamages,
                types: targetTypes,
                isCrit,
                isHit,
                attackType: actionData.attack_type,
                actionName: actionData.title,
                tags: actionData.tags,
                actionData,
                flowState: state
            });
        }
    }

    await consumeVulnerable(state);
    await burnBonusUsageForFlow(state);
    return true;
}

export async function onPreStructureStep(state)
{
    state = injectExtraDataUtility(state);
    const actor = state.actor;
    const token = actor?.token ? canvas.tokens.get(actor.token.id) : actor?.getActiveTokens()?.[0];
    return runCancellableStep(state, {
        trigger: 'onPreStructure',
        cancelKey: 'cancelStructure',
        reason: "Structure damage has been prevented.",
        title: localize('LA.dialogTitle.structurePrevented'),
        token,
        data: { remainingStructure: actor?.system?.structure?.value ?? 0 }
    });
}

export async function onStructureStep(state)
{
    state = injectExtraDataUtility(state);
    const actor = state.actor;
    const token = actor?.token ? canvas.tokens.get(actor.token.id) : actor?.getActiveTokens()?.[0];
    const roll = state.data?.result?.roll;
    let setTotal = null;

    const modifyRoll = (newTotal) =>
    {
        setTotal = newTotal;
    };

    const proceed = await runCancellableStep(state, {
        trigger: 'onStructure',
        cancelKey: 'cancelStructureOutcome',
        reason: "Structure outcome has been overridden.",
        title: localize('LA.dialogTitle.structureOverridden'),
        token,
        data: {
            remainingStructure: actor?.system?.structure?.value ?? 0,
            rollResult: roll?.total,
            rollDice: roll?.dice?.[0]?.results?.map(die => die.result) ?? []
        },
        postData: { modifyRoll },
        getIgnoreCallback: () => async () =>
        {},
        choice2Text: null
    });

    if (proceed && typeof setTotal === 'number')
        await setTableRoll(state, 'structureRoll', setTotal);
    return proceed;
}

export async function onPreStressStep(state)
{
    state = injectExtraDataUtility(state);
    const actor = state.actor;
    const token = actor?.token ? canvas.tokens.get(actor.token.id) : actor?.getActiveTokens()?.[0];
    return runCancellableStep(state, {
        trigger: 'onPreStress',
        cancelKey: 'cancelStress',
        reason: "Stress damage has been prevented.",
        title: localize('LA.dialogTitle.stressPrevented'),
        token,
        data: { remainingStress: actor?.system?.stress?.value ?? 0 }
    });
}

export async function onStressStep(state)
{
    state = injectExtraDataUtility(state);
    const actor = state.actor;
    const token = actor?.token ? canvas.tokens.get(actor.token.id) : actor?.getActiveTokens()?.[0];
    const roll = state.data?.result?.roll;
    let setTotal = null;

    const modifyRoll = (newTotal) =>
    {
        setTotal = newTotal;
    };

    const proceed = await runCancellableStep(state, {
        trigger: 'onStress',
        cancelKey: 'cancelStressOutcome',
        reason: "Stress outcome has been overridden.",
        title: localize('LA.dialogTitle.stressOverridden'),
        token,
        data: {
            remainingStress: actor?.system?.stress?.value ?? 0,
            rollResult: roll?.total,
            rollDice: roll?.dice?.[0]?.results?.map(die => die.result) ?? []
        },
        postData: { modifyRoll },
        getIgnoreCallback: () => async () =>
        {},
        choice2Text: null
    });

    if (proceed && typeof setTotal === 'number')
        await setTableRoll(state, 'stressRoll', setTotal);
    return proceed;
}

export async function onTechAttackStep(state)
{
    state = injectExtraDataUtility(state);
    const actor = state.actor;
    const item = state.item;
    const token = actor?.token ? canvas.tokens.get(actor.token.id) : actor?.getActiveTokens()?.[0];
    const techItem = item;
    const targetInfos = state.data?.acc_diff?.targets || [];
    const targets = targetInfos.map(accDiffTargetToken).filter(Boolean);
    broadcastFocus('attack', [token, ...targets]);
    recordRollSnapshot('tech', state);

    const actionData = techActionData(state, techItem);

    if (token && !state.la_extraData?.tapeRecorded)
    {
        const spendsReaction = state.la_extraData?.asReaction && !state.la_extraData?.reactionConsumed && !state.la_extraData?.freeUse;
        const tracker = spendsReaction ? await spendReactionForTape(token, { held: !!state.la_extraData?.heldAction }) : null;

        const tapeId = await recordAction(token, {
            name: actionData.title,
            tracker,
            activation: state.la_extraData?.asReaction
                ? 'Reaction'
                : state.la_extraData?.costActivation ?? (actionData.isInvade
                    ? 'Invade'
                    : (state.data?.action?.activation
                        ?? (techItem?.system?.tech_type === 'Full' ? 'Full Tech' : 'Quick Tech'))),
            item: techItem,
            ...(state.la_extraData?.freeUse ? { type: 'free' } : {})
        });

        if (tapeId)
            state.injectFlowExtraData({ tapeId });
    }

    await handleTrigger('onTechAttack', {
        triggeringToken: token,
        techItem,
        targets,
        actionName: actionData.title,
        isInvade: actionData.isInvade,
        tags: actionData.tags,
        actionData,
        flowState: state
    });
    return true;
}

function techHitMissTargets(state)
{
    const targetInfos = state.data?.acc_diff?.targets || [];
    const hitResults = state.data?.hit_results || [];
    const hitTargets = [];
    const missTargets = [];

    for (let i = 0; i < hitResults.length; i++)
    {
        const hitResult = hitResults[i];
        const targetToken = hitResult?.target ?? accDiffTargetToken(targetInfos[i]);
        const roll = hitResult?.roll || state.data?.attack_results?.[i]?.roll;

        if (!targetToken)
            continue;

        if (hitResult?.hit)
        {
            hitTargets.push({
                target: targetToken,
                roll: roll,
                crit: hitResult?.crit || false
            });
        }
        else
        {
            missTargets.push({
                target: targetToken,
                roll: roll
            });
        }
    }

    return { hitTargets, missTargets };
}

export async function onTechHitMissStep(state)
{
    state = injectExtraDataUtility(state);
    const actor = state.actor;
    const token = actor?.token ? canvas.tokens.get(actor.token.id) : actor?.getActiveTokens()?.[0];
    const techItem = state.item;
    const actionData = techActionData(state, techItem);
    const { hitTargets, missTargets } = techHitMissTargets(state);

    if (hitTargets.length > 0)
    {
        await handleTrigger('onTechHit', {
            triggeringToken: token,
            techItem,
            targets: hitTargets,
            actionName: actionData.title,
            isInvade: actionData.isInvade,
            tags: actionData.tags,
            actionData,
            flowState: state
        });
    }

    if (missTargets.length > 0)
    {
        await handleTrigger('onTechMiss', {
            triggeringToken: token,
            techItem,
            targets: missTargets,
            actionName: actionData.title,
            isInvade: actionData.isInvade,
            tags: actionData.tags,
            actionData,
            flowState: state
        });
    }

    await burnBonusUsageForFlow(state);
    return true;
}

export async function emitInvadeHit(state, optionOf)
{
    const actor = state.actor;
    const token = actor?.token ? canvas.tokens.get(actor.token.id) : actor?.getActiveTokens()?.[0];
    const { hitTargets } = techHitMissTargets(state);
    const groups = new Map();

    for (const entry of hitTargets)
    {
        const option = optionOf(entry.target);
        if (!option)
            continue;
        if (!groups.has(option))
            groups.set(option, []);
        groups.get(option).push(entry);
    }

    for (const [option, targets] of groups)
    {
        const actionData = { ...techActionData(state, option.item ?? null), title: option.name, action: { name: option.name }, detail: option.detail ?? '', isInvade: true, tags: option.tags ?? [] };
        await handleTrigger('onInvadeHit', {
            triggeringToken: token,
            techItem: option.item ?? null,
            targets,
            actionName: option.name,
            isInvade: true,
            tags: actionData.tags,
            actionData,
            flowState: state
        });
    }
}

export async function onCheckStep(state)
{
    state = injectExtraDataUtility(state);
    const actor = state.actor;
    const token = actor?.token ? canvas.tokens.get(actor.token.id) : actor?.getActiveTokens()?.[0];
    const statName = state.data?.title || 'Unknown';
    const roll = state.data?.result?.roll;
    const total = roll?.total;
    const targetVal = state.la_extraData?.targetVal ?? 10;
    const success = total >= targetVal;

    const targetTokenId = state.la_extraData?.targetTokenId;
    const checkAgainstToken = targetTokenId ? canvas.tokens.get(targetTokenId) : null;
    broadcastFocus('check', [token, checkAgainstToken]);
    recordRollSnapshot('hase', state);

    await handleTrigger('onCheck', {
        triggeringToken: token,
        statName,
        roll,
        total,
        success,
        checkAgainstToken: checkAgainstToken,
        targetVal: targetVal,
        ...checkAttribution(state),
        flowState: state
    });
    await burnBonusUsageForFlow(state);
    return true;
}

// Flow constructors whitelist data keys, so _cancelledBy and la_extraData are re-attached after construction.
function _relaunchIgnore(state)
{
    return async () =>
    {
        const flowClass = game.lancer?.flows?.get?.(state.name);

        if (!flowClass)
        {
            ui.notifications.error(localizeFormat('LA.notify.unknownFlowType', { name: state.name }));
            return;
        }

        try
        {
            const newFlow = new flowClass(state.item ?? state.actor, { ...state.data });
            if (newFlow.state?.data)
                newFlow.state.data._cancelledBy = state.data._cancelledBy;
            if (state.la_extraData)
                newFlow.state.la_extraData = foundry.utils.mergeObject(newFlow.state.la_extraData || {}, state.la_extraData);
            await newFlow.begin();
        }
        catch (error)
        {
            console.error(`lancer-automations | Re-launch of "${state.name}" failed:`, error);
        }
    };
}

/**
 * Builds a cancel handler with shared boilerplate: reason collection, preConfirm gating, choice card.
 * @param {Object} opts
 * @param {() => void} opts.setFlag
 * @param {any[]} opts.cancelledBy
 * @param {() => (() => Promise<void>)} opts.getIgnoreCallback - Returns the "ignore" action, called lazily.
 * @param {string} opts.defaultReason
 * @param {string} opts.defaultTitle
 * @param {string} [opts.choice1Text]
 * @param {string} [opts.choice2Text] - null drops the second button.
 * @param {string} [opts.choice1Icon]
 * @param {string} [opts.choice2Icon]
 * @param {((uc: string|null) => Object)|null} [opts.getExtraCardOptions]
 * @param {(() => Promise<void>)|null} [opts.onBefore] - Called before card, after preConfirms.
 * @param {(() => Promise<void>)|null} [opts.onAfter] - Called after card.
 * @returns {((reasonText?: string, title?: string, allowConfirm?: boolean, userIdControl?: any, preConfirm?: any, postChoice?: any, opts?: Object) => Promise<void>) & { wait: () => Promise<void> }}
 */
export function _buildCancelFn({ setFlag, cancelledBy, getIgnoreCallback, defaultReason, defaultTitle, choice1Text = "Cancel", choice2Text = "Ignore", choice1Icon = "fas fa-check", choice2Icon = "fas fa-times", getExtraCardOptions = null, onBefore = null, onAfter = null })
{
    if (!cancelledBy)
        console.error('lancer-automations | _buildCancelFn: missing cancelledBy array');

    const cancelledReasons = [];
    const preConfirms = [];
    let cardPending = false;
    let _promise = null;

    /** @type {any} */
    const cancelFn = (reasonText = defaultReason, title = defaultTitle, allowConfirm = true, userIdControl = null, preConfirm = null, postChoice = null, opts = {}) =>
    {
        setFlag();
        if (!cancelFn._reactorIdentity && !cancelFn._engineCancel)
            console.error('lancer-automations | cancel called without _reactorIdentity');
        if (cancelFn._reactorIdentity && cancelledBy)
            cancelledBy.push(cancelFn._reactorIdentity);

        // Fall back to reactor-dispatch context when caller omits opts
        const defaultContext = cancelFn._defaultContext ?? {};
        const item = opts.item ?? defaultContext.item ?? null;
        const originToken = opts.originToken ?? defaultContext.originToken ?? null;
        const relatedToken = opts.relatedToken ?? defaultContext.relatedToken ?? null;

        if (reasonText)
            cancelledReasons.push(reasonText);
        if (preConfirm)
            preConfirms.push(preConfirm);
        if (cardPending)
            return _promise;
        cardPending = true;
        _promise = (async () =>
        {
            await Promise.resolve();
            const ignoreCallback = getIgnoreCallback();

            if (preConfirms.length > 0)
            {
                const results = await Promise.all(preConfirms.map(preConfirmFn => preConfirmFn()));

                if (results.every(result => !result))
                {
                    await ignoreCallback();
                    return;
                }
            }

            if (!allowConfirm)
            {
                // Auto-pick choice1 (cancel-equivalent = keep blocked)
                await postChoice?.(true);
                return;
            }

            const description = cancelledReasons.length > 1
                ? cancelledReasons.map(reason => `• ${reason}`).join('<br>')
                : (cancelledReasons[0] ?? defaultReason);

            if (onBefore)
                await onBefore();

            const extraCardOptions = getExtraCardOptions ? getExtraCardOptions(userIdControl) : {};
            await startChoiceCard({
                mode: "or",
                title,
                description,
                item,
                originToken,
                relatedToken,
                userIdControl: userIdControl ?? getActiveGMId(),
                ...extraCardOptions,
                choices: [
                    {
                        text: choice1Text,
                        icon: choice1Icon,
                        callback: async () =>
                        {
                            await postChoice?.(true);
                        }
                    },
                    ...(choice2Text ? [{
                        text: choice2Text,
                        icon: choice2Icon,
                        callback: async () =>
                        {
                            await postChoice?.(false);
                            await ignoreCallback();
                        }
                    }] : [])
                ]
            });
            if (onAfter)
                await onAfter();
        })();
        return _promise;
    };

    cancelFn.wait = () => _promise;
    return cancelFn;
}

// cancelKey must stay the exact name reaction code reads from trigger data (e.g. triggerData.cancelAttack)
async function runCancellableStep(state, { trigger, cancelKey, reason, title, token, data = {}, postData = {}, getIgnoreCallback = null, choice2Text = undefined })
{
    state = injectExtraDataUtility(state);
    if (!state.data)
        state.data = {};
    if (!state.data._cancelledBy)
        state.data._cancelledBy = [];

    let cancelTriggered = false;

    const cancelFn = _buildCancelFn({
        setFlag: () =>
        {
            cancelTriggered = true;
        },
        cancelledBy: state.data._cancelledBy,
        getIgnoreCallback: getIgnoreCallback ?? (() => _relaunchIgnore(state)),
        defaultReason: reason,
        defaultTitle: title,
        choice2Text
    });

    await handleTrigger(trigger, {
        triggeringToken: token,
        ...data,
        [cancelKey]: cancelFn,
        ...postData,
        _cancelledBy: state.data._cancelledBy,
        flowState: state
    });

    if (cancelTriggered)
    {
        await cancelFn.wait();
        return false;
    }

    return true;
}

export async function stunnedAutoFailStep(state)
{
    const actor = state.actor;
    const token = actor?.token ? canvas.tokens.get(actor.token.id) : actor?.getActiveTokens()?.[0];

    if (!token)
        return true;

    const isStunned = !!findEffectOnToken(token, 'stunned');
    if (!isStunned)
        return true;

    const path = (state.data?.path || '').toLowerCase();
    const title = (state.data?.title || '').toUpperCase();

    const isHullOrAgi = path.includes('hull') || path.includes('agi')
        || title.includes('HULL') || title.includes('AGI');

    if (!isHullOrAgi)
        return true;

    if (state.data?.roll_str)
        state.data.roll_str = `(${state.data.roll_str}) * 0`;

    const statLabel = (path.includes('hull') || title.includes('HULL')) ? 'HULL' : 'AGILITY';
    await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ token: token.document }),
        content: (await renderLATemplate('flow/chat-notice.html', { label: statLabel, body: localizeFormat('LA.flow.stunnedAutoFail', { name: token.name, stat: statLabel }) })).trim()
    });

    return true;
}

export async function onInitCheckStep(state)
{
    state = injectExtraDataUtility(state);
    const actor = state.actor;
    const token = actor?.token ? canvas.tokens.get(actor.token.id) : actor?.getActiveTokens()?.[0];

    const proceed = await runCancellableStep(state, {
        trigger: 'onInitCheck',
        cancelKey: 'cancelCheck',
        reason: "This check has been canceled.",
        title: localize('LA.dialogTitle.checkCanceled'),
        token,
        data: {
            statName: state.data?.title || 'Unknown',
            checkAgainstToken: state.la_extraData?.targetTokenId ? canvas.tokens.get(state.la_extraData.targetTokenId) : null,
            targetVal: state.la_extraData?.targetVal ?? 10,
            ...checkAttribution(state)
        }
    });

    if (!proceed)
        return false;

    if (token)
        state.actor = token.actor;
    return true;
}

export async function onInitAttackStep(state)
{
    const actor = state.actor;
    const item = state.item;
    const token = actor?.token ? canvas.tokens.get(actor.token.id) : actor?.getActiveTokens()?.[0];
    const weapon = item;
    const targets = state.data?.acc_diff?.targets?.map(accDiffTargetToken).filter(Boolean) || [];
    const actionData = attackActionData(state, weapon);

    const proceed = await runCancellableStep(state, {
        trigger: 'onInitAttack',
        cancelKey: 'cancelAttack',
        reason: "This attack has been canceled.",
        title: localize('LA.dialogTitle.attackCanceled'),
        token,
        data: {
            weapon,
            targets,
            actionName: actionData.title,
            tags: actionData.tags,
            actionData
        }
    });

    if (!proceed)
        return false;

    if (isOrdnanceWeapon(weapon) && ordnanceWindowClosed(token, state.la_extraData?.tapeAnchor))
        ui.notifications.warn(localizeFormat('LA.notify.ordnanceWindowClosed', { weapon: weapon.name }));

    if (token)
        state.actor = token.actor;
    return true;
}

export async function onInitTechAttackStep(state)
{
    const actor = state.actor;
    const item = state.item;
    const token = actor?.token ? canvas.tokens.get(actor.token.id) : actor?.getActiveTokens()?.[0];
    const techItem = item;
    const targets = state.data?.acc_diff?.targets?.map(accDiffTargetToken).filter(Boolean) || [];
    const actionData = techActionData(state, techItem);

    const proceed = await runCancellableStep(state, {
        trigger: 'onInitTechAttack',
        cancelKey: 'cancelTechAttack',
        reason: "This tech attack has been canceled.",
        title: localize('LA.dialogTitle.techAttackCanceled'),
        token,
        data: {
            techItem,
            targets,
            actionName: actionData.title,
            isInvade: actionData.isInvade,
            tags: actionData.tags,
            actionData
        }
    });

    if (!proceed)
        return false;

    if (token)
        state.actor = token.actor;
    return true;
}

/**
 * Name and activation type a flow reports to automations, the same at init and at activation.
 * @returns {{name: string, type: string, aided: boolean}}
 */
function normalizedActivation(state, actor, item, rawName, rawType)
{
    // Lancer prepends ALL-CAPS flow tags like "CORE ACTIVATION :: " / "RESERVE :: " to action names.
    let name = stripFlowTag(rawName);
    let type = rawType;
    let aided = false;

    // Normalize built-in flows that have no item and use actor-prefixed titles
    const flowName = state.name ?? '';
    if (flowName === 'OverchargeFlow')
    {
        type = 'Protocol';
        name = 'Overcharge';
    }
    else if (flowName === 'StabilizeFlow')
    {
        aided = !!actor?.statuses?.has('aided');
        type = aided ? 'Quick' : 'Full';
        name = 'Stabilize';
    }
    else if (flowName === 'BondPowerFlow')
        name = state.item?.system?.powers?.[state.data?.powerIndex]?.name ?? name;

    if (state.la_extraData?.endActivation && item?.name)
        name = item.name;

    return { name, type, aided };
}

export async function onActivationStep(state)
{
    state = injectExtraDataUtility(state);
    const actor = state.actor;

    const token = canvas.tokens.get(state.la_extraData?.sourceTokenId)
        ?? (actor?.token ? canvas.tokens.get(actor.token.id) : actor?.getActiveTokens()?.[0]);

    let item = state.item;

    // SimpleActivationFlow carries no item, addExtraActions stamps _sourceItemId so extras can resolve theirs.
    if (!item && state.data?.action?._sourceItemId && actor)
    {
        item = actor.items.get(state.data.action._sourceItemId) ?? null;
        if (item)
            state.item = item;
    }

    // Deployable: resolve source item so reactions can match.
    let deployable = null;

    if (actor?.type === 'deployable')
    {
        deployable = { actor, lid: actor.system?.lid ?? null };

        if (!item)
        {
            item = await resolveDeployableSourceItem(actor) ?? null;
            if (item)
                state.item = item;
        }
    }

    let actionType = state.data?.action?.activation || item?.system?.activation || state.data?.type || 'Other';
    const identity = normalizedActivation(state, actor, item, flowActionTitle(state) || state.data?.action?.name || item?.name || 'Unknown Action', actionType);
    let actionName = identity.name;
    actionType = identity.type;

    if (identity.aided)
        state.injectFlowExtraData({ aided: true });

    const tags = state.data?.tags || item?.system?.tags || [];

    if (!state.data?.action?.activation && Array.isArray(tags))
    {
        for (const tag of tags)
        {
            if (tag.lid && TAG_ACTIVATIONS[tag.lid])
            {
                actionType = TAG_ACTIVATIONS[tag.lid];
                break;
            }
        }
    }

    if (state.la_extraData?.asReaction)
        actionType = 'Reaction';
    else if (state.la_extraData?.costActivation)
        actionType = state.la_extraData.costActivation;

    const actionData = {
        type: "action",
        title: flowActionTitle(state) || actionName,
        action: state.data?.action || {
            name: actionName,
            activation: actionType
        },
        detail: state.data?.detail || item?.system?.effect || "",
        tags: tags,
        flowState: state,
        deployable
    };

    let reactionJustConsumed = false;
    let tracker = null;

    if (state.la_extraData?.heldAction && token)
        await runHeldReactionHook(token);

    if (actionType === 'Reaction' && token?.actor && !state.la_extraData?.freeUse && getModuleSetting('consumeReaction'))
    {
        const before = trackerSnapshot(billingActor(token));
        if (state.la_extraData?.reactionConsumed)
        {
            reactionJustConsumed = true;
            tracker = state.la_extraData.reactionTracker ?? null;
        }
        else if (await consumeReaction(token))
        {
            reactionJustConsumed = true;
            tracker = { before, after: trackerSnapshot(billingActor(token)) };
        }
        else
            ui.notifications.warn(localizeFormat('LA.notify.noReactionAvailable', { name: token.name }));
    }

    const isEndActivation = !!state.la_extraData?.endActivation;
    const chipId = foundry.utils.randomID();

    if (token)
        await noteActivation(token, actionName, isEndActivation, chipId, item, state.la_extraData?.freeUse ? 'Free' : (state.la_extraData?.costOption?.cost ?? null));

    if (token && !isEndActivation)
    {
        const tapeId = await recordAction(token, { id: chipId, name: state.la_extraData?.tapeName ?? actionName, activation: actionType, item, deployable, tracker, boost: actionName === 'Boost', changes: flowChanges({ state }, state.actor), ...(state.la_extraData?.tapeIcon ? { icon: state.la_extraData.tapeIcon } : {}), ...(state.la_extraData?.freeUse ? { type: 'free' } : {}) });
        if (tapeId)
            state.injectFlowExtraData({ tapeId });
    }

    const payload = {
        triggeringToken: token,
        actionType: actionType,
        actionName: actionName,
        item,
        actionData,
        deployable,
        reactionJustConsumed,
        endActivation: isEndActivation,
        extraData: state.la_extraData ?? {},
        flowState: state
    };

    const payer = token ? billingActor(token) : null;
    const trackerBefore = { ...(payer?.system?.action_tracker ?? {}), slots: slotLedger(payer), quickOnly: quickOnlyGranted(payer) };
    const stopCapture = captureAppliedEffects(isEndActivation ? null : state.la_extraData?.tapeId ?? null);
    let results;
    let captured = { applied: [], removed: [] };

    try
    {
        results = await handleTrigger(isEndActivation ? 'onEndActivation' : 'onActivation', payload);
    }
    finally
    {
        captured = stopCapture();
    }

    if (token && !isEndActivation && state.la_extraData?.tapeId)
        await noteTriggerResults(token, state.la_extraData.tapeId, trackerBefore, captured.applied, captured.removed, captured.tokens);
    await handleTrigger(isEndActivation ? 'onPostEndActivation' : 'onPostActivation', { ...payload, results });

    // Gated on the overlay flag, not action.laCombat, so extras don't double-roll; deployables keep their actions on the actor.
    const overlayActor = token?.actor ?? actor;
    const overlay = (item ? getActionOverlay(item, actionName) : null) ?? getActionOverlay(overlayActor, actionName);

    if (overlay?.laCombat)
        await executeExtraActionCombat(overlayActor, { ...actionData.action, ...overlay, name: actionName }, item);

    if (token)
    {
        state.actor = token.actor;
        // Advance move stack post-effects, fire-and-forget.
        _advanceMoveStack('awaitActivation', token.id, false, { actionName });
    }

    // Auto-discharge extra actions that carry a `recharge` field after activation
    const activatedAction = state.data?.action;

    if (activatedAction?.recharge && activatedAction?.charged !== false)
    {
        for (const actorItem of (state.actor?.items ?? []))
        {
            const itemExtraActions = getLAFlag(actorItem,'extraActions') || [];
            const match = itemExtraActions.find(action => action.name === activatedAction.name && action.recharge);

            if (match)
            {
                match.charged = false;
                await setLAFlag(actorItem,'extraActions', itemExtraActions);
                break;
            }
        }

        const actorExtraActions = getLAFlag(state.actor,'extraActions') || [];
        const actorMatch = actorExtraActions.find(action => action.name === activatedAction.name && action.recharge);

        if (actorMatch)
        {
            actorMatch.charged = false;
            await setLAFlag(state.actor,'extraActions', actorExtraActions);
        }
    }

    return true;
}

export async function consumeGenericPrintResourcesStep(state)
{
    const item = state.item;
    if (!item?.system)
        return true;

    const itemSystem = item.system;
    const tags = itemAllTags(itemSystem);
    const hasTag = (lid) => tags.some(tag => tag?.lid === lid);
    const disabled = getAutoConsumeDisabled(item);
    const updates = {};

    if (!disabled.has('uses') && hasTag('tg_limited') && itemSystem.uses != null)
    {
        const usesIsNested = typeof itemSystem.uses !== 'number';
        const currentUses = usesIsNested ? Number(itemSystem.uses.value ?? 0) : Number(itemSystem.uses);

        if (currentUses > 0)
            updates[usesIsNested ? 'system.uses.value' : 'system.uses'] = currentUses - 1;
    }

    if (!disabled.has('loading') && hasTag('tg_loading') && itemSystem.loaded === true)
        updates['system.loaded'] = false;
    if (!disabled.has('charged') && hasTag('tg_recharge') && itemSystem.charged !== false)
        updates['system.charged'] = false;
    if (Object.keys(updates).length)
        await item.update(updates);
    await consumePerFrequencyForItem(item, { skipTypes: disabled });
    return true;
}

export async function onInitActivationStep(state)
{
    state = injectExtraDataUtility(state);
    const actor = state.actor;

    const token = canvas.tokens.get(state.la_extraData?.sourceTokenId)
        ?? (actor?.token ? canvas.tokens.get(actor.token.id) : actor?.getActiveTokens()?.[0]);

    let item = state.item;
    if (!state.data)
        state.data = {};
    if (!state.data._cancelledBy)
        state.data._cancelledBy = [];

    // Deployable: surface the actor's LID and resolve the source item.
    let deployable = null;

    if (actor?.type === 'deployable')
    {
        deployable = { actor, lid: actor.system?.lid ?? null };

        if (!item)
        {
            item = await resolveDeployableSourceItem(actor) ?? null;
            if (item)
                state.item = item;
        }
    }

    let actionType = state.data?.action?.activation || item?.system?.activation || state.data?.type || 'Other';
    const identity = normalizedActivation(state, actor, item, flowActionTitle(state) || state.data?.action?.name || item?.name || 'Unknown Action', actionType);
    const actionName = identity.name;
    actionType = identity.type;

    const tags = state.data?.tags || item?.system?.tags || [];

    if (!state.data?.action?.activation && Array.isArray(tags))
    {
        for (const tag of tags)
        {
            if (tag.lid && TAG_ACTIVATIONS[tag.lid])
            {
                actionType = TAG_ACTIVATIONS[tag.lid];
                break;
            }
        }
    }

    if (state.la_extraData?.asReaction)
        actionType = 'Reaction';
    else if (state.la_extraData?.costActivation)
        actionType = state.la_extraData.costActivation;

    const actionData = {
        type: "action",
        title: flowActionTitle(state) || actionName,
        action: state.data?.action || { name: actionName, activation: actionType },
        detail: state.data?.detail || state.data?.effect || item?.system?.effect || "",
        tags: tags,
        flowState: state,
        deployable
    };

    let cancelActivation = false;

    const cancelAction = _buildCancelFn({
        setFlag: () =>
        {
            cancelActivation = true;
        },
        cancelledBy: state.data._cancelledBy,
        getIgnoreCallback: () => _relaunchIgnore(state),
        defaultReason: "This activation has been canceled.",
        defaultTitle: "ACTIVATION CANCELED",
    });

    const isEndActivation = !!state.la_extraData?.endActivation;

    // Called without await, only synchronous evaluate functions work with cancelAction.
    handleTrigger(isEndActivation ? 'onInitEndActivation' : 'onInitActivation', {
        triggeringToken: token,
        actionType,
        actionName,
        item,
        actionData,
        deployable,
        endActivation: isEndActivation,
        cancelAction,
        _cancelledBy: state.data._cancelledBy,
        flowState: state
    });

    if (cancelActivation)
    {
        if (token && _isActiveMoveStackFor(token.id))
            _wipeMoveStack(token.id);
        await cancelAction.wait();
        return false;
    }

    if (token)
        state.actor = token.actor;
    return true;
}
