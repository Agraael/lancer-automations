const BASE = 'modules/lancer-automations/icons/stats';

const ICON_FILES = {
    HP:           'hp.svg',
    Armor:        'armor.svg',
    Speed:        'speed.svg',
    'Heat Cap':   'heat.svg',
    Heat:         'heat.svg',
    Evasion:      'evasion.svg',
    'E-Def':      'edef.svg',
    Save:         'save.svg',
    Sensors:      'sensors.svg',
    Size:         'size.svg',
    Activations:  'activations.svg',
    Structure:    'structure.svg',
    Stress:       'stress.svg',
    Hull:         'hull.svg',
    Agi:          'agi.svg',
    Sys:          'sys.svg',
    Eng:          'eng.svg',
};

//rank.svg  or npc_tier.svg
/** @param {number|string|undefined} tier */
function _tierFile(tier)
{
    const tierNum = Number(tier);
    if (!Number.isFinite(tierNum))
        return '';
    if (tierNum <= 1)
        return 'npc_tier_1.svg';
    if (tierNum === 2)
        return 'npc_tier_2.svg';
    return 'npc_tier_3.svg';
}

/** @param {number|string|undefined} tier */
export function tierIconPath(tier)
{
    const file = _tierFile(tier);
    return file ? `${BASE}/${file}` : '';
}

/** @param {number|string|undefined} tier */
export function getTierIcon(tier)
{
    const path = tierIconPath(tier);
    if (!path)
        return '';
    return `<img class="la-stat-icon" src="${path}" alt="">`;
}

/** @param {string} label */
export function getStatIcon(label)
{
    const file = ICON_FILES[label];
    if (!file)
        return '';
    return `<img class="la-stat-icon" src="${BASE}/${file}" alt="">`;
}
