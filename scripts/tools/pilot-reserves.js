import { localize, localizeFormat } from './string-utils.js';
import { resolvePilot } from '../utils/lancer-token.js';
import { LADialog } from './la-dialog.js';
import { renderLATemplateSync } from './template-utils.js';

const _ORG_TYPES = ['Military', 'Scientific', 'Academic', 'Criminal', 'Humanitarian', 'Industrial', 'Entertainment', 'Political'];
const _PROJECT_REQS = ['Quality materials', 'Specific knowledge or techniques', 'Specialized tools', 'A good workspace'];

async function _fetchReservesByType()
{
    const map = { Bonus: [], Resources: [], Tactical: [], Mech: [] };

    const RESOURCE_NAMES = new Set([
        'Access', 'Backing', 'Supplies', 'Disguise', 'Diversion', 'Blackmail',
        'Reputation', 'Safe Harbor', 'Tracking', 'Knowledge', 'Golden Ticket',
        'Stash Of Private Moonshine', "Governor's Farm Advanced Access",
        "Fielding's Workshop Access", 'Patience Hookup', 'Causality Fragment',
    ]);

    const normalize = (type, name) =>
    {
        if (!type)
            return null;
        if (type === 'Resource' || RESOURCE_NAMES.has(name))
            return 'Resources';
        return type;
    };

    for (const pack of game.packs)
    {
        if (pack.documentName !== 'Item')
            continue;

        const index = await pack.getIndex({ fields: ['system.lid', 'system.type', 'system.description', 'type'] });

        for (const entry of index)
        {
            if (entry.type !== 'reserve')
                continue;

            const rawType = entry.system?.type;
            const reserveType = normalize(rawType, entry.name);

            if (reserveType && map[reserveType])
                map[reserveType].push({ name: entry.name, lid: entry.system?.lid ?? '', desc: entry.system?.description ?? '', uuid: entry.uuid });
        }
    }

    for (const reserveList of Object.values(map))
        reserveList.sort((a, b) => a.name.localeCompare(b.name));
    return map;
}

/** @returns {Promise<void>} */
export async function openAddReserveDialog(tokenOrActor)
{
    const pilot = resolvePilot(tokenOrActor);

    if (!pilot)
    {
        ui.notifications.warn(localize('LA.notify.selectAPilotOrMechToken')); return;
    }

    const reserveMap = await _fetchReservesByType();

    const TABS = [
        { key: 'bonus',    label: localize('LA.reserves.tab.bonus') },
        { key: 'resource', label: localize('LA.reserves.tab.resource') },
        { key: 'tactical', label: localize('LA.reserves.tab.tactical') },
        { key: 'mech',     label: localize('LA.reserves.tab.mech') },
        { key: 'custom',   label: localize('LA.reserves.tab.custom') },
        { key: 'project',  label: localize('LA.reserves.tab.project') },
        { key: 'org',      label: localize('LA.reserves.tab.org') },
    ];

    const listOf = (items) => items.map(reserve => ({ uuid: reserve.uuid, name: reserve.name, shortDesc: reserve.desc.replace(/<[^>]+>/g, '').slice(0, 80) }));

    const BODY = renderLATemplateSync('tools/reserves.html', {
        pilotName: pilot.name,
        tabs: TABS,
        lists: { bonus: listOf(reserveMap.Bonus), resource: listOf(reserveMap.Resources), tactical: listOf(reserveMap.Tactical), mech: listOf(reserveMap.Mech) },
        subtypes: ['Resources', 'Mech', 'Tactical'],
        requirements: _PROJECT_REQS,
        orgTypes: _ORG_TYPES,
        placeholders: {
            name: localize('LA.common.name'),
            details: localize('LA.common.details'),
            customRequirement: localize('LA.pilotReserves.ph.customRequirement'),
            orgName: localize('LA.pilotReserves.ph.orgName'),
            orgPurpose: localize('LA.pilotReserves.ph.orgPurpose'),
        },
    });

    new LADialog({
        title: localizeFormat('LA.dialogTitle.reservesFor', { name: pilot.name }),
        content: BODY,
        buttons: { close: { label: localize('LA.common.close') } },
        render: (html) =>
        {
            html.find('.la-rtab').on('click', function ()
            {
                html.find('.la-rtab').removeClass('active');
                $(this).addClass('active');
                html.find('.la-rtab-content').hide();
                html.find(`.la-rtab-content[data-tab="${$(this).data('tab')}"]`).show();
                html.find('#la-reserve-body').scrollTop(0);
            });
            html.find('.la-subtype-btn').on('click', function ()
            {
                html.find('.la-subtype-btn').removeClass('active');
                $(this).addClass('active');
            });
            html.find('.la-org-start').on('click', function ()
            {
                html.find('.la-org-start').removeClass('active');
                $(this).addClass('active');
            });

            html.on('click', '.la-add-btn', async (ev) =>
            {
                ev.preventDefault(); ev.stopPropagation();
                const uuid = $(ev.currentTarget).data('uuid');
                const doc = await fromUuid(uuid);

                if (!doc)
                    return;

                const itemData = doc.toObject(); delete itemData._id;
                await pilot.createEmbeddedDocuments('Item', [itemData]);
                ui.notifications.info(localizeFormat('LA.notify.addedToPilot', { item: doc.name, pilot: pilot.name }));
            });
            html.find('#cr-add').on('click', async () =>
            {
                const name = String(html.find('#cr-name').val()).trim();

                if (!name)
                {
                    ui.notifications.warn(localize('LA.notify.enterAName')); return;
                }

                await pilot.createEmbeddedDocuments('Item', [{ name,
                    type: 'reserve',
                    img: 'systems/lancer/assets/icons/reserve_tac.svg',
                    system: { lid: 'reserve_custom', type: html.find('.la-subtype-btn.active').data('val') || 'Resources', description: String(html.find('#cr-desc').val()), consumable: true, used: false } }]);
                ui.notifications.info(localizeFormat('LA.notify.addedToPilot', { item: name, pilot: pilot.name }));
            });
            html.find('#pj-add').on('click', async () =>
            {
                const name = String(html.find('#pj-name').val()).trim();

                if (!name)
                {
                    ui.notifications.warn(localize('LA.notify.enterAName')); return;
                }

                const finished = html.find('#pj-finished').is(':checked');
                const reqs = []; html.find('.proj-req:checked').each(function ()
                {
                    reqs.push($(this).val());
                });

                const customReq = String(html.find('#pj-custom-req').val()).trim(); if (customReq)
                    reqs.push(customReq);

                let desc = String(html.find('#pj-desc').val());
                if (html.find('#pj-complicated').is(':checked'))
                    desc += '\n<b>Complicated</b>';
                if (!finished && reqs.length)
                    desc += `\nRequires: ${reqs.join(', ')}`;
                await pilot.createEmbeddedDocuments('Item', [{ name: finished ? name : `${name} (In Progress)`,
                    type: 'reserve',
                    img: 'systems/lancer/assets/icons/reserve_tac.svg',
                    system: { lid: 'reserve_project', type: 'Project', label: 'Project', description: desc, consumable: false, used: false } }]);
                ui.notifications.info(localizeFormat('LA.notify.addedProjectToPilot', { item: name, pilot: pilot.name }));
            });
            html.find('#org-add').on('click', async () =>
            {
                const name = String(html.find('#org-name').val()).trim();

                if (!name)
                {
                    ui.notifications.warn(localize('LA.notify.enterAName')); return;
                }

                const startStat = html.find('.la-org-start.active').data('val') || 'efficiency';
                await pilot.createEmbeddedDocuments('Item', [{ name,
                    type: 'organization',
                    img: 'systems/lancer/assets/icons/encounter.svg',
                    system: { purpose: html.find('#org-type').val(), description: String(html.find('#org-desc').val()), efficiency: startStat === 'efficiency' ? 2 : 0, influence: startStat === 'influence' ? 2 : 0, actions: '' } }]);
                ui.notifications.info(localizeFormat('LA.notify.addedToPilot', { item: name, pilot: pilot.name }));
            });
        }
    }, { classes: ['lancer-dialog-base', 'lancer-no-title'], width: 520, height: 520, resizable: false }).render(true);
}
