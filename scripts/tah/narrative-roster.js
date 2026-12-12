import { getModuleSetting } from '../tools/settings-utils.js';
import { MODULE_ID } from '../tools/constants.js';
import { openCursorMenu } from './cursor-menu.js';
import { localize, escapeHtml } from '../tools/string-utils.js';
import { cancelButton } from '../tools/dialog-utils.js';
import { LADialog } from '../tools/la-dialog.js';
import { renderLATemplateSync } from '../tools/template-utils.js';

const NARRATIVE_TYPES = ['pilot', 'npc'];

export function getNarrativeLinkedActor()
{
    const uuid = getModuleSetting('tah.narrativeLinkedActorUuid');
    if (!uuid)
        return null;

    const actor = /** @type {any} */ (fromUuidSync(uuid));
    if (!actor || !NARRATIVE_TYPES.includes(actor.type))
        return null;
    return actor;
}

export function getNarrativeRoster()
{
    const stored = getModuleSetting('tah.narrativeRosterUuids');

    const uuids = Array.isArray(stored) && stored.length
        ? stored
        : [getModuleSetting('tah.narrativeLinkedActorUuid')].filter(Boolean);

    const seen = new Set();
    const pilots = [];

    for (const uuid of uuids)
    {
        if (!uuid || seen.has(uuid))
            continue;
        seen.add(uuid);
        const actor = /** @type {any} */ (fromUuidSync(uuid));
        if (actor?.isOwner && NARRATIVE_TYPES.includes(actor.type))
            pilots.push(actor);
    }

    return pilots;
}

export async function openNarrativePilotMenu({ setActor, onEnter, onLeave })
{
    const roster = getNarrativeRoster();
    if (!roster.length)
        return openNarrativeLinkDialog(setActor);

    const activeUuid = getModuleSetting('tah.narrativeLinkedActorUuid');

    const rows = roster.map(pilot => ({
        value: pilot.uuid,
        label: escapeHtml(pilot.name),
        glyph: pilot.uuid === activeUuid ? '●' : '○',
        cls: pilot.uuid === activeUuid ? 'la-menu-popup-active' : '',
    }));

    if (activeUuid)
        rows.push({ value: '', label: localize('LA.tokenHud.label.unlink'), glyph: '✕', cls: 'la-menu-popup-danger' });
    rows.push({ value: '__manage', label: localize('LA.tokenHud.label.manageRoster'), glyph: '⚙' });

    const picked = await openCursorMenu({
        head: localize('LA.tokenHud.label.linkedActor'),
        rows,
        onEnter,
        onLeave,
    });

    if (picked === null)
        return;
    if (picked === '__manage')
        return openNarrativeLinkDialog(setActor);
    if (picked !== activeUuid)
        await setActor(picked);
}

export async function openNarrativeLinkDialog(setActor)
{
    const owned = (game.actors?.contents ?? []).filter(entry => entry.isOwner);
    const pilots = owned.filter(entry => entry.type === 'pilot');
    const npcs = owned.filter(entry => entry.type === 'npc');
    const current = getModuleSetting('tah.narrativeLinkedActorUuid');
    const currentActor = current ? /** @type {any} */ (fromUuidSync(current)) : null;
    const roster = getNarrativeRoster().map(entry => entry.uuid);
    const subtitle = currentActor ? `Driving: ${escapeHtml(currentActor.name)}` : 'Nothing linked';
    const tokenImg = (entry) => entry?.prototypeToken?.texture?.src || entry?.img || 'icons/svg/mystery-man.svg';

    const cardHtml = (entry) =>
    {
        const sel = roster.includes(entry.uuid);
        return renderLATemplateSync('tah/narrative-card.html', {
            selected: sel,
            uuid: entry.uuid,
            lowerName: entry.name.toLowerCase(),
            img: tokenImg(entry),
            name: entry.name,
            active: entry.uuid === current,
        });
    };

    const listHtml = (entries, emptyText) => entries.length
        ? entries.map(cardHtml).join('')
        : `<div class="la-narrative-empty">${emptyText}</div>`;

    const byUuid = new Map(owned.map(entry => [entry.uuid, entry]));

    const chipHtml = (uuid) =>
    {
        const entry = byUuid.get(uuid);
        if (!entry)
            return '';
        return renderLATemplateSync('tah/narrative-chip.html', { active: uuid === current, uuid, img: tokenImg(entry), name: entry.name });
    };

    const rosterEmpty = '<div class="la-narrative-empty is-roster">Nothing linked yet. Pick from the lists below.</div>';

    const content = renderLATemplateSync('tah/narrative-roster.html', {
        subtitle,
        count: roster.length,
        roster: roster.length ? roster.map(chipHtml).join('') : rosterEmpty,
        pilotsLabel: localize('LA.tokenHud.label.pilots'),
        npcsLabel: localize('LA.tokenHud.label.npcs'),
        pilotCount: pilots.length,
        npcCount: npcs.length,
        searchPlaceholder: localize('LA.common.searchByName'),
        pilotList: listHtml(pilots, 'No pilot found.'),
        npcList: listHtml(npcs, 'No NPC found.'),
        rosterValue: roster.join(','),
    });

    const dlg = new LADialog({
        title: localize('LA.dialogTitle.linkNarrativeHud'),
        content,
        buttons: {
            link: {
                icon: '<i class="fas fa-link"></i>',
                label: localize('LA.tokenHud.label.link'),
                callback: async (html) =>
                {
                    const raw = String(/** @type {any} */ (html).find('[name="pilot-uuid"]').val() || '');
                    const picked = raw ? raw.split(',').filter(Boolean) : [];
                    await game.settings.set(MODULE_ID, 'tah.narrativeRosterUuids', picked);
                    const active = picked.includes(current) ? current : (picked[0] ?? '');
                    await setActor(active);
                },
            },
            unlink: {
                icon: '<i class="fas fa-unlink"></i>',
                label: localize('LA.tokenHud.label.unlinkAll'),
                callback: async () =>
                {
                    await game.settings.set(MODULE_ID, 'tah.narrativeRosterUuids', []);
                    await setActor('');
                },
            },
            cancel: cancelButton(),
        },
        default: 'link',
        render: (html) =>
        {
            const $html = /** @type {any} */ (html);

            const setCard = (uuid, on) =>
            {
                $html.find(`.la-narrative-pilot-card[data-uuid="${uuid}"]`).toggleClass('selected', on);
            };

            const syncRoster = () =>
            {
                const picked = $html.find('.la-narrative-pilot-card.selected')
                    .map((_index, el) => String($(el).attr('data-uuid') || '')).get();

                $html.find('[name="pilot-uuid"]').val(picked.join(','));
                $html.find('.la-narrative-roster-count').text(picked.length);
                $html.find('.la-narrative-roster').html(picked.length ? picked.map(chipHtml).join('') : rosterEmpty);
                $html.find('.la-narrative-chip').on('click', function ()
                {
                    setCard(String($(this).attr('data-uuid') || ''), false);
                    syncRoster();
                });
            };

            $html.find('.la-narrative-pilot-card').on('click', function ()
            {
                const $card = $(this);
                setCard(String($card.attr('data-uuid') || ''), !$card.hasClass('selected'));
                syncRoster();
            });
            syncRoster();

            const showTab = (tab) =>
            {
                $html.find('.la-narrative-tab').each((_index, el) =>
                {
                    $(el).toggleClass('la-narrative-tab--on', $(el).attr('data-tab') === tab);
                });
                $html.find('.la-narrative-pilot-list').each((_index, el) =>
                {
                    $(el).css('display', $(el).attr('data-list') === tab ? 'flex' : 'none');
                });
            };

            $html.find('.la-narrative-tab').on('click', function ()
            {
                showTab(String($(this).attr('data-tab') || 'pilot'));
            });

            const search = $html.find('.la-narrative-search');
            search.on('input', () =>
            {
                const query = String(search.val() || '').trim().toLowerCase();
                $html.find('.la-narrative-pilot-list').each((_index, el) =>
                {
                    const list = $(el);
                    let shown = 0;
                    list.find('.la-narrative-pilot-card').each((_cardIndex, cardEl) =>
                    {
                        const hit = !query || String($(cardEl).attr('data-name') || '').includes(query);
                        $(cardEl).css('display', hit ? 'flex' : 'none');
                        if (hit)
                            shown++;
                    });
                    $html.find(`.la-narrative-tab[data-tab="${list.attr('data-list')}"] [data-count]`).text(shown);
                });
            });
            $html.closest('.app, .application').find('.dialog-buttons').css({
                display: 'flex', 'flex-direction': 'row', 'align-items': 'center', flex: '0 0 auto', gap: '6px',
            });
        },
    }, { classes: ['lancer-dialog-base', 'lancer-no-title'], width: 480 }).render(true);

    return dlg;
}
