import { localize, localizeFormat } from "../tools/string-utils.js";
import { LADialog } from "../tools/la-dialog.js";
import { renderLATemplateSync } from "../tools/template-utils.js";

const pickerNote = (text, { search = false, more = false } = {}) => renderLATemplateSync('interactive/docpick-note.html', { text, search, more });

const pickerContent = ({ title, subtitle, placeholder, prefix, hint }) => renderLATemplateSync('interactive/docpick-dialog.html', {
    title,
    subtitle,
    placeholder,
    searchId: `${prefix}-search`,
    showAllId: `${prefix}-show-all`,
    listId: `${prefix}-list`,
    hint: { text: hint, search: true },
});

const pickerEntries = ({ kind, key, canPick, entries, more }) => renderLATemplateSync('interactive/docpick-entries.html', {
    kind,
    key,
    canPick,
    copyTitle: key === 'lid' ? 'Copy LID' : 'Copy UUID',
    entries,
    more: more > 0 ? { text: `${more} more, keep typing or check 'Show all'`, more: true } : null,
});

/**
 * Searchable picker for deployable actors across all Actor compendia.
 * onPick receives the picked entry, return 'keep-open' to prevent auto-close.
 * @param {{ title?: string, onPick?: (entry: {lid: string, uuid: string, name: string, img: string, pack: string, type: string}) => any }} [opts]
 */
export async function openDeployablePicker({ title = 'Find Deployable', onPick = null } = {})
{
    const deployables = [];

    for (const pack of game.packs)
    {
        if (pack.documentName !== 'Actor')
            continue;

        const index = await pack.getIndex({ fields: ['system.lid', 'type', 'img'] });

        for (const entry of index)
        {
            if (entry.type !== 'deployable')
                continue;

            const lid = entry.system?.lid;
            if (!lid)
                continue;
            deployables.push({
                name: entry.name,
                lid,
                type: entry.type,
                img: entry.img || 'icons/svg/mystery-man.svg',
                uuid: entry.uuid,
                pack: pack.metadata.label,
            });
        }
    }

    deployables.sort((left, right) => left.name.localeCompare(right.name));
    const MAX_RESULTS = 50;
    const canPick = !!onPick;

    const subtitle = canPick
        ? 'Search for a deployable actor by name or LID. Click an entry to pick it.'
        : 'Search for a deployable actor by name or LID. Click <i class="fas fa-copy"></i> to copy.';

    const hint = 'Type to search deployables…';

    let dlg = null;
    dlg = new LADialog({
        title,
        content: pickerContent({ title, subtitle, placeholder: localize('LA.common.searchByNameOrLid'), prefix: 'deploy', hint }),
        buttons: { close: { label: `<i class="fas fa-times"></i> ${localize('LA.common.close')}` } },
        render: (html) =>
        {
            const searchInput = html.find('#deploy-search');
            const showAllCb = html.find('#deploy-show-all');
            const listContainer = html.find('#deploy-list');

            const updateList = () =>
            {
                const query = String(searchInput.val() || '').toLowerCase().trim();
                const showAll = showAllCb.is(':checked');

                if (!query && !showAll)
                {
                    listContainer.html(pickerNote(hint, { search: true }));
                    return;
                }

                const matched = deployables.filter(deployable => !query || deployable.name.toLowerCase().includes(query) || deployable.lid.toLowerCase().includes(query));

                if (matched.length === 0)
                {
                    listContainer.html(pickerNote('No deployables found.'));
                    return;
                }

                const slice = showAll ? matched : matched.slice(0, MAX_RESULTS);
                listContainer.html(pickerEntries({
                    kind: 'deployable',
                    key: 'lid',
                    canPick,
                    entries: slice.map(deployable => ({ key: deployable.lid, icon: 'fa-rocket', name: deployable.name, details: `${deployable.type} | LID: ${deployable.lid}` })),
                    more: matched.length - slice.length,
                }));
            };

            let timer;
            searchInput.on('input', () =>
            {
                clearTimeout(timer); timer = setTimeout(updateList, 200);
            });
            showAllCb.on('change', updateList);

            listContainer.on('click', '.copy-lid-btn', async function (ev)
            {
                ev.preventDefault();
                ev.stopPropagation();
                const lid = $(this).closest('.deployable-entry').data('lid');

                if (lid)
                {
                    await navigator.clipboard.writeText(lid);
                    ui.notifications.info(localizeFormat('LA.notify.copiedLid', { lid }));
                }
            });

            if (canPick)
            {
                listContainer.on('click', '.deployable-entry', async (ev) =>
                {
                    if ($(ev.target).closest('.copy-lid-btn').length)
                        return;
                    ev.preventDefault();
                    ev.stopPropagation();
                    const lid = $(ev.currentTarget).data('lid');
                    const entry = deployables.find(deployable => deployable.lid === lid);

                    if (!entry)
                        return;

                    const result = await onPick(entry);
                    if (result !== 'keep-open')
                        dlg?.close();
                });
            }

            listContainer.on('contextmenu', '.deployable-entry', async function (ev)
            {
                ev.preventDefault();
                const entry = deployables.find(deployable => deployable.lid === $(this).data('lid'));

                if (entry)
                {
                    const actor = /** @type {any} */ (await fromUuid(entry.uuid));
                    if (actor)
                        actor.sheet.render(true);
                }
            });
            setTimeout(() => searchInput.focus(), 50);
        },
    }, { width: 600, height: 580, classes: ['lancer-dialog-base', 'lancer-item-browser-dialog', 'lancer-no-title'] });
    dlg.render(true);
}

/**
 * Search dialog over world actors and scenes.
 * @param {{ title?: string, onPick?: (entry: { uuid: string, id: string, name: string, documentName: string }) => Promise<any> }} [opts]
 */
export async function openDocumentPicker({ title = 'Find Actor or Scene', documentTypes = ['Actor', 'Scene'], onPick = null } = {})
{
    const entries = [];

    if (documentTypes.includes('Actor'))
    {
        entries.push(...game.actors.map(actor => ({
            uuid: actor.uuid,
            id: actor.id,
            name: actor.name,
            documentName: 'Actor',
            details: actor.folder ? `${actor.type} | ${actor.folder.name}` : actor.type,
            icon: 'fa-user',
        })));
    }

    if (documentTypes.includes('Scene'))
    {
        entries.push(...game.scenes.map(scene => ({
            uuid: scene.uuid,
            id: scene.id,
            name: scene.name,
            documentName: 'Scene',
            details: 'Scene',
            icon: 'fa-map',
        })));
    }

    entries.sort((left, right) => left.name.localeCompare(right.name));
    const MAX_RESULTS = 50;
    const canPick = !!onPick;

    const subtitle = canPick
        ? 'Search by name or UUID. Click an entry to pick it.'
        : 'Search by name or UUID. Click <i class="fas fa-copy"></i> to copy.';

    const hint = 'Type to search…';

    let dlg = null;
    dlg = new LADialog({
        title,
        content: pickerContent({ title, subtitle, placeholder: localize('LA.deployables.searchByNameOrUuid'), prefix: 'document', hint }),
        buttons: { close: { label: `<i class="fas fa-times"></i> ${localize('LA.common.close')}` } },
        render: (html) =>
        {
            const searchInput = html.find('#document-search');
            const showAllCb = html.find('#document-show-all');
            const listContainer = html.find('#document-list');

            const updateList = () =>
            {
                const query = String(searchInput.val() || '').toLowerCase().trim();
                const showAll = showAllCb.is(':checked');

                if (!query && !showAll)
                {
                    listContainer.html(pickerNote(hint, { search: true }));
                    return;
                }

                const matched = entries.filter(entry => !query || entry.name.toLowerCase().includes(query) || entry.uuid.toLowerCase().includes(query));

                if (matched.length === 0)
                {
                    listContainer.html(pickerNote('No match.'));
                    return;
                }

                const slice = showAll ? matched : matched.slice(0, MAX_RESULTS);
                listContainer.html(pickerEntries({
                    kind: 'document',
                    key: 'uuid',
                    canPick,
                    entries: slice.map(entry => ({ key: entry.uuid, icon: entry.icon, name: entry.name, details: `${entry.details} | ${entry.uuid}` })),
                    more: matched.length - slice.length,
                }));
            };

            let timer;
            searchInput.on('input', () =>
            {
                clearTimeout(timer); timer = setTimeout(updateList, 200);
            });
            showAllCb.on('change', updateList);

            listContainer.on('click', '.copy-uuid-btn', async function (ev)
            {
                ev.preventDefault();
                ev.stopPropagation();
                const uuid = $(this).closest('.document-entry').data('uuid');

                if (uuid)
                {
                    await navigator.clipboard.writeText(uuid);
                    ui.notifications.info(localizeFormat('LA.notify.copiedUuid', { uuid }));
                }
            });

            if (canPick)
            {
                listContainer.on('click', '.document-entry', async (ev) =>
                {
                    if ($(ev.target).closest('.copy-uuid-btn').length)
                        return;
                    ev.preventDefault();
                    ev.stopPropagation();
                    const entry = entries.find(candidate => candidate.uuid === $(ev.currentTarget).data('uuid'));
                    if (!entry)
                        return;

                    const result = await onPick(entry);
                    if (result !== 'keep-open')
                        dlg?.close();
                });
            }

            listContainer.on('contextmenu', '.document-entry', async function (ev)
            {
                ev.preventDefault();
                const doc = await fromUuid($(this).data('uuid'));
                doc?.sheet?.render(true);
            });
            setTimeout(() => searchInput.focus(), 50);
        },
    }, { width: 600, height: 580, classes: ['lancer-dialog-base', 'lancer-item-browser-dialog', 'lancer-no-title'] });
    dlg.render(true);
}
