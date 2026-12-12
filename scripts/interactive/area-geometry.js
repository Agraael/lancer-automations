/* global canvas, globalThis */

// Shared AoE geometry (blast / burst / cone / line) used by chooseToken's card picker and the
// cardless attack-HUD picker. `ctx` carries the runtime toggles; the rest are pure grid math.

import {
    isHexGrid, isColumnarHex, getHexCenter, pixelToOffset, getOccupiedOffsets, getInRangeOffsets, neighborKeys,
    cubeRound, cubeDistance, getTokenCenterOffset, offsetDistance, _cellCorners,
} from "../combat/grid-helpers.js";
import { getHexGroundElevation } from "../combat/terrain-utils.js";
import { isTokenVisible } from "../utils/lancer-token.js";
import { laTokenGameplayHeight } from "../tools/token-height.js";

export const CONE_STEPS_PER_TURN = 12;
export const CONE_STEP_DEG = 360 / CONE_STEPS_PER_TURN; // 30°
export const CONE_HALF_SLOPE = 0.5; // tan(atan(1/2)); matches Foundry MeasuredTemplate cone
export const CONE_AIM_CYCLE = ['flat', 'up', 'flat', 'down'];
export const CONE_AIM_ARROWS = { down: '↓', flat: '→', up: '↑' };

export const isVerticalConeAim = (aim) => aim === 'down' || aim === 'up';

export function coneAimReach(reach, size, aim)
{
    return isVerticalConeAim(aim) ? Math.max(0, reach - Math.ceil(Math.max(1, Number(size) || 1) / 2)) : reach;
}

export function coneFirerAt(casterToken, point)
{
    if (!casterToken || !point)
        return null;

    const offset = pixelToOffset(point.x, point.y);
    return getOccupiedOffsets(casterToken).some(cell => cell.col === offset.col && cell.row === offset.row) ? casterToken : null;
}

export function coneFirerElevation(firer, onTerrain)
{
    const elevation = Number(firer.document?.elevation) || 0;
    const terrainAPI = globalThis.terrainHeightTools;

    if (!onTerrain || !terrainAPI)
        return elevation;

    const apex = getTokenCenterOffset(firer);
    return Math.max(elevation, Number(getHexGroundElevation(apex.col, apex.row, terrainAPI)) || 0);
}

// Rotation tick count: cone snaps to 12 facings; a line steps around its endpoint ring.
export function rotationStepsFor(pattern, areaRange)
{
    if (pattern === 'line')
    {
        const radius = Math.max(0, Math.round(Number(areaRange) || 1) - 1);
        return radius === 0 ? 0 : (isHexGrid() ? 6 : 8) * radius;
    }

    return CONE_STEPS_PER_TURN;
}

export const verticalOverlap = (aBot, aTop, bBot, bTop) => aBot < bTop && bBot < aTop;

export const oneHighBands = elevByCell => new Map([...elevByCell].map(([key, elevation]) => [key, { bot: elevation, top: elevation + 1 }]));

// Hex line drawing (Red Blob Games): cube lerp + cube_round → a clean 1-wide path.
function cubeLineDraw(a, b)
{
    const N = Math.max(1, cubeDistance(a, b));
    const out = [];

    for (let i = 0; i <= N; i++)
    {
        const t = i / N;
        out.push(cubeRound(
            a.q + (b.q - a.q) * t + 1e-6,
            a.r + (b.r - a.r) * t + 2e-6,
            a.s + (b.s - a.s) * t - 3e-6,
        ));
    }

    return out;
}

const LINE_CUBE_DIRS = [
    { q: 1, r: 0, s: -1 }, { q: 1, r: -1, s: 0 }, { q: 0, r: -1, s: 1 },
    { q: -1, r: 0, s: 1 }, { q: -1, r: 1, s: 0 }, { q: 0, r: 1, s: -1 },
];

function cubeRing(center, radius)
{
    if (radius <= 0)
        return [{ ...center }];

    const out = [];

    let cursor = {
        q: center.q + LINE_CUBE_DIRS[4].q * radius,
        r: center.r + LINE_CUBE_DIRS[4].r * radius,
        s: center.s + LINE_CUBE_DIRS[4].s * radius,
    };

    for (let i = 0; i < 6; i++)
    {
        for (let j = 0; j < radius; j++)
        {
            out.push(cursor);
            cursor = { q: cursor.q + LINE_CUBE_DIRS[i].q, r: cursor.r + LINE_CUBE_DIRS[i].r, s: cursor.s + LINE_CUBE_DIRS[i].s };
        }
    }

    return out;
}

function squareRing(originOff, radius)
{
    const out = [];
    for (let dc = -radius; dc < radius; dc++)
        out.push({ col: originOff.col + dc, row: originOff.row - radius });
    for (let dr = -radius; dr < radius; dr++)
        out.push({ col: originOff.col + radius, row: originOff.row + dr });
    for (let dc = radius; dc > -radius; dc--)
        out.push({ col: originOff.col + dc, row: originOff.row + radius });
    for (let dr = radius; dr > -radius; dr--)
        out.push({ col: originOff.col - radius, row: originOff.row + dr });
    return out;
}

function bresenham(x0, y0, x1, y1)
{
    const pts = [];
    const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx - dy, x = x0, y = y0;

    for (;;)
    {
        pts.push({ col: x, row: y });
        if (x === x1 && y === y1)
            break;

        const e2 = 2 * err;

        if (e2 > -dy)
        {
            err -= dy; x += sx;
        }

        if (e2 < dx)
        {
            err += dx; y += sy;
        }
    }

    return pts;
}

// Whole-cell perpendicular offsets for a width-n line: 1→[0], 2→[0,1], 3→[-1,0,1].
function widthOffsets(n)
{
    const lo = -Math.floor((n - 1) / 2);
    return Array.from({ length: n }, (_, i) => lo + i);
}

function lineRing(originOff, radius)
{
    if (isHexGrid())
    {
        /** @type {any} */
        const grid = canvas.grid;
        const originCube = grid.getCube({ i: originOff.row, j: originOff.col });
        return cubeRing(originCube, radius).map(cube =>
        {
            const cellOff = grid.getOffset(cube); return { col: cellOff.j, row: cellOff.i };
        });
    }

    return squareRing(originOff, radius);
}

const coneRestRad = () => (isColumnarHex() ? Math.PI / 6 : 0);

export const angleGap = (first, second) => Math.abs(((first - second) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI);

function restOrderedRing(originOff, radius)
{
    const ring = lineRing(originOff, radius);
    const origin = getHexCenter(originOff.col, originOff.row);
    const halfStep = Math.PI / ring.length;

    const turn = (cell) =>
    {
        const center = getHexCenter(cell.col, cell.row);
        return ((Math.atan2(center.y - origin.y, center.x - origin.x) - coneRestRad() + halfStep) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    };

    return ring.map(cell => ({ cell, turn: turn(cell) })).toSorted((first, second) => first.turn - second.turn).map(entry => entry.cell);
}

export function facingsToward(pattern, areaRange, originPt, targetPt)
{
    const aim = Math.atan2(targetPt.y - originPt.y, targetPt.x - originPt.x);

    if (pattern !== 'line')
    {
        const stepRad = CONE_STEP_DEG * Math.PI / 180;
        return Array.from({ length: CONE_STEPS_PER_TURN }, (unused, rotation) => rotation)
            .toSorted((first, second) => angleGap(coneRestRad() + first * stepRad, aim) - angleGap(coneRestRad() + second * stepRad, aim));
    }

    const radius = Math.max(0, Math.round(Number(areaRange) || 1) - 1);
    if (radius === 0)
        return [0];

    const originOff = pixelToOffset(originPt.x, originPt.y);
    const origin = getHexCenter(originOff.col, originOff.row);

    const gaps = restOrderedRing(originOff, radius).map((cell, rotation) =>
    {
        const end = getHexCenter(cell.col, cell.row);
        return { rotation, gap: angleGap(Math.atan2(end.y - origin.y, end.x - origin.x), aim) };
    });

    return gaps.toSorted((first, second) => first.gap - second.gap).map(entry => entry.rotation);
}

export function facingToward(pattern, areaRange, originPt, targetPt)
{
    return facingsToward(pattern, areaRange, originPt, targetPt)[0];
}

function lineCells(aOff, bOff, size)
{
    /** @type {any} */
    const grid = canvas.grid;
    const out = new Set();
    const fromPx = getHexCenter(aOff.col, aOff.row);
    const toPx = getHexCenter(bOff.col, bOff.row);
    const dirX = toPx.x - fromPx.x, dirY = toPx.y - fromPx.y;
    const segLengthPx = Math.hypot(dirX, dirY) || 1;
    const perpX = -dirY / segLengthPx, perpY = dirX / segLengthPx; // perpendicular unit
    const pitch = grid.size;

    for (const widthIdx of widthOffsets(Math.max(1, Math.round(size))))
    {
        const offsetFrom = pixelToOffset(fromPx.x + perpX * widthIdx * pitch, fromPx.y + perpY * widthIdx * pitch);
        const offsetTo = pixelToOffset(toPx.x + perpX * widthIdx * pitch, toPx.y + perpY * widthIdx * pitch);

        if (isHexGrid())
        {
            const fromCube = grid.getCube({ i: offsetFrom.row, j: offsetFrom.col });
            const toCube = grid.getCube({ i: offsetTo.row, j: offsetTo.col });

            for (const cube of cubeLineDraw(fromCube, toCube))
            {
                const cellOff = grid.getOffset(cube); out.add(`${cellOff.j},${cellOff.i}`);
            }
        }
        else
        {
            for (const cell of bresenham(offsetFrom.col, offsetFrom.row, offsetTo.col, offsetTo.row))
                out.add(`${cell.col},${cell.row}`);
        }
    }

    return out;
}

// Build the ctx-bound helpers (terrain / propagation / token-catch) from the runtime toggles.
function makeCtxHelpers(ctx)
{
    const {
        elevationAware = false, propagation = false,
        includeHidden = false, visibleOnly = false, includeSelf = false, casterToken = null,
    } = ctx || {};

    const footprint = new Set();
    const lost = new Set();

    const keepConnected = (affected, seedKeys) =>
    {
        const result = new Set();
        const visited = new Set(seedKeys);
        const queue = [...visited];

        for (const seedKey of visited)
        {
            if (affected.has(seedKey))
                result.add(seedKey);
        }

        while (queue.length)
        {
            for (const neighborKey of neighborKeys(queue.shift()))
            {
                if (visited.has(neighborKey) || !affected.has(neighborKey))
                    continue;
                visited.add(neighborKey);
                result.add(neighborKey);
                queue.push(neighborKey);
            }
        }

        return result;
    };

    const propagate = (affected, seeds) =>
    {
        for (const key of affected)
            footprint.add(key);

        if (!(elevationAware && propagation))
            return affected;

        const connected = keepConnected(affected, seeds);

        for (const key of affected)
        {
            if (!connected.has(key))
                lost.add(key);
        }

        return connected;
    };

    const originSeed = (originPt) =>
    {
        const originOff = pixelToOffset(originPt.x, originPt.y);
        return [`${originOff.col},${originOff.row}`];
    };

    const groundAt = (col, row) =>
    {
        const terrainAPI = globalThis.terrainHeightTools;
        return elevationAware && terrainAPI ? (Number(getHexGroundElevation(col, row, terrainAPI)) || 0) : 0;
    };

    const terrainBlocks = (col, row, top) =>
    {
        footprint.add(`${col},${row}`);
        return elevationAware && top > 0 && groundAt(col, row) >= top;
    };

    const trimByTerrain = (affected, top) =>
    {
        if (!elevationAware)
            return affected;

        const out = new Set();

        for (const key of affected)
        {
            const [col, row] = key.split(',').map(Number);
            footprint.add(key);
            if (!terrainBlocks(col, row, top))
                out.add(key);
        }

        return out;
    };

    const catchTokens = (affected, bandBot, bandTop, skipId = null) =>
    {
        const caught = [];

        for (const token of canvas.tokens.placeables)
        {
            if (skipId && token.id === skipId)
                continue;
            if (!includeHidden && token.document.hidden)
                continue;
            if (visibleOnly && !isTokenVisible(token))
                continue;
            if (!includeSelf && casterToken && token.id === casterToken.id)
                continue;
            if (!getOccupiedOffsets(token).some(occOff => affected.has(`${occOff.col},${occOff.row}`)))
                continue;

            if (elevationAware)
            {
                const tokenElev = Number(token.document?.elevation) || 0;
                if (!verticalOverlap(bandBot, bandTop, tokenElev, tokenElev + laTokenGameplayHeight(token.document)))
                    continue;
            }

            caught.push(token);
        }

        return caught;
    };

    // catchTokens with a per-cell 1-tall band (tilted lines).
    const catchTokensPerCell = (elevByCell, skipId = null) => catchTokensByRange(elevationAware
        ? oneHighBands(elevByCell)
        : new Map([...elevByCell.keys()].map(key => [key, { bot: -Infinity, top: Infinity }])), skipId);

    const catchTokensByRange = (rangeByCell, skipId = null) =>
    {
        const caught = [];

        for (const token of canvas.tokens.placeables)
        {
            if (skipId && token.id === skipId)
                continue;
            if (!includeHidden && token.document.hidden)
                continue;
            if (visibleOnly && !isTokenVisible(token))
                continue;
            if (!includeSelf && casterToken && token.id === casterToken.id)
                continue;

            const tokenElev = Number(token.document?.elevation) || 0;
            const tokenTop = tokenElev + laTokenGameplayHeight(token.document);

            const hit = getOccupiedOffsets(token).some(occOff =>
            {
                const span = rangeByCell.get(`${occOff.col},${occOff.row}`);
                return !!span && verticalOverlap(span.bot, span.top, tokenElev, tokenTop);
            });

            if (hit)
                caught.push(token);
        }

        return caught;
    };

    const reached = new Map();

    const reach = (key, bot, top) =>
    {
        const span = reached.get(key);

        if (span)
        {
            span.bot = Math.min(span.bot, bot);
            span.top = Math.max(span.top, top);
        }
        else
            reached.set(key, { bot, top });
    };

    return { elevationAware, propagate, originSeed, groundAt, terrainBlocks, trimByTerrain, catchTokens, catchTokensPerCell, catchTokensByRange, reach, reached, footprint, lost };
}

function blast(centerPt, radius, areaElev, ctxHelpers)
{
    const areaTop = areaElev + radius;
    const areaBot = areaElev - radius; // reach radius above and below, like burst

    const flat = getInRangeOffsets(centerPt, radius, { includeSelf: true, elevationAware: false });

    let affected = ctxHelpers.elevationAware && areaTop > 0
        ? getInRangeOffsets({ x: centerPt.x, y: centerPt.y, elevation: areaElev }, radius, { includeSelf: true, elevationAware: true })
        : flat;

    for (const key of flat)
        ctxHelpers.reach(key, areaBot, areaTop);

    affected = ctxHelpers.trimByTerrain(affected, areaTop);
    affected = ctxHelpers.propagate(affected, ctxHelpers.originSeed(centerPt));
    return { caught: ctxHelpers.catchTokens(affected, areaBot, areaTop), affected, elevBot: areaBot, elevTop: areaTop };
}

function burst(hostToken, radius, ctxHelpers)
{
    const tokenElev = Number(hostToken?.document?.elevation) || 0;
    const burstTop = tokenElev + radius;
    const burstBot = tokenElev - radius;
    const flat = getInRangeOffsets(hostToken, radius, { includeSelf: false, elevationAware: false });
    let affected = ctxHelpers.elevationAware && burstTop > 0 ? getInRangeOffsets(hostToken, radius, { includeSelf: false, elevationAware: true }) : flat;

    for (const key of flat)
        ctxHelpers.reach(key, burstBot, burstTop);

    affected = ctxHelpers.trimByTerrain(affected, burstTop);
    affected = ctxHelpers.propagate(affected, getOccupiedOffsets(hostToken).map(occOff => `${occOff.col},${occOff.row}`));
    return { caught: ctxHelpers.catchTokens(affected, burstBot, burstTop, hostToken.id), affected, hostElev: tokenElev, elevBot: burstBot, elevTop: burstTop };
}

function coneFootprint(centerPt, radius, areaElev, rotation, ctxHelpers, seen = null)
{
    const areaTop = areaElev + radius;
    const affected = new Set();

    if (isHexGrid())
    {
        /** @type {any} */
        const grid = canvas.grid;
        const srcOff = pixelToOffset(centerPt.x, centerPt.y);
        const cursorCube = grid.getCube({ i: srcOff.row, j: srcOff.col });
        const dirDeg = (Number(rotation) || 0) * CONE_STEP_DEG;
        const offAxis = (((dirDeg % 60) + 60) % 60) > 1e-9;
        const effRadius = offAxis ? radius + 1 : radius;
        const angleRad = dirDeg * Math.PI / 180;
        const forwardX = Math.cos(angleRad), forwardY = Math.sin(angleRad);
        const lateralX = -Math.sin(angleRad), lateralY = Math.cos(angleRad);
        const searchRadius = Math.ceil(effRadius) + 1;
        const candidateCells = [];

        for (let q = -searchRadius; q <= searchRadius; q++)
        {
            for (let r = -searchRadius; r <= searchRadius; r++)
            {
                const s = -q - r;
                if (Math.max(Math.abs(q), Math.abs(r), Math.abs(s)) > searchRadius)
                    continue;

                const axialX = q + 0.5 * r;
                const axialY = (Math.sqrt(3) / 2) * r;
                const forward = axialX * forwardX + axialY * forwardY;
                const lateral = axialX * lateralX + axialY * lateralY;
                const cubeDist = (Math.abs(q) + Math.abs(r) + Math.abs(s)) / 2;

                if (forward <= 1e-9 || cubeDist > effRadius + 1e-9)
                    continue;
                if (Math.abs(lateral) > CONE_HALF_SLOPE * forward + 1e-9)
                    continue;
                candidateCells.push({ q, r, s, cubeDist, forward });
            }
        }

        if (candidateCells.length)
        {
            let originCell = candidateCells[0];

            for (const cand of candidateCells)
            {
                if (cand.cubeDist < originCell.cubeDist || (cand.cubeDist === originCell.cubeDist && cand.forward > originCell.forward))
                    originCell = cand;
            }

            for (const cand of candidateCells)
            {
                const cellOff = grid.getOffset({
                    q: cursorCube.q + (cand.q - originCell.q),
                    r: cursorCube.r + (cand.r - originCell.r),
                    s: cursorCube.s + (cand.s - originCell.s),
                });

                const cellCol = cellOff.j, cellRow = cellOff.i;
                seen?.add(`${cellCol},${cellRow}`);
                if (ctxHelpers.terrainBlocks(cellCol, cellRow, areaTop))
                    continue;
                affected.add(`${cellCol},${cellRow}`);
            }
        }
    }
    else
    {
        const TAU = 2 * Math.PI;
        const HALF_ANGLE = Math.PI / 6;
        const rotRad = (Number(rotation) || 0) * (CONE_STEP_DEG * Math.PI / 180);

        const flat = getInRangeOffsets({ x: centerPt.x, y: centerPt.y }, radius, { includeSelf: false, elevationAware: false });

        const inRange = ctxHelpers.elevationAware && areaTop > 0
            ? getInRangeOffsets({ x: centerPt.x, y: centerPt.y, elevation: areaElev }, radius, { includeSelf: false, elevationAware: true })
            : flat;

        for (const key of flat)
        {
            const [col, row] = key.split(',').map(Number);
            const cellCenter = getHexCenter(col, row);
            const cellAngle = Math.atan2(cellCenter.y - centerPt.y, cellCenter.x - centerPt.x);
            let deltaAngle = (cellAngle - rotRad) % TAU;

            if (deltaAngle > Math.PI)
                deltaAngle -= TAU;
            else if (deltaAngle < -Math.PI)
                deltaAngle += TAU;
            if (Math.abs(deltaAngle) > HALF_ANGLE)
                continue;
            seen?.add(key);
            if (!inRange.has(key) || ctxHelpers.terrainBlocks(col, row, areaTop))
                continue;
            affected.add(key);
        }
    }

    return affected;
}

function conePatch(width, apexCell, dir)
{
    const apexPt = getHexCenter(apexCell.col, apexCell.row);
    const along = (point) => (point.x - apexPt.x) * dir.x + (point.y - apexPt.y) * dir.y;
    const corners = _cellCorners(apexCell.col, apexCell.row);
    const center = width % 2 ? apexPt : corners.reduce((best, point) => (along(point) > along(best) ? point : best), corners[0]);
    const half = width / 2 + 1e-6;
    const reach = Math.ceil(half) + 1;
    const hex = isHexGrid();
    const cells = [];

    for (let dc = -reach; dc <= reach; dc++)
    {
        for (let dr = -reach; dr <= reach; dr++)
        {
            const col = apexCell.col + dc;
            const row = apexCell.row + dr;
            const point = getHexCenter(col, row);
            const dx = (point.x - center.x) / canvas.grid.size;
            const dy = (point.y - center.y) / canvas.grid.size;

            if (hex ? Math.hypot(dx, dy) <= half : Math.max(Math.abs(dx), Math.abs(dy)) <= half)
                cells.push(`${col},${row}`);
        }
    }

    return cells;
}

function coneLevels(centerPt, radius, areaElev, rotation, ctxHelpers, aim, firer)
{
    const rangeByCell = new Map();
    const angle = coneRestRad() + (Number(rotation) || 0) * CONE_STEP_DEG * Math.PI / 180;
    const dir = { x: Math.cos(angle), y: Math.sin(angle) };

    const addLevel = (key, level, live = true) =>
    {
        const [col, row] = key.split(',').map(Number);
        ctxHelpers.reach(key, level, level + 1);

        if (!live || level < ctxHelpers.groundAt(col, row))
            return;

        const span = rangeByCell.get(key);

        if (span)
        {
            span.bot = Math.min(span.bot, level);
            span.top = Math.max(span.top, level + 1);
        }
        else
            rangeByCell.set(key, { bot: level, top: level + 1 });
    };

    if (isVerticalConeAim(aim))
    {
        const apexCell = firer ? getTokenCenterOffset(firer) : pixelToOffset(centerPt.x, centerPt.y);
        const firerHeight = firer ? laTokenGameplayHeight(firer.document) : 0;

        for (let distance = 1; distance <= radius; distance++)
        {
            let level = aim === 'down' ? areaElev - distance + 1 : areaElev + distance - 1;
            if (firer)
                level = aim === 'down' ? areaElev - distance : areaElev + firerHeight - 1 + distance;

            for (const key of conePatch(distance, apexCell, dir))
                addLevel(key, level);
        }
    }
    else
    {
        const originCell = pixelToOffset(centerPt.x, centerPt.y);
        const firstStep = isHexGrid() ? 1 : 0;
        const seen = new Set();
        const open = coneFootprint(centerPt, radius, areaElev, rotation, ctxHelpers, seen);

        const levelsOf = (key) =>
        {
            const [col, row] = key.split(',').map(Number);
            const distance = offsetDistance(originCell, { col, row }) + firstStep;
            const below = Math.floor((distance - 1) / 2);
            return { low: areaElev - below, high: areaElev + distance - 1 - below };
        };

        for (const key of seen)
        {
            if (levelsOf(key).high + 1 <= 0)
                open.add(key);
        }

        const footprint = ctxHelpers.propagate(open, ctxHelpers.originSeed(centerPt));

        for (const key of seen)
        {
            const { low, high } = levelsOf(key);

            for (let level = low; level <= high; level++)
                addLevel(key, level, footprint.has(key));
        }
    }

    const spans = [...rangeByCell.values()];

    return {
        caught: ctxHelpers.catchTokensByRange(rangeByCell, firer?.id ?? null),
        affected: new Set(rangeByCell.keys()),
        rangeByCell,
        elevBot: spans.length ? Math.min(...spans.map(span => span.bot)) : areaElev,
        elevTop: spans.length ? Math.max(...spans.map(span => span.top)) : areaElev + 1,
        coneAim: aim,
        coneSize: radius,
        coneFirer: firer,
        coneDir: dir,
    };
}

function cone(centerPt, radius, areaElev, rotation, ctxHelpers, aim = 'flat', firer = null)
{
    if (ctxHelpers.elevationAware)
        return coneLevels(centerPt, radius, areaElev, rotation, ctxHelpers, aim, isVerticalConeAim(aim) ? firer : null);

    const areaTop = areaElev + radius;
    const areaBot = areaElev - radius;
    const affected = ctxHelpers.propagate(coneFootprint(centerPt, radius, areaElev, rotation, ctxHelpers), ctxHelpers.originSeed(centerPt));
    return { caught: ctxHelpers.catchTokens(affected, areaBot, areaTop), affected, elevBot: areaBot, elevTop: areaTop };
}

function steepLine({ centerPt, srcOff, endOff, radius }, areaElev, size, ctxHelpers, tilt)
{
    const sign = Math.sign(tilt);
    const base = Math.round(areaElev);
    const fromPx = getHexCenter(srcOff.col, srcOff.row);
    const fullPx = getHexCenter(endOff.col, endOff.row);
    const shrink = (2 * radius - Math.abs(tilt)) / radius;
    const shortOff = pixelToOffset(fromPx.x + (fullPx.x - fromPx.x) * shrink, fromPx.y + (fullPx.y - fromPx.y) * shrink);
    const across = offsetDistance(srcOff, shortOff);
    const toPx = getHexCenter(shortOff.col, shortOff.row);
    const axisDx = toPx.x - fromPx.x;
    const axisDy = toPx.y - fromPx.y;
    const axisLenSqPx = (axisDx * axisDx + axisDy * axisDy) || 1;
    const stepsByColumn = new Map();

    for (let step = 0; step <= radius; step++)
    {
        const column = across ? Math.round(step * across / radius) : 0;
        const steps = stepsByColumn.get(column);

        if (steps)
            steps.last = step;
        else
            stepsByColumn.set(column, { first: step, last: step });
    }

    let cells = [...lineCells(srcOff, shortOff, size)];

    if (!across)
    {
        const fullLength = Math.hypot(fullPx.x - fromPx.x, fullPx.y - fromPx.y) || 1;
        const perpX = -(fullPx.y - fromPx.y) / fullLength;
        const perpY = (fullPx.x - fromPx.x) / fullLength;

        cells = widthOffsets(Math.max(1, Math.round(size))).map(widthIdx =>
        {
            const cell = pixelToOffset(fromPx.x + perpX * widthIdx * canvas.grid.size, fromPx.y + perpY * widthIdx * canvas.grid.size);
            return `${cell.col},${cell.row}`;
        });
    }

    const rangeByCell = new Map();
    const underground = new Set();

    for (const key of cells)
    {
        const [col, row] = key.split(',').map(Number);
        const cellCenter = getHexCenter(col, row);
        const axisFrac = Math.min(1, Math.max(0, ((cellCenter.x - fromPx.x) * axisDx + (cellCenter.y - fromPx.y) * axisDy) / axisLenSqPx));
        const steps = stepsByColumn.get(Math.round(axisFrac * across));

        if (!steps)
            continue;

        const low = base + Math.min(sign * steps.first, sign * steps.last);
        const high = base + Math.max(sign * steps.first, sign * steps.last);
        let bot = low;
        ctxHelpers.reach(key, low, high + 1);

        while (bot <= high && ctxHelpers.groundAt(col, row) >= bot + 1)
            bot++;

        if (bot <= high)
            rangeByCell.set(key, { bot, top: high + 1 });
        else if (high + 1 <= 0)
            underground.add(key);
    }

    const connected = ctxHelpers.propagate(new Set([...rangeByCell.keys(), ...underground]), ctxHelpers.originSeed(centerPt));
    const affected = new Set([...connected].filter(key => rangeByCell.has(key)));

    for (const key of rangeByCell.keys())
    {
        if (!affected.has(key))
            rangeByCell.delete(key);
    }

    const elevByCell = new Map([...rangeByCell].map(([key, span]) => [key, sign > 0 ? span.top - 1 : span.bot]));
    const spans = [...rangeByCell.values()];
    const fullLength = Math.hypot(fullPx.x - fromPx.x, fullPx.y - fromPx.y) || 1;

    return {
        caught: ctxHelpers.catchTokensByRange(rangeByCell),
        affected,
        elevByCell,
        rangeByCell,
        lineDir: { x: (fullPx.x - fromPx.x) / fullLength, y: (fullPx.y - fromPx.y) / fullLength },
        elevBot: spans.length ? Math.min(...spans.map(span => span.bot)) : base,
        elevTop: spans.length ? Math.max(...spans.map(span => span.top)) - 1 : base,
    };
}

function line(centerPt, length, areaElev, rotation, size, ctxHelpers, tilt = 0)
{
    // origin counts as the first cell, so a Line N spans N cells (origin..N-1), not N+1.
    const radius = Math.max(0, Math.round(length) - 1);
    const srcOff = pixelToOffset(centerPt.x, centerPt.y);

    if (radius === 0)
    {
        // Length 1 = single origin cell (a point). No ring, no rotation, no axis.
        const originKey = `${srcOff.col},${srcOff.row}`;
        const elev = Math.round(areaElev);
        let affected = new Set();
        ctxHelpers.reach(originKey, elev, elev + 1);

        if (!ctxHelpers.terrainBlocks(srcOff.col, srcOff.row, elev + 1))
            affected.add(originKey);
        affected = ctxHelpers.propagate(affected, ctxHelpers.originSeed(centerPt));
        const elevByCell = new Map();
        if (affected.has(originKey))
            elevByCell.set(originKey, elev);
        return {
            caught: ctxHelpers.catchTokensPerCell(elevByCell),
            affected,
            elevByCell,
            elevBot: elev,
            elevTop: elev,
        };
    }

    const ring = restOrderedRing(srcOff, radius);
    const endOff = ring[((Math.round(rotation) % ring.length) + ring.length) % ring.length];
    const steepTilt = Math.max(-2 * radius, Math.min(2 * radius, Math.round(tilt)));

    if (ctxHelpers.elevationAware && Math.abs(steepTilt) > radius)
        return steepLine({ centerPt, srcOff, endOff, radius }, areaElev, size, ctxHelpers, steepTilt);

    // Each cell's elevation = areaElev..areaElev+tilt by its fraction along the origin->end axis.
    const fromPx = getHexCenter(srcOff.col, srcOff.row);
    const toPx = getHexCenter(endOff.col, endOff.row);
    const axisDx = toPx.x - fromPx.x, axisDy = toPx.y - fromPx.y;
    const axisLenSqPx = (axisDx * axisDx + axisDy * axisDy) || 1;
    const elevByCell = new Map();
    let affected = new Set();

    for (const key of lineCells(srcOff, endOff, size))
    {
        const [col, row] = key.split(',').map(Number);
        const cellCenter = getHexCenter(col, row);
        const axisFrac = Math.min(1, Math.max(0, ((cellCenter.x - fromPx.x) * axisDx + (cellCenter.y - fromPx.y) * axisDy) / axisLenSqPx));
        const elev = Math.round(areaElev + tilt * axisFrac);
        ctxHelpers.reach(key, elev, elev + 1);

        if (ctxHelpers.terrainBlocks(col, row, elev + 1))
            continue;
        affected.add(key);
        elevByCell.set(key, elev);
    }

    affected = ctxHelpers.propagate(affected, ctxHelpers.originSeed(centerPt));

    for (const key of [...elevByCell.keys()])
    {
        if (!affected.has(key))
            elevByCell.delete(key);
    }

    const axisLength = Math.sqrt(axisLenSqPx);

    return {
        caught: ctxHelpers.catchTokensPerCell(elevByCell),
        affected,
        elevByCell,
        lineDir: { x: axisDx / axisLength, y: axisDy / axisLength },
        elevBot: Math.min(areaElev, areaElev + tilt),
        elevTop: Math.max(areaElev, areaElev + tilt),
    };
}

/**
 * Compute an AoE's affected cells + caught tokens. elevBot/elevTop are the vertical band it covers.
 * @param {{pattern:string, centerPt?:{x:number,y:number}, hostToken?:any, areaRange:number, size?:number, rotation?:number, areaElev?:number, tilt?:number, coneAim?:string, coneFirer?:any}} opts
 * @param {{elevationAware?:boolean, propagation?:boolean, includeHidden?:boolean, visibleOnly?:boolean, includeSelf?:boolean, casterToken?:any}} [ctx]
 * @returns {{caught:any[], affected:Set<string>, hostElev?:number, elevBot:number, elevTop:number, elevByCell?:Map<string,number>, rangeByCell?:Map<string,{bot:number,top:number}>, dropped?:Map<string,{bot:number,top:number}>, coneAim?:string, coneSize?:number, coneFirer?:any, coneDir?:{x:number,y:number}, lineDir?:{x:number,y:number}}}
 */
export function computeArea(opts, ctx = {})
{
    const { pattern, centerPt, hostToken = null, areaRange, size = 1, rotation = 0, areaElev = 0, tilt = 0, coneAim = 'flat', coneFirer = null } = opts;
    const ctxHelpers = makeCtxHelpers(ctx);

    const result = (() =>
    {
        switch (pattern)
        {
            case 'burst': return burst(hostToken, areaRange, ctxHelpers);
            case 'cone':  return cone(centerPt, areaRange, areaElev, rotation, ctxHelpers, coneAim, coneFirer);
            case 'line':  return line(centerPt, areaRange, areaElev, rotation, size, ctxHelpers, tilt);
            case 'blast':
            default:      return blast(centerPt, areaRange, areaElev, ctxHelpers);
        }
    })();

    result.footprint = ctxHelpers.footprint;
    result.lost = ctxHelpers.lost;
    result.dropped = new Map([...ctxHelpers.reached].filter(([key]) => !result.affected.has(key)));
    return result;
}
