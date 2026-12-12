// Shared status tooltip. The canvas icon hover and the status wheel render the same markup so an
// effect reads identically wherever it is hovered.
import { getGlobalBonuses, getBonusDetailString, getBonusUsesInfo, itemAttachmentOrigin, attachmentOrigin, getBonusIcon } from './genericBonuses.js';
import { linkedBonus, linkedBonusConditionLines, linkedBonusFrequencyLabel, linkedBonusHasLambdaGate } from './bonus-condition.js';
import { getLAFlags } from '../tools/flag-utils.js';
import { effectStack, isUsageEffect, roundBadgeColor, iconGroupOf } from './flagged-effects.js';
import { durationEntries, roundsLeft, ANY_TURN_LABELS } from './duration-clock.js';
import { localize, localizeFormat, escapeHtml } from '../tools/string-utils.js';
import { getModuleSetting } from '../tools/settings-utils.js';
import { VALUE_STATUS_PATHS } from '../utils/lancer-token.js';
import { renderLATemplateSync } from '../tools/template-utils.js';
import { createTokenTether } from '../interactive/canvas-helpers.js';

const VALUE_STATUS_COLORS = { burn: '#d74242', overshield: '#60a5fa', infection: '#1a8a3a' };

/**
 * @typedef {Object} StatusTooltipData
 * @property {string} name
 * @property {number} [count]
 * @property {number|null} [value] - Current Burn, Overshield or Infection.
 * @property {string} [valueColor]
 * @property {string} [core] - Name of the frame's core power.
 * @property {string} [duration]
 * @property {{name: string, trigger?: string}|null} [prepared]
 * @property {string} [bonus]
 * @property {string} [scope] - Whose rolls the linked bonus changes, empty for your own rolls against anyone.
 * @property {string} [frequency] - How often the bonus may apply, empty when unlimited.
 * @property {string[]} [conditional] - Gate lines of the linked bonus, non-empty means gated.
 * @property {string} [source] - Name of the item or actor it comes from.
 * @property {'hand'|'automation'|'unknown'|null} [origin]
 * @property {boolean} [off] - A data bonus switched off on this token.
 * @property {boolean} [replaced]
 * @property {string} [condition]
 * @property {boolean} [conditionMet]
 * @property {string} [description] - Trusted HTML, comes from effect/status config.
 * @property {Array<[Token, Token]>} [tether] - Holder and linked token pairs, drawn while the tooltip is shown.
 */

/** Shortest turn-based entry, null when the effect has none. */
function bestTurnEntry(effect)
{
    if (!getLAFlags(effect))
        return null;

    let best = null;

    for (const entry of durationEntries(effect))
    {
        if ((entry.label === 'end' || entry.label === 'start' || ANY_TURN_LABELS.has(entry.label)) && Number(entry.turns) > 0)
        {
            if (!best || Number(entry.turns) < best.turns)
                best = { label: entry.label, turns: Number(entry.turns) };
        }
    }

    return best;
}

/** Turns left, 0 when the effect has no turn-based duration. Same value the gold token badge draws. */
export function remainingTurns(effect)
{
    return bestTurnEntry(effect)?.turns ?? 0;
}

/** Same value the blue token badge draws: the stack total, or the instance count for charge carriers. */
export function instanceCount(actor, effect)
{
    if (!actor || !effect?.name)
        return 0;

    const group = iconGroupOf(actor, effect);
    if (group.some(isUsageEffect))
        return group.length;
    return group.reduce((total, entry) => total + effectStack(entry), 0);
}

function plural(count, word)
{
    return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function holderTokenIds(effect)
{
    const actor = effect?.parent;
    const ids = new Set();

    if (actor?.token)
        ids.add(actor.token.id);
    for (const token of actor?.getActiveTokens?.(false, true) ?? [])
        ids.add(token.id);
    return ids;
}

function tokenName(tokenId)
{
    return canvas.tokens?.get(tokenId)?.name
        ?? game.scenes?.find(scene => scene.tokens.has(tokenId))?.tokens.get(tokenId)?.name
        ?? '';
}

function durationLine(entry, holderIds)
{
    if (entry.label === 'start' || entry.label === 'end')
    {
        const turns = Number(entry.turns);
        const count = Number.isFinite(turns) ? ` (${plural(turns, 'turn')})` : '';
        const own = !entry.originID || holderIds.has(entry.originID);
        return { text: `${entry.label === 'end' ? 'End' : 'Start'} of ${own ? 'own turn' : 'turn'}${count}`, whose: own ? null : tokenName(entry.originID), round: false };
    }

    if (ANY_TURN_LABELS.has(entry.label))
    {
        const turns = Number(entry.turns);
        const count = Number.isFinite(turns) ? ` (${plural(turns, 'turn')})` : '';
        return { text: `${entry.label === 'anyTurnEnd' ? 'End' : 'Start'} of any turn${count}`, whose: null, round: false };
    }

    if (entry.label === 'roundEnd' || entry.label === 'roundStart')
    {
        const left = roundsLeft(entry);
        const number = Number.isFinite(Number(entry.round)) && entry.round !== null ? ` ${entry.round}` : '';
        const count = left !== null ? ` (${plural(left, 'round')})` : '';
        return { text: `${entry.label === 'roundEnd' ? 'End' : 'Start'} of round${number}${count}`, whose: null, round: true };
    }

    if (entry.label === 'encounter')
        return { text: 'End of encounter', whose: null, round: false };
    if (entry.label === 'permanent')
        return { text: 'Permanent', whose: null, round: false };
    return { text: 'Indefinite', whose: null, round: false };
}

export function durationLines(effect)
{
    if (!getLAFlags(effect))
        return [];

    const holderIds = holderTokenIds(effect);
    const lines = [];

    for (const entry of durationEntries(effect))
    {
        const line = durationLine(entry, holderIds);
        const stack = Math.max(1, Number(entry.stack) || 1);
        const same = lines.find(other => other.text === line.text && other.whose === line.whose);

        if (same)
            same.stack += stack;
        else
            lines.push({ ...line, stack });
    }

    return lines;
}

export function durationText(effect)
{
    const lines = durationLines(effect);
    const counted = lines.length > 1;
    return lines.map(line => `${counted ? `×${line.stack} ` : ''}${line.text}${line.whose ? `, turn of ${line.whose}` : ''}`).join(' · ');
}

export function durationHtml(effect)
{
    const lines = durationLines(effect);
    return renderLATemplateSync('status/duration-lines.html', { lines, counted: lines.length > 1, roundColor: roundBadgeColor() });
}

/**
 * Detail line for the global bonus an effect is linked to, empty when it is not linked to one.
 * Uses are summed across the effects that collapse into one icon.
 */
export function linkedBonusText(actor, effect)
{
    const linkedBonusId = getLAFlags(effect)?.linkedBonusId;
    if (!linkedBonusId || !actor)
        return '';

    const bonuses = getGlobalBonuses(actor);
    const bonus = bonuses.find(entry => entry.id === linkedBonusId);

    if (!bonus)
        return '';
    return bonusText(bonus, actor, _collapsedUses(actor, effect, bonus, bonuses));
}

function bonusTether(actor, bonus)
{
    const linked = (bonus?.applyTo ?? []).map(tokenId => canvas.tokens?.get(tokenId)).filter(token => token?.visible);
    if (!linked.length)
        return [];

    const holders = (actor?.getActiveTokens?.() ?? []).filter(token => token.visible);
    return holders.flatMap(holder => linked.map(other => [holder, other]));
}

export function bonusTooltipExtras(actor, bonus)
{
    const linkedEffect = bonus ? actor?.effects?.find(effect => getLAFlags(effect)?.linkedBonusId === bonus.id) : null;
    return { duration: linkedEffect ? durationHtml(linkedEffect) : '', scope: bonusScope(bonus), tether: bonusTether(actor, bonus) };
}

function bonusScope(bonus)
{
    if (!bonus)
        return '';

    const names = (bonus.applyTo ?? []).map(tokenName).filter(Boolean).join(', ');
    if (bonus.applyToTargetter === 'both')
        return names ? localizeFormat('LA.statusTooltip.scopeBoth', { names }) : localize('LA.statusTooltip.scopeBothAll');
    if (bonus.applyToTargetter)
        return names ? localizeFormat('LA.statusTooltip.scopeTheirs', { names }) : localize('LA.statusTooltip.scopeTheirsAll');
    return names ? localizeFormat('LA.statusTooltip.scopeMine', { names }) : '';
}

function _collapsedUses(actor, effect, bonus, bonuses)
{
    const base = getBonusUsesInfo(actor, bonus);
    if (!base || effect.flags?.statuscounter?.value == null)
        return base;

    let remaining = 0;
    let max = 0;

    for (const entry of iconGroupOf(actor, effect))
    {
        const linked = bonuses.find(candidate => candidate.id === getLAFlags(entry)?.linkedBonusId);
        if (linked?.uses === undefined)
            continue;
        remaining += effectStack(entry);
        max += Number(linked.uses) || 0;
    }

    return { label: `${remaining}/${max}`, onUse: base.onUse };
}

/** Detail line for a bonus object, with its uses when it has a count. `uses` overrides the bonus's own count. */
export function bonusText(bonus, actor = null, uses = getBonusUsesInfo(actor, bonus))
{
    if (!bonus)
        return '';

    const detail = bonus.type === 'multi' && Array.isArray(bonus.bonuses)
        ? bonus.bonuses.map(getBonusDetailString).join(' | ')
        : getBonusDetailString(bonus);

    if (!uses)
        return detail;
    return `${detail} <span class="la-status-tooltip-uses">[${uses.label}]</span>${uses.onUse ? ' [on-use]' : ''}`;
}

const ATTACHMENT_OWNERS = { mech: 'mech', pilot: 'pilot', npc: 'NPC', deployable: 'deployable' };
const ORIGIN_LINES = { hand: 'Added by hand.', automation: 'Added by automation.' };

export function itemAttachmentChips(item)
{
    if (item?.documentName !== 'Item')
        return [];

    const owner = ATTACHMENT_OWNERS[item.parent?.type] ?? 'actor';

    const bonuses = /** @type {any[]} */ (getLAFlags(item)?.bonusTemplates ?? []).map(template =>
    {
        const bonus = template.bonusData ?? {};
        const icon = bonus.icon || getBonusIcon(bonus);
        const text = bonusText(bonus, null, null);
        return { kind: 'bonus', origin: attachmentOrigin(template.addOptions?.addedViaUI), ...(String(icon).includes('/') ? { img: icon } : { icon }), title: bonus.name || text, text, tip: `${escapeHtml(text)}.` };
    });

    const statuses = /** @type {any[]} */ ([...(item.effects ?? [])])
        .filter(effect => getLAFlags(effect)?.isItemTemplate === true)
        .map(effect => ({ kind: 'status', origin: attachmentOrigin(getLAFlags(effect)?.addedViaUI), img: effect.img, title: effect.name, text: effect.name, tip: `On the ${owner} while this item is.` }));

    return [...bonuses, ...statuses];
}

export function sourceName(record)
{
    if (record?.dataSource?.name)
        return record.dataSource.name;

    const markers = record?.documentName ? getLAFlags(record) : record;
    const uuid = markers?.sourceItemUuid ?? markers?.sourceActorUuid;
    return uuid ? (/** @type {any} */ (fromUuidSync(uuid))?.name ?? '') : '';
}

function laStatusTextKey(id)
{
    const own = `LA.status.${id}.description`;
    if (game.i18n.has(own))
        return own;

    const short = `LA.statusShort.${id}`;
    return getModuleSetting('shortStatusTexts') && game.i18n.has(short) ? short : '';
}

export function statusConfigText(status)
{
    const key = laStatusTextKey(status?.id);
    if (key)
        return localize(key);
    return status?.description ? localize(status.description) : '';
}

/** Effect description, falling back to the status config it carries. */
export function descriptionHtml(effect)
{
    for (const id of effect?.statuses ?? [])
    {
        const key = laStatusTextKey(id);
        if (key)
            return localize(key);
    }

    // Foundry copies the CONFIG description onto the effect when it is applied, so an
    // applied effect carries whatever CONFIG held, key included.
    if (effect?.description)
        return localize(effect.description);

    for (const id of effect?.statuses ?? [])
    {
        const config = CONFIG.statusEffects.find(entry => entry.id === id);
        if (config?.description)
            return localize(config.description);
    }

    return '';
}

function valueStatusId(effect)
{
    return Object.keys(VALUE_STATUS_PATHS).find(statusId => effect?.statuses?.has(statusId)) ?? null;
}

function corePowerName(actor, effect)
{
    if (!effect?.statuses?.has('core_power_active'))
        return '';

    const core = actor?.system?.loadout?.frame?.value?.system?.core_system;
    return core?.active_name || core?.name || '';
}

/**
 * @param {Actor} actor
 * @param {ActiveEffect} effect
 * @returns {StatusTooltipData}
 */
export function effectTooltipData(actor, effect)
{
    const valueId = valueStatusId(effect);
    const bonus = linkedBonus(actor, effect);
    return {
        name: effect?.name ?? '',
        count: instanceCount(actor, effect),
        value: valueId ? Number(foundry.utils.getProperty(actor, VALUE_STATUS_PATHS[valueId])) || 0 : null,
        valueColor: valueId ? VALUE_STATUS_COLORS[valueId] : undefined,
        core: corePowerName(actor, effect),
        duration: durationHtml(effect),
        prepared: getLAFlags(effect)?.prepared ?? null,
        bonus: linkedBonusText(actor, effect),
        scope: bonusScope(bonus),
        tether: bonusTether(actor, bonus),
        frequency: linkedBonusFrequencyLabel(actor, effect),
        conditional: linkedBonusHasLambdaGate(actor, effect) ? linkedBonusConditionLines(actor, effect) : [],
        source: sourceName(effect),
        origin: itemAttachmentOrigin(effect),
        description: descriptionHtml(effect)
    };
}

/**
 * Appends the tooltip to the body. Caller owns removal.
 * @param {StatusTooltipData} data
 * @returns {HTMLElement}
 */
export function showStatusTooltip(data)
{
    const { tether, ...view } = data;
    const el = document.createElement('div');
    el.classList.add('la-status-tooltip');
    el.innerHTML = renderLATemplateSync('status/tooltip.html', { ...view, hasValue: view.value != null, showCount: view.count > 1, originLine: ORIGIN_LINES[view.origin] });
    document.body.appendChild(el);
    if (tether?.length)
        tetherWhileShown(el, tether);
    return el;
}

function tetherWhileShown(el, pairs)
{
    const tether = createTokenTether();
    tether.setPairs(pairs);

    const watch = () =>
    {
        if (el.isConnected)
            return;
        canvas.app.ticker.remove(watch);
        tether.destroy();
    };

    canvas.app.ticker.add(watch);
}

/** Places the tooltip below-right of the point, flipping when it would leave the viewport. */
export function moveStatusTooltip(el, clientX, clientY, gap = 14)
{
    if (!el)
        return;

    const rect = el.getBoundingClientRect();
    let left = clientX + gap;
    let top = clientY + gap;

    if (left + rect.width > window.innerWidth - 4)
        left = clientX - rect.width - gap;
    if (top + rect.height > window.innerHeight - 4)
        top = clientY - rect.height - gap;
    el.style.left = `${Math.max(4, left)}px`;
    el.style.top = `${Math.max(4, top)}px`;
}
