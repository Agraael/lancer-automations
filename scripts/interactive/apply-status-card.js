import { startPickCard } from './pick-card.js';
import { isSingleTargetPickerActive, cancelSingleTargetPicker, isAreaPickerActive, cancelAreaPicker, beginTargetSession, isTargetSessionActive, createTokenMark, rangePulse } from './canvas.js';
import { buildTargetingUI, clearAllAttackShapes, targetingSectionHtml } from '../activations/targeting-ui.js';
import { hoverSightlines, clearHoverSightlines } from '../vision/sightlines.js';
import { StatusPanel } from '../tah/status-panel.js';
import { renderLATemplateSync } from '../tools/template-utils.js';
import { htmlToElement } from '../tools/dom-utils.js';
import { localize, localizeFormat, escapeHtml } from '../tools/string-utils.js';

const STATUS_ICON = 'systems/lancer/assets/icons/white/accuracy.svg';
const PICK_PULSE_OWNER = 'la-apply-status-pick';
const noop = () => undefined;

const pickerActive = () => isSingleTargetPickerActive() || isAreaPickerActive();

function targetChips(targets, removable)
{
    if (!targets.length)
        return '';

    const chips = targets.map(token => ({ classes: 'la-pick-tchip is-active', head: removable, key: token.id, src: token.document?.texture?.src ?? '', name: token.name, line: '' }));
    return renderLATemplateSync('interactive/invade-strip.html', { chips });
}

function describe(targets)
{
    if (!targets.length)
        return localize('LA.applyStatus.none');
    if (targets.length === 1)
        return localizeFormat('LA.applyStatus.one', { name: escapeHtml(targets[0].name) });
    return localizeFormat('LA.applyStatus.many', { count: targets.length });
}

/**
 * Card that applies statuses to the user's targets with the Statuses tab's own grid.
 * Targeting works as in the attack and damage windows.
 * @param {Object} [options]
 * @param {Token|null} [options.source] - Token that sends the statuses
 * @param {{ tokens: Token[], onReady?: Function }|null} [options.preview] - Tour copy: fixed tokens, no map marks, no auto pick
 * @returns {Promise<void>}
 */
export async function openApplyStatusCard({ source = null, preview = null } = {})
{
    const currentTargets = () => (preview ? preview.tokens : [...(game.user?.targets ?? [])]).filter(token => token?.actor);
    const pickState = { actor: source?.actor ?? null, data: { title: localize('LA.tokenHud.label.applyStatus') } };
    const ownsSession = !preview && !isTargetSessionActive();
    let targets = currentTargets();
    let card = null;
    let panel = null;
    let senderMark = null;

    const sync = () =>
    {
        if (!card || !panel)
            return;
        targets = currentTargets();
        card.setMessage(describe(targets));
        card.refresh();
        panel.retarget(targets);
    };

    const hookId = preview ? null : Hooks.on('targetToken', (user) =>
    {
        if (user?.id === game.userId)
            sync();
    });

    const guardEscape = (event) =>
    {
        if (event.key !== 'Escape' || !card || !pickerActive())
            return;
        card.busy = true;
        setTimeout(() => (card.busy = false));
    };

    const applyOnEnter = (event) =>
    {
        if (event.key !== 'Enter' || !card || card.busy || ['INPUT', 'SELECT', 'TEXTAREA'].includes(event.target?.tagName))
            return;
        event.preventDefault();
        card.element.find('[data-action="confirm"]').trigger('click');
    };

    document.addEventListener('keydown', guardEscape, true);
    document.addEventListener('keydown', applyOnEnter);

    try
    {
        await startPickCard({
            title: localize('LA.tokenHud.label.applyStatus'),
            icon: STATUS_ICON,
            origin: source?.name ?? '',
            urgent: true,
            description: describe(targets),
            confirmText: localizeFormat('LA.applyStatus.apply', { count: 0 }),
            confirmIcon: 'fas fa-check',
            cancelText: localize('LA.common.cancel'),
            cancelIcon: 'fas fa-times',
            onConfirm: (readyCard) => readyCard.run(async () =>
            {
                await panel?.commitPending();
                readyCard.finish(true);
            }),
            helpTour: preview ? null : { id: 'cards-tour', step: 'apply-status' },
            getHead: () => targetChips(targets, !preview),
            onHeadClick: (element) =>
            {
                if (element.dataset.head === 'target')
                    canvas.tokens.get(element.dataset.key)?.setTarget(false, { releaseOthers: false });
            },
            getRows: () => [],
            onPick: noop,
            onReady: (readyCard) =>
            {
                card = readyCard;
                const host = document.createElement('div');
                host.className = 'la-apply-status-host';
                card.element.find('[data-role="pick-list"]').after(host);

                if (source)
                {
                    card.element.on('mouseenter', '[data-role="pick-head"] [data-key]', function ()
                    {
                        hoverSightlines(source, canvas.tokens.get(this.dataset.key));
                    });
                    card.element.on('mouseleave', '[data-role="pick-head"] [data-key]', () => clearHoverSightlines());
                }

                if (ownsSession || preview)
                {
                    const section = $(htmlToElement(targetingSectionHtml())).addClass('la-targeting-section');
                    card.element.find('[data-role="pick-head"]').before(section);

                    if (ownsSession)
                    {
                        beginTargetSession(null, source);
                        senderMark = source ? createTokenMark(source) : null;
                    }

                    buildTargetingUI(pickState, card.element, section.find('.accdiff-ranges'), { autoStart: preview ? 'never' : 'ifEmpty', pulseOwner: PICK_PULSE_OWNER });
                }

                panel = new StatusPanel({
                    token: targets[0] ?? null,
                    actor: targets[0]?.actor ?? null,
                    tokens: targets,
                    el: null,
                    host: $(host),
                    source,
                    marks: !preview,
                    incDepth: noop,
                    decDepth: noop,
                    onPendingChange: (count) => card.setConfirm(localizeFormat('LA.applyStatus.apply', { count })),
                });
                panel.retarget(targets);
                preview?.onReady?.(card);
            },
        });
    }
    finally
    {
        document.removeEventListener('keydown', guardEscape, true);
        document.removeEventListener('keydown', applyOnEnter);
        if (hookId !== null)
            Hooks.off('targetToken', hookId);
        clearHoverSightlines();
        panel?.close();

        if (ownsSession || preview)
        {
            pickState.__laHudClosed = true;
            senderMark?.destroy();
            if (isSingleTargetPickerActive())
                cancelSingleTargetPicker();
            if (isAreaPickerActive())
                cancelAreaPicker();
            rangePulse.clear(PICK_PULSE_OWNER);
            clearAllAttackShapes();
        }

        if (ownsSession && game.user.targets?.size)
            /** @type {any} */ (canvas.tokens).setTargets([]);
    }
}
