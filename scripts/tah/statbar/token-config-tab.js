import { isLancerActor as isLancerCombatant, resolvePilot } from '../../utils/lancer-token.js';
import * as altFlags from '../../integrations/alt-sheets-flags.js';
import {
    MODULE_ID,
    SETTING_AUTO_INJECT_TALENTS,
    VIS_ALL, VIS_OWNER, VIS_NONE, VIS_SCANNED, SHOW_ALWAYS, SHOW_HOVER,
    FLAG_HIDDEN, FLAG_DISABLED, FLAG_COMBAT_ONLY, FLAG_SHOW_MODE, FLAG_ROW_HEIGHT, FLAG_VIS_OUT_OF_COMBAT, FLAG_VIS_IN_COMBAT,
    FLAG_PILOT_STRESS, FLAG_EXTRAS, FLAG_TEMPLATES,
    DEFAULT_EXTRA_BAR_ICON,
} from './config.js';
import { isEnabled, statBarHidden, statBarDisabled, statBarCombatOnly, showsPilotStress, statBarRowHeight } from './rules.js';
import { _resetAutoInjectedExtras, _groupExtrasIntoLines, _defaultExtraBar, reinjectAutoBarsForActor } from './extras.js';
import { getModuleSetting } from '../../tools/settings-utils.js';
import { getLAFlag, setLAFlag } from '../../tools/flag-utils.js';
import { localize } from '../../tools/string-utils.js';
import { LADialog } from '../../tools/la-dialog.js';
import { renderLATemplateSync } from '../../tools/template-utils.js';

function _renderExtraBarRowHtml(entry, idx, overflow, collapsed)
{
    const valueSource = entry.valueSource ?? {};
    const maxSource = entry.maxSource ?? {};
    const stops = entry.color?.stops ?? ['#888888'];
    const summary = entry.label || (valueSource.kind === 'path' ? (valueSource.path || 'unset') : `${valueSource.value ?? 0}`);
    const vis = entry.visibility ?? (entry.ownerOnly === true ? 'owner' : entry.ownerOnly === false ? 'all' : 'scanned');

    return renderLATemplateSync('statbar/extra-bar-row.html', {
        collapsed,
        idx,
        id: entry.id,
        label: entry.label ?? '',
        labelPlaceholder: localize('LA.common.label'),
        summary,
        widthPct: entry.widthPct,
        overflow,
        visOwner: vis === 'owner',
        visScanned: vis === 'scanned',
        visAll: vis === 'all',
        layoutNewLine: entry.layoutMode === 'newLine',
        layoutSameLine: entry.layoutMode === 'sameLine',
        layoutStrip: entry.layoutMode === 'strip',
        valuePath: valueSource.kind === 'path',
        valueManual: valueSource.kind === 'manual',
        valueSourcePath: valueSource.path ?? '',
        valueSourceValue: valueSource.value ?? 0,
        maxPath: maxSource.kind === 'path',
        maxManual: maxSource.kind === 'manual',
        maxSourcePath: maxSource.path ?? '',
        maxSourceValue: maxSource.value ?? 1,
        segmented: entry.segmented,
        color: stops[0] ?? '#888888',
        icon: entry.icon ?? DEFAULT_EXTRA_BAR_ICON,
        defaultIcon: DEFAULT_EXTRA_BAR_ICON,
        showLabelInHint: entry.showLabelInHint,
        audioTextFeedback: entry.audioTextFeedback,
        autoKey: entry.autoKey,
        linkedItemUuid: entry.linkedItemUuid ?? '',
        uuidPlaceholder: localize('LA.extras.uuidPlaceholder'),
    });
}

function _bindExtraBarsUI(root, tokenDoc, app, storeOverride = null)
{
    const listEl = root.querySelector?.('[data-extras]');
    const addBtn = root.querySelector?.('.la-extra-bars-add');
    const formEl = root.querySelector?.('form') ?? root.closest?.('form') ?? root;

    if (!listEl || !addBtn || !formEl)
        return;

    // Default reads/writes FLAG_EXTRAS; callers pass storeOverride for prototype config.
    const store = storeOverride ?? {
        read: () => getLAFlag(tokenDoc,FLAG_EXTRAS) ?? [],
        write: (working) => setLAFlag(tokenDoc,FLAG_EXTRAS, working),
        onReset: () => _resetAutoInjectedExtras(tokenDoc),
    };

    // Working copy. Persisted on form submit.
    let workingExtras = foundry.utils.deepClone(store.read());

    // Per-id collapsed state. Existing rows start collapsed so the list is scannable.
    const collapsedIds = new Set(workingExtras.map(/** @type {any} */ entry => entry?.id).filter(Boolean));

    const computeOverflow = () =>
    {
        const lines = _groupExtrasIntoLines(workingExtras);
        // Mark every entry whose requested width pushed it onto a new line.
        const overflowing = new Set();
        let currentLine = null;

        for (const extra of workingExtras)
        {
            const widthPct = Math.max(1, Math.min(100, Number(extra?.widthPct) || 100));
            const breaks = !currentLine || extra?.layoutMode === 'newLine' || extra?.layoutMode === 'strip' || (currentLine.used + widthPct) > 100;

            if (breaks)
            {
                if (currentLine && extra?.layoutMode === 'sameLine' && (currentLine.used + widthPct) > 100)
                    overflowing.add(extra.id);
                currentLine = { used: 0 };
            }

            currentLine.used += widthPct;
        }

        void lines;
        return overflowing;
    };

    const rerender = () =>
    {
        const overflowing = computeOverflow();
        listEl.innerHTML = workingExtras.map((entry, i) => _renderExtraBarRowHtml(entry, i, overflowing.has(entry.id), collapsedIds.has(entry.id))).join('');
        bindRow();
        if (typeof app.setPosition === 'function')
            app.setPosition({ height: 'auto' });
    };

    const setField = (entry, field, value) =>
    {
        if (field.includes('.'))
            foundry.utils.setProperty(entry, field, value);
        else
            entry[field] = value;
    };

    const bindRow = () =>
    {
        listEl.querySelectorAll('.la-extra-bar-row').forEach(/** @type {any} */(rowEl) =>
        {
            const idx = Number(rowEl.dataset.idx);
            const entry = workingExtras[idx];

            if (!entry)
                return;

            rowEl.querySelectorAll('[data-field]').forEach(/** @type {any} */(input) =>
            {
                input.addEventListener('change', () =>
                {
                    const field = input.dataset.field;
                    let value;

                    if (input.type === 'checkbox')
                        value = input.checked;
                    else if (input.type === 'number')
                        value = Number(input.value) || 0;
                    else
                        value = input.value;
                    setField(entry, field, value);
                    // Re-render on changes that affect visibility of dependent fields.
                    if (field === 'valueSource.kind' || field === 'maxSource.kind'
                        || field === 'segmented'
                        || field === 'layoutMode' || field === 'widthPct')

                        rerender();

                });
                input.addEventListener('input', () =>
                {
                    // Live-update on color pickers so the saved value reflects the last pick.
                    if (input.type === 'color')
                        setField(entry, input.dataset.field, input.value);
                });
            });

            rowEl.querySelector('.la-extra-bar-del')?.addEventListener('click', async () =>
            {
                if (entry.autoKey?.startsWith('flag:'))
                {
                    const flagId = entry.autoKey.split(':')[2];
                    if (tokenDoc.actor && flagId)
                        await altFlags.setBarLink(tokenDoc.actor, flagId, false);
                }

                collapsedIds.delete(entry.id);
                workingExtras.splice(idx, 1);
                rerender();
            });

            // Icon path → live-update the preview img on input.
            const iconInput = /** @type {any} */ (rowEl.querySelector('input[data-field="icon"]'));
            const iconPreview = /** @type {any} */ (rowEl.querySelector('.la-extra-bar-icon-preview'));
            iconInput?.addEventListener('input', () =>
            {
                if (iconPreview)
                {
                    iconPreview.src = iconInput.value || DEFAULT_EXTRA_BAR_ICON;
                    iconPreview.classList.remove('la-extra-bar-icon-broken');
                }
            });

            // Icon picker button → open Foundry's FilePicker at the current icon (the LA icons folder by default).
            rowEl.querySelector('.la-extra-bar-icon-pick')?.addEventListener('click', () =>
            {
                const current = (entry.icon || DEFAULT_EXTRA_BAR_ICON);

                const fp = new FilePicker({
                    type: 'imagevideo',
                    current,
                    callback: (path) =>
                    {
                        entry.icon = path;
                        if (iconInput)
                            iconInput.value = path;

                        if (iconPreview)
                        {
                            iconPreview.src = path;
                            iconPreview.classList.remove('la-extra-bar-icon-broken');
                        }
                    },
                });

                fp.browse();
            });

            // Item picker → choose an Item from the actor or its pilot to link.
            rowEl.querySelector('.la-extra-bar-item-pick')?.addEventListener('click', async () =>
            {
                const actor = tokenDoc?.actor ?? tokenDoc?.parent?.actor;
                const pilot = resolvePilot(actor);
                const sources = [];

                if (actor)
                    sources.push({ label: actor.name ?? 'Actor', items: [...(actor.items?.values?.() ?? [])] });
                if (pilot && pilot !== actor)
                    sources.push({ label: `${pilot.name ?? 'Pilot'} (Pilot)`, items: [...(pilot.items?.values?.() ?? [])] });

                const groups = sources.filter(source => source.items.length).map(source => ({
                    label: source.label,
                    items: source.items.map(item => ({ uuid: item.uuid, name: item.name, type: item.type, selected: entry.linkedItemUuid === item.uuid })),
                }));

                const content = renderLATemplateSync('statbar/linked-item-picker.html', { groups });

                const picked = await LADialog.prompt({
                    title: localize('LA.dialogTitle.linkItemToExtraBar'),
                    content,
                    label: localize('LA.scan.link'),
                    callback: (/** @type {any} */ html) =>
                    {
                        const sel = (html?.find?.('select[name="uuid"]')?.[0]) ?? html?.querySelector?.('select[name="uuid"]');
                        return sel?.value ?? '';
                    },
                    rejectClose: false,
                });

                if (typeof picked === 'string')
                {
                    entry.linkedItemUuid = picked;
                    rerender();
                }
            });
            rowEl.querySelector('.la-extra-bar-item-clear')?.addEventListener('click', () =>
            {
                entry.linkedItemUuid = '';
                rerender();
            });

            rowEl.querySelector('.la-extra-bar-toggle')?.addEventListener('click', () =>
            {
                if (collapsedIds.has(entry.id))
                    collapsedIds.delete(entry.id);
                else
                    collapsedIds.add(entry.id);
                rerender();
            });

            // HTML5 drag/drop reorder: dragstart fires from the handle only.
            const dragHandle = rowEl.querySelector('.la-extra-bar-drag');

            if (dragHandle)
            {
                dragHandle.addEventListener('dragstart', (/** @type {any} */ ev) =>
                {
                    rowEl.classList.add('dragging');
                    ev.dataTransfer.effectAllowed = 'move';
                    ev.dataTransfer.setData('text/plain', String(idx));
                });
                dragHandle.addEventListener('dragend', () => rowEl.classList.remove('dragging'));
            }

            rowEl.addEventListener('dragover', (/** @type {any} */ ev) =>
            {
                ev.preventDefault();
                rowEl.classList.add('drag-over');
            });
            rowEl.addEventListener('dragleave', () => rowEl.classList.remove('drag-over'));
            rowEl.addEventListener('drop', (/** @type {any} */ ev) =>
            {
                ev.preventDefault();
                rowEl.classList.remove('drag-over');
                const from = Number(ev.dataTransfer.getData('text/plain'));
                const to = idx;

                if (Number.isFinite(from) && from !== to)
                {
                    const moved = workingExtras.splice(from, 1)[0];
                    workingExtras.splice(to, 0, moved);
                    rerender();
                }
            });
        });
    };

    addBtn.addEventListener('click', () =>
    {
        const entry = _defaultExtraBar();
        workingExtras.push(entry);
        collapsedIds.add(entry.id);
        rerender();
    });

    // Re-syncs auto bars from talents/templates, or wipes them when the world setting is off.
    const resetBtn = root.querySelector?.('.la-extra-bars-reset');
    resetBtn?.addEventListener('click', async () =>
    {
        const settingOn = !!getModuleSetting(SETTING_AUTO_INJECT_TALENTS);

        // Persist the in-memory edits first so user changes aren't blown away by races.
        try
        {
            await store.write(workingExtras);
        }
        catch (err)
        {
            console.warn(`${MODULE_ID} | reset auto: failed to persist current state`, err);
        }

        const ok = await store.onReset();

        if (!ok)
        {
            ui.notifications.warn(localize('LA.notify.resetFailedSeeTheConsole'));
            return;
        }

        // Pull the fresh array back into the editor and re-render.
        workingExtras = foundry.utils.deepClone(store.read());

        for (const entry of workingExtras)
        {
            if (entry?.id && entry.autoKey)
                collapsedIds.add(entry.id);
        }

        rerender();
        ui.notifications.info(settingOn
            ? 'Auto-injected bars re-synced.'
            : 'Auto-injected bars removed.');
    });

    // Persist on form submit. Foundry's submit fires before close.
    formEl.addEventListener('submit', () =>
    {
        // Defer so this runs after Foundry's own form-data extraction.
        Promise.resolve().then(() =>
        {
            try
            {
                store.write(workingExtras);
            }
            catch (err)
            {
                console.warn(`${MODULE_ID} | failed to persist extra bars`, err);
            }
        });
    }, true);

    rerender();
}

// Prototype-config store adapter. _tid round-trips the template id via the entry object.
function _makeActorTemplateStore(actor)
{
    return {
        read: () => (getLAFlag(actor,FLAG_TEMPLATES) ?? [])
            .map(/** @type {any} */ record => ({ ...(record.entry ?? {}), _tid: record.id })),
        write: async (entries) =>
        {
            const records = (entries ?? []).map(/** @type {any} */ entry =>
            {
                const { _tid, ...rest } = entry;
                return { id: _tid ?? foundry.utils.randomID(), entry: rest };
            });

            await setLAFlag(actor,FLAG_TEMPLATES, records);
            await reinjectAutoBarsForActor(actor);
        },
        onReset: async () =>
        {
            await reinjectAutoBarsForActor(actor);
            return true;
        },
    };
}

// Scene-token adapter: manuals promote to actor templates; actor-linked rows round-trip via tid.
function _makeSceneTokenStore(actor, tokenDoc)
{
    const actorSrc = `actor:${actor.id}`;

    const linkedActorTid = (autoKey) =>
    {
        if (typeof autoKey !== 'string' || !autoKey.startsWith('linked:'))
            return null;
        if (!autoKey.endsWith(`:${actorSrc}`))
            return null;
        return autoKey.split(':')[1] || null;
    };

    const initialArr = getLAFlag(tokenDoc,FLAG_EXTRAS) ?? [];

    const initiallyVisibleTids = new Set(
        initialArr.map(/** @type {any} */ entry => linkedActorTid(entry?.autoKey)).filter(Boolean),
    );

    return {
        read: () => getLAFlag(tokenDoc,FLAG_EXTRAS) ?? [],
        write: async (working) =>
        {
            const workingTids = new Set();
            const newManuals = [];
            const templateUpdates = new Map();
            const tokenRows = [];

            for (const entry of working ?? [])
            {
                if (!entry)
                    continue;

                if (!entry.autoKey)
                {
                    const { _tid, autoKey, ...rest } = entry;
                    newManuals.push(rest);
                    continue;
                }

                const tid = linkedActorTid(entry.autoKey);

                if (tid)
                {
                    workingTids.add(tid);
                    const { _tid, autoKey, id, linkedItemUuid, ...rest } = entry;
                    templateUpdates.set(tid, rest);
                    continue;
                }

                tokenRows.push(entry);
            }

            const existing = getLAFlag(actor,FLAG_TEMPLATES) ?? [];
            const merged = [];

            for (const record of existing)
            {
                const wasVisible = initiallyVisibleTids.has(record.id);
                const stillVisible = workingTids.has(record.id);

                if (wasVisible && !stillVisible)
                    continue;
                if (templateUpdates.has(record.id))
                    merged.push({ id: record.id, entry: templateUpdates.get(record.id) });
                else
                    merged.push(record);
            }

            for (const rest of newManuals)
                merged.push({ id: foundry.utils.randomID(), entry: rest });
            await setLAFlag(actor,FLAG_TEMPLATES, merged);
            await setLAFlag(tokenDoc,FLAG_EXTRAS, tokenRows);
            await reinjectAutoBarsForActor(actor);
        },
        onReset: () => _resetAutoInjectedExtras(tokenDoc),
    };
}

// Handler for both scene TokenConfig + prototype TokenConfig (v13 fires distinct hooks).
export function renderConfigHandler(app, html)
{
    if (!isEnabled())
        return;

    const isPrototype = app.isPrototype === true;
    const tokenDoc = app.token ?? app.object;
    const actor = app.actor ?? tokenDoc?.actor ?? tokenDoc?.parent;

    if (!isLancerCombatant(actor) || !tokenDoc)
        return;

    const root = html instanceof HTMLElement ? html : html?.[0];
    const tab = root?.querySelector?.('.tab[data-tab="resources"]');

    if (!tab)
        return;

    const hidden = statBarHidden(tokenDoc);
    const disabled = statBarDisabled(tokenDoc);
    const combatOnly = statBarCombatOnly(tokenDoc);
    const rowHeight = statBarRowHeight(tokenDoc);
    const visOut = getLAFlag(tokenDoc,FLAG_VIS_OUT_OF_COMBAT) ?? '';
    const visIn = getLAFlag(tokenDoc,FLAG_VIS_IN_COMBAT) ?? '';
    const showMode = getLAFlag(tokenDoc,FLAG_SHOW_MODE) ?? '';
    const isPilotActor = tokenDoc?.actor?.type === 'pilot';
    const pilotStress = showsPilotStress(tokenDoc);

    const options = (entries, current) => entries.map(([value, label]) => ({ value, label, selected: current === value }));
    const VIS_CHOICES = [['', 'Use world default'], [VIS_ALL, 'All'], [VIS_OWNER, 'Owners only'], [VIS_SCANNED, 'Owners + scanned'], [VIS_NONE, 'None']];
    const flag = (key) => `flags.${MODULE_ID}.${key}`;

    // Hidden bar1/bar2 fields so Foundry's submit handler doesn't crash.
    tab.innerHTML = renderLATemplateSync('statbar/config-tab.html', {
        bar1Attr: tokenDoc.bar1?.attribute ?? '',
        bar2Attr: tokenDoc.bar2?.attribute ?? '',
        names: {
            hidden: flag(FLAG_HIDDEN),
            disabled: flag(FLAG_DISABLED),
            combatOnly: flag(FLAG_COMBAT_ONLY),
            rowHeight: flag(FLAG_ROW_HEIGHT),
            visOut: flag(FLAG_VIS_OUT_OF_COMBAT),
            visIn: flag(FLAG_VIS_IN_COMBAT),
            showMode: flag(FLAG_SHOW_MODE),
            pilotStress: flag(FLAG_PILOT_STRESS),
        },
        hidden,
        disabled,
        combatOnly,
        rowHeight: rowHeight || '',
        visOut: options(VIS_CHOICES, visOut),
        visIn: options(VIS_CHOICES, visIn),
        showModes: options([['', 'Use world default'], [SHOW_HOVER, 'On hover'], [SHOW_ALWAYS, 'Always']], showMode),
        isPilotActor,
        pilotStress,
    });

    const storeOverride = isPrototype
        ? _makeActorTemplateStore(actor)
        : _makeSceneTokenStore(actor, tokenDoc);

    _bindExtraBarsUI(root, tokenDoc, app, storeOverride);
    if (typeof app.setPosition === 'function')
        app.setPosition({ height: 'auto' });
}
