import { MODULE_ID } from "../tools/constants.js";
import { escapeHtml } from "../tools/string-utils.js";
import { htmlToElement } from "../tools/dom-utils.js";
import { renderLATemplateSync } from "../tools/template-utils.js";
import { getItemDeployables } from "./extra-deployables.js";
import { resolveDeployable } from "./deployable-lookup.js";
import { laDetailPopup, laRenderDeployables } from "./detail-renderers.js";

const ACT_ICON = {
    Quick: 'cci cci-activation-quick',
    Full: 'cci cci-activation-full',
    Invade: 'cci cci-tech-quick',
    'Quick Tech': 'cci cci-tech-quick',
    'Full Tech': 'cci cci-tech-full',
    Reaction: 'cci cci-reaction',
    Protocol: 'cci cci-protocol',
    Free: 'cci cci-free-action'
};

const ACT_STYLE = {
    Quick: 'lancer-quick',
    Full: 'lancer-full',
    Invade: 'lancer-tech',
    'Quick Tech': 'lancer-tech',
    'Full Tech': 'lancer-tech',
    Reaction: 'lancer-reaction',
    Protocol: 'lancer-protocol',
    Free: 'lancer-free'
};

const ALT_COLOR = {
    Full: 'la-bckg-action--full',
    Quick: 'la-bckg-action--quick',
    Reaction: 'la-bckg-npc--reaction',
    Protocol: 'la-bckg-action--protocol',
    Free: 'la-bckg-action--free',
    'Full Tech': 'la-bckg-action--tech',
    'Quick Tech': 'la-bckg-action--tech',
    Invade: 'la-bckg-action--tech',
    Passive: 'la-bckg-repcap'
};

const ALT_LABEL = {
    Full: 'FULL ACTION',
    Quick: 'QUICK ACTION',
    Reaction: 'REACTION',
    Protocol: 'PROTOCOL',
    Free: 'FREE ACTION',
    'Full Tech': 'FULL TECH',
    'Quick Tech': 'QUICK TECH',
    Invade: 'INVADE'
};

const SHEET_ITEM_TYPE = { npc: 'npc_feature', mech: 'mech_weapon' };

const NATIVE_TARGET = {
    npc_feature: { card: '.card', body: ':scope > .lancer-body' },
    mech_weapon: { card: '.mech_weapon', body: ':scope > .lancer-body > .flexcol' }
};

function deployableChips(system, live, deployed)
{
    return [
        { label: 'ACTIVATE', activation: system.activation, key: 'activate', active: live },
        { label: 'DEACTIVATE', activation: system.deactivation, key: null, active: false },
        { label: 'RECALL', activation: system.recall, key: 'recall', active: live && deployed },
        { label: 'REDEPLOY', activation: system.redeploy, key: null, active: false }
    ].filter(chip => !!chip.activation);
}

function nativeChip(activation, label, active, dep = null, index = null)
{
    return {
        slug: `activation-${String(activation).trim().replace(/[:\\/\-\s]+/g, '-').toLowerCase()}`,
        style: ACT_STYLE[activation] ?? 'lancer-secondary',
        text: `${label ? `${label} - ` : 'USE '}${String(activation).toUpperCase()}`,
        icon: ACT_ICON[activation] ?? 'cci cci-free-action',
        active,
        dep,
        hasIndex: index !== null,
        index,
    };
}

function nativeEntry(entry, live)
{
    const system = entry.deployable.system;

    return {
        img: entry.deployable.img,
        name: String(entry.deployable.name ?? '').toUpperCase(),
        chips: deployableChips(system, live, entry.deployed).map(chip => nativeChip(chip.activation, chip.label, chip.active, chip.key)),
        detail: system.detail ?? '',
        actions: (system.actions ?? []).map((action, actionIndex) => ({
            icon: ACT_ICON[action.activation] ?? '',
            name: String(action.name ?? '').toUpperCase(),
            chip: nativeChip(action.activation, null, live && entry.deployed, 'action', actionIndex),
            detail: action.detail ?? '',
        })),
    };
}

const terminal = (text, extension, classes) => ({ text, extension, classes });

function altButton(chip)
{
    return {
        color: ALT_COLOR[chip.activation] ?? '',
        label: chip.label,
        active: chip.active,
        key: chip.key,
        terminal: terminal(chip.label, '.exe', '-padding1-r -padding0-tb -height5 -letterspacing0 la-text-header la-prmy-header'),
    };
}

function altAction(action, active)
{
    return {
        color: ALT_COLOR[action.activation] ?? '',
        active,
        icon: (ACT_ICON[action.activation] ?? 'cci cci-free-action').replace('cci ', ''),
        terminal: terminal(action.name ?? '', null, '-fontface-stylized'),
        label: ALT_LABEL[action.activation] ?? escapeHtml(String(action.activation ?? '').toUpperCase()),
        detail: action.detail ?? '',
    };
}

function altEntry(entry, live)
{
    const system = entry.deployable.system;
    return {
        name: entry.deployable.name ?? '',
        img: entry.deployable.img,
        buttons: deployableChips(system, live, entry.deployed).map(altButton),
        detail: system.detail ?? '',
        actions: (system.actions ?? []).map(action => altAction(action, live && entry.deployed)),
    };
}

function showPreview(entry, anchor)
{
    document.querySelector('.la-npc-deployable-popup')?.remove();
    const popup = laDetailPopup('la-npc-deployable-popup', entry.deployable.name ?? '', entry.deployable.system?.type ?? '', laRenderDeployables([entry.deployable]), 'system')[0];
    document.body.appendChild(popup);
    const rect = anchor.getBoundingClientRect();
    const left = Math.min(rect.right + 8, window.innerWidth - popup.offsetWidth - 8);
    const top = Math.min(rect.top, window.innerHeight - popup.offsetHeight - 8);
    popup.style.left = `${Math.max(8, left)}px`;
    popup.style.top = `${Math.max(8, top)}px`;
    popup.querySelector('.la-detail-close')?.addEventListener('click', () => popup.remove());
}

async function onDeployableClick(kind, actionIndex, entry, item, actor, anchor)
{
    const api = game.modules.get(MODULE_ID)?.api;

    if (kind === 'open')
    {
        if (entry.deployed)
            entry.deployable.sheet?.render(true);
        else
            showPreview(entry, anchor);
        return;
    }

    if (kind === 'activate')
        return api?.deployDeployable(actor, entry.lid, item, true);
    if (kind === 'recall')
        return api?.recallDeployable(actor.getActiveTokens?.()?.[0] ?? null);

    if (kind === 'action')
    {
        const action = entry.deployable.system?.actions?.[actionIndex];
        if (action)
            return api?.executeSimpleActivation(entry.deployable, { title: action.name, action, detail: action.detail ?? '' });
    }
}

function wireBlock(container, entries, item, actor)
{
    container.addEventListener('click', event =>
    {
        const target = /** @type {HTMLElement} */ (event.target)?.closest?.('[data-la-dep]');
        const block = target?.closest('[data-la-entry]');

        if (!target || !block)
            return;
        event.preventDefault();
        event.stopPropagation();
        const entry = entries[Number(/** @type {HTMLElement} */ (block).dataset.laEntry)];
        if (entry)
            onDeployableClick(/** @type {HTMLElement} */ (target).dataset.laDep, Number(/** @type {HTMLElement} */ (target).dataset.index), entry, item, actor, target);
    });
}

function injectNative(root, item, entries, live)
{
    const target = NATIVE_TARGET[item.type];
    const card = root.querySelector(`${target.card}[data-uuid="${item.uuid}"]`);
    const body = card?.querySelector(target.body);

    if (!body)
        return null;
    card.querySelector(':scope .la-npc-deployables')?.remove();
    const container = htmlToElement(renderLATemplateSync('actor-sheet/npc-deployables-native.html', { entries: entries.map(entry => nativeEntry(entry, live)) }));
    const tags = body.querySelector(':scope > .compact-tag-row');
    body.insertBefore(container, tags ?? null);
    return container;
}

function injectAlt(root, item, entries, live)
{
    const row = root.querySelector(`.la-collapsegroup.${item.type}[data-uuid="${item.uuid}"]`);
    const generated = row?.querySelector(':scope > .la-collapsegroup__wrapper > .la-collapsecontent > .la-generated');

    if (!generated)
        return null;
    generated.querySelector(':scope > .la-npc-deployables')?.remove();
    const container = htmlToElement(renderLATemplateSync('actor-sheet/npc-deployables-alt.html', { entries: entries.map(entry => altEntry(entry, live)) }));
    const tags = generated.querySelector(':scope > details.weapon_mod, :scope > .la-flexrow.-wrapwrap');
    generated.insertBefore(container, tags ?? null);
    return container;
}

export async function injectNpcDeployables(app, html)
{
    const actor = app?.actor;
    const itemType = SHEET_ITEM_TYPE[actor?.type];
    if (!itemType)
        return;

    const root = app.element?.[0] ?? (html instanceof HTMLElement ? html : html?.[0]);
    if (!root)
        return;

    const isAlt = root.classList.contains('la-common');
    const live = !!actor.isOwner;

    for (const item of actor.items)
    {
        if (item.type !== itemType)
            continue;

        const keys = getItemDeployables(item, actor);
        if (!keys.length)
            continue;

        const entries = [];

        for (const lid of keys)
        {
            const { deployable, source } = await resolveDeployable(lid, actor, item);
            if (deployable)
                entries.push({ lid, deployable, deployed: source === 'actor' });
        }

        if (!entries.length || !root.isConnected)
            continue;

        const container = isAlt ? injectAlt(root, item, entries, live) : injectNative(root, item, entries, live);
        if (container)
            wireBlock(container, entries, item, actor);
    }
}
