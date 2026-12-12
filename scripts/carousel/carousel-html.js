import { escapeHtml, localize, localizeFormat } from '../tools/string-utils.js';
import { renderLATemplateSync } from '../tools/template-utils.js';
import { isReinforcementBarOpen } from '../combat/reinforcement-bar.js';
import { VISIBILITY_ICONS, teamHiddenIcon, teamLabelKey } from '../combat/reinforcements.js';
import { LEAVING_ICON } from '../combat/leave-battlefield.js';

const PIP_STEP_MS = 140;
const PIP_PENDING = '#2b2b2b';
const AMBIENT_BREATH_MS = 1600;

const percent = (value, max) => (max > 0 ? Math.max(0, Math.min(1, value / max)) * 100 : 0);
const ambientDelay = () => `animation-delay:-${Math.round(performance.now() % AMBIENT_BREATH_MS)}ms`;
const repeated = (count, value) => Array.from({ length: count }, () => value);

function flashChunk(oldValue, newValue, max, kind = '')
{
    if (oldValue === undefined || oldValue === newValue || max <= 0)
        return [];

    const from = percent(Math.min(oldValue, newValue), max);
    const to = percent(Math.max(oldValue, newValue), max);

    if (to - from <= 0)
        return [];
    return [{ className: `lac-flash${kind ? ` k-${kind}` : ''}`, style: `left:${from}%;width:${to - from}%;transform-origin:${newValue < oldValue ? 'left' : 'right'}` }];
}

function pipDots(pips, oldValue)
{
    const low = oldValue === undefined ? pips.value : Math.min(oldValue, pips.value);
    const high = oldValue === undefined ? pips.value : Math.max(oldValue, pips.value);
    const loss = oldValue !== undefined && pips.value < oldValue;
    const dots = [];

    for (let slot = 0; slot < pips.max; slot++)
    {
        const lit = slot >= pips.max - pips.value;
        const flashed = slot >= pips.max - high && slot < pips.max - low;
        let style = lit ? `background:${escapeHtml(pips.color)};` : '';

        if (flashed)
        {
            const order = loss ? slot - (pips.max - high) : pips.max - low - 1 - slot;
            style += `--d:${order * PIP_STEP_MS}ms;--pc:${loss ? escapeHtml(pips.color) : PIP_PENDING};`;
        }

        const flashClass = loss ? ' fx-flash' : ' fx-flash fx-gain';
        dots.push({ className: `${lit ? 'on' : ''}${flashed ? flashClass : ''}`, style });
    }

    const gained = oldValue !== undefined && pips.value > oldValue;
    if (gained)
        return { className: 'lac-dots fx-mend', style: `--gc:${escapeHtml(pips.color)}`, dots };
    return { className: `lac-dots${loss ? ' fx-hit' : ''}`, style: '', dots };
}

function hpOverlays(model, bar, old)
{
    const max = Math.max(bar.max, 1);
    const fill = percent(bar.value, max);
    const overlays = [];

    if (model.overshield > 0)
        overlays.push({ className: 'lac-os', style: `width:${percent(model.overshield, max)}%` });

    if (model.burn > 0)
    {
        const width = Math.min(percent(model.burn, max), fill);
        if (width > 0)
            overlays.push({ className: 'lac-burn', style: `left:${fill - width}%;width:${width}%;${ambientDelay()}` });
    }

    const hpKind = old.hp !== undefined && bar.value < old.hp ? 'hpLoss' : 'hpGain';
    const osKind = old.overshield !== undefined && model.overshield < old.overshield ? 'osLoss' : 'osGain';
    return [...overlays, ...flashChunk(old.hp, bar.value, max, hpKind), ...flashChunk(old.overshield, model.overshield, max, osKind)];
}

function heatOverlays(model, bar, old)
{
    const max = Math.max(bar.max, 1);
    const fill = percent(bar.value, max);
    const overlays = bar.id === 'heat' && model.danger ? [{ className: 'lac-danger', style: '' }] : [];

    if (bar.id === 'heat' && model.infection > 0)
    {
        const width = Math.min(percent(model.infection, max), 100 - fill);
        if (width > 0)
            overlays.push({ className: 'lac-inf', style: `left:${fill}%;width:${width}%;${ambientDelay()}` });
    }

    let heatKind = '';
    if (bar.id === 'heat')
        heatKind = old.heat !== undefined && bar.value > old.heat ? 'heatUp' : 'heatDown';
    return [...overlays, ...flashChunk(old[bar.id], bar.value, max, heatKind)];
}

function barLine(bar, overlays, className, style = '')
{
    return { className, style, fill: percent(bar.value, Math.max(bar.max, 1)), color: bar.color, overlays };
}

function extraEntry(entry, old)
{
    const previous = old[`extra:${entry.id}`];
    if (!entry.segmented)
        return { line: barLine(entry, flashChunk(previous, entry.value, Math.max(entry.max, 1)), 'lac-extra', `flex-basis:${entry.width}%`) };

    const low = previous === undefined ? entry.value : Math.min(previous, entry.value);
    const high = previous === undefined ? entry.value : Math.max(previous, entry.value);
    const cells = [];

    for (let slot = 0; slot < entry.max; slot++)
    {
        const lit = slot < entry.value;
        const flashed = slot >= low && slot < high;
        cells.push({ className: `${lit ? 'on' : ''}${flashed ? ' fx-flash' : ''}`, style: lit ? `background:${escapeHtml(entry.color)}` : '' });
    }

    return { segs: true, width: entry.width, cells };
}

export function barHtml(card, old)
{
    const model = card.bar;
    if (!model)
        return '';

    const lostArmor = Math.max(0, (old.armor ?? model.armor) - model.armor);
    const gainedArmor = Math.max(0, model.armor - (old.armor ?? model.armor));
    const armorSlots = model.armor + lostArmor;

    const rows = model.rows.map(row =>
    {
        const pips = row.pips ? pipDots(row.pips, old[row.pips.id]) : (model.pipSlots ? { className: 'lac-dots', style: '', dots: [] } : null);
        if (!row.bar)
            return { pips };

        const isHp = row.bar.id === 'hp';
        const line = barLine(row.bar, isHp ? hpOverlays(model, row.bar, old) : heatOverlays(model, row.bar, old), isHp ? 'lac-hp' : 'lac-heat');
        let armor = null;

        if (isHp && armorSlots > 0)
            armor = { className: 'lac-armor', cells: [...repeated(model.armor - gainedArmor, ''), ...repeated(gainedArmor, 'fx-gain'), ...repeated(lostArmor, 'fx-crack')] };
        else if (armorSlots > 0)
            armor = { className: 'lac-armor is-spacer', cells: repeated(armorSlots, '') };
        return { pips, line, armor };
    });

    const extras = model.extras.map(line => line.map(entry => extraEntry(entry, old)));
    return renderLATemplateSync('carousel/bar.html', { flashOnly: card.flashOnly, pipcols: model.pipSlots || 0, rows, extras });
}

function activationGlyphs(card, laneColor, started)
{
    const glyphs = [];

    for (let index = 0; index < card.actsMax; index++)
    {
        if (card.active && index === card.actsValue)
        {
            glyphs.push({ kind: 'deactivate', click: card.owner, color: laneColor, dataKey: 'end', id: card.id, tooltip: localize('LANCERINITIATIVE.COMBAT.deactivateCombatantTurn') });
            continue;
        }

        const filled = index < card.actsValue;
        glyphs.push({ kind: 'activate', used: !filled, click: filled && started && !card.defeated, color: filled ? laneColor : null, dataKey: 'act', id: card.id, tooltip: localize('LANCERINITIATIVE.COMBAT.activateCombatantTurn') });
    }

    return glyphs;
}

function reactionBolt(card, previous)
{
    if (card.reaction === null)
        return null;

    const fx = previous === undefined || previous === card.reaction ? '' : (card.reaction ? ' fx-refresh' : ' fx-spend');
    const label = card.reaction ? 'LA.carousel.reaction.available' : 'LA.carousel.reaction.used';
    return { className: `cci cci-reaction lac-react ${card.reaction ? 'is-up' : 'is-spent'}${fx}${card.flashOnly ? ' flash-only' : ''}`, tooltip: localize(label), ring: fx === ' fx-spend' };
}

function shakeClass(model, old)
{
    if (!model || !old)
        return '';

    const now = {};

    for (const row of model.rows)
    {
        if (row.pips)
            now[row.pips.id] = row.pips.value;
        if (row.bar)
            now[row.bar.id] = row.bar.value;
    }

    const dropped = id => old[id] !== undefined && now[id] !== undefined && now[id] < old[id];
    if (dropped('structure') || dropped('stress'))
        return 'fx-shake-l';

    const heatUp = old.heat !== undefined && now.heat !== undefined && now.heat > old.heat;
    const shieldLost = old.overshield !== undefined && model.overshield < old.overshield;
    return dropped('hp') || heatUp || shieldLost ? 'fx-shake-s' : '';
}

function statusCap(size, active)
{
    const tile = size * 0.16 + 2;
    const gap = 3;
    return Math.max(2, Math.floor((size * (active ? 1.45 : 1.25) - 12 + gap) / (tile + gap)));
}

function statusRow(card, size)
{
    const cap = statusCap(size, card.active);
    if (card.statuses.length <= cap)
        return { statuses: card.statuses, moreStatuses: null };
    return { statuses: card.statuses.slice(0, cap - 1), moreStatuses: { index: cap - 1, count: card.statuses.length - cap + 1 } };
}

function depChip(group)
{
    const count = group.tokenIds.length;
    const down = group.state === 'down';

    return {
        classes: ['lac-dep', group.state === 'used' ? 'is-used' : '', down ? 'is-down' : '', group.hidden ? 'is-hidden' : ''].filter(Boolean).join(' '),
        tokens: group.tokenIds.join(','),
        first: group.tokenIds[0],
        label: count > 1 ? `${group.name} ×${count}` : group.name,
        art: group.art,
        down,
        count: count > 1 ? count : 0,
        hpShown: group.hpShown && !down,
        hp: percent(group.hp, group.hpMax),
    };
}

function depsSummary(deps)
{
    const tokens = deps.flatMap(group => group.tokenIds);
    const lead = depChip(deps[0]);

    return {
        classes: `${lead.classes} lac-dep-sum`,
        tokens: tokens.join(','),
        first: tokens[0],
        label: deps.map(group => depChip(group).label).join(', '),
        art: lead.art,
        down: lead.down,
        count: tokens.length > 1 ? tokens.length : 0,
    };
}

function depsRow(card, size)
{
    if (!card.deps?.length)
        return null;

    const summary = depsSummary(card.deps);
    const chip = size * 0.3;
    const cap = Math.max(1, Math.floor((size * (card.active ? 1.45 : 1.25) + 3) / (chip + 3)));

    if (card.deps.length <= cap)
        return { chips: card.deps.map(depChip), more: null, summary };

    const rest = card.deps.slice(cap - 1).flatMap(group => group.tokenIds);
    return { chips: card.deps.slice(0, cap - 1).map(depChip), more: { tokens: rest.join(','), first: rest[0], count: rest.length }, summary };
}

function cardButtons(card)
{
    const buttons = [];

    if (game.user.isGM)
    {
        buttons.push(
            { icon: 'fa-eye-slash', action: 'toggleHidden', tooltip: localize('COMBAT.ToggleVis') },
            { icon: 'fa-skull', action: 'toggleDefeated', tooltip: localize('COMBAT.ToggleDead') },
        );
    }

    if (card.canPing)
        buttons.push({ icon: 'fa-bullseye-arrow', action: 'ping', tooltip: localize('COMBAT.PingCombatant') });
    return buttons;
}

export function slotHtml(card, lane, { size, started, old, oldReaction, justActivated })
{
    const cols = card.actsMax >= 3 ? Math.ceil(Math.sqrt(card.actsMax)) : 0;
    const event = !!card.event;

    const slotClasses = [
        'lac-slot',
        card.active ? 'is-active' : '',
        !card.event && !card.defeated && card.actsValue === 0 && !card.active ? 'is-spent' : '',
        card.hidden ? 'is-hidden' : '',
        card.leaving ? 'is-leaving' : '',
        justActivated ? 'fx-activate' : '',
        shakeClass(card.bar, old),
    ].filter(Boolean).join(' ');

    const cardClasses = ['lac-card', card.active ? 'is-active' : '', card.defeated ? 'is-defeated' : ''].filter(Boolean).join(' ');

    return renderLATemplateSync('carousel/slot.html', {
        slotClasses,
        cardClasses,
        id: card.id,
        tokenId: card.tokenId,
        img: card.img,
        active: card.active,
        buttons: cardButtons(card),
        event,
        rounds: event && card.roundsLeft !== null ? { value: card.roundsLeft, tooltip: localizeFormat('LA.carousel.event.roundsLeft', { rounds: card.roundsLeft }) } : null,
        cols,
        glyphs: event ? [] : activationGlyphs(card, lane.color, started),
        reaction: event ? null : reactionBolt(card, oldReaction),
        leaving: card.leaving,
        leavingIcon: LEAVING_ICON,
        name: card.name,
        ...(event ? {} : statusRow(card, size)),
        bar: barHtml(card, old),
        deps: depsRow(card, size),
    });
}

function clockArcs(clock)
{
    const step = 360 / clock.max;
    const gap = Math.min(10, step * 0.22);
    const point = (degrees) =>
    {
        const radians = (degrees - 90) * Math.PI / 180;
        return `${(6 + 4.4 * Math.cos(radians)).toFixed(2)} ${(6 + 4.4 * Math.sin(radians)).toFixed(2)}`;
    };

    const arcs = [];
    for (let segment = 1; segment <= clock.max; segment++)
    {
        const start = (segment - 1) * step + gap / 2;
        const end = start + step - gap;
        arcs.push({ d: `M${point(start)}A4.4 4.4 0 ${end - start > 180 ? 1 : 0} 1 ${point(end)}`, stroke: segment <= clock.value ? clock.color : 'rgba(255,255,255,0.22)' });
    }
    return arcs;
}

function incomingCorner(card)
{
    if (card.roundsLeft <= 0)
        return { due: true, nowLabel: localize('LA.reinforcement.now') };
    if (!card.byClock)
        return { roundsLeft: card.roundsLeft };
    if (!card.clock)
        return { clockUnknown: true };
    return { clock: { arcs: clockArcs(card.clock), value: card.clock.value, max: card.clock.max } };
}

export function incomingSlotHtml(card)
{
    const vis = game.user.isGM && card.visibility !== 'exact'
        ? { state: card.visibility, icon: VISIBILITY_ICONS[card.visibility], tooltip: localize(`LA.reinforcement.visibility.${card.visibility}`) }
        : null;

    return renderLATemplateSync('carousel/incoming-slot.html', {
        slotClasses: ['lac-slot', 'lac-rf-in', card.roundsLeft <= 0 ? 'is-due' : ''].filter(Boolean).join(' '),
        id: card.id,
        known: card.known,
        img: card.img,
        ...incomingCorner(card),
        vis,
        editedTooltip: card.edited ? localize('LA.reinforcement.edited') : '',
        team: card.teamHidden ? { tooltip: localize(teamLabelKey('badge')), icon: teamHiddenIcon() } : null,
        step: game.user.isGM && !card.byClock ? { sooner: card.canSooner } : null,
        name: card.name,
    });
}

export function headHtml(lane, burnIndex, sweep)
{
    const glyphs = [];
    for (let index = 0; index < lane.actsMax; index++)
        glyphs.push({ used: index >= lane.actsLeft, burn: index === burnIndex });
    return renderLATemplateSync('carousel/head.html', { sweep, key: lane.key, name: lane.name, events: lane.events, glyphs });
}

function controlButton(action, icon, label, pressed = null)
{
    return { action, icon, label: localize(label), hasPressed: pressed !== null, pressed };
}

function reinforceButton(planned)
{
    return { ...controlButton('reinforce', 'fa-solid fa-parachute-box', 'LA.reinforcement.title', isReinforcementBarOpen()), wrap: true, count: planned };
}

function controlButtonsHtml(buttons)
{
    return renderLATemplateSync('carousel/control-buttons.html', { buttons });
}

export function foldButtonHtml(folded)
{
    return controlButtonsHtml([folded
        ? controlButton('fold', 'fa-solid fa-caret-down', 'LA.carousel.unfold')
        : controlButton('fold', 'fa-solid fa-caret-up', 'LA.carousel.fold')]);
}
export function sideButtonsHtml(started, planned = 0)
{
    const left = controlButtonsHtml([
        controlButton('delete', 'fa-solid fa-trash', 'COMBAT.Delete'),
        controlButton('reset', 'fa-solid fa-undo', 'COMBAT.InitiativeReset'),
        controlButton('previousTurn', 'fa-solid fa-chevron-left', 'COMBAT.TurnPrev'),
        controlButton('previousRound', 'fa-solid fa-chevrons-left', 'COMBAT.RoundPrev'),
    ]);

    const right = controlButtonsHtml([
        controlButton('addEvent', 'fa-solid fa-globe', 'LA.carousel.addEvent.title'),
        reinforceButton(planned),
        started ? controlButton('end', 'fa-solid fa-ban', 'COMBAT.End') : controlButton('begin', 'fa-solid fa-play', 'COMBAT.Begin'),
        controlButton('settings', 'fa-solid fa-cog', 'COMBAT.Settings'),
        controlButton('nextRound', 'fa-solid fa-chevrons-right', 'COMBAT.RoundNext'),
    ]);

    return { left, right };
}
