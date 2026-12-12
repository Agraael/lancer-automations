/* global $ */

/**
 * Shared popup rendering helpers for lancer-automations choice dialogs.
 * Used by combat.js (choseMount, choseSystem, choseTrait, chooseInvade)
 * and structure.js (showSystemTraumaDialog).
 */

import { getActivationIcon } from '../tools/misc-tools.js';
import { getLAFlag, getLAFlags } from '../tools/flag-utils.js';
import { damageBonusScope, normalizeBonusShape, statBonusValueText, MOVEMENT_TRAITS } from '../bonuses/genericBonuses.js';
import { isWhiteIcon } from '../tah/item-helpers.js';
import { localize, escapeHtml, signedNumber } from '../tools/string-utils.js';
import { htmlToElement } from '../tools/dom-utils.js';
import { renderLATemplateSync } from '../tools/template-utils.js';
import { playUiSound } from '../tah/sound.js';

function activationChipContent(action)
{
    const oneIcon = (activation) =>
    {
        const icon = getActivationIcon({ activation, tech_attack: action.tech_attack });
        if (!icon)
            return '';
        if (icon.startsWith('mdi'))
            return `<i class="${icon} la-dp-act-icon"></i>`;
        return `<img class="la-dp-act-img${isWhiteIcon(icon) ? ' is-white' : ''}" src="${icon}">`;
    };

    return String(action.activation ?? '')
        .split('/')
        .map(part => part.trim())
        .filter(Boolean)
        .map(part => `${oneIcon(part)}${part}`)
        .join(' / ');
}

function activationChip(action)
{
    const content = activationChipContent(action);
    return content
        ? `<span class="la-dp-act-chip">${content}</span>`
        : '';
}

const RANGE_CCI = { range: 'cci-range', threat: 'cci-threat', thrown: 'cci-thrown', line: 'cci-line', cone: 'cci-cone', blast: 'cci-blast', burst: 'cci-burst' };

function rangeIcon(type)
{
    const cls = RANGE_CCI[String(type ?? '').toLowerCase()] ?? 'cci-range';
    return `<i class="cci ${cls} la-dp-stat-icon"></i>`;
}

function damageIcon(type)
{
    const key = String(type ?? '').toLowerCase();
    return `<i class="cci cci-${key} damage--${key} la-dp-stat-icon"></i>`;
}

// Layout utilities

/**
 * Returns a coloured section-label badge for detail popups.
 * @param {string} text
 * @param {string} bg  CSS colour
 * @returns {string}
 */
export function laPopupSectionLabel(text, bg)
{
    return `<span class="la-popup-section-label" style="background:${bg};">${text}</span>`;
}

/**
 * Binds the standard popup interactions: close button, mod-block toggle,
 * click-outside dismiss, and stopPropagation.
 * Called by both laPositionPopup (dialog context) and LancerHUD._showPopupAt (HUD context).
 * @param {JQuery} popup
 */
export function laBindPopupBehavior(popup)
{
    popup.find('.la-detail-close').on('click', () => popup.remove());
    popup.on('click', '.la-mod-block', function()
    {
        const body = $(this).find('.la-mod-body');
        const toggle = $(this).find('.la-mod-toggle');
        body.slideToggle(120);
        toggle.text(body.is(':visible') ? '▶' : '▼');
    });
    popup.on('click', e => e.stopPropagation());
    $(document).one('click', () => popup.remove());
}

/**
 * Appends a popup next to the parent dialog with a slide-from-left animation,
 * then binds close + outside-click dismiss. Follows its own size changes with a short slide.
 * @param {JQuery} popup
 * @param {JQuery} html  Dialog render-callback html element
 * @param {HTMLElement|JQuery|null} [anchor]  Row the popup lines up with, the dialog top otherwise
 */
export function laPositionPopup(popup, html, anchor = null)
{
    playUiSound('details');
    popup.appendTo(document.body);
    const dlg = html.closest('.app, .application, .la-info-card');
    const anchorTop = anchor ? $(anchor).offset()?.top : null;

    const place = () =>
    {
        const dlgOffset = dlg.offset() ?? { left: 100, top: 100 };
        const dlgWidth = dlg.outerWidth() ?? 480;
        const popupWidth = popup.outerWidth(), popupHeight = popup.outerHeight();
        const viewportWidth = window.innerWidth, viewportHeight = window.innerHeight;
        const leftOfDlg = dlgOffset.left - popupWidth - 8;
        const rightOfDlg = dlgOffset.left + dlgWidth + 8;
        const onLeft = (dlg.is('.la-info-card') && leftOfDlg >= 10) || rightOfDlg + popupWidth > viewportWidth - 10;

        let popupTop = anchorTop ?? dlgOffset.top;
        if (popupTop + popupHeight > viewportHeight - 10)
            popupTop = viewportHeight - popupHeight - 10;

        return { left: Math.max(10, onLeft ? leftOfDlg : rightOfDlg), top: Math.max(10, popupTop), onLeft };
    };

    const start = place();
    popup.css({ left: start.left + (start.onLeft ? 20 : -20), top: start.top, opacity: 0 });
    popup.animate({ left: start.left, opacity: 1 }, { duration: 150, easing: 'swing' });
    laBindPopupBehavior(popup);

    let lastSize = `${popup.outerWidth()}x${popup.outerHeight()}`;
    const observer = new ResizeObserver(() =>
    {
        if (!document.contains(popup[0]))
        {
            observer.disconnect();
            return;
        }

        const size = `${popup.outerWidth()}x${popup.outerHeight()}`;
        if (size === lastSize)
            return;
        lastSize = size;

        const target = place();
        popup.stop(true).animate({ left: target.left, top: target.top, opacity: 1 }, { duration: 180, easing: 'swing' });
    });
    observer.observe(popup[0]);
}

// Content renderers

/**
 * Strips raw HTML from Lancer item data and returns clean, readable HTML.
 * Block-level tags (p, br, li, div) become newlines; remaining tags are stripped.
 * Use this on any `action.detail`, `system.effect`, description, etc. before embedding.
 * @param {string} rawHtml
 * @returns {string}  Plain text with <br> separators, safe to embed in innerHTML
 */
export function laFormatDetailHtml(rawHtml)
{
    if (!rawHtml)
        return '';

    const withBreaks = String(rawHtml)
        .replaceAll(/<\/p>/gi, '\n')
        .replaceAll(/<br\s*\/?>/gi, '\n')
        .replaceAll(/<\/li>/gi, '\n')
        .replaceAll(/<\/div>/gi, '\n');

    const text = (new DOMParser().parseFromString(withBreaks, 'text/html').body.textContent ?? '')
        .replaceAll(/\n{3,}/g, '\n\n')
        .trim();

    return text ? escapeHtml(text).replaceAll('\n', '<br>') : '';
}

// Resolve a tag lid to its Lancer-configured display name (tags stored as bare {lid}).
function tagConfigName(lid)
{
    if (!lid)
        return null;

    try
    {
        const game = /** @type {any} */ (globalThis).game;
        return game?.settings?.get(game.system.id, 'tagConfig')?.[lid]?.name ?? null;
    }
    catch
    {
        return null;
    }
}

/**
 * Renders a flex row of tag chips.
 * @param {Array} tags
 * @param {Function} [resolveStr]  Optional string resolver (e.g. tier resolution)
 * @returns {string}
 */
export function laRenderTags(tags, resolveStr)
{
    if (!tags?.length)
        return '';

    const resolve = resolveStr ?? (str => str);

    const chips = tags.map(tag =>
    {
        const raw = String(tag._resolvedName ?? tag.name ?? tagConfigName(tag.lid) ?? tag.lid ?? tag.id ?? '');
        return resolve(raw).replaceAll('{VAL}', resolve(String(tag.val ?? '')));
    });

    return renderLATemplateSync('detail/tags.html', { tags: chips });
}

/**
 * Renders a labeled text block (EFFECT, ON HIT, etc.).
 * @param {string} label  Section label text
 * @param {string} text
 * @param {string} labelColor  CSS colour for label badge
 * @param {Function} [resolveStr]  Optional string resolver
 * @returns {string}
 */
export function laRenderTextSection(label, text, labelColor, resolveStr)
{
    if (!text)
        return '';

    const resolve = resolveStr ?? (value => value);
    return textBlock(label, labelColor, laFormatDetailHtml(resolve(text)), true);
}

function textBlock(label, labelColor, html, spaced = false)
{
    return renderLATemplateSync('detail/text-section.html', { label: laPopupSectionLabel(label, labelColor), text: html, spaced });
}

function statRowHtml(damage, range)
{
    return damage || range ? renderLATemplateSync('detail/stat-row.html', { damage, range, separator: !!(damage && range) }) : '';
}

/**
 * @param {Array} actions
 * @param {Function} [resolveStr]
 * @returns {string}
 */
export function laRenderActions(actions, resolveStr)
{
    if (!actions?.length)
        return '';

    const resolve = resolveStr ?? (value => value);
    return actionListHtml('ACTIONS', actions, resolve, true);
}

function actionListHtml(label, actions, resolve, indexed)
{
    const items = actions.map(action => ({
        name: action.name || '',
        chip: activationChip(action),
        text: laFormatDetailHtml(resolve(action.detail || action.effect || '')),
    }));

    return renderLATemplateSync('detail/actions.html', { label: laPopupSectionLabel(label, '#1a5c3a'), actions: items, indexed });
}

// Strip the trailing " [owner]" suffix a deploy adds to token names; display-only.
export function stripDeployOwner(name)
{
    const stripped = String(name ?? '').replace(/\s*\[[^\]]*\]\s*$/, '').trim();
    return stripped || String(name ?? '');
}

/**
 * @param {Array} deployableActors
 * @returns {string}
 */
export function laRenderDeployables(deployableActors, opts = {})
{
    if (!deployableActors?.length)
        return '';

    const { label = 'DEPLOYABLE', metas = null } = opts;

    const items = deployableActors.map((deployable, idx) =>
    {
        const sys = deployable.system;

        const statPairs = [
            sys?.hp?.max != null ? `HP ${sys.hp.max}` : null,
            sys?.size != null ? `Size ${sys.size}` : null,
            sys?.armor != null && sys.armor > 0 ? `Armor ${sys.armor}` : null,
            sys?.evasion != null ? `Evasion ${sys.evasion}` : null,
            sys?.edef != null ? `E-Def ${sys.edef}` : null,
            sys?.speed != null && sys.speed > 0 ? `Speed ${sys.speed}` : null,
            sys?.heatcap != null && sys.heatcap > 0 ? `Heat ${sys.heatcap}` : null,
            sys?.save != null && sys.save > 0 ? `Save ${sys.save}` : null
        ].filter(Boolean);

        const depDetail = laFormatDetailHtml(sys?.detail || sys?.effect || '');
        const depTags = laRenderTags(sys?.tags ?? []);
        const meta = metas?.[idx];

        return {
            name: stripDeployOwner(deployable.name),
            type: sys?.type,
            chip: activationChip({ activation: sys?.activation }),
            meta: meta ? { range: meta.range, count: meta.count === -1 ? '∞' : meta.count } : null,
            stats: statPairs,
            hasBody: !!(depDetail || depTags),
            tags: depTags,
            detail: depDetail,
            actions: (sys?.actions ?? []).map(/** @type {any} */ action => ({
                name: action.name,
                chip: activationChip(action),
                frequency: action.frequency,
                trigger: action.trigger,
                detail: action.detail ? laFormatDetailHtml(action.detail) : '',
            })),
        };
    });

    return renderLATemplateSync('detail/deployables.html', { label: laPopupSectionLabel(label, '#4a1070'), deployables: items });
}

/**
 * Renders LA extra statuses attached to an item as item templates
 * (`item.effects` with `flags['lancer-automations'].isItemTemplate === true`).
 * @param {any} item
 * @returns {string}
 */
export function laRenderItemStatusTemplates(item)
{
    const templates = /** @type {any[]} */ (Array.from(item?.effects ?? []))
        .filter(effect => getLAFlags(effect)?.isItemTemplate === true);

    if (!templates.length)
        return '';

    const statuses = templates.map(effect => ({ img: effect.img, name: effect.name || '' }));
    return renderLATemplateSync('detail/item-statuses.html', { label: laPopupSectionLabel('ATTACHED STATUSES', '#3d5aa0'), statuses });
}

/**
 * One-line summary of a single bonus data struct (type + optional subtype + val).
 * @param {any} bonus
 * @returns {string}
 */
function _summarizeBonusData(bonus)
{
    if (!bonus)
        return '';
    if (bonus.type === 'action_cost')
        return `${bonus.actionKind ? `Any ${bonus.actionKind}` : bonus.action} as ${bonus.cost}`;

    const type = bonus.type ?? '';
    const subtype = bonus.subtype ? ` [${bonus.subtype}]` : '';
    let extra = '';

    if (bonus.stat)
        extra = ` ${bonus.stat}`;
    else if (Array.isArray(bonus.damageTypes) && bonus.damageTypes.length)
        extra = ` ${bonus.damageTypes.join(', ')}`;
    else if (Array.isArray(bonus.effects) && bonus.effects.length)
        extra = ` ${bonus.effects.join(', ')}`;
    else if (Array.isArray(bonus.rollTypes) && bonus.rollTypes.length)
        extra = ` (${bonus.rollTypes.join(', ')})`;

    const val = bonus.val !== undefined ? ` ${bonus.val}` : '';
    return `${type}${subtype}${extra}${val}`;
}

/**
 * Renders LA extra bonuses attached to an item as bonus templates
 * (`getLAFlags(item).bonusTemplates`).
 * @param {any} item
 * @returns {string}
 */
export function laRenderItemBonusTemplates(item)
{
    const templates = /** @type {any[]} */ (getLAFlag(item,'bonusTemplates') || []);
    if (!templates.length)
        return '';

    const bonuses = templates.map(template =>
    {
        const bonus = template.bonusData ?? {};
        const multi = bonus.type === 'multi' && Array.isArray(bonus.bonuses) && bonus.bonuses.length;
        return { name: bonus.name || 'Bonus', subs: multi ? bonus.bonuses.map(_summarizeBonusData) : null, summary: multi ? '' : _summarizeBonusData(bonus) };
    });

    return renderLATemplateSync('detail/item-bonuses.html', { label: laPopupSectionLabel('ATTACHED BONUSES', '#1565c0'), bonuses });
}

/**
 * Renders every LA extra layered onto an item: extra actions, extra deployables,
 * attached status templates, attached bonus templates. Returns '' if the item has none.
 * @param {any} item
 * @returns {Promise<string>}
 */
export async function laRenderItemExtras(item, { attachments = true } = {})
{
    if (!item)
        return '';

    const laFlags = getLAFlags(item) ?? {};
    let html = '';

    // Auto-consume status block (always shown when the item has any consumable resources).
    try
    {
        const { renderConsumeStatusHtml } = await import('./extra-config.js');
        html += renderConsumeStatusHtml(item);
    }
    catch (err)
    {
        console.warn('lancer-automations | consume-status render failed:', err);
    }

    const extraActions = /** @type {any[]} */ (laFlags.extraActions ?? []);

    if (extraActions.length)
        html += actionListHtml('EXTRA ACTIONS', extraActions, value => value, false);

    const lids = /** @type {string[]} */ (laFlags.extraDeployables ?? []);
    const uuids = /** @type {string[]} */ (laFlags.extraDeployableActors ?? []);

    if (lids.length || uuids.length)
    {
        const { resolveDeployable, getItemDeployables, resolveDeployRangeCount } = await import('./deployables.js');
        const ownerActor = item.parent?.documentName === 'Actor' ? item.parent : null;
        const survivors = new Set(getItemDeployables(item, ownerActor));
        const combined = [...lids, ...uuids].filter(key => survivors.has(key));
        const resolved = [];

        for (const entry of combined)
        {
            const isUuid = typeof entry === 'string' && entry.includes('.');

            try
            {
                if (isUuid)
                {
                    const doc = await fromUuid(entry);
                    resolved.push(doc ?? { name: entry, _fallback: true });
                }
                else
                {
                    const { deployable } = (await resolveDeployable(entry, ownerActor)) ?? {};
                    resolved.push(deployable ?? { name: entry, _fallback: true });
                }
            }
            catch (err)
            {
                console.warn('lancer-automations | resolve extra deployable failed:', err);
                resolved.push({ name: entry, _fallback: true });
            }
        }

        if (resolved.length)
        {
            const real = [];
            const realMetas = [];
            const fallbacks = [];
            resolved.forEach((deployable, idx) =>
            {
                if (deployable._fallback === true || !deployable.system)
                {
                    fallbacks.push(deployable.name);
                    return;
                }

                real.push(deployable);
                realMetas.push(resolveDeployRangeCount(item, combined[idx], ownerActor));
            });
            if (real.length)
                html += laRenderDeployables(real, { label: localize('LA.deployables.extraDeployable'), metas: realMetas });
            if (fallbacks.length)
                html += renderLATemplateSync('detail/dep-fallback.html', { label: real.length ? '' : laPopupSectionLabel(localize('LA.deployables.extraDeployable'), '#4a1070'), names: fallbacks });
        }
    }

    if (attachments)
    {
        html += laRenderItemStatusTemplates(item);
        html += laRenderItemBonusTemplates(item);
    }

    return html;
}

function _renderAttackLine(bonus, acc)
{
    if (!bonus && !acc)
        return '';

    let parts = [];
    if (bonus)
        parts.push(`+${bonus} <i class="cci cci-reticule" title="Flat Attack Bonus"></i>`);
    if (acc > 0)
        parts.push(`+${acc} <i class="cci cci-accuracy" title="Accuracy"></i>`);
    else if (acc < 0)
        parts.push(`${acc} <i class="cci cci-difficulty" title="Difficulty"></i>`);
    return `<div class="la-dp-attack">${parts.join('&nbsp;&nbsp;')}</div>`;
}

export function laRenderWeaponProfile(profile, showName)
{
    const nameHdr = showName && profile.name
        ? `<div class="la-dp-profile-name">${profile.name}</div>`
        : '';

    const wpnAttackHtml = _renderAttackLine(profile.attack_bonus ?? 0, profile.accuracy ?? 0);

    const damage = (() =>
    {
        if (!profile.damage?.length)
            return null;

        const dmgStr = profile.damage.map(dmg => `${damageIcon(dmg.type)}<b>${dmg.val}</b> ${dmg.type}`).join(' + ');
        let baseStr = '';

        if (profile.base_damage?.length)
        {
            const changed = profile.damage.length !== profile.base_damage.length
                || profile.damage.some((dmg, index) =>
                {
                    const base = profile.base_damage[index];
                    return !base || String(base.val) !== String(dmg.val) || base.type !== dmg.type;
                });

            if (changed)
                baseStr = profile.base_damage.map(dmg => `${dmg.val} ${dmg.type}`).join(' + ');
        }

        return { label: laPopupSectionLabel('DAMAGE', '#b71c1c'), text: dmgStr, base: baseStr };
    })();

    const range = (() =>
    {
        if (!profile.range?.length)
            return null;

        const rangeStr = profile.range.map(rng => `${rangeIcon(rng.type)}<b>${rng.val}</b> ${rng.type}`).join(' · ');
        let baseStr = '';

        if (profile.base_range?.length)
        {
            const changed = profile.range.some(rng =>
            {
                const base = profile.base_range.find(entry => entry.type === rng.type);
                return !base || String(base.val) !== String(rng.val);
            }) || profile.base_range.some(entry => !profile.range.find(rng => rng.type === entry.type));

            if (changed)
                baseStr = profile.base_range.map(rng => `${rng.val} ${rng.type}`).join(' · ');
        }

        return { label: laPopupSectionLabel('RANGE', '#1565c0'), text: rangeStr, base: baseStr };
    })();

    const tagsHtml = laRenderTags(profile.tags);
    const onHitHtml = profile.on_hit ? textBlock('ON HIT', '#6a1b9a', laFormatDetailHtml(profile.on_hit)) : '';
    const effectHtml = profile.effect ? textBlock('EFFECT', '#e65100', laFormatDetailHtml(profile.effect)) : '';
    return `${nameHdr}${wpnAttackHtml}${statRowHtml(damage, range)}${tagsHtml}${onHitHtml}${effectHtml}`;
}

/**
 * Renders a weapon mod block.
 * @param {string} modName
 * @param {Object} modItem  The mod item (modItem.system has effect, tags, etc.)
 * @returns {string}
 */
export function laRenderWeaponMod(modName, modItem)
{
    const system = modItem?.system;
    const modEffect = laFormatDetailHtml(system?.effect || system?.description || '');
    const modActionsHtml = laRenderActions(system?.actions ?? []);
    const modTagsArr = system?.tags ?? [];

    return renderLATemplateSync('detail/weapon-mod.html', {
        name: modName,
        hasDetail: !!(modEffect || modTagsArr.length || modActionsHtml),
        actions: modActionsHtml,
        effect: modEffect,
        tags: modTagsArr.map(tag => String(tag.name ?? tag.lid ?? tag.id ?? '').replaceAll('{VAL}', tag.val ?? '')),
    });
}

/**
 * Renders a bonus array (LA bonus structs) as a compact list section.
 * @param {any[]} bonuses
 * @returns {string}
 */
function laRenderBonusList(bonuses)
{
    if (!bonuses?.length)
        return '';

    const activeKeys = (map) => Object.entries(map ?? {}).filter(([, isActive]) => isActive).map(([k]) => k);

    const lines = bonuses.map(bonus =>
    {
        // Lancer system bonuses use `lid`; LA custom bonuses use `type`
        const kind = bonus.lid ?? bonus.type ?? '';
        if (kind === 'accuracy')
            return `Accuracy +${bonus.val}`;
        if (kind === 'difficulty')
            return `Difficulty +${bonus.val}`;
        if (kind === 'flat')
            return `Flat ${statBonusValueText({ val: bonus.val })}`;

        if (kind === 'stat')
        {
            const name = (bonus.stat ?? bonus.id ?? '').split('.').pop() || kind;
            return `${name} ${statBonusValueText(bonus)}`;
        }

        if (kind === 'damage')
        {
            const mode = bonus.damageMode || 'add';
            const entries = bonus.damage || [];

            if (mode === 'change_type')
            {
                const parts = entries.map(dmg =>
                {
                    const from = (dmg.from && dmg.from !== 'all') ? dmg.from : 'All';
                    return `${from} → ${dmg.to}`;
                });

                const scope = damageBonusScope(bonus);
                const scopeLabel = scope === 'base' ? '' : ` (${scope})`;
                return `Change Type${scopeLabel}: ${parts.join(', ')}`;
            }

            const body = entries.map(dmg => `${dmg.val} ${dmg.type}`).join(' + ');
            if (mode === 'replace')
                return `Replace: ${body}`;
            if (mode === 'add_base')
                return `Add: ${body}`;
            return body;
        }

        if (kind === 'tag')
            return bonus.removeTag ? `Remove Tag: ${bonus.tagName}` : `${bonus.tagMode === 'override' ? 'Set' : bonus.tagMode === 'at_least' ? 'At least' : 'Add'} Tag: ${bonus.tagName}${bonus.val ? ` ${bonus.val}` : ''}`;
        if (kind === 'range' && bonus.rangeMode === 'at_least')
            return `At least ${bonus.rangeType} ${bonus.val}`;

        if (kind === 'range')
        {
            // Lancer system format: range_types map + optional weapon_types/weapon_sizes filters
            const rangeTypes = activeKeys(bonus.range_types);
            const weaponTypes = activeKeys(bonus.weapon_types);
            const rangeStr = rangeTypes.length ? rangeTypes.join('/') : (bonus.rangeType ?? 'Range');
            const filterStr = weaponTypes.length < 6 && weaponTypes.length > 0 ? ` (${weaponTypes.join('/')})` : '';
            return `${signedNumber(bonus.val)} ${rangeStr}${filterStr}`;
        }

        const defense = normalizeBonusShape(bonus);
        if (defense.type === 'resistance' || defense.type === 'vulnerability')
            return `${defense.type === 'resistance' ? 'Resistance' : 'Vulnerability'}: ${(defense.damageTypes || []).join(', ')}`;
        if (defense.type === 'movement')
            return `Movement: ${MOVEMENT_TRAITS[defense.subtype]?.label ?? defense.subtype}`;

        if (kind === 'immunity')
        {
            if (bonus.subtype === 'effect' && bonus.effects)
                return `Immunity: ${bonus.effects.join(', ')}`;
            if (bonus.subtype === 'damage')
                return `${bonus.subtype}: ${(bonus.damageTypes || []).join(', ')}`;
            return `Immunity: ${bonus.subtype}`;
        }

        if (kind === 'multi' && Array.isArray(bonus.bonuses))
            return bonus.bonuses.map(innerBonus => laRenderBonusList([innerBonus])).join('');
        return kind || '?';
    });

    return renderLATemplateSync('detail/list-section.html', { label: laPopupSectionLabel('BONUSES', '#1565c0'), lines });
}

/**
 * Renders the full body HTML for a weapon mod detail popup.
 * Shows: actions, tags, added weapon bonuses (tags/damage/range), effect.
 * Does NOT show the flavor description.
 * @param {any} modItem  Foundry Item document (type weapon_mod)
 * @returns {string}
 */
export function laRenderModBody(modItem)
{
    const system = modItem?.system;
    const actionsHtml = laRenderActions(system?.actions ?? []);
    const tagsHtml    = laRenderTags(system?.tags ?? []);
    const bonusesHtml = laRenderBonusList(system?.bonuses ?? []);
    const addedParts  = [];

    if (system?.added_tags?.length)
        addedParts.push(`Tags: ${system.added_tags.map(tag => String(tag.name ?? tag.lid ?? '').replaceAll('{VAL}', tag.val ?? '')).join(', ')}`);
    if (system?.added_damage?.length)
        addedParts.push(`+Damage: ${system.added_damage.map(dmg => `${damageIcon(dmg.type)}${dmg.val} ${dmg.type}`).join(' + ')}`);
    if (system?.added_range?.length)
        addedParts.push(`+Range: ${system.added_range.map(rng => `${rangeIcon(rng.type)}${rng.val} ${rng.type}`).join(', ')}`);

    const addedHtml = addedParts.length
        ? renderLATemplateSync('detail/list-section.html', { label: laPopupSectionLabel('ADDS', '#ff8c00'), lines: addedParts })
        : '';

    const effectHtml = system?.effect ? textBlock('EFFECT', '#ff6400', laFormatDetailHtml(system.effect)) : '';
    return actionsHtml + tagsHtml + addedHtml + bonusesHtml + effectHtml;
}

/**
 * Renders body HTML for a core system popup (passive section + counters/resources).
 * @param {any} cs  frame.system.core_system object
 * @returns {string}
 */
export function laRenderCoreSystemBody(cs)
{
    const activeName     = cs?.active_name ?? '';
    const activeEffect   = cs?.active_effect ?? '';
    const activeActions  = cs?.active_actions ?? [];
    const passiveName    = cs?.passive_name ?? '';
    const passiveEffect  = cs?.passive_effect ?? '';
    const passiveActions = cs?.passive_actions ?? [];
    const counters       = cs?.counters ?? [];

    const block = (label, color, name, effect, actions) =>
    {
        const actionsHtml = laRenderActions(actions);
        if (!effect && !actionsHtml)
            return null;
        return { label: laPopupSectionLabel(label, color), name, hasEffect: !!effect, effect: effect ? laFormatDetailHtml(effect) : '', actions: actionsHtml };
    };

    return renderLATemplateSync('detail/core-system.html', {
        blocks: [block('ACTIVE', '#b45309', activeName, activeEffect, activeActions), block('PASSIVE', '#1565c0', passiveName, passiveEffect, passiveActions)].filter(Boolean),
        countersLabel: laPopupSectionLabel('RESOURCES', '#1a3a5c'),
        counters: counters.map(counter => ({ name: counter.name, value: counter.value ?? counter.default_value ?? 0, max: counter.max ?? 0 })),
    });
}

/**
 * Renders the full body HTML for a core bonus detail popup.
 * Shows: tags, bonuses, effect. Does NOT show the flavor description.
 * @param {any} cbItem  Foundry Item document (type core_bonus)
 * @returns {string}
 */
export function laRenderCoreBonusBody(cbItem)
{
    const system = cbItem?.system;
    const tagsHtml    = laRenderTags(system?.tags ?? []);
    const bonusesHtml = laRenderBonusList(system?.bonuses ?? []);

    const effectHtml  = system?.effect ? textBlock('EFFECT', '#c084fc', laFormatDetailHtml(system.effect)) : '';
    return tagsHtml + bonusesHtml + effectHtml;
}

/**
 * Renders the full body HTML for a single weapon: actions, profiles (collapsible
 * when more than one), then an optional mod block.
 *
 * @param {Array}        profiles
 * @param {Object}       [opts]
 * @param {Array}        [opts.actions=[]]
 * @param {string|null}  [opts.modName=null]         Display name for the mod header
 * @param {Object|null}  [opts.modItem=null]          Mod item (passed to laRenderWeaponMod)
 * @param {number}       [opts.activeProfileIndex=0]  Index of the currently active profile (shown open + gray)
 * @param {boolean}      [opts.switchable=false]      Profiles get a dot to switch to them
 * @returns {string}
 */
export function laRenderWeaponBody(profiles, opts = {})
{
    const { actions = [], modName = null, modItem = null, activeProfileIndex = 0, switchable = false } = opts;
    const actionsHtml = laRenderActions(actions);

    let profilesHtml = '';

    if (profiles.length <= 1)
        profilesHtml = profiles.map(profile => laRenderWeaponProfile(profile, false)).join('');
    else
    {
        const blocks = profiles.map((profile, idx) => ({
            name: (profile.name || 'Profile').toUpperCase(),
            active: idx === activeProfileIndex,
            body: laRenderWeaponProfile(profile, false),
        }));

        profilesHtml = renderLATemplateSync('detail/weapon-profiles.html', { label: laPopupSectionLabel('PROFILES', 'var(--primary-color)'), profiles: blocks, switchable });
    }

    const modHtml = modName ? laRenderWeaponMod(modName, modItem) : '';
    return actionsHtml + profilesHtml + modHtml;
}

/**
 * Renders the body HTML for a single action detail popup.
 * Covers: range, damage, trigger, tags, and effect/detail text.
 * @param {Object} action  Lancer action object (name, activation, detail, trigger, range, damage, tags, tech_attack)
 * @param {Object} [opts]
 * @param {string} [opts.sourceName]  If provided, shown as "From: X" at the top
 * @param {number} [opts.tier]  NPC tier for {a/b/c} values
 * @param {Object[]} [opts.itemTags]  Tags of the item the action belongs to, shown after the action's own
 * @returns {string}
 */
export function laRenderActionDetail(action, opts = {})
{
    if (!action)
        return '';

    const { sourceName = null } = opts;

    const sourceHtml = sourceName
        ? `<div class="la-dp-source">From: ${escapeHtml(sourceName)}</div>`
        : '';

    // Attack roll info: just flat bonus and accuracy
    let attackHtml = '';

    if (action.attack_bonus)
    {
        const tier = (opts.tier ?? 1) - 1;
        const bonus = Array.isArray(action.attack_bonus) ? (action.attack_bonus[tier] ?? action.attack_bonus[0] ?? 0) : (action.attack_bonus || 0);
        const acc = Array.isArray(action.accuracy) ? (action.accuracy[tier] ?? 0) : (action.accuracy || 0);
        attackHtml = _renderAttackLine(bonus, acc);
    }

    const range = action.range?.length
        ? { label: laPopupSectionLabel('RANGE', '#1565c0'), text: action.range.map(rng => `${rangeIcon(rng.type)}<b>${rng.val}</b> ${rng.type}`).join(' · ') }
        : null;

    // Damage: handle both flat [{type,val}] and tiered [[{type,val}],[...],[...]]
    let damage = null;

    if (action.damage?.length)
    {
        const tier = (opts.tier ?? 1) - 1;
        const dmgArr = Array.isArray(action.damage[0]) ? (action.damage[tier] ?? action.damage[0]) : action.damage;

        if (dmgArr?.length)
            damage = { label: laPopupSectionLabel('DAMAGE', '#b71c1c'), text: dmgArr.map(dmg => `${damageIcon(dmg.type)}<b>${dmg.val}</b> ${dmg.type}`).join(' + ') };
    }

    const onHitHtml = action.on_hit ? textBlock('ON HIT', '#b71c1c', laFormatDetailHtml(action.on_hit), true) : '';
    const triggerHtml = action.trigger ? textBlock('TRIGGER', '#1a5c3a', laFormatDetailHtml(action.trigger), true) : '';

    const actionTags = [...(action.tags ?? [])];
    if (action.activation && !actionTags.some(tag => tag.lid?.includes('action') || tag.lid?.includes('protocol') || tag.lid?.includes('reaction') || tag.lid?.includes('tech')))
        actionTags.unshift({ name: activationChipContent(action) });
    if (action.recharge && !actionTags.some(tag => tag.lid === 'tg_recharge'))
        actionTags.push({ lid: 'tg_recharge', val: String(action.recharge), name: 'Recharge {VAL}+' });
    for (const tag of opts.itemTags ?? [])
    {
        if (!actionTags.some(other => other.lid && other.lid === tag.lid))
            actionTags.push(tag);
    }

    const tagsHtml = laRenderTags(actionTags);
    const detail = laFormatDetailHtml(action.detail || action.effect || '');

    const detailHtml = detail ? textBlock('EFFECT', '#e65100', detail) : '';
    const body = sourceHtml + attackHtml + statRowHtml(damage, range) + onHitHtml + triggerHtml + tagsHtml + detailHtml;
    return body || '<div class="la-dp-empty">No description.</div>';
}

// Popup container

/** @type {Record<string,{border:string,gradFrom:string,gradTo:string,headerBorder:string}>} */
const THEMES = {
    default: { border: '#383838', gradFrom: '#1c1c1c', gradTo: '#111111', headerBorder: '#484848' },
    weapon: { border: '#4a1010', gradFrom: '#2d0a0a', gradTo: '#1a0808', headerBorder: '#5a1515' },
    system: { border: '#1a4a10', gradFrom: '#0d2d0a', gradTo: '#081a08', headerBorder: '#1a5a15' },
    trait:  { border: '#1a3a5c', gradFrom: '#0a1d2d', gradTo: '#081318', headerBorder: '#1a3a5c' },
    frame:       { border: '#5a4210', gradFrom: '#2d2008', gradTo: '#1a1505', headerBorder: '#6a5015' },
    protocol:    { border: '#404040', gradFrom: '#202020', gradTo: '#141414', headerBorder: '#555555' },
    reaction:    { border: '#3a105c', gradFrom: '#1d0830', gradTo: '#110520', headerBorder: '#4a1570' },
    free_action: { border: '#0a4a40', gradFrom: '#052520', gradTo: '#021a18', headerBorder: '#0a6a58' },
    talent:      { border: '#5a3800', gradFrom: '#2d1c00', gradTo: '#1a1000', headerBorder: '#6a4800' },
    core_bonus:  { border: '#5c1a50', gradFrom: '#300d2a', gradTo: '#1c0818', headerBorder: '#7a2070' },
    deployable:  { border: '#0a3a4a', gradFrom: '#051d25', gradTo: '#021015', headerBorder: '#0a4a5a' },
    invade:      { border: '#1a1a5c', gradFrom: '#0d0d30', gradTo: '#08081c', headerBorder: '#2020a0' },
    tech:        { border: '#105a5a', gradFrom: '#052d2d', gradTo: '#021a1a', headerBorder: '#107a7a' },
    action:      { border: '#4a2800', gradFrom: '#251400', gradTo: '#160c00', headerBorder: '#5a3200' },
    mod:         { border: '#5a3010', gradFrom: '#2d1808', gradTo: '#1a0e04', headerBorder: '#7a4015' },
    resource:    { border: '#6a6a10', gradFrom: '#363608', gradTo: '#1f1f04', headerBorder: '#8a8a18' },
};

/**
 * Creates the popup container jQuery element.
 * @param {string} cssClass  CSS class for the popup div
 * @param {string} title
 * @param {string} subtitle
 * @param {string} bodyHtml
 * @param {string} [theme='weapon']
 * @returns {JQuery}
 */
export function laDetailPopup(cssClass, title, subtitle, bodyHtml, theme = 'weapon')
{
    const themeColors = THEMES[theme] ?? THEMES.default;

    const displayTitle = title.toLowerCase().replaceAll(/\b\w/g, letter => letter.toUpperCase())
        .replace(/^[ivxl]+(?=:)/i, numeral => numeral.toUpperCase());

    return $(htmlToElement(renderLATemplateSync('detail/popup.html', { cssClass, ...themeColors, title: displayTitle, subtitle, body: bodyHtml })));
}
