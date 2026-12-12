import { _createInfoCard, _removeInfoCard, bindCardEscape, _runCardCallback, rollHudOpen } from "../cards.js";
import { MODULE_ID } from "../../tools/constants.js";
import { localize, localizeFormat, escapeHtml } from "../../tools/string-utils.js";
import { renderLATemplateSync } from "../../tools/template-utils.js";
import { deriveSaveDc } from "../../utils/lancer-token.js";
import { awaitPendingAck, cancelPendingAck } from "../../socket.js";
import { getTokenOwnerUserId } from "../network.js";
import { REASON_KEYS, isStunnedFail, checkLineHtml } from "../../tools/check-result.js";

const CHANNEL = `module.${MODULE_ID}`;
const outgoing = new Map();
const queuedRows = new Map();
const statusListeners = new Map();

const isSettled = row => row.state === 'done' || row.state === 'off';
const isRunning = row => row.state === 'hud';

function requestAskRow(userId, batchKey, row)
{
    const key = `${userId}|${batchKey}`;
    let batch = outgoing.get(key);

    if (!batch)
    {
        batch = [];
        outgoing.set(key, batch);
        setTimeout(() =>
        {
            outgoing.delete(key);
            game.socket.emit(CHANNEL, { action: 'checkAskRequest', payload: { targetUserId: userId, requestingUserId: game.user.id, rows: batch } });
        }, 0);
    }

    batch.push(row);
}

export function askOwnerToRoll(userId, batchKey, row, rowId = foundry.utils.randomID())
{
    const promise = awaitPendingAck(rowId, { userId, fallback: { completed: false, reason: 'disconnected' } });
    const extraData = { ...row.extraData };

    if (!extraData.contest)
        extraData.request = { ...(extraData.request ?? requestOf(row)), by: game.user.name };

    requestAskRow(userId, batchKey, {
        rowId,
        actorUuid: row.actor.uuid,
        stat: row.stat,
        title: row.title,
        targetVal: row.targetVal,
        extraData,
    });

    return { rowId, promise };
}

export function cancelAskRow(rowId)
{
    const entry = queuedRows.get(rowId);
    if (entry)
        entry.cancelled = true;
}

export function askRowDropped(askRow)
{
    return !!askRow && (!!queuedRows.get(askRow.rowId)?.cancelled || !game.users.get(askRow.by)?.active);
}

export function onRowStatus(rowId, status)
{
    statusListeners.get(rowId)?.(status);
}

export function resolveRollTarget(stat, title, target, targetStat = null)
{
    const upper = String(stat).toUpperCase();
    const token = target?.object ?? (target?.actor ? target : null);

    if (token?.actor)
    {
        const targetVal = deriveSaveDc(token.actor, targetStat);
        return { targetVal, targetToken: token, title: `${title || `${upper} Save`} (>= ${targetVal})` };
    }

    return { targetVal: typeof target === 'number' ? target : 10, targetToken: null, title: title || `${upper} Check` };
}

function rollWithHud(actor, stat, title, targetVal, extraData)
{
    const api = game.modules.get(MODULE_ID)?.api;
    return _runCardCallback(() => api.executeStatRoll(actor, stat, title, targetVal, { ...extraData, sendToOwner: false }));
}

export async function runRequestedRolls(payload, reply)
{
    const entries = (payload.rows ?? []).map(entry => ({ ...entry, cancelled: false }));
    for (const entry of entries)
        queuedRows.set(entry.rowId, entry);

    for (const entry of entries)
    {
        let result = { completed: false, reason: 'cancelled' };

        try
        {
            const actor = /** @type {any} */ (await fromUuid(entry.actorUuid));

            if (!actor)
                result = { completed: false, reason: 'notFound' };
            else if (!entry.cancelled)
            {
                game.socket.emit(CHANNEL, { action: 'checkAskStatus', payload: { requestId: entry.rowId, status: 'hud', targetUserId: payload.requestingUserId } });
                const askRow = { rowId: entry.rowId, by: payload.requestingUserId };
                const rolled = await rollWithHud(actor, entry.stat, entry.title, entry.targetVal, { ...entry.extraData, askRow });
                result = rolled?.completed ? rolled : { completed: false, reason: 'hudClosed' };
            }
        }
        catch (error)
        {
            console.error('lancer-automations | requested roll failed:', error);
            result = { completed: false };
        }
        finally
        {
            queuedRows.delete(entry.rowId);
            reply(entry.rowId, result);
        }
    }
}

function rowEnd(row)
{
    if (row.state === 'pending')
        return `<span class="la-check-status"><i class="fas fa-layer-group"></i> ${escapeHtml(localize('LA.checkAsk.inLine'))}</span>`;

    if (row.state === 'waiting')
        return `<span class="la-check-status"><i class="fas fa-hourglass-half"></i> ${escapeHtml(row.byName)}</span>`;

    if (isRunning(row))
    {
        const text = row.local ? localize('LA.checkAsk.hudOpen') : localizeFormat('LA.checkAsk.rollingBy', { name: row.byName });
        return `<span class="la-check-status is-rolling"><i class="fas fa-dice-d20"></i> ${escapeHtml(text)}</span>`;
    }

    if (row.state === 'done')
    {
        const total = row.result?.total ?? '?';
        if (row.extraData?.contest)
            return `<span class="la-check-verdict"><b>${total}</b></span>`;

        if (isStunnedFail({ stat: row.stat, passed: row.result?.passed, actor: row.actor }))
            return `<span class="la-check-verdict is-fail">${escapeHtml(localize('LA.checkAsk.stunned'))}</span>`;
        return `<span class="la-check-verdict ${row.result?.passed ? 'is-pass' : 'is-fail'}"><b>${total}</b> ${escapeHtml(localize(row.result?.passed ? 'LA.checkAsk.pass' : 'LA.checkAsk.fail'))}</span>`;
    }

    const reasonKey = REASON_KEYS[row.result?.reason] ?? 'LA.checkAsk.declined';

    return `<span class="la-check-status is-off">${escapeHtml(localize(reasonKey))}</span>`;
}

function rowStateClass(row)
{
    if (row.state === 'done')
        return row.extraData?.contest ? '' : (row.result?.passed ? 'pass' : 'fail');
    if (row.state === 'off')
        return 'off';
    if (isRunning(row))
        return 'now';
    return '';
}

function shared(rows, pick)
{
    const first = pick(rows[0]);
    return rows.every(row => pick(row) === first) ? first : null;
}

function requestOf(row, title = '')
{
    const vsToken = row.extraData?.targetTokenId ? canvas.tokens?.get(row.extraData.targetTokenId) : null;
    const check = localizeFormat(vsToken ? 'LA.forceCheckCard.save' : 'LA.forceCheckCard.check', { stat: String(row.stat).toUpperCase() });
    const vs = vsToken ? ` ${localizeFormat('LA.forceCheckCard.vs', { name: vsToken.name ?? '?' })}` : '';
    return { title: row.cardTitle || title || row.title || '', line: `${check} ≥ ${Number(row.targetVal) || 10}${vs}`, stakes: row.cardDescription || '' };
}

function dcLineHtml(rows)
{
    if (rows.some(row => row.extraData?.contest))
        return '';

    const stat = shared(rows, row => String(row.stat).toUpperCase());
    const targetVal = shared(rows, row => Number(row.targetVal) || 10);
    const vsId = shared(rows, row => row.extraData?.targetTokenId ?? '');

    if (!stat || targetVal === null || vsId === null)
        return '';

    const vsToken = vsId ? canvas.tokens?.get(vsId) : null;
    return checkLineHtml(stat, targetVal, vsToken, { image: true, save: !!vsId });
}

function progressHtml(rows)
{
    const done = rows.filter(isSettled).length;

    const dots = rows.map(row =>
    {
        if (isSettled(row))
            return '<i class="la-fire-dot la-fire-dot--done"></i>';
        return isRunning(row) ? '<i class="la-fire-dot la-fire-dot--now"></i>' : '<i class="la-fire-dot"></i>';
    }).join('');

    return `<span>${escapeHtml(localizeFormat('LA.checkAsk.rolledCount', { done, total: rows.length }))}</span><span class="la-fire-dots">${dots}</span>`;
}

function mountBoard(cardEl, rows, { progress = false, rowTemplate = 'cards/check-row.html', joinWith = '', onDone = () =>
{} } = {})
{
    const dcHtml = dcLineHtml(rows);
    const dcEl = cardEl.find('[data-role="dc-line"]');

    if (dcHtml)
        dcEl.html(dcHtml);
    else
        dcEl.remove();

    const render = () =>
    {
        cardEl.find('[data-role="rows"]').html(rows.map(row => renderLATemplateSync(rowTemplate, {
            id: row.id,
            state: rowStateClass(row),
            src: row.token?.document?.texture?.src ?? row.actor?.img ?? '',
            name: row.token?.name ?? row.actor?.name ?? '?',
            owner: row.byName ?? '',
            stat: String(row.stat ?? '').toUpperCase(),
            sub: row.sub,
            note: row.note,
            end: rowEnd(row),
        })).join(joinWith));

        if (progress)
            cardEl.find('[data-role="progress"]').html(progressHtml(rows));
    };

    const settle = (row, result) =>
    {
        if (isSettled(row))
            return;

        row.result = result;
        row.state = result?.completed ? 'done' : 'off';
        render();

        if (rows.every(isSettled))
            onDone();
    };

    const setStatus = (row, status) =>
    {
        if (isSettled(row))
            return;
        row.state = status;
        render();
    };

    return { render, settle, setStatus };
}

function assignOwner(row, sendToOwner)
{
    const ownerIds = sendToOwner && row.token ? getTokenOwnerUserId(row.token) : [game.user.id];
    row.local = !ownerIds.length || ownerIds.includes(game.user.id);
    row.userId = row.local ? game.user.id : ownerIds[0];
    row.byName = row.local ? localize('LA.forceCheckCard.you') : (game.users.get(row.userId)?.name ?? '?');

    const players = sendToOwner && row.token
        ? game.users.filter(user => !user.isGM && row.token.document?.testUserPermission(user, 'OWNER'))
        : [];

    const offline = players.length && !players.some(user => user.active)
        ? ` · ${escapeHtml(localizeFormat('LA.checkAsk.offline', { name: players[0].name }))}`
        : '';

    row.sub = `${escapeHtml(row.byName)}${offline}`;
}

export async function runLiveCheck({ rows: inputs, title = null, description = '', sendToOwner = true, hostCard = null, registerStop = null, versus = false })
{
    const batchKey = foundry.utils.randomID();
    const rows = inputs.map(input => ({ ...input, id: foundry.utils.randomID(), state: 'pending', extraData: { ...input.extraData } }));
    const sharedNote = shared(rows, row => row.cardDescription || '');

    for (const row of rows)
    {
        assignOwner(row, sendToOwner);
        row.note = sharedNote === null ? (row.cardDescription || '') : '';
        row.extraData.groupCard = true;
        if (!row.extraData.contest)
            row.extraData.request = requestOf(row, title);
        if (!row.local)
            row.state = 'waiting';
    }

    return new Promise((resolve) =>
    {
        let cardEl = null;
        let board = null;

        let unbindEscape = () =>
        {};

        let finished = false;

        const finish = () =>
        {
            if (finished)
                return;
            finished = true;
            for (const row of rows)
                statusListeners.delete(row.id);
            unbindEscape();
            if (!hostCard)
                _removeInfoCard(cardEl);
            resolve(rows.map(row => ({
                ...(row.result ?? { completed: false }),
                token: row.token,
                actor: row.actor,
                stat: row.stat,
                rolledBy: row.result?.rolledBy ?? (row.local ? game.user.name : (game.users.get(row.userId)?.name ?? '')),
            })));
        };

        const stop = () =>
        {
            for (const row of rows.filter(entry => !isSettled(entry) && !(entry.local && isRunning(entry))))
            {
                board.settle(row, { completed: false, reason: 'cancelled' });
                if (!row.local)
                    cancelPendingAck(row.id);
            }
        };

        if (hostCard)
        {
            cardEl = hostCard;
            cardEl.find('[data-live-host]').replaceWith(renderLATemplateSync('cards/check-ask.html'));
            cardEl.find('.dialog-buttons [data-action="cancel"]').contents().last().replaceWith(document.createTextNode(` ${localize('LA.checkAsk.stopWaiting')}`));
            registerStop?.(stop);
        }
        else
        {
            cardEl = _createInfoCard('checkAsk', {
                title: title ?? localize('LA.card.checkAsk'),
                description: sharedNote || description || '',
                cancelText: localize('LA.checkAsk.stopWaiting'),
                onCancel: stop,
            });
            unbindEscape = bindCardEscape(stop, rollHudOpen, () => cardEl);
        }

        const columns = versus && !!hostCard;
        if (columns)
            cardEl.find('[data-role="rows"]').addClass('la-card-contest la-check-versus');

        board = mountBoard(cardEl, rows, columns
            ? { rowTemplate: 'cards/check-col.html', joinWith: '<div class="la-card-contest-vs">VS</div>', onDone: finish }
            : { progress: true, onDone: finish });

        for (const row of rows.filter(entry => !entry.local))
        {
            const { promise } = askOwnerToRoll(row.userId, batchKey, row, row.id);
            statusListeners.set(row.id, () => board.setStatus(row, 'hud'));
            void promise.then(result => board.settle(row, result ?? { completed: false }));
        }

        board.render();

        void (async () =>
        {
            for (const row of rows.filter(entry => entry.local))
            {
                if (isSettled(row))
                    continue;

                board.setStatus(row, 'hud');
                let result = null;

                try
                {
                    result = await rollWithHud(row.actor, row.stat, row.title, row.targetVal, row.extraData);
                }
                catch (error)
                {
                    console.error('lancer-automations | check roll failed:', error);
                }

                board.settle(row, result?.completed ? result : { completed: false, reason: 'hudClosed' });
            }
        })();

        if (rows.every(isSettled))
            finish();
    });
}
