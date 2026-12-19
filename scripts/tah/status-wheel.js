import { openRadialWheel, closeRadialWheel, isRadialWheelOpen, refreshRadialWheel } from '../tools/radial-wheel.js';
import { getModuleSetting } from '../tools/settings-utils.js';
import { getLAFlag } from '../tools/flag-utils.js';
import { laHudRenderIcon } from './item-helpers.js';
import { applyEffectsToTokens, effectStack, roundBadgeColor, statusBadge, isUsageEffect, isCustomStatusEffect } from '../bonuses/flagged-effects.js';
import { remainingRounds } from '../bonuses/duration-clock.js';
import { removeGlobalBonus, removeConstantBonus, getBonusIcon, isBonusRemovalPending, getV3DefenseRows, setItemBonusOff, isItemBonusOff, linkedBonusOf, itemAttachmentOrigin } from '../bonuses/genericBonuses.js';
import { getBonusConditionLines, getBonusFrequencyLabel, hasLambdaGate } from '../bonuses/bonus-condition.js';
import { isPermanentEffect, confirmPermanentRemoval, setEffectStack, statusDurationFor, deleteStatusEffects } from './status-panel.js';
import { effectTooltipData, bonusText, bonusTooltipExtras, showStatusTooltip, moveStatusTooltip, remainingTurns, sourceName, statusConfigText } from '../bonuses/status-tooltip.js';
import { openApplyStatusCard } from '../interactive/apply-status-card.js';
import { lastCursor } from './cursor-menu.js';

import { MODULE_ID } from '../tools/constants.js';
import { localize } from '../tools/string-utils.js';
import { v3ConditionLabel } from '../tools/v3-condition.js';
const ICON_SIZE = 24;
// Matches Foundry's own tooltip dwell, the wheel is swept through so an instant tip would flicker.
const TIP_DELAY_MS = 500;

const ACTIVE_BG = '#b8d4f0';
const ACTIVE_BORDER = '#1a4a7a';
const PERM_BG = '#f0e0a0';
const PERM_BORDER = '#a07020';
const BONUS_BG = '#cbb6e8';
const BONUS_BORDER = '#4a2f7a';
const CONSTANT_BG = '#f2b47a';
const CONSTANT_BORDER = '#8a4310';
const DATA_BG = '#a8dcd1';
const DATA_BORDER = '#1d6b62';
const KIND_BORDER = { data: DATA_BORDER, constant: CONSTANT_BORDER, bonus: BONUS_BORDER };

let _openToken = null;
let _page = 1;
let _pageCount = 1;
let _refreshTimer = null;
let _tip = null;
let _tipTimer = null;

const getStack = effectStack;

function statusFavorites()
{
    return new Set(/** @type {any} */ (getModuleSetting('tah.statusFavorites')) ?? []);
}

function liveEffects(actor)
{
    return /** @type {any[]} */ ([...actor.effects]).filter(effect => !effect.disabled);
}

function effectsForStatus(actor, statusId)
{
    return liveEffects(actor).filter(effect => effect.statuses?.has(statusId));
}

function effectsForCustom(actor, name)
{
    return liveEffects(actor).filter(effect => isCustomStatusEffect(effect, name));
}

// Usage, as the purple token badge: stacks summed across the effects.
function totalStack(effects)
{
    return effects.reduce((sum, effect) => sum + getStack(effect), 0);
}

// Mirrors the gold token badge.
function leastTurns(effects)
{
    const values = effects.map(remainingTurns).filter(turns => turns > 0);
    return values.length ? Math.min(...values) : 0;
}

function leastRounds(effects)
{
    const values = effects.map(remainingRounds).filter(rounds => rounds > 0);
    return values.length ? Math.min(...values) : 0;
}

// Favorites, then permanents, then the rest. None of the three changes when a status is toggled,
// so slots hold still while the wheel is open.
function entryRank(entry)
{
    if (entry.favorite)
        return 0;
    return entry.permanent ? 1 : 2;
}

/**
 * Starred statuses show whether applied or not. Custom statuses and bonuses have no starred
 * list, so they only appear while applied.
 */
function collectEntries(actor, { bonuses = true } = {})
{
    const favorites = statusFavorites();
    const entries = [];

    for (const status of (/** @type {any} */ (CONFIG).statusEffects ?? []))
    {
        if (!status.id)
            continue;

        const effects = effectsForStatus(actor, status.id);
        if (!effects.length && !favorites.has(status.id))
            continue;
        entries.push({
            kind: 'status',
            key: `status:${status.id}`,
            status,
            name: localize(status.name ?? status.id),
            icon: status.icon ?? status.img ?? '',
            favorite: favorites.has(status.id),
            effects,
        });
    }

    const customs = new Map();

    for (const effect of liveEffects(actor))
    {
        if (!effect.getFlag?.('temporary-custom-statuses', 'isCustom'))
            continue;

        const name = effect.getFlag('temporary-custom-statuses', 'originalName') || effect.name;
        if (!isCustomStatusEffect(effect, name))
            continue;
        if (!customs.has(name))
            customs.set(name, { kind: 'custom', key: `custom:${name}`, name, icon: effect.img ?? '', effects: [] });
        customs.get(name).effects.push(effect);
    }

    entries.push(...customs.values());

    // Constant bonuses carry no token icon on purpose, so they stay off a ring that shows what is applied.
    // A global bonus whose linked effect already sits on the ring would show twice.
    const ringEffects = entries.flatMap(entry => entry.effects);

    for (const bonus of /** @type {any[]} */ (bonuses ? getLAFlag(actor,'global_bonuses') || [] : []))
    {
        if (isBonusRemovalPending(actor, bonus.id) || ringEffects.some(effect => getLAFlag(effect, 'linkedBonusId') === bonus.id))
            continue;
        entries.push({
            kind: 'bonus',
            key: `bonus:${bonus.id}`,
            name: bonus.name ?? 'Bonus',
            icon: bonus.icon || getBonusIcon(bonus),
            bonus,
            effects: [],
            off: isItemBonusOff(actor, bonus),
        });
    }

    for (const entry of entries)
    {
        entry.active = entry.kind === 'bonus' ? !entry.off : entry.effects.length > 0;
        entry.permanent = isPermanentEffect(entry.effects);
    }

    entries.sort((a, b) => (entryRank(a) - entryRank(b)) || a.name.localeCompare(b.name));
    return entries;
}

/** Second page: constant and data bonuses, which never carry a token icon or an effect. */
function constantEntries(actor)
{
    return /** @type {any[]} */ (getLAFlag(actor,'constant_bonuses') || [])
        .map((/** @type {any} */ bonus) => ({
            kind: 'constant',
            key: `constant:${bonus.id}`,
            name: bonus.name ?? 'Bonus',
            icon: bonus.icon || getBonusIcon(bonus),
            bonus,
            effects: [],
            active: !isItemBonusOff(actor, bonus),
            off: isItemBonusOff(actor, bonus),
            permanent: false,
        }))
        .sort((/** @type {any} */ a, /** @type {any} */ b) => a.name.localeCompare(b.name))
        .concat(getV3DefenseRows(actor)
            .map(({ bonus, off, inactive, replaced }) => ({
                kind: 'data',
                key: `data:${bonus.id}`,
                name: bonus.name ?? 'Bonus',
                icon: getBonusIcon(bonus),
                bonus,
                effects: [],
                active: !off && !inactive && !replaced,
                off,
                inactive,
                replaced,
                permanent: false,
            }))
            .sort((/** @type {any} */ a, /** @type {any} */ b) => a.name.localeCompare(b.name)));
}

function isBonusEntry(entry)
{
    return entry.kind === 'bonus' || entry.kind === 'constant' || entry.kind === 'data';
}

async function applyStatus(tokens, entry)
{
    const effectNames = entry.kind === 'custom' ? { name: entry.name, icon: entry.icon, isCustom: true } : entry.status.name;
    const controlled = canvas.tokens?.controlled ?? [];

    for (const token of tokens)
    {
        const source = controlled.includes(token) ? null : controlled[0] ?? null;
        await applyEffectsToTokens({ tokens: [token], effectNames, duration: statusDurationFor(token), source });
    }
}

// Acts on every effect carrying the status: the subtype manager stays a status panel affair.
async function clearStatus(tokens, entry)
{
    if (!await confirmPermanentRemoval(entry.name, entry.effects))
        return;

    for (const token of tokens)
    {
        const effects = entry.kind === 'custom'
            ? effectsForCustom(token.actor, entry.name)
            : effectsForStatus(token.actor, entry.status.id);

        if (effects.length)
            await deleteStatusEffects(token.actor, effects.map(effect => effect.id));
    }
}

// Unwinds the newest instance one use at a time, then the instance itself, whatever the count.
async function unwindStatus(tokens, entry)
{
    for (const token of tokens)
    {
        const effects = entry.kind === 'custom'
            ? effectsForCustom(token.actor, entry.name)
            : effectsForStatus(token.actor, entry.status.id);

        const last = effects.at(-1);
        if (!last)
            continue;

        const stack = getStack(last);

        if (stack > 1)
        {
            await setEffectStack(last, stack - 1);
            continue;
        }

        if (!await confirmPermanentRemoval(entry.name, [last]))
            continue;
        await deleteStatusEffects(token.actor, [last.id]);
    }
}

async function stepStack(entry, delta)
{
    const effect = entry.effects[0];
    await setEffectStack(effect, getStack(effect) + delta);
}

async function onLeftClick(tokens, entry)
{
    if (isBonusEntry(entry))
        return;

    if (!entry.effects.length)
    {
        await applyStatus(tokens, entry);
        return;
    }

    if (entry.effects.length === 1)
    {
        await stepStack(entry, 1);
        return;
    }

    await clearStatus(tokens, entry);
}

async function onRightClick(tokens, entry)
{
    if (isBonusEntry(entry))
    {
        if (entry.replaced)
            return;

        for (const token of tokens)
        {
            if (entry.kind === 'data' || entry.bonus?.sourceItemUuid)
                await setItemBonusOff(token.actor, entry.bonus.id, !entry.off);
            else if (entry.kind === 'constant')
                await removeConstantBonus(token.actor, entry.bonus.id);
            else
                await removeGlobalBonus(token.actor, entry.bonus.id);
        }

        return;
    }

    const itemBonuses = entry.effects.map(effect => ({ actor: effect.parent, bonus: linkedBonusOf(effect.parent, effect) }))
        .filter(linked => linked.bonus?.sourceItemUuid);

    if (itemBonuses.length && itemBonuses.length === entry.effects.length)
    {
        for (const linked of itemBonuses)
            await setItemBonusOff(linked.actor, linked.bonus.id, true);
        return;
    }

    if (!entry.effects.length)
    {
        await applyStatus(tokens, entry);
        return;
    }

    await unwindStatus(tokens, entry);
}

// laHudRenderIcon treats any non-svg path as a font class, and custom statuses can carry a png.
function iconHtml(icon)
{
    if (icon?.includes('/') && !icon.endsWith('.svg'))
        return `<img class="la-hud-icon" src="${icon}" style="width:${ICON_SIZE}px;height:${ICON_SIZE}px;">`;
    return laHudRenderIcon(icon || 'fas fa-circle-dot', ICON_SIZE);
}

function styleFor(entry)
{
    if (entry.kind === 'data')
        return entry.off || entry.inactive || entry.replaced ? null : { bg: DATA_BG, border: DATA_BORDER };
    if (entry.kind === 'constant')
        return entry.off ? null : { bg: CONSTANT_BG, border: CONSTANT_BORDER };
    if (entry.kind === 'bonus')
        return entry.off ? null : { bg: BONUS_BG, border: BONUS_BORDER };
    if (!entry.active)
        return null;
    return entry.permanent
        ? { bg: PERM_BG, border: PERM_BORDER }
        : { bg: ACTIVE_BG, border: ACTIVE_BORDER };
}

function hideTip()
{
    clearTimeout(_tipTimer);
    _tipTimer = null;
    _tip?.remove();
    _tip = null;
}

/** Same shape the canvas icon hover uses, so an effect reads the same in both places. */
function tooltipData(entry, actor)
{
    if (isBonusEntry(entry))
    {
        return {
            ...bonusTooltipExtras(actor, entry.bonus),
            name: entry.name,
            bonus: bonusText(entry.bonus, actor),
            source: sourceName(entry.bonus),
            origin: itemAttachmentOrigin(entry.bonus),
            off: !!entry.off,
            replaced: !!entry.replaced,
            condition: entry.bonus?.dataCondition ? `while ${v3ConditionLabel(entry.bonus.dataCondition)}` : '',
            conditionMet: !entry.inactive,
            frequency: getBonusFrequencyLabel(entry.bonus),
            conditional: hasLambdaGate(entry.bonus) ? getBonusConditionLines(entry.bonus) : []
        };
    }

    if (entry.effects.length)
        return effectTooltipData(actor, entry.effects[0]);
    // Starred but not applied: only the status config has anything to say.
    return { name: entry.name, description: statusConfigText(entry.status) };
}

function buildWheelItem(entry, tokens)
{
    const instances = entry.effects.length;
    const uses = totalStack(entry.effects);
    const turns = leastTurns(entry.effects);
    const rounds = turns > 0 ? 0 : leastRounds(entry.effects);
    return {
        key: entry.key,
        title: entry.name,
        current: false,
        keepOpen: true,
        customTooltip: true,
        buildContent: (el) =>
        {
            el.classList.add('lancer-sw-btn');
            el.innerHTML = iconHtml(entry.icon);

            if (turns > 0)
                el.insertAdjacentHTML('beforeend', `<span class="lancer-sw-turns">${turns}</span>`);
            else if (rounds > 0)
            {
                const color = roundBadgeColor();
                el.insertAdjacentHTML('beforeend', `<span class="lancer-sw-turns" style="color:${color}; border-color:color-mix(in srgb, ${color} 55%, #000);">${rounds}</span>`);
            }

            // the token badge's own rule and colours
            const badge = statusBadge({ instances, uses, usage: entry.effects.some(isUsageEffect) });

            if (badge)
            {
                el.insertAdjacentHTML('beforeend', `<span class="lancer-sw-stack" style="color:${badge.color}; border-color:color-mix(in srgb, ${badge.color} 55%, #000);">${badge.count}</span>`);
                if (badge.uses !== null)
                    el.insertAdjacentHTML('beforeend', `<span class="lancer-sw-uses" style="color:${badge.usesColor}; border-color:color-mix(in srgb, ${badge.usesColor} 55%, #000);">${badge.uses}</span>`);
            }

            el.onmouseenter = () =>
            {
                hideTip();
                _tipTimer = setTimeout(() =>
                {
                    _tipTimer = null;
                    _tip = showStatusTooltip(tooltipData(entry, tokens[0]?.actor));
                    const rect = el.getBoundingClientRect();
                    moveStatusTooltip(_tip, rect.right, rect.top, 8);
                }, TIP_DELAY_MS);
            };

            el.onmouseleave = () => hideTip();
        },
        styleButton: (el) =>
        {
            const dashed = !!entry.off || !!entry.replaced;
            const unmet = entry.kind === 'data' && !dashed && entry.inactive;
            el.style.borderStyle = dashed ? 'dashed' : '';
            el.style.borderColor = dashed || unmet ? (KIND_BORDER[entry.kind] ?? DATA_BORDER) : '';
            const style = styleFor(entry);
            if (!style)
                return;
            el.classList.add('applied');
            el.style.setProperty('--sw-bg', style.bg);
            el.style.setProperty('--sw-border', style.border);
        },
        onSelect: async () =>
        {
            await onLeftClick(tokens, entry);
            rebuild();
        },
        onRightClick: async () =>
        {
            await onRightClick(tokens, entry);
            rebuild();
        },
    };
}

function wheelItems(token, page = 1)
{
    const tokens = [token];
    const owned = !!token.actor.isOwner;

    if (page === 2 && !owned)
        return [];

    const entries = page === 2 ? constantEntries(token.actor) : collectEntries(token.actor, { bonuses: owned });
    const items = entries.map(entry => buildWheelItem(entry, tokens));

    if (page === 1)
        items.push(allStatusesItem(token));
    return items;
}

function allStatusesItem(token = null)
{
    return {
        key: 'all-statuses',
        title: localize('LA.applyStatus.allStatuses'),
        current: false,
        buildContent: (el) =>
        {
            el.classList.add('lancer-sw-btn', 'lancer-sw-btn--all');
            el.innerHTML = laHudRenderIcon('fas fa-plus', ICON_SIZE);
        },
        onSelect: () =>
        {
            if (token)
                token.setTarget(true, { releaseOthers: true });
            openApplyStatusCard({ source: canvas.tokens?.controlled?.[0] ?? null });
        },
    };
}

function switchPage(page, token)
{
    const items = wheelItems(token, page);
    if (!items.length)
        return;
    _page = page;
    refreshRadialWheel(items, { page });
}

function rebuild()
{
    if (!_openToken || !isRadialWheelOpen())
        return;

    const items = wheelItems(_openToken, _page);
    const other = wheelItems(_openToken, _page === 2 ? 1 : 2);

    if (!items.length && !other.length)
    {
        closeRadialWheel();
        return;
    }

    _pageCount = other.length ? 2 : 1;

    if (!items.length)
    {
        _page = _page === 2 ? 1 : 2;
        refreshRadialWheel(other, { page: _page, pageCount: _pageCount });
        return;
    }

    refreshRadialWheel(items, { page: _page, pageCount: _pageCount });
}

export function toggleStatusWheel()
{
    if (isRadialWheelOpen())
    {
        closeRadialWheel();
        return;
    }

    if (!getModuleSetting('tahEnabled'))
    {
        ui.notifications.info(localize('LA.notify.enableTahForStatusWheel'));
        return;
    }

    const token = canvas.tokens?.hover ?? canvas.tokens?.controlled?.[0] ?? null;

    if (!token?.actor)
    {
        _openToken = null;
        openRadialWheel({ anchor: lastCursor(), rootClass: 'lancer-status-wheel', showLabel: true, items: [allStatusesItem()], onClose: () => hideTip() });
        return;
    }

    const statusItems = wheelItems(token, 1);
    const constantItems = wheelItems(token, 2);

    if (!statusItems.length && !constantItems.length)
    {
        ui.notifications.info(localize('LA.notify.noActiveOrStarredStatusesStarSome'));
        return;
    }

    _pageCount = constantItems.length ? 2 : 1;
    _page = statusItems.length ? 1 : 2;
    _openToken = token;
    openRadialWheel({
        token: null,
        anchor: lastCursor(),
        rootClass: 'lancer-status-wheel',
        showLabel: true,
        pageCount: _pageCount,
        page: _page,
        onPageChange: (nextPage) => switchPage(nextPage, token),
        onClose: () =>
        {
            hideTip();
            _openToken = null;
        },
        items: _page === 2 ? constantItems : statusItems,
    });
}

function scheduleWheelRefresh(changedDoc)
{
    if (!_openToken)
        return;

    const actor = changedDoc?.documentName === 'ActiveEffect' ? changedDoc.parent : changedDoc;
    if (!actor || actor !== _openToken.actor)
        return;
    clearTimeout(_refreshTimer);
    _refreshTimer = setTimeout(() => rebuild(), 100);
}

Hooks.on('createActiveEffect', (effect) => scheduleWheelRefresh(effect));
Hooks.on('deleteActiveEffect', (effect) => scheduleWheelRefresh(effect));
Hooks.on('updateActiveEffect', (effect) => scheduleWheelRefresh(effect));
Hooks.on('updateActor', (actor) => scheduleWheelRefresh(actor));
Hooks.on('deleteToken', (tokenDoc) =>
{
    if (_openToken && tokenDoc.id === _openToken.id)
        closeRadialWheel();
});

Hooks.once('init', () =>
{
    game.keybindings.register(MODULE_ID, 'statusWheel', {
        name: 'LA.keybindings.statusWheel.name',
        hint: 'LA.keybindings.statusWheel.hint',
        editable: [{ key: 'KeyG' }],
        onDown: () =>
        {
            if (/** @type {any} */ (canvas.tokens)?._draggedToken)
                return false;
            toggleStatusWheel();
            return true;
        },
        repeat: false,
        precedence: CONST.KEYBINDING_PRECEDENCE.PRIORITY
    });
});
