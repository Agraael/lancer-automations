/** Colour per action type. Quick, full, move, protocol and reaction match ACTION_DEFS in combat-bar.js. */
export const TAPE_COLORS = {
    quick:      '#ff9800',
    full:       '#e65100',
    move:       '#4caf50',
    protocol:   '#00e5e5',
    free:       '#f4e2c7',
    reaction:   '#be51ed',
    quicktech:  '#56d6d6',
    fulltech:   '#0f8f8f',
    invade:     '#7a7aff',
    overcharge: '#eb4034',
    attack:     '#dfe4ea',
    other:      '#9fb0c0'
};

export const ACTIVATION_GLYPHS = { protocol: 'cci cci-protocol', quick: 'mdi mdi-hexagon-slice-3', full: 'mdi mdi-hexagon-slice-6', free: 'cci cci-free-action', reaction: 'cci cci-reaction', quicktech: 'cci cci-tech-quick', fulltech: 'cci cci-tech-full', invade: 'cci cci-tech-quick' };

const MOVE_NAMES = new Set(['boost', 'move', 'standing up', 'fall', 'teleport']);

/**
 * Action type key for the tape, from an activation string plus the action name.
 * @param {string|null|undefined} activation
 * @param {string|null|undefined} actionName
 * @returns {string} A key of TAPE_COLORS.
 */
export function tapeType(activation, actionName)
{
    const name = String(actionName ?? '').toLowerCase().trim();
    if (name.startsWith('overcharge'))
        return 'overcharge';
    if (MOVE_NAMES.has(name))
        return 'move';

    const normalized = String(activation ?? '').toLowerCase().replaceAll(/[\s-]+/g, '_');
    if (normalized.includes('invade'))
        return 'invade';
    if (normalized.includes('tech'))
        return normalized.includes('full') ? 'fulltech' : 'quicktech';
    if (normalized.includes('protocol'))
        return 'protocol';
    if (normalized.includes('reaction'))
        return 'reaction';
    if (normalized.includes('free'))
        return 'free';
    if (normalized.includes('full'))
        return 'full';
    if (normalized.includes('quick'))
        return 'quick';
    return 'other';
}
