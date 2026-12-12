import { FREQ_SPECS } from '../combat/per-frequency-tags.js';
import { setCostOptionUsed } from '../combat/action-costs.js';
import { laPopupSectionLabel } from '../interactive/detail-renderers.js';
import { escapeHtml, localize } from '../tools/string-utils.js';
import { htmlToElement } from '../tools/dom-utils.js';
import { getActivationIcon, isWhiteIcon } from './item-helpers.js';
import { playUiSound } from './sound.js';

const COST_FREQ_INDEX = { round: 0, turn: 1, combat: 2, mission: 3 };

export function costUsageHtml(option)
{
    const { usage } = option;
    const spec = FREQ_SPECS[COST_FREQ_INDEX[usage.frequency]];
    const left = usage.count - usage.used;
    const freq = spec
        ? Array.from({ length: usage.count }, (_unused, index) => (index < left
            ? `<i class="mdi ${spec.ready} la-cost-pip" data-cost-pip="ready"></i>`
            : `<i class="mdi ${spec.off} la-cost-pip la-cost-pip--off" data-cost-pip="off"></i>`)).join('')
        : '';
    const uses = usage.usesLeft > 4 ? `<span class="la-cost-pip">⬢${usage.usesLeft}</span>` : '<span class="la-cost-pip">⬢</span>'.repeat(Math.max(0, usage.usesLeft ?? 0));
    const heat = option.heat ? `<span class="la-cost-heat"><i class="cci cci-heat"></i>${escapeHtml(option.heat)}</span>` : '';
    return heat || uses || freq ? `<span class="la-cost-usage">${heat}${uses}${freq}</span>` : '';
}

function costIconHtml(cost)
{
    const icon = getActivationIcon(cost);
    if (!icon)
        return '';
    return icon.startsWith('mdi') ? `<i class="${icon} la-dp-act-icon"></i>` : `<img class="la-dp-act-img${isWhiteIcon(icon) ? ' is-white' : ''}" src="${icon}">`;
}

export function appendCostOptionsBlock(popup, row, close)
{
    const item = row?.data?.('laItem');
    const runAction = row?.data?.('laRunAction');
    const options = runAction && item?.costOptions ? item.costOptions().filter(option => option.mode === 'add') : [];
    if (!options.length)
        return;

    const block = $(htmlToElement(`<div class="la-dp-section la-dp-costs">${laPopupSectionLabel(localize('LA.tokenHud.otherCost'), '#0a6a58')}</div>`));

    for (const option of options)
    {
        const button = $(htmlToElement(`<div class="la-dp-cost-btn${option.available ? '' : ' is-spent'}">${costIconHtml(option.cost)}${escapeHtml(option.cost)}<span class="la-dp-cost-src">· ${escapeHtml(option.source)}</span>${costUsageHtml(option)}</div>`));
        button.on('click', async (event) =>
        {
            const pip = /** @type {HTMLElement} */ (event.target).closest('[data-cost-pip]');
            if (pip)
            {
                event.stopPropagation();
                playUiSound('toggle');
                await setCostOptionUsed(option.actor, option, option.usage.used + (/** @type {HTMLElement} */ (pip).dataset.costPip === 'ready' ? 1 : -1));
                block.remove();
                appendCostOptionsBlock(popup, row, close);
                return;
            }

            if (!option.available)
                return;
            close();
            runAction(null, { costOption: option });
        });
        block.append(button);
    }

    insertAfterTags(popup, block);
}

export function insertAfterTags(popup, block)
{
    const body = popup.children().last();
    const tags = body.find('.la-dp-tags').first();
    if (tags.length)
        tags.after(block);
    else
        body.prepend(block);
}
