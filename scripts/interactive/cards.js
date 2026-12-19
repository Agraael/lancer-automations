/* global canvas, PIXI, game, ui, $, Hooks */

import { firstKeyFor } from "./keybindings.js";
import { isWhiteIcon } from "../tah/item-helpers.js";
import { createTokenMark } from "./target-shapes.js";
import { startReactionCue } from "./reaction-cue.js";
import { TG } from "./canvas-palette.js";
import { focusTokens } from "../tools/auto-focus.js";

import { localize, signedNumber } from '../tools/string-utils.js';
import { htmlToElement } from '../tools/dom-utils.js';
import { renderLATemplateSync } from '../tools/template-utils.js';
import { getFlowChain, getFlowBodyDepth, setStackWaiting } from './stack-indicator.js';
// Info Card Helpers (internal)

export function isWhiteSvgIcon(iconPath)
{
    return isWhiteIcon(iconPath);
}

const _ELEV_KEY_LABELS = { KeyQ: 'Q', KeyE: 'E', KeyA: 'A', KeyD: 'D', KeyW: 'W', KeyS: 'S' };

function _elevationKeyLabels()
{
    const labelOf = (keyCode) => _ELEV_KEY_LABELS[keyCode] ?? (keyCode ? keyCode.replace(/^Key/, '') : '');
    return {
        up: labelOf(firstKeyFor('elevationUp')),
        down: labelOf(firstKeyFor('elevationDown')),
        tiltUp: labelOf(firstKeyFor('lineTiltUp')),
        tiltDown: labelOf(firstKeyFor('lineTiltDown')),
        sideView: labelOf(firstKeyFor('toggleSideView')),
        reset: labelOf(firstKeyFor('resetShape')),
    };
}

function _shapeToggleText()
{
    const toggle = (key) => ({ label: localize(`LA.measure.toggle.${key}`), hint: localize(`LA.measure.toggle.${key}Hint`) });
    return { elevation: toggle('elevation'), terrain: toggle('terrain'), spread: toggle('spread') };
}

function _shapeKeyHints(pattern, shapeEngine)
{
    const keys = _elevationKeyLabels();
    const aimed = shapeEngine && (pattern === 'cone' || pattern === 'line');
    const shifts = !shapeEngine || pattern !== 'burst';

    return [
        shifts && `${keys.down}/${keys.up}: shift elevation`,
        aimed && 'Drag: aim',
        aimed && `${keys.tiltDown}/${keys.tiltUp}: ${pattern === 'cone' ? 'down/up' : 'tilt'}`,
        shapeEngine && shifts && `${keys.reset}: reset`,
        shapeEngine && `${keys.sideView}: side view`,
    ].filter(Boolean);
}

export const _cardDefaults = {
    chooseToken: { title: 'LA.card.selectTargets', icon: "fas fa-crosshairs" },
    knockBack:   { title: 'LA.card.knockback',       icon: "fas fa-arrow-right" },
    placeToken:  { title: 'LA.card.placeToken',     icon: "fas fa-user-plus" },
    placeZone:   { title: 'LA.card.placeZone',      icon: "fas fa-bullseye" },
    choiceCard:  { title: 'LA.card.choice',          icon: "fas fa-list" },
    pickCard:    { title: 'LA.card.choice',          icon: "fas fa-list" },
    deploymentCard: { title: 'LA.card.deploy',      icon: "cci cci-deployable" },
    voteCard:    { title: 'LA.card.vote',            icon: "fas fa-poll" },
    haseContest: { title: 'LA.card.haseContest',    icon: "fas fa-dice-d20" },
    forceCheck:  { title: 'LA.card.forceCheck',     icon: "mdi mdi-alert-circle-check-outline" },
    checkAsk:    { title: 'LA.card.checkAsk',       icon: "fas fa-dice-d20" },
    rollCard:    { title: 'LA.card.roll',            icon: "fas fa-dice-d20" },
    teleport:    { title: 'LA.card.move',            icon: "fas fa-arrows-alt" }
};

const LIST_CARD_TYPES = new Set(['knockBack', 'choiceCard', 'pickCard', 'deploymentCard', 'voteCard', 'teleport']);

// Card queue: serialise all interactive cards so they never overwrite each other
const INTER_CARD_DELAY_MS = 400;
let _cardQueue = Promise.resolve();
let _promptQueue = Promise.resolve();
let _cardQueueTitles = [];

// Card visual stack: sub-cards push on top, parent cards re-appear when child pops
let _cardCallbackDepth = 0;  // >0 → inside a card callback, new cards push on stack
let _cardVisualStack = [];   // jQuery elements - topmost is visible

// _queueCard calls inside fn push onto the visual stack instead of waiting behind the serial queue.
export async function _runCardCallback(fn)
{
    _cardCallbackDepth++;

    try
    {
        return await fn();
    }
    finally
    {
        _cardCallbackDepth--;
    }
}

let _hudZoneWatcher = null;

function _moveCardsIntoHudZone()
{
    const realHud = document.getElementById('hudzone');
    if (!realHud)
        return;

    _hudZoneWatcher?.disconnect();
    _hudZoneWatcher = null;
    document.querySelectorAll('#la-hudzone > .la-info-card').forEach(card => realHud.appendChild(card));
    _updatePendingBadge();
}

function _watchForHudZone()
{
    if (_hudZoneWatcher)
        return;

    _hudZoneWatcher = new MutationObserver(_moveCardsIntoHudZone);
    _hudZoneWatcher.observe(document.body, { childList: true });
}

const _isPromptCard = cardEl => !!cardEl?.[0]?._laPrompt;
const _topOfKind = prompt => _cardVisualStack.findLast(cardEl => _isPromptCard(cardEl) === prompt);
const _claimedEscapes = new WeakSet();

export function claimCardEscape(event, cardEl)
{
    if (event.key !== 'Escape' || _claimedEscapes.has(event) || !cardEl?.[0] || _cardVisualStack.at(-1)?.[0] !== cardEl[0])
        return false;
    _claimedEscapes.add(event);
    return true;
}

export function _updatePendingBadge()
{
    const waiting = _cardQueueTitles.filter(entry => !entry.active);
    setStackWaiting('flowCards', waiting.filter(entry => entry.afterFlows).map(entry => entry.title || 'Card'), false);
    setStackWaiting('cards', waiting.filter(entry => !entry.afterFlows).map(entry => entry.title || 'Card'));
}

export function _queueCardUrgent(fn, title = '')
{
    return _queueCard(fn, title, { urgent: true });
}

export function _queueCard(fn, title = '', { urgent = false, afterFlows = false } = {})
{
    // In-scope or urgent (reactive): push on visual stack, bypass serial queue
    if (urgent || _cardCallbackDepth > 0)
    {
        _topOfKind(afterFlows)?.hide();
        const promise = fn();
        _updatePendingBadge();
        return promise;
    }

    // Out-of-scope: normal queue behaviour
    const entry = { title, afterFlows, active: false };
    const wasIdle = !_cardQueueTitles.some(other => other.afterFlows === afterFlows);
    _cardQueueTitles.push(entry);
    _updatePendingBadge(); // badge on currently visible card, if any

    const flowLine = getFlowBodyDepth() > 0 ? null : getFlowChain();
    const next = (afterFlows ? Promise.all([_promptQueue, flowLine]) : _cardQueue).then(async () =>
    {
        if (!wasIdle)
            await new Promise((resolve) => setTimeout(resolve, INTER_CARD_DELAY_MS));
        while (_topOfKind(afterFlows))
            await _topOfKind(afterFlows)[0]._laClose;
        entry.active = true;
        const promise = fn(); // card DOM created synchronously here
        _updatePendingBadge(); // badge on newly shown card
        return promise;
    });

    const _onCardDone = () =>
    {
        _cardQueueTitles.splice(_cardQueueTitles.indexOf(entry), 1);
        _updatePendingBadge();
    };

    if (afterFlows)
        _promptQueue = next.then(_onCardDone, _onCardDone);
    else
        _cardQueue = next.then(_onCardDone, _onCardDone);
    return next;
}

export function _createInfoCard(type, opts)
{
    const defaults = _cardDefaults[type] || { title: 'LA.card.info', icon: 'fas fa-info' };

    const {
        title = localize(defaults.title),
        icon = defaults.icon,
        headerClass = "",
        description = "",
        origin = "",
        range = null,
        areaRange = null,
        pattern = "",
        count = 1,
        zoneType = "",
        zoneSize = 1,
        onConfirm = () =>
        {},
        onCancel = () =>
        {},
        relatedToken = null,
        originToken = null
    } = opts;

    // Remove orphaned info cards (not on the visual stack)
    document.querySelectorAll('.la-info-card').forEach(card =>
    {
        if (!_cardVisualStack.some(el => el[0] === card))
            card.remove();
    });

    let infoItems = null;

    if (type !== "choiceCard" && type !== "pickCard" && type !== "deploymentCard" && type !== "voteCard" && type !== "haseContest" && type !== "forceCheck" && type !== "checkAsk" && type !== "rollCard")
    {
        infoItems = [];
        const isAoePattern = pattern === 'blast' || pattern === 'burst' || pattern === 'cone' || pattern === 'line';
        const shownRange = range !== null ? range : (isAoePattern ? areaRange : null);

        if (shownRange !== null && shownRange !== undefined)
            infoItems.push({ label: 'Range', value: shownRange });
        if (type !== "teleport")
            infoItems.push({ label: 'Count', value: count === -1 ? '&infin;' : count });

        if (type === "placeZone")
        {
            if (zoneType)
                infoItems.push({ label: 'Type', value: zoneType });
            infoItems.push({ label: 'Size', value: zoneSize });
        }
    }

    const losOn = opts.losOn !== false;
    let dynamicHtml = "";

    if (type === "chooseToken")
    {
        const isAreaPattern = opts.pattern === 'blast' || opts.pattern === 'burst' || opts.pattern === 'cone' || opts.pattern === 'line';
        const showAutoElev = opts.pattern === 'blast' || opts.pattern === 'cone' || opts.pattern === 'line'; // burst pins elevation to its host token

        dynamicHtml = renderLATemplateSync('cards/choose-token.html', {
            hasSelection: !!opts.hasSelection,
            isArea: isAreaPattern,
            showAutoElev,
            showLosToggle: !!opts.showLosToggle,
            losOn,
            toggles: _shapeToggleText(),
            keyHints: isAreaPattern ? _shapeKeyHints(opts.pattern, true) : [],
        });
    }
    else if (LIST_CARD_TYPES.has(type))
    {
        dynamicHtml = renderLATemplateSync('cards/lists.html', {
            [type]: true,
            disabled: !!opts.disabled,
            modeLabel: opts.mode === "and" ? "Complete All" : "Choose One",
            hint: opts.hint,
            foot: opts.foot,
            isMulti: !!opts.isMulti,
        });
    }
    else if (type === "placeToken")
    {
        dynamicHtml = renderLATemplateSync('cards/place-token.html', {
            isMultiActor: !!opts.isMultiActor,
            showLosToggle: !!opts.showLosToggle,
            losOn,
            keys: _elevationKeyLabels(),
            range: opts.range ?? '',
            count: opts.count === -1 ? '' : (opts.count ?? ''),
        });
    }
    else if (type === "haseContest")
        dynamicHtml = renderLATemplateSync('cards/hase-contest.html');
    else if (type === "rollCard")
        dynamicHtml = renderLATemplateSync('cards/roll.html', { formula: opts.rollFormula ?? '1d20', readonly: opts.allowEdit === false });
    else if (type === "forceCheck")
        dynamicHtml = renderLATemplateSync('cards/force-check.html');
    else if (type === "checkAsk")
        dynamicHtml = renderLATemplateSync('cards/check-ask.html');
    else
    {
        dynamicHtml = renderLATemplateSync('cards/zone.html', {
            controls: type === "placeZone",
            elevationAware: opts.elevationAware !== false,
            autoElevation: opts.autoElevation !== false,
            showLosToggle: !!opts.showLosToggle,
            losOn,
            toggles: _shapeToggleText(),
            keyHints: type === "placeZone" ? _shapeKeyHints(String(opts.zoneType ?? '').toLowerCase(), !!opts.shapeEngine) : [],
        });
    }

    const showConfirm = type === "pickCard"
        ? !!opts.confirmText
        : type !== "choiceCard" && type !== "voteCard" && type !== "haseContest" && type !== "forceCheck" && type !== "checkAsk" && type !== "rollCard";
    const showConfirmVote = type === "voteCard" && opts.isCreator;
    const cueCard = !!originToken;

    const tokens = originToken || relatedToken
        ? {
            origin: !!originToken,
            originSrc: originToken ? (originToken.document?.texture?.src ?? originToken.texture?.src ?? '') : '',
            arrow: !!(originToken && relatedToken),
            related: !!relatedToken,
            relatedSrc: relatedToken ? (relatedToken.document?.texture?.src ?? relatedToken.texture?.src ?? '') : '',
        }
        : null;

    const html = renderLATemplateSync('cards/info-card.html', {
        type,
        headerClass,
        icon,
        iconImage: /[./]/.test(icon),
        iconInvert: !!opts.iconInvert,
        title,
        origin,
        helpTour: !!opts.helpTour,
        helpLabel: localize('LA.configUi.startTour'),
        tokens,
        infoItems,
        description,
        dynamic: dynamicHtml,
        showConfirm,
        showConfirmVote,
        confirmIcon: opts.confirmIcon ?? 'fas fa-check',
        confirmText: opts.confirmText || 'Confirm',
        cancelIcon: opts.cancelIcon ?? 'fas fa-times',
        cancelText: opts.cancelText || 'Cancel',
    });

    // v13: #hudzone is created lazily (only with a Lancer HUD shown); fall back to #la-hudzone so cards always have a container.
    let container = $(document.querySelector('#hudzone'));

    if (!container.length)
    {
        let laHud = $(document.querySelector('#la-hudzone'));

        if (!laHud.length)
        {
            laHud = $(htmlToElement('<div id="la-hudzone" class="lancer-hud-zone" style="position:fixed;bottom:0;right:var(--sidebar-width,38px);z-index:70;display:flex;flex-direction:column-reverse;align-items:flex-end;pointer-events:none;"></div>'));
            laHud.appendTo(document.body);
        }

        container = laHud;
    }

    container.append(html);
    const cardEl = $(/** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('.la-info-card'))).last();

    // Re-parent the card into Lancer's real #hudzone if it appears later (DAMAGE ROLL / ATTACK HUD opens).
    if (cardEl[0].parentElement?.id !== 'hudzone')
        _watchForHudZone();

    cardEl.find('[data-role="card-help"]').on('click', () => import('../setup/tour.js').then(({ startTourAt }) => startTourAt(opts.helpTour.id, opts.helpTour.step)));
    cardEl.find('[data-action="confirm"]').on('click', () => onConfirm());
    cardEl.find('[data-action="confirm-vote"]').on('click', () => opts.onConfirmVote?.());
    cardEl.find('[data-action="cancel"]').on('click', () => onCancel());

    const setInfoValue = (label, value) =>
    {
        const row = cardEl.find('.la-info-row');
        const item = row.find(`[data-info="${label}"]`);

        if (value === null)
            return item.remove();

        const content = `<b>${label}:</b> ${value}`;

        if (item.length)
            return item.html(content);
        return row.prepend(`<span class="la-card-info-item" data-info="${label}">${content}</span>`);
    };

    cardEl.find('[data-role="placetoken-range"]').on('change', (ev) =>
    {
        const raw = String($(ev.currentTarget).val() ?? '').trim();
        setInfoValue('Range', raw === '' ? null : Number(raw));
        opts.onRangeChange?.(raw === '' ? null : Number(raw));
    });
    cardEl.find('[data-role="placetoken-count"]').on('change', (ev) =>
    {
        const raw = String($(ev.currentTarget).val() ?? '').trim();
        setInfoValue('Count', raw === '' ? '&infin;' : Number(raw));
        opts.onCountChange?.(raw === '' ? -1 : Number(raw));
    });
    cardEl.find('[data-role="placetoken-los"]').on('change', function ()
    {
        opts.onToggleLos?.(/** @type {HTMLInputElement} */ (this).checked);
    });

    if (originToken)
    {
        cardEl.find('[data-role="origin-token"]').on('click', () =>
        {
            canvas.animatePan(originToken.center);
        });
    }

    if (relatedToken)
    {
        cardEl.find('[data-role="related-token"]').on('click', () =>
        {
            canvas.animatePan(relatedToken.center);
        });
    }

    // v13: #hudzone handles anchoring and child stacking; no JS positioning needed.

    cardEl.css({ transform: 'translateY(30px)', opacity: 0 });
    cardEl.animate(
        { opacity: 1 },
        200,
        function ()
        {
            $(this).css('transform', 'translateY(0)');
        }
    );
    setTimeout(() => cardEl.css('transform', 'translateY(0)'), 10);

    const cardNode = /** @type {any} */ (cardEl[0]);
    cardNode._laClose = new Promise((resolve) => { cardNode._laCloseResolve = resolve; });
    cardNode._laCardTitle = title;
    cardNode._laPrompt = type === 'pickCard';
    if (cueCard)
        cardNode._laReactionCue = startReactionCue(originToken, relatedToken);
    else if (relatedToken)
        cardNode._laRelatedMark = createTokenMark(relatedToken, TG.inRange);
    _cardVisualStack.push(cardEl);
    focusTokens('cards', [originToken, relatedToken], { avoidRect: cardEl[0].getBoundingClientRect() });
    return cardEl;
}

export function _updateInfoCard(cardEl, type, cardState)
{
    if (!cardEl || cardEl.length === 0)
        return;

    if (type === "chooseToken")
    {
        // Placed Areas section (blast mode only)
        if (cardState.pattern === 'blast' || cardState.pattern === 'burst' || cardState.pattern === 'cone' || cardState.pattern === 'line')
        {
            const modesEl = cardEl.find('[data-role="area-modes"]');

            if (modesEl.length)
            {
                const elevAware = !!cardState.elevationAware;
                const autoElev = !!cardState.autoElevation;
                const $elevAware = modesEl.find('[data-role="elevation-aware-toggle"]');
                const $autoElev = modesEl.find('[data-role="auto-elevation-toggle"]');
                $elevAware.prop('checked', elevAware);
                $autoElev.prop('checked', autoElev).prop('disabled', !elevAware);
                modesEl.find('[data-role="auto-elevation-wrap"]').css('opacity', elevAware ? 1 : 0.5);
                $elevAware.off('change').on('change', () => cardState.onToggleElevationAware?.());
                $autoElev.off('change').on('change', () => cardState.onToggleAutoElevation?.());
                const $prop = modesEl.find('[data-role="propagation-toggle"]');
                $prop.prop('checked', !!cardState.propagation).prop('disabled', !elevAware);
                modesEl.find('[data-role="propagation-wrap"]').css('opacity', elevAware ? 1 : 0.5);
                $prop.off('change').on('change', () => cardState.onTogglePropagation?.());
            }

            const areaEl = cardEl.find('[data-role="area-list"]');
            areaEl.empty();
            const placements = cardState.placements ?? [];

            if (placements.length === 0)
                areaEl.html('<div class="la-empty-state">No areas placed</div>');
            else
            {
                const aoeIconSrc = cardState.pattern === 'burst'
                    ? 'systems/lancer/assets/icons/aoe_burst.svg'
                    : cardState.pattern === 'cone' ? 'systems/lancer/assets/icons/aoe_cone.svg'
                        : cardState.pattern === 'line' ? 'systems/lancer/assets/icons/aoe_line.svg'
                            : 'systems/lancer/assets/icons/aoe_blast.svg';

                areaEl.append(renderLATemplateSync('cards/placed-areas.html', {
                    iconSrc: aoeIconSrc,
                    pattern: cardState.pattern,
                    elevationAware: !!cardState.elevationAware,
                    placements: placements.map(placement => ({
                        id: placement.id,
                        label: placement.label,
                        outOfRange: !!placement.centerOutOfRange,
                        elevation: placement.elevation,
                        offset: placement.elevationOffset ? signedNumber(placement.elevationOffset) : '',
                        count: placement.count,
                        single: placement.count === 1,
                        hasFiltered: !!placement.hasFiltered,
                        ignoreFilter: !!placement.ignoreFilter,
                        candidates: placement.candidates.map(candidate => ({
                            id: candidate.id,
                            img: candidate.img,
                            name: candidate.name,
                            dimmed: !candidate.eligible,
                            included: !!candidate.included,
                            filtered: !!candidate.filtered,
                        })),
                    })),
                }));

                areaEl.find('.la-placed-area').each(function ()
                {
                    const $area = $(this);
                    const areaId = Number($area.data('area-id'));
                    $area.find('.la-area-remove').on('click', (e) =>
                    {
                        e.stopPropagation();
                        cardState.onRemoveArea?.(areaId);
                    });
                    $area.find('[data-role="area-token-toggle"]').on('change', function (e)
                    {
                        e.stopPropagation();
                        const tokenId = $(this).closest('.la-area-token-row').data('token-id');
                        cardState.onToggleAreaToken?.(areaId, String(tokenId));
                    });
                    $area.find('[data-role="area-filter-toggle"]').on('change', (e) =>
                    {
                        e.stopPropagation();
                        cardState.onToggleAreaFilter?.(areaId);
                    });
                    $area.find('.la-area-token-row').each(function ()
                    {
                        const $row = $(this);
                        const tokenId = String($row.data('token-id') ?? '');
                        $row.on('mouseenter', () => cardState.onHoverToken?.(tokenId));
                        $row.on('mouseleave', () => cardState.onUnhoverToken?.());
                    });
                });
            }
        }

        const listEl = cardEl.find('[data-role="target-list"]');
        listEl.empty();

        if (cardState.selectedTokens.size === 0)
            listEl.html('<div class="la-empty-state">No targets selected</div>');
        else
        {
            for (const token of cardState.selectedTokens)
            {
                listEl.append(renderLATemplateSync('interactive/selected-target.html', {
                    tokenId: token.id,
                    src: token.document.texture.src,
                    name: token.name,
                    warnings: cardState.warnings?.[token.id] ?? [],
                }));
            }

            listEl.find('.la-selected-target').on('click', function ()
            {
                const tokenId = $(this).data('token-id');
                if (cardState.onDeselect)
                    cardState.onDeselect(tokenId);
            });
            listEl.find('.la-selected-target').each(function ()
            {
                const $row = $(this);
                const tokenId = String($row.data('token-id') ?? '');
                $row.on('mouseenter', () => cardState.onHoverToken?.(tokenId));
                $row.on('mouseleave', () => cardState.onUnhoverToken?.());
            });
        }
    }
    else if (type === "placeZone")
    {
        const placeBtn = cardEl.find('[data-role="place-more"]');

        if (placeBtn.length)
        {
            const canPlaceMore = cardState.canPlaceMore !== false;
            placeBtn.prop('disabled', !canPlaceMore).toggleClass('la-card-place-more--off', !canPlaceMore);
            placeBtn.off('click').on('click', () =>
            {
                if (cardState.canPlaceMore !== false)
                    cardState.onPlaceMore?.();
            });
        }

        const listEl = cardEl.find('[data-role="zone-list"]');
        listEl.empty();

        if (cardState.placedZones.length === 0)
            listEl.html('<div class="la-empty-state">No zones placed</div>');
        else
        {
            listEl.append(renderLATemplateSync('cards/zone-rows.html', { zones: cardState.placedZones.map((_zone, idx) => idx + 1) }));

            listEl.find('.la-selected-target-remove').on('click', function ()
            {
                const zoneIdx = $(this).closest('.la-selected-target').data('zone-index');
                if (cardState.onDeleteZone)
                    cardState.onDeleteZone(zoneIdx);
            });
        }
    }
    else if (type === "placeToken")
    {
        const autoElevEl = cardEl.find('[data-role="placetoken-auto-elev"]');
        autoElevEl.prop('checked', cardState.autoElevation !== false);
        autoElevEl.off('change').on('change', () => cardState.onToggleAutoElevation?.());

        if (cardState.isMultiActor && cardState.actorEntries)
        {
            const selectorEl = cardEl.find('[data-role="actor-selector"]');
            selectorEl.empty();
            selectorEl.append(renderLATemplateSync('cards/actor-entries.html', {
                entries: cardState.actorEntries.map((entry, idx) => ({
                    name: entry.name,
                    img: entry.texture || entry.actor?.img || '',
                    active: idx === cardState.activeActorIndex,
                })),
            }));
            selectorEl.find('.la-actor-entry').on('click', function ()
            {
                const idx = $(this).data('actor-index');
                if (cardState.onSelectActor)
                    cardState.onSelectActor(idx);
            });
        }

        const listEl = cardEl.find('[data-role="token-list"]');
        listEl.empty();

        if (cardState.placements.length === 0)
            listEl.html('<div class="la-empty-state">No tokens placed</div>');
        else
        {
            listEl.append(renderLATemplateSync('cards/placement-rows.html', {
                keys: _elevationKeyLabels(),
                placements: cardState.placements.map((placement, idx) =>
                {
                    const entry = cardState.actorEntries?.[placement.actorIndex ?? 0];
                    return {
                        img: entry?.texture || "",
                        name: entry?.name || `Token ${idx + 1}`,
                        number: idx + 1,
                        elevation: typeof placement.elevation === 'number' ? placement.elevation : 0,
                        warnings: cardState.warnings?.[idx] ?? [],
                    };
                }),
            }));

            listEl.find('.la-selected-target').on('click', function ()
            {
                const idx = $(this).data('placement-index');
                if (cardState.onDeletePlacement)
                    cardState.onDeletePlacement(idx);
            });
        }
    }
    else if (type === "knockBack")
    {
        const listEl = cardEl.find('[data-role="knockback-list"]');
        listEl.empty();

        listEl.append(renderLATemplateSync('cards/knockback-items.html', {
            tokens: cardState.tokens.map((token, idx) =>
            {
                const isMoved = cardState.moves.has(token.id);
                return {
                    statusClass: isMoved ? "la-kb-moved" : "la-kb-pending",
                    activeClass: idx === cardState.activeIndex ? "la-kb-active" : "",
                    moved: isMoved,
                    src: token.document.texture.src,
                    name: token.name,
                    immovable: !!token.actor?.statuses?.has?.('immovable'),
                };
            }),
        }));

        listEl.find('.la-knockback-item').on('click', function ()
        {
            const idx = $(this).data('token-index');
            if (cardState.onSelectToken)
                cardState.onSelectToken(idx);
        });
    }
    else if (type === "choiceCard")
    {
        const listEl = cardEl.find('[data-role="choice-list"]');
        listEl.empty();

        listEl.append(renderLATemplateSync('cards/choice-items.html', {
            choices: cardState.choices.map((choice, idx) =>
            {
                const isDone = !!cardState.chosenSet?.has(idx);
                const isImage = !!choice.icon && /[./]/.test(choice.icon);
                return {
                    done: isDone,
                    doneClass: isDone ? "la-choice-done" : "",
                    disabledClass: (cardState.disabled || choice.disabled) ? "la-choice-disabled" : "",
                    iconSrc: isImage ? choice.icon : '',
                    iconWhite: isImage && isWhiteSvgIcon(choice.icon),
                    iconClass: choice.icon && !isImage ? choice.icon : '',
                    title: choice.disabled && choice.disabledReason ? choice.disabledReason : '',
                    text: choice.text,
                };
            }),
        }));

        if (!cardState.disabled)
        {
            listEl.find('.la-choice-item:not(.la-choice-done):not(.la-choice-disabled)').on('click', function ()
            {
                const idx = $(this).data('choice-index');
                if (cardState.onChoose)
                    cardState.onChoose(idx);
            });
        }
    }
    else if (type === "deploymentCard")
    {
        const listEl = cardEl.find('[data-role="deployment-list"]');
        listEl.empty();

        if (!cardState.deployables || cardState.deployables.length === 0)
            listEl.html('<div class="la-empty-state">No deployables available</div>');
        else
        {
            listEl.append(renderLATemplateSync('cards/deployment-items.html', {
                deployables: cardState.deployables.map(deployable => ({
                    disabledClass: deployable.disabled ? "la-choice-done" : "",
                    img: deployable.img,
                    name: deployable.name,
                    fromCompendium: !!deployable.fromCompendium,
                    usesText: deployable.usesText,
                    chargesText: deployable.chargesText,
                })),
            }));

            listEl.find('.la-choice-item:not(.la-choice-done)').on('click', function ()
            {
                const idx = $(this).data('dep-index');
                if (cardState.onDeploy)
                    cardState.onDeploy(idx);
            });
        }
    }
    else if (type === "teleport")
    {
        const listEl = cardEl.find('[data-role="token-list"]');

        if (listEl.length && cardState.tokens)
        {
            listEl.empty();
            listEl.append(renderLATemplateSync('cards/teleport-rows.html', {
                tokens: cardState.tokens.map((token, idx) => ({ img: token.img, name: token.name, planned: !!token.planned, active: idx === cardState.activeIndex })),
            }));
            listEl.find('.la-selected-target').on('click', function ()
            {
                cardState.onSelectToken?.(Number($(this).data('token-index')));
            });
        }

        const destEl = cardEl.find('[data-role="dest-info"]');
        if (!destEl.length)
            return;

        if (!cardState.selectedPos)
        {
            destEl.html('<div class="la-empty-state">No destination selected</div>');
            return;
        }

        destEl.html(renderLATemplateSync('cards/teleport-dest.html', {
            name: cardState.tokenName ?? 'Token',
            hasElevation: typeof cardState.selectedPos.elevation === 'number',
            elevation: cardState.selectedPos.elevation,
        }));
    }
    else if (type === "voteCard")
    {
        const listEl = cardEl.find('[data-role="choice-list"]');
        const statusEl = cardEl.find('[data-role="vote-status"]');
        listEl.empty();

        const { choices = [], voteCounts = [], myVote = null, hidden = false, isCreator = false, disabled = false, responded = [], allVoters = [] } = cardState;

        // Creators and non-hidden voters see all counts; hidden voters see only their own.
        listEl.append(renderLATemplateSync('cards/vote-items.html', {
            locked: !!disabled,
            choices: choices.map((choice, idx) => ({
                icon: choice.icon,
                text: choice.text,
                mine: myVote === idx,
                showCount: isCreator || !hidden,
                count: voteCounts[idx] ?? 0,
            })),
        }));

        if (!cardState.disabled)
        {
            listEl.find('.la-choice-item').on('click', function ()
            {
                const idx = $(this).data('choice-index');
                if (cardState.onChoose)
                    cardState.onChoose(idx);
            });
        }

        const votedCount = responded.length;
        const totalCount = allVoters.length;
        statusEl.html(
            totalCount > 0
                ? `<i class="fas fa-users"></i> ${votedCount} / ${totalCount} voted`
                : ''
        );
    }
}

// Capture-phase Escape that cancels the card, unless an open picker owns the key.
export const rollHudOpen = () => !!document.querySelector('form[id^="accdiff"]');

export function bindCardEscape(onCancel, isPickerActive, getCardEl)
{
    const keyHandler = (event) =>
    {
        if (event.key !== 'Escape' || isPickerActive?.() || !claimCardEscape(event, getCardEl()))
            return;
        event.preventDefault();
        event.stopPropagation();
        onCancel();
    };

    document.addEventListener('keydown', keyHandler, true);
    return () => document.removeEventListener('keydown', keyHandler, true);
}

export function _removeInfoCard(cardEl)
{
    if (!cardEl || cardEl.length === 0)
        return;

    cardEl[0]._laRelatedMark?.destroy();
    cardEl[0]._laRelatedMark = null;
    cardEl[0]._laReactionCue?.end();
    cardEl[0]._laReactionCue = null;

    cardEl[0]._laClosing = true;
    const stackIdx = _cardVisualStack.findIndex((stackEl) => stackEl[0] === cardEl[0]);
    if (stackIdx >= 0)
        _cardVisualStack.splice(stackIdx, 1);
    cardEl[0]._laCloseResolve?.();

    // Reveal parent card immediately (appears behind the fade-out for a cross-fade)
    _topOfKind(_isPromptCard(cardEl))?.show();

    _updatePendingBadge();

    cardEl.css('transform', 'translateY(30px)');
    cardEl.animate(
        { opacity: 0 },
        200,
        function ()
        {
            $(this).remove();
        }
    );
}
