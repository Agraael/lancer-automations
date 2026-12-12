import { renderLATemplateSync } from './template-utils.js';
import { localize, localizeFormat, escapeHtml } from './string-utils.js';

export const REASON_KEYS = {
    cancelled: 'LA.checkAsk.cancelled',
    hudClosed: 'LA.checkAsk.hudClosed',
    disconnected: 'LA.checkAsk.disconnected',
    notFound: 'LA.checkAsk.notFound',
};

function asRoll(roll)
{
    if (!roll)
        return null;
    return roll instanceof Roll ? roll : Roll.fromData(roll);
}

export function isStunnedFail(entry)
{
    const upper = String(entry.stat ?? '').toUpperCase();
    return !entry.passed && (upper === 'HULL' || upper === 'AGI') && !!entry.actor?.statuses?.has?.('stunned');
}

export function checkLineHtml(stat, targetVal, vsToken, { image = false, save = !!vsToken } = {})
{
    const line = localizeFormat(save ? 'LA.forceCheckCard.save' : 'LA.forceCheckCard.check', { stat: String(stat).toUpperCase() });
    const name = vsToken ? escapeHtml(localizeFormat('LA.forceCheckCard.vs', { name: vsToken.name ?? vsToken.document?.name ?? '?' })) : '';
    let vs = '';

    if (vsToken)
        vs = image ? `<span class="la-card-force-dc-vs"><img src="${vsToken.document?.texture?.src ?? ''}" alt="">${name}</span>` : ` ${name}`;
    return `${escapeHtml(line)} <b>&ge; ${targetVal}</b>${vs}`;
}

export async function postCheckResult({ title, line = '', vsToken = null, stakes = '', entries, contest = null })
{
    const rolls = [];
    let passed = 0;
    let failed = 0;
    let noRoll = 0;

    const rows = entries.map(entry =>
    {
        const token = entry.token?.document ?? entry.token ?? null;
        const img = token?.texture?.src ?? entry.actor?.img ?? '';
        const name = token?.name ?? entry.actor?.name ?? '?';
        const roll = entry.completed ? asRoll(entry.roll) : null;
        const ownerParts = [escapeHtml(entry.rolledBy ?? '')];

        if (!entry.completed)
        {
            noRoll++;
            return { img, name, owner: ownerParts.join(' · '), state: 'off', label: localize(REASON_KEYS[entry.reason] ?? 'LA.checkAsk.declined') };
        }

        if (roll)
            rolls.push(roll);
        if (typeof entry.rerolledFrom === 'number')
            ownerParts.push(escapeHtml(localizeFormat('LA.checkResult.rerolled', { total: entry.rerolledFrom })));

        const stunned = !contest && isStunnedFail(entry);
        if (stunned)
            ownerParts.push(escapeHtml(localize('LA.checkResult.stunned')));

        let state = entry.passed ? 'pass' : 'fail';
        if (contest)
            state = entry.won ? 'pass' : 'fail';
        else if (entry.passed)
            passed++;
        else
            failed++;

        return {
            img,
            name,
            owner: ownerParts.filter(Boolean).join(' · '),
            state,
            formula: stunned ? '' : (roll?.formula ?? ''),
            label: stunned ? localize('LA.checkResult.autoFail') : String(entry.total ?? '?'),
            tooltip: stunned ? '' : (entry.tooltip ?? ''),
        };
    });

    let foot = '';
    if (contest)
        foot = contest.foot;
    else
    {
        const parts = [];
        if (passed)
            parts.push(localizeFormat('LA.checkResult.passed', { count: passed }));
        if (failed)
            parts.push(localizeFormat('LA.checkResult.failed', { count: failed }));
        if (noRoll)
            parts.push(localizeFormat('LA.checkResult.noRoll', { count: noRoll }));
        foot = escapeHtml(parts.join(' · '));
    }

    const content = renderLATemplateSync('chat/check-result.html', {
        title,
        line,
        vsImg: vsToken ? (vsToken.document?.texture?.src ?? vsToken.texture?.src ?? '') : '',
        stakes,
        rows,
        foot,
    });

    const messageData = { content, rolls, speaker: ChatMessage.getSpeaker() };
    ChatMessage.applyRollMode(messageData, game.settings.get('core', 'rollMode'));
    return ChatMessage.create(messageData);
}
