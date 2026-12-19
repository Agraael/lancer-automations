/* global game, Hooks, libWrapper, foundry, canvas, PIXI, CONST */

import { elevationForPreview, getDragElevationOffset } from './elevation.js';
import { getModuleSetting } from '../tools/settings-utils.js';
import { localizeFormat } from '../tools/string-utils.js';
import { getMovementBonuses } from '../bonuses/genericBonuses.js';
import { isForceFreeMovement, getCurrentMovementType, elevationModeFor, climberFlipFor, setClimberBase, setStraightLineBase } from './keybindings.js';
import { freeTwinOf, parseAction, isRealStop } from './movement-actions.js';
import { applyStraightLines } from './straight-line.js';
import { walkJumpAir } from './jump-rules.js';

import { MODULE_ID } from '../tools/constants.js';
const GAA_ID = 'grid-aware-auras';

let _debugGfx = null;

function debugOn()
{
    return !!getModuleSetting('debugMovement');
}

function debugReset()
{
    if (debugOn())
    {
        if (!_debugGfx)
        {
            _debugGfx = new PIXI.Container();
            _debugGfx.eventMode = 'none';
            canvas.tokens?.addChild(_debugGfx);
        }

        _debugGfx.removeChildren().forEach(child => child.destroy({ children: true }));
    }
    else if (_debugGfx)
        _debugGfx.removeChildren().forEach(child => child.destroy({ children: true }));
}

function debugMark(cellOffset, cellCenter, penalty, tokenElev, climbCells)
{
    if (!debugOn() || !_debugGfx)
        return;

    const circle = new PIXI.Graphics();
    const color = penalty > 0 ? 0x00ff00 : (climbCells > 0 ? 0xff8800 : 0xffff00);
    circle.lineStyle(2, color, 1).drawCircle(cellCenter.x, cellCenter.y, 14);
    circle.beginFill(color, 0.2).drawCircle(cellCenter.x, cellCenter.y, 14).endFill();
    _debugGfx.addChild(circle);

    const label = new PIXI.Text(`${cellOffset.i},${cellOffset.j}\ne=${tokenElev} p=${penalty}\n+${climbCells}`,
        new PIXI.TextStyle({ fontSize: 11, fill: 0xffffff, stroke: 0x000000, strokeThickness: 3, align: 'center' }));

    label.anchor.set(0.5, 0.5);
    label.position.set(cellCenter.x, cellCenter.y);
    _debugGfx.addChild(label);
}

function debugFootprint(cellOffset, cellCenter, isNew = false)
{
    if (!debugOn() || !_debugGfx)
        return;

    const color = isNew ? 0xffaa00 : 0x00bbff;
    const circle = new PIXI.Graphics();
    circle.lineStyle(isNew ? 2 : 1, color, isNew ? 1 : 0.7).drawCircle(cellCenter.x, cellCenter.y, 10);
    _debugGfx.addChild(circle);

    const label = new PIXI.Text(`${cellOffset.i},${cellOffset.j}${isNew ? '*' : ''}`,
        new PIXI.TextStyle({ fontSize: 9, fill: isNew ? 0xffcc66 : 0x88ddff, stroke: 0x000000, strokeThickness: 2 }));

    label.anchor.set(0.5, 0.5);
    label.position.set(cellCenter.x, cellCenter.y);
    _debugGfx.addChild(label);
}

const FLYING_STATUSES = ['flying', 'hover'];
const CLIMB_IMMUNE_STATUSES = ['climber'];
const TERRAIN_IMMUNE_STATUSES = ['terrain_immunity', 'surefoot'];
const PHASING_STATUSES = ['phasing'];
const STRAIGHT_LINE_STATUSES = ['straight_line'];

function hasAny(actor, ids)
{
    const statuses = actor?.statuses;
    if (!statuses)
        return false;
    return ids.some(id => statuses.has(id));
}

function hasMovementBonus(actor, ids)
{
    try
    {
        return getMovementBonuses(actor).some(bonus => ids.includes(bonus.subtype));
    }
    catch
    {
        return false;
    }
}

function hasMovementTrait(actor, ids)
{
    return hasAny(actor, ids) || hasMovementBonus(actor, ids);
}

export function isFlying(tokenDoc)
{
    return hasAny(tokenDoc?.actor, FLYING_STATUSES);
}

function baseClimbingImmune(tokenDoc)
{
    const actor = tokenDoc?.actor;
    return hasMovementTrait(actor, CLIMB_IMMUNE_STATUSES);
}

export function isClimbingImmune(tokenDoc)
{
    return baseClimbingImmune(tokenDoc) !== climberFlipFor(tokenDoc);
}

Hooks.once('init', () =>
{
    setClimberBase(baseClimbingImmune);
    setStraightLineBase(tokenDoc => hasMovementTrait(tokenDoc?.actor, STRAIGHT_LINE_STATUSES));
});

export function tokenHasMovementTrait(token, trait)
{
    return hasMovementTrait(token?.actor, [trait]);
}

export function isTerrainImmune(tokenDoc)
{
    const actor = tokenDoc?.actor;
    return hasMovementTrait(actor, TERRAIN_IMMUNE_STATUSES);
}

export function isPhasing(tokenDoc)
{
    const actor = tokenDoc?.actor;
    return hasMovementTrait(actor, PHASING_STATUSES);
}

import { thtApi, canPassObstructions, restingSurface, footprintSurface } from './movement-utils.js';
import { groundBandsAtCell, difficultTokenAtCell } from './ground.js';
import { laTokenGameplayHeight } from '../tools/token-height.js';

// getShapesAtPoint is a polygon point-test and was the flood's dominant cost (~6x/cell). Memoize
// per cell, invalidated whenever terrain could change (scene flag write / scene switch).
let _cellShapesCache = new Map();

function invalidateCellShapes()
{
    _cellShapesCache = new Map();
}

Hooks.on('canvasReady', invalidateCellShapes);
Hooks.on('updateScene', invalidateCellShapes);

function shapesAtCell(tht, cellOffset)
{
    const key = `${cellOffset.i},${cellOffset.j}`;
    const cached = _cellShapesCache.get(key);

    if (cached)
        return cached;

    const cellCenter = canvas.grid.getCenterPoint(cellOffset);
    let shapes = tht.getShapesAtPoint?.(cellCenter.x, cellCenter.y) ?? [];

    if (!shapes.length)
        shapes = tht.getCell?.(cellOffset.j, cellOffset.i) ?? [];
    _cellShapesCache.set(key, shapes);
    return shapes;
}

function gaaApi()
{
    if (!game.modules.get(GAA_ID)?.active)
        return null;
    return game.modules.get(GAA_ID)?.api ?? null;
}

// GAA rescans every aura per query and consecutive drag routes revisit the same cells, so
// penalties are memoized until an aura input can change (same hooks GAA itself listens to).
let _gaaPenaltyCache = new Map();

function invalidateGaaPenalties()
{
    _gaaPenaltyCache = new Map();
}

for (const hook of ['canvasReady', 'createToken', 'updateToken', 'deleteToken', 'updateActor', 'createItem', 'updateItem', 'deleteItem', 'createCombat', 'deleteCombat'])
    Hooks.on(hook, invalidateGaaPenalties);

/** MAX GAA movementPenalty across the given grid cell centers, excluding auras owned by tokenDoc. */
function gaaPenaltyAtCells(tokenDoc, offsets)
{
    const api = gaaApi();
    if (!api?.getMovementPenaltyAt || !offsets?.length)
        return 0;

    let maxPenalty = 0;

    for (const cellOffset of offsets)
    {
        const key = `${tokenDoc?.id}|${cellOffset.i},${cellOffset.j}`;
        let penalty = _gaaPenaltyCache.get(key);

        if (penalty === undefined)
        {
            const cellCenter = canvas.grid.getCenterPoint(cellOffset);
            penalty = Number(api.getMovementPenaltyAt(cellCenter.x, cellCenter.y, { excludeToken: tokenDoc })) || 0;
            _gaaPenaltyCache.set(key, penalty);
        }

        if (penalty > maxPenalty)
            maxPenalty = penalty;
    }

    return maxPenalty;
}

function difficultTokenPenaltyAtCells(tokenDoc, offsets)
{
    return offsets?.some(cellOffset => difficultTokenAtCell(cellOffset.j, cellOffset.i, tokenDoc?.id)) ? 1 : 0;
}

// Region difficulty N -> LA additive penalty (N - 1). Warns once on non-integer difficulties.
let _warnedNonIntegerRegionDifficulty = false;

function _warnNonIntegerRegionDifficulty(value, regionName)
{
    if (_warnedNonIntegerRegionDifficulty)
        return;
    _warnedNonIntegerRegionDifficulty = true;

    try
    {
        ui.notifications?.warn(
            localizeFormat('LA.notify.regionNonIntegerDifficulty', { region: regionName ?? '?', value }),
            { permanent: false }
        );
    }
    catch
    { /* notifications unavailable */ }
}

function regionPenaltyAtCells(tokenDoc, offsets, tokenElevSceneUnits, forcedActionKey = null)
{
    const regions = canvas?.scene?.regions;
    if (!regions?.size || !offsets?.length)
        return 0;

    const actionKey = forcedActionKey ?? (getCurrentMovementType() === 'fly' ? "fly" : "walk");
    const segment = { action: actionKey };
    let maxPenalty = 0;

    for (const cellOffset of offsets)
    {
        const cellCenter = canvas.grid.getCenterPoint(cellOffset);
        const point = { x: cellCenter.x, y: cellCenter.y, elevation: tokenElevSceneUnits };

        for (const regionDoc of regions)
        {
            if (!regionDoc.testPoint?.(point))
                continue;

            for (const behavior of regionDoc.behaviors)
            {
                if (behavior.disabled)
                    continue;

                let effects = [];
                // _getTerrainEffects is wrapped to return [], so read difficulties[action] directly.
                // Other behavior types still go through _getTerrainEffects.
                const behaviorSystem = behavior.system;

                if (behaviorSystem?.constructor?.name === 'ModifyMovementCostRegionBehaviorType')
                {
                    const difficulty = behaviorSystem.difficulties?.[actionKey];
                    if (difficulty != null && difficulty !== 1)
                        effects = [{ difficulty }];
                }
                else
                {
                    try
                    {
                        effects = behaviorSystem?._getTerrainEffects?.(tokenDoc, segment) ?? [];
                    }
                    catch
                    { /* behavior type without terrain effects */ }
                }

                for (const effect of effects)
                {
                    const difficulty = Number(effect?.difficulty);
                    if (!Number.isFinite(difficulty) || difficulty <= 1)
                        continue;
                    if (!Number.isInteger(difficulty))
                        _warnNonIntegerRegionDifficulty(difficulty, regionDoc.name);

                    const laPenalty = difficulty - 1;
                    if (laPenalty > maxPenalty)
                        maxPenalty = laPenalty;
                }
            }
        }
    }

    return maxPenalty;
}

// templatemacro Difficult Terrain: flags.templatemacro.{movementPenalty,flatMovementPenalty}.
// Only flat penalties; multiplicative skipped.
function templatePenaltyAtCells(offsets, tokenElev = 0)
{
    try
    {
        if (!offsets?.length)
            return 0;

        const templates = canvas?.templates?.placeables;
        if (!Array.isArray(templates) || !templates.length)
            return 0;

        const tmApi = game.modules.get('templatemacro')?.api;
        const candidates = [];

        for (const template of templates)
        {
            try
            {
                const templateDoc = template?.document;
                if (!templateDoc)
                    continue;

                const tmacFlags = templateDoc.flags?.templatemacro ?? {};
                const penalty = Number(tmacFlags.movementPenalty) || 0;

                if (penalty <= 0)
                    continue;

                const isFlat = tmacFlags.flatMovementPenalty ?? true;
                if (!isFlat)
                    continue;
                if (!template.shape || typeof template.shape.contains !== 'function')
                    continue;

                if (tmacFlags.elevationGated)
                {
                    const base = templateDoc.elevation ?? 0;
                    const manual = !!tmacFlags.elevationRangeManual;
                    const range = Math.floor(Number(manual ? (tmacFlags.elevationRange ?? 0) : (templateDoc.distance ?? 0)) || 0);

                    if (tokenElev < base || tokenElev > base + range)
                        continue;
                }

                // Use the cells Foundry actually highlights, not the raw shape. null = gridless -> shape test.
                const occupiedCells = tmApi?.getTemplateOccupiedOffsets?.(templateDoc) ?? null;
                candidates.push({ template, penalty, occupiedCells });
            }
            catch
            { /* */ }
        }

        if (!candidates.length)
            return 0;

        let maxPenalty = 0;

        for (const cellOffset of offsets)
        {
            for (const { template, penalty, occupiedCells } of candidates)
            {
                try
                {
                    let inside;

                    if (occupiedCells)
                        inside = occupiedCells.has(`${cellOffset.i},${cellOffset.j}`);
                    else
                    {
                        const cellCenter = canvas.grid.getCenterPoint(cellOffset);
                        inside = template.shape.contains(cellCenter.x - template.x, cellCenter.y - template.y);
                    }

                    if (inside && penalty > maxPenalty)
                        maxPenalty = penalty;
                }
                catch
                { /* */ }
            }
        }

        return maxPenalty;
    }
    catch
    {
        return 0;
    }
}

export function getTerrainTypeMap()
{
    const tht = thtApi();
    if (!tht)
        return null;

    const types = tht.getTerrainTypes?.() ?? [];
    return new Map(types.map(terrainType => [terrainType.id, terrainType]));
}

/** Token's Lancer speed in grid units. */
function lancerSpeed(tokenDoc)
{
    const speed = Number(tokenDoc?.actor?.system?.speed) || 0;
    return speed;
}

/** Vertical-jump allowance in grid units (SIZE, min 1). */
export function jumpSize(tokenDoc)
{
    return Math.max(1, Number(tokenDoc?.actor?.system?.size) || 1);
}

export function jumpReach(tokenDoc)
{
    return Math.ceil(lancerSpeed(tokenDoc) / 2);
}

// Rise is capped at SIZE on a 1-cell hop, zero beyond.
function isLegalJump(tokenDoc, horizontalCells, ascentUnits, dropUnits = 0)
{
    const size = jumpSize(tokenDoc);

    if (dropUnits > size + 1e-9)
        return false;
    return horizontalCells <= 1 ? ascentUnits <= size + 1e-9 : ascentUnits <= 1e-9;
}

function flaggedSpan(shapes, typeById, flagKey, modes, low, high)
{
    const spans = (shapes ?? [])
        .filter(shape => modes.includes(typeById?.get(shape.terrainTypeId)?.[flagKey]))
        .map(shape =>
        {
            if (!typeById.get(shape.terrainTypeId).usesHeight)
                return [-Infinity, Infinity];

            const bottom = shape.elevation ?? 0;
            return [bottom, bottom + (shape.height ?? 0)];
        })
        .sort((left, right) => left[0] - right[0]);

    let covered = 0;
    let reach = low;

    for (const [bottom, top] of spans)
    {
        const start = Math.max(bottom, reach);
        const end = Math.min(top, high);

        if (end > start)
        {
            covered += end - start;
            reach = end;
        }
    }

    return covered;
}

function heightChangeBill(from, to, shapes, typeById, { flying, climbImmune, freeMode, sceneDistance, ignoreElevation = false, across = false })
{
    const rise = to - from;
    const rawClimb = Math.abs(rise);
    const flagKey = rise < 0 ? 'noDescentCost' : 'noClimbingCost';
    const low = Math.min(from, to);
    const high = Math.max(from, to);
    const freeVertical = rawClimb > 0 ? flaggedSpan(shapes, typeById, flagKey, ['climbingVertical'], low, high) : 0;
    const freeClimbing = rawClimb > 0 ? flaggedSpan(shapes, typeById, flagKey, ['climbing', 'climbingVertical'], low, high) : 0;
    const noMalus = flying || climbImmune || freeMode || ignoreElevation;
    const diagonalCells = across && Math.ceil(rawClimb - 0.5) > 0 ? 1 : 0;

    const bill = (verticalFree, climbingFree) =>
    {
        const verticalCells = Math.max(0, Math.ceil(rawClimb - verticalFree - 0.5));
        const climbingCells = Math.max(0, Math.ceil(rawClimb - climbingFree - 0.5));
        return {
            verticalCells,
            climbCost: flying ? 0 : Math.max(0, verticalCells - diagonalCells) * sceneDistance,
            climbMalus: noMalus ? 0 : climbingCells * sceneDistance,
        };
    };

    const { verticalCells: climbCellsBilled, climbCost, climbMalus } = bill(freeVertical, freeClimbing);
    const plain = freeClimbing > 0 ? bill(0, 0) : null;
    const savedCost = plain ? plain.climbCost + plain.climbMalus - climbCost - climbMalus : 0;

    return { rawClimb, climbCellsBilled, climbCost, climbMalus, noClimbStep: freeClimbing > 0, savedCost, diagonal: diagonalCells * sceneDistance };
}

function inPlaceClimbBill(tokenDoc, from, to, shapes, typeById, { jumping, flying, climbImmune, freeMode, sceneDistance, ignoreElevation = false })
{
    if (jumping && isLegalJump(tokenDoc, 0, Math.max(0, to - from), Math.max(0, from - to)))
        return { climbCost: 0, climbMalus: 0 };

    if (flying)
    {
        const rawClimb = Math.abs(to - from);
        return { climbCost: rawClimb > lancerSpeed(tokenDoc) ? rawClimb * sceneDistance : 0, climbMalus: 0 };
    }

    const { climbCost, climbMalus } = heightChangeBill(from, to, shapes, typeById, { flying, climbImmune, freeMode, sceneDistance, ignoreElevation });
    return { climbCost, climbMalus };
}

/**
 * Surface the token rests on across a sampled footprint, grid units. Null when nothing was sampled (no THT).
 * @param {{cellShapes: object[][], cellBands: any[][]}} fpResult from footprintShapesAt
 * @param {Map} typeById
 * @param {number} zHeight token height, grid units
 * @param {number} height current elevation, grid units
 * @param {'ground'|'hold'} mode
 * @param {boolean} standing walker may step over sub-SIZE obstructions
 * @param {number} moverSize
 * @returns {{surface: number, brushed: boolean, landingSurface: number}|null}
 */
export function footprintRestingSurface(fpResult, typeById, zHeight, height, mode, standing, moverSize)
{
    if (!fpResult.cellShapes.length)
        return null;

    const cellSurfaces = fpResult.cellBands.map(bands => restingSurface(bands, zHeight, height, mode));
    return footprintSurface(cellSurfaces, moverSize, standing && mode === 'ground');
}

export function tokenCenterAtCell(tokenDoc, pathOffset)
{
    const center = canvas.grid.getCenterPoint(pathOffset);
    if (!canvas.grid.isSquare)
        return center;

    const halfCell = canvas.grid.size / 2;

    return {
        x: center.x - ((tokenDoc.width ?? 1) % 2 === 0 ? halfCell : 0),
        y: center.y - ((tokenDoc.height ?? 1) % 2 === 0 ? halfCell : 0)
    };
}

/**
 * Sample the token's full footprint when its center sits on the given path cell.
 * Returns the unique set of THT shapes across all occupied hexes, plus the shapes per cell.
 */
export function footprintShapesAt(tokenDoc, pathOffset, typeById, { flyerBodies = false } = {})
{
    const tht = thtApi();
    const center = tokenCenterAtCell(tokenDoc, pathOffset);
    const gridSize = canvas.grid.size;
    const tokenWidthCells = tokenDoc.width ?? 1;
    const tokenHeightCells = tokenDoc.height ?? 1;

    const topLeftPos = {
        x: center.x - tokenWidthCells * gridSize / 2,
        y: center.y - tokenHeightCells * gridSize / 2,
        width: tokenWidthCells,
        height: tokenHeightCells
    };

    let footprint = [];

    try
    {
        footprint = tokenDoc.getOccupiedGridSpaceOffsets?.(topLeftPos) ?? [];
    }
    catch
    { /* ignore */ }

    if (!footprint.length)
        footprint = [pathOffset];

    if (!tht || !typeById)
        return { shapes: [], footprint, cellShapes: [], cellBands: [] };

    const dedup = new Map();
    const cellShapes = [];
    const cellBands = [];
    const groundOptions = { excludeTokenId: tokenDoc.id ?? null, bodiesFor: flyerBodies && !isPhasing(tokenDoc) ? tokenDoc : null };

    for (const cellOffset of footprint)
    {
        const shapes = shapesAtCell(tht, cellOffset);
        cellShapes.push(shapes);
        cellBands.push(groundBandsAtCell(shapes, typeById, cellOffset.j, cellOffset.i, groundOptions));
        for (const shape of shapes)
            dedup.set(`${shape.terrainTypeId}|${shape.elevation}|${shape.height}`, shape);
    }

    return { shapes: [...dedup.values()], footprint, cellShapes, cellBands };
}

/** Collect deduplicated THT shapes across a set of grid offsets. */
function collectShapes(offsets, typeById)
{
    const tht = thtApi();
    if (!tht || !typeById || !offsets?.length)
        return [];

    const dedup = new Map();

    for (const cellOffset of offsets)
    {
        for (const shape of shapesAtCell(tht, cellOffset))
            dedup.set(`${shape.terrainTypeId}|${shape.elevation}|${shape.height}`, shape);
    }

    return [...dedup.values()];
}

/** Applicability-checked MAX penalty across an already-collected shape set. */
function penaltyFromShapes(shapes, typeById, tokenElevGrid)
{
    if (!shapes.length)
        return 0;

    let solidMaxTop = 0;

    for (const shape of shapes)
    {
        const terrainType = typeById.get(shape.terrainTypeId);

        if (terrainType?.usesHeight && terrainType?.isSolid)
        {
            const top = (shape.elevation ?? 0) + (shape.height ?? 0);
            if (top > solidMaxTop)
                solidMaxTop = top;
        }
    }

    let maxPenalty = 0;

    for (const shape of shapes)
    {
        const terrainType = typeById.get(shape.terrainTypeId);
        const penalty = Number(terrainType?.movementPenalty) || 0;

        if (penalty <= 0)
            continue;

        let applies;

        if (terrainType?.usesHeight)
        {
            const top = (shape.elevation ?? 0) + (shape.height ?? 0);
            applies = tokenElevGrid >= (shape.elevation ?? 0) && tokenElevGrid < top;
        }
        else
        {
            const zoneTop = solidMaxTop > 0 ? solidMaxTop : 1;
            applies = tokenElevGrid >= 0 && tokenElevGrid < zoneTop;
        }

        if (applies && penalty > maxPenalty)
            maxPenalty = penalty;
    }

    return maxPenalty;
}

function gridlessPenaltyTemplates()
{
    const templates = canvas?.templates?.placeables;
    if (!Array.isArray(templates))
        return [];
    return templates.filter(template =>
    {
        const tmacFlags = template?.document?.flags?.templatemacro ?? {};
        return Number(tmacFlags.movementPenalty) > 0 && typeof template?.shape?.contains === 'function';
    });
}

// Per zone: boundary-crossing points (⚠ markers) and the distance the line runs inside it.
function gridlessPenaltyZones(segStart, segEnd, templates, gridSize, sceneDistance)
{
    const segLengthPx = Math.hypot(segEnd.x - segStart.x, segEnd.y - segStart.y);
    const steps = Math.max(2, Math.ceil(segLengthPx / 8));
    const stepSceneUnits = (segLengthPx / steps / gridSize) * sceneDistance;

    const isInsideTemplateAt = (template, t) =>
    {
        try
        {
            return !!template.shape.contains(segStart.x + (segEnd.x - segStart.x) * t - template.x, segStart.y + (segEnd.y - segStart.y) * t - template.y);
        }
        catch
        {
            return false;
        }
    };

    const zones = [];

    for (const template of templates)
    {
        const penalty = Number(template.document?.flags?.templatemacro?.movementPenalty) || 0;
        const crossings = [];
        let horizontalInside = 0;
        let wasInsidePrev = isInsideTemplateAt(template, 0);

        for (let s = 1; s <= steps; s++)
        {
            const t = s / steps;
            const inside = isInsideTemplateAt(template, t);

            if (inside)
                horizontalInside += stepSceneUnits;

            if (inside !== wasInsidePrev)
            {
                const tMid = (t + (s - 1) / steps) / 2;
                crossings.push({ x: segStart.x + (segEnd.x - segStart.x) * tMid, y: segStart.y + (segEnd.y - segStart.y) * tMid });
                wasInsidePrev = inside;
            }
        }

        zones.push({ template, penalty, crossings, horizontalInside, anyInside: horizontalInside > 0 });
    }

    return zones;
}

// Points where elevation steps along the line, for the on-segment ↑/↓ markers.
function gridlessElevationCrossings(fromWp, toWp, tokenDoc, gridSize)
{
    const tokenWidthCells = fromWp.width ?? tokenDoc.width ?? 1;
    const tokenHeightCells = fromWp.height ?? tokenDoc.height ?? 1;
    const deltaX = toWp.x - fromWp.x, deltaY = toWp.y - fromWp.y;
    const steps = Math.min(60, Math.max(2, Math.ceil(Math.hypot(deltaX, deltaY) / Math.max(8, gridSize / 3))));
    const elevAt = t => elevationForPreview(tokenDoc, { x: fromWp.x + deltaX * t, y: fromWp.y + deltaY * t, width: tokenWidthCells, height: tokenHeightCells });
    const markers = [];
    let prevElev = elevAt(0);

    for (let s = 1; s <= steps; s++)
    {
        const t = s / steps;
        const elev = elevAt(t);
        const elevStep = Math.round(elev - prevElev);

        if (elevStep !== 0)
        {
            const tMid = (t + (s - 1) / steps) / 2;
            markers.push({ x: fromWp.x + deltaX * tMid + tokenWidthCells * gridSize / 2, y: fromWp.y + deltaY * tMid + tokenHeightCells * gridSize / 2, delta: elevStep });
        }

        prevElev = elev;
    }

    return markers;
}

// Points along the segment with linear cost, for the per-step gradient renderer.
function gridlessLineCentroids(fromCenter, toCenter, segCost)
{
    const steps = Math.max(2, Math.min(60, Math.ceil(Math.hypot(toCenter.x - fromCenter.x, toCenter.y - fromCenter.y) / 16)));
    const points = [];

    for (let s = 0; s <= steps; s++)
    {
        const t = s / steps;
        points.push({ x: fromCenter.x + (toCenter.x - fromCenter.x) * t, y: fromCenter.y + (toCenter.y - fromCenter.y) * t, cost: segCost * t });
    }

    return points;
}

// Gridless cost: horizontal + vertical, plus penalties billed by distance traversed inside zones.
function applyGridlessCost(tokenDoc, inputWaypoints, result)
{
    const sceneDistance = canvas.scene?.dimensions?.distance ?? 1;
    const gridSize = canvas.grid?.size ?? canvas.dimensions?.size ?? 1;
    const penaltyTemplates = gridlessPenaltyTemplates();
    const dragType = getCurrentMovementType();
    const noClimbMalus = dragType === 'fly' || isClimbingImmune(tokenDoc) || isForceFreeMovement();
    const half = (wp, dim) => ((wp[dim] ?? tokenDoc[dim] ?? 1) * gridSize) / 2;
    const center = wp => ({ x: wp.x + half(wp, 'width'), y: wp.y + half(wp, 'height') });

    let cumDistance = 0, cumCost = 0, totalVertical = 0, totalTerrain = 0, totalMalus = 0, penaltyZone = false;

    for (let i = 0; i < result.segments.length; i++)
    {
        const seg = result.segments[i];
        const fromWp = inputWaypoints[i], toWp = inputWaypoints[i + 1];

        if (!fromWp || !toWp)
            continue;

        const fromCenter = center(fromWp), toCenter = center(toWp);
        const horizontal = (Math.hypot(toCenter.x - fromCenter.x, toCenter.y - fromCenter.y) / gridSize) * sceneDistance;
        const vertical = Math.abs((toWp.elevation ?? 0) - (fromWp.elevation ?? 0));
        const climbMarkers = gridlessElevationCrossings(fromWp, toWp, tokenDoc, gridSize);

        const zones = penaltyTemplates.length ? gridlessPenaltyZones(fromCenter, toCenter, penaltyTemplates, gridSize, sceneDistance) : [];
        const penaltyMarkers = [];
        let penaltyCost = 0;

        for (const zone of zones)
        {
            penaltyMarkers.push(...zone.crossings);
            if (zone.anyInside)
                penaltyZone = true;

            let verticalInside = 0;

            for (const climbMarker of climbMarkers)
            {
                if (zone.template.shape?.contains?.(climbMarker.x - zone.template.x, climbMarker.y - zone.template.y))
                    verticalInside += Math.abs(climbMarker.delta);
            }

            penaltyCost += zone.penalty * (zone.horizontalInside + verticalInside);
        }

        const { base: segBase, free: segFree } = parseAction(toWp.action);
        const ignoreSeg = segBase === 'ignore' || (segBase == null && dragType === 'ignore');
        // Each climbed unit costs 1 more, and the step onto the top folds one unit into the horizontal move.
        let climbMalus = noClimbMalus || ignoreSeg ? 0 : vertical;
        const diagonal = dragType === 'fly' ? 0 : Math.min(horizontal, vertical, sceneDistance);

        const forcedSeg = segBase === 'forced' || segBase === 'displace';
        const jumpingSeg = segBase === 'jump' || (segBase == null && dragType === 'jump');
        let segCost = horizontal + vertical - diagonal + penaltyCost + climbMalus;
        let segVertical = vertical - diagonal;
        let segPenalty = penaltyCost;
        let jumpExtra = 0;
        // Legal jump: 2x horizontal, ascent free, only the landing zone bills. Illegal jumps keep the walk bill.
        const jumpAscent = Math.max(0, (toWp.elevation ?? 0) - (fromWp.elevation ?? 0));
        const jumpDrop = Math.max(0, (fromWp.elevation ?? 0) - (toWp.elevation ?? 0));
        const legalJumpSeg = jumpingSeg && isLegalJump(tokenDoc, horizontal / sceneDistance, jumpAscent / sceneDistance, jumpDrop / sceneDistance);

        if (legalJumpSeg)
        {
            segVertical = 0;
            climbMalus = 0;
            segPenalty = 0;

            for (const zone of zones)
            {
                if (zone.template.shape?.contains?.(toCenter.x - zone.template.x, toCenter.y - zone.template.y))
                    segPenalty = Math.max(segPenalty, zone.penalty * sceneDistance);
            }

            penaltyMarkers.length = 0;
            jumpExtra = horizontal;
            segCost = horizontal * 2 + segPenalty;
        }

        if (forcedSeg || segFree || isForceFreeMovement())
        {
            segCost = 0;
            climbMalus = 0;
            jumpExtra = 0;
            segVertical = 0;
            segPenalty = 0;
            climbMarkers.length = 0;
            penaltyMarkers.length = 0;
        }

        seg.cost = segCost;
        seg.lancerVerticalCost = segVertical;
        seg.lancerTerrainPenalty = segPenalty;
        seg.lancerClimbMalus = climbMalus;
        seg.lancerJumpExtra = jumpExtra;
        cumDistance += horizontal;
        cumCost += seg.cost;
        totalVertical += segVertical;
        totalTerrain += segPenalty;
        totalMalus += climbMalus;

        if (seg.to)
        {
            seg.to.distance = cumDistance;
            seg.to.cost = cumCost;
            seg.to.lancerTerrainPenalty = segPenalty;
            seg.to.lancerClimbMalus = climbMalus;
            seg.to.lancerJumpExtra = jumpExtra;
            seg.to.lancerDiagonal = diagonal;
            seg.to.lancerVerticalCost = totalVertical;
            seg.to.lancerClimbCells = climbMarkers;
            seg.to.lancerTerrainCells = penaltyMarkers;
            seg.to.lancerStepCentroids = gridlessLineCentroids(fromCenter, toCenter, segCost);
            seg.to.lancerPenaltyZone = penaltyZone;
            if (jumpingSeg && !legalJumpSeg)
                seg.to.lancerJumpIllegal = true;
        }
    }

    result.lancerTerrainPenalty = totalTerrain;
    result.lancerClimbMalus = totalMalus;
    result.lancerVerticalCost = totalVertical;
    result.lancerPenaltyZone = penaltyZone;
    result.distance = cumDistance;
    result.cost = cumCost;
    return result;
}

// Per-cell numeric core of the grid cost loop, shared with the movement-reach flood.
// Optional ctx.actionKey/footprintCache/penaltyCache only matter for static (non-drag) queries.
export function evalCellStep(tokenDoc, curr, state, ctx)
{
    const { typeById, sceneDistance, flying, noTerrainClimb, climbImmune, freeMode, terrainImmune, actionKey = null, footprintCache = null, penaltyCache = null, standingRule = false, moverSize = 0, elevationMode = null, zHeight = 1, ignoreElevation = false } = ctx;
    const { prevFootprintKeys, tokenElev, floor = tokenElev, manualDelta = 0, landing = false } = state;
    const cellKey = `${curr.i},${curr.j}`;
    let fpResult = footprintCache?.get(cellKey);

    if (!fpResult)
    {
        fpResult = footprintShapesAt(tokenDoc, curr, typeById, { flyerBodies: flying });
        footprintCache?.set(cellKey, fpResult);
    }

    const footprint = fpResult.footprint;
    const newCells = footprint.filter(cellOffset => !prevFootprintKeys.has(`${cellOffset.i},${cellOffset.j}`));
    const newShapes = collectShapes(newCells, typeById);
    // Hold measures from the floor so a ridge is crossed and left behind, with Q/E folded into the floor;
    // Ground chains from the last surface and adds Q/E on top.
    const reference = elevationMode === 'hold' ? floor + manualDelta : tokenElev;

    const rest = (noTerrainClimb || !elevationMode) ? null
        : footprintRestingSurface(fpResult, typeById, zHeight, reference, elevationMode, standingRule, moverSize);

    const surface = rest == null ? null : (landing ? rest.landingSurface : rest.surface);

    const nextTokenElev = surface == null ? tokenElev + manualDelta
        : (elevationMode === 'hold' ? surface : surface + manualDelta);

    const cellTop = nextTokenElev;
    const stepDelta = nextTokenElev - tokenElev;
    const { rawClimb, climbCellsBilled, climbCost: stepClimbCost, climbMalus: stepMalus, noClimbStep, savedCost: stepSaved, diagonal: stepDiagonal } = heightChangeBill(tokenElev, nextTokenElev, newShapes, typeById, { flying, climbImmune, freeMode, sceneDistance, ignoreElevation, across: true });
    const cellsForOverlay = newCells.length ? newCells : [curr];
    // Penalty memo is only valid for 1-cell footprints (multi-hex penalty depends on entry direction).
    const penaltyKey = `${cellKey}|${Math.round(nextTokenElev * 1000)}`;
    let penalty = footprint.length === 1 ? penaltyCache?.get(penaltyKey) : undefined;

    if (penalty === undefined)
    {
        const thtPenalty = terrainImmune ? 0 : penaltyFromShapes(newShapes, typeById, nextTokenElev);
        const gaaPenalty = terrainImmune ? 0 : gaaPenaltyAtCells(tokenDoc, cellsForOverlay);
        const tokenPenalty = terrainImmune ? 0 : difficultTokenPenaltyAtCells(tokenDoc, cellsForOverlay);
        let tmacPenalty = 0;

        if (!terrainImmune)
        {
            try
            {
                tmacPenalty = templatePenaltyAtCells(cellsForOverlay, nextTokenElev);
            }
            catch
            {
                tmacPenalty = 0;
            }
        }

        const regionPenalty = terrainImmune ? 0 : regionPenaltyAtCells(tokenDoc, cellsForOverlay, nextTokenElev * sceneDistance, actionKey);
        penalty = Math.max(thtPenalty, gaaPenalty, tokenPenalty, tmacPenalty, regionPenalty);
        if (footprint.length === 1)
            penaltyCache?.set(penaltyKey, penalty);
    }

    return { cellTop, footprint, newCells, noClimbStep, stepDelta, rawClimb, climbCellsBilled, penalty, stepClimbCost, stepMalus, stepSaved, stepDiagonal, nextTokenElev, nextFloor: floor + manualDelta };
}

function directCells(tokenDoc, subFrom, subTo, gridSize)
{
    const subSizeFrom = tokenDoc.getSize?.(subFrom) ?? { width: (subFrom.width ?? tokenDoc.width) * gridSize, height: (subFrom.height ?? tokenDoc.height) * gridSize };
    const subSizeTo = tokenDoc.getSize?.(subTo) ?? { width: (subTo.width ?? tokenDoc.width) * gridSize, height: (subTo.height ?? tokenDoc.height) * gridSize };
    const subFromCenter = { x: subFrom.x + subSizeFrom.width / 2, y: subFrom.y + subSizeFrom.height / 2 };
    const subToCenter = { x: subTo.x + subSizeTo.width / 2, y: subTo.y + subSizeTo.height / 2 };

    try
    {
        return canvas.grid.getDirectPath([subFromCenter, subToCenter]);
    }
    catch
    {
        return [];
    }
}

function applyLancerCost(tokenDoc, inputWaypoints, result)
{
    if (!result || !Array.isArray(result.segments))
        return result;
    if (!Array.isArray(inputWaypoints) || inputWaypoints.length < 2)
        return result;
    if (canvas.grid?.type === CONST.GRID_TYPES.GRIDLESS)
        return applyGridlessCost(tokenDoc, inputWaypoints, result);

    const sceneDistance = canvas.scene?.dimensions?.distance ?? 1;
    const dragType = getCurrentMovementType();
    const defaultFlying = dragType === 'fly';
    const defaultJump = dragType === 'jump';
    const defaultIgnoreElev = dragType === 'ignore';
    // Global "no auto-elevation": terrain contributes zero elevation to the drag, whatever the action.
    const ignoreTerrainElev = autoElevDisabled();
    const climbImmune = isClimbingImmune(tokenDoc);
    const moverSize = Number(tokenDoc.actor?.system?.size) || 0;
    const zHeight = laTokenGameplayHeight(tokenDoc);
    const standingRule = moverSize > 1 && canPassObstructions(tokenDoc);
    const freeMode = isForceFreeMovement();
    const terrainImmune = isTerrainImmune(tokenDoc) || freeMode;

    let cumDistance = 0;
    let cumCost = 0;
    let totalTerrain = 0;
    let totalMalus = 0;
    let totalVertical = 0;

    const typeById = getTerrainTypeMap();
    debugReset();

    // Elevation starts from the PATH'S first waypoint (origin of history), not tokenDoc, which post-move is the destination.
    const startWp = inputWaypoints[0];
    let tokenElev = (startWp?.elevation ?? tokenDoc.elevation ?? 0) / sceneDistance;
    // Hold measures every cell from this floor; Q/E moves it.
    let floor = tokenElev;
    const historyOnly = ['passed', 'pending'].includes(inputWaypoints.at(-1)?.stage);
    const dragOffsetGrid = historyOnly ? 0 : (getDragElevationOffset?.() ?? 0);
    let userOffsetApplied = false;
    let lastStopShapes = [];

    // Keep first, last, F-key checkpoints, and auto-elevation explicit kinks; drop planner corners.
    const keepIdx = [];

    for (let k = 0; k < inputWaypoints.length; k++)
    {
        const wp = inputWaypoints[k];
        const isFirst = k === 0;
        const isLast = k === inputWaypoints.length - 1;
        const isCheckpoint = wp?.checkpoint === true;
        const isExplicitKink = isRealStop(wp);

        if (isFirst || isLast || isCheckpoint || isExplicitKink)
            keepIdx.push(k);
    }

    let jumpClear = null;
    let jumpDeepUntil = -1;

    const jumpRisesBeforeLanding = (startPos, takeoff) =>
    {
        if (jumpClear && startPos <= jumpClear.until && Math.abs(jumpClear.elev - takeoff) < 1e-9)
            return false;

        try
        {
            const gridSize = canvas.grid.size;
            const air = { elevation: takeoff, peak: takeoff, run: 0, span: 0 };

            for (let groupPos = startPos; groupPos < keepIdx.length - 1; groupPos++)
            {
                const groupToIdx = keepIdx[groupPos + 1];
                const groupTo = inputWaypoints[groupToIdx];
                const lastGroup = groupPos === keepIdx.length - 2;
                const endsMove = !!groupTo?.movementId && inputWaypoints[groupToIdx + 1]?.movementId !== groupTo.movementId;
                const followingAction = parseAction(inputWaypoints[keepIdx[groupPos + 2]]?.action).base;

                const lands = lastGroup || endsMove || isRealStop(groupTo)
                    || !(followingAction === 'jump' || (followingAction == null && defaultJump));

                const cells = [];

                for (let subIdx = keepIdx[groupPos]; subIdx < groupToIdx; subIdx++)
                {
                    const subFrom = inputWaypoints[subIdx];
                    const subTo = inputWaypoints[subIdx + 1];

                    if (!subFrom || !subTo)
                        continue;

                    for (const cell of directCells(tokenDoc, subFrom, subTo, gridSize) ?? [])
                    {
                        const last = cells.at(-1);

                        if (last && last.i === cell.i && last.j === cell.j)
                            continue;
                        cells.push(cell);
                    }
                }

                const feet = [];
                const footOf = cellIdx => (feet[cellIdx] ??= footprintShapesAt(tokenDoc, cells[cellIdx], typeById, { flyerBodies: false }));

                const { rose } = walkJumpAir(cells.length, air, {
                    holdAt: (cellIdx, height) => footprintRestingSurface(footOf(cellIdx), typeById, zHeight, height, 'hold', false, moverSize)?.surface ?? null,
                    groundAt: (cellIdx, height, landing) =>
                    {
                        const rest = footprintRestingSurface(footOf(cellIdx), typeById, zHeight, height, 'ground', standingRule, moverSize);
                        if (!rest)
                            return null;
                        return lastGroup && landing ? rest.landingSurface : rest.surface;
                    },
                    landsAt: cellIdx => lands && cellIdx === cells.length - 1,
                    riseAbove: takeoff
                });

                if (rose)
                    return true;
                if (!lands)
                    continue;

                const stopElev = endsMove && Number.isFinite(groupTo.elevation) ? groupTo.elevation / sceneDistance : (lastGroup ? air.elevation + dragOffsetGrid : air.elevation);
                if (stopElev > takeoff + 1e-9)
                    return true;
                if (takeoff - Math.max(stopElev, air.elevation) > jumpSize(tokenDoc) + 1e-9 || air.span > jumpReach(tokenDoc))
                    jumpDeepUntil = groupPos;

                jumpClear = { until: groupPos, elev: takeoff };
                return false;
            }
        }
        catch
        {
            return false;
        }

        return false;
    };

    for (let keepIdxPos = 0; keepIdxPos < keepIdx.length - 1; keepIdxPos++)
    {
        const fromIdx = keepIdx[keepIdxPos];
        const toIdx = keepIdx[keepIdxPos + 1];
        const i = toIdx - 1; // store data on the LAST sub-segment of this filtered group
        const seg = result.segments[i];
        const fromWp = inputWaypoints[fromIdx];
        const toWp = inputWaypoints[toIdx];

        if (!fromWp || !toWp)
            continue;

        const { base: segAction, free: segFree } = parseAction(toWp.action);
        const flying = segAction === 'fly' || (segAction == null && defaultFlying);
        const jumping = segAction === 'jump' || (segAction == null && defaultJump);
        const ignoreElevation = segAction === 'ignore' || (segAction == null && defaultIgnoreElev);
        const noTerrainClimb = ignoreTerrainElev || ignoreElevation;
        const elevationMode = noTerrainClimb ? null : elevationModeFor(segAction ?? dragType);

        const isLastSegment = (keepIdxPos === keepIdx.length - 2);
        const endsRecordedMove = !!toWp.movementId && inputWaypoints[toIdx + 1]?.movementId !== toWp.movementId;
        const pastStopElev = endsRecordedMove && Number.isFinite(toWp.elevation) ? toWp.elevation / sceneDistance : null;
        const nextAction = parseAction(inputWaypoints[keepIdx[keepIdxPos + 2]]?.action).base;

        const jumpLands = isLastSegment || endsRecordedMove || isRealStop(toWp)
            || !(nextAction === 'jump' || (nextAction == null && defaultJump))
            || (jumping && elevationMode === 'ground' && jumpRisesBeforeLanding(keepIdxPos, tokenElev));

        let deepJump = jumping && keepIdxPos <= jumpDeepUntil;
        let belowGround = 0;
        let belowGroundBill = null;
        const segStartElev = tokenElev;
        let segMaxElev = tokenElev;
        let segWalkCumCost = 0;
        let landingTerrainCost = 0;
        let landingTerrainCell = null;
        let horizontalCost = 0;
        let terrainCost = 0;
        let verticalCost = 0;
        let malus = 0;
        let diagonal = 0;
        let segClimbVerticalUnits = 0;
        let jumpExtra = 0;
        const climbCells = [];
        const terrainCells = [];
        const savedCells = [];
        const stepsPerSub = [];
        let stepCentroids = [];
        let stopShapes = [];
        const debug = [];

        try
        {
            const gridSize = canvas.grid.size;
            // Concatenate sub-segment cells so the polyline follows the planner route (matches hex paint).
            const path = [];

            for (let subIdx = fromIdx; subIdx < toIdx; subIdx++)
            {
                const subFrom = inputWaypoints[subIdx];
                const subTo = inputWaypoints[subIdx + 1];

                if (!subFrom || !subTo)
                    continue;

                const subPath = directCells(tokenDoc, subFrom, subTo, gridSize);
                const cellsBefore = Math.max(path.length, 1);

                for (let k = 0; k < (subPath?.length ?? 0); k++)
                {
                    const cell = subPath[k];
                    const last = path.at(-1);

                    if (last && last.i === cell.i && last.j === cell.j)
                        continue;
                    path.push(cell);
                }

                stepsPerSub[subIdx - fromIdx] = Math.max(0, path.length - cellsBefore);
            }

            debug.push(`path cells: ${(path ?? []).map(cell => `(${cell.i},${cell.j})`).join(' -> ')}`);

            let lastRealJ = -1;

            for (let k = 1; k < (path?.length ?? 0); k++)
            {
                if (path[k - 1].i !== path[k].i || path[k - 1].j !== path[k].j)
                    lastRealJ = k;
            }

            const groupFootprintCache = new Map();

            const footAt = (cellOffset) =>
            {
                const cacheKey = `${cellOffset.i},${cellOffset.j}`;
                let cached = groupFootprintCache.get(cacheKey);

                if (!cached)
                {
                    cached = footprintShapesAt(tokenDoc, cellOffset, typeById, { flyerBodies: flying });
                    groupFootprintCache.set(cacheKey, cached);
                }

                return cached;
            };

            const jumpHolds = new Set();

            if (jumping && elevationMode === 'ground')
            {
                const air = { elevation: tokenElev, peak: tokenElev, run: 0, span: 0 };

                const { holds } = walkJumpAir(path.length, air, {
                    holdAt: (cellIdx, height) => footprintRestingSurface(footAt(path[cellIdx]), typeById, zHeight, height, 'hold', false, moverSize)?.surface ?? null,
                    groundAt: (cellIdx, height, landing) =>
                    {
                        const rest = footprintRestingSurface(footAt(path[cellIdx]), typeById, zHeight, height, 'ground', standingRule, moverSize);
                        if (!rest)
                            return null;
                        return landing && isLastSegment ? rest.landingSurface : rest.surface;
                    },
                    landsAt: cellIdx => jumpLands && cellIdx === lastRealJ
                });

                const stopElev = pastStopElev ?? (isLastSegment ? air.elevation + dragOffsetGrid : air.elevation);
                belowGround = Math.max(0, air.elevation - stopElev);

                if (tokenElev - (stopElev + belowGround) > jumpSize(tokenDoc) + 1e-9 || (jumpLands && air.span > jumpReach(tokenDoc)))
                    deepJump = true;

                if (!deepJump && Math.max(air.peak, stopElev) <= tokenElev + 1e-9)
                {
                    for (const cellIdx of holds)
                        jumpHolds.add(cellIdx);
                }
            }

            let prev = path?.[0];
            const startFootprint = footAt(prev).footprint;
            let prevFootprintKeys = new Set(startFootprint.map(cellOffset => `${cellOffset.i},${cellOffset.j}`));

            // Average of footprint cell centers; matches the geometric center of the cells Foundry highlights.
            const footprintCentroid = (cells) =>
            {
                if (!cells?.length)
                    return null;

                let sumX = 0, sumY = 0;

                for (const cellOffset of cells)
                {
                    const cellCenter = canvas.grid.getCenterPoint(cellOffset);
                    sumX += cellCenter.x;
                    sumY += cellCenter.y;
                }

                return { x: sumX / cells.length, y: sumY / cells.length };
            };

            const startCentroid = footprintCentroid(startFootprint) ?? canvas.grid.getCenterPoint(prev);
            stepCentroids = [{ x: startCentroid.x, y: startCentroid.y, cost: 0 }];
            let prevCentroid = startCentroid;
            let segCumCost = 0;

            for (let j = 1; j < (path?.length ?? 0); j++)
            {
                const curr = path[j];

                if (!prev || (curr.i === prev.i && curr.j === prev.j))
                {
                    prev = curr; continue;
                }

                horizontalCost += sceneDistance;

                let manualDelta = 0;

                if (isLastSegment && j === lastRealJ && dragOffsetGrid !== 0)
                {
                    manualDelta = dragOffsetGrid;
                    userOffsetApplied = true;
                }

                const held = jumpHolds.has(j);
                const stepState = { prevFootprintKeys, tokenElev, floor: held ? tokenElev : floor, manualDelta, landing: isLastSegment && j === lastRealJ };
                const stepRules = { typeById, sceneDistance, flying, noTerrainClimb, climbImmune, freeMode, terrainImmune, footprintCache: groupFootprintCache, standingRule, moverSize, elevationMode: held ? 'hold' : elevationMode, zHeight, ignoreElevation };
                let step = evalCellStep(tokenDoc, curr, stepState, stepRules);

                if (pastStopElev !== null && j === lastRealJ && Math.abs(pastStopElev - step.nextTokenElev) > 1e-6)
                {
                    const liftToStop = elevationMode === 'hold' ? pastStopElev - floor : manualDelta + pastStopElev - step.nextTokenElev;
                    step = evalCellStep(tokenDoc, curr, { ...stepState, manualDelta: liftToStop }, stepRules);
                }

                const { cellTop, footprint, newCells, stepDelta, climbCellsBilled, penalty, stepClimbCost, stepMalus } = step;
                segClimbVerticalUnits += step.rawClimb;
                verticalCost += stepClimbCost;
                malus += stepMalus;
                diagonal += step.stepDiagonal;
                tokenElev = step.nextTokenElev;
                if (!held)
                    floor = step.nextFloor;
                if (tokenElev > segMaxElev)
                    segMaxElev = tokenElev;
                terrainCost += penalty * sceneDistance;
                if (jumping && jumpLands && j === lastRealJ)
                    landingTerrainCost += penalty * sceneDistance;

                const cellCenter = canvas.grid.getCenterPoint(curr);
                const currCentroid = footprintCentroid(footprint) ?? cellCenter;

                if (flying)
                {
                    const tokenSpeed = lancerSpeed(tokenDoc);
                    const horizontalCells = horizontalCost / sceneDistance;
                    const flyCellCap = tokenSpeed > 0 ? Math.max(1, Math.ceil(horizontalCells / tokenSpeed)) * tokenSpeed : 0;
                    const billedMoveCells = segClimbVerticalUnits > flyCellCap ? Math.max(horizontalCells, segClimbVerticalUnits) : horizontalCells;
                    segCumCost = billedMoveCells * sceneDistance + terrainCost;
                }
                else if (jumping)
                {
                    const stepBelowGround = j === lastRealJ ? belowGround : 0;
                    if (stepBelowGround > 0)
                        belowGroundBill = heightChangeBill(tokenElev + stepBelowGround, tokenElev, footAt(curr).shapes, typeById, { flying, climbImmune, freeMode, sceneDistance, ignoreElevation });

                    const pastSize = stepBelowGround > 0 && segStartElev - tokenElev > jumpSize(tokenDoc) + 1e-9;
                    segWalkCumCost += sceneDistance + stepClimbCost + stepMalus + penalty * sceneDistance;
                    segCumCost = !deepJump && isLegalJump(tokenDoc, horizontalCost / sceneDistance, Math.max(0, segMaxElev - segStartElev), Math.max(0, segStartElev - tokenElev - stepBelowGround))
                        ? horizontalCost * 2 + landingTerrainCost + (pastSize ? belowGroundBill.climbCost + belowGroundBill.climbMalus : 0)
                        : segWalkCumCost;
                }
                else
                    segCumCost += sceneDistance + stepClimbCost + stepMalus + penalty * sceneDistance;
                stepCentroids.push({ x: currCentroid.x, y: currCentroid.y, cost: segCumCost });

                if (stepDelta !== 0)
                {
                    climbCells.push({
                        x: (prevCentroid.x + currCentroid.x) / 2,
                        y: (prevCentroid.y + currCentroid.y) / 2,
                        delta: stepDelta
                    });
                }

                if (penalty > 0)
                {
                    const terrainMarker = {
                        x: (prevCentroid.x + currCentroid.x) / 2,
                        y: (prevCentroid.y + currCentroid.y) / 2,
                        penalty
                    };

                    terrainCells.push(terrainMarker);
                    if (jumping && jumpLands && j === lastRealJ)
                        landingTerrainCell = terrainMarker;
                }

                if (step.stepSaved > 0)
                {
                    savedCells.push({
                        x: (prevCentroid.x + currCentroid.x) / 2,
                        y: (prevCentroid.y + currCentroid.y) / 2,
                        saved: step.stepSaved
                    });
                }

                debug.push(`cell(${curr.i},${curr.j}) fp=${footprint.length} new=${newCells.length} surface=${cellTop} floor=${floor} tokenE=${tokenElev} delta=${stepDelta} billed=${climbCellsBilled} penalty=${penalty}`);
                debugMark(curr, cellCenter, penalty, tokenElev, climbCellsBilled);

                for (const cellOffset of footprint)
                {
                    if (cellOffset.i === curr.i && cellOffset.j === curr.j)
                        continue;

                    const isNew = !prevFootprintKeys.has(`${cellOffset.i},${cellOffset.j}`);
                    const footprintCellCenter = canvas.grid.getCenterPoint(cellOffset);
                    debugFootprint(cellOffset, footprintCellCenter, isNew);
                }

                prevFootprintKeys = new Set(footprint.map(cellOffset => `${cellOffset.i},${cellOffset.j}`));
                prevCentroid = currCentroid;
                prev = curr;
            }

            if (path.length)
                stopShapes = footAt(path.at(-1)).shapes;
        }
        catch (e)
        {
            debug.push(`ERROR: ${e.message}`);
        }

        const segDrop = Math.max(0, segStartElev - tokenElev);
        const plannedStopElev = (isLastSegment && dragOffsetGrid === 0 && Number.isFinite(toWp.elevation)) ? toWp.elevation / sceneDistance : null;
        const inPlaceStopElev = pastStopElev ?? plannedStopElev;

        const inPlaceRise = (inPlaceStopElev !== null && horizontalCost === 0 && fromWp.x === toWp.x && fromWp.y === toWp.y)
            ? inPlaceStopElev - segStartElev
            : 0;

        if (inPlaceRise !== 0)
        {
            const bill = inPlaceClimbBill(tokenDoc, segStartElev, segStartElev + inPlaceRise, stopShapes, typeById, { jumping, flying, climbImmune, freeMode, sceneDistance, ignoreElevation });
            verticalCost = bill.climbCost;
            malus = bill.climbMalus;
        }

        if (pastStopElev !== null)
        {
            tokenElev = pastStopElev;
            floor = pastStopElev;
        }

        lastStopShapes = stopShapes;

        if (debugOn())
            console.log('lancer-automations | cost |',{ fromWp, toWp, horizontalCost, verticalCost, terrainCost, malus, debug });
        if (horizontalCost === 0)
            horizontalCost = Number(seg.distance) || 0;

        const legalJump = jumping && !deepJump && isLegalJump(tokenDoc, horizontalCost / sceneDistance, Math.max(0, segMaxElev - segStartElev), Math.max(0, segDrop - belowGround));
        let segCost;

        if (inPlaceRise !== 0)
            segCost = verticalCost + malus;
        else if (flying)
        {
            const tokenSpeed = lancerSpeed(tokenDoc);
            const segHorizontalCells = horizontalCost / sceneDistance;
            const flyClimbCapCells = tokenSpeed > 0 ? Math.max(1, Math.ceil(segHorizontalCells / tokenSpeed)) * tokenSpeed : 0;

            if (segClimbVerticalUnits > flyClimbCapCells)
            {
                const moveCost = Math.max(segHorizontalCells, segClimbVerticalUnits) * sceneDistance;
                verticalCost = moveCost - horizontalCost;
                segCost = moveCost + terrainCost;
            }
            else
            {
                verticalCost = 0;
                segCost = horizontalCost + terrainCost;
            }
        }
        else if (legalJump)
        {
            verticalCost = 0;
            malus = 0;

            if (belowGroundBill && segDrop > jumpSize(tokenDoc) + 1e-9)
            {
                verticalCost = belowGroundBill.climbCost;
                malus = belowGroundBill.climbMalus;
            }

            terrainCost = landingTerrainCost;
            terrainCells.length = 0;
            savedCells.length = 0;
            if (landingTerrainCell)
                terrainCells.push(landingTerrainCell);
            jumpExtra = horizontalCost;
            segCost = horizontalCost * 2 + terrainCost + verticalCost + malus;
        }
        else
            segCost = horizontalCost + verticalCost + terrainCost + malus;

        const forcedSeg = segAction === 'forced' || segAction === 'displace';

        if (forcedSeg || segFree || freeMode)
        {
            segCost = 0;
            verticalCost = 0;
            terrainCost = 0;
            malus = 0;
            jumpExtra = 0;
            climbCells.length = 0;
            terrainCells.length = 0;
            savedCells.length = 0;
            for (const centroid of stepCentroids)
                centroid.cost = 0;
        }

        if (segAction === 'blink' && !segFree)
        {
            verticalCost = Math.abs((toWp.elevation ?? 0) - (fromWp.elevation ?? 0));
            const baseCost = Math.max(horizontalCost, verticalCost);
            let destPenalty = 0;

            if (!terrainImmune)
            {
                try
                {
                    const gridSize = canvas.grid.size;
                    const destSize = tokenDoc.getSize?.(toWp) ?? { width: (toWp.width ?? tokenDoc.width) * gridSize, height: (toWp.height ?? tokenDoc.height) * gridSize };
                    const destCenter = { x: toWp.x + destSize.width / 2, y: toWp.y + destSize.height / 2 };
                    const destCell = canvas.grid.getOffset(destCenter);
                    const { footprint: destFootprint } = footprintShapesAt(tokenDoc, destCell, typeById);
                    const destShapes = collectShapes(destFootprint, typeById);
                    const destElev = toWp.elevation ?? 0;
                    const thtPenalty = penaltyFromShapes(destShapes, typeById, destElev);
                    const gaaPenalty = gaaPenaltyAtCells(tokenDoc, destFootprint);
                    const tokenPenalty = difficultTokenPenaltyAtCells(tokenDoc, destFootprint);
                    let tmacPenalty = 0;

                    try
                    {
                        tmacPenalty = templatePenaltyAtCells(destFootprint, destElev);
                    }
                    catch
                    {
                        tmacPenalty = 0;
                    }

                    const regionPenalty = regionPenaltyAtCells(tokenDoc, destFootprint, destElev * sceneDistance);
                    destPenalty = Math.max(thtPenalty, gaaPenalty, tokenPenalty, tmacPenalty, regionPenalty);
                }
                catch
                {
                    destPenalty = 0;
                }
            }

            segCost = baseCost * (1 + destPenalty);
            terrainCost = baseCost * destPenalty;
            malus = 0;
            diagonal = 0;
            climbCells.length = 0;
            terrainCells.length = 0;
            savedCells.length = 0;
            for (const centroid of stepCentroids)
                centroid.cost = segCost;
        }

        seg.lancerVerticalCost = verticalCost;
        seg.lancerTerrainPenalty = terrainCost;
        seg.lancerClimbMalus = malus;
        seg.lancerJumpExtra = jumpExtra;

        const groupStartCum = cumCost;
        const subCount = toIdx - fromIdx;
        // Split cost by hexes walked, so same-cell injected waypoints bill 0.
        const totalGroupSteps = stepsPerSub.reduce((sum, steps) => sum + (steps ?? 0), 0);
        let groupAccCost = 0;
        let groupAccSteps = 0;
        const walkedSteps = !flying && !jumping && segAction !== 'blink' && segCost > 0 && totalGroupSteps > 0 && stepCentroids.length === totalGroupSteps + 1;
        const landingOnlyCost = legalJump ? verticalCost + malus : 0;

        for (let subIdx = fromIdx; subIdx < toIdx; subIdx++)
        {
            const subSeg = result.segments[subIdx];
            if (!subSeg)
                continue;
            // Illegal jumps bill as walk; the ruler reads this to render them solid too.
            if (jumping && !legalJump && subSeg.to)
                subSeg.to.lancerJumpIllegal = true;

            groupAccSteps += stepsPerSub[subIdx - fromIdx] ?? 0;

            const evenShare = totalGroupSteps > 0
                ? ((segCost - landingOnlyCost) * (stepsPerSub[subIdx - fromIdx] ?? 0)) / totalGroupSteps
                : (subCount > 0 ? segCost / subCount : segCost);

            const stepShare = walkedSteps
                ? Math.max(0, Math.min(segCost, stepCentroids[groupAccSteps].cost) - groupAccCost)
                : evenShare;

            const portion = (subIdx === toIdx - 1) ? (segCost - groupAccCost) : stepShare;
            subSeg.cost = portion;
            groupAccCost += portion;
            if (subSeg.to)
                subSeg.to.cost = groupStartCum + groupAccCost;
        }

        cumDistance += horizontalCost;
        cumCost = groupStartCum + segCost;
        totalTerrain += terrainCost;
        totalMalus += malus;
        totalVertical += verticalCost;

        if (seg.to)
        {
            seg.to.distance = cumDistance;
            seg.to.lancerTerrainPenalty = terrainCost;
            seg.to.lancerClimbMalus = malus;
            seg.to.lancerJumpExtra = jumpExtra;
            seg.to.lancerDiagonal = diagonal;
            seg.to.lancerVerticalCost = totalVertical;
            seg.to.lancerClimbCells = climbCells;
            seg.to.lancerTerrainCells = terrainCells;
            seg.to.lancerSavedCells = savedCells;
            seg.to.lancerStepCentroids = stepCentroids;
        }

        // Sub-segments between fromIdx and toIdx-1 must hide their native line to avoid the double-line
        // effect; the polyline on the last sub-segment covers the whole group.
        for (let subIdx = fromIdx; subIdx < toIdx - 1; subIdx++)
        {
            const subSeg = result.segments[subIdx];
            if (subSeg?.to)
                subSeg.to.lancerSkipNativeSegment = true;
        }
    }

    // Pure-vertical drag: no horizontal step to fold userDelta into.
    if (!userOffsetApplied && dragOffsetGrid !== 0)
    {
        const { climbCost, climbMalus } = inPlaceClimbBill(tokenDoc, tokenElev, tokenElev + dragOffsetGrid, lastStopShapes, typeById, { jumping: defaultJump, flying: defaultFlying, climbImmune, freeMode, sceneDistance, ignoreElevation: defaultIgnoreElev });
        const lastSeg = result.segments.at(-1);
        const legFromIdx = keepIdx.at(-2) ?? 0;
        const legStartCost = Number(result.waypoints?.[legFromIdx]?.cost) || 0;

        for (let subIdx = legFromIdx; subIdx < result.segments.length - 1; subIdx++)
        {
            const subSeg = result.segments[subIdx];
            if (!subSeg)
                continue;

            subSeg.cost = 0;
            if (subSeg.to)
                subSeg.to.cost = legStartCost;
        }

        cumCost = legStartCost + climbCost + climbMalus;
        totalVertical += climbCost - (Number(lastSeg?.lancerVerticalCost) || 0);
        totalMalus += climbMalus - (Number(lastSeg?.lancerClimbMalus) || 0);

        if (lastSeg)
        {
            lastSeg.cost = climbCost + climbMalus;
            lastSeg.lancerVerticalCost = climbCost;
            lastSeg.lancerClimbMalus = climbMalus;

            if (lastSeg.to)
            {
                lastSeg.to.cost = cumCost;
                lastSeg.to.lancerVerticalCost = totalVertical;
                lastSeg.to.lancerClimbMalus = climbMalus;
            }
        }
    }

    result.lancerTerrainPenalty = totalTerrain;
    result.lancerClimbMalus = totalMalus;
    result.lancerVerticalCost = totalVertical;

    result.distance = cumDistance;
    result.cost = cumCost;

    return result;
}

export function autoElevDisabled()
{
    return getModuleSetting('terrainElevationMode') === 'off';
}

// Gate: Lancer ruler (cost + per-cell render) on. Auto-elevation is handled
// separately via defaultIgnoreElev, so disabling it keeps the cost pass alive.
function _isLancerCostActive()
{
    try
    {
        if (!getModuleSetting('enableBuiltinSpeedProvider'))
            return false;
    }
    catch
    {
        return false;
    }

    return true;
}

export function isLancerRulerActive()
{
    return _isLancerCostActive();
}

Hooks.once('ready', () =>
{
    if (!game.modules.get('lib-wrapper')?.active)
        return;

    libWrapper.register(MODULE_ID, 'foundry.documents.TokenDocument.prototype._inferMovementAction', function(wrapped)
    {
        if (!_isLancerCostActive())
            return wrapped.call(this);
        if (isFlying(this))
            return 'fly';
        return wrapped.call(this);
    }, 'MIXED');

    // While [V] is held, the dragged waypoints take the free_<base> twin so free-ness rides in the action.
    libWrapper.register(MODULE_ID, 'foundry.canvas.placeables.Token.prototype._getDragMovementAction', function(wrapped)
    {
        const action = wrapped.call(this);
        if (!_isLancerCostActive() || !isForceFreeMovement())
            return action;

        const twin = freeTwinOf(action);
        return twin in (globalThis.CONFIG?.Token?.movement?.actions ?? {}) ? twin : action;
    }, 'WRAPPER');

    libWrapper.register(MODULE_ID, 'foundry.documents.TokenDocument.prototype.measureMovementPath', function(wrapped, waypoints, options)
    {
        const result = wrapped.call(this, waypoints, options);
        if (!_isLancerCostActive())
            return result;
        return applyStraightLines(this, waypoints, applyLancerCost(this, waypoints, result));
    }, 'WRAPPER');

    // MIXED so the gate can fall back to native region behavior when off.
    libWrapper.register(MODULE_ID, 'foundry.data.regionBehaviors.ModifyMovementCostRegionBehaviorType.prototype._getTerrainEffects', function(wrapped, ...args)
    {
        if (!_isLancerCostActive())
            return wrapped.call(this, ...args);
        return [];
    }, 'MIXED');
});
