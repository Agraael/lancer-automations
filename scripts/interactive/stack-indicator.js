import { renderLATemplateSync } from '../tools/template-utils.js';

const HUD_ZONE_CARDS = '#hudzone > .la-info-card, #la-hudzone > .la-info-card';
const waitingBySource = new Map();
let flowChain = Promise.resolve();
let flowBodyDepth = 0;

export const getFlowChain = () => flowChain;
export const getFlowBodyDepth = () => flowBodyDepth;

export function stepFlowBody(delta)
{
    flowBodyDepth += delta;
}

export function setFlowChain(next)
{
    flowChain = next;
}

const isShown = element => element.offsetHeight > 0;

function drawBanner(slot, target, titles, noun)
{
    const existing = document.querySelector(`.la-card-queue-banner[data-slot="${slot}"]`);

    if (!target || titles.length === 0)
    {
        existing?.remove();
        return;
    }

    const holder = target.querySelector('.lancer-hud') ?? target;
    const banner = /** @type {HTMLElement} */ (existing ?? document.createElement('div'));

    banner.className = 'la-card-queue-banner';
    banner.dataset.slot = slot;
    banner.dataset.tooltip = titles.map((title, index) => `${index + 1}. ${title}`).join('<br>');
    banner.dataset.tooltipDirection = 'UP';
    banner.innerHTML = renderLATemplateSync('interactive/queue-banner.html', { count: titles.length, noun: `${noun}${titles.length === 1 ? '' : 's'}` });

    if (banner.parentElement !== holder)
        holder.prepend(banner);
}

export function renderStackIndicator()
{
    const cards = /** @type {any[]} */ ([...document.querySelectorAll(HUD_ZONE_CARDS)]).filter(card => !card._laClosing);
    const tools = cards.filter(card => !card._laPrompt);
    const prompts = cards.filter(card => card._laPrompt);
    const hiddenTitles = list => list.filter(card => !isShown(card)).map(card => card._laCardTitle || 'Card');
    const hudFront = [...document.querySelectorAll('.lancer-hud')].findLast(hud => !hud.closest('.la-info-card') && isShown(hud));
    const flowFront = hudFront ?? prompts.findLast(isShown) ?? null;
    const toolFront = tools.findLast(isShown) ?? null;
    const hiddenTools = hiddenTitles(tools);
    const hiddenPrompts = hiddenTitles(prompts);

    drawBanner('card', toolFront, [...hiddenTools, ...(waitingBySource.get('cards') ?? [])], 'card');
    drawBanner('hud', flowFront, [...hiddenPrompts, ...(waitingBySource.get('flows') ?? []), ...(waitingBySource.get('flowCards') ?? [])], 'flow');
}

export function setStackWaiting(source, titles, render = true)
{
    waitingBySource.set(source, titles);
    if (render)
        renderStackIndicator();
}
