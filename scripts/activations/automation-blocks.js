import { LADialog } from '../tools/la-dialog.js';
import { renderLATemplateSync } from '../tools/template-utils.js';
import { escapeHtml } from '../tools/string-utils.js';

const FIELDS = {
    evaluate: { label: 'Evaluate' },
    activationCode: { label: 'Activation code' },
    onInit: { label: 'onInit' },
    onMessage: { label: 'onMessage' },
};

const INTENTS = {
    who: 'Who and where',
    state: 'State checks',
    event: 'About the event',
    limit: 'Limits',
    status: 'Statuses',
    bonus: 'Bonuses',
    vitals: 'Damage, HP, heat',
    move: 'Movement',
    block: 'Block or change',
    ask: 'Ask the player',
    art: 'Token art',
    chat: 'Chat and sound',
    deploy: 'Deployables and zones',
    flow: 'Flow and timing',
    setup: 'Item setup',
};

const ANY = ['*'];
const STATUS_TRIGGERS = ['onPreStatusApplied', 'onPreStatusRemoved', 'onStatusApplied', 'onStatusRemoved'];
const BLOCKABLE = ['onPreMove', 'onPreInvoluntaryMove', 'onPreStatusApplied', 'onPreStatusRemoved', 'onInitAttack', 'onInitTechAttack', 'onInitActivation', 'onInitCheck', 'onPreHpChange', 'onPreHeatChange', 'onPreStructure', 'onPreStress', 'onPreDamage'];
const DAMAGE_TYPES = [['Kinetic', 'Kinetic'], ['Energy', 'Energy'], ['Explosive', 'Explosive'], ['Burn', 'Burn'], ['Heat', 'Heat']];

export const quote = (text) => `'${String(text).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const ids = (list) => list.map(quote).join(', ');

const HIDDEN_KINDS = [['hideRules', 'skips Hide rules'], ['keepsHidden', 'keeps HIDDEN'], ['ignoresHidden', 'can target HIDDEN units']];
const HIDDEN_ROLL_TYPES = { attack: "'ranged', 'melee', 'nexus'", tech: "'tech_attack'", both: '' };

const HIDDEN_PARAMS = (kindParam) => [
    { name: 'ignore', type: 'picks', label: 'Skips', value: ['sight'], options: [['sight', 'in sight of hostiles'], ['engaged', 'while engaged']], showIf: { [kindParam]: 'hideRules' } },
    { name: 'causes', type: 'picks', label: 'After', value: ['attack'], options: [['attack', 'attacking'], ['tech', 'a tech attack'], ['activation', 'any activation'], ['seen', 'being seen']], showIf: { [kindParam]: 'keepsHidden' } },
    { name: 'often', type: 'choice', label: 'How often', value: 'always', options: [['always', 'always'], ['round', 'once per round']], showIf: { [kindParam]: 'keepsHidden' } },
    { name: 'hiddenRolls', type: 'choice', label: 'On', value: 'attack', options: [['attack', 'attacks'], ['tech', 'tech attacks'], ['both', 'both']], showIf: { [kindParam]: 'ignoresHidden' } },
    { name: 'whom', type: 'choice', label: 'Targets', value: 'any', options: [['any', 'any target'], ['status', 'only targets with a status']], showIf: { [kindParam]: 'ignoresHidden' } },
    { name: 'status', type: 'status', label: 'Status', value: { id: 'lockon' }, showIf: { [kindParam]: 'ignoresHidden', whom: 'status' } },
];

function hiddenBonusFields(kind, { ignore, causes, often, hiddenRolls, whom, status }, indent)
{
    const line = field => `,\n${indent}${field}`;

    if (kind === 'hideRules')
        return `type: 'immunity'${line("subtype: 'hide_rules'")}${line(`ignore: [${ids(ignore)}]`)}`;
    if (kind === 'keepsHidden')
        return `type: 'immunity'${line("subtype: 'hidden_loss'")}${line(`causes: [${ids(causes)}]`)}${often === 'round' ? line("frequency: 'round'") : ''}`;

    const rolls = HIDDEN_ROLL_TYPES[hiddenRolls];
    const condition = whom === 'status' ? line(`applyToCondition: target => api.hasStatus(target, ${quote(status?.id ?? 'lockon')})`) : '';
    return `type: 'target_modifier'${line("subtype: 'no_hidden'")}${rolls ? line(`rollTypes: [${rolls}]`) : ''}${condition}`;
}
const plain = (text) => String(text).replace(/[`$\\]/g, '');
const TOKEN = { me: 'reactorToken', them: 'triggerData.triggeringToken' };
const TOKENS = { me: '[reactorToken]', them: '[triggerData.triggeringToken]', hit: 'triggerData.hitTokens ?? []', picked: 'picked' };
const TARGET_OPTIONS = [['me', 'me'], ['them', 'the triggering token'], ['hit', 'the hit targets'], ['picked', 'the picked tokens']];
const COMPARE = { atLeast: '>=', atMost: '<=', below: '<', above: '>' };
const COMPARE_OPTIONS = [['atLeast', 'at least'], ['atMost', 'at most'], ['below', 'below'], ['above', 'above']];

function effectEntry(status)
{
    if (status?.custom)
        return `{ name: ${quote(status.custom.name)}, icon: ${quote(status.custom.icon)}, isCustom: true, description: ${quote(status.custom.description)} }`;
    return quote(status?.id ?? 'prone');
}

function durationCode(duration, single)
{
    switch (duration)
    {
        case 'end': return single ? `api.untilEndOfTurn(${single})` : `{ label: 'end', turns: 1, rounds: 0 }`;
        case 'start': return single ? `api.untilStartOfTurn(${single})` : `{ label: 'start', turns: 1, rounds: 0 }`;
        case 'myEnd': return 'api.untilEndOfTurn(reactorToken)';
        case 'myStart': return 'api.untilStartOfTurn(reactorToken)';
        case 'round': return 'api.untilEndOfRound()';
        case 'encounter': return 'api.untilEndOfEncounter()';
        case 'permanent': return `{ label: 'permanent' }`;
        default: return `{ label: 'indefinite' }`;
    }
}

const DURATION_OPTIONS = [['end', 'until end of its next turn'], ['start', 'until start of its next turn'], ['myEnd', 'until end of my next turn'], ['myStart', 'until start of my next turn'], ['round', 'until end of round'], ['encounter', 'until end of encounter'], ['indefinite', 'until removed'], ['permanent', 'permanent']];

export const BLOCKS = [
    {
        id: 'who',
        field: 'evaluate',
        intent: 'who',
        triggers: ANY,
        title: 'Who triggered it',
        params: [{ name: 'who', type: 'choice', label: 'Triggered by', value: 'me', options: [['me', 'me'], ['other', 'someone else'], ['ally', 'an ally'], ['hostile', 'a hostile token'], ['targeting', 'someone targeting me']] }],
        build: ({ who }) => ({
            me: `if (triggerData.triggeringToken?.id !== reactorToken.id)\n    return false;`,
            other: `if (triggerData.triggeringToken?.id === reactorToken.id)\n    return false;`,
            ally: `if (!api.isFriendly(reactorToken, triggerData.triggeringToken))\n    return false;`,
            hostile: `if (!api.isHostile(reactorToken, triggerData.triggeringToken))\n    return false;`,
            targeting: `if (!triggerData.isTarget)\n    return false;`,
        }[who]),
        note: 'Someone targeting me needs a trigger with targets: attacks, tech, damage, rolls, checks.',
    },
    {
        id: 'distance',
        field: 'evaluate',
        intent: 'who',
        triggers: ANY,
        title: 'How close',
        params: [{ name: 'mode', type: 'choice', label: 'They are', value: 'range', options: [['range', 'within N spaces'], ['sensors', 'within my sensors'], ['adjacent', 'adjacent']] }, { name: 'range', type: 'number', label: 'Spaces', value: 3, showIf: { mode: 'range' } }],
        build: ({ mode, range }) => ({
            range: `if ((triggerData.distanceToTrigger ?? Infinity) > ${range})\n    return false;`,
            sensors: `if ((triggerData.distanceToTrigger ?? Infinity) > api.getSensorRange_WithBonus(reactorToken))\n    return false;`,
            adjacent: `if (api.getMinGridDistance(reactorToken, triggerData.triggeringToken) > 1)\n    return false;`,
        }[mode]),
    },
    {
        id: 'los',
        field: 'evaluate',
        intent: 'who',
        triggers: ANY,
        title: 'Line of sight',
        params: [{ name: 'see', type: 'choice', label: 'I', value: 'yes', options: [['yes', 'can see them'], ['no', 'cannot see them']] }],
        build: ({ see }) => `if (${see === 'yes' ? '!' : ''}api.hasLineOfSight(reactorToken, triggerData.triggeringToken))\n    return false;`,
    },
    {
        id: 'statusCheck',
        field: 'evaluate',
        intent: 'state',
        triggers: ANY,
        title: 'Status on a token',
        params: [{ name: 'token', type: 'choice', label: 'Token', value: 'me', options: [['me', 'me'], ['them', 'the triggering token']] }, { name: 'mode', type: 'choice', label: 'Has', value: 'any', options: [['any', 'any of'], ['all', 'all of'], ['none', 'none of']] }, { name: 'statuses', type: 'statuses', label: 'Statuses', value: ['prone'] }],
        build: ({ token, mode, statuses }) =>
        {
            const subject = TOKEN[token];
            if (mode === 'all')
                return `if (![${ids(statuses)}].every(id => api.hasStatus(${subject}, id)))\n    return false;`;
            return `if (${mode === 'any' ? '!' : ''}api.hasStatus(${subject}, ${ids(statuses)}))\n    return false;`;
        },
    },
    {
        id: 'vitals',
        field: 'evaluate',
        intent: 'state',
        triggers: ANY,
        title: 'HP, heat, structure or stress',
        params: [{ name: 'token', type: 'choice', label: 'Token', value: 'me', options: [['me', 'me'], ['them', 'the triggering token']] }, { name: 'stat', type: 'choice', label: 'Stat', value: 'hp', options: [['hp', 'HP'], ['heat', 'heat'], ['structure', 'structure'], ['stress', 'stress']] }, { name: 'compare', type: 'choice', label: 'Is', value: 'atLeast', options: COMPARE_OPTIONS }, { name: 'amount', type: 'number', label: 'Value', value: 50 }, { name: 'unit', type: 'choice', label: 'In', value: 'percent', options: [['percent', '% of max'], ['points', 'points']] }],
        build: ({ token, stat, compare, amount, unit }) => `const stat = ${TOKEN[token]}.actor?.system?.${stat};\nif (!stat?.max)\n    return false;\nconst current = ${unit === 'percent' ? 'stat.value * 100 / stat.max' : 'stat.value'};\nif (!(current ${COMPARE[compare]} ${amount}))\n    return false;`,
    },
    {
        id: 'turn',
        field: 'evaluate',
        intent: 'state',
        triggers: ANY,
        title: 'Turn and actions',
        params: [{ name: 'check', type: 'choice', label: 'Only if', value: 'myTurn', options: [['myTurn', 'it is my turn'], ['notMyTurn', 'it is not my turn'], ['reaction', 'my reaction is available'], ['danger', 'I am in the Danger Zone']] }],
        build: ({ check }) => ({
            myTurn: `if (!api.isCurrentTurnActive(reactorToken))\n    return false;`,
            notMyTurn: `if (api.isCurrentTurnActive(reactorToken))\n    return false;`,
            reaction: `if (!api.hasReactionAvailable(reactorToken))\n    return false;`,
            danger: `if (!api.inDangerZone(reactorToken))\n    return false;`,
        }[check]),
    },
    {
        id: 'itemState',
        field: 'evaluate',
        intent: 'state',
        triggers: ANY,
        title: 'This item',
        params: [{ name: 'state', type: 'choice', label: 'Only if it is', value: 'usable', options: [['usable', 'usable'], ['on', 'activated'], ['off', 'not activated']] }],
        build: ({ state }) => ({
            usable: `if (!api.isItemUsable(item))\n    return false;`,
            on: `if (!api.isItemActivated(reactorToken, item))\n    return false;`,
            off: `if (api.isItemActivated(reactorToken, item))\n    return false;`,
        }[state]),
    },
    {
        id: 'gateCheck',
        field: 'evaluate',
        intent: 'limit',
        triggers: ANY,
        title: 'Limit not used yet',
        pair: 'limitSpend',
        params: [{ name: 'key', type: 'text', label: 'Limit name', value: 'my_limit' }],
        build: ({ key }) => `if (!api.checkGate(reactorToken, ${quote(key)}))\n    return false;`,
    },
    {
        id: 'eventStatus',
        field: 'evaluate',
        intent: 'event',
        triggers: STATUS_TRIGGERS,
        title: 'The status is',
        params: [{ name: 'mode', type: 'choice', label: 'Status', value: 'oneOf', options: [['oneOf', 'is one of'], ['notOneOf', 'is not one of']] }, { name: 'statuses', type: 'statuses', label: 'Statuses', value: ['prone'], allowNames: true }],
        build: ({ mode, statuses }) => `const changed = [triggerData.statusId, triggerData.effect?.name];\nif (${mode === 'oneOf' ? '!' : ''}[${ids(statuses)}].some(id => changed.includes(id)))\n    return false;`,
    },
    {
        id: 'attack',
        field: 'evaluate',
        intent: 'event',
        triggers: ['onInitAttack', 'onAttack', 'onHit', 'onMiss', 'onPreDamage', 'onDamage'],
        title: 'The attack',
        params: [{ name: 'kind', type: 'choice', label: 'Only', value: 'ranged', options: [['ranged', 'ranged attacks'], ['melee', 'melee attacks'], ['weapon', 'with a weapon LID'], ['crit', 'with a crit (on hit)']] }, { name: 'lid', type: 'text', label: 'Weapon LID', value: 'mw_assault_rifle', showIf: { kind: 'weapon' } }],
        build: ({ kind, lid }) => ({
            ranged: `if (!triggerData.isRangedAttack())\n    return false;`,
            melee: `if (triggerData.isRangedAttack())\n    return false;`,
            weapon: `if (triggerData.weapon?.system?.lid !== ${quote(lid)})\n    return false;`,
            crit: `if (!(triggerData.targets ?? []).some(entry => entry.crit))\n    return false;`,
        }[kind]),
    },
    {
        id: 'damage',
        field: 'evaluate',
        intent: 'event',
        triggers: ['onDamage'],
        title: 'The damage',
        params: [{ name: 'mode', type: 'choice', label: 'Only if', value: 'total', options: [['total', 'the total is at least'], ['type', 'it includes the type']] }, { name: 'amount', type: 'number', label: 'Total', value: 5, showIf: { mode: 'total' } }, { name: 'type', type: 'choice', label: 'Type', value: 'Energy', options: DAMAGE_TYPES, showIf: { mode: 'type' } }],
        build: ({ mode, amount, type }) => (mode === 'total'
            ? `const total = (triggerData.damages ?? []).reduce((sum, value) => sum + value, 0);\nif (total < ${amount})\n    return false;`
            : `if (!(triggerData.types ?? []).includes(${quote(type)}))\n    return false;`),
    },
    {
        id: 'action',
        field: 'evaluate',
        intent: 'event',
        triggers: ['onInitActivation', 'onActivation', 'onPostActivation', 'onInitEndActivation', 'onEndActivation', 'onPostEndActivation'],
        title: 'The action',
        params: [{ name: 'name', type: 'choice', label: 'Action', value: 'Boost', options: ['Boost', 'Overcharge', 'Brace', 'Stabilize', 'Skirmish', 'Barrage', 'Grapple', 'Ram', 'Hide', 'Search', 'Invade', 'Fight', 'Full Repair', 'other'].map(name => [name, name]) }, { name: 'other', type: 'text', label: 'Action name', value: 'My Action', showIf: { name: 'other' } }],
        build: ({ name, other }) => `if (triggerData.actionName !== ${quote(name === 'other' ? other : name)})\n    return false;`,
    },
    {
        id: 'change',
        field: 'evaluate',
        intent: 'event',
        triggers: ['onPreHpChange', 'onHpLoss', 'onPreHeatChange', 'onHeatGain'],
        title: 'The HP or heat change',
        params: [{ name: 'mode', type: 'choice', label: 'Only if', value: 'zero', options: [['zero', 'HP would drop to 0 (onPreHpChange)'], ['lost', 'lost N HP or more (onHpLoss)'], ['overcap', 'heat goes over the cap (onHeatGain)'], ['gained', 'gained N heat or more (onHeatGain)']] }, { name: 'amount', type: 'number', label: 'N', value: 5, showIf: { mode: ['lost', 'gained'] } }],
        build: ({ mode, amount }) => ({
            zero: `if (triggerData.newHP > 0 || triggerData.previousHP <= 0)\n    return false;`,
            lost: `if (triggerData.hpLost < ${amount})\n    return false;`,
            overcap: `if ((triggerData.currentHeat ?? 0) <= (reactorToken.actor.system.heat?.max ?? 0))\n    return false;`,
            gained: `if (triggerData.heatChange < ${amount})\n    return false;`,
        }[mode]),
    },
    {
        id: 'move',
        field: 'evaluate',
        intent: 'event',
        triggers: ['onPreMove', 'onMove', 'onPostMove', 'onPreInvoluntaryMove', 'onInvoluntaryMove', 'onPostInvoluntaryMove'],
        title: 'The move',
        params: [{ name: 'mode', type: 'choice', label: 'Only if', value: 'voluntary', options: [['voluntary', 'voluntary and not rerouted'], ['spaces', 'N spaces or more (onMove)'], ['noTeleport', 'not a teleport']] }, { name: 'spaces', type: 'number', label: 'Spaces', value: 3, showIf: { mode: 'spaces' } }],
        build: ({ mode, spaces }) => ({
            voluntary: `if (triggerData.moveInfo?.isInvoluntary || triggerData.moveInfo?.isModified)\n    return false;`,
            spaces: `if (triggerData.distanceMoved < ${spaces})\n    return false;`,
            noTeleport: `if (triggerData.moveInfo?.isTeleport)\n    return false;`,
        }[mode]),
    },
    {
        id: 'roll',
        field: 'evaluate',
        intent: 'event',
        triggers: ['onRoll'],
        title: 'The roll',
        params: [{ name: 'rollType', type: 'choice', label: 'Roll', value: 'skillRoll', options: [['any', 'any roll'], ['attackRoll', 'attack'], ['techAttackRoll', 'tech attack'], ['damageRoll', 'damage'], ['skillRoll', 'skill check'], ['structureRoll', 'structure'], ['stressRoll', 'stress']] }, { name: 'outcome', type: 'choice', label: 'Result', value: 'failed', options: [['any', 'any result'], ['failed', 'failed'], ['passed', 'succeeded']] }, { name: 'first', type: 'choice', label: 'Rerolls', value: 'first', options: [['first', 'first roll only'], ['all', 'rerolls too']] }],
        build: ({ rollType, outcome, first }) => [
            rollType !== 'any' ? `if (triggerData.rollType !== ${quote(rollType)})\n    return false;` : '',
            outcome !== 'any' ? `if (triggerData.success !== ${outcome === 'passed'})\n    return false;` : '',
            first === 'first' ? `if (triggerData.isReroll)\n    return false;` : '',
        ].filter(Boolean).join('\n'),
    },
    {
        id: 'search',
        field: 'evaluate',
        intent: 'event',
        triggers: ['onSearch'],
        title: 'The Search',
        params: [{ name: 'outcome', type: 'choice', label: 'Only if', value: 'found', options: [['found', 'the unit was found'], ['missed', 'the unit stayed hidden'], ['any', 'either way']] }, { name: 'side', type: 'choice', label: 'I am', value: 'any', options: [['any', 'either side'], ['searcher', 'the searcher'], ['searched', 'the one searched']] }],
        build: ({ outcome, side }) => [
            outcome !== 'any' ? `if (triggerData.found !== ${outcome === 'found'})\n    return false;` : '',
            side === 'searcher' ? `if (triggerData.triggeringToken?.id !== reactorToken.id)\n    return false;` : '',
            side === 'searched' ? `if (triggerData.target?.id !== reactorToken.id)\n    return false;` : '',
        ].filter(Boolean).join('\n'),
    },
    {
        id: 'tableRoll',
        field: 'evaluate',
        intent: 'event',
        triggers: ['onStructure', 'onStress'],
        title: 'The structure or stress result',
        params: [{ name: 'compare', type: 'choice', label: 'Result is', value: 'atMost', options: COMPARE_OPTIONS }, { name: 'value', type: 'number', label: 'Value', value: 1 }],
        build: ({ compare, value }) => `if (!(triggerData.rollResult ${COMPARE[compare]} ${value}))\n    return false;`,
    },
    {
        id: 'round',
        field: 'evaluate',
        intent: 'event',
        triggers: ['onRoundStart', 'onRoundEnd'],
        title: 'The round',
        params: [{ name: 'compare', type: 'choice', label: 'Round is', value: 'atLeast', options: [['exactly', 'exactly'], ...COMPARE_OPTIONS] }, { name: 'round', type: 'number', label: 'Round', value: 3 }],
        build: ({ compare, round }) => `if (!(triggerData.round ${compare === 'exactly' ? '===' : COMPARE[compare]} ${round}))\n    return false;`,
    },

    {
        id: 'applyStatus',
        field: 'activationCode',
        intent: 'status',
        triggers: ANY,
        title: 'Apply a status',
        params: [{ name: 'mode', type: 'choice', label: 'Do', value: 'apply', options: [['apply', 'apply it'], ['toggle', 'toggle it (remove it when it is on)']] }, { name: 'target', type: 'choice', label: 'To', value: 'me', options: TARGET_OPTIONS }, { name: 'status', type: 'status', label: 'Status', value: { id: 'invisible' }, allowCustom: true }, { name: 'duration', type: 'choice', label: 'Lasts', value: 'end', options: DURATION_OPTIONS }],
        build: ({ mode, target, status, duration }) =>
        {
            if (mode === 'toggle')
            {
                const name = quote(status?.custom ? status.custom.name : (status?.id ?? 'prone'));
                const isOn = status?.custom ? `api.findEffectOnToken(subject, ${name})` : `api.hasStatus(subject, ${name})`;
                return `for (const subject of ${TOKENS[target]})\n{\n    if (${isOn})\n        await api.removeEffectsByNameFromTokens({ tokens: [subject], effectNames: [${name}] });\n    else\n        await api.applyEffectsToTokens({ tokens: [subject], effectNames: [${effectEntry(status)}], duration: ${durationCode(duration, 'subject')} });\n}`;
            }

            return `await api.applyEffectsToTokens({\n    tokens: ${TOKENS[target]},\n    effectNames: [${effectEntry(status)}],\n    duration: ${durationCode(duration, { me: 'reactorToken', them: 'triggerData.triggeringToken' }[target])}\n});`;
        },
        note: 'The picked tokens come from the Pick tokens block.',
    },
    {
        id: 'removeStatus',
        field: 'activationCode',
        intent: 'status',
        triggers: ANY,
        title: 'Remove statuses',
        params: [{ name: 'target', type: 'choice', label: 'From', value: 'me', options: TARGET_OPTIONS }, { name: 'statuses', type: 'statuses', label: 'Statuses', value: ['prone'], allowNames: true }],
        build: ({ target, statuses }) => `await api.removeEffectsByNameFromTokens({\n    tokens: ${TOKENS[target]},\n    effectNames: [${ids(statuses)}],\n    notify: true\n});`,
        note: 'Names match loosely: "slow" also removes "Slowed".',
    },
    {
        id: 'saveStatus',
        field: 'activationCode',
        intent: 'status',
        triggers: ANY,
        title: 'Save or take a status',
        params: [{ name: 'target', type: 'choice', label: 'Who saves', value: 'hit', options: TARGET_OPTIONS.filter(([key]) => key !== 'me') }, { name: 'stat', type: 'choice', label: 'Save with', value: 'SYS', options: [['HULL', 'HULL'], ['AGI', 'AGI'], ['SYS', 'SYS'], ['ENG', 'ENG']] }, { name: 'status', type: 'status', label: 'On a fail', value: { id: 'impaired' }, allowCustom: true }, { name: 'duration', type: 'choice', label: 'Lasts', value: 'end', options: DURATION_OPTIONS }],
        build: ({ target, stat, status, duration }) => `await api.executeSaveVsEffect(${TOKENS[target]}, {\n    stat: ${quote(stat)},\n    title: activationName,\n    origin: reactorToken,\n    effects: [${effectEntry(status)}],\n    duration: ${durationCode(duration)}\n});`,
    },

    {
        id: 'rollBonus',
        field: 'activationCode',
        intent: 'bonus',
        triggers: ['onInitAttack', 'onInitTechAttack', 'onInitCheck'],
        title: 'Bonus on this roll',
        params: [{ name: 'type', type: 'choice', label: 'Give', value: 'accuracy', options: [['accuracy', 'Accuracy'], ['difficulty', 'Difficulty']] }, { name: 'val', type: 'number', label: 'Amount', value: 1 }],
        build: ({ type, val }) => `triggerData.flowState.injectBonus({\n    name: activationName,\n    type: ${quote(type)},\n    val: ${val}\n});`,
    },
    {
        id: 'attackDamage',
        field: 'activationCode',
        intent: 'bonus',
        triggers: ['onAttack'],
        title: 'Extra damage on this attack',
        params: [{ name: 'dice', type: 'text', label: 'Damage', value: '1d6' }, { name: 'type', type: 'choice', label: 'Type', value: 'Kinetic', options: DAMAGE_TYPES }],
        build: ({ dice, type }) => `await api.injectBonusToFlowState(triggerData.flowState, {\n    name: activationName,\n    type: 'damage',\n    damage: [{ val: ${quote(dice)}, type: ${quote(type)} }]\n});`,
    },
    {
        id: 'laterBonus',
        field: 'activationCode',
        intent: 'bonus',
        triggers: ANY,
        title: 'Bonus for later',
        params: [{ name: 'who', type: 'choice', label: 'For', value: 'me', options: [['me', 'me'], ['them', 'the triggering token']] }, { name: 'type', type: 'choice', label: 'Give', value: 'accuracy', options: [['accuracy', 'Accuracy'], ['difficulty', 'Difficulty'], ...HIDDEN_KINDS] }, { name: 'val', type: 'number', label: 'Amount', value: 1, showIf: { type: ['accuracy', 'difficulty'] } }, { name: 'rolls', type: 'choice', label: 'On', value: 'attack', options: [['attack', 'attacks'], ['check', 'checks']], showIf: { type: ['accuracy', 'difficulty'] } }, ...HIDDEN_PARAMS('type'), { name: 'until', type: 'choice', label: 'Until', value: 'next', options: [['next', 'the next roll'], ['end', 'end of turn'], ['round', 'end of round']], showIf: { type: ['accuracy', 'difficulty'] } }, { name: 'untilHidden', type: 'choice', label: 'Until', value: 'end', options: [['end', 'end of turn'], ['round', 'end of round']], showIf: { type: HIDDEN_KINDS.map(([kind]) => kind) } }],
        build: (values) =>
        {
            const { who, type, val, rolls, until, untilHidden } = values;
            const hidden = HIDDEN_KINDS.some(([kind]) => kind === type);
            const fields = hidden ? hiddenBonusFields(type, values, '    ') : `type: ${quote(type)},\n    val: ${val},\n    rollTypes: [${quote(rolls)}]${until === 'next' ? ',\n    uses: 1' : ''}`;
            const end = hidden ? untilHidden : until;
            return `await api.addGlobalBonus(${TOKEN[who]}.actor, {\n    name: activationName,\n    ${fields}\n}, {\n    duration: ${quote(end === 'end' ? 'end' : '1 Round')},\n    origin: reactorToken\n});`;
        },
    },
    {
        id: 'statusBonus',
        field: 'activationCode',
        intent: 'bonus',
        triggers: ['onStatusApplied', 'onStatusRemoved'],
        title: 'Bonus while a status is on',
        params: [{ name: 'type', type: 'choice', label: 'Give', value: 'difficulty', options: [['accuracy', 'Accuracy'], ['difficulty', 'Difficulty']] }, { name: 'val', type: 'number', label: 'Amount', value: 1 }, { name: 'targeter', type: 'choice', label: 'Applies to', value: 'theirs', options: [['mine', 'my rolls'], ['theirs', 'attacks against me']] }],
        build: ({ type, val, targeter }) => `const bonusId = \`\${activationName}_\${reactorToken.id}\`;\nif (triggerType === 'onStatusApplied')\n    await api.addConstantBonus(reactorToken.actor, { id: bonusId, name: activationName, type: ${quote(type)}, val: ${val}, rollTypes: ['attack']${targeter === 'theirs' ? ', applyToTargetter: true' : ''} });\nelse\n    await api.removeConstantBonus(reactorToken.actor, bonus => bonus.id === bonusId);`,
    },

    {
        id: 'dealDamage',
        field: 'activationCode',
        intent: 'vitals',
        triggers: ANY,
        title: 'Deal damage',
        params: [{ name: 'target', type: 'choice', label: 'To', value: 'them', options: TARGET_OPTIONS }, { name: 'scale', type: 'choice', label: 'Amount', value: 'fixed', options: [['fixed', 'a fixed value'], ['tier', 'by tier']] }, { name: 'amount', type: 'text', label: 'Damage', value: '2', showIf: { scale: 'fixed' } }, { name: 'tiers', type: 'text', label: 'Tier 1, 2, 3', value: '2, 3, 4', showIf: { scale: 'tier' } }, { name: 'type', type: 'choice', label: 'Type', value: 'Kinetic', options: DAMAGE_TYPES }, { name: 'ap', type: 'choice', label: 'Armor piercing', value: 'no', options: [['no', 'no'], ['yes', 'yes']] }],
        build: ({ target, scale, amount, tiers, type, ap }) => `${scale === 'tier' ? `const amount = api.tierValue(reactorToken, [${String(tiers).split(',').map(value => Number(value) || 0).join(', ')}]);\n` : ''}await api.executeDamageRoll(reactorToken, ${TOKENS[target]}, ${scale === 'tier' ? 'amount' : quote(amount)}, ${quote(type)}, activationName${ap === 'yes' ? ', { ap: true }' : ''});`,
    },
    {
        id: 'changeStat',
        field: 'activationCode',
        intent: 'vitals',
        triggers: ANY,
        title: 'Change HP, heat, burn or overshield',
        params: [{ name: 'token', type: 'choice', label: 'Token', value: 'me', options: [['me', 'me'], ['them', 'the triggering token']] }, { name: 'stat', type: 'choice', label: 'Stat', value: 'hp', options: [['hp', 'HP'], ['heat', 'heat'], ['burn', 'burn'], ['overshield', 'overshield']] }, { name: 'op', type: 'choice', label: 'Do', value: 'add', options: [['add', 'add'], ['remove', 'remove'], ['set', 'set to']] }, { name: 'amount', type: 'number', label: 'Amount', value: 2 }],
        build: ({ token, stat, op, amount }) =>
        {
            const path = stat === 'burn' ? 'system.burn' : `system.${stat}.value`;
            const read = stat === 'burn' ? '(subject.actor.system.burn ?? 0)' : `(subject.actor.system.${stat}?.value ?? 0)`;
            const next = op === 'set' ? `${amount}` : `${read} ${op === 'add' ? '+' : '-'} ${amount}`;
            const clamp = stat === 'hp' ? `Math.min(subject.actor.system.hp.max, Math.max(0, ${next}))` : `Math.max(0, ${next})`;
            return `const subject = ${TOKEN[token]};\nawait api.updateTokenSystem(subject, { ${quote(path)}: ${clamp} });`;
        },
        note: 'For another player’s token the GM writes it a moment later.',
    },
    {
        id: 'spendReaction',
        field: 'activationCode',
        intent: 'vitals',
        triggers: ANY,
        title: 'Spend my reaction',
        build: () => `await api.executeSimpleActivation(reactorToken.actor, {\n    title: activationName,\n    action: { name: activationName, activation: 'Reaction' },\n    detail: ''\n});`,
    },
    {
        id: 'moveToken',
        field: 'activationCode',
        intent: 'move',
        triggers: ANY,
        title: 'Move a token',
        params: [{ name: 'kind', type: 'choice', label: 'Move', value: 'knockback', options: [['knockback', 'knock back'], ['boost', 'let me Boost'], ['free', 'free move (ruler)'], ['teleport', 'teleport me']] }, { name: 'target', type: 'choice', label: 'Who', value: 'hit', options: TARGET_OPTIONS.filter(([key]) => key !== 'me'), showIf: { kind: 'knockback' } }, { name: 'spaces', type: 'number', label: 'Spaces', value: 2, showIf: { kind: ['knockback', 'teleport'] } }],
        build: ({ kind, target, spaces }) => ({
            knockback: `await api.knockBackToken(${TOKENS[target]}, ${spaces}, {\n    title: activationName,\n    triggeringToken: reactorToken,\n    actionName: activationName,\n    item\n});`,
            boost: `await api.asOwner(reactorToken).boostMove(reactorToken, { title: activationName, description: 'Boost now.' });`,
            free: `await api.asOwner(reactorToken).moveTokenRuler(reactorToken, { free: true, title: activationName, description: 'Move without spending movement.' });`,
            teleport: `await api.moveToken(reactorToken, { teleport: true, range: ${spaces} });`,
        }[kind]),
    },

    {
        id: 'block',
        field: 'activationCode',
        intent: 'block',
        triggers: BLOCKABLE,
        title: 'Block it',
        params: [{ name: 'reason', type: 'text', label: 'Reason shown', value: 'blocks it' }],
        build: ({ reason }) => `const cancel = triggerData.cancelTriggeredMove ?? triggerData.cancelChange ?? triggerData.cancelAttack ?? triggerData.cancelTechAttack\n    ?? triggerData.cancelAction ?? triggerData.cancelCheck ?? triggerData.cancelHpChange ?? triggerData.cancelHeatChange\n    ?? triggerData.cancelStructure ?? triggerData.cancelStress ?? triggerData.cancelDamage;\ncancel?.(\`\${reactorToken.name} ${plain(reason)}.\`);`,
        note: 'One block for every trigger that can be stopped. Keep it before any await.',
    },
    {
        id: 'setResult',
        field: 'activationCode',
        intent: 'block',
        triggers: ['onPreHpChange', 'onPreHeatChange', 'onStructure', 'onStress', 'onRoll'],
        title: 'Set the result',
        params: [{ name: 'value', type: 'number', label: 'New value', value: 1 }],
        build: ({ value }) => `if (triggerData.modifyHpChange)\n    triggerData.modifyHpChange(${value}, \`\${reactorToken.name}: \${activationName}\`);\nelse if (triggerData.modifyHeatChange)\n    triggerData.modifyHeatChange(${value}, \`\${reactorToken.name}: \${activationName}\`);\nelse if (triggerData.modifyRoll)\n    triggerData.modifyRoll(${value});\nelse if (triggerData.changeRoll)\n    await triggerData.changeRoll(${value}, activationName);`,
        note: 'New HP, new heat, the structure or stress result, or the roll total.',
    },
    {
        id: 'reroll',
        field: 'activationCode',
        intent: 'block',
        triggers: ['onRoll'],
        title: 'Reroll',
        params: [{ name: 'keep', type: 'choice', label: 'Keep', value: 'highest', options: [['retry', 'the new roll'], ['highest', 'the highest'], ['lowest', 'the lowest'], ['choose', 'the player’s choice']] }],
        build: ({ keep }) => `await triggerData.reroll(\`\${reactorToken.name}: \${activationName}\`, ${quote(keep)}, activationName.toUpperCase(), true);`,
    },
    {
        id: 'limitSpend',
        field: 'activationCode',
        intent: 'limit',
        triggers: ANY,
        title: 'Use the limit',
        pair: 'gateCheck',
        pairWhen: { period: ['nextTurn', 'turn'] },
        params: [{ name: 'period', type: 'choice', label: 'Once', value: 'nextTurn', options: [['nextTurn', 'until my next turn'], ['turn', 'per turn'], ['roll', 'per roll or attack'], ['token', 'per token, ever']] }, { name: 'key', type: 'text', label: 'Limit name', value: 'my_limit' }],
        build: ({ period, key }) =>
        {
            if (period === 'token')
                return `if (api.getTokenFlags(reactorToken.document, ${quote(key)}))\n    return;\nawait api.addTokenFlags(reactorToken.document, { [${quote(key)}]: true });`;
            if (period === 'roll')
                return `if (api.getFlowFlag(triggerData, ${quote(key)}))\n    return;\napi.setFlowFlag(triggerData, ${quote(key)});`;
            return `if (!await api.${period === 'turn' ? 'consumeOncePerTurn' : 'consumeOncePerRound'}(reactorToken, ${quote(key)}))\n    return;`;
        },
        note: 'Per roll or attack counts once for the whole roll or attack, even when several tokens react to it.',
    },

    {
        id: 'ask',
        field: 'activationCode',
        intent: 'ask',
        triggers: ANY,
        title: 'Ask first',
        params: [{ name: 'who', type: 'choice', label: 'Ask', value: 'owner', options: [['owner', 'my owner (yes or no)'], ['reactor', 'my owner, then run my own flow']] }, { name: 'question', type: 'text', label: 'Question', value: 'Use it now?' }],
        build: ({ who, question }) => (who === 'owner'
            ? `const ask = await api.askCard({\n    title: activationName.toUpperCase(),\n    description: ${quote(question)},\n    originToken: reactorToken,\n    owner: reactorToken,\n    yesText: 'Use',\n    noText: 'Skip'\n});\nif (!ask?.confirmed)\n    return;`
            : `const ask = await triggerData.askToActivate({ title: activationName.toUpperCase(), description: ${quote(question)} });\nif (!ask.confirmed)\n    return;`),
    },
    {
        id: 'choice',
        field: 'activationCode',
        intent: 'ask',
        triggers: ANY,
        title: 'Choice card',
        params: [{ name: 'options', type: 'text', label: 'Choices, comma separated', value: 'Attack, Defend' }],
        build: ({ options }) =>
        {
            const list = String(options).split(',').map(entry => entry.trim()).filter(Boolean);
            const branches = list.map((label, index) => `${index ? 'else ' : ''}if (choice?.choiceIdx === ${index})\n{\n}`).join('\n');
            return `const choice = await api.startChoiceCard({\n    title: activationName.toUpperCase(),\n    description: 'Pick one.',\n    originToken: reactorToken,\n    owner: reactorToken,\n    choices: [${list.map(label => `{ text: ${quote(label)} }`).join(', ')}]\n});\n${branches}`;
        },
        note: 'Branches on the answer: the card resolves before choice callbacks finish.',
    },
    {
        id: 'pick',
        field: 'activationCode',
        intent: 'ask',
        triggers: ANY,
        title: 'Pick tokens',
        params: [{ name: 'range', type: 'number', label: 'Range', value: 5 }, { name: 'count', type: 'number', label: 'How many', value: 1 }, { name: 'side', type: 'choice', label: 'Among', value: 'any', options: [['any', 'anyone'], ['ally', 'allies'], ['hostile', 'hostile tokens']] }],
        build: ({ range, count, side }) => `const picked = await api.chooseToken(reactorToken, {\n    range: ${range},\n    count: ${count},${side !== 'any' ? `\n    filter: (token) => api.${side === 'ally' ? 'isFriendly' : 'isHostile'}(reactorToken, token),` : ''}\n    title: activationName.toUpperCase(),\n    description: 'Pick the targets.'\n});\nif (!picked?.length)\n    return;`,
    },

    {
        id: 'art',
        field: 'activationCode',
        intent: 'art',
        triggers: ANY,
        title: 'Token art',
        params: [{ name: 'mode', type: 'choice', label: 'Do', value: 'toggle', options: [['toggle', 'toggle between two images'], ['set', 'set an image'], ['status', 'swap while a status is on']] }, { name: 'first', type: 'text', label: 'Image', value: 'tokens/mech-standard.webp' }, { name: 'second', type: 'text', label: 'Other image', value: 'tokens/mech-overcharged.webp', showIf: { mode: 'toggle' } }, { name: 'route', type: 'choice', label: 'Who can trigger it', value: 'gm', options: [['owner', 'the GM or the owner'], ['gm', 'any player (the GM applies it)']] }],
        build: ({ mode, first, second, route }) =>
        {
            const apply = (src) => (route === 'gm' ? `await triggerData.sendMessageToReactor({ src: ${src} }, api.getActiveGMId(), { wait: true });` : `await reactorToken.document.update({ 'texture.src': ${src} });`);
            if (mode === 'toggle')
                return `const next = reactorToken.document.texture.src === ${quote(first)} ? ${quote(second)} : ${quote(first)};\n${apply('next')}`;
            if (mode === 'set')
                return apply(quote(first));
            return `if (triggerType === 'onStatusApplied')\n{\n    await api.setLAFlag(reactorToken.document, 'artBefore', reactorToken.document.texture.src);\n    ${apply(quote(first))}\n}\nelse\n{\n    ${apply(`api.getLAFlag(reactorToken.document, 'artBefore') ?? reactorToken.document.texture.src`)}\n}`;
        },
        pairWhen: { route: 'gm' },
        pair: 'artMessage',
        note: 'Any player: also insert the onMessage block that applies it.',
    },
    {
        id: 'artMessage',
        field: 'onMessage',
        intent: 'art',
        triggers: ANY,
        title: 'Apply token art (GM side)',
        pair: 'art',
        build: () => `await reactorToken.document.update({ 'texture.src': data.src });`,
    },

    {
        id: 'message',
        field: 'activationCode',
        intent: 'chat',
        triggers: ANY,
        title: 'Message',
        params: [{ name: 'kind', type: 'choice', label: 'Send', value: 'chat', options: [['chat', 'a chat message'], ['gm', 'a whisper to the GM'], ['toast', 'a notification']] }, { name: 'text', type: 'text', label: 'Text', value: 'uses its system.' }],
        build: ({ kind, text }) => (kind === 'toast'
            ? `ui.notifications.info(\`\${reactorToken.name} ${plain(text)}\`);`
            : `await ChatMessage.create({\n    speaker: ChatMessage.getSpeaker({ token: reactorToken.document }),\n    content: \`<b>\${reactorToken.name}</b> ${plain(text)}\`${kind === 'gm' ? ",\n    whisper: ChatMessage.getWhisperRecipients('GM')" : ''}\n});`),
    },
    {
        id: 'dice',
        field: 'activationCode',
        intent: 'chat',
        triggers: ANY,
        title: 'Roll dice to chat',
        params: [{ name: 'formula', type: 'text', label: 'Formula', value: '1d6' }],
        build: ({ formula }) => `const roll = await new Roll(${quote(formula)}).evaluate();\nawait roll.toMessage({ speaker: ChatMessage.getSpeaker({ token: reactorToken.document }), flavor: activationName });`,
    },
    {
        id: 'sound',
        field: 'activationCode',
        intent: 'chat',
        triggers: ANY,
        title: 'Play a sound',
        params: [{ name: 'src', type: 'text', label: 'Sound path', value: 'sounds/notify.wav' }, { name: 'volume', type: 'number', label: 'Volume', value: 0.8 }],
        build: ({ src, volume }) => `foundry.audio.AudioHelper.play({ src: ${quote(src)}, volume: ${volume}, autoplay: true, loop: false }, true);`,
    },

    {
        id: 'deployed',
        field: 'activationCode',
        intent: 'deploy',
        triggers: ['onDeploy'],
        title: 'Each deployed token',
        build: () => `for (const entry of triggerData.deployedTokens ?? [])\n{\n    const deployed = entry.object ?? entry;\n}`,
    },
    {
        id: 'myDeployed',
        field: 'activationCode',
        intent: 'deploy',
        triggers: ANY,
        title: 'My deployed tokens',
        params: [{ name: 'which', type: 'choice', label: 'Find', value: 'all', options: [['all', 'all of them'], ['lid', 'only one LID']] }, { name: 'lid', type: 'text', label: 'LID', value: 'dep_turret_drone', showIf: { which: 'lid' } }],
        build: ({ which, lid }) => `const myDeployables = (canvas.tokens?.placeables ?? []).filter(token =>\n    api.getLAFlag(token.document, 'ownerActorUuid') === reactorToken.actor?.uuid${which === 'lid' ? `\n    && token.actor?.system?.lid === ${quote(lid)}` : ''});\nfor (const deployed of myDeployables)\n{\n}`,
    },
    {
        id: 'deployNow',
        field: 'activationCode',
        intent: 'deploy',
        triggers: ANY,
        title: 'Deploy now',
        params: [{ name: 'lid', type: 'text', label: 'LID', value: 'dep_turret_drone' }, { name: 'range', type: 'number', label: 'Range', value: 3 }, { name: 'count', type: 'number', label: 'How many', value: 1 }],
        build: ({ lid, range, count }) => `await api.placeDeployable({\n    deployable: ${quote(lid)},\n    ownerActor: reactorToken.actor,\n    systemItem: item,\n    range: ${range},\n    count: ${count},\n    title: activationName.toUpperCase()\n});`,
    },
    {
        id: 'itemDeploys',
        field: 'onInit',
        intent: 'deploy',
        triggers: [],
        title: 'Item deploys these',
        params: [{ name: 'lids', type: 'text', label: 'LIDs, comma separated', value: 'dep_turret_drone' }, { name: 'tiers', type: 'choice', label: 'For', value: 'all', options: [['all', 'every tier'], ['tiers', 'one per NPC tier, in order']] }, { name: 'hide', type: 'choice', label: 'Item action', value: 'keep', options: [['keep', 'keep it'], ['hide', 'hide it, only the deployables show']] }],
        build: ({ lids, tiers, hide }) =>
        {
            const list = String(lids).split(',').map(entry => entry.trim()).filter(Boolean);

            const entries = tiers === 'tiers'
                ? `[\n${list.map((lid, index) => `    { lid: ${quote(lid)}, tier: ${index + 1} }`).join(',\n')}\n]`
                : `[${ids(list)}]`;

            return `await api.addExtraDeploymentLids(item, ${entries});${hide === 'hide' ? '\nawait api.setHidePrimaryAction(item);' : ''}`;
        },
        note: 'One per NPC tier reads the LIDs as T1, T2, T3.',
    },
    {
        id: 'deployRange',
        field: 'onInit',
        intent: 'deploy',
        triggers: [],
        title: 'Deploy range and count',
        params: [{ name: 'range', type: 'number', label: 'Range', value: 3 }, { name: 'count', type: 'number', label: 'How many', value: 1 }],
        build: ({ range, count }) => `await api.addItemFlags(item, { deployRange: ${range}, deployCount: ${count} });`,
    },
    {
        id: 'deployableSpec',
        field: 'onInit',
        intent: 'deploy',
        triggers: [],
        title: 'Make a deployable',
        params: [
            { name: 'name', type: 'text', label: 'Name', value: 'Turret' },
            { name: 'type', type: 'choice', label: 'Kind', value: 'Deployable', options: [['Deployable', 'Deployable'], ['Drone', 'Drone'], ['Mine', 'Mine']] },
            { name: 'size', type: 'choice', label: 'Size', value: 'one', options: [['half', '½'], ['one', '1'], ['two', '2'], ['three', '3']] },
            { name: 'tiers', type: 'choice', label: 'Tiers', value: 'all', options: [['all', 'one for every tier'], ['tiers', 'one per NPC tier']] },
            { name: 'hp', type: 'text', label: 'HP', value: '5' },
            { name: 'hp2', type: 'text', label: 'HP at T2', value: '8', showIf: { tiers: 'tiers' } },
            { name: 'hp3', type: 'text', label: 'HP at T3', value: '10', showIf: { tiers: 'tiers' } },
            { name: 'evasion', type: 'number', label: 'Evasion', value: 10 },
            { name: 'edef', type: 'number', label: 'E-Defense', value: 10 },
            { name: 'armor', type: 'number', label: 'Armor', value: 0 },
            { name: 'activation', type: 'choice', label: 'Deploy as', value: 'Quick', options: [['Quick', 'Quick Action'], ['Full', 'Full Action'], ['Free', 'Free Action'], ['Protocol', 'Protocol']] },
            { name: 'detail', type: 'text', label: 'What it does', value: 'Attacks the nearest hostile within Range 10.' },
            { name: 'range', type: 'number', label: 'Deploy range', value: 3 },
            { name: 'count', type: 'number', label: 'How many', value: 1 },
            { name: 'hide', type: 'choice', label: 'Item action', value: 'hide', options: [['keep', 'keep it'], ['hide', 'hide it, only the deployable shows']] },
        ],
        build: ({ name, type, size, tiers, hp, hp2, hp3, evasion, edef, armor, activation, detail, range, count, hide }) =>
        {
            const sizes = { half: 0.5, one: 1, two: 2, three: 3 };
            const hpValue = (text) => (/^\d+$/.test(String(text).trim()) ? String(text).trim() : quote(String(text).trim().replace(/\{?\b(grit|ll)\b\}?/gi, (_, word) => `{${word.toLowerCase()}}`)));
            const slug = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'deployable';

            const fields = (hpCode, lidCode) => [
                lidCode && `lid: ${lidCode}`,
                `name: ${quote(name)}`,
                `type: ${quote(type)}`,
                `size: ${sizes[size] ?? 1}`,
                `hp: ${hpCode}`,
                `armor: ${armor}`,
                `evasion: ${evasion}`,
                `edef: ${edef}`,
                `activation: ${quote(activation)}`,
                `detail: ${quote(detail)}`,
            ].filter(Boolean).map(line => `    ${line}`).join(',\n');

            const hideLine = hide === 'hide' ? '\nawait api.setHidePrimaryAction(item);' : '';
            if (tiers === 'tiers')
                return `const hp = [${[hp, hp2, hp3].map(hpValue).join(', ')}];\nfor (const tier of [1, 2, 3])\n{\n    await api.addDeployableSpec(item, {\n${fields('hp[tier - 1]', `\`la_dep_${slug}_t\${tier}\``).replace(/^/gm, '    ')}\n    }, { tier, range: ${range}, count: ${count} });\n}${hideLine}`;
            return `await api.addDeployableSpec(item, {\n${fields(hpValue(hp))}\n}, { range: ${range}, count: ${count} });${hideLine}`;
        },
        note: 'HP takes a number or a formula with grit or ll, like 5 + grit. Add actions and tags in the code after Insert. The first deploy creates its actor in the Deployable Folder.',
    },
    {
        id: 'removeSelf',
        field: 'activationCode',
        intent: 'deploy',
        triggers: ANY,
        title: 'Remove this token',
        build: () => `await reactorToken.document.delete();`,
    },
    {
        id: 'zone',
        field: 'activationCode',
        intent: 'deploy',
        triggers: ANY,
        title: 'Place a zone',
        params: [{ name: 'type', type: 'choice', label: 'Shape', value: 'Blast', options: [['Blast', 'Blast'], ['Burst', 'Burst']] }, { name: 'size', type: 'number', label: 'Size', value: 1 }, { name: 'range', type: 'number', label: 'Range', value: 5 }, { name: 'status', type: 'status', label: 'Status inside', value: { id: 'cover_soft' } }],
        build: ({ type, size, range, status }) => `await api.placeZone(reactorToken, {\n    range: ${range}, size: ${size}, type: ${quote(type)},\n    statusEffects: [${quote(status.id)}],\n    title: activationName.toUpperCase()\n});`,
    },
    {
        id: 'after',
        field: 'activationCode',
        intent: 'flow',
        triggers: ANY,
        title: 'Run after',
        params: [{ name: 'when', type: 'choice', label: 'After', value: 'flow', options: [['flow', 'the current flow ends'], ['fx', 'the weapon FX plays'], ['wait', 'a short wait']] }, { name: 'ms', type: 'number', label: 'Milliseconds', value: 500, showIf: { when: 'wait' } }],
        build: ({ when, ms }) => ({
            flow: `api.afterFlow(triggerData, async () =>\n{\n});`,
            fx: `api.afterFx(async () =>\n{\n});`,
            wait: `await new Promise(resolve => setTimeout(resolve, ${ms}));`,
        }[when]),
    },
    {
        id: 'customTrigger',
        field: 'activationCode',
        intent: 'flow',
        triggers: ANY,
        title: 'Fire a custom trigger',
        params: [{ name: 'name', type: 'text', label: 'Trigger', value: 'onMyEvent' }],
        build: ({ name }) => `await api.dispatchCustomTrigger(${quote(name)}, { triggeringToken: reactorToken });`,
    },
    {
        id: 'clock',
        field: 'activationCode',
        intent: 'flow',
        triggers: ANY,
        title: 'Tick a world clock',
        params: [{ name: 'clock', type: 'text', label: 'Clock name', value: 'Reinforcements' }, { name: 'amount', type: 'number', label: 'Segments', value: 1 }],
        build: ({ clock, amount }) => `await api.tickWorldClock(${quote(clock)}, ${amount});`,
    },

    {
        id: 'itemStatus',
        field: 'onInit',
        intent: 'setup',
        triggers: [],
        title: 'Item gives a status',
        params: [{ name: 'status', type: 'status', label: 'Status', value: { id: 'intangible' }, allowCustom: true }],
        build: ({ status }) => `await api.ensureLinkedEffect({\n    items: [item],\n    effectNames: [${effectEntry(status)}],\n    note: item.name,\n    duration: { label: 'permanent' }\n});`,
    },
    {
        id: 'itemBonus',
        field: 'onInit',
        intent: 'setup',
        triggers: [],
        title: 'Item gives a bonus',
        params: [{ name: 'kind', type: 'choice', label: 'Gives', value: 'statusImmunity', options: [['statusImmunity', 'immunity to statuses'], ['damageImmunity', 'immunity to a damage type'], ['resistance', 'resistance to a damage type'], ['accuracy', 'accuracy on my rolls'], ['difficulty', 'difficulty on attacks against me'], ['softCover', 'soft cover against attackers'], ...HIDDEN_KINDS] }, { name: 'statuses', type: 'statuses', label: 'Statuses', value: ['prone'], showIf: { kind: 'statusImmunity' } }, { name: 'type', type: 'choice', label: 'Damage type', value: 'Burn', options: DAMAGE_TYPES, showIf: { kind: ['damageImmunity', 'resistance'] } }, { name: 'val', type: 'number', label: 'Amount', value: 1, showIf: { kind: ['accuracy', 'difficulty'] } }, { name: 'rolls', type: 'choice', label: 'On', value: 'attack', options: [['attack', 'attacks'], ['tech_attack', 'tech attacks'], ['check', 'checks and saves']], showIf: { kind: 'accuracy' } }, ...HIDDEN_PARAMS('kind')],
        build: (values) =>
        {
            const { kind, statuses, type, val, rolls } = values;
            const hidden = () => hiddenBonusFields(kind, values, '        ');
            const fields = {
                statusImmunity: () => `type: 'immunity',\n        subtype: 'effect',\n        effects: [${ids(statuses)}]`,
                damageImmunity: () => `type: 'immunity',\n        subtype: 'damage',\n        damageTypes: [${quote(type)}]`,
                resistance: () => `type: 'resistance',\n        damageTypes: [${quote(type)}]`,
                accuracy: () => `type: 'accuracy',\n        val: ${val},\n        rollTypes: [${quote(rolls)}]`,
                difficulty: () => `type: 'difficulty',\n        val: ${val},\n        applyToTargetter: true,\n        rollTypes: ['attack']`,
                softCover: () => `type: 'target_modifier',\n        subtype: 'soft_cover',\n        applyToTargetter: true`,
                hideRules: hidden,
                keepsHidden: hidden,
                ignoresHidden: hidden,
            }[kind]();

            return `await api.ensureLinkedBonus({\n    items: [item],\n    bonusData: {\n        id: \`${kind}_\${item.id}\`,\n        name: item.name,\n        ${fields}\n    },\n    addOptions: { duration: 'constant' }\n});`;
        },
    },
    {
        id: 'hudRange',
        field: 'onInit',
        intent: 'setup',
        triggers: [],
        title: 'Range preview on TAH hover',
        params: [{ name: 'mode', type: 'choice', label: 'Range', value: 'spaces', options: [['spaces', 'N spaces'], ['sensors', 'my sensors']] }, { name: 'range', type: 'number', label: 'Spaces', value: 10, showIf: { mode: 'spaces' } }],
        build: ({ mode, range }) => `await api.addItemFlags(item, { hudRange: ${mode === 'sensors' ? "'sensors'" : range} });`,
        note: 'For items with no range of their own. Hovering the item in TAH shows this range on the map.',
    },
    {
        id: 'lockAction',
        field: 'onInit',
        intent: 'setup',
        triggers: [],
        title: 'Lock an action',
        params: [{ name: 'action', type: 'text', label: 'Action', value: 'Boost' }, { name: 'reason', type: 'text', label: 'Reason', value: '' }],
        build: ({ action, reason }) => `await api.lockActorAction(item, ${quote(action)}${String(reason).trim() ? `, { reason: ${quote(reason)} }` : ''});`,
        note: 'A standard action (Boost, Grapple, Ram...) or a weapon name. The lock goes away with the item.',
    },
    {
        id: 'extraAction',
        field: 'onInit',
        intent: 'setup',
        triggers: [],
        title: 'Add an extra action',
        params: [{ name: 'name', type: 'text', label: 'Action', value: 'Overload' }, { name: 'activation', type: 'choice', label: 'Costs', value: 'Quick', options: [['Free', 'Free'], ['Quick', 'Quick'], ['Full', 'Full'], ['Protocol', 'Protocol'], ['Reaction', 'Reaction']] }],
        build: ({ name, activation }) => `await api.addExtraActions(item, [{ name: ${quote(name)}, activation: ${quote(activation)}, detail: '' }]);`,
    },
];

export const FRAMES = [
    { id: 'tpl-own-action', title: 'When I use this item', scope: 'Item', summary: 'Runs code each time this item is used, in place of its usual card.', config: { triggers: ['onActivation'], onlyOnSourceMatch: true, actionType: 'Automation', triggerSelf: true, triggerOther: false, autoActivate: true, outOfCombat: true, activationType: 'code', activationMode: 'instead' }, open: ['activationCode'] },
    { id: 'tpl-passive', title: 'Passive setup', scope: 'Item', summary: 'No trigger. onInit runs when the token appears: statuses, bonuses, deployables, locked or extra actions.', config: { triggers: [], triggerSelf: false, triggerOther: false, autoActivate: false, activationType: 'none' }, open: ['onInit'] },
    { id: 'tpl-self', title: 'My own events', scope: 'Item or general', summary: 'Runs by itself when something happens to this token. Tick the triggers.', config: { triggers: [], actionType: 'Automation', triggerSelf: true, triggerOther: false, autoActivate: true, outOfCombat: true, activationType: 'code', activationMode: 'instead' }, open: ['evaluate', 'activationCode'] },
    { id: 'tpl-reaction', title: 'Reaction to others', scope: 'Item or general', summary: 'A Lancer Reaction on other tokens\u2019 events, 1/Round, only while the reaction is available. Tick the triggers.', config: { triggers: [], actionType: 'Reaction', frequency: '1/Round', triggerSelf: false, triggerOther: true, outOfCombat: false, autoActivate: true, awaitActivationCompletion: true, checkReaction: true, activationType: 'code', activationMode: 'instead' }, open: ['evaluate', 'activationCode'] },
    { id: 'tpl-reminder', title: 'Reminder', scope: 'Item or general', summary: 'Not automatic: posts a reminder the player clicks to use. Tick the triggers.', config: { triggers: [], triggerSelf: true, triggerOther: true, autoActivate: false, activationType: 'flow' }, open: ['evaluate'] },
];

const DRAWER_WIDTH = 380;
const ONINIT_WRAPPER = 'async function (token, item, api)\n{\n}';
const SECTION_OF = { evaluate: 'check', activationCode: 'does', onInit: 'oninit', onMessage: 'onmessage' };

function blockLabel(key, fallback)
{
    const full = `LA.blocks.${key}`;
    return game.i18n.has(full) ? game.i18n.localize(full) : fallback;
}

const titleOf = (block) => blockLabel(`block.${block.id}.title`, block.title);
const fieldLabel = (field) => blockLabel(`field.${field}`, FIELDS[field].label);
const intentLabel = (intent) => blockLabel(`intent.${intent}`, INTENTS[intent]);

const clone = (value) => JSON.parse(JSON.stringify(value));
const defaultsOf = (block) => Object.fromEntries((block.params ?? []).map(param => [param.name, clone(param.value)]));
const isShown = (param, values) => !param.showIf || Object.entries(param.showIf).every(([key, allowed]) => (Array.isArray(allowed) ? allowed : [allowed]).includes(values[key]));
/** @type {Map<string, typeof BLOCKS[number] & { build: (values: object) => string }>} */
const blockById = new Map(BLOCKS.map(block => [block.id, block]));

function statusChoices()
{
    return (CONFIG.statusEffects ?? [])
        .filter(status => status?.id)
        .map(status => ({ id: status.id, name: game.i18n.localize(status.name ?? status.label ?? status.id), img: status.img ?? status.icon ?? '' }));
}

function indent(text)
{
    return text.split('\n').map(line => (line ? `    ${line}` : line)).join('\n');
}

const FUNCTION_FORM = /^\s*(async\s+)?(function\b|\()/;

function insertIntoFunction(current, text, end)
{
    const lines = current.slice(0, end).replace(/\s+$/, '').split('\n');
    const last = lines.at(-1);

    if (lines.length > 1 && /^\s*return\b/.test(last))
        return [...lines.slice(0, -1), indent(text), last, current.slice(end)].join('\n');
    return [...lines, indent(text), current.slice(end)].join('\n');
}

export function placeBlockText(field, current, text)
{
    const end = current.lastIndexOf('}');

    if (FUNCTION_FORM.test(current) && end > 0)
    {
        const placed = insertIntoFunction(current, text, end);
        return field === 'onInit' && !/^\s*async\b/.test(placed) ? `async ${placed.trimStart()}` : placed;
    }

    if (field === 'evaluate')
    {
        const lines = current.replace(/\s+$/, '').split('\n');
        if (!current.trim())
            return `${text}\nreturn true;`;
        if (/^\s*return true;\s*$/.test(lines.at(-1)))
            return [...lines.slice(0, -1), text, lines.at(-1)].join('\n');
        return `${current.replace(/\s+$/, '')}\n${text}`;
    }

    if (field === 'onInit')
        return `async function (token, item, api)\n{\n${indent([current.trim(), text].filter(Boolean).join('\n'))}\n}`;

    return current.trim() ? `${current.replace(/\s+$/, '')}\n${text}` : text;
}

export function frameAutomation(frameId)
{
    const frame = FRAMES.find(entry => entry.id === frameId);
    if (!frame)
        return {};

    const reaction = { ...clone(frame.config), evaluate: 'return true;' };
    if (frame.open.includes('onInit'))
        reaction.onInit = ONINIT_WRAPPER;
    return { reaction, openFields: frame.open };
}

export function openFrameGallery(onPick)
{
    const content = renderLATemplateSync('blocks/gallery.html', {
        hint: blockLabel('ui.galleryHint', 'Pick a starting point.'),
        help: blockLabel('ui.help', 'Tour'),
        blank: { title: blockLabel('ui.blank', 'Blank'), text: blockLabel('ui.blankText', 'An empty editor.') },
        frames: FRAMES.map(frame => ({
            id: frame.id,
            title: blockLabel(`frame.${frame.id}.title`, frame.title),
            summary: blockLabel(`frame.${frame.id}.summary`, frame.summary),
            scope: blockLabel(`frame.${frame.id}.scope`, frame.scope),
            fields: frame.open.map(fieldLabel).join(', '),
        })),
    });

    const dialog = new LADialog({
        title: blockLabel('ui.galleryTitle', 'New automation'),
        content,
        buttons: {},
        render: (html) =>
        {
            const root = html instanceof HTMLElement ? html : html[0];
            /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('[data-frame]')).forEach(button => button.addEventListener('click', () =>
            {
                dialog.close();
                onPick(button.dataset.frame);
            }));
            root.querySelector('[data-frame-help]')?.addEventListener('click', () => import('../setup/tour.js').then(({ startTourAt }) => startTourAt('activation-manager-tour', 'add-gallery')));
        },
    }, { width: 760, classes: ['lancer-dialog-base', 'la-blocks-gallery-dialog'] });

    dialog.render(true);
    return dialog;
}

export class BlocksDrawer
{
    constructor(app)
    {
        this.app = app;
        this.state = { search: '', field: '', onlyFit: false, openId: null, pair: null };
        this.forms = new Map();
        this.element = null;
        this.boundForms = new WeakSet();
        this.open = false;
    }

    get isOpen()
    {
        return this.open;
    }

    get root()
    {
        const element = this.app.element;
        return element instanceof HTMLElement ? element : element?.[0];
    }

    attach()
    {
        const root = this.root;
        if (!root)
            return;

        const links = root.querySelector('.la-headstrip-links');

        if (links && !links.querySelector('.la-blocks-toggle'))
        {
            links.insertAdjacentHTML('afterbegin', renderLATemplateSync('blocks/toggle.html', { hint: blockLabel('ui.toggleHint', 'Open or close the blocks drawer'), title: blockLabel('ui.title', 'Blocks') }).trim());
            links.querySelector('.la-blocks-toggle').addEventListener('click', () => this.toggle());
        }

        const form = this.app.form ?? root.querySelector('form');

        if (form && !this.boundForms.has(form))
        {
            this.boundForms.add(form);
            form.addEventListener('change', (event) =>
            {
                if (event.target.name?.startsWith('trigger.') || event.target.name === 'customTriggers')
                    this.render();
            });
        }

        if (this.app.object?.openFields && !this.openedFields)
        {
            this.openedFields = true;
            if (this.app.object.openFields[0] === 'onInit')
                this.app._showSection?.(SECTION_OF.onInit);
        }

        if (!this.element)
        {
            this.element = document.createElement('section');
            this.element.className = 'la-blocks-drawer lancer-dialog-base';
            document.body.appendChild(this.element);
            this.element.addEventListener('click', event => this.onClick(event));
            this.element.addEventListener('input', event => this.onInput(event));
            this.element.addEventListener('change', event => this.onChange(event));
            this.element.addEventListener('pointerdown', () => this.app.bringToFront?.());
        }

        this.render();
    }

    async toggle(open = !this.isOpen)
    {
        const closing = !open && this.isOpen ? this.slide(false) : null;
        if (closing)
            await closing.finished.catch(() => null);
        this.open = open;
        this.render();
        closing?.cancel();
        if (open)
            this.slide(true);
    }

    slide(opening)
    {
        if (!this.element || matchMedia('(prefers-reduced-motion: reduce)').matches)
            return null;

        const fromLeft = this.element.classList.contains('la-blocks-left');
        const hidden = { transform: `translateX(${fromLeft ? 100 : -100}%)`, opacity: 0 };
        const shown = { transform: 'translateX(0)', opacity: 1 };
        return this.element.animate(opening ? [hidden, shown] : [shown, hidden], { duration: 280, easing: 'ease', fill: opening ? 'none' : 'forwards' });
    }

    destroy()
    {
        this.element?.remove();
        this.element = null;
    }

    reposition()
    {
        const root = this.root;
        if (!this.element || !root)
            return;

        const box = root.getBoundingClientRect();
        const open = this.isOpen;
        const width = open ? DRAWER_WIDTH : 26;
        const tuck = open ? 6 : 1;
        const roomRight = window.innerWidth - box.right;
        const onRight = roomRight >= width - tuck || roomRight >= box.left;
        const room = onRight ? roomRight : box.left;
        const appZ = Number(getComputedStyle(root).zIndex) || 100;
        this.element.hidden = !!this.app.minimized || !root.isConnected;
        this.element.classList.toggle('la-blocks-left', !onRight);
        Object.assign(this.element.style, {
            left: `${onRight ? Math.min(box.right - tuck, window.innerWidth - width) : Math.max(0, box.left - width + tuck)}px`,
            top: `${Math.max(0, open ? box.top + 14 : box.top + 120)}px`,
            height: open ? `${box.height - 28}px` : '',
            width: `${width}px`,
            zIndex: String(room >= width - tuck ? appZ - 1 : appZ + 1),
            boxShadow: open ? `${onRight ? -6 : 6}px 0 16px rgba(0, 0, 0, 0.45)` : '',
        });
    }

    tickedTriggers()
    {
        const root = this.root;
        const ticked = [...(root?.querySelectorAll('input[name^="trigger."]:checked') ?? [])].map(input => input.name.slice(8));
        const custom = (root?.querySelector('input[name="customTriggers"]')?.value ?? '').split(',').map(name => name.trim()).filter(Boolean);
        return [...ticked, ...custom];
    }

    fits(block, ticked)
    {
        return block.triggers.includes('*') || block.field === 'onInit' || block.triggers.some(trigger => ticked.includes(trigger));
    }

    valuesFor(block)
    {
        if (!this.forms.has(block.id))
            this.forms.set(block.id, defaultsOf(block));
        return this.forms.get(block.id);
    }

    render()
    {
        if (!this.element)
            return;

        const scroll = this.element.querySelector('.la-blocks-list')?.scrollTop ?? 0;
        this.element.classList.toggle('la-blocks-open', this.isOpen);
        this.element.innerHTML = this.isOpen
            ? this.panelHtml()
            : `<a class="la-blocks-tab" data-blocks-action="toggle">${escapeHtml(blockLabel('ui.title', 'Blocks'))}</a>`;
        this.root?.querySelector('.la-blocks-toggle')?.classList.toggle('active', this.isOpen);
        const list = this.element.querySelector('.la-blocks-list');
        if (list)
            list.scrollTop = scroll;
        this.reposition();
    }

    panelHtml()
    {
        const ticked = this.tickedTriggers();
        const state = this.state;
        const pairBlock = state.pair ? blockById.get(state.pair) : null;

        return renderLATemplateSync('blocks/drawer-panel.html', {
            title: blockLabel('ui.title', 'Blocks'),
            help: blockLabel('ui.help', 'Tour'),
            close: blockLabel('ui.close', 'Close'),
            searchHint: blockLabel('ui.search', 'Search blocks'),
            search: state.search,
            chips: Object.keys(FIELDS).map(field => ({ field, label: fieldLabel(field), on: state.field === field })),
            onlyFit: { label: blockLabel('ui.onlyFits', 'Only what fits my triggers'), on: state.onlyFit },
            fitsLine: blockLabel('ui.fitsLine', 'Fits your triggers:'),
            ticked: ticked.join(', ') || blockLabel('ui.noneTicked', 'none ticked'),
            pair: pairBlock ? {
                needs: blockLabel('ui.needs', 'Goes with'),
                title: titleOf(pairBlock),
                field: fieldLabel(pairBlock.field),
                action: pairBlock.params?.length ? blockLabel('ui.setUp', 'Set up') : blockLabel('ui.insert', 'Insert'),
                dismiss: blockLabel('ui.dismiss', 'Dismiss'),
            } : null,
            groups: this.groupsView(ticked),
            nothing: blockLabel('ui.nothing', 'Nothing matches.'),
        });
    }

    groupsView(ticked)
    {
        const state = this.state;
        const query = state.search.toLowerCase();

        const items = BLOCKS.filter(block => (!state.field || block.field === state.field)
            && (!state.onlyFit || this.fits(block, ticked))
            && (!query || `${titleOf(block)} ${block.title} ${block.triggers.join(' ')}`.toLowerCase().includes(query)));

        return Object.keys(INTENTS).map(intent =>
        {
            const list = items.filter(block => block.intent === intent).sort((left, right) => Number(this.fits(right, ticked)) - Number(this.fits(left, ticked)));
            return list.length ? { label: intentLabel(intent), rows: list.map(block => this.rowView(block, ticked)) } : null;
        }).filter(Boolean);
    }

    rowView(block, ticked)
    {
        const fit = this.fits(block, ticked);
        const open = this.state.openId === block.id;
        const hasForm = !!block.params?.length;
        const where = block.triggers.includes('*') ? blockLabel('ui.anyTrigger', 'any trigger') : block.field === 'onInit' ? blockLabel('ui.setup', 'setup, no trigger') : block.triggers.join(', ');

        return {
            id: block.id,
            fit,
            open,
            dot: fit && !block.triggers.includes('*'),
            title: titleOf(block),
            action: open && hasForm ? null : { open: hasForm, label: hasForm ? blockLabel('ui.setUp', 'Set up') : blockLabel('ui.insert', 'Insert') },
            field: block.field,
            fieldLabel: fieldLabel(block.field),
            where,
            form: open && hasForm ? this.formView(block) : null,
            showCode: open && !hasForm,
            code: open && !hasForm ? block.build({}) : '',
            note: open && block.note ? blockLabel(`block.${block.id}.note`, block.note) : null,
        };
    }

    formView(block)
    {
        const values = this.valuesFor(block);

        const fields = block.params.filter(param => isShown(param, values)).map(param => ({
            label: blockLabel(`block.${block.id}.param.${param.name}`, param.label),
            wide: param.type === 'status' || param.type === 'statuses',
            control: this.fieldView(block, param, values),
        }));

        return { id: block.id, fields, code: block.build(values), insert: blockLabel('ui.insert', 'Insert') };
    }

    fieldView(block, param, values)
    {
        const value = values[param.name];
        const base = { block: block.id, param: param.name, type: param.type };
        const optionLabel = (optionValue, label) => blockLabel(`block.${block.id}.option.${param.name}.${optionValue}`, label);

        if (param.type === 'choice')
            return { ...base, isChoice: true, options: param.options.map(([optionValue, label]) => ({ value: optionValue, label: optionLabel(optionValue, label), selected: optionValue === value })) };
        if (param.type === 'number' || param.type === 'text')
            return { ...base, isInput: true, value };
        if (param.type === 'picks')
            return { ...base, isTiles: true, tiles: param.options.map(([optionValue, label]) => ({ kind: 'picks', value: optionValue, label: optionLabel(optionValue, label), on: value.includes(optionValue) })) };

        const statuses = statusChoices();
        const tile = (status, on, kind) => ({ kind, value: status.id, label: status.name, img: status.img, icon: true, on });

        if (param.type === 'status')
        {
            const custom = value?.custom;
            return {
                ...base,
                isTiles: true,
                tiles: statuses.map(status => tile(status, !custom && value?.id === status.id, 'status')),
                customTile: param.allowCustom ? { on: !!custom, label: blockLabel('ui.custom', 'Custom') } : null,
                custom: custom ? [
                    { kind: 'custom-name', value: custom.name, placeholder: blockLabel('ui.customName', 'Name') },
                    { kind: 'custom-icon', value: custom.icon, placeholder: blockLabel('ui.customIcon', 'Icon path') },
                    { kind: 'custom-text', value: custom.description, placeholder: blockLabel('ui.customText', 'Description') },
                ] : null,
            };
        }

        const known = new Set(statuses.map(status => status.id));
        const extra = value.filter(entry => !known.has(entry));
        return {
            ...base,
            isTiles: true,
            tiles: statuses.map(status => tile(status, value.includes(status.id), 'statuses')),
            names: param.allowNames ? { value: extra.join(', '), placeholder: blockLabel('ui.customNames', 'Custom status names, comma separated') } : null,
        };
    }

    updateValue(control)
    {
        const block = blockById.get(control.dataset.blocksBlock);
        if (!block)
            return;

        const values = this.valuesFor(block);
        const name = control.dataset.blocksParam;
        const known = new Set(statusChoices().map(status => status.id));

        switch (control.dataset.blocksKind)
        {
            case 'choice':
            case 'text':
                values[name] = control.value;
                break;
            case 'number':
                values[name] = Number(control.value) || 0;
                break;
            case 'status':
                values[name] = { id: control.dataset.blocksValue };
                break;
            case 'status-custom':
                values[name] = values[name]?.custom ? { id: statusChoices()[0]?.id ?? 'prone' } : { custom: { name: blockLabel('ui.customDefault', 'My Status'), icon: 'icons/svg/aura.svg', description: '' } };
                break;
            case 'custom-name':
                values[name].custom.name = control.value;
                break;
            case 'custom-icon':
                values[name].custom.icon = control.value;
                break;
            case 'custom-text':
                values[name].custom.description = control.value;
                break;

            case 'statuses':
            case 'picks':
            {
                const id = control.dataset.blocksValue;
                values[name] = values[name].includes(id) ? values[name].filter(entry => entry !== id) : [...values[name], id];
                break;
            }

            case 'statuses-names':
                values[name] = [...values[name].filter(entry => known.has(entry)), ...control.value.split(',').map(text => text.trim()).filter(Boolean)];
                break;
        }
    }

    onClick(event)
    {
        const target = event.target.closest('[data-blocks-action], [data-blocks-open], [data-blocks-insert], [data-blocks-field], .la-blocks-status');
        if (!target)
            return;
        event.preventDefault();

        if (target.classList.contains('la-blocks-status'))
        {
            this.updateValue(target);
            this.render();
            return;
        }

        const action = target.dataset.blocksAction;
        if (action === 'toggle')
            return this.toggle();

        if (action === 'fit')
        {
            this.state.onlyFit = !this.state.onlyFit;
            return this.render();
        }

        if (action === 'unpair')
        {
            this.state.pair = null;
            return this.render();
        }

        if (action === 'pair')
        {
            const pair = blockById.get(this.state.pair);
            if (!pair?.params?.length)
                return this.insert(pair);
            Object.assign(this.state, { pair: null, openId: pair.id, field: '', search: '', onlyFit: false });
            this.render();
            return this.element.querySelector('.la-blocks-row.open')?.scrollIntoView({ block: 'nearest' });
        }

        if (action === 'help')
            return import('../setup/tour.js').then(({ startTourAt }) => startTourAt('activation-manager-tour', 'editor-blocks'));

        if (target.dataset.blocksField)
        {
            this.state.field = this.state.field === target.dataset.blocksField ? '' : target.dataset.blocksField;
            return this.render();
        }

        if (target.dataset.blocksOpen)
        {
            this.state.openId = this.state.openId === target.dataset.blocksOpen ? null : target.dataset.blocksOpen;
            return this.render();
        }

        if (target.dataset.blocksInsert)
            this.insert(blockById.get(target.dataset.blocksInsert));
    }

    onInput(event)
    {
        const target = event.target;

        if (target.classList.contains('la-blocks-search'))
        {
            this.state.search = target.value;
            const position = target.selectionStart;
            this.render();
            const again = /** @type {HTMLInputElement} */ (this.element.querySelector('.la-blocks-search'));
            again?.focus();
            again?.setSelectionRange(position, position);
            return;
        }

        if (target.dataset.blocksKind && target.dataset.blocksKind !== 'choice')
        {
            this.updateValue(target);
            const block = blockById.get(target.dataset.blocksBlock);
            const code = target.closest('.la-blocks-form')?.querySelector('.la-blocks-code');

            if (block && code)
                code.textContent = block.build(this.valuesFor(block));
        }
    }

    onChange(event)
    {
        if (event.target.dataset.blocksKind === 'choice')
        {
            this.updateValue(event.target);
            this.render();
        }
    }

    editorFor(field)
    {
        return { evaluate: this.app.evaluateEditor, activationCode: this.app.codeEditor, onInit: this.app.onInitEditor, onMessage: this.app.onMessageEditor }[field] ?? null;
    }

    textareaFor(field)
    {
        return this.root?.querySelector(`textarea[name="${field}"]`) ?? null;
    }

    openField(field)
    {
        const root = this.root;

        if (field === 'activationCode')
        {
            const type = root.querySelector('#activationType');

            if (type && type.value !== 'code')
            {
                $(type).val('code').trigger('change');
                $(root.querySelector('#activationMode')).val('instead').trigger('change');
            }
        }

        this.app._showSection?.(SECTION_OF[field]);
    }

    insert(block)
    {
        if (!block)
            return;

        const values = block.params?.length ? clone(this.valuesFor(block)) : {};
        const text = block.build(values);
        this.openField(block.field);
        const editor = this.editorFor(block.field);
        const area = this.textareaFor(block.field);

        if (editor)
        {
            const current = editor.getValue();
            const cursor = editor.getCursor();
            const atCursor = (block.field === 'activationCode' || block.field === 'onMessage') && current.trim() && (cursor.line || cursor.ch);

            if (atCursor)
            {
                const lines = text.split('\n');
                editor.replaceRange(`\n${text}`, { line: cursor.line, ch: editor.getLine(cursor.line).length });
                editor.setCursor({ line: cursor.line + lines.length, ch: lines.at(-1).length });
            }
            else
            {
                editor.setValue(placeBlockText(block.field, current, text));
                editor.setCursor({ line: editor.lineCount() - 1, ch: 0 });
            }

            setTimeout(() =>
            {
                editor.refresh();
                editor.focus();
            }, 60);
        }
        else if (area)
        {
            area.value = placeBlockText(block.field, area.value, text);
            area.dispatchEvent(new Event('change', { bubbles: true }));
        }

        this.state.openId = null;
        this.state.pair = this.pairAfter(block, values);
        this.render();
    }

    fieldText(field)
    {
        return this.editorFor(field)?.getValue() ?? this.textareaFor(field)?.value ?? '';
    }

    pairAfter(block, values)
    {
        const pair = block.pair ? blockById.get(block.pair) : null;
        if (!pair || (block.pairWhen && !Object.entries(block.pairWhen).every(([key, allowed]) => (Array.isArray(allowed) ? allowed : [allowed]).includes(values[key]))))
            return null;

        const shared = Object.entries(values).filter(([key]) => pair.params?.some(param => param.name === key));
        this.forms.set(pair.id, { ...this.valuesFor(pair), ...clone(Object.fromEntries(shared)) });
        const firstLine = pair.build(this.valuesFor(pair)).split('\n')[0];
        return this.fieldText(pair.field).includes(firstLine) ? null : pair.id;
    }
}
