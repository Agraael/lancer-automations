import { getGateImmunityBonuses, consumeImmunityUse } from '../bonuses/genericBonuses.js';
import { removeEffectsByNameFromTokens } from '../bonuses/flagged-effects.js';
import { localizeFormat } from '../tools/string-utils.js';

function keepsHidden(token, cause)
{
    const marker = getGateImmunityBonuses(token.actor, 'hidden_loss', { ownerToken: token })
        .find(bonus => !bonus.causes?.length || bonus.causes.includes(cause));

    if (!marker)
        return false;
    consumeImmunityUse(token.actor, 'hidden_loss', null, { bonuses: [{ ...marker, context: { ...marker.context, ownerTokenId: token.id } }] }).catch(() => null);
    return true;
}

export function loseHiddenLine(token, cause, detail = '')
{
    if (!token?.actor?.statuses?.has('hidden') || keepsHidden(token, cause))
        return false;

    return localizeFormat(`LA.hide.cause.${cause}`, { detail: detail ?? '' }).trim();
}

export async function revealHidden(token, source = '')
{
    if (!token?.actor?.statuses?.has('hidden'))
        return;
    await removeEffectsByNameFromTokens({ tokens: [token], effectNames: ['hidden'], notify: source ? { source } : true });
}
