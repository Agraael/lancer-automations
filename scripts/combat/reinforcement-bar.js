import { MODULE_ID } from '../tools/constants.js';
import { localize, localizeFormat } from '../tools/string-utils.js';
import { htmlToElement } from '../tools/dom-utils.js';
import { renderLATemplateSync } from '../tools/template-utils.js';
import { WORLD_CLOCK_TONES, WorldClocksAPI, getWorldClocks } from '../tools/world-clocks.js';
import { VISIBILITIES, VISIBILITY_ICONS, scheduleReinforcement, scheduleTokens, teamHiddenIcon, teamLabelKey, teamShownIcon, trackReinforcementClock } from './reinforcements.js';
import { showDropPreview, clearDropPreview } from './reinforcement-markers.js';

const BAR_ID = 'la-reinforcement-bar';
const CAROUSEL_BUTTON = '[data-combat-action="reinforce"]';
const ARRIVE_MODES = ['round', 'clock'];
const CLOCK_SEGMENTS = [4, 6, 8];
const CLOCK_SHOWS = ['all', 'gm', 'hidden'];
const SELECTED_FACES = 6;

/**
 * @typedef {object} ClockForm
 * @property {string} name
 * @property {number} segments
 * @property {string} tone
 * @property {string} show
 * @property {boolean} tick
 */

/** @type {{ combatId: string, round: number, visibility: string, teamHidden: boolean, mode: string, clock: string|null, form: ClockForm|null, element: HTMLElement|null }|null} */
let bar = null;

const lastChoice = { visibility: 'exact', teamHidden: false };

/** @type {{ uuid: string, doc: TokenDocument|null, texture: PIXI.Texture|null }|null} */
let dragged = null;

let selectedFrame = 0;

export const isReinforcementBarOpen = () => !!bar;

const barCombat = () => (bar ? game.combats.get(bar.combatId) ?? null : null);

const openClocks = () => getWorldClocks().filter(clock => clock.value < clock.max);

const barClock = () => (bar?.mode === 'clock' ? openClocks().find(clock => clock.lid === bar.clock) ?? null : null);

function syncButtons()
{
    for (const button of document.querySelectorAll(CAROUSEL_BUTTON))
        button.setAttribute('aria-pressed', String(!!bar));
}

function roundTiming(state, current)
{
    return {
        label: localize('LA.reinforcement.bar.round'),
        atMin: state.round <= current + 1,
        value: state.round,
        inRounds: localizeFormat('LA.reinforcement.bar.inRounds', { count: state.round - current }),
    };
}

function clockTiming(state)
{
    return {
        options: openClocks().map(clock => ({ lid: clock.lid, selected: clock.lid === state.clock, name: clock.name || localize('LA.clocks.unnamed'), value: clock.value, max: clock.max })),
        aria: localize('LA.reinforcement.bar.clock'),
        formOpen: !!state.form,
        newLabel: localize('LA.reinforcement.bar.newClock'),
    };
}

function clockFormData(state)
{
    const form = state.form;
    const choice = (key, label, values, labelOf) => ({
        key,
        label: localize(label),
        options: values.map(value => ({ value, label: labelOf(value), selected: String(value) === String(form[key]) })),
    });

    return {
        title: localize('LA.reinforcement.bar.newClockTitle'),
        fields: [
            { key: 'name', label: localize('LA.common.name'), text: true, value: form.name },
            choice('segments', 'LA.reinforcement.bar.segments', CLOCK_SEGMENTS, String),
            choice('tone', 'LA.reinforcement.bar.color', WORLD_CLOCK_TONES, tone => localize(`LA.clocks.tone.${tone}`)),
            choice('show', 'LA.reinforcement.bar.show', CLOCK_SHOWS, show => localize(`LA.clocks.visibility.${show}`)),
        ],
        tick: form.tick,
        tickLabel: localize('LA.reinforcement.bar.tick'),
        createLabel: localize('LA.common.create'),
        cancelLabel: localize('LA.common.cancel'),
    };
}

function selectedTokens()
{
    return (canvas.tokens?.controlled ?? []).filter(token => token.actor && token.document?.parent);
}

function selectedRowData(tokens)
{
    return {
        faces: tokens.slice(0, SELECTED_FACES).map(token => ({ src: token.document.texture.src ?? '', name: token.name })),
        more: tokens.length > SELECTED_FACES ? tokens.length - SELECTED_FACES : 0,
        hint: localize('LA.reinforcement.bar.selectHint'),
        addLabel: localize('LA.reinforcement.bar.add'),
    };
}

function selectedRowHtml(tokens)
{
    return renderLATemplateSync('combat/reinforcement-selected.html', selectedRowData(tokens));
}

function barHtml(state, combat, selected = [])
{
    const visibility = state.visibility;
    const clockMode = state.mode === 'clock';

    return renderLATemplateSync('combat/reinforcement-bar.html', {
        barId: BAR_ID,
        title: localize('LA.reinforcement.bar.title'),
        modes: ARRIVE_MODES.map(mode => ({ mode, pressed: state.mode === mode, label: localize(`LA.reinforcement.bar.${mode}`) })),
        clock: clockMode ? clockTiming(state) : null,
        round: clockMode ? null : roundTiming(state, combat.round ?? 0),
        visibility: { icon: VISIBILITY_ICONS[visibility], label: localize(`LA.reinforcement.visibility.${visibility}`) },
        team: { pressed: !state.teamHidden, icon: state.teamHidden ? teamHiddenIcon() : teamShownIcon(), label: localize(teamLabelKey(state.teamHidden ? 'hidden' : 'shown')) },
        tourTip: localize('LA.configUi.startTour'),
        closeLabel: localize('LA.common.close'),
        selected: selectedRowData(selected),
        form: state.form ? clockFormData(state) : null,
    });
}

export function reinforcementBarPreview(state, round)
{
    return htmlToElement(barHtml(state, { round }));
}

function mountBar(element)
{
    const carousel = document.getElementById('la-carousel');
    if (carousel?.isConnected)
        carousel.after(element);
    else
        document.getElementById('ui-top')?.prepend(element);
}

function captureForm()
{
    const element = bar?.element;
    if (!bar?.form || !element)
        return;

    for (const input of /** @type {NodeListOf<HTMLInputElement>} */ (element.querySelectorAll('[data-form]')))
    {
        const key = input.dataset.form;
        if (key === 'tick')
            bar.form.tick = input.checked;
        else if (key === 'segments')
            bar.form.segments = Number(input.value);
        else
            bar.form[key] = input.value;
    }
}

function renderBar()
{
    const combat = barCombat();
    if (!combat)
    {
        closeReinforcementBar();
        return;
    }

    captureForm();
    bar.round = Math.max(bar.round, (combat.round ?? 0) + 1);
    if (bar.mode === 'clock' && !barClock())
        bar.clock = openClocks()[0]?.lid ?? null;

    const element = htmlToElement(barHtml(bar, combat, selectedTokens()));
    element.addEventListener('click', onBarClick);
    element.addEventListener('change', onBarChange);

    if (bar.element?.isConnected)
        bar.element.replaceWith(element);
    else
        mountBar(element);
    bar.element = element;
}

function refreshSelectedRow()
{
    cancelAnimationFrame(selectedFrame);
    selectedFrame = requestAnimationFrame(() =>
    {
        const row = bar?.element?.querySelector(':scope > .la-rf-bar-selected');
        if (row)
            row.replaceWith(htmlToElement(selectedRowHtml(selectedTokens())));
    });
}

async function addSelected()
{
    const combat = barCombat();
    const tokens = selectedTokens();
    if (!combat || !tokens.length)
        return;

    const clock = barClock();
    if (bar.mode === 'clock' && !clock)
    {
        ui.notifications.warn(localize('LA.reinforcement.bar.pickClock'));
        return;
    }

    await scheduleTokens(tokens, { round: bar.round, clock: clock?.lid ?? null, visibility: bar.visibility, teamHidden: bar.teamHidden, combat });
}

function stopPreview()
{
    dragged = null;
    clearDropPreview();
}

function closeReinforcementBar()
{
    bar?.element?.remove();
    bar = null;
    stopPreview();
    syncButtons();
}

function openReinforcementBar()
{
    if (!game.user.isGM)
    {
        ui.notifications.warn(localize('LA.reinforcement.gmOnly'));
        return;
    }

    const combat = game.combat;
    if (!combat)
    {
        ui.notifications.warn(localize('LA.notify.youMustBeInCombatToUse'));
        return;
    }

    bar = { combatId: combat.id, round: (combat.round ?? 0) + 1, visibility: lastChoice.visibility, teamHidden: lastChoice.teamHidden, mode: 'round', clock: null, form: null, element: null };
    renderBar();
    syncButtons();
}

export function toggleReinforcementBar()
{
    if (bar)
        closeReinforcementBar();
    else
        openReinforcementBar();
}

async function createClock()
{
    captureForm();
    const combat = barCombat();
    const form = bar?.form;
    if (!combat || !form)
        return;

    const lid = await WorldClocksAPI.createWorldClock(form.name.trim() || localize('LA.reinforcement.title'), { segments: form.segments, tone: form.tone, visibility: form.show });
    await trackReinforcementClock(lid, form.tick, combat);
    if (!bar)
        return;

    bar.mode = 'clock';
    bar.clock = lid;
    bar.form = null;
    renderBar();
}

function onBarClick(event)
{
    const control = event.target.closest('[data-action]');
    const action = control?.dataset.action;
    if (!bar || !action)
        return;

    if (action === 'close')
    {
        closeReinforcementBar();
        return;
    }

    if (action === 'createClock')
    {
        createClock();
        return;
    }

    if (action === 'addSelected')
    {
        addSelected();
        return;
    }

    if (action === 'tour')
    {
        import('../setup/tour.js').then(module => module.startTourAt('carousel-tour', 'reinforcement-intro'));
        return;
    }

    if (action === 'later')
        bar.round += 1;
    else if (action === 'sooner')
        bar.round -= 1;
    else if (action === 'visibility')
    {
        bar.visibility = VISIBILITIES[(VISIBILITIES.indexOf(bar.visibility) + 1) % VISIBILITIES.length];
        lastChoice.visibility = bar.visibility;
    }
    else if (action === 'team')
    {
        bar.teamHidden = !bar.teamHidden;
        lastChoice.teamHidden = bar.teamHidden;
    }
    else if (action === 'mode')
        bar.mode = control.dataset.mode;
    else if (action === 'newClock')
    {
        captureForm();
        bar.form = bar.form ? null : { name: localize('LA.reinforcement.title'), segments: CLOCK_SEGMENTS[0], tone: 'threat', show: 'all', tick: false };
    }
    else if (action === 'cancelClock')
        bar.form = null;
    renderBar();
}

function onBarChange(event)
{
    if (bar && event.target.dataset.field === 'clock')
        bar.clock = event.target.value;
}

async function loadDragged(item)
{
    const actor = await fromUuid(item.uuid);
    const doc = actor && canvas.scene ? await actor.getTokenDocument({}, { parent: canvas.scene }) : null;
    const src = doc?.texture.src;
    const texture = src ? await foundry.canvas.loadTexture(src).catch(() => null) : null;

    if (dragged !== item)
        return;
    item.doc = doc;
    item.texture = texture;
}

function onDragStart(event)
{
    stopPreview();
    if (!bar)
        return;

    const data = /** @type {any} */ (foundry.applications.ux.TextEditor.implementation.getDragEventData(event));
    if (data?.type !== 'Actor' || !data.uuid)
        return;

    dragged = { uuid: data.uuid, doc: null, texture: null };
    loadDragged(dragged);
}

function onDragOver(event)
{
    if (!bar || !dragged?.doc || !canvas.ready)
        return;

    const combat = barCombat();
    if (!combat || event.target !== canvas.app.view)
    {
        clearDropPreview();
        return;
    }

    const point = canvas.canvasCoordinatesFromClient({ x: event.clientX, y: event.clientY });
    const position = /** @type {any} */ (CONFIG.Token.objectClass)._getDropActorPosition(dragged.doc, point, { snap: !event.shiftKey });
    showDropPreview({ doc: dragged.doc, texture: dragged.texture, position, round: bar.round, clock: barClock()?.lid ?? null, visibility: bar.visibility, combat });
}

function onDropCanvasData(_canvas, data, event)
{
    const combat = barCombat();
    if (!combat || data.type !== 'Actor' || !canvas.dimensions.rect.contains(data.x, data.y))
        return true;

    stopPreview();
    const clock = barClock();
    if (bar.mode === 'clock' && !clock)
    {
        ui.notifications.warn(localize('LA.reinforcement.bar.pickClock'));
        return false;
    }

    scheduleReinforcement({
        actor: data.uuid,
        x: data.x,
        y: data.y,
        elevation: data.elevation ?? 0,
        round: bar.round,
        clock: clock?.lid ?? null,
        visibility: bar.visibility,
        teamHidden: bar.teamHidden,
        snap: !event.shiftKey,
        combat,
        scene: canvas.scene,
    });
    return false;
}

export function initReinforcementBar()
{
    Hooks.on('dropCanvasData', onDropCanvasData);

    Hooks.on('updateCombat', (combat, changed) =>
    {
        if (bar?.combatId === combat.id && 'round' in changed)
            renderBar();
    });

    Hooks.on('deleteCombat', (combat) =>
    {
        if (bar?.combatId === combat.id)
            closeReinforcementBar();
    });

    Hooks.on(`${MODULE_ID}.worldClocksChanged`, () =>
    {
        if (bar?.mode === 'clock')
            renderBar();
    });

    Hooks.on('controlToken', () =>
    {
        if (bar)
            refreshSelectedRow();
    });

    document.addEventListener('dragstart', onDragStart);
    document.addEventListener('dragover', onDragOver);
    document.addEventListener('dragend', stopPreview);
    document.addEventListener('drop', stopPreview);
}
