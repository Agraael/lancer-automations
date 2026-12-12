/* global game, Hooks, $, canvas, foundry, fromUuidSync */

import {
    pickSingleTargetToggle, isSingleTargetPickerActive, cancelSingleTargetPicker,
    clearSingleTargetShape, beginTargetSession, isTargetSessionActive, createTokenMark, createChanceLabel,
} from '../interactive/canvas.js';
import { createTokenTether } from '../interactive/canvas-helpers.js';
import { getModuleSetting } from '../tools/settings-utils.js';
import { htmlToElement } from '../tools/dom-utils.js';
import { renderLATemplateSync } from '../tools/template-utils.js';
import { localizeFormat } from '../tools/string-utils.js';
import { deriveSaveDc } from '../tools/misc-tools.js';
import { STAT_PATHS } from '../utils/lancer-token.js';
import { hoverSightlines, clearHoverSightlines } from '../vision/sightlines.js';
import { targetInfoAllowed, targetInfoAllowedFor, UNKNOWN_CHANCE, haseSuccessChance, contestWinChance, injectWhenReady, chanceLabelsOn } from './targeting-ui.js';
import { laInstallRollCardTags } from '../bonuses/roll-card-rows.js';
import { laInstallRollCardHeader } from './roll-card-header.js';

function rollerLiveChance(state)
{
    if (!targetInfoAllowed())
        return null;

    const skill = String(state.data?.path ?? '').split('.').pop()?.toUpperCase();

    return () =>
    {
        const base = state.data?.acc_diff?.base;
        const netAcc = (Number(base?.accuracy) || 0) - (Number(base?.difficulty) || 0);
        const contest = state.la_extraData?.contest;

        if (contest)
        {
            const opponent = contest.actorUuid ? fromUuidSync(contest.actorUuid) : null;
            const oppActor = opponent?.actor ?? opponent;

            if (oppActor && !targetInfoAllowedFor(oppActor))
                return UNKNOWN_CHANCE;
            return oppActor ? contestWinChance(state.actor, skill, oppActor, contest.stat, { netAcc, winTies: contest.winsTies === true }) : null;
        }

        const seededTokenId = state.la_extraData?.targetTokenId;
        let hovered = isSingleTargetPickerActive() ? canvas.tokens?.hover : null;

        if (hovered && hovered.actor === state.actor)
            hovered = null;

        const chosen = hovered ?? Array.from(game.user.targets ?? [])[0] ?? null;
        if (chosen && !targetInfoAllowedFor(chosen.actor))
            return UNKNOWN_CHANCE;

        let dc = 10;
        if (chosen)
            dc = (!hovered && seededTokenId && chosen.id === seededTokenId) ? (Number(state.la_extraData?.targetVal) || deriveTargetVal(chosen)) : deriveTargetVal(chosen);
        else if (!seededTokenId)
            dc = Number(state.la_extraData?.targetVal) || 10;
        return haseSuccessChance(state.actor, skill, dc, { netAcc, applyStatuses: false });
    };
}

// A Save is always rolled against the target's SAVE value.
function deriveTargetVal(targetToken)
{
    return deriveSaveDc(targetToken?.actor);
}

// "HULL" / "HULL Check" / "HULL Save (>= 8)" -> "HULL Save", or "HULL Check" when targetVal is null.
function applySaveTitle(state, targetVal)
{
    const base = String(state.data?.title ?? '')
        .replace(/\s*\(>=\s*\d+\)\s*$/, '')
        .replace(/\s+(Check|Save)\s*$/, '')
        .trim();

    state.data.title = targetVal == null ? `${base} Check` : `${base} Save`;
}

// The stat-roll HUD shares form[id^="accdiff"] with the attack HUD; the inner body div tells them apart.
function statRollForm()
{
    const $form = $(document.querySelectorAll('form[id^="accdiff"]'));
    if (!$form.length || !$form.find('#hase-accdiff-dialog').length)
        return null;
    return $form;
}

function targetRow($form)
{
    const $row = $form.find('.accdiff-ranges').first();
    if ($row.length)
        return $row;

    const $section = $(htmlToElement(renderLATemplateSync('activations/target-section.html')));
    const $footer = $form.find('.accdiff-footer').first();

    if ($footer.length)
        $footer.before($section);
    else
        $form.append($section);
    return $section.find('.accdiff-ranges');
}

function injectContestMarks(state, $form)
{
    $form = $form || statRollForm();
    if (!$form || !$form.length || $form.find('.la-statroll-vs-chip').length)
        return;

    const contest = state.la_extraData?.contest;
    const opponent = contest?.actorUuid ? fromUuidSync(contest.actorUuid) : null;
    const opponentToken = opponent?.token?.object ?? opponent?.getActiveTokens?.()[0] ?? null;
    const opponentName = opponentToken?.name ?? opponent?.name ?? '?';
    const stat = String(contest?.stat ?? '').toUpperCase();
    const value = Number(foundry.utils.getProperty(opponent, STAT_PATHS[stat] ?? '')) || 0;
    const roller = state.actor?.getActiveTokens?.()[0] ?? null;

    const $chip = $(htmlToElement(renderLATemplateSync('activations/contest-chip.html', {
        src: opponentToken?.document?.texture?.src ?? opponent?.img ?? '',
        label: localizeFormat('LA.forceCheckCard.vs', { name: opponentName }),
        stat,
        value: value >= 0 ? `+${value}` : `${value}`,
    })));
    $chip.on('mouseenter', () => hoverSightlines(roller, opponentToken));
    $chip.on('mouseleave', () => clearHoverSightlines());
    targetRow($form).append($chip);

    const challenger = contest?.winsTies ? (roller?.name ?? state.actor?.name ?? '?') : opponentName;
    $form.prepend(renderLATemplateSync('activations/hud-strip.html', {
        title: contest?.title ?? '',
        note: localizeFormat('LA.contest.winsTies', { name: challenger }),
    }));
}

function injectRequestStrip(state, $form)
{
    $form = $form || statRollForm();
    if (!$form || !$form.length || $form.find('.la-hud-strip').length)
        return;

    const request = state.la_extraData?.request ?? {};
    const title = [request.by, request.title].filter(Boolean).join(' · ');
    $form.prepend(renderLATemplateSync('activations/hud-strip.html', { title, note: request.line ?? '', stakes: request.stakes ?? '' }));
}

function injectButton(state, $form)
{
    $form = $form || statRollForm();
    if (!$form || !$form.length)
        return;
    if ($form.find('.la-statroll-target-button').length)
        return;

    const $row = targetRow($form);
    const caster = () => state.actor?.getActiveTokens?.()[0] ?? null;
    const $btn = $(htmlToElement(renderLATemplateSync('activations/target-button-statroll.html')));
    $btn.on('click', async (ev) =>
    {
        ev.preventDefault();
        ev.stopPropagation();

        if (isSingleTargetPickerActive())
        {
            cancelSingleTargetPicker();
            return;
        }

        $btn.addClass('la-targeting-active');

        try
        {
            await pickSingleTargetToggle(caster(), { single: true });
        }
        finally
        {
            $btn.removeClass('la-targeting-active');
        }
    });
    $btn.on('mouseenter', () =>
    {
        const contest = state.la_extraData?.contest;
        const contestToken = contest?.actorUuid ? fromUuidSync(contest.actorUuid)?.object : null;
        const pickedToken = state.la_extraData?.targetTokenId ? canvas.tokens.get(state.la_extraData.targetTokenId) : null;
        hoverSightlines(caster(), pickedToken ?? contestToken);
    });
    $btn.on('mouseleave', () => clearHoverSightlines());
    $row.append($btn);
}

function neutralizeSaveTargets(accDiff)
{
    for (const entry of accDiff?.targets ?? [])
    {
        entry.cover = 0;
        entry.prone = false;
        entry.consumeLockOn = false;
    }
}

function keepSaveTargetsNeutral(state)
{
    const accDiff = state.data?.acc_diff;
    if (typeof accDiff?.replaceTargets !== 'function')
        return;

    const replace = accDiff.replaceTargets.bind(accDiff);

    accDiff.replaceTargets = function (targetUuids)
    {
        replace(targetUuids);
        neutralizeSaveTargets(this);
        return this;
    };

    neutralizeSaveTargets(accDiff);
}

// Show only the explicit pre-seeded API target; otherwise start clean so a stray target isn't taken as the check target.
function seedSingleTarget(state)
{
    const seededTokenId = state.la_extraData?.targetTokenId;
    const seededToken = seededTokenId ? canvas.tokens.get(seededTokenId) : null;

    if (seededToken)
        seededToken.setTarget(true, { releaseOthers: true });
    else
    {
        for (const target of [...(game.user.targets ?? [])])
            target.setTarget(false, { releaseOthers: false });
    }
}

export function registerStatRollTargetButton()
{
    Hooks.once('ready', () =>
    {
        const original = game.lancer?.flowSteps?.get?.('showStatRollHUD');
        if (!original)
            return;

        game.lancer.flowSteps.set('showStatRollHUD', async function(state, options)
        {
            // Alt-sheets' "Other Skill" uses its own flow, not StatRollFlow; alt-struct check flows stay excluded.
            const isStatOrSkillRoll = state?.name === 'StatRollFlow'
                || state?.name === 'SkillTriggerOther'
                || state?.data?.path === 'system.__generic_skill_trigger';

            const isContest = !!state?.la_extraData?.contest;
            const active = isStatOrSkillRoll && !isContest && !isTargetSessionActive() && (() =>
            {
                return getModuleSetting('statRollTargeting') || !!state.la_extraData?.forceTargeting;
            })();

            const seededTokenId = active ? state.la_extraData?.targetTokenId : null;
            if (active && !seededTokenId)
                applySaveTitle(state, null);
            const seeded ={ tokenId: state.la_extraData?.targetTokenId, val: state.la_extraData?.targetVal, title: state.data?.title };
            let rollerMark = null;
            let rollerChance = null;
            let saveTether = null;
            let tetherHookId = null;
            let pickHookId = null;

            if (isStatOrSkillRoll)
                keepSaveTargetsNeutral(state);

            const syncPick = (user) =>
            {
                if (user && user !== game.user)
                    return;
                state.la_extraData = state.la_extraData || {};
                const chosen = Array.from(game.user.targets ?? [])[0] ?? null;

                if (chosen && !(seededTokenId && chosen.id === seededTokenId))
                {
                    state.la_extraData.targetTokenId = chosen.id;
                    state.la_extraData.targetVal = deriveTargetVal(chosen);
                    applySaveTitle(state, state.la_extraData.targetVal);
                }
                else if (!chosen && seededTokenId)
                {
                    delete state.la_extraData.targetTokenId;
                    state.la_extraData.targetVal = 10;
                    applySaveTitle(state, null);
                }
                else
                {
                    if (seeded.tokenId === undefined)
                        delete state.la_extraData.targetTokenId;
                    else
                        state.la_extraData.targetTokenId = seeded.tokenId;
                    if (seeded.val === undefined)
                        delete state.la_extraData.targetVal;
                    else
                        state.la_extraData.targetVal = seeded.val;
                    state.data.title = seeded.title;
                }
            };

            if (active)
            {
                try
                {
                    seedSingleTarget(state);
                    state.data?.acc_diff?.replaceTargets?.([...(game.user.targets ?? [])].map((target) => target.document.uuid));
                    injectWhenReady(state, statRollForm, injectButton, 'stat roll targeting');
                    const roller = state.actor?.getActiveTokens?.()[0] ?? null;
                    beginTargetSession(null, roller);
                    rollerMark = createTokenMark(roller);
                    // Tether the roller to whatever it is currently saving against.
                    saveTether = createTokenTether();

                    const refreshTether = () => saveTether.setPairs(roller
                        ? [...(game.user.targets ?? [])].map(target => [roller, target])
                        : []);

                    refreshTether();
                    tetherHookId = Hooks.on('targetToken', refreshTether);
                    pickHookId = Hooks.on('targetToken', syncPick);
                }
                catch
                { /* */ }
            }

            if (isStatOrSkillRoll && isContest)
                injectWhenReady(state, statRollForm, injectContestMarks, 'contest marks');
            else if (isStatOrSkillRoll && state.la_extraData?.request)
                injectWhenReady(state, statRollForm, injectRequestStrip, 'request strip');

            injectWhenReady(state, statRollForm, laInstallRollCardTags, 'roll card tags');
            injectWhenReady(state, statRollForm, laInstallRollCardHeader, 'roll card header');

            if (isStatOrSkillRoll && chanceLabelsOn())
            {
                try
                {
                    const chanceFn = rollerLiveChance(state);
                    if (chanceFn)
                        rollerChance = createChanceLabel(state.actor?.getActiveTokens?.()[0] ?? null, chanceFn);
                }
                catch
                { /* */ }
            }

            try
            {
                return await original(state, options);
            }
            finally
            {
                rollerChance?.destroy();

                if (active)
                {
                    // HUD closed: fold the chosen target into la_extraData (onCheck + card read it)...
                    try
                    {
                        const chosen = Array.from(game.user.targets ?? [])[0] ?? null;
                        state.la_extraData = state.la_extraData || {};

                        if (chosen && !(seededTokenId && chosen.id === seededTokenId))
                        {
                            // new/changed pick: derive difficulty here (an untouched pre-seed keeps executeStatRoll's value)
                            state.la_extraData.targetTokenId = chosen.id;
                            state.la_extraData.targetVal = deriveTargetVal(chosen);
                            applySaveTitle(state, state.la_extraData.targetVal);
                        }
                        else if (!chosen && seededTokenId)
                        {
                            // user cleared the pre-seeded token target; a caller-set numeric difficulty is left untouched
                            delete state.la_extraData.targetTokenId;
                            state.la_extraData.targetVal = 10;
                            applySaveTitle(state, null);
                        }
                    }
                    catch
                    { /* */ }
                    finally
                    {
                        // ...then always drop the picker/shape/targets so nothing leaks into a later attack's acc_diff.
                        try
                        {
                            rollerMark?.destroy();
                            saveTether?.destroy();
                            if (tetherHookId)
                                Hooks.off('targetToken', tetherHookId);
                            if (pickHookId)
                                Hooks.off('targetToken', pickHookId);
                            if (isSingleTargetPickerActive())
                                cancelSingleTargetPicker();
                            clearSingleTargetShape();
                            for (const target of [...(game.user.targets ?? [])])
                                target.setTarget(false, { releaseOthers: false });
                        }
                        catch
                        { /* */ }
                    }
                }
            }
        });
    });
}
