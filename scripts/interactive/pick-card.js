import { _queueCard, _createInfoCard, _removeInfoCard, _updatePendingBadge, isWhiteSvgIcon, claimCardEscape } from "./cards.js";
import "./hover-pan.js";
import { renderLATemplateSync } from "../tools/template-utils.js";

function pickIcon(icon)
{
    if (!icon)
        return null;
    return /[./]/.test(icon) ? { src: icon, white: isWhiteSvgIcon(icon) } : { cls: icon };
}

const pickTagClass = tag => `${tag.tone ? ` la-pick-tag--${tag.tone}` : ''}${tag.when ? ` la-pick-tag--${tag.when}` : ''}`;

function pickRowBody(row, fit = false)
{
    return {
        icon: pickIcon(row.icon),
        name: row.name,
        fit,
        sub: row.sub,
        chips: row.chips ?? [],
        hasLine: !!(row.sub || row.chips?.length),
        lines: row.lines ?? [],
        why: row.why,
        tags: (row.tags ?? []).filter(tag => !fit || !tag.corner).map(tag => ({ cls: pickTagClass(tag), text: fit ? (tag.short ?? tag.text) : tag.text })),
    };
}

function pickRowHtml(row, idx, fit = false)
{
    return renderLATemplateSync('interactive/pick-row.html', {
        classes: ['la-choice-item', row.picked && !row.off && 'la-pick-row--picked', row.off && 'la-pick-row--off', row.done && 'la-choice-done', row.nested && 'la-pick-row--nested'].filter(Boolean).join(' '),
        idx,
        section: row.section,
        hasGroup: row.group != null,
        group: row.group,
        body: pickRowBody(row, fit),
        done: row.done,
        badge: row.badge,
        corners: fit ? (row.tags ?? []).filter(tag => tag.corner).map(tag => ({ cls: pickTagClass(tag), text: tag.text })) : [],
        inside: row.inside ?? '',
    });
}

export function pickRowsText(label, rows)
{
    return renderLATemplateSync('interactive/pick-rows-text.html', { label, rows: rows.map(row => pickRowBody(row)) });
}

export function profileChips(profile)
{
    return [
        ...(profile?.range ?? []).map(entry => ({ type: String(entry.type).toLowerCase(), val: entry.val })),
        ...(profile?.damage ?? []).map(entry => ({ type: String(entry.type).toLowerCase(), val: entry.val, damage: true })),
    ];
}

/**
 * Corner card with rich rows, under the normal card queue.
 * @param {Object} options
 * @param {string} options.title
 * @param {string} [options.icon]
 * @param {string} [options.origin]
 * @param {Token|null} [options.originToken]
 * @param {Token|null} [options.relatedToken]
 * @param {string} [options.description]
 * @param {string} [options.hint]
 * @param {string} [options.foot]
 * @param {string} [options.confirmText] - Shows a confirm button
 * @param {string} [options.confirmIcon]
 * @param {string} [options.cancelText] - Label of the cancel button, "Cancel" by default
 * @param {string} [options.cancelIcon]
 * @param {{id: string, step?: string}|null} [options.helpTour]
 * @param {boolean} [options.urgent=false]
 * @param {boolean} [options.fitRows=false] - One row height: short tags, corner tags in the row corner
 * @param {boolean} [options.tiles=false] - Rows two per line, name only
 * @param {() => string} [options.getHead] - HTML above the list, redrawn with the rows
 * @param {(element: HTMLElement, card: any) => any} [options.onHeadClick] - Click on a `[data-head]` element of the head
 * @param {() => any[]} options.getRows
 * @param {(row: any, card: any) => any} options.onPick
 * @param {(card: any) => any} [options.onConfirm]
 * @param {(row: any, card: any, element: HTMLElement) => any} [options.onContext] - element is the right-clicked row
 * @param {(row: any, card: any, entering: boolean) => any} [options.onHover]
 * @param {(card: any) => any} [options.onReady] - Runs once the card is shown
 * @returns {Promise<any>} what the card finished with, null if cancelled
 */
export function startPickCard(options)
{
    const { title, icon, origin, originToken = null, relatedToken = null, description = '', hint = '', foot = '', confirmText = '', confirmIcon, cancelText = '', cancelIcon, helpTour = null, urgent = false, fitRows = false, tiles = false, getHead, onHeadClick, getRows, onPick, onConfirm, onContext, onHover, onReady } = options;

    return _queueCard(() => new Promise((resolve) =>
    {
        let done = false;
        let rows = [];
        const card = {};

        const keyHandler = (event) =>
        {
            if (!card.busy && claimCardEscape(event, card.element))
                card.finish(null);
        };

        card.finish = (value) =>
        {
            if (done)
                return;
            done = true;
            document.removeEventListener('keydown', keyHandler);
            _removeInfoCard(card.element);
            resolve(value);
        };

        card.element = _createInfoCard('pickCard', {
            title,
            icon,
            origin,
            originToken,
            relatedToken,
            description,
            hint,
            foot,
            confirmText,
            confirmIcon,
            cancelText,
            cancelIcon,
            helpTour,
            onConfirm: () => onConfirm?.(card),
            onCancel: () => card.finish(null),
        });

        const listEl = card.element.find('[data-role="pick-list"]');
        const headEl = card.element.find('[data-role="pick-head"]');
        listEl.toggleClass('la-pick-list--fit', fitRows);
        listEl.toggleClass('la-pick-list--tiles', tiles);

        card.refresh = () =>
        {
            rows = getRows();
            listEl.html(rows.map((row, idx) => pickRowHtml(row, idx, fitRows)).join(''));
            headEl.html(getHead?.() ?? '');
        };

        headEl.on('click', '[data-head]', function ()
        {
            if (!card.busy)
                onHeadClick?.(this, card);
        });

        card.setMessage = (text) =>
        {
            card.element.find('.la-info-description').first().html(text);
        };

        card.setConfirm = (text, enabled = true) =>
        {
            const button = card.element.find('[data-action="confirm"]');
            button.prop('disabled', !enabled);
            button.contents().last().replaceWith(document.createTextNode(` ${text}`));
        };

        card.run = async (fn) =>
        {
            card.busy = true;

            try
            {
                return await fn();
            }
            finally
            {
                card.busy = false;
            }
        };

        const rowOf = element => rows[Number(element.dataset.pickIndex)];

        listEl.on('click', '[data-pick-index]', function ()
        {
            const row = rowOf(this);
            if (row && !row.off && !row.done && !card.busy)
                onPick(row, card);
        });

        listEl.on('contextmenu', '[data-pick-index]', function (event)
        {
            event.preventDefault();
            const row = rowOf(this);
            if (row)
                onContext?.(row, card, this);
        });

        if (onHover)
        {
            listEl.on('mouseenter mouseleave', '[data-pick-index]', function (event)
            {
                const row = rowOf(this);
                if (row)
                    onHover(row, card, event.type === 'mouseenter');
            });
        }

        listEl.on('mouseenter mouseleave', '[data-pick-group]', function (event)
        {
            const row = rowOf(this);
            if (!row || row.off)
                return;
            listEl.find(`[data-pick-group="${row.group}"]`).toggleClass('la-pick-row--group', event.type === 'mouseenter');
            this.classList.toggle('la-pick-row--lead', event.type === 'mouseenter');
        });

        document.addEventListener('keydown', keyHandler);
        card.refresh();
        onReady?.(card);
        _updatePendingBadge();
    }), title, { urgent, afterFlows: true });
}
