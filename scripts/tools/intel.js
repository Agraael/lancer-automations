import { MODULE_ID } from './constants.js';
import { getModuleSetting } from './settings-utils.js';
import { getLAFlag } from './flag-utils.js';
import { romanNumeral } from './string-utils.js';
import { isScannedByAll, getScanJournalsForActor, isActorAllyOfUser, isScanJournal } from './scan-lookup.js';
import { isExecutorGM } from '../utils/lancer-token.js';

export const INTEL_COLUMNS = ['unscanned', 'scanned', 'friendly'];

export const INTEL_ROWS = [
    { id: 'identity', values: ['hide', 'show'] },
    { id: 'class', values: ['hide', 'show'] },
    { id: 'condition', values: ['hide', 'lost', 'exact'] },
    { id: 'bars', values: ['hide', 'change', 'combat', 'always'] },
    { id: 'profile', values: ['hide', 'show'] },
    { id: 'effects', values: ['hide', 'show'] },
    { id: 'resources', values: ['hide', 'show'] },
];

const SHOWN = ['show', 'show', 'show'];

export const INTEL_PRESETS = {
    open: { identity: SHOWN, class: SHOWN, condition: ['exact', 'exact', 'exact'], bars: ['always', 'always', 'always'], profile: SHOWN, effects: SHOWN, resources: SHOWN },
    standard: { identity: ['hide', 'show', 'show'], class: SHOWN, condition: ['lost', 'exact', 'exact'], bars: ['change', 'combat', 'combat'], profile: ['hide', 'show', 'show'], effects: SHOWN, resources: ['hide', 'show', 'show'] },
    raw: { identity: ['hide', 'show', 'show'], class: ['hide', 'show', 'show'], condition: ['hide', 'hide', 'exact'], bars: ['hide', 'hide', 'combat'], profile: ['hide', 'show', 'show'], effects: SHOWN, resources: ['hide', 'hide', 'show'] },
    fog: { identity: ['hide', 'show', 'show'], class: ['hide', 'show', 'show'], condition: ['hide', 'exact', 'exact'], bars: ['hide', 'combat', 'combat'], profile: ['hide', 'show', 'show'], effects: SHOWN, resources: ['hide', 'show', 'show'] },
};

export const INTEL_PRESET_KEY = 'intel.preset';
export const INTEL_FRIENDLY_KEY = 'intel.friendlyUnits';
export const INTEL_NUMBERING_KEY = 'intel.numbering';
export const INTEL_UNKNOWN_LABEL_KEY = 'tokenStatHintUnknownLabel';

const BAR_FLAG_IN_COMBAT = 'statBarVisibilityInCombat';
const BAR_FLAG_OUT_OF_COMBAT = 'statBarVisibilityOutOfCombat';

const AUDIENCE_MEMO_MS = 1000;
const FULL = 'full';
const NONE = 'none';
const _audienceMemo = new Map();

const NAME_NUMBER_FLAG = 'nameNumber';
const _numberQueue = new Map();
const _lastNumber = new Map();
let _numberFlush = null;

export const intelCellKey = (rowId, column) => `intel.${rowId}.${column}`;

export const INTEL_CELL_KEYS = INTEL_ROWS.flatMap(row => INTEL_COLUMNS.map(column => intelCellKey(row.id, column)));

export function intelPresetCells()
{
    return Object.fromEntries(Object.entries(INTEL_PRESETS).map(([presetId, table]) => [
        presetId,
        Object.fromEntries(INTEL_ROWS.flatMap(row => INTEL_COLUMNS.map((column, index) => [intelCellKey(row.id, column), table[row.id][index]]))),
    ]));
}

export function getIntelTable()
{
    return Object.fromEntries(INTEL_ROWS.map(row => [row.id, INTEL_COLUMNS.map(column => getModuleSetting(intelCellKey(row.id, column)))]));
}

export function intelPresetFor(table)
{
    const match = Object.entries(INTEL_PRESETS)
        .find(([, preset]) => INTEL_ROWS.every(row => INTEL_COLUMNS.every((_column, index) => preset[row.id][index] === table[row.id]?.[index])));

    return match?.[0] ?? 'custom';
}

export function clearIntelCache()
{
    _audienceMemo.clear();
}

function _resolveTarget(target)
{
    const tokenDoc = target?.document ?? (target?.documentName === 'Token' ? target : null);
    const actor = tokenDoc?.actor ?? target?.actor ?? (target?.documentName === 'Actor' ? target : null);
    return { actor, tokenDoc };
}

const _admits = (mode, column) => mode === 'all' || (mode === 'scanned' && column !== 'unscanned');

function _barsCell(tokenDoc, column, cell)
{
    const flagIn = getLAFlag(tokenDoc, BAR_FLAG_IN_COMBAT);
    const flagOut = getLAFlag(tokenDoc, BAR_FLAG_OUT_OF_COMBAT);

    if (!flagIn && !flagOut)
        return cell;

    const inCombat = flagIn ? _admits(flagIn, column) : cell === 'combat' || cell === 'always';
    const outOfCombat = flagOut ? _admits(flagOut, column) : cell === 'always';

    if (inCombat && outOfCombat)
        return 'always';
    if (inCombat)
        return 'combat';
    return cell === 'hide' ? 'hide' : 'change';
}

function _cellFor(tokenDoc, rowId, column)
{
    const cell = getModuleSetting(intelCellKey(rowId, column));

    if (!tokenDoc)
        return cell;

    if (rowId === 'class')
    {
        const flag = getLAFlag(tokenDoc, 'statHintHideClass');
        if (flag === 'on' || flag === 'off')
            return flag === 'on' ? 'hide' : 'show';
    }
    else if (rowId === 'condition' || rowId === 'resources')
    {
        const flag = getLAFlag(tokenDoc, 'statHintHideCurrent');
        if (flag === 'on')
            return 'hide';
        if (flag === 'off' && cell === 'hide' && column !== 'unscanned')
            return rowId === 'condition' ? 'exact' : 'show';
    }
    else if (rowId === 'bars')
        return _barsCell(tokenDoc, column, cell);

    return cell;
}

function _isFriendlyUnit(actor, user)
{
    if (actor.hasPlayerOwner)
        return true;
    return getModuleSetting(INTEL_FRIENDLY_KEY) === 'allies' && isActorAllyOfUser(actor, user);
}

function _isScanned(actor, user)
{
    return isScannedByAll(actor) || getScanJournalsForActor(actor, { user }).length > 0;
}

function _columnsFor(actor, user)
{
    const memoKey = `${actor.uuid}|${user.id}`;
    const memo = _audienceMemo.get(memoKey);
    const now = Date.now();

    if (memo && now - memo.at < AUDIENCE_MEMO_MS)
        return memo.columns;

    const columns = ['unscanned'];
    if (_isScanned(actor, user))
        columns.push('scanned');
    if (_isFriendlyUnit(actor, user))
        columns.push('friendly');
    _audienceMemo.set(memoKey, { at: now, columns });
    return columns;
}

export function intelAudience(user, target)
{
    const { actor, tokenDoc } = _resolveTarget(target);

    if (!actor || !user)
        return NONE;
    if (user.isGM || actor.testUserPermission?.(user, 'OBSERVER'))
        return FULL;
    if (tokenDoc?.hidden)
        return NONE;
    return _columnsFor(actor, user);
}

export function intelLevel(user, target, rowId)
{
    const row = INTEL_ROWS.find(entry => entry.id === rowId);
    if (!row)
        return 'hide';

    const audience = intelAudience(user, target);
    if (audience === FULL)
        return row.values.at(-1);
    if (audience === NONE)
        return 'hide';

    const { tokenDoc } = _resolveTarget(target);
    const best = Math.max(0, ...audience.map(column => row.values.indexOf(_cellFor(tokenDoc, rowId, column))));
    return row.values[best];
}

export function canSee(user, target, rowId)
{
    return intelLevel(user, target, rowId) !== 'hide';
}

export function unknownLabelFor(tokenDoc)
{
    const perToken = tokenDoc ? getLAFlag(tokenDoc, 'statHintUnknownLabel') : null;
    if (typeof perToken === 'string' && perToken.trim().length > 0)
        return perToken;

    const label = getModuleSetting(INTEL_UNKNOWN_LABEL_KEY);
    return typeof label === 'string' && label.trim().length > 0 ? label : 'UNKNOWN';
}

function _shownName(user, tokenDoc)
{
    return canSee(user, tokenDoc, 'identity') ? (tokenDoc.name || tokenDoc.actor?.name || '') : unknownLabelFor(tokenDoc);
}

function _storedNumber(tokenDoc)
{
    const value = Number(getLAFlag(tokenDoc, NAME_NUMBER_FLAG));
    return Number.isInteger(value) && value > 0 ? value : null;
}

function _nameNumber(user, tokenDoc, text, known)
{
    const tokens = tokenDoc?.parent?.tokens;
    if (!tokens || !user || getModuleSetting(INTEL_NUMBERING_KEY) === false)
        return null;

    const peers = tokens.filter(other => other.actor && (user.isGM || !other.hidden) && _shownName(user, other) === text);
    if (peers.length < 2)
        return null;

    if (known && peers.some(other => _storedNumber(other) !== null))
    {
        const stored = _storedNumber(tokenDoc);
        return stored === null ? null : romanNumeral(stored);
    }

    const index = peers.findIndex(other => other.id === tokenDoc.id);
    return index < 0 ? null : romanNumeral(index + 1);
}

export function intelNameView(user, target)
{
    const { actor, tokenDoc } = _resolveTarget(target);
    const known = canSee(user, tokenDoc ?? actor, 'identity');
    const text = known ? (tokenDoc?.name || actor?.name || '') : unknownLabelFor(tokenDoc);
    return { text, unknown: !known, number: _nameNumber(user, tokenDoc, text, known) };
}

function _queueNameNumbers(tokenDocs)
{
    if (!isExecutorGM() || getModuleSetting(INTEL_NUMBERING_KEY) === false)
        return;

    for (const tokenDoc of tokenDocs)
    {
        const scene = tokenDoc?.parent;
        if (!scene?.id || !tokenDoc.actor || tokenDoc.hidden)
            continue;
        if (!_numberQueue.has(scene.id))
            _numberQueue.set(scene.id, new Set());
        _numberQueue.get(scene.id).add(tokenDoc.id);
    }

    if (_numberQueue.size && _numberFlush === null)
        _numberFlush = setTimeout(_flushNameNumbers, 0);
}

function _flushNameNumbers()
{
    _numberFlush = null;
    const queued = [..._numberQueue];
    _numberQueue.clear();

    for (const [sceneId, ids] of queued)
    {
        const scene = game.scenes?.get(sceneId);
        if (!scene)
            continue;

        const order = scene.tokens.contents;
        const batch = new Set(ids);
        const names = new Set(order.filter(tokenDoc => batch.has(tokenDoc.id)).map(tokenDoc => tokenDoc.name));
        const updates = [];

        for (const name of names)
        {
            const group = order.filter(tokenDoc => tokenDoc.name === name && tokenDoc.actor);
            if (group.length < 2)
                continue;

            const key = `${sceneId}|${name}`;
            const kept = new Set(group.filter(tokenDoc => !batch.has(tokenDoc.id)).map(_storedNumber).filter(value => value !== null));
            const needs = [];

            for (const tokenDoc of group)
            {
                if (tokenDoc.hidden)
                    continue;

                const own = _storedNumber(tokenDoc);

                if (!batch.has(tokenDoc.id))
                {
                    if (own === null)
                        needs.push(tokenDoc);
                    continue;
                }

                if (own !== null && !kept.has(own))
                    kept.add(own);
                else
                    needs.push(tokenDoc);
            }

            let next = Math.max(0, ...kept, _lastNumber.get(key) ?? 0);

            for (const tokenDoc of needs)
            {
                next += 1;
                updates.push({ _id: tokenDoc.id, [`flags.${MODULE_ID}.${NAME_NUMBER_FLAG}`]: next });
            }

            _lastNumber.set(key, next);
        }

        if (updates.length)
            scene.updateEmbeddedDocuments('Token', updates).catch(error => console.error(`${MODULE_ID} | name numbers failed:`, error));
    }
}

export function legacyIntelTable(read)
{
    const table = Object.fromEntries(INTEL_ROWS.map(row => [row.id, [...INTEL_PRESETS.standard[row.id]]]));
    const hideCurrent = read('tokenStatHintHideCurrentOnScan') === true;
    const hideFromFriends = hideCurrent && (read('tokenStatHintHideCurrentFromPlayers') === true || read('tokenStatHintHideCurrentFromAllies') === true);
    const flash = read('statBarFlashFollowsVisibility') !== true;

    const barValue = (column) =>
    {
        const inCombat = _admits(read('statBarVisibilityInCombat'), column);
        if (inCombat && _admits(read('statBarVisibilityOutOfCombat'), column))
            return 'always';
        if (inCombat)
            return 'combat';
        return flash ? 'change' : 'hide';
    };

    table.identity[0] = read('tokenStatHintLabelMode') === 'actor' ? 'show' : 'hide';
    table.class[0] = read('tokenStatHintHideClassWhenUnknown') === true ? 'hide' : 'show';
    table.condition = ['lost', hideCurrent ? 'hide' : 'exact', hideFromFriends ? 'hide' : 'exact'];
    table.resources = ['hide', hideCurrent ? 'hide' : 'show', hideFromFriends ? 'hide' : 'show'];
    table.bars = INTEL_COLUMNS.map(barValue);

    if (read('scanRevealMode') === 'everyone')
    {
        for (const row of INTEL_ROWS)
        {
            const values = table[row.id];
            values[0] = row.values[Math.max(row.values.indexOf(values[0]), row.values.indexOf(values[1]))];
        }
    }

    return table;
}

export function legacyFriendlyUnits(read)
{
    const mode = read('scanRevealMode');
    return mode === 'players' || mode === 'nobody' ? 'players' : 'allies';
}

export function registerIntelSettings()
{
    game.settings.register(MODULE_ID, INTEL_PRESET_KEY, {
        name: 'LA.settings.intelPreset.name',
        hint: 'LA.settings.intelPreset.hint',
        scope: 'world',
        config: false,
        type: String,
        choices: {
            open: 'LA.settings.intelPreset.choices.open',
            standard: 'LA.settings.intelPreset.choices.standard',
            raw: 'LA.settings.intelPreset.choices.raw',
            fog: 'LA.settings.intelPreset.choices.fog',
            custom: 'LA.settings.intelPreset.choices.custom',
        },
        default: 'standard',
    });
    game.settings.register(MODULE_ID, INTEL_FRIENDLY_KEY, {
        name: 'LA.settings.intelFriendlyUnits.name',
        hint: 'LA.settings.intelFriendlyUnits.hint',
        scope: 'world',
        config: false,
        type: String,
        choices: {
            players: 'LA.settings.intelFriendlyUnits.choices.players',
            allies: 'LA.settings.intelFriendlyUnits.choices.allies',
        },
        default: 'allies',
        onChange: () => clearIntelCache(),
    });
    game.settings.register(MODULE_ID, INTEL_NUMBERING_KEY, {
        name: 'LA.settings.intelNumbering.name',
        hint: 'LA.settings.intelNumbering.hint',
        scope: 'world',
        config: false,
        type: Boolean,
        default: true,
    });

    for (const row of INTEL_ROWS)
    {
        INTEL_COLUMNS.forEach((column, index) =>
        {
            game.settings.register(MODULE_ID, intelCellKey(row.id, column), {
                scope: 'world',
                config: false,
                type: String,
                choices: Object.fromEntries(row.values.map(value => [value, `LA.settingsMenus.choice.intel.${value}`])),
                default: INTEL_PRESETS.standard[row.id][index],
            });
        });
    }
}

export function initIntel()
{
    for (const hook of ['createJournalEntry', 'updateJournalEntry', 'deleteJournalEntry', 'updateActor', 'createActiveEffect', 'deleteActiveEffect', 'updateToken', 'createToken', 'deleteToken'])
        Hooks.on(hook, () => clearIntelCache());

    for (const hook of ['createJournalEntry', 'updateJournalEntry', 'deleteJournalEntry'])
    {
        Hooks.on(hook, (entry, change) =>
        {
            if (isScanJournal(entry) || typeof change?.name === 'string')
                Hooks.callAll(`${MODULE_ID}.intelChanged`);
        });
    }

    Hooks.on('createToken', tokenDoc => _queueNameNumbers([tokenDoc]));
    Hooks.on('updateToken', (tokenDoc, change) =>
    {
        if (change.hidden === false || 'name' in change)
            _queueNameNumbers([tokenDoc]);
    });
    Hooks.on('canvasReady', () => _queueNameNumbers(canvas.scene?.tokens?.contents ?? []));
    Hooks.on('updateSetting', (setting) =>
    {
        if (setting.key === `${MODULE_ID}.${INTEL_NUMBERING_KEY}`)
            _queueNameNumbers(canvas.scene?.tokens?.contents ?? []);
    });
}
