/* global game */

// Sole telemetry → display translation. Reads the event stream + actors and
// returns the shape the recap and GM card render.

import { AWARDS } from './awards.js';
import { getModuleSetting } from '../tools/settings-utils.js';
import { attributeKill, matchUndoneDamage, liveDestroyed } from './kill-attribution.js';
import { localize } from '../tools/string-utils.js';
import { tfGetTeam, tfGetTeams } from '../tools/token-factions-utils.js';
import { getRelativeDisposition } from '../combat/overwatch.js';
import { isPlayerOwned } from './telemetry-store.js';

const ACCENT_PALETTE = [
    '#7bd3ff', '#a577ff', '#6be08a', '#ff7bb9', '#4dd0e1',
    '#9ccc65', '#90a4ae', '#f48fb1', '#b39ddb', '#80cbc4',
];

const FALLBACK_IMG = 'icons/svg/mystery-man.svg';
const TOP_ACTION_EXCLUDE = new Set(['SKIRMISH', 'BARRAGE', 'FIGHT']);
const BIG_TEMPLATES = new Set(['ELITE', 'ULTRA', 'VETERAN']);
const LOG_BUCKETS = ['players', 'hostiles', 'friendlies', 'neutrals', 'secrets'];
const DOT_KINDS = ['burn', 'infection'];
const DOT_PAIR_WINDOW = 25;

/**
 * @param {import('./combat-telemetry.js').CombatTelemetry} recorded
 * @param {{outcome?: 'VICTORY'|'DEFEAT'|'PARTIAL', mvpId?: string|null}} [opts]
 */
export function deriveDisplayBattle(recorded, { outcome = 'VICTORY', mvpId = null } = {})
{
    const telemetry = _creditDotTicks(_dropUndoneDamage(_dropUndoneActions(_teamBuckets(recorded))));
    const turnAxis = _buildTurnAxis(telemetry);

    const players = telemetry.players.map((log, idx) =>
    {
        const player = _derivePlayer(log, idx, telemetry, turnAxis);
        return _actor(log.actorId)?.type === 'pilot' ? _pilotOnlyPlayer(player, log, telemetry, turnAxis) : player;
    });

    // Counterparty sets for per-card DMG DEALT/TAKEN filtering.
    const idsFrom = (logs) => new Set((logs ?? []).map(log => log.tokenId));
    const playerIds     = idsFrom(telemetry.players);
    const hostileIds    = idsFrom(telemetry.hostiles);
    const friendlyIds   = idsFrom(telemetry.friendlies);
    const pilotIdsFrom = logs => (logs ?? []).flatMap(log => [..._pilotTokenIds(log)]);
    const hostileCounterparty  = new Set([...playerIds, ...friendlyIds, ...pilotIdsFrom(telemetry.players), ...pilotIdsFrom(telemetry.friendlies)]);
    const friendlyCounterparty = new Set([...hostileIds, ...pilotIdsFrom(telemetry.hostiles)]);
    const hostiles    = (telemetry.hostiles   ?? []).map((log, idx) => _deriveNonSquad(log, idx, telemetry, 'hostile',  hostileCounterparty));
    const friendlies  = (telemetry.friendlies ?? []).map((log, idx) => _deriveNonSquad(log, idx, telemetry, 'friendly', friendlyCounterparty));
    const neutrals    = (telemetry.neutrals   ?? []).map((log, idx) => _deriveNonSquad(log, idx, telemetry, 'neutral',  null));
    const secrets     = (telemetry.secrets    ?? []).map((log, idx) => _deriveNonSquad(log, idx, telemetry, 'secret',   null));

    for (const h of hostiles)
    {
        const attribution = _attributeKill(h, telemetry);
        h.killedBy = attribution.killerId;
        h.killedByTeam = attribution.killerTeam;
        h.assistedBy = attribution.assistIds;
        h.killedByPilot = attribution.killerIsPilot;
        h.pilotAssistedBy = attribution.pilotAssistIds;
    }

    for (const p of players)
    {
        p.killedList   = hostiles.filter(h => h.killedBy === p.tokenId).map(h => h.name);
        p.assistedList = hostiles.filter(h => (h.assistedBy ?? []).includes(p.tokenId)).map(h => h.name);
        p.pilotKilledList   = hostiles.filter(hostile => hostile.killedBy === p.tokenId && hostile.killedByPilot).map(hostile => hostile.name);
        p.pilotAssistedList = hostiles.filter(hostile => (hostile.pilotAssistedBy ?? []).includes(p.tokenId)).map(hostile => hostile.name);
        p.kills   = p.killedList.length;
        p.assists = p.assistedList.length;

        for (const h of hostiles)
        {
            const round = h.round;
            if (round == null || round < 1 || round > p.killLine.length)
                continue;

            const slot = turnAxis.length ? _turnSlot(turnAxis, round, h.turnDied) : -1;

            if (h.killedBy === p.tokenId)
            {
                p.killLine[round - 1]++;
                p.killAssistLine[round - 1]++;

                if (slot >= 0)
                {
                    p.killLineTurns[slot]++;
                    p.killAssistLineTurns[slot]++;
                }
            }
            else if ((h.assistedBy ?? []).includes(p.tokenId))
            {
                p.assistLine[round - 1]++;
                p.killAssistLine[round - 1]++;

                if (slot >= 0)
                {
                    p.assistLineTurns[slot]++;
                    p.killAssistLineTurns[slot]++;
                }
            }
        }
    }

    let firstKill = null;

    for (const h of hostiles)
    {
        if (!h.killed || h.round == null || !h.killedBy)
            continue;
        if (!firstKill || h.round < firstKill.round || (h.round === firstKill.round && (h.diedSeq ?? Infinity) < (firstKill.diedSeq ?? Infinity)))
            firstKill = h;
    }

    const squadKillers = new Set(players.filter(player => player.destroyed && player.destroyedBy).map(player => player.destroyedBy));

    const bigTargets = new Set(hostiles
        .filter(hostile => hostile.size >= 3 || hostile.templates.some(name => BIG_TEMPLATES.has(name)))
        .map(hostile => hostile.tokenId));

    for (const p of players)
    {
        if (firstKill?.killedBy === p.tokenId)
            p.firstBlood = 1;
        p.avengerKills = hostiles.filter(hostile => hostile.killedBy === p.tokenId && squadKillers.has(hostile.tokenId)).length;
        p.bigGameDmg = bigTargets.size ? _damageTo(telemetry, p.tokenId, bigTargets) : 0;
    }

    const rounds = Array.from({ length: telemetry.roundCount }, (_, i) => i + 1);
    const mission = _buildMission(telemetry, outcome, players, hostiles);
    mission.turns = turnAxis.length || null;
    const disableAwards = !!getModuleSetting('tah.disableAwards');

    const { awards, mvpId: derivedMvpId } = disableAwards
        ? { awards: [], mvpId: mvpId ?? null }
        : _buildAwards(players, mvpId);

    const timeline = _buildTimeline(telemetry);
    return { mission, rounds, turnAxis, players, hostiles, friendlies, neutrals, secrets, awards, mvpId: derivedMvpId, timeline };
}

function _timelineMove(ev)
{
    return {
        type: 'move',
        by: ev.byId,
        kind: ev.kind,
        actions: ev.actions ?? [],
        teleport: !!ev.teleport,
        distance: ev.distance ?? 0,
        cost: ev.cost ?? 0,
        horizontal: ev.horizontal ?? 0,
        fromElevation: ev.fromElevation ?? 0,
        toElevation: ev.toElevation ?? 0,
        climb: ev.climb ?? 0,
        drop: ev.drop ?? 0,
        boosted: !!ev.boosted,
        disengaged: !!ev.disengaged,
        source: ev.sourceId ?? null,
        cause: ev.cause ?? '',
    };
}

function _timelineRows(ev, hasMovement, undoneMoves)
{
    switch (ev.type)
    {
        case 'attack':
            return (ev.targets ?? []).map(target => ({ type: 'attack', by: ev.byId, target: target.targetId, weapon: ev.weaponName ?? '', tech: ev.category === 'tech', result: target.crit ? 'crit' : (target.hit ? 'hit' : 'miss'), roll: target.roll ?? null }));
        case 'damage':
            return [{ type: 'damage', by: ev.byId ?? null, target: ev.targetId, parts: (ev.damages ?? []).map(part => ({ type: part.type, amount: part.amount })), hp: ev.hpLanded ?? 0, armor: ev.armorAbsorbed ?? 0, shield: ev.overshieldAbsorbed ?? 0, dot: !!ev.dotTick }];
        case 'movement':
            return undoneMoves.has(ev.logId) || (!ev.distance && !ev.cost && !ev.climb && !ev.drop) ? [] : [_timelineMove(ev)];
        case 'move':
            return hasMovement ? [] : [{ type: 'move', by: ev.byId, kind: ev.knockback ? 'forced' : 'move', actions: [], distance: ev.distance ?? 0, cost: ev.distance ?? 0, source: ev.sourceId ?? null, turnTotal: !ev.knockback }];
        case 'destroyed':
            return [{ type: 'kill', target: ev.tokenId, by: ev.killerId ?? null, assists: (ev.assistIds ?? []).length, cause: ev.cause ?? '' }];
        case 'status':
            return [{ type: 'status', by: ev.byId, target: ev.targetId, status: ev.statusId }];
        case 'action':
            return [{ type: 'action', by: ev.byId, name: ev.name ?? '', activation: ev.activation ?? '', category: ev.category ?? '', success: ev.success !== false }];
        case 'dot-added':
            return [{ type: 'dot', by: ev.byId ?? null, target: ev.targetId, kind: ev.kind, amount: ev.amount ?? 0 }];
        case 'deploy':
            return [{ type: 'deploy', by: ev.byId, name: ev.name ?? '', count: ev.count ?? 1 }];
        case 'structure-loss':
        case 'stress-loss':
        case 'meltdown':
        case 'left':
        case 'revived':
            return [{ type: ev.type, target: ev.tokenId }];
        case 'gear-lost':
            return [{ type: 'gear', target: ev.tokenId, name: ev.name ?? '', kind: ev.kind ?? '', state: ev.state ?? 'destroyed' }];
        default:
            return [];
    }
}

function _buildTimeline(telemetry)
{
    const events = _allLogs(telemetry).flatMap(log => log.events);
    const hasMovement = events.some(ev => ev.type === 'movement');
    const undoneMoves = new Set(events.filter(ev => ev.type === 'move-undo').flatMap(ev => ev.logIds ?? []));

    const ordered = events
        .map((ev, index) => ({ ev, index }))
        .sort((lhs, rhs) => (lhs.ev.seq ?? Infinity) - (rhs.ev.seq ?? Infinity) || (lhs.ev.round ?? 0) - (rhs.ev.round ?? 0) || lhs.index - rhs.index);

    return ordered.flatMap(({ ev }) => _timelineRows(ev, hasMovement, undoneMoves)
        .map(row => ({ round: ev.round ?? 0, turn: ev.turn ?? null, ...row })));
}


function _derivePlayer(log, idx, telemetry, turnAxis)
{
    const actor = _actor(log.actorId);
    const sys = /** @type {any} */ (actor?.system ?? {});
    const events = log.events;

    const statTicks = events.filter(ev => ev.type === 'stat-tick');
    const startTick = statTicks.find(ev => ev.round === 0);
    const hpTickPeak = Math.max(0, ...statTicks.map(ev => ev.hp ?? 0));
    const heatTickPeak = Math.max(0, ...statTicks.map(ev => ev.heat ?? 0));
    const hpMax     = Math.max(_asNum(sys.hp?.max,        0), hpTickPeak,  10);
    const heatMax   = Math.max(_asNum(sys.heat?.max,      0), heatTickPeak, 6);
    const structMax = _asNum(sys.structure?.max, 4);
    const stressMax = _asNum(sys.stress?.max,    4);
    const repairsMax = _asNum(sys.repairs?.max, 5);
    // Real logs: repair spend shows up in the captured ticks. SELF REPAIR events are mock-only.
    const repairTicks = statTicks.filter(ev => typeof ev.repairs === 'number');

    const repairsTickDrop = repairTicks.length
        ? Math.max(0, repairTicks[0].repairs - repairTicks[repairTicks.length - 1].repairs)
        : 0;

    const repairsUsed = Math.max(repairsTickDrop, events.filter(ev => ev.type === 'action' && ev.name === 'SELF REPAIR').length);
    // Positive tick deltas = healing, negative heat deltas = cooling; structure/stress resets excluded.
    const structRounds = new Set(events.filter(ev => ev.type === 'structure-loss').map(ev => ev.round));
    const stressRounds = new Set(events.filter(ev => ev.type === 'stress-loss').map(ev => ev.round));
    let hpRestored = 0;
    let heatCooled = 0;

    for (let tickIdx = 1; tickIdx < statTicks.length; tickIdx++)
    {
        const prevTick = statTicks[tickIdx - 1];
        const curTick = statTicks[tickIdx];
        const hpDelta = (curTick.hp ?? 0) - (prevTick.hp ?? 0);

        if (hpDelta > 0 && !structRounds.has(curTick.round) && !structRounds.has(prevTick.round))
            hpRestored += hpDelta;

        const heatDelta = (prevTick.heat ?? 0) - (curTick.heat ?? 0);
        if (heatDelta > 0 && !stressRounds.has(curTick.round) && !stressRounds.has(prevTick.round))
            heatCooled += heatDelta;
    }

    hpRestored = Math.max(0, hpRestored - _allLogs(telemetry).flatMap(other => other.events).reduce((sum, ev) => sum + (ev.type === 'damage-undo' && ev.targetId === log.tokenId ? (ev.hpRestored ?? 0) : 0), 0));
    // corePower = true means "spent" (matches recap display "USED" vs "HELD").
    const corePower = events.some(ev => ev.type === 'action' && ev.name === 'CORE POWER');

    const frameName = sys.loadout?.frame?.value?.name ?? sys.frame?.name ?? 'UNKNOWN FRAME';
    const pilotName = sys.pilot?.value?.name ?? actor?.name ?? 'PILOT';
    const manufacturer = sys.loadout?.frame?.value?.system?.source ?? sys.frame?.source ?? 'GMS';
    const pilotLevel = _asNum(sys.pilot?.value?.system?.level ?? sys.pilot?.level, 2);

    const favWeapon = _attackNameCounts(
        events,
        ev => ev.type === 'attack' && ev.byId === log.tokenId && ev.category === 'weapon' && !ev.basic && ev.targets?.some(target => target.hit),
        ev => ev.weaponName,
    ).top ?? '-';

    const topAction = _actionCounts(
        events,
        ev => ev.type === 'action' && ev.byId === log.tokenId && ev.success
            && !TOP_ACTION_EXCLUDE.has(ev.name) && !!ev.activation,
    ).top ?? '-';

    const rawHp   = _tickLine(events, 'hp', telemetry.roundCount, hpMax);
    const rawHeat = _tickLine(events, 'heat', telemetry.roundCount, 0);
    // Per-round struct / stress, walking loss events cumulatively.
    const structAtRound = new Array(telemetry.roundCount).fill(0);
    const stressAtRound = new Array(telemetry.roundCount).fill(0);

    {
        let struct = startTick ? _asNum(startTick.structure, structMax) : structMax;
        let stress = startTick ? _asNum(startTick.stress, stressMax) : stressMax;

        for (let r = 1; r <= telemetry.roundCount; r++)
        {
            for (const ev of events)
            {
                if (ev.round !== r)
                    continue;
                if (ev.type === 'structure-loss')
                    struct = Math.max(0, struct - 1);
                if (ev.type === 'stress-loss')
                    stress = Math.max(0, stress - 1);

                if (ev.type === 'revived')
                {
                    const tickAfter = events.find((next, nextIdx) => nextIdx > events.indexOf(ev) && next.type === 'stat-tick');

                    struct = _asNum(tickAfter?.structure, struct);
                    stress = _asNum(tickAfter?.stress, stress);
                }
            }

            structAtRound[r - 1] = struct;
            stressAtRound[r - 1] = stress;
        }
    }

    // Effective pools: HP falls from hpMax*structMax → 0, heat rises 0 → heatMax*stressMax.
    const line = rawHp.map((hp, i) => Math.max(0, hp + (structAtRound[i] - 1) * hpMax));
    const heatLine = rawHeat.map((heat, i) => heat + (stressMax - stressAtRound[i]) * heatMax);

    const dmgValueFor = ev => (
        ev.type === 'damage' && ev.byId === log.tokenId && ev.targetId !== log.tokenId
            ? (ev.damages ?? []).reduce((n, d) => n + (d.amount ?? 0), 0)
            : 0
    );

    const dmgLine  = _perRoundSum(events, telemetry.roundCount, dmgValueFor);
    const killLine        = _perRoundSum(events, telemetry.roundCount, () => 0);
    const assistLine      = _perRoundSum(events, telemetry.roundCount, () => 0);
    const killAssistLine  = _perRoundSum(events, telemetry.roundCount, () => 0);

    let lineTurns = [];
    let heatLineTurns = [];
    let dmgLineTurns = [];

    if (turnAxis.length)
    {
        const hpTurns     = _tickLineTurns(events, 'hp', turnAxis, startTick ? _asNum(startTick.hp, hpMax) : hpMax);
        const heatTurns   = _tickLineTurns(events, 'heat', turnAxis, startTick ? _asNum(startTick.heat, 0) : 0);
        const structTurns = _tickLineTurns(events, 'structure', turnAxis, startTick ? _asNum(startTick.structure, structMax) : structMax);
        const stressTurns = _tickLineTurns(events, 'stress', turnAxis, startTick ? _asNum(startTick.stress, stressMax) : stressMax);
        lineTurns = hpTurns.map((hp, idx) => Math.max(0, hp + (_asNum(structTurns[idx], structMax) - 1) * hpMax));
        heatLineTurns = heatTurns.map((heat, idx) => heat + (stressMax - _asNum(stressTurns[idx], stressMax)) * heatMax);
        dmgLineTurns = _perTurnSum(events, turnAxis, dmgValueFor);
    }

    const hpEnd = rawHp.at(-1) ?? hpMax;
    const heatEnd = rawHeat.at(-1) ?? 0;
    const heatPeak = Math.max(0, ...rawHeat);
    const destroyedEv = liveDestroyed(events);
    const destroyed = !!destroyedEv;
    const leftEv = destroyed ? null : events.findLast(ev => ev.type === 'left') ?? null;
    const left = !!leftEv;

    const breakdown = _buildBreakdown(events, telemetry, log.tokenId);
    const dmgDealt = breakdown.dmgOut.types.reduce((n, t) => n + t.v, 0);
    const dmgTaken = breakdown.dmgIn.types.reduce((n, t) => n + t.v, 0);
    const attacks = breakdown.weapons.reduce((n, w) => n + w.n, 0);
    const techAtk = breakdown.techActs.reduce((n, t) => n + t.n, 0);
    const skills  = breakdown.skills.reduce((n, s) => n + s.n, 0);

    const attackTargets = events
        .filter(ev => ev.type === 'attack' && ev.byId === log.tokenId && ev.category === 'weapon')
        .flatMap(ev => ev.targets ?? []);

    const shots = attackTargets.length;
    const hits  = attackTargets.filter(target => target.hit).length;
    const accuracy = shots > 0 ? Math.round(hits / shots * 100) : 0;
    const perRoundActions = new Map();

    for (const ev of events)
    {
        if (ev.type === 'action' && ev.byId === log.tokenId && ev.activation && ev.activation !== 'Reaction')
            perRoundActions.set(ev.round, (perRoundActions.get(ev.round) ?? 0) + 1);
    }

    const maxActionsInTurn = Math.max(0, ...perRoundActions.values());

    const reactionsUsed = events.filter(ev => ev.type === 'action' && ev.byId === log.tokenId && ev.activation === 'Reaction').length;
    const overcharges = events.filter(ev => ev.type === 'action' && ev.byId === log.tokenId && ev.name === 'OVERCHARGE').length;
    const statusesInflicted = events.filter(ev => ev.type === 'status' && ev.byId === log.tokenId && ev.targetId !== log.tokenId).length;
    const deploysPlaced = events.reduce((sum, ev) => sum + (ev.type === 'deploy' && ev.byId === log.tokenId ? (ev.count ?? 0) : 0), 0);

    const failedSavesForced = _allLogs(telemetry).reduce((sum, combatantLog) => sum + combatantLog.events
        .filter(ev => ev.type === 'action' && ev.category === 'save' && ev.forcedBy === log.tokenId && !ev.success).length, 0);

    const scans = events.filter(ev => ev.type === 'action' && ev.byId === log.tokenId && ev.success && ev.name === 'SCAN').length;

    const maxHit = Math.max(0, ...events
        .filter(ev => ev.type === 'damage' && ev.byId === log.tokenId && ev.targetId !== log.tokenId)
        .map(ev => (ev.hpLanded ?? 0) + (ev.overshieldAbsorbed ?? 0) + (ev.armorAbsorbed ?? 0)));

    const redlineRounds = stressRounds.size > 0 ? 0
        : new Set(statTicks.filter(ev => ev.round >= 1 && (ev.heat ?? 0) >= heatMax / 2).map(ev => ev.round)).size;

    const perRoundTargets = new Map();

    for (const ev of events)
    {
        if (ev.type !== 'attack' || ev.byId !== log.tokenId)
            continue;

        let hitSet = perRoundTargets.get(ev.round);
        if (!hitSet)
            perRoundTargets.set(ev.round, hitSet = new Set());

        for (const target of (ev.targets ?? []))
        {
            if (target.hit && target.targetId)
                hitSet.add(target.targetId);
        }
    }

    const maxTargetsOneRound = Math.max(0, ...[...perRoundTargets.values()].map(hitSet => hitSet.size));
    // From events, not the actor: the actor is untouched during mock runs.
    const structEnd = structAtRound.at(-1) ?? structMax;
    const stressEnd = stressAtRound.at(-1) ?? stressMax;

    // Structure death zeroes HP, meltdown zeroes heat, whatever the last tick said.
    const displayHpEnd   = destroyed && structEnd === 0 ? 0 : hpEnd;
    const displayHeatEnd = destroyed && stressEnd === 0 ? 0 : heatEnd;

    const effectiveHpMax   = hpMax   * structMax;
    const effectiveHpEnd   = Math.max(0, displayHpEnd + (structEnd - 1) * hpMax);
    const heatCapacityMax  = heatMax * stressMax;
    const heatConsumedEnd  = displayHeatEnd + (stressMax - stressEnd) * heatMax;

    // Survivor: qualified when the end state sits on the last structure or stress point; score rises nearer death.
    const marginStruct = (structEnd - 1) + (hpMax > 0 ? displayHpEnd / hpMax : 1);
    const marginStress = (stressEnd - 1) + (heatMax > 0 ? 1 - displayHeatEnd / heatMax : 1);
    const deathMargin = Math.min(marginStruct, marginStress);

    const survivorScore = (!destroyed && !left && (structEnd <= 1 || stressEnd <= 1))
        ? Math.max(1, Math.round((8 - deathMargin) * 100))
        : 0;

    const survivorLabel = marginStruct <= marginStress
        ? `${structEnd} STRUCT · ${displayHpEnd} HP`
        : `${stressEnd} STRESS · ${displayHeatEnd}/${heatMax} HEAT`;

    const startStruct = startTick ? _asNum(startTick.structure, structMax) : structMax;
    const startStress = startTick ? _asNum(startTick.stress, stressMax) : stressMax;
    const startHp     = startTick ? Math.max(0, _asNum(startTick.hp, hpMax) + (startStruct - 1) * hpMax) : effectiveHpMax;
    const startHeat   = startTick ? _asNum(startTick.heat, 0) + (stressMax - startStress) * heatMax : 0;

    // Split damage: INFECTION counts as heat, like BURN counts as physical.
    const heatDmgDealt      = breakdown.dmgOut.types.filter(type => type.k === 'HEAT' || type.k === 'INFECTION').reduce((n, type) => n + type.v, 0);

    const physicalDmgDealt  = breakdown.dmgOut.types
        .filter(type => type.k !== 'HEAT' && type.k !== 'INFECTION')
        .reduce((n, type) => n + type.v, 0);

    const heatDmgTaken      = breakdown.dmgIn.types.filter(type => type.k === 'HEAT' || type.k === 'INFECTION').reduce((n, type) => n + type.v, 0);

    const physicalDmgTaken  = breakdown.dmgIn.types
        .filter(type => type.k !== 'HEAT' && type.k !== 'INFECTION')
        .reduce((n, type) => n + type.v, 0);

    return {
        id: _slug(actor?.name ?? log.actorId) + '-' + idx,
        tokenId: log.tokenId,
        actorId: log.actorId,
        callsign: String(log.name ?? actor?.name ?? 'PILOT').toUpperCase(),
        pilot:    String(pilotName).toUpperCase(),
        mechName: String(log.name ?? actor?.name ?? 'MECH').toUpperCase(),
        frame:    String(frameName).toUpperCase(),
        mfr:      String(manufacturer).toUpperCase(),
        ll: pilotLevel,
        accent: ACCENT_PALETTE[idx % ACCENT_PALETTE.length],
        img: actor?.img ?? FALLBACK_IMG,
        hpMax,
        hpEnd: displayHpEnd,
        structMax,
        structEnd,
        heatMax,
        heatEnd: displayHeatEnd,
        heatPeak,
        stressMax,
        stressEnd,
        effectiveHpMax,
        effectiveHpEnd,
        startHp,
        startHeat,
        heatCapacityMax,
        heatConsumedEnd,
        corePower,
        destroyed,
        left,
        leftRound: leftEv?.round ?? null,
        repairs: repairsUsed,
        repairsMax,
        hpRestored,
        heatCooled,
        favWeapon: String(favWeapon).toUpperCase(),
        topAction: String(topAction).toUpperCase(),
        dmgDealt,
        dmgTaken,
        physicalDmgDealt,
        heatDmgDealt,
        physicalDmgTaken,
        heatDmgTaken,
        attacks,
        techAtk,
        skills,
        shots,
        hits,
        accuracy,
        moves: events.reduce((n, ev) => n + (ev.type === 'move' && !ev.knockback && ev.byId === log.tokenId ? (ev.distance ?? 0) : 0), 0),
        maxActionsInTurn,
        reactionsUsed,
        overcharges,
        statusesInflicted,
        deploysPlaced,
        failedSavesForced,
        scans,
        maxHit,
        redlineRounds,
        maxTargetsOneRound,
        survivorScore,
        survivorLabel,
        destroyedBy: destroyedEv
            ? attributeKill(telemetry, log.tokenId, destroyedEv.round, destroyedEv.cause ?? null).killerId ?? destroyedEv.killerId ?? null
            : null,
        // Filled in by attribution pass.
        kills: 0,
        assists: 0,
        firstBlood: 0,
        avengerKills: 0,
        killedList: [],
        assistedList: [],
        line,
        heatLine,
        dmgLine,
        killLine,
        assistLine,
        killAssistLine,
        lineTurns,
        heatLineTurns,
        dmgLineTurns,
        killLineTurns: new Array(turnAxis.length).fill(0),
        assistLineTurns: new Array(turnAxis.length).fill(0),
        killAssistLineTurns: new Array(turnAxis.length).fill(0),
        gearLost: _gearLost(events),
        bd: breakdown,
        pilotSide: _derivePilotSide(log, telemetry, sys.pilot?.value),
    };
}

function _pilotOnlyPlayer(player, log, telemetry, turnAxis)
{
    const side = _derivePilotSide(log, telemetry, _actor(log.actorId), true);
    if (!side)
        return player;

    const hpLine = _tickLine(log.events, 'hp', telemetry.roundCount, side.hpMax);
    return {
        ...player,
        pilotOnly: true,
        pilot: side.name,
        callsign: side.callsign,
        mechName: side.callsign,
        frame: 'PILOT',
        ll: side.ll,
        img: side.img,
        hpMax: side.hpMax,
        hpEnd: side.hpEnd,
        structMax: 0,
        structEnd: 0,
        stressMax: 0,
        stressEnd: 0,
        heatMax: 0,
        heatEnd: 0,
        heatPeak: 0,
        effectiveHpMax: side.hpMax,
        effectiveHpEnd: side.hpEnd,
        startHp: side.hpMax,
        startHeat: 0,
        heatCapacityMax: 0,
        heatConsumedEnd: 0,
        repairs: 0,
        repairsMax: 0,
        corePower: false,
        physicalDmgTaken: side.physicalDmgTaken ?? 0,
        heatDmgTaken: 0,
        dmgTaken: side.dmgTaken ?? 0,
        survivorScore: 0,
        redlineRounds: 0,
        heatCooled: 0,
        hpRestored: 0,
        line: hpLine,
        heatLine: hpLine.map(() => 0),
        lineTurns: turnAxis.length ? _tickLineTurns(log.events, 'hp', turnAxis, side.hpMax) : [],
        heatLineTurns: new Array(turnAxis.length).fill(0),
        gearLost: { weapons: [], systems: [], cascading: [] },
        pilotSide: side,
    };
}

function _pilotTokenIds(log)
{
    const ids = new Set(log.pilotTokenIds ?? []);

    for (const ev of log.events ?? [])
    {
        if (ev.pilotTokenId)
            ids.add(ev.pilotTokenId);
    }

    return ids;
}

function _derivePilotSide(log, telemetry, pilotActor, ownLog = false)
{
    if (pilotActor?.type !== 'pilot')
        return null;

    const sys = /** @type {any} */ (pilotActor.system ?? {});
    const tokenIds = _pilotTokenIds(log);

    if (ownLog)
        tokenIds.add(log.tokenId);

    const defeated = CONFIG.specialStatusEffects?.DEFEATED ?? 'downandout';

    const side = {
        name: String(pilotActor.name ?? 'PILOT').toUpperCase(),
        callsign: String(sys.callsign || pilotActor.name || 'PILOT').toUpperCase(),
        img: pilotActor.img ?? FALLBACK_IMG,
        ll: _asNum(sys.level, 0),
        hpEnd: _asNum(sys.hp?.value, 0),
        hpMax: _asNum(sys.hp?.max, 0),
        actorId: pilotActor.id,
        killed: !!pilotActor.statuses?.has(defeated),
        tokenIds: [...tokenIds],
        fielded: tokenIds.size > 0,
    };

    if (!side.fielded)
        return side;

    const key = `pilot:${log.tokenId}`;

    const rekey = (ev) =>
    {
        const own = tokenIds.has(ev.pilotTokenId) || tokenIds.has(ev.byId);
        const targeted = tokenIds.has(ev.targetId) || (ev.targets ?? []).some(target => tokenIds.has(target.targetId));

        if (!own && !targeted)
            return ev;
        return {
            ...ev,
            byId: own ? key : ev.byId,
            targetId: tokenIds.has(ev.targetId) ? key : ev.targetId,
            targets: ev.targets?.map(target => (tokenIds.has(target.targetId) ? { ...target, targetId: key } : target)),
        };
    };

    const rekeyLogs = logs => (logs ?? []).map(other => ({ ...other, events: other.events.map(rekey) }));

    const view = {
        ...telemetry,
        players: rekeyLogs(telemetry.players),
        hostiles: rekeyLogs(telemetry.hostiles),
        friendlies: rekeyLogs(telemetry.friendlies),
        neutrals: rekeyLogs(telemetry.neutrals),
        secrets: rekeyLogs(telemetry.secrets),
    };

    const events = log.events.map(rekey);
    const breakdown = _buildBreakdown(events, view, key);
    const heatIn = breakdown.dmgIn.types.find(type => type.k === 'HEAT');

    if (heatIn)
    {
        const energyIn = breakdown.dmgIn.types.find(type => type.k === 'ENERGY');
        if (energyIn)
            energyIn.v += heatIn.v;
        else
            breakdown.dmgIn.types.push({ k: 'ENERGY', v: heatIn.v });
        breakdown.dmgIn.types = breakdown.dmgIn.types.filter(type => type.k !== 'HEAT');
    }

    const sumTypes = (types, keep) => types.filter(keep).reduce((total, type) => total + type.v, 0);
    const gritRolls = events.filter(ev => ev.type === 'action' && ev.byId === key && /GRIT/i.test(ev.name ?? ''));
    const gritPasses = gritRolls.filter(ev => ev.success).length;
    return {
        ...side,
        dmgDealt: sumTypes(breakdown.dmgOut.types, () => true),
        dmgTaken: sumTypes(breakdown.dmgIn.types, () => true),
        physicalDmgDealt: sumTypes(breakdown.dmgOut.types, type => type.k !== 'HEAT' && type.k !== 'INFECTION'),
        heatDmgDealt: sumTypes(breakdown.dmgOut.types, type => type.k === 'HEAT' || type.k === 'INFECTION'),
        physicalDmgTaken: sumTypes(breakdown.dmgIn.types, type => type.k !== 'INFECTION'),
        heatDmgTaken: 0,
        attacks: breakdown.weapons.reduce((total, weapon) => total + weapon.n, 0),
        techAtk: breakdown.techActs.reduce((total, tech) => total + tech.n, 0),
        skills: breakdown.skills.reduce((total, skill) => total + skill.n, 0),
        moves: events.reduce((total, ev) => total + (ev.type === 'move' && !ev.knockback && ev.byId === key ? (ev.distance ?? 0) : 0), 0),
        favWeapon: String(_attackNameCounts(
            events,
            ev => ev.type === 'attack' && ev.byId === key && ev.category === 'weapon' && !ev.basic && ev.targets?.some(target => target.hit),
            ev => ev.weaponName,
        ).top ?? '-').toUpperCase(),
        topAction: String(_actionCounts(
            events,
            ev => ev.type === 'action' && ev.byId === key && ev.success && !TOP_ACTION_EXCLUDE.has(ev.name) && !!ev.activation,
        ).top ?? '-').toUpperCase(),
        grit: { attempts: gritRolls.length, passes: gritPasses, rate: gritRolls.length ? Math.round(gritPasses / gritRolls.length * 100) : null },
        bd: breakdown,
    };
}

function _buildBreakdown(events, telemetry, byId)
{
    const allLogs = [
        ...telemetry.players,
        ...telemetry.hostiles,
        ...(telemetry.friendlies ?? []),
        ...(telemetry.neutrals ?? []),
        ...(telemetry.secrets ?? []),
    ];

    const dmgOutByType = new Map();
    let mitigatedOutArmor = 0;
    let mitigatedOutOvershield = 0;
    const dmgInByType = new Map();
    let mitigatedInArmor = 0;
    let mitigatedInOvershield = 0;
    let evaded = 0;
    let edef = 0;
    let attacksTaken = 0;
    let techTaken = 0;
    let evasionRolledAgainst = 0;
    let edefRolledAgainst = 0;

    for (const combatantLog of allLogs)
    {
        for (const ev of combatantLog.events)
        {
            if (ev.type === 'damage')
            {
                if (ev.byId === byId && ev.targetId !== byId)
                {
                    for (const d of (ev.damages ?? []))
                        dmgOutByType.set(d.type, (dmgOutByType.get(d.type) ?? 0) + (d.amount ?? 0));
                    mitigatedOutArmor      += ev.armorAbsorbed ?? 0;
                    mitigatedOutOvershield += ev.overshieldAbsorbed ?? 0;
                }

                if (ev.targetId === byId && !ev.dotCredit)
                {
                    for (const d of (ev.damages ?? []))
                        dmgInByType.set(d.type, (dmgInByType.get(d.type) ?? 0) + (d.amount ?? 0));
                    mitigatedInArmor      += ev.armorAbsorbed ?? 0;
                    mitigatedInOvershield += ev.overshieldAbsorbed ?? 0;
                }
            }
            else if (ev.type === 'attack')
            {
                for (const t of (ev.targets ?? []))
                {
                    if (t.targetId !== byId)
                        continue;
                    if (ev.category === 'weapon')
                        attacksTaken++;
                    if (ev.category === 'tech')
                        techTaken++;
                    if (t.defense === 'evasion')
                        evasionRolledAgainst++;
                    if (t.defense === 'edef')
                        edefRolledAgainst++;

                    if (!t.hit)
                    {
                        if (t.defense === 'evasion')
                            evaded++;
                        if (t.defense === 'edef')
                            edef++;
                    }
                }
            }
        }
    }

    // Weapon/tech counts from attack events; skills still live on `action` events.
    const weaponCounts = _attackCountsByCategory(events, byId, 'weapon');
    const techCounts   = _attackCountsByCategory(events, byId, 'tech');
    const skillCounts  = _actionCountsByNames(events, byId);

    const haseAcc = _haseAcc(events, byId);
    const acc = _accuracySplit(events, byId, haseAcc);

    let maxTurn = 0;
    let knockback = 0;
    const perRoundMove = new Map();

    for (const ev of events)
    {
        if (ev.type !== 'move' || ev.byId !== byId)
            continue;
        if (ev.knockback)
            knockback += ev.distance ?? 0;
        else
            perRoundMove.set(ev.round, (perRoundMove.get(ev.round) ?? 0) + (ev.distance ?? 0));
    }

    for (const total of perRoundMove.values())
        maxTurn = Math.max(maxTurn, total);

    // Knockback dealt: forced moves on anyone that this token caused.
    let knockbackDealt = 0;

    for (const other of allLogs)
    {
        for (const ev of other.events)
        {
            if (ev.type === 'move' && ev.knockback && ev.sourceId === byId)
                knockbackDealt += ev.distance ?? 0;
        }
    }

    return {
        dmgOut: {
            types: [...dmgOutByType.entries()].map(([k, v]) => ({ k: k.toUpperCase(), v })),
            mitigatedArmor: mitigatedOutArmor,
            mitigatedOvershield: mitigatedOutOvershield,
            mitigated: mitigatedOutArmor + mitigatedOutOvershield,
        },
        dmgIn: {
            types: [...dmgInByType.entries()].map(([k, v]) => ({ k: k.toUpperCase(), v })),
            mitigatedArmor: mitigatedInArmor,
            mitigatedOvershield: mitigatedInOvershield,
            mitigated: mitigatedInArmor + mitigatedInOvershield,
            evaded,
            edef,
            dodged: evaded + edef,
            attacksTaken,
            techTaken,
            evasionRolledAgainst,
            edefRolledAgainst,
        },
        acc,
        hase: { ...haseAcc.rates, attempts: haseAcc.attempts, total: haseAcc.total },
        weapons: weaponCounts,
        techActs: techCounts,
        skills: skillCounts,
        movement: { maxTurn, knockback, knockbackDealt },
    };
}

function _attackCountsByCategory(events, byId, category)
{
    const counts = new Map();
    const countedRolls = new Set();

    for (const ev of events)
    {
        if (ev.type !== 'attack' || ev.byId !== byId || ev.category !== category)
            continue;

        if (ev.rollId)
        {
            if (countedRolls.has(ev.rollId))
                continue;
            countedRolls.add(ev.rollId);
        }

        const name = ev.weaponName ?? '-';
        counts.set(name, (counts.get(name) ?? 0) + 1);
    }

    return [...counts.entries()].map(([k, n]) => ({ k, n }));
}

function _allLogs(telemetry)
{
    return [
        ...telemetry.players,
        ...telemetry.hostiles,
        ...(telemetry.friendlies ?? []),
        ...(telemetry.neutrals ?? []),
        ...(telemetry.secrets ?? []),
    ];
}

function _damageTo(telemetry, byId, targetIds)
{
    let total = 0;

    for (const combatantLog of _allLogs(telemetry))
    {
        for (const ev of combatantLog.events)
        {
            if (ev.type === 'damage' && ev.byId === byId && targetIds.has(ev.targetId))
                total += (ev.damages ?? []).reduce((sum, instance) => sum + (instance.amount ?? 0), 0);
        }
    }

    return total;
}

function _mapLogs(telemetry, rewrite)
{
    const out = { ...telemetry };

    for (const bucket of LOG_BUCKETS)
    {
        if (Array.isArray(telemetry[bucket]))
            out[bucket] = telemetry[bucket].map(rewrite);
    }

    return out;
}

function _dropUndoneActions(telemetry)
{
    const undone = new Set(_allLogs(telemetry).flatMap(log => log.events)
        .filter(ev => ev.type === 'action-undo' && ev.tapeId)
        .map(ev => ev.tapeId));

    if (!undone.size)
        return telemetry;
    return _mapLogs(telemetry, log => ({
        ...log,
        events: log.events.filter(ev => !(ev.tapeId && undone.has(ev.tapeId))),
    }));
}

function _dropUndoneDamage(telemetry)
{
    const undone = matchUndoneDamage(_allLogs(telemetry).flatMap(log => log.events));
    if (!undone.size)
        return telemetry;

    const dropped = new Set(undone.values());
    return _mapLogs(telemetry, log => ({
        ...log,
        events: log.events
            .filter(ev => !dropped.has(ev))
            .map(ev =>
            {
                const damage = undone.get(ev);
                return damage
                    ? { ...ev, matched: true, undoneById: damage.byId ?? null, undonePilotTokenId: damage.pilotTokenId ?? null }
                    : ev;
            }),
    }));
}

function _creditDotTicks(telemetry)
{
    const logs = _allLogs(telemetry);
    const events = logs.flatMap(log => log.events).sort((lhs, rhs) => (lhs.seq ?? 0) - (rhs.seq ?? 0));

    if (!events.some(ev => ev.type === 'damage' && ev.dotTick))
        return telemetry;

    const seqGap = (lhs, rhs) => Math.abs((lhs.seq ?? 0) - (rhs.seq ?? 0));
    const claims = new Map();

    const addClaim = (key, claim) =>
    {
        if (!claims.has(key))
            claims.set(key, []);
        claims.get(key).push(claim);
    };

    for (const ev of events)
    {
        if (ev.type === 'dot-added' && ev.amount > 0)
        {
            addClaim(`${ev.targetId}|${ev.kind}|add`, {
                ev,
                left: ev.amount,
                byId: ev.byId && ev.byId !== ev.targetId ? ev.byId : null,
                pilotTokenId: ev.pilotTokenId ?? null,
            });
        }
        else if (ev.type === 'damage-undo' && ev.matched)
        {
            for (const kind of DOT_KINDS)
            {
                if (!(ev[`${kind}Removed`] > 0))
                    continue;
                addClaim(`${ev.targetId}|${kind}|remove`, {
                    ev,
                    left: ev[`${kind}Removed`],
                    byId: ev.undoneById && ev.undoneById !== ev.targetId ? ev.undoneById : null,
                    pilotTokenId: ev.undonePilotTokenId ?? null,
                });
            }
        }
    }

    const nearbyClaims = (key, ev, amount) => (claims.get(key) ?? [])
        .filter(claim => claim.left > 0 && claim.ev.round === ev.round && seqGap(claim.ev, ev) <= DOT_PAIR_WINDOW)
        .sort((lhs, rhs) => Number(rhs.left === amount) - Number(lhs.left === amount) || seqGap(lhs.ev, ev) - seqGap(rhs.ev, ev));

    const ledgers = new Map();
    const shareKey = (byId, pilotTokenId) => `${byId ?? ''}|${pilotTokenId ?? ''}`;
    const totalOf = ledger => [...ledger.values()].reduce((sum, share) => sum + share.amount, 0);

    const observe = (targetId, kind, value, ev) =>
    {
        const key = `${targetId}|${kind}`;
        if (!ledgers.has(key))
            ledgers.set(key, new Map());

        const ledger = ledgers.get(key);
        const total = totalOf(ledger);

        if (value <= 0)
        {
            ledger.clear();
            return;
        }

        if (value > total)
        {
            let left = value - total;

            for (const claim of nearbyClaims(`${key}|add`, ev, left))
            {
                const take = Math.min(left, claim.left);
                const id = shareKey(claim.byId, claim.pilotTokenId);

                if (!ledger.has(id))
                    ledger.set(id, { byId: claim.byId, pilotTokenId: claim.pilotTokenId, amount: 0 });
                ledger.get(id).amount += take;
                claim.left -= take;
                left -= take;
                if (left <= 0)
                    break;
            }

            if (left > 0)
            {
                const unknown = shareKey(null, null);
                if (!ledger.has(unknown))
                    ledger.set(unknown, { byId: null, pilotTokenId: null, amount: 0 });
                ledger.get(unknown).amount += left;
            }

            return;
        }

        let left = total - value;

        for (const claim of nearbyClaims(`${key}|remove`, ev, left))
        {
            const share = ledger.get(shareKey(claim.byId, claim.pilotTokenId));
            const take = Math.min(left, claim.left, share?.amount ?? 0);
            claim.left = 0;
            if (share)
                share.amount -= take;
            left -= take;
            if (left <= 0)
                break;
        }

        if (left > 0)
        {
            const factor = value / (value + left);
            for (const share of ledger.values())
                share.amount *= factor;
        }
    };

    const logIds = new Set(logs.map(log => log.tokenId));
    const extras = new Map();

    const credit = (ev) =>
    {
        const ledger = ledgers.get(`${ev.targetId}|${ev.dotTick}`);
        const tickAmount = (ev.damages ?? []).reduce((sum, damage) => sum + (damage.amount ?? 0), 0);
        const total = ledger ? totalOf(ledger) : 0;

        if (tickAmount <= 0 || total <= 0)
            return;

        const scale = tickAmount / Math.max(tickAmount, total);

        const portions = [...ledger.values()]
            .filter(share => share.amount > 0)
            .map(share => ({ share, exact: share.amount * scale, whole: Math.floor(share.amount * scale) }));

        let spare = Math.round(portions.reduce((sum, portion) => sum + portion.exact, 0))
            - portions.reduce((sum, portion) => sum + portion.whole, 0);

        for (const portion of [...portions].sort((lhs, rhs) => (rhs.exact - rhs.whole) - (lhs.exact - lhs.whole)))
        {
            if (spare <= 0)
                break;
            portion.whole++;
            spare--;
        }

        const credited = portions
            .filter(portion => portion.share.byId && portion.whole > 0)
            .sort((lhs, rhs) => lhs.whole - rhs.whole || lhs.exact - rhs.exact);

        credited.forEach((portion, rank) =>
        {
            const hostId = logIds.has(portion.share.byId) ? portion.share.byId : ev.targetId;
            if (!extras.has(hostId))
                extras.set(hostId, []);
            extras.get(hostId).push({
                type: 'damage',
                round: ev.round,
                turn: ev.turn ?? null,
                byId: portion.share.byId,
                targetId: ev.targetId,
                damages: [{ type: ev.dotTick, amount: portion.whole }],
                seq: (ev.seq ?? 0) + (rank + 1) / (credited.length + 1),
                dotCredit: true,
                ...(portion.share.pilotTokenId ? { pilotTokenId: portion.share.pilotTokenId } : {}),
            });
        });
    };

    for (const ev of events)
    {
        if (ev.type === 'stat-tick')
        {
            for (const kind of DOT_KINDS)
            {
                if (typeof ev[kind] === 'number')
                    observe(ev.tokenId, kind, ev[kind], ev);
            }
        }
        else if (ev.type === 'dot-change' && DOT_KINDS.includes(ev.kind))
            observe(ev.tokenId, ev.kind, ev.value ?? 0, ev);
        else if (ev.type === 'damage' && ev.dotTick && !ev.dotCredit)
            credit(ev);
    }

    if (!extras.size)
        return telemetry;
    return _mapLogs(telemetry, log => (extras.has(log.tokenId)
        ? { ...log, events: [...log.events, ...extras.get(log.tokenId)].sort((lhs, rhs) => (lhs.seq ?? 0) - (rhs.seq ?? 0)) }
        : log));
}

function _attackNameCounts(events, filter, nameOf)
{
    const counts = new Map();

    for (const ev of events)
    {
        if (!filter(ev))
            continue;

        const name = nameOf(ev) ?? '-';
        counts.set(name, (counts.get(name) ?? 0) + 1);
    }

    let top = null;
    let topCount = 0;

    for (const [name, count] of counts)
    {
        if (count > topCount)
        {
            top = name;
            topCount = count;
        }
    }

    return { top, counts };
}

function _actionCountsByNames(events, byId)
{
    const counts = new Map();

    for (const ev of events)
    {
        if (ev.type !== 'action' || ev.byId !== byId || !ev.activation)
            continue;
        counts.set(ev.name, (counts.get(ev.name) ?? 0) + 1);
    }

    return [...counts.entries()].map(([k, n]) => ({ k, n }));
}

function _haseAcc(events, byId)
{
    const attempts = { hull: 0, agi: 0, sys: 0, eng: 0 };
    const passes   = { hull: 0, agi: 0, sys: 0, eng: 0 };

    for (const ev of events)
    {
        if (ev.type !== 'action' || ev.byId !== byId || (ev.category !== 'save' && ev.category !== 'check'))
            continue;

        const key = ev.name;
        if (attempts[key] === undefined)
            continue;
        attempts[key]++;
        if (ev.success)
            passes[key]++;
    }

    const pct = statKey => attempts[statKey] > 0 ? Math.round(passes[statKey] / attempts[statKey] * 100) : null;
    const totalAttempts = attempts.hull + attempts.agi + attempts.sys + attempts.eng;
    const totalPasses = passes.hull + passes.agi + passes.sys + passes.eng;
    return {
        rates: { H: pct('hull'), A: pct('agi'), S: pct('sys'), E: pct('eng') },
        attempts,
        total: {
            attempts: totalAttempts,
            passes: totalPasses,
            rate: totalAttempts > 0 ? Math.round(totalPasses / totalAttempts * 100) : null,
        },
    };
}

function _accuracySplit(events, byId, haseAcc)
{
    let rangedShots = 0, rangedHits = 0;
    let meleeShots  = 0, meleeHits  = 0;
    let techShots   = 0, techHits   = 0;
    let crits = 0;

    for (const ev of events)
    {
        if (ev.type !== 'attack' || ev.byId !== byId)
            continue;

        const isTech = ev.category === 'tech';
        const isMelee = ev.attackType === 'Melee';

        for (const t of (ev.targets ?? []))
        {
            if (isTech)
            {
                techShots++;
                if (t.hit)
                    techHits++;
                if (t.crit)
                    crits++;
            }
            else if (isMelee)
            {
                meleeShots++;
                if (t.hit)
                    meleeHits++;
                if (t.crit)
                    crits++;
            }
            else
            {
                rangedShots++;
                if (t.hit)
                    rangedHits++;
                if (t.crit)
                    crits++;
            }
        }
    }

    const rangedAcc = rangedShots > 0 ? Math.round(rangedHits / rangedShots * 100) : null;
    const meleeAcc  = meleeShots  > 0 ? Math.round(meleeHits  / meleeShots  * 100) : null;
    const techAcc   = techShots   > 0 ? Math.round(techHits   / techShots   * 100) : null;
    // Average only over save kinds that were actually attempted.
    const haseAvg = haseAcc.total.rate;
    const totalShots = rangedShots + meleeShots + techShots;
    const totalHits  = rangedHits  + meleeHits  + techHits;
    const totalAcc = totalShots > 0 ? Math.round(totalHits / totalShots * 100) : null;
    return {
        ranged: rangedAcc,
        rangedShots,
        melee: meleeAcc,
        meleeShots,
        meleeHits,
        tech: techAcc,
        techShots,
        totalShots,
        totalHits,
        total: totalAcc,
        hase: haseAvg,
        crits,
    };
}

function _actionCounts(events, filter)
{
    const counts = new Map();

    for (const ev of events)
    {
        if (!filter(ev))
            continue;
        counts.set(ev.name, (counts.get(ev.name) ?? 0) + 1);
    }

    let top = null;
    let topCount = 0;

    for (const [name, count] of counts)
    {
        if (count > topCount)
        {
            top = name;
            topCount = count;
        }
    }

    return { top, counts };
}

// Ordered (round, turn) slots seen by any stat-tick. Empty for logs recorded before turn stamping.
function _buildTurnAxis(telemetry)
{
    const seen = new Map();
    const buckets = [telemetry.players, telemetry.hostiles, telemetry.friendlies, telemetry.neutrals, telemetry.secrets];

    for (const bucket of buckets)
    {
        for (const log of bucket ?? [])
        {
            for (const ev of log.events)
            {
                if (ev.type !== 'stat-tick' || ev.round == null || ev.round < 1 || ev.turn == null)
                    continue;
                seen.set(`${ev.round}:${ev.turn}`, { round: ev.round, turn: ev.turn });
            }
        }
    }

    return [...seen.values()].sort((lhs, rhs) => lhs.round - rhs.round || lhs.turn - rhs.turn);
}

// Index of the axis slot an event lands in; events without a turn stamp fall to their round's last slot.
function _turnSlot(turnAxis, round, turn)
{
    if (turn != null)
    {
        const exact = turnAxis.findIndex(slot => slot.round === round && slot.turn === turn);
        if (exact >= 0)
            return exact;
    }

    let last = -1;

    for (let idx = 0; idx < turnAxis.length; idx++)
    {
        if (turnAxis[idx].round === round)
            last = idx;
    }

    return last;
}

function _tickLineTurns(events, field, turnAxis, defaultValue)
{
    const map = new Map();

    for (const ev of events)
    {
        if (ev.type === 'stat-tick' && ev.turn != null)
            map.set(`${ev.round}:${ev.turn}`, ev[field]);
    }

    const out = [];
    let cur = defaultValue;

    for (const slot of turnAxis)
    {
        const key = `${slot.round}:${slot.turn}`;
        if (map.has(key))
            cur = map.get(key);
        out.push(cur);
    }

    return out;
}

function _perTurnSum(events, turnAxis, valueFor)
{
    const out = new Array(turnAxis.length).fill(0);

    for (const ev of events)
    {
        const value = valueFor(ev);
        if (!value)
            continue;

        const slot = _turnSlot(turnAxis, ev.round, ev.turn ?? null);
        if (slot >= 0)
            out[slot] += value;
    }

    return out;
}

function _tickLine(events, field, roundCount, defaultValue)
{
    const map = new Map();

    for (const ev of events)
    {
        if (ev.type === 'stat-tick')
            map.set(ev.round, ev[field]);
    }

    const out = [];
    let cur = defaultValue;

    for (let r = 1; r <= roundCount; r++)
    {
        if (map.has(r))
            cur = map.get(r);
        out.push(cur);
    }

    return out;
}

function _perRoundSum(events, roundCount, valueFor)
{
    const out = new Array(roundCount).fill(0);

    for (const ev of events)
    {
        if (ev.round == null || ev.round < 1 || ev.round > roundCount)
            continue;
        out[ev.round - 1] += valueFor(ev);
    }

    return out;
}


// counterpartyIds null = count all damage, no counterparty filter.
function _deriveNonSquad(log, idx, telemetry, side, counterpartyIds)
{
    const actor = _actor(log.actorId);
    const sys = /** @type {any} */ (actor?.system ?? {});
    const events = log.events;

    const actorItems = /** @type {any[]} */ ([...(actor?.items ?? [])]);
    const classItem = actorItems.find(i => i.type === 'npc_class');
    const cls = classItem?.name ?? sys.class?.name ?? 'GRUNT';

    const templateNames = actorItems
        .filter(i => i.type === 'npc_template')
        .map(i => String(i.name ?? '').toUpperCase());

    const tier = _asNum(sys.tier, 1);
    const size = _asNum(sys.size, 1);
    const actorType = actor?.type === 'mech' || actor?.type === 'pilot' ? actor.type : 'npc';
    let frameName = null;
    let ll = null;

    if (actorType === 'mech')
    {
        frameName = String(sys.loadout?.frame?.value?.name ?? sys.frame?.name ?? 'UNKNOWN FRAME').toUpperCase();
        ll = _asNum(sys.pilot?.value?.system?.level ?? sys.pilot?.level, 0);
    }
    else if (actorType === 'pilot')
    {
        frameName = 'PILOT';
        ll = _asNum(sys.level, 0);
    }

    const destroyedEv = liveDestroyed(events);
    const killed = !!destroyedEv;
    const leftEv = killed ? null : events.findLast(ev => ev.type === 'left') ?? null;

    const addToBucket = (bucket, type, amount) =>
    {
        if (type === 'heat' || type === 'infection')
            bucket.heat += amount;
        else
            bucket.physical += amount;
    };

    const matches = (id) => !counterpartyIds || counterpartyIds.has(id);
    const dealtBucket = { physical: 0, heat: 0 };
    const takenBucket = { physical: 0, heat: 0 };

    const allLogs = [
        ...telemetry.players,
        ...telemetry.hostiles,
        ...(telemetry.friendlies ?? []),
        ...(telemetry.neutrals ?? []),
        ...(telemetry.secrets ?? []),
    ];

    for (const combatantLog of allLogs)
    {
        for (const ev of combatantLog.events)
        {
            if (ev.type === 'damage')
            {
                if (ev.byId === log.tokenId && ev.targetId !== log.tokenId && matches(ev.targetId))
                {
                    for (const d of (ev.damages ?? []))
                        addToBucket(dealtBucket, d.type, d.amount ?? 0);
                }

                if (ev.targetId === log.tokenId && matches(ev.byId) && !(ev.dotCredit && matches(log.tokenId)))
                {
                    for (const d of (ev.damages ?? []))
                        addToBucket(takenBucket, d.type, d.amount ?? 0);
                }
            }
        }
    }

    const dmgDealt = dealtBucket.physical + dealtBucket.heat;
    const dmgTaken = takenBucket.physical + takenBucket.heat;

    return {
        id: _slug(actor?.name ?? log.actorId) + '-' + side + '-' + idx,
        tokenId: log.tokenId,
        actorId: log.actorId,
        side,
        team: _teamOf(_tokenDocOf(log.tokenId) ?? actor),
        name: String(log.name ?? actor?.name ?? side.toUpperCase()).toUpperCase(),
        cls:  String(cls).toUpperCase(),
        img:  actor?.img ?? FALLBACK_IMG,
        tier,
        size,
        templates: templateNames,
        actorType,
        frameName,
        ll,
        scanned: true,
        killed,
        left: !!leftEv,
        leftRound: leftEv?.round ?? null,
        round: destroyedEv?.round ?? null,
        turnDied: destroyedEv?.turn ?? null,
        diedSeq: destroyedEv?.seq ?? null,
        deathCause: destroyedEv?.cause ?? null,
        dmgDealt,
        dmgTaken,
        physicalDmgDealt: dealtBucket.physical,
        heatDmgDealt:     dealtBucket.heat,
        physicalDmgTaken: takenBucket.physical,
        heatDmgTaken:     takenBucket.heat,
        pilotSide: actorType === 'mech' ? _derivePilotSide(log, telemetry, sys.pilot?.value) : null,
        // Filled in by attribution pass (hostiles only).
        killedBy: null,
        assistedBy: [],
    };
}


function _attributeKill(victim, telemetry)
{
    if (!victim.killed || victim.round == null)
        return { killerId: null, killerTeam: null, assistIds: [], killerIsPilot: false, pilotAssistIds: [] };
    return attributeKill(telemetry, victim.tokenId, victim.round, victim.deathCause);
}


function _buildMission(telemetry, outcome, players, hostiles)
{
    const end = new Date(telemetry.endTime);
    const date = end.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase();
    const missionDate = `2050.${String(end.getMonth() + 1).padStart(2, '0')}.${String(end.getDate()).padStart(2, '0')}`;
    const totalMin = Math.max(0, Math.round((telemetry.endTime - telemetry.startTime) / 60000));
    const realtime = `${Math.floor(totalMin / 60)}h ${String(totalMin % 60).padStart(2, '0')}m`;
    const operational = players.filter(p => !p.destroyed).length;
    return {
        date,
        missionDate,
        realtime,
        combatants: players.length + hostiles.length,
        outcome,
        rounds: telemetry.roundCount,
        squadStatus: `${operational} / ${players.length} OPERATIONAL`,
    };
}

/**
 * Award pass: each award goes to the highest-stat player clearing the minimum; MVP = GM pick, else most-decorated player, else none.
 * @returns {{ awards: any[], mvpId: string|null }}
 */
function _buildAwards(players, mvpId)
{
    const awards = [];
    const pointsByHolder = new Map();

    const addPoints = (playerId, points) =>
    {
        if (points > 0)
            pointsByHolder.set(playerId, (pointsByHolder.get(playerId) ?? 0) + points);
    };

    for (const award of AWARDS)
    {
        const ranked = players
            .map(player => ({ player, value: award.stat(player) }))
            .filter(entry => entry.value >= award.minValue)
            .sort((lhs, rhs) => rhs.value - lhs.value);

        if (!ranked.length)
            continue;

        const [top, runnerUp] = ranked;
        awards.push({
            key: award.key,
            holder: top.player.id,
            label: localize(award.label),
            icon: award.icon,
            stat: award.format(top.value, top.player),
            sub: localize(award.description),
        });

        const weight = award.weight ?? 1;
        addPoints(top.player.id, weight);

        if (award.secondDescription)
        {
            if (!runnerUp)
                continue;
            awards.push({
                key: award.key,
                holder: runnerUp.player.id,
                label: localize(award.label),
                icon: award.icon,
                stat: award.format(runnerUp.value, runnerUp.player),
                sub: localize(award.secondDescription),
                second: true,
            });
            addPoints(runnerUp.player.id, weight / 2);
            continue;
        }

        // Runners-up that cleared the bar still count toward MVP, one point below the holder.
        for (const entry of ranked.slice(1))
            addPoints(entry.player.id, weight - 1);
    }

    for (const p of players)
        p.awardPoints = pointsByHolder.get(p.id) ?? 0;

    // MVP: GM pick, else highest weight sum, tie-break damage dealt, else none.
    let finalMvpId = null;

    if (mvpId && players.some(player => player.id === mvpId))
        finalMvpId = mvpId;
    else
    {
        let best = null;

        for (const player of players)
        {
            const points = pointsByHolder.get(player.id) ?? 0;
            if (points <= 0)
                continue;
            if (!best || points > best.points || (points === best.points && (player.dmgDealt ?? 0) > (best.player.dmgDealt ?? 0)))
                best = { player, points };
        }

        finalMvpId = best?.player.id ?? null;
    }

    if (finalMvpId)
    {
        const mvp = players.find(player => player.id === finalMvpId);

        if (mvp)
        {
            const points = pointsByHolder.get(mvp.id) ?? 0;
            awards.unshift({
                key: 'MVP',
                holder: mvp.id,
                label: 'MVP',
                icon: 'fa-star',
                stat: points > 0 ? `${points} PTS` : '',
                sub: 'Recognized as the squad standout this engagement',
            });
        }
    }

    // KIA is not a competitive award; every destroyed pilot gets one.
    for (const p of players)
    {
        if (!p.destroyed)
            continue;
        awards.unshift({
            key: 'KIA',
            holder: p.id,
            label: 'KIA',
            icon: 'fa-coffin-cross',
            stat: 'MECH LOST',
            sub: 'Mech destroyed in the line of duty',
        });
    }

    return { awards, mvpId: finalMvpId };
}


function _actor(actorId)
{
    return actorId ? game.actors?.get(actorId) : null;
}

function _tokenDocOf(tokenId)
{
    return tokenId ? game.scenes?.find(scene => scene.tokens.has(tokenId))?.tokens.get(tokenId) ?? null : null;
}

function _teamOf(doc)
{
    const teamId = tfGetTeam(doc);
    const teams = tfGetTeams();
    const order = teamId ? teams.findIndex(team => team.id === teamId) : -1;
    return order < 0 ? null : { id: teamId, name: teams[order].name ?? '', color: teams[order].color || null, order };
}

function _teamBuckets(telemetry)
{
    const players = telemetry.players ?? [];
    const isMech = log => _actor(log.actorId)?.type === 'mech';

    const holder = players.find(log => isMech(log) && isPlayerOwned(_actor(log.actorId)))
        ?? players.find(isMech)
        ?? (telemetry.friendlies ?? []).find(isMech)
        ?? players[0];

    const holderDoc = holder ? _tokenDocOf(holder.tokenId) ?? _actor(holder.actorId) : null;
    const { HOSTILE, SECRET, FRIENDLY, NEUTRAL } = CONST.TOKEN_DISPOSITIONS;
    const bucketOf = { [HOSTILE]: 'hostiles', [SECRET]: 'secrets', [FRIENDLY]: 'friendlies', [NEUTRAL]: 'neutrals' };
    const buckets = { hostiles: [], friendlies: [], neutrals: [], secrets: [] };
    const teamBucket = new Map();

    for (const recordedBucket of Object.keys(buckets))
    {
        for (const log of telemetry[recordedBucket] ?? [])
        {
            const doc = _tokenDocOf(log.tokenId) ?? _actor(log.actorId);
            const team = _teamOf(doc);

            if (!team)
            {
                buckets[recordedBucket].push(log);
                continue;
            }

            if (!teamBucket.has(team.id))
                teamBucket.set(team.id, (holderDoc ? bucketOf[getRelativeDisposition(holderDoc, doc)] : null) ?? recordedBucket);

            const bucket = teamBucket.get(team.id);
            const side = bucket === 'hostiles' || bucket === 'secrets' ? 'enemy' : 'player';
            buckets[bucket].push(log.side === side ? log : { ...log, side });
        }
    }

    return { ...telemetry, ...buckets };
}

function _asNum(v, fallback)
{
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
}

function _slug(str)
{
    return String(str ?? '').toLowerCase().replaceAll(/[^a-z0-9]+/g, '-').replaceAll(/(^-|-$)/g, '') || 'unknown';
}

function _gearLost(events = [])
{
    const weapons = [];
    const systems = [];
    const cascading = [];

    for (const ev of events)
    {
        if (ev.type !== 'gear-lost')
            continue;

        const name = String(ev.name ?? '').toUpperCase();

        if (ev.state === 'cascading')
        {
            if (!cascading.includes(name))
                cascading.push(name);
            continue;
        }

        if (ev.kind === 'weapon' && !weapons.includes(name))
            weapons.push(name);
        if (ev.kind === 'system' && !systems.includes(name))
            systems.push(name);
    }

    return { weapons, systems, cascading };
}
