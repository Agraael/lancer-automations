import { escapeHtml, localize } from "../tools/string-utils.js";
import { htmlToElement } from "../tools/dom-utils.js";
import { renderLATemplateSync } from "../tools/template-utils.js";
import { thrownValue } from "../tools/weapon-bonus-utils.js";
import { accDiffTargetToken } from "../combat/grid-helpers.js";
import { hiddenFromActor, isAreaAttack, attackFlowType } from "../combat/hidden-targets.js";

export function laValueTag(text, tone)
{
    return `<span class="la2-val la2-tone-${tone}">${escapeHtml(text)}</span>`;
}

export function laPills(parts = [], note = null)
{
    if (!parts.length && !note)
        return '';

    return renderLATemplateSync('roll-card/pills.html', { parts, note });
}

export function laRowHtml({ name, tag = '', parts = [], note = null, limit = false, on = true, disabled = false, scope = '', cls = '', inputCls = '', attrs = {} })
{
    const labelCls = ['container', scope, 'la2-row', limit ? 'la2-limit' : '', cls].filter(Boolean).join(' ');
    const boxCls = [inputCls, scope].filter(Boolean).join(' ');
    return renderLATemplateSync('roll-card/row.html', { labelCls, boxCls, attrs, on, disabled, name, tag, pills: laPills(parts, note) });
}

function nameHtml(name)
{
    return renderLATemplateSync('roll-card/name.html', { name });
}

const pannedRows = new WeakSet();

document.addEventListener('mouseenter', (event) =>
{
    const row = event.target instanceof Element ? event.target.closest('.la2-cardrows .la2-row') : null;
    const name = row?.querySelector(':scope > .la2-name');
    const text = name?.firstElementChild;

    if (!row || pannedRows.has(row) || !(name instanceof HTMLElement) || !(text instanceof HTMLElement))
        return;

    const overflow = text.scrollWidth - name.clientWidth;
    if (overflow <= 1)
        return;
    pannedRows.add(row);
    const startHold = 300;
    const pan = Math.min(2000, Math.max(500, overflow * 20));
    const endHold = 1200;
    const total = startHold + pan + endHold;
    const end = `translateX(${-overflow}px)`;

    const animation = text.animate([
        { transform: 'translateX(0)', offset: 0 },
        { transform: 'translateX(0)', offset: startHold / total, easing: 'ease-in-out' },
        { transform: end, offset: (startHold + pan) / total },
        { transform: end, offset: 1 }
    ], { duration: total });

    row.addEventListener('mouseleave', () =>
    {
        animation.cancel();
        pannedRows.delete(row);
    }, { once: true });
}, true);

export function laGroupHtml(rowsHtml, cls = '')
{
    return rowsHtml ? renderLATemplateSync('roll-card/group.html', { rows: rowsHtml, cls }) : '';
}

export function laDamageChips(entries = [])
{
    const chips = entries.map(entry => ({ type: entry?.type ?? '', lower: String(entry?.type ?? '').toLowerCase(), val: entry?.val ?? '' }));
    return renderLATemplateSync('roll-card/damage-chips.html', { chips });
}

export function laInfoRowHtml({ name, tag = '', note = null, cls = '', attrs = {} })
{
    const rowCls = ['container', 'la2-row', 'la2-info', cls].filter(Boolean).join(' ');
    return renderLATemplateSync('roll-card/info-row.html', { rowCls, attrs, name, tag, pills: laPills([], note) });
}

export function laSplitGroupHtml(rows)
{
    if (!rows.length)
        return '';

    const half = Math.ceil(rows.length / 2);
    return renderLATemplateSync('roll-card/split-group.html', { cols: [rows.slice(0, half), rows.slice(half)] });
}

export function laCardSlot($body, slot)
{
    let $rows = $body.children('.la2-cardrows');

    if (!$rows.length)
    {
        $rows = $(htmlToElement(renderLATemplateSync('roll-card/card-rows.html')));
        $body.append($rows);
    }

    return $rows.children(`[data-slot="${slot}"]`);
}

export const LANCER_ROW_TAGS = {
    'Accurate (+1)': ['Accurate', '+1', 'acc'],
    'Smart (*)': ['Smart', 'E-Def', 'mod'],
    'Seeking (*)': ['Seeking', 'No cover', 'mod'],
    'Inaccurate (-1)': ['Inaccurate', '-1', 'diff'],
    'Impaired (-1)': ['Impaired', '-1', 'diff'],
    'Engaged (-1)': ['Engaged', '-1', 'diff'],
    'Thrown (*)': ['Thrown', 'Ranged', 'mod'],
    'Prone (+1)': ['Prone', '+1', 'acc'],
    'Stunned (EVA=5)': ['Stunned', 'Eva 5', 'mod'],
    'Lock On (+1)': ['Lock On', '+1', 'acc'],
    'Spotter (*)': ['Spotter', 'Best of 2', 'mod'],
    'Invisible (*)': ['Invisible', '50% miss', 'mod']
};

function lancerLabelText(label)
{
    const span = label.querySelector(':scope > span:not(.la2-name):not(.la2-val):not(.la2-pills)');
    return span ? span.textContent.replace(/\s+/g, ' ').trim() : '';
}

function isLancerLabel(label)
{
    return !label.classList.contains('la2-row') || label.classList.contains('b2t-row');
}

function svelteScope($form, selector)
{
    for (const element of $form.find(selector).toArray())
    {
        const found = Array.from(element.classList).find(cls => cls.startsWith('svelte-'));
        if (found)
            return found;
    }

    return '';
}

function cardEntry($card, targets)
{
    const forAttr = $card.find('label.target-name').attr('for') || '';
    const tail = forAttr.split('.').pop();
    return targets.find(entry => entry.targetUuid === forAttr || String(entry.targetUuid ?? '').split('.').pop() === tail) ?? null;
}

export function laTagLancerRows($form, throwRange = 0)
{
    for (const label of $form.find('label.container').toArray())
    {
        if (!isLancerLabel(label))
            continue;

        const text = lancerLabelText(label);
        const entry = LANCER_ROW_TAGS[text];

        if (!entry || label.dataset.laTag === text)
            continue;
        label.querySelectorAll(':scope > .la2-name, :scope > .la2-val').forEach(element => element.remove());
        label.classList.add('la2-row', 'b2t-row');
        label.dataset.laTag = text;
        const value = text === 'Thrown (*)' && throwRange > 0 ? `${entry[1]} ${throwRange}` : entry[1];
        label.insertAdjacentHTML('beforeend', `${nameHtml(entry[0])}${laValueTag(value, entry[2])}`);
    }
}

export function laSyncInvisibility(state)
{
    const $form = $(document.querySelectorAll('form[id^="accdiff"]'));
    const targets = state?.data?.acc_diff?.targets ?? [];

    if ($form.length === 0 || targets.length === 0)
        return;

    const setBlur = ($scope, on) => $scope.find('.lancer-hit-thumb, .total-container').toggleClass('accdiff-total-invisibility', on);

    if (targets.length === 1)
    {
        const on = !!targets[0].plugins?.invisibility?.uiState;
        $form.find('.accdiff-grid__section label.container').filter(function ()
        {
            return isLancerLabel(this) && lancerLabelText(this) === 'Invisible (*)';
        }).children('input[type="checkbox"]').prop('checked', on);
        setBlur($form.find('.accdiff-footer'), on);
        return;
    }

    $form.find('.accdiff-target').each(function ()
    {
        const entry = cardEntry($(this), targets);
        if (!entry)
            return;

        const on = !!entry.plugins?.invisibility?.uiState;
        setBlur($(this), on);
        $(this).find('.la2-vis-invis > input').prop('checked', on);
    });
}

export function laStatesHtml({ lockOn, prone, stunned })
{
    const states = [];
    if (lockOn)
        states.push(['Lock On', '+1', 'acc']);
    if (prone)
        states.push(['Prone', '+1', 'acc']);
    if (stunned)
        states.push(['Stunned', 'Eva 5', 'mod']);
    return states.length ? renderLATemplateSync('roll-card/states.html', { states: states.map(([name, tag, tone]) => ({ name, tag: laValueTag(tag, tone) })) }) : '';
}

export function laSyncTargetCards(state, $form)
{
    const targets = state?.data?.acc_diff?.targets ?? [];
    if (targets.length < 2)
        return;

    const scope = svelteScope($form, 'label.container');
    $form.find('.accdiff-target').each(function ()
    {
        const $card = $(this);
        const entry = cardEntry($card, targets);
        const $body = $card.find('.accdiff-target-body').first();

        if (!entry || $body.length === 0)
            return;

        const stateHtml = laStatesHtml({ lockOn: entry.usingLockOn, prone: entry.prone, stunned: entry.stunned });
        const $stateSlot = laCardSlot($body, 'state');

        if ($stateSlot.data('laSig') !== stateHtml)
            $stateSlot.data('laSig', stateHtml).html(stateHtml);

        const $visSlot = laCardSlot($body, 'vis');

        if (entry.plugins?.invisibility && !$visSlot.children('.la2-vis-invis').length)
        {
            const $row = $(laRowHtml({ name: 'Invisible', tag: laValueTag('50% miss', 'mod'), on: !!entry.plugins.invisibility.uiState, scope, cls: 'la2-card la2-vis la2-vis-invis' }));
            $visSlot.prepend($row);
            $row.children('input').on('change', function ()
            {
                const plugin = cardEntry($card, state.data?.acc_diff?.targets ?? [])?.plugins?.invisibility;
                if (plugin)
                    plugin.uiState = $(this).is(':checked');
                laSyncInvisibility(state);
            });
        }

        const $spotter = $visSlot.children('.la2-vis-spot');
        if (entry.plugins?.spotter && entry.usingLockOn)
        {
            if (!$spotter.length)
                $visSlot.append(laRowHtml({ name: 'Spotter', tag: laValueTag('Best of 2', 'mod'), on: !!entry.plugins.spotter.uiState, disabled: true, scope, cls: 'la2-card la2-vis la2-vis-spot' }));
        }
        else
            $spotter.remove();
    });
}

const HIDDEN_WARN_FLOWS = new Set(['WeaponAttackFlow', 'BasicAttackFlow', 'TechAttackFlow', 'DamageRollFlow']);

export function hiddenChipHtml(cls = '')
{
    return renderLATemplateSync('roll-card/hidden-chip.html', { cls, tooltip: localize('LA.hide.targetReason'), label: localize('LA.hide.chip') });
}

function syncCardChip($body, on)
{
    const $chip = $body.children('.la2-cardrows').find('.la-hidden-warn');

    if (on && !$chip.length)
        laCardSlot($body, 'warn').append(hiddenChipHtml());
    else if (!on && $chip.length)
        $chip.remove();
}

export function laSyncHiddenWarnings(state, $form)
{
    if (!HIDDEN_WARN_FLOWS.has(state?.name))
        return;

    const attacker = state.actor?.getActiveTokens?.()[0] ?? null;
    const flowType = state.name === 'DamageRollFlow' ? 'attack' : attackFlowType(state);
    const area = isAreaAttack(state);
    const isHiddenTarget = entry => !area && hiddenFromActor(attacker, accDiffTargetToken(entry), { state, flowType });

    if ($form.is('#damage-hud'))
    {
        const targets = state.data?.damage_hud_data?.targets ?? [];
        $form.find('.damage-hud-target-card').each(function (index)
        {
            syncCardChip($(this), isHiddenTarget(targets[index]));
        });
        return;
    }

    const targets = state.data?.acc_diff?.targets ?? [];
    const $totalRow = $form.find('.accdiff-footer label.total-label').first().parent();
    const $singleChips = $form.find('.la-hidden-warn--total');
    const singleOn = targets.length === 1 && $totalRow.length > 0 && isHiddenTarget(targets[0]);
    const placed = $singleChips.length === 1 && $singleChips.prev()[0] === $totalRow[0];

    if (singleOn && !placed)
    {
        $singleChips.remove();
        $totalRow.after(hiddenChipHtml('la-hidden-warn--total'));
    }
    else if (!singleOn && $singleChips.length)
        $singleChips.remove();

    if (targets.length < 2)
        return;

    $form.find('.accdiff-target').each(function ()
    {
        const $card = $(this);
        const $body = $card.find('.accdiff-target-body').first();
        if ($body.length)
            syncCardChip($body, isHiddenTarget(cardEntry($card, targets)));
    });
}

const warnedForms = new WeakSet();

export function laInstallHiddenWarnings(state, $form)
{
    const form = $form?.[0];
    if (!form || warnedForms.has(form))
        return;
    warnedForms.add(form);
    let queued = false;

    const observer = new MutationObserver(() =>
    {
        if (queued)
            return;
        queued = true;

        requestAnimationFrame(() =>
        {
            queued = false;
            if (!form.isConnected)
            {
                observer.disconnect();
                return;
            }
            laSyncHiddenWarnings(state, $(form));
        });
    });

    observer.observe(form, { childList: true, subtree: true });
    laSyncHiddenWarnings(state, $form);
}

const taggedForms = new WeakSet();

export function laInstallRollCardTags(state, $form)
{
    const form = $form?.[0];
    if (!form || taggedForms.has(form))
        return;
    taggedForms.add(form);
    let queued = false;
    let observer = null;
    const throwRange = thrownValue(state?.item?.system?.active_profile?.all_tags || state?.item?.system?.tags || []);

    const run = () =>
    {
        queued = false;

        if (!form.isConnected)
        {
            observer?.disconnect();
            return;
        }

        const $live = $(form);
        laTagLancerRows($live, throwRange);
        laSyncTargetCards(state, $live);
        laSyncInvisibility(state);
        laSyncHiddenWarnings(state, $live);
    };

    const schedule = () =>
    {
        if (queued)
            return;
        queued = true;
        requestAnimationFrame(run);
    };

    observer = new MutationObserver(schedule);
    observer.observe(form, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    $(form).on('change.laRollTags', schedule);
    run();
}
