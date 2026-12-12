/*global console, game, Dialog, canvas, $, foundry */
import { AutomationManager, stringToAsyncFunction, ACTIVATION_TRIGGERS, declaredActionType } from "./automation-manager.js";
import { MODULE_ID } from "../tools/constants.js";
import { hasReactionAvailable } from "../tools/misc-tools.js";
import { runInFlowBody } from "./flow-queue.js";
import { localize, localizeFormat } from "../tools/string-utils.js";
import { renderLATemplateSync } from "../tools/template-utils.js";
import { htmlToElement } from "../tools/dom-utils.js";
import { getCornerStack } from "../tools/corner-stack.js";
import { TAPE_COLORS, tapeType } from "../tah/tape-colors.js";
import { playUiSound } from "../tah/sound.js";
import { getModuleSetting } from "../tools/settings-utils.js";
import "../interactive/hover-pan.js";

const LANE_ID = 'la-reaction-lane';
const UPLINK_ID = 'la-uplink-panel';
const CLOCKS_ID = 'la-world-clocks';
const LANE_MIN_OPEN = 120;
const LANE_ARRIVAL_MS = 1500;
const LANE_GROW_MS = 250;
const LANE_TILE_MS = 300;

let activeDetailPanel = null;
let selectedAutomationKey = null;
let laneEl = null;
let lanePainted = '';
let laneRows = [];
let laneOpen = null;
let laneFrame = 0;
let laneWatch = null;
/** @type {ReturnType<typeof setTimeout>|number} */
let laneTimer = 0;

function runCustomActivation({ activationType, source, triggerType, triggerData, token, item, activationName })
{
    if (activationType === "macro")
    {
        const macroName = source?.activationMacro;

        if (macroName)
        {
            const macro = game.macros.find(entry => entry.name === macroName);
            if (macro)
                return macro.execute({ triggerType, triggerData, reactorToken: token, item, activationName });
            else
                ui.notifications.warn(localizeFormat('LA.notify.macroNotFound', { name: macroName }));
        }
    }
    else if (activationType === "code")
    {
        const code = source?.activationCode;

        if (code)
        {
            const api = game.modules.get(MODULE_ID)?.api;

            const invoke = typeof code === 'function'
                ? () => code(triggerType, triggerData, token, item, activationName, api)
                : (typeof code === 'string'
                    ? () =>
                    {
                        const lid = item?.system?.lid;
                        const registryAutomations = lid ? AutomationManager.getAutomations(lid)?.reactions : null;

                        const sourceName = lid
                            ? `${lid}/${Math.max(0, registryAutomations?.indexOf(source) ?? 0)}/activation`
                            : `${activationName || 'activation'}/activation`;

                        const fn = stringToAsyncFunction(code, ["triggerType", "triggerData", "reactorToken", "item", "activationName", "api"], sourceName);
                        return fn(triggerType, triggerData, token, item, activationName, api);
                    }
                    : null);

            if (invoke)
            {
                return runInFlowBody(invoke).catch(error =>
                {
                    console.error(`lancer-automations | Error executing activation code:`, error);
                });
            }
        }
    }
}

export function activateAutomation(triggerType, triggerData, token, item, activationName, automation, isGeneral)
{
    // Silent code auto-activations show no UI, so don't steal control from the current token.
    const isSilentCode = automation?.autoActivate && automation?.activationType === 'code';
    if (!isSilentCode)
        token.control({ releaseOthers: true });

    if (item)
    {
        const lid = item.system?.lid;
        const reactionConfig = lid ? AutomationManager.getAutomations(lid) : null;
        const automationEntry = automation || reactionConfig?.reactions?.[0];

        const activationType = automationEntry?.activationType || "flow";
        const activationMode = automationEntry?.activationMode || "instead";

        const executeCustomActivation = () => runCustomActivation({
            activationType, source: automationEntry, triggerType, triggerData, token, item, activationName
        });

        const itemActivation = async () =>
        {
            const reactionPath = automationEntry?.reactionPath;
            let activationPath = null;

            if (reactionPath)
                activationPath = reactionPath.startsWith("system.") ? reactionPath : `system.${reactionPath}`;

            if (activationPath)
                await item.beginActivationFlow(activationPath);
            else if (item.system?.actions?.length > 0)
            {
                const actionIndex = item.system.actions.findIndex(action => action.activation === 'Reaction');
                const path = actionIndex >= 0 ? `system.actions.${actionIndex}` : 'system.actions.0';
                await item.beginActivationFlow(path);
            }
            else if (item.beginSystemFlow && item.system.type !== "Weapon" && !item.is_mech_weapon?.() && !item.is_pilot_weapon?.())
                await item.beginSystemFlow();
            else
            {
                const sendUnknownToChatFlow = game.lancer?.flows?.get("SendUnknownToChat");
                if (sendUnknownToChatFlow)
                {
                    new sendUnknownToChatFlow(item.uuid, {
                        title: item.name,
                        description: item.system.description,
                        trigger: item.system.trigger,
                        effect: item.system.effect,
                        onHit: item.system.on_hit,
                        onCrit: item.system.on_crit,
                        tags: item.system.tags
                    }).begin();
                }
                else
                    game.modules.get(MODULE_ID).api.executeSimpleActivation(token.actor, { title: item.name, action: { name: item.name } }, { item: item });
            }
        };

        // Re-activating the same item that triggered us would loop via onActivation/onInitActivation.
        const wouldRecurse = ACTIVATION_TRIGGERS.has(triggerType)
            && triggerData?.item?.uuid
            && triggerData.item.uuid === item?.uuid;

        const recurseGuardMatters = activationType === "flow"
            || ((activationType === "macro" || activationType === "code") && activationMode !== "instead");

        if (wouldRecurse && recurseGuardMatters)
            console.warn(`lancer-automations | Skipping itemActivation for "${item?.name}" to avoid onActivation recursion (automation on same item). Using macro/code activation only.`);

        if (activationType === "none")
        { /* empty */ }
        else if (activationType === "flow")
        {
            if (wouldRecurse)
                return;
            return itemActivation();
        }
        else if (activationType === "macro" || activationType === "code")
        {
            if (activationMode === "instead" || wouldRecurse)
                return executeCustomActivation();
            else
            {
                const itemActivationResult = itemActivation();
                const customActivationResult = executeCustomActivation();

                if (itemActivationResult instanceof Promise || customActivationResult instanceof Promise)
                    return Promise.all([itemActivationResult || Promise.resolve(), customActivationResult || Promise.resolve()]).then(([, custom]) => custom);
            }
        }
    }
    else
    {
        const actor = token.actor;
        const registryEntry = AutomationManager.getGeneralAutomation(activationName);
        const generalAutomation = (registryEntry && !Array.isArray(registryEntry.reactions)) ? registryEntry : (automation || registryEntry);

        const actionType = declaredActionType(generalAutomation);

        const activationType = generalAutomation?.activationType || "flow";
        const activationMode = generalAutomation?.activationMode || "after";

        const executeCustomActivation = () => runCustomActivation({
            activationType, source: generalAutomation, triggerType, triggerData, token, item: null, activationName
        });

        const showChatActivation = async () =>
        {
            if (!actor)
            {
                console.warn(`lancer-automations | "${activationName}": a scene reactor has no actor to post a flow for, use activation type code or none.`);
                return;
            }

            let flowData;

            if (generalAutomation?.onlyOnSourceMatch && triggerData?.actionData)
            {
                const actionData = triggerData.actionData;
                flowData = {
                    title: actionData.title || activationName,
                    action: {
                        name: actionData.action?.name || activationName,
                        activation: actionData.action?.activation || actionType
                    },
                    detail: actionData.detail || "No description"
                };
            }
            else
            {
                const triggerText = generalAutomation?.triggerDescription || "No trigger description";
                const effectText = generalAutomation?.effectDescription || "No effect description";
                flowData = {
                    title: activationName,
                    action: {
                        name: activationName,
                        activation: actionType
                    },
                    detail: localizeFormat('LA.reaction.triggerEffectDetail', { trigger: triggerText, effect: effectText })
                };
            }

            await game.modules.get(MODULE_ID).api.executeSimpleActivation(actor, flowData);
        };

        const wouldRecurse = ACTIVATION_TRIGGERS.has(triggerType) && triggerData?.actionName === activationName;

        if (activationType === "none")
        { /* empty */ }
        else if (activationType === "flow")
        {
            if (wouldRecurse)
                return;
            return showChatActivation();
        }
        else if (activationType === "macro" || activationType === "code")
        {
            if (activationMode === "instead" || wouldRecurse)
                return executeCustomActivation();
            else
            {
                const chatActivationResult = showChatActivation();
                const customActivationResult = executeCustomActivation();

                if (chatActivationResult instanceof Promise || customActivationResult instanceof Promise)
                    return Promise.all([chatActivationResult || Promise.resolve(), customActivationResult || Promise.resolve()]).then(([, custom]) => custom);
            }
        }
    }

}

export function displayAutomationPopup(triggerType, triggeredAutomations)
{
    let added = false;

    for (const entry of [...triggeredAutomations].reverse())
    {
        if ((!entry.isGeneral && !entry.item) || (isReactionRow(entry) && !hasReactionAvailable(entry.token.actor ?? entry.token)))
            continue;

        const key = `${entry.token.id}|${entry.isGeneral ? 'general' : entry.item?.id ?? ''}|${entry.reactionName}`;
        laneRows = laneRows.filter(row => row.key !== key);
        laneRows.unshift({ key, entry, triggerType: entry.triggerType ?? triggerType, arrived: performance.now() });
        added = true;
    }

    if (added)
        renderLane();
}

function closeDetailPanel()
{
    laneEl?.querySelector('.la-rx-strip--selected')?.classList.remove('la-rx-strip--selected');

    if (activeDetailPanel)
    {
        activeDetailPanel.animate(
            { opacity: 0, left: '-=20px' },
            150,
            function ()
            {
                $(this).remove();
            }
        );
        activeDetailPanel = null;
        selectedAutomationKey = null;
        scheduleLaneFit();
    }
}

const DETAIL_TYPE_PILLS = {
    'Reaction': { kind: 'reaction', icon: 'fa-bolt' },
    'Free Action': { kind: 'free', icon: 'fa-check' },
};

function showDetailPanel(row, rowEl)
{
    const automationData = row.entry;
    const { triggerData } = automationData;
    const isGeneral = automationData.isGeneral || false;
    const item = isGeneral ? null : automationData.item;
    const automationKey = row.key;

    if (selectedAutomationKey === automationKey)
    {
        closeDetailPanel();
        return;
    }

    if (activeDetailPanel)
    {
        activeDetailPanel.remove();
        activeDetailPanel = null;
    }

    selectedAutomationKey = automationKey;

    let triggerText = "";
    let effectText = "";
    let panelActivationName = "Unknown";
    let actionType = "Automation";
    let frequency = "1/Round";

    if (isGeneral)
    {
        panelActivationName = automationData.reactionName;
        const generalAutomation = automationData.reaction ?? AutomationManager.getGeneralAutomation(automationData.reactionName) ?? null;

        if (generalAutomation?.onlyOnSourceMatch && triggerData?.actionData)
        {
            const actionData = triggerData.actionData;

            if (actionData.action)
            {
                triggerText = generalAutomation?.triggerDescription || actionData.action.trigger || "";
                effectText = generalAutomation?.effectDescription || actionData.detail || actionData.action.detail || "";
            }
            else
            {
                triggerText = generalAutomation?.triggerDescription || "";
                effectText = generalAutomation?.effectDescription || actionData.detail || "";
            }
        }
        else
        {
            triggerText = generalAutomation?.triggerDescription || "";
            effectText = generalAutomation?.effectDescription || "";
        }

        actionType = declaredActionType(generalAutomation);
        frequency = generalAutomation?.frequency || "1/Round";
    }
    else if (item)
    {
        const lid = item.system?.lid;
        const reactionConfig = lid ? AutomationManager.getAutomations(lid) : null;

        const specificAutomation = automationData?.reaction;
        const automationEntry = specificAutomation || reactionConfig?.reactions?.[0];

        const reactionPath = automationEntry?.reactionPath || "system";
        actionType = declaredActionType(automationEntry);
        frequency = automationEntry?.frequency || "1/Round";

        const resolvePath = (obj, path) =>
        {
            if (!path)
                return undefined;

            const cleanPath = path.replaceAll(/\[(\d+)\]/g, '.$1').replace(/^\./, '');

            let resolved = foundry.utils.getProperty(obj, cleanPath);
            if (resolved !== undefined)
                return resolved;

            if (!cleanPath.startsWith("system."))
                resolved = foundry.utils.getProperty(obj, `system.${cleanPath}`);
            return resolved;
        };

        const resolvedData = resolvePath(item, reactionPath);
        const rootSystem = item.system;

        if (typeof resolvedData === 'string')
        {
            triggerText = resolvedData;

            if (rootSystem?.effect || rootSystem?.on_hit || rootSystem?.on_crit)
                effectText = rootSystem.effect || rootSystem.on_hit || rootSystem.on_crit;
        }
        else if (typeof resolvedData === 'object' && resolvedData !== null)
        {
            triggerText = resolvedData.trigger || resolvedData.description || "";

            effectText = resolvedData.effect || resolvedData.on_hit || resolvedData.on_crit || resolvedData.detail || rootSystem?.effect || rootSystem?.on_hit || rootSystem?.on_crit || "";
        }
        else
        {
            if (rootSystem?.effect || rootSystem?.on_hit || rootSystem?.on_crit)
                effectText = rootSystem.effect || rootSystem.on_hit || rootSystem.on_crit;
        }

        if (automationEntry?.triggerDescription)
            triggerText = automationEntry.triggerDescription;
        if (automationEntry?.effectDescription)
            effectText = automationEntry.effectDescription;

        panelActivationName = item.name;
    }

    const pill = DETAIL_TYPE_PILLS[actionType] ?? { kind: 'other', icon: 'fa-play' };

    const html = renderLATemplateSync('activations/reminder-detail.html', {
        name: panelActivationName,
        trigger: triggerText,
        effect: effectText,
        frequency,
        typeKind: pill.kind,
        typeIcon: pill.icon,
        typeLabel: actionType,
    });

    document.body.insertAdjacentHTML('beforeend', html);
    activeDetailPanel = $(document.body.lastElementChild);

    laneEl.querySelector('.la-rx-strip--selected')?.classList.remove('la-rx-strip--selected');
    rowEl.classList.add('la-rx-strip--selected');

    const rowRect = rowEl.getBoundingClientRect();
    const laneRect = laneEl.getBoundingClientRect();

    activeDetailPanel.css({
        top: `${Math.max(10, Math.min(rowRect.top, window.innerHeight - activeDetailPanel.outerHeight() - 10))}px`,
        left: `${Math.max(10, laneRect.left - activeDetailPanel.outerWidth() - 10)}px`
    });

    activeDetailPanel.animate(
        { opacity: 1 },
        200
    );

    activeDetailPanel.find('.detail-close').click(closeDetailPanel);
}

async function useReminder(row)
{
    const { entry } = row;
    const token = entry.token;

    removeLaneRows(other => other === row);

    if (isReactionRow(entry) && !hasReactionAvailable(token))
    {
        ui.notifications.warn(localizeFormat('LA.notify.noReactionAvailable', { name: token.name }));
        pruneExhaustedReactors();
        return;
    }

    const item = entry.isGeneral ? null : entry.item;
    const activationName = item ? item.name : entry.reactionName;

    const automation = item
        ? entry.reaction || AutomationManager.getAutomations(item.system?.lid)?.reactions?.[0]
        : entry.reaction ?? AutomationManager.getGeneralAutomation(activationName) ?? null;

    await activateAutomation(row.triggerType, entry.triggerData, token, item, activationName, automation, !!entry.isGeneral);
    pruneExhaustedReactors();
}

let _trackerHook = null;

// The reaction is spent well after activateAutomation resolves, so the lane prunes on the tracker change itself.
function pruneExhaustedReactors()
{
    removeLaneRows(row => isReactionRow(row.entry) && !hasReactionAvailable(row.entry.token.actor ?? row.entry.token));
}

function isReactionRow(entry)
{
    return !entry.reaction || declaredActionType(entry.reaction) === 'Reaction';
}

function watchReactionTracker()
{
    if (_trackerHook !== null)
        return;
    _trackerHook = Hooks.on('updateActor', (_actor, changes) =>
    {
        if (foundry.utils.getProperty(changes, 'system.action_tracker.reaction') !== undefined)
            pruneExhaustedReactors();
    });
}

function unwatchReactionTracker()
{
    if (_trackerHook === null)
        return;
    Hooks.off('updateActor', _trackerHook);
    _trackerHook = null;
}

function laneKindIcon(entry)
{
    if (entry.isGeneral && entry.reaction?.onlyOnSourceMatch)
        return 'fas fa-angles-right la-rx-kind--action';

    return entry.isGeneral ? 'fas fa-globe la-rx-kind--general' : 'fas fa-eye la-rx-kind--item';
}

function laneSubLine(row)
{
    const { entry } = row;
    const custom = entry.triggerData?.reminderLine || localize(entry.reaction?.reminderLine);
    if (custom)
        return [entry.token.name, custom].join(' · ');

    const source = !entry.isGeneral && entry.reactionName !== entry.itemName ? entry.itemName : '';
    const trigger = (row.triggerType ?? '').replace('on', '').toUpperCase();
    return [entry.token.name, source, trigger].filter(Boolean).join(' · ');
}

const laneColor = entry => TAPE_COLORS[tapeType(declaredActionType(entry.reaction), '')] ?? TAPE_COLORS.other;

/**
 * @param {any} row
 * @param {{ index?: number, tokenId?: string }} [slot]
 * @param {number} [extra]
 */
function laneStripHtml(row, { index, tokenId } = {}, extra = 0)
{
    const { entry } = row;
    const button = String(entry.reaction?.reminderButton ?? '').trim();
    const now = performance.now();
    const fresh = now - (row.arrived ?? -Infinity) < LANE_ARRIVAL_MS;
    const growing = now - (row.openedAt ?? -Infinity) < LANE_GROW_MS;

    return renderLATemplateSync('activations/reminder-lane-strip.html', {
        selected: !extra && row.key === selectedAutomationKey,
        fresh,
        grown: growing && !fresh,
        since: fresh || growing ? Math.max(row.arrived, row.openedAt ?? -Infinity) : null,
        index,
        tokenId,
        color: laneColor(entry),
        img: entry.token.document.texture.src,
        icon: laneKindIcon(entry),
        name: entry.reactionName,
        extra,
        subline: laneSubLine(row),
        action: extra ? localize('LA.reaction.lane.open') : (button ? localize(button) : localize('LA.reaction.lane.use')),
        dismiss: localize('LA.reaction.lane.dismiss'),
    }).trim();
}

/**
 * @param {any} row
 * @param {{ index?: number, tokenId?: string }} [slot]
 * @param {number} [extra]
 */
function laneTileHtml(row, { index, tokenId } = {}, extra = 0)
{
    const fresh = performance.now() - (row.shrunkAt ?? -Infinity) < LANE_TILE_MS;

    return renderLATemplateSync('activations/reminder-lane-tile.html', {
        selected: !extra && row.key === selectedAutomationKey,
        fresh,
        since: fresh ? row.shrunkAt : null,
        index,
        tokenId,
        color: laneColor(row.entry),
        img: row.entry.token.document.texture.src,
        extra,
    }).trim();
}

const laneRowItem = (row, target, extra = 0) => ({ tile: !!row.tile, html: (row.tile ? laneTileHtml : laneStripHtml)(row, target, extra) });

const laneItem = index => laneRowItem(laneRows[index], { index });

function laneBodyHtml(items)
{
    const tiles = items.filter(item => item.tile).map(item => item.html).join('');
    const strips = items.filter(item => !item.tile).map(item => item.html).join('');

    return tiles ? `${strips}<div class="la-rx-tiles">${tiles}</div>` : strips;
}

function laneGroups()
{
    const groups = new Map();

    laneRows.forEach((row, index) =>
    {
        const tokenId = row.entry.token.id;
        if (!groups.has(tokenId))
            groups.set(tokenId, []);
        groups.get(tokenId).push(index);
    });

    return [...groups].map(([tokenId, indexes]) => ({ tokenId, indexes }));
}

function laneGroupItems(group)
{
    if (group.indexes.length === 1 || group.tokenId === laneOpen)
        return group.indexes.map(index => laneItem(index));

    return [laneRowItem(laneRows[group.indexes[0]], { tokenId: group.tokenId }, group.indexes.length - 1)];
}

function laneMoreHtml(rest)
{
    const count = rest.reduce((sum, group) => sum + group.indexes.length, 0);

    const text = rest.length === 1
        ? localizeFormat('LA.reaction.lane.moreOnToken', { count })
        : localizeFormat('LA.reaction.lane.moreOnTokens', { count, tokens: rest.length });

    return `<div class="la-rx-more" data-rx-more>${text}</div>`;
}

function laneHeadHtml(count = laneRows.length, open = laneOpen)
{
    if (count < 2)
        return '';

    return renderLATemplateSync('activations/reminder-lane-head.html', {
        count: localizeFormat('LA.reaction.lane.count', { count }),
        fold: open ? localize('LA.reaction.lane.fold') : '',
        clear: localize('LA.reaction.lane.clearAll'),
    }).trim();
}

export function automationLanePreview(rows)
{
    const lane = htmlToElement(`<div id="${LANE_ID}" class="la-rx-lane"></div>`);
    lane.innerHTML = laneHeadHtml(rows.length, null) + rows.map((row, index) => laneStripHtml(row, { index })).join('');
    return lane;
}

function sideFloor(rect)
{
    const huds = [...(document.getElementById('hudzone')?.children ?? [])]
        .map(child => child.getBoundingClientRect())
        .filter(hud => hud.left < rect.right && hud.right > rect.left);

    return Math.min(window.innerHeight - 16, ...huds.map(hud => hud.top - 8));
}

function laneRoom()
{
    if (laneEl.classList.contains('la-rx-lane--side'))
    {
        const rect = laneEl.getBoundingClientRect();
        const scale = laneEl.offsetWidth ? rect.width / laneEl.offsetWidth : 1;
        return (sideFloor(rect) - rect.top) / scale;
    }

    const stack = laneEl.parentElement;
    const gap = Number.parseFloat(getComputedStyle(stack).rowGap) || 0;
    const others = [...stack.children].filter(child => child !== laneEl && child.getClientRects().length);

    const used = others.reduce((sum, child) =>
    {
        const bar = child.id === CLOCKS_ID ? child.querySelector('.lau-bar') : null;
        return sum + gap + Math.min(child.offsetHeight, bar?.offsetHeight ?? child.offsetHeight);
    }, 0);

    return stack.clientHeight - used;
}

function paintLane(body)
{
    const html = laneHeadHtml() + body;

    if (html !== lanePainted)
    {
        laneEl.innerHTML = html;
        lanePainted = html;

        for (const animated of laneEl.querySelectorAll('[data-rx-since]'))
            animated.style.setProperty('--rx-age', `${performance.now() - Number(animated.dataset.rxSince)}ms`);
    }

    return laneEl.offsetHeight <= laneRoom() + 1;
}

function refreshLaneTiles()
{
    const delay = Number(getModuleSetting('reminderShrinkDelay', '15')) * 1000;
    const now = performance.now();
    let next = Infinity;

    clearTimeout(laneTimer);

    for (const row of laneRows)
    {
        if (row.key === selectedAutomationKey)
            continue;

        const due = (row.openedAt ?? row.arrived) + delay;
        const tile = delay > 0 && now >= due;

        if (tile && !row.tile)
            row.shrunkAt = now;
        row.tile = tile;

        if (delay > 0 && !tile)
            next = Math.min(next, due);
    }

    if (next < Infinity)
        laneTimer = setTimeout(scheduleLaneFit, next - now + 20);
}

function fitLane()
{
    refreshLaneTiles();

    const groups = laneGroups();
    const allRows = laneBodyHtml(laneRows.map((_row, index) => laneItem(index)));
    const groupedRows = shownGroups => laneBodyHtml(shownGroups.flatMap(group => laneGroupItems(group)));
    const sides = document.getElementById(UPLINK_ID) ? [false, true] : [false];

    laneEl.style.removeProperty('max-height');
    laneEl.classList.remove('la-rx-lane--side', 'la-rx-lane--open');

    if (paintLane(allRows))
    {
        if (laneOpen)
        {
            laneOpen = null;
            paintLane(allRows);
        }

        return;
    }

    if (laneOpen)
    {
        laneEl.classList.add('la-rx-lane--open');
        paintLane(laneOpen === 'more' ? allRows : groupedRows(groups));

        if (laneRoom() < LANE_MIN_OPEN && sides.length > 1)
            laneEl.classList.add('la-rx-lane--side');

        laneEl.style.maxHeight = `${Math.max(LANE_MIN_OPEN, laneRoom())}px`;
        return;
    }

    const forms = [groupedRows(groups)];

    for (let shown = groups.length - 1; shown >= 1; shown--)
        forms.push(groupedRows(groups.slice(0, shown)) + laneMoreHtml(groups.slice(shown)));

    for (const side of sides)
    {
        laneEl.classList.toggle('la-rx-lane--side', side);
        if ((side ? [allRows, ...forms] : forms).some(paintLane))
            return;
    }

    laneEl.classList.remove('la-rx-lane--side');
    paintLane(forms.at(-1));
}

function scheduleLaneFit()
{
    if (laneFrame)
        return;

    laneFrame = requestAnimationFrame(() =>
    {
        laneFrame = 0;
        if (laneEl?.isConnected)
            fitLane();
    });
}

function watchLaneRoom()
{
    if (laneWatch)
        return;

    const stack = getCornerStack();
    const sizes = new ResizeObserver(scheduleLaneFit);

    const observeSizes = () =>
    {
        sizes.disconnect();
        [stack, ...stack.children].forEach(node => sizes.observe(node));
    };

    const changes = new MutationObserver(() =>
    {
        observeSizes();
        scheduleLaneFit();
    });

    changes.observe(stack, { childList: true, attributes: true, attributeFilter: ['style'] });
    const chat = document.getElementById('chat-notifications');
    if (chat)
        changes.observe(chat, { attributes: true, attributeFilter: ['class'] });

    observeSizes();
    window.addEventListener('resize', scheduleLaneFit);
    laneWatch = { sizes, changes };
}

function unwatchLaneRoom()
{
    if (!laneWatch)
        return;

    laneWatch.sizes.disconnect();
    laneWatch.changes.disconnect();
    window.removeEventListener('resize', scheduleLaneFit);
    cancelAnimationFrame(laneFrame);
    laneFrame = 0;
    laneWatch = null;
}

function renderLane()
{
    if (selectedAutomationKey && !laneRows.some(row => row.key === selectedAutomationKey))
        closeDetailPanel();

    if (laneOpen && laneOpen !== 'more' && !laneRows.some(row => row.entry.token.id === laneOpen))
        laneOpen = null;

    if (!laneRows.length)
    {
        clearTimeout(laneTimer);
        unwatchLaneRoom();
        unwatchReactionTracker();
        laneEl?.remove();
        laneEl = null;
        laneOpen = null;
        return;
    }

    if (!laneEl?.isConnected)
    {
        unwatchLaneRoom();
        laneEl = htmlToElement(`<div id="${LANE_ID}" class="la-rx-lane"></div>`);
        lanePainted = '';
        laneEl.addEventListener('click', onLaneClick);
        laneEl.addEventListener('contextmenu', onLaneContext);
        getCornerStack().prepend(laneEl);
    }

    watchReactionTracker();
    watchLaneRoom();
    fitLane();
}

function removeLaneRows(predicate)
{
    const kept = laneRows.filter(row => !predicate(row));
    if (kept.length === laneRows.length)
        return;

    laneRows = kept;
    renderLane();
}

function clearLane()
{
    removeLaneRows(() => true);
}

function panToReactor(token)
{
    const placed = canvas.tokens?.get(token.id);
    if (!placed)
        return;

    placed.control({ releaseOthers: true });
    canvas.animatePan({ x: placed.center.x, y: placed.center.y, duration: 250 });
}

function onLaneClick(event)
{
    const target = event.target;

    if (target.closest('[data-rx-clear]'))
    {
        clearLane();
        return;
    }

    if (target.closest('[data-rx-fold]') || target.closest('[data-rx-more]'))
    {
        laneOpen = target.closest('[data-rx-more]') ? 'more' : null;
        renderLane();
        return;
    }

    const strip = target.closest('.la-rx-strip, .la-rx-tile');
    const tokenId = strip?.dataset.rxToken;
    const row = strip && !tokenId ? laneRows[Number(strip.dataset.rxIndex)] : null;
    const token = row?.entry.token ?? laneRows.find(other => other.entry.token.id === tokenId)?.entry.token;

    if (!token)
        return;

    if (target.closest('[data-rx-dismiss]'))
        removeLaneRows(other => (row ? other === row : other.entry.token.id === tokenId));
    else if (target.closest('[data-rx-pan]'))
        panToReactor(token);
    else if (!row)
    {
        laneOpen = tokenId;
        renderLane();
    }
    else if (row.tile)
    {
        row.openedAt = performance.now();
        renderLane();
    }
    else if (target.closest('[data-rx-use]'))
    {
        closeDetailPanel();
        useReminder(row);
    }
}

function onLaneContext(event)
{
    const strip = event.target.closest('.la-rx-strip[data-rx-index], .la-rx-tile[data-rx-index]');
    const row = strip ? laneRows[Number(strip.dataset.rxIndex)] : null;
    if (!row)
        return;

    event.preventDefault();
    playUiSound('details');
    showDetailPanel(row, strip);
}

Hooks.on('updateCombat', (combat, changed) =>
{
    if (!('turn' in changed || 'round' in changed))
        return;

    if ('round' in changed || combat.previous?.combatantId !== combat.current?.combatantId)
        clearLane();
});

Hooks.on('deleteCombat', () => clearLane());
Hooks.on('canvasReady', () => clearLane());

Hooks.on('lancer-automations.refreshReminderLane', () =>
{
    if (laneEl?.isConnected)
        renderLane();
});
