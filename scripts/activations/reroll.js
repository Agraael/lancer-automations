/* global game */

import { MODULE_ID } from '../tools/constants.js';
import { localize, localizeFormat } from '../tools/string-utils.js';
import { isBonusApplicable, burnBonusFrequency, flattenBonuses } from '../bonuses/genericBonuses.js';
import { showFlowDice, SHOWN_FLAG } from './dice-first.js';
import { renderLATemplateSync } from '../tools/template-utils.js';

const _clone = (value) => (typeof foundry?.utils?.deepClone === 'function' ? foundry.utils.deepClone(value) : JSON.parse(JSON.stringify(value ?? null)));

const _snapshotAttackLike = (state) => ({
    attack_results: _clone(state.data?.attack_results ?? []),
    hit_results: _clone(state.data?.hit_results ?? [])
});

const _restoreAttackLike = (state, snap) =>
{
    if (!state.data)
        return;
    state.data.attack_results = snap.attack_results;
    state.data.hit_results = snap.hit_results;
};

const _snapshotSimpleRoll = (state) => ({ roll: _clone(state.data?.result?.roll ?? null) });

const _restoreSimpleRoll = (state, snap) =>
{
    if (state.data?.result)
        state.data.result.roll = snap.roll;
    else if (state.data)
        state.data.result = { roll: snap.roll };
};

const _snapshotTableRoll = (state) => ({
    data: { ...state.data, result: state.data?.result ? { ...state.data.result } : state.data?.result }
});

const _restoreTableRoll = (state, snap) =>
{
    state.data = snap.data;
};

const _STRUCTURE_PATHS = ['system.structure.value', 'system.hp.value'];

const _structureValues = (actor) => Object.fromEntries(_STRUCTURE_PATHS.map(path => [path, foundry.utils.getProperty(actor, path)]));

async function _setStructureValues(actor, values)
{
    if (!actor || !values)
        return;

    const [structurePath, hpPath] = _STRUCTURE_PATHS;
    const order = values[structurePath] === 0 ? _STRUCTURE_PATHS : [hpPath, structurePath];

    for (const path of order)
    {
        if (foundry.utils.getProperty(actor, path) !== values[path])
            await actor.update({ [path]: values[path] });
    }
}

const ROLL_TYPES = {
    attackRoll: {
        flows: ['BasicAttackFlow', 'WeaponAttackFlow'],
        insertBefore: 'printAttackCard',
        rerollStepName: 'rollAttacks',
        getRoll: (state) => state.data?.attack_results?.[0]?.roll ?? null,
        getSuccess: (state) => (state.data?.hit_results ?? []).some(hr => hr?.hit === true),
        getTargets: (state) => (state.data?.hit_results ?? []).map(hr => ({
            token: hr?.target ?? null,
            total: hr?.total ?? null,
            hit: hr?.hit ?? false,
            crit: hr?.crit ?? false
        })),
        snapshot: _snapshotAttackLike,
        restore: _restoreAttackLike,
        applyChangeRoll: (state, newTotal) =>
        {
            const attackResults = state.data?.attack_results ?? [];
            const hitResults = state.data?.hit_results ?? [];

            for (let i = 0; i < attackResults.length; i++)
            {
                const attackRoll = attackResults[i]?.roll;
                if (attackRoll)
                    attackRoll._total = newTotal;

                const hitResult = hitResults[i];

                if (hitResult)
                {
                    const isSmart = state.data?.is_smart ?? false;

                    const targetStat = isSmart
                        ? (hitResult.target?.actor?.system?.edef ?? 8)
                        : (hitResult.target?.actor?.system?.evasion ?? 5);

                    hitResult.total = String(newTotal).padStart(2, '0');
                    hitResult.hit = newTotal >= targetStat;
                    hitResult.crit = state.data?.attack_type !== 'Tech' && newTotal >= 20;
                }
            }
        }
    },
    techAttackRoll: {
        flows: ['TechAttackFlow'],
        insertBefore: 'printTechAttackCard',
        rerollStepName: 'rollAttacks',
        getRoll: (state) => state.data?.attack_results?.[0]?.roll ?? null,
        getSuccess: (state) => (state.data?.hit_results ?? []).some(hr => hr?.hit === true),
        getTargets: (state) => (state.data?.hit_results ?? []).map(hr => ({
            token: hr?.target ?? null,
            total: hr?.total ?? null,
            hit: hr?.hit ?? false
        })),
        snapshot: _snapshotAttackLike,
        restore: _restoreAttackLike,
        applyChangeRoll: (state, newTotal) =>
        {
            const attackResults = state.data?.attack_results ?? [];
            const hitResults = state.data?.hit_results ?? [];

            for (let i = 0; i < attackResults.length; i++)
            {
                const techRoll = attackResults[i]?.roll;
                if (techRoll)
                    techRoll._total = newTotal;

                const hitResult = hitResults[i];

                if (hitResult)
                {
                    const edef = hitResult.target?.actor?.system?.edef ?? 8;
                    hitResult.total = String(newTotal).padStart(2, '0');
                    hitResult.hit = newTotal >= edef;
                }
            }
        }
    },
    damageRoll: {
        flows: ['DamageRollFlow'],
        insertBefore: 'printDamageCard',
        rerollStepName: 'rollNormalDamage',
        extraRerollSteps: ['rollReliable', 'rollCritDamage'],
        // rollNormalDamage pushes to these arrays instead of replacing, so clear first.
        beforeReroll: (state) =>
        {
            if (state.data)
            {
                state.data.damage_results = [];
                state.data.reliable_results = [];
                state.data.targets = [];
            }
        },
        getRoll: (state) => state.data?.damage_results?.[0]?.roll ?? null,
        getSuccess: () => undefined,
        getTargets: (state) => (state.data?.targets ?? []).map(t => ({
            token: t?.target ?? null,
            damage: t?.damage ?? null
        })),
        snapshot: (state) => ({
            damage_results: _clone(state.data?.damage_results ?? []),
            reliable_results: _clone(state.data?.reliable_results ?? []),
            targets: _clone(state.data?.targets ?? [])
        }),
        restore: (state, snap) =>
        {
            if (!state.data)
                return;
            state.data.damage_results = snap.damage_results;
            state.data.reliable_results = snap.reliable_results;
            state.data.targets = snap.targets;
        },
        applyChangeRoll: (state, newTotal) =>
        {
            const damageRoll = state.data?.damage_results?.[0]?.roll;
            if (damageRoll)
                damageRoll._total = newTotal;
        }
    },
    skillRoll: {
        flows: ['StatRollFlow'],
        insertBefore: 'printStatRollCard',
        rerollStepName: 'rollCheck',
        getRoll: (state) => state.data?.result?.roll ?? null,
        getSuccess: (state) =>
        {
            const total = state.data?.result?.roll?.total;
            if (typeof total !== 'number' || state.la_extraData?.contest)
                return undefined;
            return total >= (state.la_extraData?.targetVal ?? 10);
        },
        getTargets: () => undefined,
        snapshot: _snapshotSimpleRoll,
        restore: _restoreSimpleRoll,
        applyChangeRoll: (state, newTotal) =>
        {
            const roll = state.data?.result?.roll;
            if (roll)
                roll._total = newTotal;
        }
    },
    structureRoll: {
        flows: ['StructureFlow'],
        insertBefore: 'noStructureRemaining',
        rerollStepName: 'rollStructureTable',
        captureBefore: 'rollStructureTable',
        capture: (state) => _structureValues(state.actor),
        getRoll: (state) => state.data?.result?.roll ?? null,
        getSuccess: () => undefined,
        getTargets: () => undefined,
        snapshot: (state) => ({ ..._snapshotTableRoll(state), actor: _structureValues(state.actor) }),
        restore: async (state, snap) =>
        {
            _restoreTableRoll(state, snap);
            await _setStructureValues(state.actor, snap.actor);
        },
        beforeReroll: (state) => _setStructureValues(state.actor, state.la_rerollBase),
        applyChangeRoll: (state, newTotal) => setTableRoll(state, 'structureRoll', newTotal)
    },
    stressRoll: {
        flows: ['OverheatFlow'],
        insertBefore: 'noStressRemaining',
        rerollStepName: 'rollOverheatTable',
        getRoll: (state) => state.data?.result?.roll ?? null,
        getSuccess: () => undefined,
        getTargets: () => undefined,
        snapshot: _snapshotTableRoll,
        restore: _restoreTableRoll,
        applyChangeRoll: (state, newTotal) => setTableRoll(state, 'stressRoll', newTotal)
    }
};

let _forcedFaces = [];

function _facesForTotal(roll, total)
{
    const term = roll.terms?.[0];
    const dice = term?.rolls?.length ? term.rolls.map(inner => inner.terms[0]) : [term];
    const target = Math.min(Math.max(Math.round(total), 0), 6);
    const kept = Math.max(target, 1);

    return dice.filter(die => Array.isArray(die?.results)).flatMap(die =>
    {
        const ones = target === 0 && die.results.length > 1 ? 2 : 0;

        return die.results.map((result, index) =>
        {
            if (index < ones)
                return { faces: die.faces, result: 1 };
            if (index === 0)
                return { faces: die.faces, result: kept };
            return { faces: die.faces, result: Math.max(result.result, kept === 1 ? 2 : kept) };
        });
    });
}

export async function setTableRoll(state, rollType, total)
{
    const def = ROLL_TYPES[rollType];
    const roll = def?.getRoll(state);
    const primaryStep = game.lancer?.flowSteps?.get(def?.rerollStepName);

    if (!roll || typeof primaryStep !== 'function')
        return;

    const faces = _facesForTotal(roll, total);

    if (def.beforeReroll)
        await def.beforeReroll(state);

    _forcedFaces = faces;

    try
    {
        await primaryStep(state);
    }
    finally
    {
        _forcedFaces = [];
    }

    const newRoll = def.getRoll(state);
    if (newRoll && roll.options?.[SHOWN_FLAG])
        newRoll.options[SHOWN_FLAG] = true;
}

export function initForcedDice()
{
    if (typeof libWrapper === 'undefined')
        return;

    libWrapper.register(MODULE_ID, 'foundry.dice.terms.DiceTerm.prototype.roll', async function (wrapped, ...args)
    {
        if (_forcedFaces[0]?.faces !== this.faces)
            return wrapped(...args);

        const result = { result: _forcedFaces.shift().result, active: true };
        this.results.push(result);
        return result;
    }, 'MIXED');
}

function dieClasses(die, result)
{
    if (typeof die.getResultCSS === 'function')
        return ['roll', ...die.getResultCSS(result)].filter(Boolean).join(' ');

    const classes = ['roll', 'die', `d${die.faces}`];
    if (result.discarded || result.active === false)
        classes.push('discarded');
    else if (result.result === die.faces)
        classes.push('max');
    else if (result.result === 1)
        classes.push('min');
    return classes.join(' ');
}

function diceItems(roll)
{
    const items = [];
    let pendingOp = '';

    for (const term of roll.terms ?? [])
    {
        if (typeof term.operator === 'string')
        {
            pendingOp = term.operator === '-' ? '−' : term.operator;
            continue;
        }

        const dice = term.faces && Array.isArray(term.results) ? [term] : (term.dice ?? []);
        if (!dice.length)
            continue;
        if (items.length || pendingOp === '−')
            items.push({ op: pendingOp || '+' });

        for (const die of dice)
            items.push(...(die.results ?? []).map(result => ({ className: dieClasses(die, result), label: die.getResultLabel?.(result) ?? result.result })));
        pendingOp = '';
    }

    return items;
}

function rollTrayHtml(roll)
{
    return renderLATemplateSync('flow/reroll-tray.html', { formula: String(roll.formula ?? ''), total: String(roll.total), dice: diceItems(roll) }).trim();
}

function rollSummaryHtml(def, state)
{
    const roll = def.getRoll(state);
    const tray = roll ? rollTrayHtml(roll) : '';
    const lines = [];
    let hasTargetLine = false;

    for (const target of def.getTargets(state) ?? [])
    {
        if (typeof target?.hit !== 'boolean')
            continue;

        const name = target.token?.name ?? target.token?.document?.name;
        if (!name)
            continue;

        const verdict = target.crit
            ? localize('LA.reroll.crit')
            : localize(target.hit ? 'LA.reroll.hit' : 'LA.reroll.miss');

        const total = target.total ?? null;
        lines.push(`${name}: <b>${verdict}</b>${total === null ? '' : ` (${total})`}`);
        hasTargetLine = true;
    }

    if (!hasTargetLine)
    {
        const success = def.getSuccess(state);
        if (success === true)
            lines.push(`<b>${localize('LA.reroll.succeeded')}</b>`);
        else if (success === false)
            lines.push(`<b>${localize('LA.reroll.failed')}</b>`);
    }

    return (tray + lines.join('<br>')) || null;
}

function buildPayload(rollType, def, state, rerollCount, markDirty)
{
    const token = state.actor?.token ? state.actor.token.object : state.actor?.getActiveTokens?.()?.[0];
    const roll = def.getRoll(state);
    const success = def.getSuccess(state);
    const targets = def.getTargets(state);

    const makeChooseHandler = (titleStr) => async (orig, alt) =>
    {
        const api = game.modules.get(MODULE_ID)?.api;
        const defaultContext = /** @type {any} */ (reroll)._defaultContext ?? {};
        const userOwners = api?.getTokenOwnerUserId(defaultContext.relatedToken ?? defaultContext.originToken ?? token);

        const pick = await api.startChoiceCard({
            title: titleStr,
            item: defaultContext.item ?? null,
            originToken: defaultContext.originToken ?? null,
            relatedToken: defaultContext.relatedToken ?? null,
            userIdControl: userOwners ?? api?.getActiveGMId(),
            choices: [
                { text: `Alt (${alt ?? '?'})`, icon: 'fas fa-dice' },
                { text: `Original (${orig ?? '?'})`, icon: 'fas fa-undo' }
            ]
        });

        return pick?.choiceIdx === 0;
    };

    const doReroll = async (subtype = 'retry', titleForChoose = 'KEEP WHICH?') =>
    {
        await _runRerollWithSubtype(def, state, _normalizeSubtype(subtype), makeChooseHandler(titleForChoose));
        markDirty();
    };


    const presentCard = async (fn, { reasonText, title, choiceText, apply, preConfirm, postChoice, allowConfirm, userIdControl, opts }) =>
    {
        const api = game.modules.get(MODULE_ID)?.api;
        const defaultContext = fn._defaultContext ?? {};
        const item = opts?.item ?? defaultContext.item ?? null;
        const originToken = opts?.originToken ?? defaultContext.originToken ?? null;
        const relatedToken = opts?.relatedToken ?? defaultContext.relatedToken ?? null;

        const runApply = async (chose) =>
        {
            if (chose)
                await apply();
            if (postChoice)
                await postChoice(chose);
        };

        if (!allowConfirm)
        {
            if (preConfirm)
            {
                const ok = await preConfirm();
                if (!ok)
                    return;
            }

            await runApply(true);
            return;
        }

        if (preConfirm)
        {
            const ok = await preConfirm();
            if (!ok)
                return;
        }

        const targetUid = userIdControl ?? api?.getTokenOwnerUserId(relatedToken) ?? api?.getActiveGMId();

        const result = await api.startChoiceCard({
            title,
            description: reasonText ?? undefined,
            item,
            originToken,
            relatedToken,
            userIdControl: targetUid,
            choices: [
                { text: choiceText, icon: 'fas fa-dice' },
                { text: 'Keep', icon: 'fas fa-times' }
            ]
        });

        await runApply(result?.choiceIdx === 0);
    };

    const autoTitle = (fn, fallback) =>
    {
        const name = fn._defaultContext?.item?.name;
        return name ? `${String(name).toUpperCase()} \u2014 ${fallback}` : fallback;
    };

    const joinReason = (reasonText) =>
        [reasonText, rollSummaryHtml(def, state)].filter(Boolean).join('<br>') || null;

    const reroll = async (reasonText = null, subtype = 'retry', title = null, allowConfirm = true, userIdControl = null, opts = {}) =>
    {
        const normalizedSubtype = _normalizeSubtype(subtype);
        const chooseTitle = title ?? autoTitle(reroll, 'KEEP WHICH?');
        const preConfirm = /** @type {any} */ (opts)?.preConfirm ?? null;
        const postChoice = /** @type {any} */ (opts)?.postChoice ?? null;
        await presentCard(reroll, {
            reasonText: joinReason(reasonText),
            title: title ?? autoTitle(reroll, 'REROLL?'),
            choiceText: `Reroll (${normalizedSubtype})`,
            apply: () => doReroll(normalizedSubtype, chooseTitle),
            preConfirm,
            postChoice,
            allowConfirm,
            userIdControl,
            opts
        });
    };

    const changeRoll = async (newTotal, reasonText = null, title = null, allowConfirm = true, userIdControl = null, preConfirm = null, postChoice = null, opts = {}) =>
    {
        if (typeof newTotal !== 'number')
            throw new TypeError(`${MODULE_ID} | changeRoll(${rollType}): newTotal must be a number`);

        const apply = async () =>
        {
            await def.applyChangeRoll(state, newTotal);
            markDirty();
        };

        await presentCard(changeRoll, {
            reasonText: joinReason(reasonText),
            title: title ?? autoTitle(changeRoll, 'CHANGE ROLL?'),
            choiceText: `Change to ${newTotal}`,
            apply,
            preConfirm,
            postChoice,
            allowConfirm,
            userIdControl,
            opts
        });
    };

    return {
        triggeringToken: token,
        rollType,
        roll,
        total: roll?.total ?? null,
        rollSummary: rollSummaryHtml(def, state),
        success,
        targets,
        item: state.item ?? null,
        rerollCount,
        isReroll: rerollCount > 0,
        reroll,
        changeRoll,
        flowState: state
    };
}

// Resolution priority: retry first (replaces), then highest/lowest (extremes), then choose last
// (so the user picks against the running best). Within a priority bucket, registration order.
const _SUBTYPE_PRIORITY = { retry: 0, highest: 1, lowest: 1, choose: 2 };

const _normalizeSubtype = (subtype) =>
{
    const normalized = String(subtype ?? 'retry').toLowerCase();
    return ['retry', 'highest', 'lowest', 'choose'].includes(normalized) ? normalized : 'retry';
};

// Shared executor: snapshot → run alt roll → resolve via subtype.
// chooseHandler: true = keep alt, false = keep original.
async function _runRerollWithSubtype(def, state, subtype, chooseHandler)
{
    const snap = def.snapshot ? def.snapshot(state) : null;
    const originalTotal = def.getRoll(state)?.total ?? null;

    if (def.beforeReroll)
        await def.beforeReroll(state);

    const primaryStep = game.lancer?.flowSteps?.get(def.rerollStepName);
    if (typeof primaryStep !== 'function')
        throw new Error(`${MODULE_ID} | reroll: "${def.rerollStepName}" missing`);
    await primaryStep(state);

    for (const extra of def.extraRerollSteps ?? [])
    {
        const fn = game.lancer?.flowSteps?.get(extra);
        if (typeof fn === 'function')
            await fn(state);
    }

    await showFlowDice(state);

    const altTotal = def.getRoll(state)?.total ?? null;
    let keptOriginal = false;

    if (subtype === 'highest' && typeof originalTotal === 'number' && typeof altTotal === 'number')
        keptOriginal = originalTotal >= altTotal;
    else if (subtype === 'lowest' && typeof originalTotal === 'number' && typeof altTotal === 'number')
        keptOriginal = originalTotal <= altTotal;
    else if (subtype === 'choose' && typeof chooseHandler === 'function')
        keptOriginal = !(await chooseHandler(originalTotal, altTotal));
    // 'retry' default: keep alt, no restore.

    if (keptOriginal && snap && def.restore)
        await def.restore(state, snap);
    else if (typeof originalTotal === 'number')
        state.la_rerollFrom ??= originalTotal;

    return { originalTotal, altTotal, keptOriginal };
}

async function applyBonusRerolls(state, rollType, def)
{
    const api = game.modules.get(MODULE_ID)?.api;
    const actor = state.actor;

    if (!api || !actor)
        return;

    const globals = flattenBonuses(api.getGlobalBonuses?.(actor) ?? []);
    const constants = flattenBonuses(api.getConstantBonuses?.(actor) ?? []);

    const candidates = [
        ...globals.map(bonus => ({ bonus, source: 'global' })),
        ...constants.map(bonus => ({ bonus, source: 'constant' }))
    ].filter(({ bonus }) => bonus.type === 'reroll'
        && (!bonus.rollTypes || bonus.rollTypes.length === 0 || bonus.rollTypes.includes(rollType))
        && isBonusApplicable({ ...bonus, rollTypes: null }, new Set(['all']), state));

    candidates.sort((left, right) =>
        _SUBTYPE_PRIORITY[_normalizeSubtype(left.bonus.subtype)] - _SUBTYPE_PRIORITY[_normalizeSubtype(right.bonus.subtype)]);

    const consumed = [];
    const token = actor.token ? actor.token.object : actor.getActiveTokens?.()?.[0] ?? null;
    const userIdControl = api.getTokenOwnerUserId?.(token) ?? api.getActiveGMId?.();

    for (const candidate of candidates)
    {
        const bonus = candidate.bonus;
        const subtype = _normalizeSubtype(bonus.subtype);
        const name = bonus.name || 'Reroll';
        const upperName = String(name).toUpperCase();

        const rollLineHtml = rollSummaryHtml(def, state);

        const offer = await api.startChoiceCard({
            title: localizeFormat('LA.dialogTitle.useReroll', { name: upperName }),
            description: rollLineHtml ?? undefined,
            originToken: token,
            userIdControl,
            choices: [
                { text: localizeFormat('LA.reroll.use', { subtype }), icon: 'fas fa-dice' },
                { text: localize('LA.reroll.keep'), icon: 'fas fa-times' }
            ]
        });

        if (offer?.choiceIdx !== 0)
            continue;

        const chooseHandler = async (orig, alt) =>
        {
            const pick = await api.startChoiceCard({
                title: localizeFormat('LA.dialogTitle.keepWhich', { name: upperName }),
                originToken: token,
                userIdControl,
                choices: [
                    { text: localizeFormat('LA.reroll.alt', { value: alt ?? '?' }), icon: 'fas fa-dice' },
                    { text: localizeFormat('LA.reroll.original', { value: orig ?? '?' }), icon: 'fas fa-undo' }
                ]
            });

            return pick?.choiceIdx === 0;
        };

        try
        {
            await _runRerollWithSubtype(def, state, subtype, chooseHandler);
        }
        catch (e)
        {
            console.error(`${MODULE_ID} | bonus reroll failed:`, e);
            break;
        }

        consumed.push(candidate);
    }

    for (const { bonus } of consumed)
    {
        await burnBonusFrequency(bonus, state);
        if (!bonus.id || bonus.consumeOnUsage === false)
            continue;
        await api.consumeBonusUse?.(actor, bonus, { removeWhenNoUses: true });
    }
}

function makeOnRollStep(rollType)
{
    const def = ROLL_TYPES[rollType];

    return async function onRollStep(state)
    {
        const api = game.modules.get(MODULE_ID)?.api;
        if (!api?.handleTrigger)
            return true;
        await applyBonusRerolls(state, rollType, def);
        let rerollCount = 0;
        let dirty;

        do
        {
            dirty = false;

            const payload = buildPayload(rollType, def, state, rerollCount, () =>
            {
                dirty = true;
                rerollCount++;
            });

            await api.handleTrigger('onRoll', payload);
        } while (dirty);

        return true;
    };
}

export function registerRerollFlowSteps(flowSteps, flows)
{
    for (const [rollType, def] of Object.entries(ROLL_TYPES))
    {
        const stepName = `lancer-automations:onRoll:${rollType}`;
        flowSteps.set(stepName, makeOnRollStep(rollType));
        for (const flowName of def.flows)
            flows.get(flowName)?.insertStepBefore(def.insertBefore, stepName);

        if (!def.captureBefore)
            continue;

        const captureName = `lancer-automations:onRollBase:${rollType}`;
        flowSteps.set(captureName, (state) =>
        {
            state.la_rerollBase = def.capture(state);
            return true;
        });
        for (const flowName of def.flows)
            flows.get(flowName)?.insertStepBefore(def.captureBefore, captureName);
    }
}
