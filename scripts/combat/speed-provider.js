/* global Hooks, game, Color, CONST */

import { MODULE_ID } from '../tools/constants.js';
const ENABLED = 'enableBuiltinSpeedProvider';
const COLOR_STANDARD = 'speedProvider.colorStandard';
const COLOR_BOOST = 'speedProvider.colorBoost';
const COLOR_OVER_BOOST = 'speedProvider.colorOverBoost';

import { getModuleSetting } from "../tools/settings-utils.js";
import { getMovementBands } from "../movement/move-tracking.js";

export { tokenSpeed } from "../movement/move-tracking.js";

function isEnabled()
{
    return getModuleSetting(ENABLED);
}

function conflictModuleActive()
{
    return !!game.modules.get('lancer-speed-provider')?.active;
}

function getColor(key, fallback)
{
    try
    {
        const rawColor = getModuleSetting(key);
        return Color.from(rawColor ?? fallback);
    }
    catch
    {
        return Color.from(fallback);
    }
}

/** Speed tier ranges for a token (cumulative max distances in grid units), used by LancerTokenRuler to color segments. */
export function getSpeedRanges(token)
{
    const colors = {
        'standard': () => getColor(COLOR_STANDARD, '#1e88e5'),
        'boost': () => getColor(COLOR_BOOST, '#ffc107'),
        'boost-extra': () => Color.from('#ff7a1a'),
        'over-boost': () => getColor(COLOR_OVER_BOOST, '#d81b60')
    };

    const ranges = [];

    for (const band of getMovementBands(token).filter(entry => entry.size > 0))
    {
        const before = ranges.at(-1);
        let color = colors[band.name]?.() ?? getColor(COLOR_STANDARD, '#1e88e5');
        if (before?.name === band.name && Number(before.color) === Number(color))
            color = Color.from(Number(color) ^ 1);
        ranges.push({ name: band.name, color, max: band.max, granted: band.granted, icon: band.icon ?? null });
    }

    return ranges;
}

function registerSettings()
{
    game.settings.register(MODULE_ID, ENABLED, {
        scope: 'world',
        config: false,
        type: Boolean,
        default: true,
        requiresReload: true
    });
    game.settings.register(MODULE_ID, COLOR_STANDARD, {
        name: 'LA.settings.speedProvider.colorStandard.name', scope: 'client', type: String, default: '#1e88e5', config: false
    });
    game.settings.register(MODULE_ID, COLOR_BOOST, {
        name: 'LA.settings.speedProvider.colorBoost.name', scope: 'client', type: String, default: '#ffc107', config: false
    });
    game.settings.register(MODULE_ID, COLOR_OVER_BOOST, {
        name: 'LA.settings.speedProvider.colorOverBoost.name', scope: 'client', type: String, default: '#d81b60', config: false
    });
    game.settings.register(MODULE_ID, 'speedProvider.colorFreeMovement', {
        name: 'LA.settings.speedProvider.colorFreeMovement.name', scope: 'client', type: String, default: '#ffffff', config: false
    });
    game.settings.register(MODULE_ID, 'speedProvider.colorForceMovement', {
        name: 'LA.settings.speedProvider.colorForceMovement.name', scope: 'client', type: String, default: '#8B5CF6', config: false
    });
}

Hooks.once('init', () =>
{
    registerSettings();
});

Hooks.on('preCreateActiveEffect', (effect) =>
{
    if (!isEnabled() || conflictModuleActive())
        return;

    const MODES = CONST.ACTIVE_EFFECT_MODES;
    const frameLid = effect?.parent?.system?.loadout?.frame?.value?.system?.lid ?? null;

    if (effect.statuses?.size === 1 && effect.statuses.has('dangerzone') && frameLid === 'mf_tokugawa_alt_enkidu')
    {
        const changes = [...effect.changes, { key: 'system.speed', value: '3', mode: MODES.ADD, priority: 100 }];
        effect.updateSource({ changes });
    }
    else if (effect.statuses?.size === 1 && effect.statuses.has('core_power_active') && frameLid === 'mf_lycan')
    {
        const changes = [...effect.changes, { key: 'system.speed', value: '3', mode: MODES.ADD, priority: 100 }];
        effect.updateSource({ changes });
    }
});
