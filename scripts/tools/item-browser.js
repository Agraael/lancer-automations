import { localize, localizeFormat } from './string-utils.js';
import { LADialog } from './la-dialog.js';
import { renderLATemplateSync } from './template-utils.js';

let _sharedPackItemCache = null;

Hooks.on('lancer-automations.clearCaches', () =>
{
    _sharedPackItemCache = null;
});

async function _fetchPackItems()
{
    if (_sharedPackItemCache)
        return _sharedPackItemCache;

    const items = [];

    for (const pack of game.packs)
    {
        if (pack.documentName !== "Item")
            continue;

        const index = await pack.getIndex({ fields: ["system.lid", "type", "system.actions", "system.ranks", "system.profiles", "system.trigger"] });

        for (const entry of index)
        {
            if (entry.system?.lid)
                items.push({ name: entry.name, lid: entry.system.lid, type: entry.type, uuid: entry.uuid, actionCount: _actionCount(entry) });
        }
    }

    items.sort((a, b) => a.name.localeCompare(b.name));
    _sharedPackItemCache = items;
    return items;
}

function _actionCount(entry)
{
    let actionCount = 0;

    if (entry.type === "npc_feature")
    {
        if (entry.system?.trigger)
            actionCount++;
        if (entry.system?.actions)
            actionCount += entry.system.actions.length;
    }
    else
    {
        if (entry.system?.ranks)
        {
            entry.system.ranks.forEach(rank =>
            {
                actionCount += (rank.actions?.length || 0);
            });
        }

        if (entry.system?.profiles)
        {
            entry.system.profiles.forEach(profile =>
            {
                actionCount += (profile.actions?.length || 0);
            });
        }

        if (entry.system?.actions)
            actionCount += entry.system.actions.length;
    }

    return actionCount || 1;
}

function _selectedTokenItems()
{
    const byLid = new Map();

    for (const token of canvas.tokens?.controlled ?? [])
    {
        for (const item of token.actor?.items ?? [])
        {
            const lid = item.system?.lid;
            if (!lid)
                continue;

            const entry = byLid.get(lid) ?? { name: item.name, lid, type: item.type, uuid: item.uuid, actionCount: _actionCount(item), owners: [] };
            if (!entry.owners.includes(token.name))
                entry.owners.push(token.name);
            byLid.set(lid, entry);
        }
    }

    return [...byLid.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Shared item browser dialog. Empty by default; debounced search; 50-result cap unless "Show all".
 * Right-click an entry to open its sheet.
 * @returns {Promise<{lid: string, uuid: string}|null>}
 */
export async function openItemBrowserDialog()
{
    const items = await _fetchPackItems();
    const tokenItems = _selectedTokenItems();

    const sortedTypes = [...new Set([...items, ...tokenItems].map(item => item.type))].sort();

    const types = sortedTypes.map(itemType => ({ value: itemType, label: game.i18n.localize(CONFIG.Item.typeLabels?.[itemType]) || itemType }));

    const MAX_RESULTS = 50;
    const resultsHtml = (context) => renderLATemplateSync('tools/item-browser-results.html', context);

    return new Promise((resolve) =>
    {
        const dialog = new LADialog({
            title: localize('LA.dialogTitle.findItem'),
            content: renderLATemplateSync('tools/item-browser.html', { types, searchPlaceholder: localize('LA.common.searchByNameOrLid'), hasTokens: tokenItems.length > 0 }),
            buttons: {
                cancel: { label: `<i class="fas fa-times"></i> ${localize('LA.common.cancel')}`, callback: () => resolve(null) }
            },
            render: (html) =>
            {
                const searchInput = html.find('#item-search');
                const typeFilter = html.find('#type-filter');
                const showAllCb = html.find('#show-all-items');
                const tokensCb = html.find('#item-browser-tokens');
                const listContainer = html.find('#item-list');

                const updateList = () =>
                {
                    const query = (String)(searchInput.val()).toLowerCase().trim();
                    const type = typeFilter.val();
                    const fromTokens = tokensCb.is(':checked');
                    const showAll = fromTokens || showAllCb.is(':checked');

                    showAllCb.prop('disabled', fromTokens);
                    if (!query && !showAll)
                    {
                        listContainer.html(resultsHtml({ hint: true }));
                        return;
                    }

                    const matched = (fromTokens ? tokenItems : items).filter(item =>
                    {
                        if (type && item.type !== type)
                            return false;
                        if (!query)
                            return true;
                        return item.name.toLowerCase().includes(query) || item.lid.toLowerCase().includes(query);
                    });

                    if (matched.length === 0)
                    {
                        listContainer.html(resultsHtml({ empty: true }));
                        return;
                    }

                    const slice = showAll ? matched : matched.slice(0, MAX_RESULTS);
                    const more = matched.length - slice.length;

                    listContainer.html(resultsHtml({
                        items: slice.map(item => ({ ...item, actions: item.actionCount > 1 ? item.actionCount : 0, owners: item.owners?.join(', ') })),
                        more,
                    }));
                };

                let _debounceTimer = null;

                const debouncedUpdate = () =>
                {
                    clearTimeout(_debounceTimer);
                    _debounceTimer = setTimeout(updateList, 120);
                };

                searchInput.on('input', debouncedUpdate);
                typeFilter.on('change', updateList);
                showAllCb.on('change', updateList);
                tokensCb.on('change', updateList);

                listContainer.on('click', '.item-browser-entry', (ev) =>
                {
                    const entryEl = $(ev.currentTarget);
                    resolve({ lid: entryEl.data('lid'), uuid: entryEl.data('uuid') });
                    dialog.close();
                });

                listContainer.on('contextmenu', '.item-browser-entry', async (ev) =>
                {
                    ev.preventDefault();
                    const uuid = $(ev.currentTarget).data('uuid');

                    if (uuid)
                    {
                        const item = /** @type {Item} */ (await fromUuid(uuid));
                        if (item)
                            item.sheet.render(true);
                    }
                });

                listContainer.on('click', '.copy-lid-btn', async function (ev)
                {
                    ev.preventDefault();
                    ev.stopPropagation();
                    const lid = $(this).closest('.item-browser-entry').data('lid');

                    if (lid)
                    {
                        await navigator.clipboard.writeText(lid);
                        ui.notifications.info(localizeFormat('LA.notify.copiedLid', { lid }));
                    }
                });

                searchInput.trigger('focus');
            },
            default: "cancel"
        }, {
            width: 500,
            classes: ["lancer-dialog-base", "lancer-item-browser-dialog", "lancer-no-title"]
        });

        dialog.render(true);
    });
}
