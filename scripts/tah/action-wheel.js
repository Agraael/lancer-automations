import { openRadialWheel, closeRadialWheel, isRadialWheelOpen, refreshRadialWheel } from '../tools/radial-wheel.js';
import { getModuleSetting } from '../tools/settings-utils.js';
import { hud } from './index.js';
import { laHudRenderIcon, laHudStripeStyle } from './item-helpers.js';
import { onHudRowHover, deactivateRangePreview } from './hover.js';
import { playUiSound } from './sound.js';
import { lastCursor } from './cursor-menu.js';
import { WHEEL_COUNT } from './favorites.js';

import { MODULE_ID } from '../tools/constants.js';

import { localize } from '../tools/string-utils.js';
let _openToken = null;
let _refreshTimer = null;
let _page = 1;
let _pageCount = 1;

function plainTitle(label)
{
    return String(label ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

// Opens the TAH favorites column and fires the real row's right-click, popup anchored there.
function openFavoriteDetails(favorite, favoriteIndex)
{
    if (!hud.openFavoritesColumn())
        return;

    const scrollWrap = document.querySelector('.la-hud-search-scroll');

    let rowEl = favorite.favKey
        ? scrollWrap?.querySelector(`[data-la-fav-key="${CSS.escape(favorite.favKey)}"]`)
        : null;

    if (!rowEl)
        rowEl = scrollWrap?.querySelectorAll('.la-hud-row')?.[favoriteIndex] ?? null;
    if (!rowEl)
        return;
    rowEl.scrollIntoView({ block: 'nearest' });
    hud._setActive($(scrollWrap), $(rowEl));
    $(scrollWrap).one('mouseenter', () => hud._setActive($(scrollWrap), $()));
    document.querySelectorAll('.la-hud-popup').forEach(node => node.remove());
    if (favorite.onRightClick)
        $(rowEl).trigger('contextmenu');
}

// Macro rows carry no icon field: theirs is markup inside the label.
function labelIconEl(label)
{
    if (typeof label !== 'string' || !label.includes('<'))
        return null;

    const holder = document.createElement('div');
    holder.innerHTML = label;
    return holder.querySelector('img, i');
}

function buildWheelItem(favorite, favoriteIndex, token)
{
    return {
        key: favorite.favKey ?? String(favoriteIndex),
        title: plainTitle(favorite.text ?? favorite.label),
        current: false,
        buildContent: (buttonEl) =>
        {
            buttonEl.classList.add('lancer-aw-btn');
            const embedded = !favorite.icon ? labelIconEl(favorite.labelHtml) : null;

            if (embedded)
            {
                embedded.style.cssText = 'width:24px;height:24px;font-size:24px;margin:0;';
                buttonEl.replaceChildren(embedded);
                return;
            }

            buttonEl.innerHTML = laHudRenderIcon(favorite.icon ?? 'fas fa-circle-dot', 24);
        },
        styleButton: (buttonEl) =>
        {
            const stripe = laHudStripeStyle(favorite);
            if (!stripe)
                return;

            const palette = { ...stripe, ...(stripe.onDark ?? {}) };
            buttonEl.classList.add('striped');
            buttonEl.classList.toggle('spent', !!stripe.light);
            buttonEl.style.setProperty('--aw-bg', palette.bg);
            buttonEl.style.setProperty('--aw-hover-bg', palette.hoverBg);
            buttonEl.style.setProperty('--aw-border', palette.border);
            buttonEl.style.setProperty('--aw-color', palette.color);
            buttonEl.style.setProperty('--aw-hover-color', palette.hoverColor);
        },
        onHoverChange: (isEntering) =>
        {
            if (!favorite.hoverData)
                return;
            onHudRowHover({ ...favorite.hoverData, token, isEntering, isLeaving: !isEntering });
        },
        onSelect: () => hud.runItem(favorite),
        onRightClick: () => openFavoriteDetails(favorite, favoriteIndex)
    };
}

function wheelItems(page, token)
{
    return (hud.getFavorites(page) ?? []).map((favorite, favoriteIndex) => buildWheelItem(favorite, favoriteIndex, token));
}

function switchPage(page, token)
{
    let items = wheelItems(page, token);

    for (let step = 1; !items.length && step < _pageCount; step++)
    {
        page = page % _pageCount + 1;
        items = wheelItems(page, token);
    }

    if (!items.length || page === _page)
        return;
    _page = page;
    playUiSound('toggle');
    refreshRadialWheel(items, { page });
}

export async function toggleActionWheel()
{
    if (isRadialWheelOpen())
    {
        closeRadialWheel(); return;
    }

    if (!getModuleSetting('tahEnabled'))
    {
        ui.notifications.info(localize('LA.notify.enableTheTokenActionHudToUse'));
        return;
    }

    const token = canvas.tokens?.controlled?.[0] ?? null;
    // No selection: the narrative HUD's favorites, centered on the cursor.
    if (!token && !getModuleSetting('tah.narrativeMode'))
        return;
    if (token)
    {
        const owned = canvas.tokens.controlled.filter(controlledToken => controlledToken.actor?.isOwner);
        if (!hud.getFavorites() || hud._token !== token || hud._tokens.length !== owned.length)
            await hud.bind(owned);
    }
    else if (!hud.getFavorites())
        await hud.bindNarrative();

    const filledPages = [];

    for (let wheel = 1; wheel <= WHEEL_COUNT; wheel++)
    {
        if ((hud.getFavorites(wheel) ?? []).length)
            filledPages.push(wheel);
    }

    if (!filledPages.length)
    {
        ui.notifications.info(localize('LA.notify.noFavoriteActionsYetMarkActionsWith'));
        return;
    }

    _pageCount = filledPages.at(-1);
    _page = filledPages[0];
    _openToken = token;
    openRadialWheel({
        token: null,
        anchor: lastCursor(),
        rootClass: 'lancer-action-wheel',
        showLabel: true,
        pageCount: _pageCount,
        page: _page,
        onPageChange: (nextPage) => switchPage(nextPage, token),
        onClose: () =>
        {
            _openToken = null;
            if (token)
                deactivateRangePreview(token);
        },
        items: wheelItems(_page, token)
    });
}

// Item or actor changed while the wheel is open: rebuild it with fresh statuses.
function scheduleWheelRefresh(changedDoc)
{
    const token = _openToken;
    if (!token)
        return;

    const actor = changedDoc?.documentName === 'Item' ? changedDoc.parent : changedDoc;
    if (!actor || actor !== token.actor)
        return;
    clearTimeout(_refreshTimer);
    _refreshTimer = setTimeout(() =>
    {
        if (!_openToken)
            return;
        refreshRadialWheel(wheelItems(_page, _openToken));
    }, 100);
}

Hooks.on('updateItem', (item) => scheduleWheelRefresh(item));
Hooks.on('createItem', (item) => scheduleWheelRefresh(item));
Hooks.on('deleteItem', (item) => scheduleWheelRefresh(item));
Hooks.on('updateActor', (actor) => scheduleWheelRefresh(actor));
Hooks.on('deleteToken', (tokenDoc) =>
{
    if (_openToken && tokenDoc.id === _openToken.id)
        closeRadialWheel();
});

Hooks.once('init', () =>
{
    game.keybindings.register(MODULE_ID, 'actionWheel', {
        name: 'LA.keybindings.actionWheel.name',
        hint: 'LA.keybindings.actionWheel.hint',
        editable: [{ key: 'KeyF' }],
        onDown: () =>
        {
            if (/** @type {any} */ (canvas.tokens)?._draggedToken)
                return false;
            if (!canvas.tokens?.controlled?.length && !getModuleSetting('tah.narrativeMode'))
                return false;
            toggleActionWheel();
            return true;
        },
        repeat: false,
        precedence: CONST.KEYBINDING_PRECEDENCE.PRIORITY
    });
});
