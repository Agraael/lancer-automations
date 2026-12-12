import { getLAFlag, getLAFlags, setLAFlag } from '../tools/flag-utils.js';
import { removeExtraActions } from '../interactive/extra-actions.js';
import { unlinkBonusFromItem } from '../bonuses/genericBonuses.js';
import { checkOnInitAutomations, setupSignature } from './automation-engine.js';
import { LADialog } from '../tools/la-dialog.js';
import { localize, localizeFormat, escapeHtml } from '../tools/string-utils.js';

export function automationSetupOf(item)
{
    return {
        actions: (getLAFlag(item, 'extraActions') || []).filter((/** @type {any} */ action) => !action._addedViaExtrasUI),
        bonuses: (getLAFlag(item, 'bonusTemplates') || []).filter((/** @type {any} */ template) => template.addOptions?.addedViaUI === false),
        statuses: Array.from(item?.effects ?? []).filter((/** @type {any} */ effect) => getLAFlags(effect)?.isItemTemplate === true && getLAFlags(effect)?.addedViaUI === false),
    };
}

function setupSize(state)
{
    return state.actions.length + state.bonuses.length + state.statuses.length;
}

function hasSetup(item)
{
    return setupSignature(item) !== '' || setupSize(automationSetupOf(item)) > 0;
}

function setupToken(actor)
{
    return actor?.token?.object ?? actor?.getActiveTokens?.()?.[0] ?? null;
}

export function setupResetCounts(doc)
{
    const items = doc?.documentName === 'Item' ? [doc] : Array.from(doc?.items ?? []).filter(hasSetup);
    const totals = { items: items.length, actions: 0, bonuses: 0, statuses: 0 };

    for (const item of items)
    {
        const state = automationSetupOf(item);
        totals.actions += state.actions.length;
        totals.bonuses += state.bonuses.length;
        totals.statuses += state.statuses.length;
    }

    return totals;
}

const SPENT_FIELDS = ['uses', 'usesPerTurn', 'usesPerRound', 'loaded', 'charged'];

function spentStateOf(item)
{
    return new Map(automationSetupOf(item).actions.map(action => [action.name, Object.fromEntries(SPENT_FIELDS.filter(field => action[field] !== undefined).map(field => [field, action[field]]))]));
}

function withSpent(action, saved)
{
    const next = { ...action };

    for (const [field, value] of Object.entries(saved))
    {
        if (!(field in action))
            continue;
        next[field] = value && typeof value === 'object'
            ? { ...action[field], value: Math.min(Number(value.value) || 0, Number(action[field]?.max ?? value.value) || 0) }
            : value;
    }

    return next;
}

async function restoreSpentState(item, spent)
{
    const actions = getLAFlag(item, 'extraActions') || [];
    let changed = false;

    const next = actions.map(action =>
    {
        const saved = action._addedViaExtrasUI ? null : spent.get(action.name);
        if (!saved || !Object.keys(saved).length)
            return action;
        changed = true;
        return withSpent(action, saved);
    });

    if (changed)
        await setLAFlag(item, 'extraActions', next);
}

async function clearItemSetup(item)
{
    const state = automationSetupOf(item);
    if (state.actions.length)
        await removeExtraActions(item, (/** @type {any} */ action) => !action._addedViaExtrasUI);
    for (const template of state.bonuses)
        await unlinkBonusFromItem({ items: [item], templateId: template.id });
    if (state.statuses.length)
        await item.deleteEmbeddedDocuments('ActiveEffect', state.statuses.map(effect => effect.id));
}

export async function resetItemSetup(item, token = undefined)
{
    const spent = spentStateOf(item);
    await clearItemSetup(item);
    const runner = token === undefined ? setupToken(item?.parent) : token;
    if (!runner)
        return false;

    await checkOnInitAutomations(runner, item);
    await restoreSpentState(item, spent);
    return true;
}

export async function resetActorSetup(actor)
{
    actor = actor?.actor ?? actor;
    const items = Array.from(actor?.items ?? []).filter(hasSetup);
    const spent = new Map(items.map(item => [item.id, spentStateOf(item)]));
    for (const item of items)
        await clearItemSetup(item);

    const runner = setupToken(actor);
    if (!runner)
        return false;

    await checkOnInitAutomations(runner);
    for (const item of items)
        await restoreSpentState(item, spent.get(item.id));
    return true;
}

export async function resetChangedSetups(token)
{
    if (!token?.document?.actorLink || !token.actor?.isOwner)
        return;

    for (const item of token.actor.items)
    {
        const current = setupSignature(item);
        const stored = getLAFlag(item, 'setupSig');
        if (stored === current || (current === '' && stored === undefined))
            continue;
        if (!current && !setupSize(automationSetupOf(item)))
            continue;
        await resetItemSetup(item, token);
        if (!current)
            await setLAFlag(item, 'setupSig', '');
    }
}

export async function confirmSetupReset(doc)
{
    const isItem = doc?.documentName === 'Item';
    const counts = setupResetCounts(doc);
    const ok = await LADialog.confirm({
        title: localize('LA.dialogTitle.resetSetup'),
        content: `<p>${localizeFormat(isItem ? 'LA.setupReset.introItem' : 'LA.setupReset.introActor', { name: escapeHtml(doc.name) })}</p><p>${localizeFormat('LA.setupReset.counts', { actions: counts.actions, bonuses: counts.bonuses, statuses: counts.statuses })}</p>`,
    });
    if (!ok)
        return;

    const ran = isItem ? await resetItemSetup(doc) : await resetActorSetup(doc);
    ui.notifications.info(localizeFormat(ran ? 'LA.notify.setupResetDone' : 'LA.notify.setupResetNoToken', { name: doc.name }));
}
