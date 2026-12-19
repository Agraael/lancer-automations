import { TG, createTokenTether } from '../interactive/canvas-helpers.js';
import { MODULE_ID } from '../tools/constants.js';
import { createTokenMark } from '../interactive/target-shapes.js';
import { localize } from '../tools/string-utils.js';
import { renderLATemplateSync } from '../tools/template-utils.js';
import { buildDuration, untilEndOfTurn, untilStartOfTurn, untilEndOfRound, untilStartOfRound, untilEndOfEncounter, currentTurnKey, durationChoice, ANY_TURN_ORIGIN } from './duration-builders.js';
import { EACH_ORIGIN } from './effect-manager-targets.js';

export { buildDuration, untilEndOfTurn, untilStartOfTurn, untilEndOfRound, untilStartOfRound, untilEndOfEncounter, currentTurnKey };

function durationOptions()
{
    let durations = [
        { label: 'end', name: 'End of Turn' },
        { label: 'start', name: 'Start of Turn' },
        { label: 'roundEnd', name: 'End of Round' },
        { label: 'roundStart', name: 'Start of Round' },
        { label: 'encounter', name: 'End of Encounter' },
        { label: 'indefinite', name: 'Indefinite' },
        { label: 'permanent', name: 'Permanent' },
    ];

    if (!game.combat)
        durations = durations.filter(duration => duration.label === 'indefinite' || duration.label === 'permanent');
    return durations.map(duration => ({ value: duration.label, label: duration.name, selected: duration.label === 'end' }));
}

function originGroups(selfTokenId, { each = false } = {})
{
    const tokens = canvas.tokens.placeables.map(token =>
    {
        const isSelf = token.id === selfTokenId;
        return { value: token.id, label: `${token.name}${isSelf ? ' (self)' : ''}`, selected: isSelf && !each };
    });

    const special = [{ value: ANY_TURN_ORIGIN, label: 'Any' }, ...(each ? [{ value: EACH_ORIGIN, label: 'Each Target', selected: true }] : [])];
    return [{ label: 'Special', options: special }, { label: 'Tokens', options: tokens }];
}

export function durationOptionsHtml()
{
    return renderLATemplateSync('effect-manager/options.html', durationOptions());
}

export function originOptionsHtml(selfTokenId)
{
    return renderLATemplateSync('effect-manager/origin-options.html', originGroups(selfTokenId));
}

export function durationFieldsHtml(prefix, selfTokenId, { each = false } = {})
{
    return renderLATemplateSync('duration/fields.html', { prefix, durationOptions: durationOptions(), originGroups: originGroups(selfTokenId, { each }) });
}

export function setupDurationUI($root, prefix, { onChange, onPickStart } = {})
{
    const toggle = () =>
    {
        const durationLabel = $root.find(`#${prefix}-duration`).val();
        const off = durationLabel === 'indefinite' || durationLabel === 'permanent' || durationLabel === 'encounter';
        const isRound = durationLabel === 'roundEnd' || durationLabel === 'roundStart';
        const opts = $root.find(`#${prefix}-duration`).siblings('.dur-opts');
        opts.toggleClass('la-dur-disabled', off);
        opts.filter('select, input, button').prop('disabled', off);

        if (isRound)
        {
            const originParts = opts.filter('.la-dur-originpart');
            originParts.addClass('la-dur-disabled');
            originParts.filter('select, button').prop('disabled', true);
        }

        opts.filter('.la-dur-turns').attr('title', isRound ? 'Rounds, counting the current one' : 'Turns. 0 = next matching trigger');
    };

    $root.find(`#${prefix}-duration`).on('change', () =>
    {
        toggle();
        onChange?.();
    });
    $root.find(`#${prefix}-origin`).on('change', () => onChange?.());
    $root.find(`.token-picker-btn[data-target="${prefix}-origin"]`).on('click', async function (e)
    {
        e.preventDefault();
        e.stopPropagation();
        const api = game.modules.get(MODULE_ID).api;
        const currentVal = String($root.find(`#${prefix}-origin`).val());
        const caster = canvas.tokens.get(currentVal) || canvas.tokens.controlled[0];
        onPickStart?.();

        const selected = await api.chooseToken(caster, {
            count: 1,
            includeSelf: true,
            urgent: true,
            autoConfirm: true,
            title: localize('LA.dialogTitle.pickToken'),
            description: localize('LA.duration.selectATokenOnTheMap'),
            icon: 'fas fa-crosshairs'
        });

        if (selected && selected.length > 0)
            $root.find(`#${prefix}-origin`).val(selected[0].id).change();
        else
            onChange?.();
    });
    toggle();
}

// Same read/adjust logic as the Effect Manager apply (effectManager.js standard tab).
export function getDurationConfig($root, prefix)
{
    const { label: durationLabel, originID } = durationChoice(String($root.find(`#${prefix}-duration`).val()), String($root.find(`#${prefix}-origin`).val()));
    const turnsInputRaw = Number.parseInt(String($root.find(`#${prefix}-turns`).val()));
    const turnsInput = Number.isNaN(turnsInputRaw) ? 1 : Math.max(0, turnsInputRaw);
    return { duration: buildDuration(durationLabel, originID, turnsInput), originID, label: durationLabel, turns: turnsInput };
}

// White mark on the effect target, turn color on every reference token (duration origin, trigger origin),
// single turn color when same token. Each reference is tethered to the targets it applies to.
export function createDurationMarks()
{
    let marks = [];
    let tether = null;

    const clear = () =>
    {
        for (const mark of marks)
            mark.destroy();
        marks = [];
        tether?.destroy();
        tether = null;
    };

    return {
        update({ targetToken = null, targetTokens = null, originToken = null, originTokens = null } = {})
        {
            clear();
            const targets = (targetTokens ?? [targetToken]).filter(Boolean);
            const origins = (originTokens ?? [originToken]).filter(Boolean);
            const originIds = new Set(origins.map(token => token.id));

            for (const token of targets)
            {
                if (originIds.has(token.id))
                    continue;
                marks.push(createTokenMark(token, TG.reference));
            }

            for (const token of origins)
                marks.push(createTokenMark(token, TG.turn));
            if (!origins.length || !targets.length)
                return;

            const pairs = [];

            for (const target of targets)
            {
                for (const origin of origins)
                    pairs.push([origin, target]);
            }

            tether = createTokenTether({ color: TG.turn, alpha: 0.5 });
            tether.setPairs(pairs);
        },
        destroy()
        {
            clear();
        }
    };
}

export function createSendMarks()
{
    let marks = [];
    let tethers = [];

    const clear = () =>
    {
        for (const mark of marks)
            mark.destroy();
        marks = [];

        for (const tether of tethers)
            tether.destroy();
        tethers = [];
    };

    const link = (from, targets, color, alpha) =>
    {
        const pairs = targets.filter(target => target.id !== from.id).map(target => [from, target]);
        if (!pairs.length)
            return;

        const tether = createTokenTether({ color, alpha });
        tether.setPairs(pairs);
        tethers.push(tether);
    };

    return {
        update({ senderToken = null, targetTokens = [], originToken = null } = {})
        {
            clear();
            const targeted = new Set([...(game.user?.targets ?? [])].map(token => token.id));
            const turnToken = originToken && !targetTokens.includes(originToken) ? originToken : null;

            if (turnToken && turnToken !== senderToken)
                marks.push(createTokenMark(turnToken, TG.turn));

            for (const token of targetTokens)
            {
                if (!targeted.has(token.id))
                    marks.push(createTokenMark(token, TG.placed));
            }

            if (senderToken && senderToken !== turnToken)
                link(senderToken, targetTokens, TG.reference, 0.7);
            if (turnToken)
                link(turnToken, targetTokens, TG.turn, 0.5);
        },
        destroy()
        {
            clear();
        }
    };
}
