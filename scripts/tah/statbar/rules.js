import { getIsoStateForToken } from '../../setup/iso-settings.js';
import { isTokenInCombat, isTokenVisible } from '../../utils/lancer-token.js';
import { intelLevel } from '../../tools/intel.js';
import {
    SETTING_ENABLED, SETTING_DEFAULT_HIDDEN, SETTING_DEFAULT_COMBAT_ONLY, SETTING_DEFAULT_ALWAYS_SHOW, SETTING_DEFAULT_ROW_HEIGHT,
    SETTING_DEFAULT_PILOT_STRESS, SHOW_ALWAYS, SHOW_HOVER,
    ISO_SETTING_STATBAR,
    FLAG_HIDDEN, FLAG_DISABLED, FLAG_COMBAT_ONLY, FLAG_SHOW_MODE, FLAG_ROW_HEIGHT,
    FLAG_PILOT_STRESS, SETTING_TOKEN_WIDTH,
} from './config.js';
import { isAltHeld, _flashingTokens, _overlayHubs, getOriginalDrawBars } from './state.js';
import { getModuleSetting } from '../../tools/settings-utils.js';
import { getLAFlag } from '../../tools/flag-utils.js';

export function isEnabled()
{
    return getModuleSetting(SETTING_ENABLED);
}

export function _getIsoState(token, settingKey = ISO_SETTING_STATBAR)
{
    return getIsoStateForToken(token, settingKey);
}

export function getWorldSetting(key, fallback)
{
    return getModuleSetting(key) ?? fallback;
}

export function followsTokenWidth(actor)
{
    const key = SETTING_TOKEN_WIDTH[actor?.type];
    return !!key && getWorldSetting(key, false) === true;
}

// Per-token boolean flag; token override wins, else the world setting.
function tokenBoolFlag(tokenDoc, flag, settingKey)
{
    const value = getLAFlag(tokenDoc,flag);
    if (value === true || value === false)
        return value;
    return getWorldSetting(settingKey, false) === true;
}

export function statBarHidden(tokenDoc)
{
    return tokenBoolFlag(tokenDoc, FLAG_HIDDEN, SETTING_DEFAULT_HIDDEN);
}

export function statBarDisabled(tokenDoc)
{
    return getLAFlag(tokenDoc,FLAG_DISABLED) === true;
}

export function statBarCombatOnly(tokenDoc)
{
    return tokenBoolFlag(tokenDoc, FLAG_COMBAT_ONLY, SETTING_DEFAULT_COMBAT_ONLY);
}

export function statBarAlwaysShown(tokenDoc)
{
    const mode = getLAFlag(tokenDoc, FLAG_SHOW_MODE);
    if (mode === SHOW_ALWAYS || mode === SHOW_HOVER)
        return mode === SHOW_ALWAYS;
    return getWorldSetting(SETTING_DEFAULT_ALWAYS_SHOW, false) === true;
}

export function showsPilotStress(tokenDoc)
{
    return tokenBoolFlag(tokenDoc, FLAG_PILOT_STRESS, SETTING_DEFAULT_PILOT_STRESS);
}

export function statBarRowHeight(tokenDoc)
{
    const flagValue = getLAFlag(tokenDoc,FLAG_ROW_HEIGHT);
    if (Number.isFinite(flagValue) && flagValue > 0)
        return Number(flagValue);

    const fallback = getWorldSetting(SETTING_DEFAULT_ROW_HEIGHT, 0);
    return Number.isFinite(fallback) && fallback > 0 ? Number(fallback) : 0;
}

// Intel Bars row for this viewer: 'always', or 'combat' while the token is in combat.
export function barsShownTo(token, inCombat)
{
    const level = intelLevel(game.user, token, 'bars');
    return level === 'always' || (level === 'combat' && inCombat);
}

export function isStatBarActive()
{
    return !!getOriginalDrawBars() && !!isEnabled();
}

export function statBarAccess(token)
{
    if (!token)
        return null;
    if (statBarDisabled(token.document))
        return null;
    if (statBarHidden(token.document))
        return null;

    const inCombat = isTokenInCombat(token);
    if (statBarCombatOnly(token.document) && !inCombat)
        return null;
    if (barsShownTo(token, inCombat))
        return 'full';
    if (_flashingTokens.has(token.id) && intelLevel(game.user, token, 'bars') !== 'hide')
        return 'flash';
    return null;
}

export function shouldShowBars(token)
{
    if (!statBarAccess(token) || !isTokenVisible(token))
        return false;
    if (_flashingTokens.has(token.id) || token.controlled || token.hover)
        return true;
    if (token.targeted?.has(game.user))
        return true;
    if ((isAltHeld() || statBarAlwaysShown(token.document)) && isTokenVisible(token))
        return true;
    return false;
}

// Token-local y just below the bar stack, same anchor the nameplate uses; null when bars are off.
export function belowBarsY(token)
{
    const entry = _overlayHubs.get(token.id);
    if (!entry)
        return null;
    if (entry.barsShown === undefined)
        entry.barsShown = shouldShowBars(token);
    if (!entry.barsShown)
        return null;
    return token.h + 10 + (entry.totalHeight ?? 0) * ((entry.wrapper?.scale?.y ?? 1) - 1);
}

