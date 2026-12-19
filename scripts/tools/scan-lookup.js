import { getModuleSetting } from './settings-utils.js';
import { getLAFlag } from './flag-utils.js';
import { isFriendly } from '../combat/overwatch.js';

const SCAN_NAME_RE = /^SCAN:\s/i;
export const DATALINKED_STATUS = 'datalinked';

function _observes(entry, user, allowGm)
{
    if (allowGm && user?.isGM)
        return true;
    return !!entry.testUserPermission?.(user, 'OBSERVER');
}

export function isScanJournal(entry)
{
    return !!getLAFlag(entry, 'scan')?.actorUuid || SCAN_NAME_RE.test(entry?.name ?? '');
}

export function getScanJournalsForActor(actor, options = {})
{
    const out = [];
    if (!actor)
        return out;

    const user = options.user ?? globalThis.game?.user;
    const allowGm = options.allowGm ?? false;
    const uuid = actor.uuid;
    const name = (actor.name ?? '').toLowerCase();

    for (const entry of globalThis.game?.journal ?? [])
    {
        let matched = getLAFlag(entry,'scan')?.actorUuid === uuid;
        if (!matched && name && SCAN_NAME_RE.test(entry.name ?? ''))
            matched = (entry.name ?? '').toLowerCase().includes(name);
        if (!matched)
            continue;
        if (!_observes(entry, user, allowGm))
            continue;
        out.push(entry);
    }

    return out;
}

function _scanRevealMode()
{
    return getModuleSetting('scanRevealMode', 'allies');
}

// Ally: friendly (token-factions aware) to a token `user` owns on the scene.
export function isActorAllyOfUser(actor, user)
{
    if (!actor || !user)
        return false;

    const tokens = actor.getActiveTokens?.() ?? [];
    if (!tokens.length)
        return false;

    const owned = (globalThis.canvas?.tokens?.placeables ?? [])
        .filter(own => own.actor?.testUserPermission?.(user, 'OWNER'));

    return tokens.some(token => owned.some(own => own.id !== token.id && isFriendly(own, token)));
}

export function isScannedByAll(actor)
{
    return !!getLAFlag(actor,'scannedByAll') || !!actor?.statuses?.has(DATALINKED_STATUS);
}

// World rules: everyone, player-owned tokens, or allies count as scanned without a scan.
export function isActorScannedForUser(actor, user)
{
    if (!actor || !user)
        return false;
    if (isScannedByAll(actor))
        return true;

    const mode = _scanRevealMode();
    if (mode === 'everyone')
        return true;
    if (actor.hasPlayerOwner && (mode === 'players' || mode === 'allies'))
        return true;
    if (getScanJournalsForActor(actor, { user }).length > 0)
        return true;
    return mode === 'allies' && isActorAllyOfUser(actor, user);
}
