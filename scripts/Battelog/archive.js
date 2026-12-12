import { MODULE_ID } from '../tools/constants.js';
import { getLAFlag } from '../tools/flag-utils.js';
import { localize, localizeFormat } from '../tools/string-utils.js';
import { renderLATemplateSync } from '../tools/template-utils.js';
import { htmlToElement } from '../tools/dom-utils.js';
import { getScanJournalsForActor } from '../tools/scan-lookup.js';
import { openBattleLogRecap, outcomeStampHtml, outcomeParts } from './recap.js';
import { actorScannedByAll } from './battelog-utils.js';
import { ensureWorldPack, withUnlockedPack } from '../tools/compendium-tools.js';
import { playTerminalIntro } from './intro-terminal.js';

export const ARCHIVE_PACK = 'la-battle-archive';
const SUMMARY_FLAG = 'battleArchive';
const LOG_FLAG = 'battleLog';
const RAW_FLAG = 'battleLogRaw';
const CHAT_FLAG = 'battleArchiveEntry';
const ARCHIVE_VERSION = 1;
const EXPORT_TYPE = 'lancer-automations.battleArchive';

export function archivePack()
{
    return game.packs.get(`world.${ARCHIVE_PACK}`) ?? null;
}

function _ensureArchivePack()
{
    return ensureWorldPack(ARCHIVE_PACK, { type: 'JournalEntry', label: localize('LA.battleArchive.packLabel'), ownership: /** @type {any} */ ({ PLAYER: 'NONE', TRUSTED: 'NONE', ASSISTANT: 'OWNER' }) });
}

function _scanState(battle)
{
    const scan = {};
    const units = [...(battle.hostiles ?? []), ...(battle.friendlies ?? []), ...(battle.neutrals ?? []), ...(battle.secrets ?? [])];

    for (const unit of units)
    {
        const actor = unit.actorId && !scan[unit.actorId] ? game.actors?.get(unit.actorId) : null;
        if (!actor)
            continue;

        scan[unit.actorId] = {
            journals: getScanJournalsForActor(actor, { user: game.user, allowGm: true }).map(entry => entry.uuid),
            all: actorScannedByAll(actor),
        };
    }

    return scan;
}

export function summarizeBattle(battle, { outcome, mvpId, name, sceneName })
{
    const mission = battle.mission ?? {};
    const hostiles = battle.hostiles ?? [];
    const nemesis = [...hostiles].sort((left, right) => (right.dmgDealt ?? 0) - (left.dmgDealt ?? 0))[0];

    return {
        version: ARCHIVE_VERSION,
        name,
        sceneName,
        savedAt: Date.now(),
        date: mission.date ?? '',
        outcome,
        rounds: mission.rounds ?? 0,
        turns: mission.turns ?? null,
        realtime: mission.realtime ?? '',
        combatants: mission.combatants ?? 0,
        kills: hostiles.filter(unit => unit.killed !== false).length,
        hostiles: hostiles.length,
        damageDealt: hostiles.reduce((sum, unit) => sum + (unit.dmgTaken ?? 0), 0),
        damageTaken: hostiles.reduce((sum, unit) => sum + (unit.dmgDealt ?? 0), 0),
        mvp: (battle.players ?? []).find(player => player.id === mvpId)?.callsign ?? '',
        nemesis: nemesis?.dmgDealt ? String(nemesis.cls ?? '') : '',
        squad: (battle.players ?? []).map(player => ({
            callsign: player.callsign ?? '',
            pilot: player.pilotSide?.callsign ?? (typeof player.pilot === 'string' ? player.pilot : ''),
            img: player.img ?? '',
            accent: player.accent ?? '#888',
            kia: !!player.destroyed,
            mvp: player.id === mvpId,
            kills: player.kills ?? 0,
            assists: player.assists ?? 0,
        })),
    };
}

export function archiveSummaryView(summary)
{
    const [day, ...rest] = String(summary.date ?? '').split(' ');
    const meta = [`${summary.rounds} ROUNDS${summary.turns ? ` / ${summary.turns} TURNS` : ''}`, summary.realtime, `${summary.combatants} COMBATANTS`].filter(Boolean).join(' · ');

    return {
        ...summary,
        day,
        month: rest.join(' '),
        meta,
        tone: outcomeParts(summary.outcome).tone,
        outcomeWord: outcomeParts(summary.outcome).word,
        stamp: outcomeStampHtml(summary.outcome),
        search: [summary.name, summary.sceneName, summary.mvp, summary.nemesis, ...(summary.squad ?? []).flatMap(member => [member.callsign, member.pilot])].join(' ').toLowerCase(),
    };
}

function _participants(battle)
{
    const ids = new Set();

    for (const player of battle.players ?? [])
    {
        const actor = game.actors?.get(player.actorId);
        const pilot = actor?.system?.pilot?.value ?? null;

        for (const owned of [actor, pilot])
        {
            for (const user of game.users ?? [])
            {
                if (owned && !user.isGM && owned.testUserPermission?.(user, 'OWNER'))
                    ids.add(user.id);
            }
        }
    }

    return [...ids];
}

function _participated(summary, userId = game.user.id)
{
    return (summary?.participants ?? []).includes(userId);
}

function _canReadPack(pack)
{
    return !!pack && (game.user.isGM || !!pack.testUserPermission?.(game.user, 'OBSERVER'));
}

async function _askGM(kind, uuid = null)
{
    const { socketRequestWithAck } = await import('../socket.js');
    const result = await socketRequestWithAck('battleArchiveRequest', { kind, uuid, userId: game.user.id }, { timeoutMs: 10000 });

    if (result === undefined)
        ui.notifications.warn(localize('LA.battleArchive.needGm'));
    return result ?? null;
}

async function _postChatCard(uuid, summary)
{
    const content = renderLATemplateSync('battelog/archive-chat-card.html', archiveSummaryView(summary));

    await CONFIG.ChatMessage.documentClass.create(/** @type {any} */ ({
        content,
        speaker: { alias: localize('LA.battleArchive.chatAlias') },
        flags: { [MODULE_ID]: { [CHAT_FLAG]: uuid } },
    }));
}

/**
 * Save a broadcast battle into the Battle Archive compendium (GM only).
 * @param {{battle: any, telemetry?: any, outcome?: string, mvpId?: string|null, extraLines?: any[], name?: string, sceneName?: string}} data
 */
export async function saveBattleToArchive({ battle, telemetry = null, outcome = 'VICTORY', mvpId = null, extraLines = [], name = '', sceneName = '' })
{
    if (!game.user.isGM || !battle)
        return null;

    try
    {
        const pack = await _ensureArchivePack();
        const label = String(name ?? '').trim() || sceneName || localize('LA.battleArchive.defaultName');
        const summary = { ...summarizeBattle(battle, { outcome, mvpId, name: label, sceneName }), participants: _participants(battle) };
        const log = { version: ARCHIVE_VERSION, battle, outcome, mvpId, extraLines, scan: _scanState(battle) };

        const page = {
            name: localize('LA.battleArchive.debriefPage'),
            type: 'text',
            text: { content: renderLATemplateSync('battelog/archive-summary.html', { ...archiveSummaryView(summary), extraLines }) },
            flags: { [MODULE_ID]: telemetry ? { [LOG_FLAG]: log, [RAW_FLAG]: telemetry } : { [LOG_FLAG]: log } },
        };

        const entry = await withUnlockedPack(pack, () => CONFIG.JournalEntry.documentClass.create(/** @type {any} */ ({
            name: `${summary.date} · ${label}`,
            flags: { [MODULE_ID]: { [SUMMARY_FLAG]: summary } },
            pages: [page],
        }), { pack: pack.collection }));

        if (entry)
            await _postChatCard(entry.uuid, summary);
        return entry;
    }
    catch (err)
    {
        console.error('lancer-automations | Battle Archive save failed:', err);
        ui.notifications.error(localize('LA.battleArchive.saveFailed'));
        return null;
    }
}

async function _archivedLog(uuid)
{
    const entry = await fromUuid(uuid);
    const page = entry?.pages?.find(candidate => !!getLAFlag(candidate, LOG_FLAG));
    const log = page ? getLAFlag(page, LOG_FLAG) : null;
    return log?.battle ? { summary: getLAFlag(entry, SUMMARY_FLAG) ?? { name: entry.name }, log } : null;
}

async function _loadArchived(uuid)
{
    if (!_canReadPack(archivePack()))
        return game.user.isGM ? null : _askGM('log', uuid);

    const found = await _archivedLog(uuid);
    if (found && !game.user.isGM && !_participated(found.summary))
        return null;
    return found;
}

/**
 * GM side of a player's archive request: only battles that player took part in.
 * @param {{kind?: 'rows'|'log', uuid?: string|null, userId?: string|null}} [request]
 */
export async function answerArchiveRequest({ kind, uuid = null, userId = null } = {})
{
    const pack = archivePack();
    if (!game.user.isGM || !pack || !userId)
        return null;

    if (kind === 'rows')
        return (await _packRows(pack)).filter(row => _participated(row.summary, userId));

    const found = await _archivedLog(uuid);
    return found && _participated(found.summary, userId) ? found : null;
}

/**
 * Reopen a saved battle's recap, optionally after replaying the debrief intro.
 * @param {string} uuid
 * @param {{replay?: boolean}} [options]
 */
export async function openArchivedBattle(uuid, { replay = false } = {})
{
    const found = await _loadArchived(uuid);

    if (!found)
    {
        ui.notifications.warn(localize('LA.battleArchive.missing'));
        return;
    }

    const { summary, log } = found;
    const extraLines = log.extraLines ?? [];

    const archived = { uuid, name: summary.name ?? '', scan: log.scan ?? {} };

    if (replay && game.user.isGM)
    {
        game.socket.emit('module.lancer-automations', {
            action: 'battleLogPlayIntro',
            payload: { outcome: log.outcome, battle: log.battle, mvpId: log.mvpId, extraLines, archive: archived, recipients: summary.participants ?? [] },
        });
        _postChatCard(uuid, summary);
    }

    if (replay)
        await playTerminalIntro({ outcome: log.outcome, battle: log.battle, mvpId: log.mvpId, extraLines });

    openBattleLogRecap(log.battle, {
        outcome: log.outcome,
        mvpId: log.mvpId,
        archive: { ...archived, replay: () => openArchivedBattle(uuid, { replay: true }) },
    });
}

export async function archiveRows()
{
    const pack = archivePack();

    if (!_canReadPack(pack))
        return game.user.isGM ? [] : (await _askGM('rows')) ?? [];

    const rows = await _packRows(pack);
    return game.user.isGM ? rows : rows.filter(row => _participated(row.summary));
}

async function _packRows(pack)
{
    const path = `flags.${MODULE_ID}.${SUMMARY_FLAG}`;
    const index = await pack.getIndex({ fields: [path] });

    return [...index]
        .map(row => ({ uuid: row.uuid, summary: /** @type {any} */ (foundry.utils.getProperty(row, path)) }))
        .filter(row => row.summary)
        .sort((left, right) => (right.summary.savedAt ?? 0) - (left.summary.savedAt ?? 0));
}

export async function exportArchivedBattle(uuid)
{
    const entry = await fromUuid(uuid);
    if (!entry)
        return;

    const summary = getLAFlag(entry, SUMMARY_FLAG) ?? {};
    const slug = String(summary.name ?? entry.name).toLowerCase().replaceAll(/[^a-z0-9]+/g, '-').replaceAll(/(^-|-$)/g, '') || 'battle';
    const data = { type: EXPORT_TYPE, version: ARCHIVE_VERSION, entry: entry.toObject() };
    foundry.utils.saveDataToFile(JSON.stringify(data), 'application/json', `battle-log-${slug}.json`);
}

export async function importArchivedBattle(file)
{
    if (!game.user.isGM || !file)
        return null;

    try
    {
        const parsed = JSON.parse(await foundry.utils.readTextFromFile(file));

        if (parsed?.type !== EXPORT_TYPE || !parsed.entry)
        {
            ui.notifications.warn(localize('LA.battleArchive.importInvalid'));
            return null;
        }

        const { _id: _sourceId, folder: _sourceFolder, ...data } = parsed.entry;
        const pack = await _ensureArchivePack();
        const entry = await withUnlockedPack(pack, () => CONFIG.JournalEntry.documentClass.create(data, { pack: pack.collection }));
        ui.notifications.info(localizeFormat('LA.battleArchive.imported', { name: entry?.name ?? '' }));
        return entry;
    }
    catch (err)
    {
        console.error('lancer-automations | Battle Archive import failed:', err);
        ui.notifications.error(localize('LA.battleArchive.importInvalid'));
        return null;
    }
}

export async function renameArchivedBattle(uuid, name)
{
    const entry = await fromUuid(uuid);
    const label = String(name ?? '').trim();

    if (!entry || !label || !game.user.isGM)
        return;

    const summary = getLAFlag(entry, SUMMARY_FLAG) ?? {};
    await withUnlockedPack(entry.compendium ?? archivePack(), () => entry.update({
        name: `${summary.date ?? ''} · ${label}`,
        flags: { [MODULE_ID]: { [SUMMARY_FLAG]: { name: label } } },
    }));
}

export async function deleteArchivedBattle(uuid)
{
    const entry = await fromUuid(uuid);
    if (!entry || !game.user.isGM)
        return;
    await withUnlockedPack(entry.compendium ?? archivePack(), () => entry.delete());
}

export async function postArchivedBattleToChat(uuid)
{
    const entry = await fromUuid(uuid);
    const summary = entry ? getLAFlag(entry, SUMMARY_FLAG) : null;

    if (!summary)
    {
        ui.notifications.warn(localize('LA.battleArchive.missing'));
        return;
    }

    await _postChatCard(uuid, summary);
}

function _bindOpenButtons(root, uuid)
{
    for (const button of root.querySelectorAll('[data-la-archive-open]'))
    {
        button.addEventListener('click', (event) =>
        {
            event.preventDefault();
            openArchivedBattle(uuid, { replay: button.dataset.laArchiveOpen === 'replay' });
        });
    }

    for (const button of root.querySelectorAll('[data-la-archive-chat]'))
    {
        button.addEventListener('click', (event) =>
        {
            event.preventDefault();
            postArchivedBattleToChat(uuid);
        });
    }
}

Hooks.on('renderChatMessageHTML', (message, html) =>
{
    const uuid = getLAFlag(message, CHAT_FLAG);
    if (uuid && html)
        _bindOpenButtons(html, uuid);
});

Hooks.on('renderJournalEntryPageSheet', (sheet, element) =>
{
    const page = sheet?.document;
    const root = element instanceof HTMLElement ? element : element?.[0];

    if (!page || !root || !getLAFlag(page, LOG_FLAG))
        return;

    const summary = getLAFlag(page.parent, SUMMARY_FLAG);
    const content = root.querySelector('.journal-page-content');

    if (!summary || !content || content.querySelector('.la-blj-card'))
        return;

    const card = htmlToElement(renderLATemplateSync('battelog/archive-card.html', archiveSummaryView(summary)));
    content.classList.add('la-blj-has-card');
    content.prepend(card);
    _bindOpenButtons(card, page.parent.uuid);
});
