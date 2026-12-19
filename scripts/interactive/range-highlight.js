import { isHexGrid, getHexCenter, pixelToOffset, getOccupiedOffsets, getInRangeOffsets, getOriginElevation, offsetDistance, verticallyInRange, isElevationCheckActive } from "../combat/grid-helpers.js";
import { getModuleSetting } from "../tools/settings-utils.js";
import { mixColor } from "../tools/color-utils.js";
import { gridScale } from "../tools/canvas-utils.js";
import { awaitMovementSettled } from "../movement/move-api.js";
import { RANGE_GLOW, RANGE_PULSE_STYLE } from "./canvas-palette.js";
import { destroyGraphics, addGraphicsBelowTokens, addGraphicsAboveTokens, _paintCells, drawDashedEdges, _perimeterEdges } from "./canvas-primitives.js";
import { _cellCorners, _cellColRow, _cellOnMap, withPulseFilterScope, makePulseCellFilter, _effectiveOrigin } from "./pulse-los-filter.js";
import { isoRangeReachActive, isoPulseBottom, isoGroundPulse, isoRangeForcefield, isoTokenLayer, paintRangeForcefield, paintRangeCurtains, paintRangeCutEdges, paintIsoScan } from "./iso-volume.js";

// debug: outline-only range pulse, no fill/grid/wave.
const _OUTLINE_ONLY = false;

const INSET_TILE_SCALE = 0.8;
const BRACKET_TICK_FRACTION = 0.26;
const BLOOM_STEP_MS = 90;
const BLOOM_RISE_MS = 420;
// Crest shine: the resting core is pulled toward the source color, a wider white core fades in at peak.
const HOT_CORE_COOL_MIX = 0.55;
const HOT_CORE_WIDTH_MUL = 1.8;
const HOT_CORE_CURVE = 1.7;
const BLOOM_REST_LEVEL = 0.34;
const BLOOM_CREST = 0.55;
// The repeating motion waits this long after a bloom finishes before starting the next one.
const WAVE_REST_MS = 1000;
const FLASH_MAX_ALPHA = 1;

/** Standard range-pulse teardown: drop the wave ticker, destroy the highlight + pulse graphics. */
export function teardownRangePulse(wavePulse, rangeHighlight, pulseGraphic)
{
    if (wavePulse)
    {
        canvas.app.ticker.remove(wavePulse);
        wavePulse.dispose?.();
    }

    destroyGraphics(rangeHighlight);
    destroyGraphics(pulseGraphic);
}

/** Group cells by min distance from any origin offset. Skips dist 0 unless keepOrigin. */
export function _groupCellsByDistance(originOffsets, cellKeys, keepOrigin = false)
{
    const byDist = new Map();

    for (const key of cellKeys)
    {
        const [col, row] = key.split(',').map(Number);
        let minDist = Infinity;

        for (const originOffset of originOffsets)
        {
            const dist = offsetDistance(originOffset, { col, row });

            if (dist < minDist)
                minDist = dist;
        }

        if (minDist === 0 && !keepOrigin)
            continue;
        if (!byDist.has(minDist))
            byDist.set(minDist, []);
        byDist.get(minDist).push({ col, row });
    }

    return byDist;
}

// Client-tunable thickness multiplier for the wave line + its black outline (Colors tab).
function _rangePulseWidthMul()
{
    return Number(getModuleSetting('rangePulseLineWidth')) || 1;
}

function _rangePulseSetting(settingKey, fallback)
{
    return String(getModuleSetting(settingKey) || fallback);
}

// Cells shrunk toward their own center, so neighbours stop sharing edges.
function _paintCellsInset(graphic, cells, scale, levelOf = null)
{
    for (const cell of cells)
    {
        const { col, row } = _cellColRow(cell);
        const lift = levelOf ? levelOf(col, row).lift : { x: 0, y: 0 };
        const center = getHexCenter(col, row);
        const points = [];
        for (const vertex of _cellCorners(col, row))
            points.push(center.x + (vertex.x - center.x) * scale + lift.x, center.y + (vertex.y - center.y) * scale + lift.y);
        graphic.drawPolygon(points);
    }
}

// Short ticks at each cell corner, the honeycomb read on a fraction of the ink.
function _paintCellBrackets(graphic, cells, frac, levelOf = null)
{
    for (const cell of cells)
    {
        const { col, row } = _cellColRow(cell);
        const lift = levelOf ? levelOf(col, row).lift : { x: 0, y: 0 };
        const corners = _cellCorners(col, row).map(corner => ({ x: corner.x + lift.x, y: corner.y + lift.y }));

        for (let index = 0; index < corners.length; index++)
        {
            const start = corners[index];
            const end = corners[(index + 1) % corners.length];
            const dx = end.x - start.x;
            const dy = end.y - start.y;
            graphic.moveTo(start.x, start.y);
            graphic.lineTo(start.x + dx * frac, start.y + dy * frac);
            graphic.moveTo(end.x, end.y);
            graphic.lineTo(end.x - dx * frac, end.y - dy * frac);
        }
    }
}

// Grid Line Opacity retired 2026-09-12, static grid lines stay off.
// Restore: return baseAlpha ? _rangePulseOpacity('rangePulseLineOpacity') : 0;
export function _staticGridAlpha(baseAlpha)
{
    return 0;
}

/** Speed multiplier shared by the continuous wave and the one shot bloom. */
function _rangePulseSpeed()
{
    try
    {
        const speed = Number(getModuleSetting('rangePulseSpeed'));
        return Number.isFinite(speed) && speed > 0 ? speed : 1;
    }
    catch
    {
        return 1;
    }
}

// Colors tab opacity sliders.
function _rangePulseOpacity(settingKey)
{
    try
    {
        const opacity = Number(getModuleSetting(settingKey));
        return Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : 1;
    }
    catch
    {
        return 1;
    }
}

/** Wave-pulse tick for canvas.app.ticker.add(...). */
export function _makeRangePulseTick(pulseGraphic, hexesByDist, range, opts = {})
{
    const {
        color = 0x929292,
        lineColor = 0xFFFFFF,
        peakAlpha = 0.1,
        baseAlpha = 0.00,
        baseLineAlpha = 0.00,
        lineWidth = 1.2,
        lineAlphaMul = 6,
        originToken = null,
        glowColor = RANGE_GLOW.manual,
        los = false,
        freeRange = 0,
    } = opts;

    const groundPulse = opts.groundPulse !== undefined ? opts.groundPulse : originToken && (() => (isoRangeReachActive() ? isoGroundPulse(isoPulseBottom(_effectiveOrigin(originToken), range)) : null));
    const tokenInside = opts.tokenInside !== undefined ? opts.tokenInside : originToken && ((token) => _verticallyInReach(token, [[_effectiveOrigin(originToken), range]]));

    const forcefield = opts.forcefield !== undefined ? opts.forcefield : originToken && ((cells) =>
    {
        if (!isoRangeReachActive())
            return [];

        const origin = _effectiveOrigin(originToken);
        return [isoRangeForcefield(origin, range, cells, getInRangeOffsets(origin, range, { includeSelf: true, elevationAware: false }))];
    });

    let scanShapes = [];
    let scanG = null;
    let scanAbove = null;
    let scanLayers = [];

    const speedMul = _rangePulseSpeed();
    const scale = gridScale(); // line widths are calibrated on a 100px grid
    const widthMul = _rangePulseWidthMul();
    const opacityMul = _rangePulseOpacity('rangePulseWaveOpacity');
    const pulseStyle = _rangePulseSetting('rangePulseStyle', 'inset');
    const pulseMotion = _rangePulseSetting('rangePulseMotion', 'bloom');
    const bloomStagger = BLOOM_STEP_MS / speedMul;
    const bloomRise = BLOOM_RISE_MS / speedMul;
    const coolCoreColor = glowColor === null ? lineColor : mixColor(lineColor, glowColor, HOT_CORE_COOL_MIX);
    let bloomStart = performance.now();
    let maxRingDist = 0;
    // Additive copy of the token art: tint only multiplies, so brightening to white needs its own sprite.
    const flashLayer = new PIXI.Container();
    addGraphicsAboveTokens(flashLayer);
    const flashes = [];

    const clearFlashes = () =>
    {
        for (const flash of flashes)
            destroyGraphics(flash.sprite);
        flashes.length = 0;
    };

    const buildFlashes = (ringOfCell) =>
    {
        clearFlashes();

        for (const token of canvas.tokens?.placeables ?? [])
        {
            const texture = token.mesh?.texture;
            if (!texture || !token.visible)
                continue;

            let ringDist = null;

            for (const offset of getOccupiedOffsets(token))
            {
                const cellRing = ringOfCell.get(`${offset.col},${offset.row}`);
                if (cellRing !== undefined && (ringDist === null || cellRing < ringDist))
                    ringDist = cellRing;
            }

            if (ringDist === null || (isoRangeReachActive() && tokenInside && !tokenInside(token)))
                continue;

            const sprite = new PIXI.Sprite(texture);
            sprite.eventMode = 'none';
            sprite.blendMode = PIXI.BLEND_MODES.ADD;
            sprite.alpha = 0;
            sprite.visible = false;
            flashLayer.addChild(sprite);
            flashes.push({ token, sprite, ringDist });
        }
    };

    const lineW = Math.max(Math.min(1, widthMul), lineWidth * scale * widthMul);
    const glowW = lineW + Math.max(Math.min(1, widthMul), 1.5 * scale * widthMul);
    const haloW = glowColor === null ? lineW + Math.max(Math.min(1, widthMul), scale * widthMul) : glowW + Math.max(Math.min(1, widthMul), scale * widthMul);
    // Rings prepainted once into child Graphics; per-frame work is alpha-only (no re-tessellation).
    const ringGraphics = new Map();
    // Brackets are open paths, so they can't be filled.
    const closedShape = pulseStyle !== 'bracket';

    let levelOf = null;

    const paintShape = (ringG, ringCells) =>
    {
        if (pulseStyle === 'bracket')
            _paintCellBrackets(ringG, ringCells, BRACKET_TICK_FRACTION, levelOf);
        else
            _paintCellsInset(ringG, ringCells, INSET_TILE_SCALE, levelOf);
    };

    const paintRingGraphic = (ringCells, floating = false) =>
    {
        const ringG = new PIXI.Graphics();
        // dark halo under the bright pulse line so the wave reads on light + dark maps
        ringG.lineStyle(haloW, 0x000000, 1);
        paintShape(ringG, ringCells);

        if (glowColor !== null)
        {
            ringG.lineStyle(glowW, glowColor, 1);
            paintShape(ringG, ringCells);
        }

        ringG.lineStyle(lineW, coolCoreColor, 1);
        if (closedShape)
            ringG.beginFill(color, 1 / Math.max(1, lineAlphaMul));
        paintShape(ringG, ringCells);
        if (closedShape)
            ringG.endFill();

        // Second core, cross-faded in at the crest, so the line runs white hot without a repaint.
        const hotG = new PIXI.Graphics();
        hotG.lineStyle(lineW * HOT_CORE_WIDTH_MUL, lineColor, 1);
        paintShape(hotG, ringCells);
        hotG.alpha = 0;
        ringG.addChild(hotG);
        ringG.laHotCore = hotG;
        /** @type {any} */ (ringG).laFloating = floating;
        ringG.alpha = 0;
        ringG.visible = false;
        pulseGraphic.addChild(ringG);
        return ringG;
    };

    const buildRings = (rings) =>
    {
        for (const child of pulseGraphic.removeChildren())
            child.destroy({ children: true });
        ringGraphics.clear();
        clearFlashes();
        scanShapes = [];
        scanG = null;
        destroyGraphics(scanAbove);
        scanAbove = null;
        scanLayers = [];
        bloomStart = performance.now();
        maxRingDist = 0;
        if (_OUTLINE_ONLY)
            return;

        // rebuilt per pass so a moved origin re-tests against fresh vision
        const cellFilter = makePulseCellFilter(originToken, { los, freeRange });
        const ringOfCell = new Map();
        levelOf = groundPulse ? groundPulse() : null;
        const forcefieldCells = levelOf && forcefield ? forcefield : null;
        const allKept = [];

        const paintRing = (ringCells) =>
        {
            if (!levelOf)
                return [paintRingGraphic(ringCells)];

            const onSurface = (cell) => levelOf(_cellColRow(cell).col, _cellColRow(cell).row).surface;
            const surface = ringCells.filter(onSurface);
            const floating = forcefieldCells ? [] : ringCells.filter(cell => !onSurface(cell));
            return [surface.length ? paintRingGraphic(surface) : null, floating.length ? paintRingGraphic(floating, true) : null].filter(Boolean);
        };

        const finishBuild = (keptCells) =>
        {
            buildFlashes(ringOfCell);
            if (!forcefieldCells)
                return;
            scanShapes = forcefieldCells(keptCells.map(cell => `${_cellColRow(cell).col},${_cellColRow(cell).row}`));
            if (!scanShapes.length)
                return;
            scanG = new PIXI.Graphics();
            pulseGraphic.addChild(scanG);
            scanAbove = new PIXI.Graphics();
            flashLayer.addChild(scanAbove);
            scanLayers = scanShapes.map(shape => isoTokenLayer(shape, scanAbove));
        };

        const recordCells = (cells, ringDist) =>
        {
            for (const cell of cells)
            {
                const { col, row } = _cellColRow(cell);
                ringOfCell.set(`${col},${row}`, ringDist);
            }
        };

        const originKeys = new Set((rings.get(0) ?? []).map(cell => `${cell.col},${cell.row}`));

        if (range <= 1)
        {
            const ringCells = [];
            for (const cells of rings.values())
                ringCells.push(...cells);

            const kept = cellFilter(ringCells);

            if (kept.length)
            {
                ringGraphics.set(0, paintRing(kept));
                recordCells(kept.filter(cell => !originKeys.has(`${_cellColRow(cell).col},${_cellColRow(cell).row}`)), 0);
            }

            finishBuild(kept);
            return;
        }

        for (const [ringDist, ringCells] of rings)
        {
            const kept = cellFilter(ringCells);

            if (kept.length)
            {
                ringGraphics.set(ringDist, paintRing(kept));
                allKept.push(...kept);
                if (ringDist > 0)
                    recordCells(kept, ringDist);
                if (ringDist > maxRingDist)
                    maxRingDist = ringDist;
            }
        }

        finishBuild(allKept);
    };

    const setRingAlpha = (ringG, waveAlpha, heat = 0) =>
    {
        const alpha = Math.min(1, baseAlpha + baseLineAlpha + waveAlpha * lineAlphaMul) * opacityMul;
        ringG.alpha = alpha;
        ringG.visible = alpha > 0.001;
        if (ringG.laHotCore && !ringG.laHotCore.destroyed)
            ringG.laHotCore.alpha = Math.pow(Math.max(0, Math.min(1, heat)), HOT_CORE_CURVE);
    };

    buildRings(hexesByDist);
    let lastKey = _originPosKey(originToken);
    const motionGate = _makeMotionGate();

    const tick = () =>
    {
        if (pulseGraphic.destroyed)
        {
            clearFlashes();
            destroyGraphics(flashLayer);
            return;
        }

        if (_OUTLINE_ONLY)
            return;

        if (lastKey !== null)
        {
            const key = _originPosKey(originToken);

            if (key !== lastKey && motionGate.ready())
            {
                lastKey = key;
                const effectiveOrigin = _effectiveOrigin(originToken);
                buildRings(_groupCellsByDistance(
                    getOccupiedOffsets(effectiveOrigin),
                    getInRangeOffsets(effectiveOrigin, range, { includeSelf: true }),
                    isoRangeReachActive()
                ));
                _scheduleSettledRebuild(originToken, () =>
                {
                    lastKey = '__resettle__';
                    motionGate.forceNext();
                });
            }
        }

        const now = performance.now();
        // rings rise from the origin outward and stay up; 'bloom' crests once, the repeat mode crests again after a rest
        const elapsed = now - bloomStart;
        const sweepMs = maxRingDist * bloomStagger + bloomRise;

        const crestElapsed = pulseMotion === 'bloom'
            ? elapsed
            : elapsed % (sweepMs + WAVE_REST_MS / speedMul);

        for (const [ringDist, group] of ringGraphics)
        {
            const ringStart = ringDist * bloomStagger;
            const risen = Math.max(0, Math.min(1, (elapsed - ringStart) / bloomRise));
            const eased = risen * risen * (3 - 2 * risen);
            const crestPhase = Math.max(0, Math.min(1, (crestElapsed - ringStart) / bloomRise));
            const crest = Math.sin(crestPhase * Math.PI) * BLOOM_CREST;

            for (const ringG of group)
            {
                if (ringG.destroyed)
                    continue;
                if (scanG)
                    setRingAlpha(ringG, peakAlpha * eased * BLOOM_REST_LEVEL, 0);
                else
                    setRingAlpha(ringG, peakAlpha * ((ringG.laFloating ? 0 : eased * BLOOM_REST_LEVEL) + crest), crest / BLOOM_CREST);
            }
        }

        if (scanG && !scanG.destroyed)
        {
            const front = (crestElapsed - bloomRise / 2) / bloomStagger;
            scanG.clear();
            scanAbove?.clear();
            if (scanAbove)
                scanAbove.alpha = pulseGraphic.worldAlpha ?? 1;
            scanShapes.forEach((shape, index) => paintIsoScan(scanG, shape, front, { color: glowColor ?? lineColor, alpha: opacityMul, edgeAlpha: _rangePulseOpacity('rangePulseEdgeOpacity'), layer: scanLayers[index] ?? null }));
        }

        for (const { token, sprite, ringDist } of flashes)
        {
            if (sprite.destroyed)
                continue;

            const mesh = token.mesh;

            if (!mesh || token.destroyed || !token.visible)
            {
                sprite.visible = false;
                continue;
            }

            const crestPhase = Math.max(0, Math.min(1, (crestElapsed - ringDist * bloomStagger) / bloomRise));
            const strength = Math.sin(crestPhase * Math.PI) * FLASH_MAX_ALPHA;
            sprite.alpha = strength;
            sprite.visible = strength > 0.001;
            if (!sprite.visible)
                continue;
            // copy the mesh transform verbatim: same texture, so anchor and signed scale line it up exactly
            sprite.position.set(mesh.position.x, mesh.position.y);
            sprite.anchor.set(mesh.anchor?.x ?? 0.5, mesh.anchor?.y ?? 0.5);
            sprite.rotation = mesh.rotation ?? 0;
            sprite.scale.set(mesh.scale?.x ?? 1, mesh.scale?.y ?? 1);
        }
    };

    // the ticker is removed before the graphic is destroyed, so the flashes need their own teardown
    tick.dispose = () =>
    {
        clearFlashes();
        destroyGraphics(flashLayer);
    };

    return tick;
}

// End-of-move caches settle after the last animation frame; force one rebuild past that point.
function _scheduleSettledRebuild(origin, forceRebuild)
{
    const doc = _effectiveOrigin(origin)?.document;
    if (!doc)
        return;
    if (!doc.object?.movementAnimationPromise && doc.movement?.state !== 'pending')
        return;
    awaitMovementSettled(doc).then(forceRebuild);
}

const MOTION_REBUILD_FRAMES = 15;

// A rebuild mid-drag costs a full LOS pass, so gate them; the settled rebuild still lands the final position.
function _makeMotionGate()
{
    let frames = MOTION_REBUILD_FRAMES;
    return {
        ready()
        {
            frames++;
            if (frames < MOTION_REBUILD_FRAMES)
                return false;
            frames = 0;
            return true;
        },
        forceNext()
        {
            frames = MOTION_REBUILD_FRAMES;
        },
    };
}

// Center position key (drag preview if dragging); null for a point origin. Any movement rebuilds.
function _originPosKey(origin)
{
    const effectiveOrigin = _effectiveOrigin(origin);
    if (!effectiveOrigin?.document)
        return null;

    const center = effectiveOrigin.center ?? { x: effectiveOrigin.document.x, y: effectiveOrigin.document.y };
    return `${Math.round(center.x)},${Math.round(center.y)}`;
}

// Dark halo + bright line + fill over a set/array of "col,row" cells. Line width calibrated on a 100px grid.
export function paintCellRegion(graphic, cells, { color = 0x00ff00, alpha = 0.2, lineAlpha = undefined, lineColor = 0xFFFFFF, lineWidth: rawLineWidth = 2 } = {})
{
    const scale = gridScale();
    const resolvedLineAlpha = lineAlpha ?? (isHexGrid() ? 0.4 : 0.7);
    const lineWidth = rawLineWidth > 0 ? Math.max(1, rawLineWidth * scale) : 0;
    const haloWidth = lineWidth > 0 ? lineWidth + Math.max(1, 2 * scale) : 0;

    if (lineWidth > 0 && resolvedLineAlpha > 0)
    {
        graphic.lineStyle(haloWidth, 0x000000, Math.min(1, resolvedLineAlpha + 0.25));
        _paintCells(graphic, cells);
        graphic.lineStyle(lineWidth, lineColor, Math.min(1, resolvedLineAlpha + 0.2));
    }

    if (alpha > 0)
        graphic.beginFill(color, alpha);
    _paintCells(graphic, cells);
    if (alpha > 0)
        graphic.endFill();
}

// Outer boundary: edges belonging to exactly one cell (shared edges cancel).
export { _perimeterEdges };

function _strokePulseEdge(graphic, trace, { lineColor, lineAlpha, glowColor, lineWidth, halo })
{
    const scale = gridScale();
    const widthMul = _rangePulseWidthMul();
    const lineW = Math.max(Math.min(1, widthMul), lineWidth * scale * widthMul);
    const glowW = lineW + Math.max(Math.min(1, widthMul), 1.5 * scale * widthMul);
    const haloW = glowColor === null ? lineW + Math.max(Math.min(1, widthMul), scale * widthMul) : glowW + Math.max(Math.min(1, widthMul), scale * widthMul);

    const stroke = (width, colorInt) =>
    {
        graphic.lineStyle(width, colorInt, lineAlpha);
        trace();
    };

    if (halo)
        stroke(haloW, 0x000000);
    if (glowColor !== null)
        stroke(glowW, glowColor);
    if (!_OUTLINE_ONLY)
        stroke(lineW, lineColor);
}

// Halo + colored glow + white core along a cell set's outer boundary (matches the pulse glow).
export function paintPerimeterGlow(graphic, cells, { lineColor = RANGE_PULSE_STYLE.lineColor, lineAlpha = RANGE_PULSE_STYLE.perimeterAlpha, glowColor = RANGE_GLOW.manual, lineWidth = 1.2, halo = true, dashed = false } = {})
{
    const boundary = _perimeterEdges(cells);
    if (!boundary.length)
        return;

    const edges = boundary.map(edge => [{ x: edge.ax, y: edge.ay }, { x: edge.bx, y: edge.by }]);
    const dashLen = canvas.grid.size * 0.16;

    const trace = () =>
    {
        if (dashed)
        {
            drawDashedEdges(graphic, edges, dashLen, dashLen * 0.75, 0);
            return;
        }

        for (const [from, to] of edges)
        {
            graphic.moveTo(from.x, from.y);
            graphic.lineTo(to.x, to.y);
        }
    };

    _strokePulseEdge(graphic, trace, { lineColor, lineAlpha: lineAlpha * _rangePulseOpacity('rangePulseEdgeOpacity'), glowColor, lineWidth, halo });
}

function _paintIsoReach(graphic, origin, range, cells, { lineColor = RANGE_PULSE_STYLE.lineColor, glowColor = RANGE_GLOW.manual, fullCells = null } = {})
{
    const shape = isoRangeForcefield(origin, range, cells, fullCells);

    const style = {
        color: glowColor ?? lineColor,
        fillAlpha: _rangePulseOpacity('rangePulseWaveOpacity'),
        edgeAlpha: _rangePulseOpacity('rangePulseEdgeOpacity'),
    };

    graphic.labelLayer ??= addGraphicsAboveTokens(new PIXI.Graphics());
    const layer = isoTokenLayer(shape, graphic.labelLayer);
    paintRangeForcefield(graphic, shape, { ...style, layer });
    paintRangeCurtains(graphic, shape, { ...style, layer });
    paintRangeCutEdges(graphic, graphic.labelLayer, shape, style);
}

function _verticallyInReach(token, reaches)
{
    const elevation = Number(token.document?.elevation) || 0;
    return reaches.some(([origin, range]) => verticallyInRange(elevation, getOriginElevation(origin), range));
}

// Edges at each cell's own height, wherever the neighbour is out of the set or sits at another height.
function _levelEdges(cells, levelOf, lift)
{
    const members = new Set(cells.map(cell => `${_cellColRow(cell).col},${_cellColRow(cell).row}`));
    const edges = [];

    for (const cell of cells)
    {
        const { col, row } = _cellColRow(cell);
        const level = levelOf(col, row).level;
        const shift = lift(col, row);
        const center = getHexCenter(col, row);
        const corners = _cellCorners(col, row);

        corners.forEach((corner, index) =>
        {
            const next = corners[(index + 1) % corners.length];
            const middle = { x: (corner.x + next.x) / 2, y: (corner.y + next.y) / 2 };
            const probe = pixelToOffset(middle.x + (middle.x - center.x) * 0.3, middle.y + (middle.y - center.y) * 0.3);

            if (members.has(`${probe.col},${probe.row}`) && levelOf(probe.col, probe.row).level === level)
                return;
            edges.push([{ x: corner.x + shift.x, y: corner.y + shift.y }, { x: next.x + shift.x, y: next.y + shift.y }]);
        });
    }

    return edges;
}

export function moveReachLevels()
{
    return isoRangeReachActive() ? isoGroundPulse(-Infinity) : null;
}

export function _paintGroundPulse(graphic, cells, levelOf, { color, alpha, glowColor, lineColor = RANGE_PULSE_STYLE.lineColor, lineAlpha = RANGE_PULSE_STYLE.perimeterAlpha, halo = true, edges = true })
{
    const onSurface = (cell) => levelOf(_cellColRow(cell).col, _cellColRow(cell).row).surface;
    const surface = [...cells].filter(onSurface);
    const floating = [...cells].filter(cell => !onSurface(cell));

    if (alpha > 0 && surface.length && !_OUTLINE_ONLY)
    {
        graphic.lineStyle(0);
        graphic.beginFill(color, alpha);
        _paintCellsInset(graphic, surface, 1, levelOf);
        graphic.endFill();
    }

    if (!edges)
        return;

    const edgeAlpha = lineAlpha * _rangePulseOpacity('rangePulseEdgeOpacity');
    const dashLen = canvas.grid.size * 0.16;

    const traceEdges = (list, dashed) => () =>
    {
        if (dashed)
        {
            drawDashedEdges(graphic, list, dashLen, dashLen * 0.75, 0);
            return;
        }

        for (const [from, to] of list)
        {
            graphic.moveTo(from.x, from.y);
            graphic.lineTo(to.x, to.y);
        }
    };

    const solid = _levelEdges(surface, levelOf, (col, row) => levelOf(col, row).lift);

    if (solid.length)
        _strokePulseEdge(graphic, traceEdges(solid, false), { lineColor, lineAlpha: edgeAlpha, glowColor, lineWidth: 1.2, halo });

    const below = _levelEdges(floating, () => ({ level: 0 }), (col, row) => levelOf(col, row).groundLift);
    if (below.length)
        _strokePulseEdge(graphic, traceEdges(below, true), { lineColor, lineAlpha: edgeAlpha, glowColor, lineWidth: 1.2, halo });
}

const BLOCKED_CONTOUR_ALPHA = 0.25;

// Dashed ghost of the true flat reach over whatever the filter dropped; edges shared with the lit contour are skipped.
export function paintBlockedRangeContour(graphic, fullCells, litCells, { glowColor = RANGE_GLOW.manual, lineAlpha = BLOCKED_CONTOUR_ALPHA } = {})
{
    const round = (value) => Math.round(value * 10) / 10;

    const edgeKeyOf = (edge) =>
    {
        const aKey = `${round(edge.ax)},${round(edge.ay)}`;
        const bKey = `${round(edge.bx)},${round(edge.by)}`;
        return aKey < bKey ? `${aKey}|${bKey}` : `${bKey}|${aKey}`;
    };

    // tied to the canvas: the ghost stops at the scene edge like the lit reach does
    const rect = canvas.dimensions?.sceneRect ?? null;
    const onMapCells = [];

    for (const cell of fullCells)
    {
        const { col, row } = _cellColRow(cell);
        if (_cellOnMap(col, row, rect))
            onMapCells.push(cell);
    }

    const litEdgeKeys = new Set(_perimeterEdges(litCells).map(edgeKeyOf));
    const edges = [];

    for (const edge of _perimeterEdges(onMapCells))
    {
        if (!litEdgeKeys.has(edgeKeyOf(edge)))
            edges.push([{ x: edge.ax, y: edge.ay }, { x: edge.bx, y: edge.by }]);
    }

    if (!edges.length)
        return;

    const alpha = lineAlpha * _rangePulseOpacity('rangePulseEdgeOpacity');
    const dashLen = canvas.grid.size * 0.16;
    const gapLen = dashLen * 0.75;
    // same halo + glow + core stack as paintPerimeterGlow, dashed and dimmer
    _strokePulseEdge(graphic, () => drawDashedEdges(graphic, edges, dashLen, gapLen, 0), { lineColor: RANGE_PULSE_STYLE.lineColor, lineAlpha: alpha, glowColor, lineWidth: 1.2, halo: true });
}

export function paintRangeHighlight(highlight, casterToken, range, color = 0x00ff00, alpha = 0.2, includeSelf = false, opts = {}, initialCells = null)
{
    highlight.clear();
    highlight.labelLayer?.clear();
    const cellFilter = makePulseCellFilter(casterToken, { los: opts.los === true, freeRange: opts.freeRange ?? 0 });
    const cells = (includeSelf && initialCells) || getInRangeOffsets(casterToken, range, { includeSelf });
    const inRange = cellFilter(cells);
    const isoReach = isoRangeReachActive();
    const levelOf = isoReach ? isoGroundPulse(isoPulseBottom(casterToken, range)) : null;

    if (levelOf)
        _paintGroundPulse(highlight, inRange, levelOf, { color, alpha, glowColor: opts.glowColor, edges: false });
    else if (!_OUTLINE_ONLY)
        paintCellRegion(highlight, inRange, { color, alpha, lineAlpha: opts.lineAlpha, lineColor: opts.lineColor, lineWidth: opts.lineWidth });

    if (opts.glowColor != null)
    {
        // boundary from the includeSelf set so the origin never leaves an inner hole in the outline
        const boundary = includeSelf ? cells : initialCells ?? getInRangeOffsets(casterToken, range, { includeSelf: true });
        const boundaryCells = includeSelf ? inRange : cellFilter(boundary);
        const perimeterAlpha = opts.perimeterAlpha !== undefined ? { lineAlpha: opts.perimeterAlpha } : {};

        if (levelOf)
            _paintGroundPulse(highlight, boundaryCells, levelOf, { color, alpha: 0, glowColor: opts.glowColor, lineColor: opts.lineColor ?? 0xFFFFFF, ...perimeterAlpha });
        else
            paintPerimeterGlow(highlight, boundaryCells, { glowColor: opts.glowColor, lineColor: opts.lineColor ?? 0xFFFFFF, ...perimeterAlpha });

        // ghost measured against the flat reach, so elevation cuts read like wall cuts
        const trueReach = isElevationCheckActive() ? getInRangeOffsets(casterToken, range, { includeSelf: true, elevationAware: false }) : boundary;
        if (boundaryCells.length !== trueReach.size)
            paintBlockedRangeContour(highlight, trueReach, boundaryCells, { glowColor: opts.glowColor });
        if (isoReach)
            _paintIsoReach(highlight, casterToken, range, boundaryCells, { glowColor: opts.glowColor, lineColor: opts.lineColor ?? 0xFFFFFF, fullCells: trueReach, ...perimeterAlpha });
    }
}

export function drawRangeHighlight(casterToken, range, color = 0x00ff00, alpha = 0.2, includeSelf = false, opts = {}, initialCells = null)
{
    const highlight = new PIXI.Graphics();
    paintRangeHighlight(highlight, casterToken, range, color, alpha, includeSelf, opts, initialCells);
    addGraphicsBelowTokens(highlight);

    // follow the origin as it moves
    let lastKey = _originPosKey(casterToken);

    if (lastKey !== null)
    {
        const motionGate = _makeMotionGate();

        const followTick = () =>
        {
            if (!highlight || highlight.destroyed)
            {
                canvas.app.ticker.remove(followTick);
                return;
            }

            const key = _originPosKey(casterToken);

            if (key !== lastKey && motionGate.ready())
            {
                lastKey = key;
                paintRangeHighlight(highlight, _effectiveOrigin(casterToken), range, color, alpha, includeSelf, opts);
                _scheduleSettledRebuild(casterToken, () =>
                {
                    lastKey = '__resettle__';
                    motionGate.forceNext();
                });
            }
        };

        canvas.app.ticker.add(followTick);
    }

    return highlight;
}

// Fade the given graphics in on create; returns a destroy() that fades them out then runs onDestroyed.
export function createFadeInOut(graphics, { fadeInMs = 180, fadeOutMs = 180 }, onDestroyed)
{
    for (const graphic of graphics)
    {
        graphic.alpha = 0;
        if (graphic.labelLayer)
            graphic.labelLayer.alpha = 0;
    }

    let fadeStart = performance.now();
    let fadeFrom = 0;
    let fadeTo = 1;
    let fadeDur = Math.max(1, fadeInMs);
    let onFadeDone = null;
    let finished = false;

    const finish = () =>
    {
        if (finished)
            return;
        finished = true;
        canvas.app.ticker.remove(fadeTick);
        onFadeDone = null;
        onDestroyed();
    };

    const fadeTick = () =>
    {
        if (graphics.some(graphic => graphic.destroyed))
        {
            finish();
            return;
        }

        const elapsed = performance.now() - fadeStart;
        const fadeProgress = Math.min(1, elapsed / fadeDur);
        const alpha = fadeFrom + (fadeTo - fadeFrom) * fadeProgress;

        for (const graphic of graphics)
        {
            graphic.alpha = alpha;
            if (graphic.labelLayer)
                graphic.labelLayer.alpha = alpha;
        }

        if (fadeProgress >= 1)
        {
            canvas.app.ticker.remove(fadeTick);
            if (onFadeDone)
                finish();
        }
    };

    canvas.app.ticker.add(fadeTick);

    return () =>
    {
        if (finished)
            return;

        if (fadeOutMs <= 0)
        {
            finish();
            return;
        }

        fadeStart = performance.now();
        fadeFrom = graphics[0]?.alpha ?? 1;
        fadeTo = 0;
        fadeDur = Math.max(1, fadeOutMs);
        onFadeDone = onDestroyed;
        canvas.app.ticker.remove(fadeTick);
        canvas.app.ticker.add(fadeTick);
    };
}

function _reachRect(sources)
{
    const size = canvas.grid.size;
    let rect = null;

    for (const [source, range] of sources)
    {
        const doc = source?.document;
        const left = doc ? doc.x : source?.x;
        const top = doc ? doc.y : source?.y;

        if (!Number.isFinite(left) || !Number.isFinite(top))
            return null;

        const reach = ((Number(range) || 0) + 1) * size;
        const width = (doc ? (doc.width ?? 1) * size : 0) + 2 * reach;
        const height = (doc ? (doc.height ?? 1) * size : 0) + 2 * reach;
        const part = new PIXI.Rectangle(left - reach, top - reach, width, height);
        rect = rect ? rect.enlarge(part) : part;
    }

    return rect;
}

// Gray range highlight with an animated wave pulse from one origin. Returns a destroy() fn.
export function createPulsingRangeHighlight(casterToken, range, { includeSelf = false, staticFillAlpha = RANGE_PULSE_STYLE.staticFillAlpha, staticLineAlpha = RANGE_PULSE_STYLE.staticLineAlpha, fadeInMs = 180, fadeOutMs = 180, glowColor = RANGE_GLOW.manual, los = false, freeRange = 0 } = {})
{
    // the static highlight and the wave rings filter the same reach, so they build the filter once
    return withPulseFilterScope(() =>
    {
        const cells = getInRangeOffsets(casterToken, range, { includeSelf: true });
        const rangeHighlight = drawRangeHighlight(casterToken, range, RANGE_PULSE_STYLE.baseColor, staticFillAlpha, includeSelf, { lineAlpha: _staticGridAlpha(staticLineAlpha), lineColor: RANGE_PULSE_STYLE.lineColor, glowColor, los, freeRange }, cells);
        const pulseGraphic = new PIXI.Graphics();
        addGraphicsBelowTokens(pulseGraphic);

        const hexesByDist = _groupCellsByDistance(
            getOccupiedOffsets(casterToken),
            cells,
            isoRangeReachActive()
        );

        const wavePulse = _makeRangePulseTick(pulseGraphic, hexesByDist, range, { originToken: casterToken, glowColor, los, freeRange });
        canvas.app.ticker.add(wavePulse);

        const destroy = createFadeInOut([rangeHighlight, pulseGraphic], { fadeInMs, fadeOutMs },
            () => teardownRangePulse(wavePulse, rangeHighlight, pulseGraphic));

        destroy.reachRect = () => _reachRect([[casterToken, range]]);
        destroy.origins = new Set([casterToken?.document?.id].filter(Boolean));
        return destroy;
    });
}

// Reuse geometry for stationary references. LOS verdicts always belong to the current build.
function rangeGeometry(origin, range, cache)
{
    const doc = origin.document;
    const elevated = isElevationCheckActive();
    const key = doc && cache ? [range, elevated, doc.x, doc.y, doc.elevation, doc.width, doc.height, doc.shape].join('|') : null;
    const previous = cache?.get(origin);

    if (key && previous?.key === key)
        return previous;

    const cells = getInRangeOffsets(origin, range, { includeSelf: true });
    const fullCells = elevated ? getInRangeOffsets(origin, range, { includeSelf: true, elevationAware: false }) : cells;
    const geometry = { key, cells, fullCells };

    if (key)
        cache.set(origin, geometry);
    return geometry;
}

// Union of all-entry in-range cells, wave from nearest origin; returns destroy().
export function createMergedRangeHighlight(entries, {
    includeSelf = false, staticFillAlpha = RANGE_PULSE_STYLE.staticFillAlpha, staticLineAlpha = RANGE_PULSE_STYLE.staticLineAlpha,
    fadeInMs = 180, fadeOutMs = 180, glowColor = RANGE_GLOW.manual, wave = true,
    perimeterAlpha, perimeterHalo = true, perimeter = true,
} = {}, initialCache = null)
{
    const waveRange = Math.max(1, ...entries.map(entry => entry.range));

    const originOffsetsFor = (entry) => entry.point
        ? [pixelToOffset(entry.point.x, entry.point.y)]
        : getOccupiedOffsets(_effectiveOrigin(entry.token));

    const buildUnions = cache =>
    {
        const seen = new Set();
        const unionOrigins = [];
        const unionStatic = new Set();
        const unionWave = new Set();
        const unionFullWave = new Set();
        const reaches = [];

        for (const entry of entries)
        {
            const origin = entry.point ?? _effectiveOrigin(entry.token);
            const range = entry.range;
            const cellFilter = makePulseCellFilter(entry.token ?? null, { los: entry.los === true, freeRange: entry.freeRange ?? 0 });

            for (const offset of originOffsetsFor(entry))
            {
                const key = `${offset.col},${offset.row}`;

                if (!seen.has(key))
                {
                    seen.add(key);
                    unionOrigins.push(offset);
                }
            }

            const { cells, fullCells } = rangeGeometry(origin, range, cache);
            const staticCells = cellFilter(includeSelf ? cells : getInRangeOffsets(origin, range, { includeSelf }));

            for (const key of staticCells)
                unionStatic.add(key);

            const waveCells = includeSelf ? staticCells : cellFilter(cells);
            for (const key of waveCells)
                unionWave.add(key);

            reaches.push({ origin, range, cells: waveCells, fullCells });
            for (const key of fullCells)
                unionFullWave.add(key);
        }

        return { unionOrigins, unionStatic, unionWave, unionFullWave, reaches };
    };

    const rangeHighlight = new PIXI.Graphics();
    addGraphicsBelowTokens(rangeHighlight);
    const pulseGraphic = wave ? new PIXI.Graphics() : null;
    if (pulseGraphic)
        addGraphicsBelowTokens(pulseGraphic);

    let wavePulse = null;

    const rebuild = (cache = null) =>
    {
        const { unionOrigins, unionStatic, unionWave, unionFullWave, reaches } = buildUnions(cache);
        const isoReach = isoRangeReachActive() && reaches.length > 0;
        const groundPulse = isoReach ? () => isoGroundPulse(Math.min(...reaches.map(reach => isoPulseBottom(reach.origin, reach.range)))) : null;
        const levelOf = groundPulse ? groundPulse() : null;
        rangeHighlight.clear();
        /** @type {any} */ (rangeHighlight).labelLayer?.clear();
        if (levelOf)
            _paintGroundPulse(rangeHighlight, unionStatic, levelOf, { color: RANGE_PULSE_STYLE.baseColor, alpha: staticFillAlpha, glowColor, edges: false });
        else if (!_OUTLINE_ONLY)
            paintCellRegion(rangeHighlight, unionStatic, { color: RANGE_PULSE_STYLE.baseColor, alpha: staticFillAlpha, lineAlpha: _staticGridAlpha(staticLineAlpha), lineColor: RANGE_PULSE_STYLE.lineColor });

        if (perimeter)
        {
            const edgeAlpha = perimeterAlpha !== undefined ? { lineAlpha: perimeterAlpha } : {};
            if (levelOf)
                _paintGroundPulse(rangeHighlight, unionWave, levelOf, { color: RANGE_PULSE_STYLE.baseColor, alpha: 0, glowColor, halo: perimeterHalo, ...edgeAlpha });
            else
                paintPerimeterGlow(rangeHighlight, unionWave, { glowColor, halo: perimeterHalo, ...edgeAlpha });
            if (unionFullWave.size !== unionWave.size)
                paintBlockedRangeContour(rangeHighlight, unionFullWave, unionWave, { glowColor });

            if (isoReach)
            {
                for (const reach of reaches)
                    _paintIsoReach(rangeHighlight, reach.origin, reach.range, reach.cells, { glowColor, fullCells: reach.fullCells });
            }
        }

        if (!pulseGraphic)
            return;

        const hexesByDist = _groupCellsByDistance(unionOrigins, unionWave, isoReach);

        if (wavePulse)
        {
            canvas.app.ticker.remove(wavePulse);
            wavePulse.dispose?.();
        }

        wavePulse = _makeRangePulseTick(pulseGraphic, hexesByDist, waveRange, {
            originToken: null,
            glowColor,
            groundPulse,
            tokenInside: isoReach ? (token) => _verticallyInReach(token, reaches.map(reach => [reach.origin, reach.range])) : null,
            forcefield: isoReach ? () => reaches.map(reach => isoRangeForcefield(reach.origin, reach.range, reach.cells, reach.fullCells)) : null,
        });
        canvas.app.ticker.add(wavePulse);
    };

    rebuild(initialCache);

    const posKey = () => entries.map(entry => entry.point ? `pt:${entry.point.x},${entry.point.y}` : (_originPosKey(entry.token) ?? 'pt')).join('|');
    let lastKey = posKey();
    const motionGate = _makeMotionGate();

    const followTick = () =>
    {
        if (rangeHighlight.destroyed)
        {
            canvas.app.ticker.remove(followTick);
            return;
        }

        const key = posKey();

        if (key !== lastKey && motionGate.ready())
        {
            lastKey = key;
            rebuild();

            for (const entry of entries)
            {
                if (entry.token)
                {
                    _scheduleSettledRebuild(entry.token, () =>
                    {
                        lastKey = '__resettle__';
                        motionGate.forceNext();
                    });
                }
            }
        }
    };

    canvas.app.ticker.add(followTick);

    const fadeTargets = pulseGraphic ? [rangeHighlight, pulseGraphic] : [rangeHighlight];

    const destroy = createFadeInOut(fadeTargets, { fadeInMs, fadeOutMs }, () =>
    {
        canvas.app.ticker.remove(followTick);
        teardownRangePulse(wavePulse, rangeHighlight, pulseGraphic);
    });

    destroy.graphics = fadeTargets;
    destroy.reachRect = () => _reachRect(entries.map(entry => [entry.point ?? entry.token, entry.range]));
    destroy.origins = new Set(entries.map(entry => entry.token?.document?.id).filter(Boolean));
    return destroy;
}
