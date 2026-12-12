/*global $, game, ui, saveDataToFile */

import { AutomationManager, clearScriptCache } from "./automation-manager.js";
import { getModuleSetting, getExternalSetting } from "../tools/settings-utils.js";
import { escapeHtml as esc, localize, localizeFormat } from "../tools/string-utils.js";
import { cancelButton } from "../tools/dialog-utils.js";
import { LADialog } from "../tools/la-dialog.js";
import { renderLATemplate } from "../tools/template-utils.js";

const { ApplicationV2 } = foundry.applications.api;

function renderIo(name, context)
{
    return renderLATemplate(`import-export/${name}.html`, context, ['pick-section', 'select-all-bar', 'pack-row'].map(partial => `import-export/${partial}.html`));
}

export class AutomationExport extends ApplicationV2
{
    async render()
    {
        AutomationManager.exportAutomations();
        return this;
    }
}

export class AutomationImport extends ApplicationV2
{
    async render()
    {
        new LADialog({
            title: localize('LA.dialogTitle.importConfiguration'),
            content: await renderIo('file-form', { label: localize('LA.reactionImport.selectJsonFile'), name: 'importFile' }),
            buttons: {
                next: {
                    icon: '<i class="fas fa-file-import"></i>',
                    label: localize("LA.common.open"),
                    callback: async (html) =>
                    {
                        const fileInput = /** @type {HTMLInputElement} */ (html.find('input[name="importFile"]')[0]);

                        if (!fileInput.files.length)
                        {
                            ui.notifications.warn(localize('LA.notify.pleaseSelectAFileToImport'));
                            return;
                        }

                        try
                        {
                            const text = await fileInput.files[0].text();
                            const data = JSON.parse(text);
                            await AutomationManager.dropWorldStateSettings(data);
                            await openImportSummary(data);
                        }
                        catch (e)
                        {
                            ui.notifications.error(localizeFormat('LA.notify.parseFileFailed', { error: e.message }));
                        }
                    }
                },
                cancel: cancelButton()
            },
            default: "next"
        }, { width: 400, classes: ['lancer-dialog-base'] }).render(true);
        return this;
    }
}

function formatValue(value)
{
    if (value === null || value === undefined)
        return { empty: true, text: '—' };
    if (typeof value === 'object')
        return { code: true, text: JSON.stringify(value) };
    return { code: true, text: String(value) };
}

async function openImportSummary(data)
{
    const itemReactions = data.itemReactions ?? {};
    const generalReactions = data.generalReactions ?? {};
    const startupScripts = Array.isArray(data.startupScripts) ? data.startupScripts : [];
    const settings = data.settings ?? {};
    const externalSettings = data.externalSettings ?? {};

    const section = (id, label, rows) => ({ sectionClass: 'la-imp-sec', attr: 'section', id, allClass: 'la-imp-section-all', label, count: rows.length, rows: rows.filter(Boolean) });

    const itemRows = Object.entries(itemReactions).map(([lid, group]) =>
    {
        const automations = (group?.reactions || []).filter(reaction => Object.keys(reaction).length !== 1 || reaction.enabled === undefined);
        const names = automations.map(reaction => reaction.name).filter(Boolean).join(', ');
        return { section: 'itemReactions', key: lid, code: true, names };
    });

    const generalRows = Object.keys(generalReactions).map(name => ({ section: 'generalReactions', key: name, label: name }));

    const startupRows = startupScripts.map((script, index) =>
    {
        const key = script?.id ?? script?.name ?? String(index);
        return { section: 'startupScripts', key, label: script?.name ?? key };
    });

    const settingRow = (sec, key, current, imported) => ({
        section: sec,
        key,
        same: JSON.stringify(current) === JSON.stringify(imported),
        values: { current: formatValue(current), imported: formatValue(imported) },
    });

    const settingRows = Object.keys(settings).sort().map(k =>
    {
        const current = (() =>
        {
            return getModuleSetting(k);
        })();

        return settingRow('settings', k, current, settings[k]);
    });

    const externalRows = Object.keys(externalSettings).sort().map(composite =>
    {
        const dot = composite.indexOf('.');
        if (dot < 0)
            return null;

        const mod = composite.slice(0, dot);
        const key = composite.slice(dot + 1);
        const current = getExternalSetting(mod, key);
        return settingRow('externalSettings', composite, current, externalSettings[composite]);
    });

    const keybindings = data.keybindings ?? {};

    const fmtBindings = (bindings) =>
    {
        if (!Array.isArray(bindings) || !bindings.length)
            return { empty: true, text: 'none' };
        return { text: bindings.map(binding => [...(binding.modifiers ?? []), binding.key].join('+')).join(', ') };
    };

    const keybindingRows = Object.keys(keybindings).sort().map(composite =>
    {
        const current = game.keybindings.bindings.get(composite) ?? [];
        const imported = keybindings[composite];
        return {
            section: 'keybindings',
            key: composite,
            same: JSON.stringify(current) === JSON.stringify(imported),
            values: { current: fmtBindings(current), imported: fmtBindings(imported) },
        };
    });

    const body = await renderIo('import-review', {
        exportDate: data.exportDate ?? 'unknown',
        sections: [
            section('itemReactions', 'Item Automations', itemRows),
            section('generalReactions', 'General Automations', generalRows),
            section('startupScripts', 'Startup Scripts', startupRows),
            section('settings', 'Lancer Automations Settings', settingRows),
            section('externalSettings', 'External Settings', externalRows),
            section('keybindings', 'Keybindings', keybindingRows),
        ],
    });

    const dlg = new LADialog({
        title: localize('LA.dialogTitle.reviewImport'),
        content: body,
        buttons: {
            import: {
                icon: '<i class="fas fa-file-import"></i>',
                label: localize("LA.reactionImport.importSelected"),
                callback: async (html) =>
                {
                    const selection = { itemReactions: new Set(), generalReactions: new Set(), startupScripts: new Set(), settings: new Set(), externalSettings: new Set(), keybindings: new Set() };
                    html.find('.la-imp-pick:checked').each((_i, el) =>
                    {
                        const sec = $(el).data('section');
                        const key = $(el).data('key');

                        if (sec && selection[sec])
                            selection[sec].add(String(key));
                    });
                    await AutomationManager.applyImportSelection(data, selection);
                }
            },
            cancel: cancelButton()
        },
        default: "import",
        render: (html) =>
        {
            html.find('.la-imp-section-all').on('change', (ev) =>
            {
                const sec = $(ev.currentTarget).data('section');
                const on = /** @type {HTMLInputElement} */ (ev.currentTarget).checked;
                html.find(`.la-imp-pick[data-section="${sec}"]`).each((_i, el) =>
                {
                    /** @type {HTMLInputElement} */ (el).checked = on;
                });
            });
            html.find('.la-imp-all-on').on('click', () =>
            {
                html.find('.la-imp-pick, .la-imp-section-all').each((_i, el) =>
                {
                    /** @type {HTMLInputElement} */ (el).checked = true;
                });
            });
            html.find('.la-imp-all-off').on('click', () =>
            {
                html.find('.la-imp-pick, .la-imp-section-all').each((_i, el) =>
                {
                    /** @type {HTMLInputElement} */ (el).checked = false;
                });
            });
        }
    }, { width: 640, classes: ['lancer-dialog-base'] });

    dlg.render(true);
}

// Activation packs (Activations + Startup scripts)

const PACK_TYPE = 'lancer-automations-pack';

// Defaults hold code as live functions; JSON drops those, so stringify (engine recompiles on import).
function _serializeFunctions(value)
{
    if (typeof value === 'function')
        return value.toString();
    if (Array.isArray(value))
        return value.map(_serializeFunctions);

    if (value && typeof value === 'object')
    {
        const out = {};
        for (const [k, v] of Object.entries(value))
            out[k] = _serializeFunctions(v);
        return out;
    }

    return value;
}

function packSection(id, label, rows)
{
    return { sectionClass: 'la-pack-sec', attr: 'section', id, allClass: 'la-pack-section-all', label, count: rows.length, rows };
}

function packGroup(groupId, label, rows)
{
    return { sectionClass: 'la-pack-sec', attr: 'group', id: groupId, allClass: 'la-pack-group-all', label, count: rows.length, rows };
}

function packPick(section, key, label, { disabled = false, note = '', group = '' } = {})
{
    return { section, key, label, disabled, note, group };
}

export function wirePackSelectAll(html)
{
    html.find('.la-pack-section-all').on('change', (ev) =>
    {
        const sec = $(ev.currentTarget).data('section');
        const on = ev.currentTarget.checked;
        html.find(`.la-pack-pick[data-section="${sec}"]:not(:disabled)`).each((_i, el) =>
        {
            el.checked = on;
        });
    });
    html.find('.la-pack-group-all').on('change', (ev) =>
    {
        const grp = $(ev.currentTarget).data('group');
        const on = ev.currentTarget.checked;
        html.find(`.la-pack-pick[data-group="${grp}"]:not(:disabled)`).each((_i, el) =>
        {
            el.checked = on;
        });
    });
    html.find('.la-pack-all-on').on('click', () =>
    {
        html.find('.la-pack-pick:not(:disabled), .la-pack-section-all, .la-pack-group-all').each((_i, el) =>
        {
            el.checked = true;
        });
    });
    html.find('.la-pack-all-off').on('click', () =>
    {
        html.find('.la-pack-pick, .la-pack-section-all, .la-pack-group-all').each((_i, el) =>
        {
            el.checked = false;
        });
    });
}

function _activationRows(itemReactions, generalReactions)
{
    const itemRows = Object.entries(itemReactions).map(([lid, group]) =>
    {
        const names = (group?.reactions || []).map(r => r.name).filter(Boolean).join(', ');
        return packPick('itemReactions', lid, names ? `${lid} — ${names}` : lid);
    });

    const generalRows = Object.keys(generalReactions).map(name => packPick('generalReactions', name, name));
    return { itemRows, generalRows };
}

function _collectPackSelection(html, itemReactions, generalReactions, startupScripts)
{
    const items = {}, generals = {}, startups = [];
    html.find('.la-pack-pick:checked').each((_i, el) =>
    {
        const sec = $(el).data('section');
        const key = String($(el).data('key'));

        if (sec === 'itemReactions' && itemReactions[key])
            items[key] = itemReactions[key];
        else if (sec === 'generalReactions' && generalReactions[key])
            generals[key] = generalReactions[key];
        else if (sec === 'startupScripts')
        {
            const script = startupScripts.find(entry => (entry.id ?? entry.name ?? '') === key);
            if (script)
                startups.push(script);
        }
    });
    return { items, generals, startups };
}

export async function openPackExport()
{
    const itemReactions = AutomationManager.getAllAutomations() || {};
    const generalReactions = AutomationManager.getGeneralAutomations() || {};
    const startupScripts = AutomationManager.getStartupScripts() || [];

    // Group activations the way the manager does: user folders first, then category, then Unfiled.
    const folders = AutomationManager.getFolders() || [];
    const keyToFolder = new Map();

    for (const folder of folders)
    {
        for (const key of (folder.items || []))
            keyToFolder.set(key, folder.name);
    }

    const entries = [];

    for (const [lid, group] of Object.entries(itemReactions))
    {
        const names = (group?.reactions || []).map(r => r.name).filter(Boolean).join(', ');
        const key = `item::${lid}`;
        entries.push({ section: 'itemReactions', dataKey: lid, label: names ? `${lid} — ${names}` : lid, group: keyToFolder.get(key) ?? group?.category ?? 'Unfiled' });
    }

    for (const [name, automation] of Object.entries(generalReactions))
    {
        const key = `general::${name}`;
        entries.push({ section: 'generalReactions', dataKey: name, label: name, group: keyToFolder.get(key) ?? automation?.category ?? 'Unfiled' });
    }

    const order = [];
    const seen = new Set();

    for (const folder of folders)
    {
        if (!seen.has(folder.name))
        {
            order.push(folder.name); seen.add(folder.name);
        }
    }

    for (const group of [...new Set(entries.map(entry => entry.group))].sort((left, right) => left.localeCompare(right)))
    {
        if (!seen.has(group) && group !== 'Unfiled')
        {
            order.push(group); seen.add(group);
        }
    }

    order.push('Unfiled');

    const groupSections = order
        .filter(groupName => entries.some(entry => entry.group === groupName))
        .map((groupName, index) =>
        {
            const rows = entries.filter(entry => entry.group === groupName).map(entry => packPick(entry.section, entry.dataKey, entry.label, { group: `g${index}` }));
            return packGroup(`g${index}`, groupName, rows);
        });

    const startupRows = startupScripts.map((script, index) => packPick('startupScripts', script.id ?? script.name ?? String(index), script.name ?? script.id ?? `Script ${index + 1}`, { group: 'startups' }));

    const body = await renderIo('pack-export', { groups: [...groupSections, packGroup('startups', 'Startup Scripts', startupRows)] });

    new LADialog({
        title: localize('LA.dialogTitle.exportPack'),
        content: body,
        buttons: {
            export: {
                icon: '<i class="fas fa-file-export"></i>',
                label: localize("LA.reactionExport.export"),
                callback: (html) =>
                {
                    const name = String(html.find('.la-pack-name').val() ?? '').trim() || 'Activation Pack';
                    const { items, generals, startups } = _collectPackSelection(html, itemReactions, generalReactions, startupScripts);

                    if (!Object.keys(items).length && !Object.keys(generals).length && !startups.length)
                    {
                        ui.notifications.warn(localize('LA.notify.nothingSelectedToExport'));
                        return;
                    }

                    const pack = AutomationManager.stripWorkshopIds(_serializeFunctions({
                        type: PACK_TYPE,
                        version: 1,
                        name,
                        exportDate: new Date().toISOString(),
                        itemReactions: items,
                        generalReactions: generals,
                        startupScripts: startups,
                    }));

                    const safeName = name.replace(/[^\w-]+/g, '_').slice(0, 60) || 'pack';
                    saveDataToFile(JSON.stringify(pack, null, 2), "application/json", `la-pack-${safeName}.json`);
                    ui.notifications.info(localizeFormat('LA.notify.exportedPack', { name }));
                }
            },
            cancel: cancelButton()
        },
        default: "export",
        render: (html) => wirePackSelectAll(html)
    }, { width: 560, classes: ['lancer-automations-dialog', 'lancer-dialog-base'] }).render(true);
}

export async function openPackImport(onDone)
{
    new LADialog({
        title: localize('LA.dialogTitle.importPack'),
        content: await renderIo('file-form', { label: localize('LA.reactionImport.selectPackFile'), name: 'packFile' }),
        buttons: {
            next: {
                icon: '<i class="fas fa-file-import"></i>',
                label: localize("LA.common.open"),
                callback: async (html) =>
                {
                    const fileInput = /** @type {HTMLInputElement} */ (html.find('input[name="packFile"]')[0]);

                    if (!fileInput.files.length)
                    {
                        ui.notifications.warn(localize('LA.notify.pleaseSelectAFileToImport'));
                        return;
                    }

                    try
                    {
                        const data = JSON.parse(await fileInput.files[0].text());

                        if (data?.type !== PACK_TYPE)
                        {
                            ui.notifications.error(localize('LA.notify.thatFileIsnTALancerAutomations'));
                            return;
                        }

                        await openPackImportSummary(data, onDone);
                    }
                    catch (e)
                    {
                        ui.notifications.error(localizeFormat('LA.notify.parseFileFailed', { error: e.message }));
                    }
                }
            },
            cancel: cancelButton()
        },
        default: "next"
    }, { width: 400, classes: ['lancer-automations-dialog', 'lancer-dialog-base'] }).render(true);
}

async function openPackImportSummary(data, onDone)
{
    const itemReactions = data.itemReactions ?? {};
    const generalReactions = data.generalReactions ?? {};
    const startupScripts = Array.isArray(data.startupScripts) ? data.startupScripts : [];
    const packName = String(data.name ?? '').trim() || 'Imported Pack';

    const existingStartups = new Set(
        (getModuleSetting(AutomationManager.SETTING_STARTUP_SCRIPTS) || [])
            .flatMap(s => [s.id, s.name].filter(Boolean))
    );

    const { itemRows, generalRows } = _activationRows(itemReactions, generalReactions);

    const startupRows = startupScripts.map((s, i) =>
    {
        const key = s.id ?? s.name ?? String(i);
        const dup = existingStartups.has(s.id) || existingStartups.has(s.name);
        return packPick('startupScripts', key, s.name ?? key, { disabled: dup, note: dup ? '(already present)' : '' });
    });

    const body = await renderIo('pack-import-review', {
        name: packName,
        exportDate: data.exportDate,
        sections: [
            packSection('itemReactions', 'Item Automations', itemRows),
            packSection('generalReactions', 'General Automations', generalRows),
            packSection('startupScripts', 'Startup Scripts', startupRows),
        ],
    });

    new LADialog({
        title: localize('LA.dialogTitle.importPack'),
        content: body,
        buttons: {
            import: {
                icon: '<i class="fas fa-file-import"></i>',
                label: localize("LA.reactionImport.importSelected"),
                callback: async (html) =>
                {
                    const { items, generals, startups } = _collectPackSelection(html, itemReactions, generalReactions, startupScripts);
                    await applyPackImport(packName, items, generals, startups);
                    if (typeof onDone === 'function')
                        onDone();
                }
            },
            cancel: cancelButton()
        },
        default: "import",
        render: (html) => wirePackSelectAll(html)
    }, { width: 640, classes: ['lancer-automations-dialog', 'lancer-dialog-base'] }).render(true);
}

function _uniqueFolderName(base)
{
    const names = new Set(AutomationManager.getFolders().map(f => f.name));
    if (!names.has(base))
        return base;

    let suffix = 2;
    while (names.has(`${base} (${suffix})`))
        suffix++;
    return `${base} (${suffix})`;
}

// Returns the folder name to use, or null if the user cancels at the clash prompt.
async function _resolveFolderName(name)
{
    if (!AutomationManager.getFolders().some(f => f.name === name))
        return name;
    return await new Promise(resolve =>
    {
        new LADialog({
            title: localize('LA.dialogTitle.folderAlreadyExists'),
            content: localizeFormat('LA.reactionImport.folderExists', { name: esc(name) }),
            buttons: {
                merge: { icon: '<i class="fas fa-folder-open"></i>', label: localize("LA.reactionImport.mergeIntoFolder"), callback: () => resolve(name) },
                fresh: { icon: '<i class="fas fa-folder-plus"></i>', label: localize("LA.reactionImport.newFolder"), callback: () => resolve(_uniqueFolderName(name)) },
                cancel: cancelButton(() => resolve(null))
            },
            default: "merge"
        }, { classes: ['lancer-automations-dialog', 'lancer-dialog-base'] }).render(true);
    });
}

async function applyPackImport(packName, itemReactions, generalReactions, startupScripts)
{
    itemReactions = AutomationManager.stripWorkshopIds(itemReactions);
    generalReactions = AutomationManager.stripWorkshopIds(generalReactions);
    startupScripts = AutomationManager.stripWorkshopIds(startupScripts);
    const hasActivations = Object.keys(itemReactions).length || Object.keys(generalReactions).length;

    let folderName = null;

    if (hasActivations)
    {
        folderName = await _resolveFolderName(packName);
        if (folderName === null)
            return; // cancelled at the clash prompt
    }

    if (Object.keys(itemReactions).length)
    {
        const current = getModuleSetting(AutomationManager.SETTING_AUTOMATIONS) || {};
        for (const [lid, group] of Object.entries(itemReactions))
            current[lid] = group;
        await game.settings.set(AutomationManager.ID, AutomationManager.SETTING_AUTOMATIONS, current);
    }

    if (Object.keys(generalReactions).length)
    {
        const current = getModuleSetting(AutomationManager.SETTING_GENERAL_AUTOMATIONS) || {};
        for (const [name, automation] of Object.entries(generalReactions))
            current[name] = automation;
        await game.settings.set(AutomationManager.ID, AutomationManager.SETTING_GENERAL_AUTOMATIONS, current);
    }

    if (hasActivations && folderName)
    {
        await AutomationManager.createFolder(folderName); // no-op if it already exists
        for (const lid of Object.keys(itemReactions))
            await AutomationManager.assignToFolder(folderName, `item::${lid}`);
        for (const name of Object.keys(generalReactions))
            await AutomationManager.assignToFolder(folderName, `general::${name}`);
    }

    let addedStartups = 0;

    if (startupScripts.length)
    {
        const current = getModuleSetting(AutomationManager.SETTING_STARTUP_SCRIPTS) || [];
        const seen = new Set(current.flatMap(s => [s.id, s.name].filter(Boolean)));

        for (const script of startupScripts)
        {
            if ((script.id && seen.has(script.id)) || (script.name && seen.has(script.name)))
                continue;
            current.push({ ...script, builtin: false });
            if (script.id)
                seen.add(script.id);
            if (script.name)
                seen.add(script.name);
            addedStartups++;
        }

        await game.settings.set(AutomationManager.ID, AutomationManager.SETTING_STARTUP_SCRIPTS, current);
    }

    clearScriptCache();
    ui.notifications.info(localizeFormat('LA.notify.importedPack', { name: packName, extra: addedStartups ? ` (+${addedStartups} startup script${addedStartups === 1 ? '' : 's'})` : '' }));
}
