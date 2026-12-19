/* global CONFIG, canvas, foundry, game, Hooks, PIXI */

import { getSpeedRanges } from '../combat/speed-provider.js';
import { getModuleSetting } from '../tools/settings-utils.js';
import { elevationForPreview } from './elevation.js';
import { isForceFreeMovement, isForceDebugMovement, pathfindDragEnabled, currentElevationMode, straightLineFor, getCurrentMovementType } from './keybindings.js';
import { parseAction, isRealStop } from './movement-actions.js';
import { CLIMB_WAYPOINTS_SETTING } from './jump-rules.js';
import { isClimbingImmune } from './cost-rules.js';
import { isHexUnderTerrain } from '../combat/terrain-utils.js';
import { snapElevationForDisplay } from './tactical-distance.js';
import { ISO_PERSPECTIVE_ID, getIsoProvider } from '../setup/iso-settings.js';
import { playUiSound, WAYPOINT_ADD_SOUND, WAYPOINT_REMOVE_SOUND } from '../tah/sound.js';
import { drawSightlines, clearSightlines } from '../vision/sightlines.js';
import { tokenHitTest } from '../interactive/canvas-helpers.js';
import { localize, signedNumber } from '../tools/string-utils.js';
import { gridScale } from '../tools/canvas-utils.js';
import { laTokenHeight } from '../tools/token-height.js';
import { mixColor } from '../tools/color-utils.js';

import { MODULE_ID } from '../tools/constants.js';
const ENABLED = 'enableBuiltinSpeedProvider';
const PER_STEP_RENDER = 'rulerPerStepRender';
const MEASURE_SNAP_CENTER = 'measureRulerSnapToCenter';
const LABEL_SCALE = 'rulerLabelScale';
const LABEL_MIN_ZOOM = 'rulerLabelMinZoomScale';
const LABEL_TEMPLATE = `modules/${MODULE_ID}/templates/lancer-waypoint-label.hbs`;
const MEASURE_LABEL_TEMPLATE = `modules/${MODULE_ID}/templates/lancer-measure-label.hbs`;
// Path hexes running under an overhang fade, so the terrain above still reads
const UNDER_TERRAIN_ALPHA = 0.35;
const HATCH_SRC = `modules/${MODULE_ID}/assets/hatching.png`;
const HATCH_TILES = 4;
const STRAIGHT_BADGE_ICON = `modules/${MODULE_ID}/icons/rail-road.svg`;
const ELEVATION_COST_BADGE_ICON = `modules/${MODULE_ID}/icons/mountain-climbing.svg`;
const BAND_START_ICONS = { 'boost': `modules/${MODULE_ID}/icons/speedometer.svg`, 'over-boost': `modules/${MODULE_ID}/icons/overcharge-white.svg` };

let _hatchTexture = null;
let _hatchRequested = false;
const _pendingIcons = new Map();

function drawBandIcon(badge, texture, scale)
{
    // A drag refresh can replace the badge before its icon finishes loading.
    if (badge.destroyed || !(texture instanceof PIXI.Texture) || !texture.baseTexture?.valid)
        return;

    const icon = new PIXI.Sprite(texture);
    icon.anchor.set(0.5, 0.5);
    icon.width = 11 * scale;
    icon.height = 11 * scale;
    badge.addChild(icon);
}

function addBandIcon(badge, src, scale)
{
    const cached = foundry.canvas.getTexture(src);
    if (cached)
        return drawBandIcon(badge, cached, scale);

    // Share only in-flight loads. Foundry can evict a previously loaded texture between scenes.
    let pending = _pendingIcons.get(src);
    if (!pending)
    {
        pending = foundry.canvas.loadTexture(src)
            .catch(() => null)
            .finally(() => _pendingIcons.delete(src));
        _pendingIcons.set(src, pending);
    }

    pending.then(texture => drawBandIcon(badge, texture, scale));
}

function _labelZoomBoost()
{
    const minZoom = Number(getModuleSetting(LABEL_MIN_ZOOM)) || 0;
    const zoom = canvas.stage?.scale?.x || 1;
    return minZoom > 0 ? Math.max(1, minZoom / (gridScale() * zoom)) : 1;
}

function pathBadgeScale()
{
    const dimensions = /** @type {any} */ (canvas.dimensions);
    return (dimensions?.uiScale ?? 1) * (Number(getModuleSetting(LABEL_SCALE)) || 1) * _labelZoomBoost();
}

function pathBadge(x, y, scale)
{
    const badge = new PIXI.Container();
    badge.position.set(x, y);

    const disc = new PIXI.Graphics();
    disc.beginFill(0x000000, 0.8);
    disc.drawCircle(0, 0, 10 * scale);
    disc.endFill();
    badge.addChild(disc);

    _applyIsoCounter(badge);
    return badge;
}

function pathGlyph(at, glyph, style)
{
    const text = new foundry.canvas.containers.PreciseText(glyph, style);
    text.anchor.set(0.5, 0.5);
    text.position.set(at.x, at.y);
    _applyIsoCounter(text);
    return text;
}

function hatchTexture()
{
    if (_hatchTexture)
        return _hatchTexture;

    const cached = /** @type {PIXI.Texture} */ (foundry.canvas.getTexture(HATCH_SRC));

    if (cached?.baseTexture)
    {
        cached.baseTexture.wrapMode = PIXI.WRAP_MODES.REPEAT;
        _hatchTexture = cached;
        return cached;
    }

    if (!_hatchRequested)
    {
        _hatchRequested = true;
        foundry.canvas.loadTexture(HATCH_SRC);
    }

    return null;
}

function settingOn()
{
    return !!getModuleSetting(ENABLED);
}

function _isoActive()
{
    return !!getIsoProvider();
}

function _applyIsoCounter(displayObject)
{
    const provider = getIsoProvider();
    if (!provider)
        return;
    displayObject.rotation = provider.reverseRotation;
    displayObject.skew.set(provider.reverseSkewX, provider.reverseSkewY);
    displayObject.scale.set(provider.counterScale, 1 / provider.counterScale);
}

function _isoProjectLabelPos(pos, ruler)
{
    // Grape Juice, and Isometric Perspective from 14.0.1 (its ruler subclass now wraps ours), project the label themselves; projecting again doubles it.
    if (ruler?._isIsometricRuler || ruler?._isIsometricCanvasRuler)
        return pos;
    if (getIsoProvider()?.id !== ISO_PERSPECTIVE_ID)
        return pos;

    const proj = canvas.stage.toGlobal({ x: pos.x, y: pos.y });
    const hud = document.getElementById('hud');

    if (!hud)
        return pos;

    const rect = hud.getBoundingClientRect();
    const zoom = canvas.stage.scale.x || 1;
    return { x: (proj.x - rect.left) / zoom, y: (proj.y - rect.top) / zoom };
}

function perStepRenderOn()
{
    return !!getModuleSetting(PER_STEP_RENDER);
}

function climbWaypointsOn()
{
    return !!getModuleSetting(CLIMB_WAYPOINTS_SETTING);
}

function round(num)
{
    return Math.round((Number(num) || 0) * 100) / 100;
}

function freeMoveColor()
{
    try
    {
        const hex = getModuleSetting('speedProvider.colorFreeMovement') || '#ffffff';
        return parseInt(hex.replace('#', ''), 16);
    }
    catch
    {
        return 0xffffff;
    }
}

function forceMoveColor()
{
    try
    {
        const hex = getModuleSetting('speedProvider.colorForceMovement') || '#8B5CF6';
        return parseInt(hex.replace('#', ''), 16);
    }
    catch
    {
        return 0x8B5CF6;
    }
}

// Fly draws the short dash, blink a dot run, jump one hop per band and landing, everything else solid.
function patternForAction(action)
{
    const base = parseAction(action).base;
    if (base === 'blink')
        return 'dots';
    if (base === 'fly')
        return 'dash';
    if (base === 'jump')
        return 'arc';
    return null;
}

// Illegal jumps bill as walk (cost-rules stamps them), so they render solid too.
function patternForWaypoint(waypoint)
{
    if (waypoint?.measurement?.lancerJumpIllegal)
        return null;
    return patternForAction(waypoint?.action);
}

// Live drag spend per token, for the movement-reach overlay: { dragDelta, end:{x,y,elevation} }.
export const liveDragState = new Map();

function publishLiveDragState(tokenId, next)
{
    const signature = `${Math.round(next.dragDelta * 100)}|${Math.round(next.end.x)}|${Math.round(next.end.y)}|${Math.round((next.end.elevation ?? 0) * 100)}`;
    const prev = liveDragState.get(tokenId);

    if (prev?.signature === signature)
        return;
    liveDragState.set(tokenId, { ...next, signature });
    Hooks.callAll('lancer-automations.dragMoveChanged', tokenId);
}

function clearLiveDragState(tokenId)
{
    if (tokenId && liveDragState.delete(tokenId))
        Hooks.callAll('lancer-automations.dragMoveChanged', tokenId);
}

class LancerTokenRuler extends foundry.canvas.placeables.tokens.TokenRuler
{
    static get WAYPOINT_LABEL_TEMPLATE()
    {
        if (!settingOn())
            return foundry.canvas.placeables.tokens.TokenRuler.WAYPOINT_LABEL_TEMPLATE;
        return LABEL_TEMPLATE;
    }

    // Standalone ruler tool (Measure Distance) snaps to hex centers; token drags keep default snapping.
    static getSnappedPoint(point)
    {
        if (game.activeTool === 'ruler')
            return canvas.grid.getSnappedPoint({ x: point.x, y: point.y }, { mode: globalThis.CONST.GRID_SNAPPING_MODES.CENTER, resolution: 1 });
        return super.getSnappedPoint(point);
    }

    async draw()
    {
        const result = await super.draw();
        if (!settingOn())
            return result;
        this._ensureLineLayer();
        this._ensureTextLayer();
        return result;
    }

    clear()
    {
        if (settingOn())
        {
            this._clearLayer(this._climbLineLayer);
            this._clearLayer(this._climbTextLayer);
        }

        clearLiveDragState(this.token?.document?.id);
        return super.clear();
    }

    _onVisibleChange()
    {
        const result = super._onVisibleChange();
        if (!settingOn())
            return result;
        if (this._climbLineLayer && !this._climbLineLayer.destroyed)
            this._climbLineLayer.visible = this.visible;
        if (this._climbTextLayer && !this._climbTextLayer.destroyed)
            this._climbTextLayer.visible = this.visible;
        return result;
    }

    destroy()
    {
        this._destroyLayer('_climbLineLayer');
        this._destroyLayer('_climbTextLayer');
        clearLiveDragState(this.token?.document?.id);
        return super.destroy();
    }

    refresh(options)
    {
        if (!settingOn())
            return super.refresh(options);
        this._clearLayer(this._climbLineLayer);
        this._clearLayer(this._climbTextLayer);
        this._pendingClimbCells = [];
        this._pendingTerrainCells = [];
        this._pendingSavedCells = [];
        this._pendingSegmentLines = [];
        // super.refresh() repopulates this via _getGridHighlightStyle.
        const anyGlobal = /** @type {any} */ (globalThis);
        anyGlobal._laHexPaintCellsOrdered = [];
        this._laSpeedRangesMemo = { ranges: null };

        try
        {
            const result = super.refresh(options);

            try
            {
                this._flushClimbArrows();
            }
            catch (e)
            {
                console.warn('lancer-automations | climb arrow render failed', e);
            }

            try
            {
                this._publishDragState(options);
            }
            catch
            { /* reach overlay is best-effort */ }

            return result;
        }
        finally
        {
            this._laSpeedRangesMemo = null;
        }
    }

    _speedRanges()
    {
        const memo = this._laSpeedRangesMemo;
        if (!memo)
            return getSpeedRanges(this.token);
        memo.ranges ??= getSpeedRanges(this.token);
        return memo.ranges;
    }

    // Anchor the movement-reach on the last placed waypoint (not the live cursor) with the Lancer cost to reach it; none placed = clear.
    _publishDragState({ plannedMovement } = {})
    {
        const tokenId = this.token?.document?.id;
        if (!tokenId)
            return;

        const foundPath = plannedMovement?.[game.user.id]?.foundPath ?? [];
        let anchor = null;
        let costThroughAnchor = 0;
        let cumCost = 0;

        for (let idx = 0; idx < foundPath.length; idx++)
        {
            const waypoint = foundPath[idx];
            cumCost += Number(waypoint.cost ?? 0);

            const isPlaced = idx > 0 && idx < foundPath.length - 1
                && waypoint.explicit && waypoint.checkpoint && !waypoint.intermediate
                && !waypoint._laClimbFlip && !(/** @type {any} */ (this.token))._laRoutedLandings?.has(`${Math.round(waypoint.x)}|${Math.round(waypoint.y)}`);

            if (isPlaced)
            {
                anchor = waypoint;
                costThroughAnchor = cumCost;
            }
        }

        if (!anchor)
        {
            clearLiveDragState(tokenId);
            return;
        }

        const zeroed = anchor.action === 'forced' || parseAction(anchor.action).free || isForceFreeMovement() || isForceDebugMovement();
        publishLiveDragState(tokenId, {
            dragDelta: zeroed ? 0 : costThroughAnchor,
            end: { x: anchor.x, y: anchor.y, elevation: anchor.elevation },
        });
    }

    _clearLayer(layer)
    {
        if (layer && !layer.destroyed)
            layer.removeChildren().forEach(child => child.destroy({ children: true }));
    }

    _destroyLayer(key)
    {
        const layer = this[key];

        if (layer && !layer.destroyed)
        {
            layer.parent?.removeChild(layer);
            layer.destroy({ children: true });
        }

        this[key] = null;
    }

    _ensureLineLayer()
    {
        if (this._climbLineLayer && !this._climbLineLayer.destroyed)
            return this._climbLineLayer;

        const parent = this.token?.layer?._rulerPaths;
        if (!parent)
            return null;
        this._climbLineLayer = new PIXI.Container();
        this._climbLineLayer.eventMode = 'none';
        this._climbLineLayer.visible = !!this.visible;
        parent.addChild(this._climbLineLayer);
        return this._climbLineLayer;
    }

    _ensureTextLayer()
    {
        if (this._climbTextLayer && !this._climbTextLayer.destroyed)
            return this._climbTextLayer;

        const parent = canvas.controls;
        if (!parent)
            return null;
        this._climbTextLayer = new PIXI.Container();
        this._climbTextLayer.eventMode = 'none';
        this._climbTextLayer.visible = !!this.visible;
        parent.addChild(this._climbTextLayer);
        return this._climbTextLayer;
    }

    _flushClimbArrows()
    {
        const cells = this._pendingClimbCells;
        const terrainCells = this._pendingTerrainCells;
        const savedCells = this._pendingSavedCells;
        const segLines = this._pendingSegmentLines;
        this._pendingClimbCells = null;
        this._pendingTerrainCells = null;
        this._pendingSavedCells = null;
        this._pendingSegmentLines = null;

        const lineLayer = this._ensureLineLayer();
        const textLayer = this._ensureTextLayer();

        if (!lineLayer || !textLayer)
            return;

        const outline = this._configureOutline?.() ?? { thickness: 1, color: 0x000000 };
        const outlineThickness = outline.thickness ?? 1;
        const outlineColor = outline.color ?? 0x000000;


        const validSegs = (segLines ?? []).filter(segLine => (Array.isArray(segLine.centroids) && segLine.centroids.length >= 2) || segLine.isBlink);
        let bandSpots = [];

        if (validSegs.length > 0)
        {
            const firstSeg = validSegs[0];
            const widthRef = firstSeg.style?.width ?? 4;
            const fallback = PIXI.Color.shared.setValue(firstSeg.style?.color ?? 0xffffff).toNumber();
            const patternByKey = new Map(validSegs.filter(seg => seg.pattern).map(seg => [seg.waypointKey, seg.pattern]));

            // One point per waypoint, using Foundry's black-dot center calc + tier color.
            // Hex paint iterates reverse so we reverse first.
            const anyGlobal = /** @type {any} */ (globalThis);
            const hexOrdered = (anyGlobal._laHexPaintCellsOrdered ?? []).slice().reverse();

            // Core paints each cell once, so loop revisits are rebuilt from the waypoint chain below.
            const entryColor = (entry) =>
            {
                const raw = entry.isForce
                    ? forceMoveColor()
                    : (entry.isFree
                        ? freeMoveColor()
                        : (entry.tierColor ?? fallback));

                return PIXI.Color.shared.setValue(raw).toNumber();
            };

            const cellColorByKey = new Map();

            for (const entry of hexOrdered)
            {
                if (!cellColorByKey.has(entry.cellKey))
                    cellColorByKey.set(entry.cellKey, entryColor(entry));
            }

            const neverPainted = (chainWp) => !!(chainWp._laSilent || chainWp.unreachable
                || (chainWp.actionConfig?.teleport && chainWp.intermediate)
                || (chainWp.stage === 'planned' && chainWp.previous?.stage === 'passed' && !chainWp.actionConfig?.teleport));

            const renderPts = [];
            const bandOf = (wp, pattern) => (wp && pattern === 'arc' ? this._bandIndexFor(wp) : null);

            const pushSynthesized = (chainWp, nextPt) =>
            {
                if (neverPainted(chainWp))
                    return;

                let centerPt = chainWp.center;

                if (!centerPt)
                {
                    try
                    {
                        centerPt = this.token.document.getCenterPoint(chainWp);
                    }
                    catch
                    {
                        return;
                    }
                }

                const lastPt = renderPts.at(-1);
                if (lastPt && lastPt.x === centerPt.x && lastPt.y === centerPt.y)
                    return;
                if (nextPt && nextPt.x === centerPt.x && nextPt.y === centerPt.y)
                    return;

                const centerCell = canvas.grid.getOffset(centerPt);
                let color = cellColorByKey.get(`(${centerCell.i},${centerCell.j})`);

                if (color === undefined)
                {
                    try
                    {
                        for (const cellOffset of this.token.document.getOccupiedGridSpaceOffsets(chainWp))
                        {
                            const cellColor = cellColorByKey.get(`(${cellOffset.i},${cellOffset.j})`);

                            if (cellColor !== undefined)
                            {
                                color = cellColor;
                                break;
                            }
                        }
                    }
                    catch
                    { /* keep fallback */ }
                }

                const waypointKey = `${Math.round(chainWp.x ?? 0)}|${Math.round(chainWp.y ?? 0)}|${Math.round((chainWp.elevation ?? 0) * 1000)}`;
                const pattern = patternForWaypoint(chainWp);
                renderPts.push({ x: centerPt.x, y: centerPt.y, color: color ?? fallback, waypointKey, isForce: false, isFree: false, pattern, planned: chainWp.stage !== 'passed', landing: isRealStop(chainWp), band: bandOf(chainWp, pattern) });
            };

            const walkForward = (fromWp, toWp) =>
            {
                const between = [];
                let cursorWp = fromWp.next ?? null;

                while (cursorWp && cursorWp !== toWp)
                {
                    between.push(cursorWp);
                    cursorWp = cursorWp.next ?? null;
                }

                return { between, reached: !!toWp && cursorWp === toWp };
            };

            const walkBack = (toWp) =>
            {
                const before = [];
                let cursorWp = toWp.previous ?? null;

                while (cursorWp && !(cursorWp.stage === 'passed' && cursorWp.next?.stage === 'planned'))
                {
                    before.push(cursorWp);
                    cursorWp = cursorWp.previous ?? null;
                }

                return before.reverse();
            };

            let lastCapturedWp = null;

            for (const entry of hexOrdered)
            {
                const entryWp = entry.waypoint ?? null;
                if (entryWp && entryWp === lastCapturedWp)
                    continue;

                let px, py;

                if (entry.waypointCenter)
                {
                    px = entry.waypointCenter.x;
                    py = entry.waypointCenter.y;
                }
                else
                {
                    const center = canvas.grid.getCenterPoint(entry.offset);
                    px = center.x; py = center.y;
                }

                if (entryWp)
                {
                    const entryPt = { x: px, y: py };

                    if (!lastCapturedWp)
                    {
                        for (const chainWp of walkBack(entryWp))
                            pushSynthesized(chainWp, entryPt);
                    }
                    else
                    {
                        const { between, reached } = walkForward(lastCapturedWp, entryWp);
                        for (const chainWp of between)
                            pushSynthesized(chainWp, entryPt);

                        if (!reached)
                        {
                            for (const chainWp of walkBack(entryWp))
                                pushSynthesized(chainWp, entryPt);
                        }
                    }
                }

                renderPts.push({ x: px, y: py, color: entryColor(entry), waypointKey: entry.waypointKey, isForce: !!entry.isForce, isFree: !!entry.isFree, pattern: entry.pattern ?? null, planned: !!entryWp && entryWp.stage !== 'passed', landing: isRealStop(entryWp), band: entry.isFree || entry.isForce ? null : bandOf(entryWp, entry.pattern) });
                if (entryWp)
                    lastCapturedWp = entryWp;
            }

            if (lastCapturedWp)
            {
                for (const chainWp of walkForward(lastCapturedWp, null).between)
                    pushSynthesized(chainWp, null);
            }

            if (renderPts.length >= 2 && widthRef > 0)
            {
                const alpha = 1;
                const dashLen = Math.max(8, Math.round(canvas.grid.size * 0.25));
                const dashGapLen = Math.max(6, Math.round(canvas.grid.size * 0.18));
                const dotSpacing = Math.max(8, Math.round(canvas.grid.size * 0.18));
                const dotRadius = widthRef * 0.9;
                const segByKey = new Map(validSegs.map(seg => [seg.waypointKey, seg]));

                const patternOf = (pt) =>
                {
                    // hop samples are final, never re-resolved through the segment map
                    if (pt.pattern === 'lifted')
                        return null;
                    return pt.pattern ?? patternByKey.get(pt.waypointKey) ?? null;
                };

                // Jump: one hop per band and landing; lifted samples draw as a plain solid polyline.
                const hopLift = (sourcePts) =>
                {
                    const liftedPts = [];

                    // Hops fly the straight chord; colors follow the underlying path by fraction.
                    const liftHop = (hopPts) =>
                    {
                        const cumLens = [0];
                        let totalLen = 0;

                        for (let segIdx = 1; segIdx < hopPts.length; segIdx++)
                        {
                            totalLen += Math.hypot(hopPts[segIdx].x - hopPts[segIdx - 1].x, hopPts[segIdx].y - hopPts[segIdx - 1].y);
                            cumLens.push(totalLen);
                        }

                        const takeoff = hopPts[0];
                        const landing = hopPts[hopPts.length - 1];
                        const chordLen = Math.hypot(landing.x - takeoff.x, landing.y - takeoff.y);

                        if (chordLen <= 0 || totalLen <= 0)
                            return;

                        const colorAtPathLen = (pathDist) =>
                        {
                            for (let segIdx = 1; segIdx < hopPts.length; segIdx++)
                            {
                                if (pathDist <= cumLens[segIdx] || segIdx === hopPts.length - 1)
                                {
                                    const spanLen = cumLens[segIdx] - cumLens[segIdx - 1];
                                    const localFrac = spanLen > 0 ? Math.max(0, Math.min(1, (pathDist - cumLens[segIdx - 1]) / spanLen)) : 1;
                                    return mixColor(hopPts[segIdx - 1].color, hopPts[segIdx].color, localFrac);
                                }
                            }

                            return landing.color;
                        };

                        const hopHeight = Math.min(canvas.grid.size * 0.5, chordLen * 0.3);
                        const steps = Math.max(2, Math.ceil(chordLen / 8));

                        for (let stepIdx = 1; stepIdx <= steps; stepIdx++)
                        {
                            const frac = stepIdx / steps;
                            liftedPts.push({
                                x: takeoff.x + (landing.x - takeoff.x) * frac,
                                y: takeoff.y + (landing.y - takeoff.y) * frac - Math.sin(Math.PI * frac) * hopHeight,
                                color: colorAtPathLen(totalLen * frac),
                                waypointKey: landing.waypointKey,
                                isForce: landing.isForce,
                                isFree: landing.isFree,
                                pattern: 'lifted'
                            });
                        }
                    };

                    let ptIdx = 0;

                    while (ptIdx < sourcePts.length)
                    {
                        if (ptIdx === 0 || patternOf(sourcePts[ptIdx]) !== 'arc')
                        {
                            liftedPts.push(sourcePts[ptIdx]);
                            ptIdx++;
                            continue;
                        }

                        let runEnd = ptIdx;
                        while (runEnd + 1 < sourcePts.length && patternOf(sourcePts[runEnd + 1]) === 'arc')
                            runEnd++;

                        const arcRun = sourcePts.slice(ptIdx - 1, runEnd + 1);
                        let hopStartPos = 0;

                        for (let ptPos = 1; ptPos < arcRun.length; ptPos++)
                        {
                            const here = arcRun[ptPos];
                            const next = arcRun[ptPos + 1];
                            const hopEnds = !next || here.color !== next.color || here.landing
                                || (Number.isFinite(here.band) && Number.isFinite(next.band) && here.band !== next.band);
                            if (!hopEnds)
                                continue;
                            liftHop(arcRun.slice(hopStartPos, ptPos + 1));
                            hopStartPos = ptPos;
                        }

                        ptIdx = runEnd + 1;
                    }

                    return liftedPts;
                };

                const drawPts = hopLift(renderPts);

                if (outlineThickness > 0)
                {
                    const outlineG = new PIXI.Graphics();

                    const outlineOpts = {
                        width: widthRef + outlineThickness * 2,
                        color: outlineColor,
                        alpha,
                        join: PIXI.LINE_JOIN.ROUND,
                        cap: PIXI.LINE_CAP.ROUND
                    };

                    outlineG.lineStyle(outlineOpts);
                    let cursor = { x: drawPts[0].x, y: drawPts[0].y };
                    outlineG.moveTo(cursor.x, cursor.y);
                    let drawing = true;
                    let remaining = dashLen;
                    let sinceDot = dotSpacing;

                    for (let ptIdx = 1; ptIdx < drawPts.length; ptIdx++)
                    {
                        const segStart = drawPts[ptIdx - 1];
                        const segEnd = drawPts[ptIdx];
                        const pattern = patternOf(segEnd);

                        if (!pattern)
                        {
                            outlineG.lineTo(segEnd.x, segEnd.y);
                            cursor = { x: segEnd.x, y: segEnd.y };
                            drawing = true;
                            remaining = dashLen;
                            sinceDot = dotSpacing;
                            continue;
                        }

                        const deltaX = segEnd.x - segStart.x;
                        const deltaY = segEnd.y - segStart.y;
                        const segDist = Math.hypot(deltaX, deltaY);

                        if (segDist === 0)
                            continue;

                        const dirX = deltaX / segDist;
                        const dirY = deltaY / segDist;

                        if (pattern === 'dots')
                        {
                            let walked = 0;

                            for (;;)
                            {
                                if (sinceDot >= dotSpacing - 1e-6)
                                {
                                    outlineG.lineStyle({ width: 0 });
                                    outlineG.beginFill(outlineColor, alpha);
                                    outlineG.drawCircle(segStart.x + dirX * walked, segStart.y + dirY * walked, dotRadius + outlineThickness);
                                    outlineG.endFill();
                                    outlineG.lineStyle(outlineOpts);
                                    sinceDot = 0;
                                }

                                if (walked >= segDist)
                                    break;

                                const step = Math.min(segDist - walked, dotSpacing - sinceDot);
                                walked += step;
                                sinceDot += step;
                            }

                            cursor = { x: segEnd.x, y: segEnd.y };
                            outlineG.moveTo(cursor.x, cursor.y);
                            drawing = true;
                            remaining = dashLen;
                            continue;
                        }

                        let walked = 0;

                        while (walked < segDist)
                        {
                            const step = Math.min(segDist - walked, remaining);
                            const next = { x: cursor.x + dirX * step, y: cursor.y + dirY * step };

                            if (drawing)
                                outlineG.lineTo(next.x, next.y);
                            else
                                outlineG.moveTo(next.x, next.y);
                            cursor = next;
                            walked += step;
                            remaining -= step;

                            if (remaining <= 0)
                            {
                                drawing = !drawing;
                                remaining = drawing ? dashLen : dashGapLen;
                            }
                        }

                        sinceDot = dotSpacing;
                    }

                    lineLayer.addChild(outlineG);
                }

                const innerG = new PIXI.Graphics();
                const lineOpts = { width: widthRef, alpha, join: PIXI.LINE_JOIN.ROUND, cap: PIXI.LINE_CAP.ROUND };

                const patternColorAtFrac = (segInfo, frac) =>
                {
                    if (segInfo?.isForce)
                        return PIXI.Color.shared.setValue(forceMoveColor()).toNumber();
                    if (segInfo?.isFree)
                        return PIXI.Color.shared.setValue(freeMoveColor()).toNumber();

                    const baseCum = Number(segInfo?.baseCum ?? 0);
                    const cost = baseCum + Math.max(0, Math.min(1, frac)) * Number(segInfo?.segCost ?? 0);
                    const tc = this._tierColorAtDistance(cost);
                    return PIXI.Color.shared.setValue(tc ?? fallback).toNumber();
                };

                let cursor = { x: drawPts[0].x, y: drawPts[0].y };
                innerG.moveTo(cursor.x, cursor.y);
                let drawing = true;
                let remaining = dashLen;
                let sinceDot = dotSpacing;
                let currentColor = drawPts[0].color;
                innerG.lineStyle({ ...lineOpts, color: currentColor });

                for (let ptIdx = 1; ptIdx < drawPts.length; ptIdx++)
                {
                    const segStart = drawPts[ptIdx - 1];
                    const segEnd = drawPts[ptIdx];
                    const deltaX = segEnd.x - segStart.x;
                    const deltaY = segEnd.y - segStart.y;
                    const segDist = Math.hypot(deltaX, deltaY);

                    if (segDist === 0)
                        continue;

                    const pattern = patternOf(segEnd);

                    if (!pattern)
                    {
                        if (segStart.color === segEnd.color)
                        {
                            if (segStart.color !== currentColor)
                            {
                                innerG.lineStyle({ ...lineOpts, color: segStart.color });
                                currentColor = segStart.color;
                            }

                            innerG.lineTo(segEnd.x, segEnd.y);
                        }
                        else
                        {
                            const lerpSteps = 8;

                            for (let k = 1; k <= lerpSteps; k++)
                            {
                                const t = k / lerpSteps;
                                const x = segStart.x + (segEnd.x - segStart.x) * t;
                                const y = segStart.y + (segEnd.y - segStart.y) * t;
                                const col = mixColor(segStart.color, segEnd.color, (k - 0.5) / lerpSteps);

                                if (col !== currentColor)
                                {
                                    innerG.lineStyle({ ...lineOpts, color: col });
                                    currentColor = col;
                                }

                                innerG.lineTo(x, y);
                            }
                        }

                        cursor = { x: segEnd.x, y: segEnd.y };
                        drawing = true;
                        remaining = dashLen;
                        sinceDot = dotSpacing;
                        continue;
                    }

                    const segInfo = segByKey.get(segEnd.waypointKey);
                    // Cost-ramp color only when the pair is the whole segment (blink); per-hex points carry the tiers.
                    const rampInfo = segInfo && (segInfo.centroids?.length ?? 0) < 2 ? segInfo : null;

                    const colorAtFrac = (frac) => rampInfo
                        ? patternColorAtFrac(rampInfo, frac)
                        : mixColor(segStart.color, segEnd.color, frac);

                    const dirX = deltaX / segDist;
                    const dirY = deltaY / segDist;

                    if (pattern === 'dots')
                    {
                        let walked = 0;

                        for (;;)
                        {
                            if (sinceDot >= dotSpacing - 1e-6)
                            {
                                const col = colorAtFrac(walked / segDist);
                                innerG.lineStyle({ width: 0 });
                                innerG.beginFill(col, alpha);
                                innerG.drawCircle(segStart.x + dirX * walked, segStart.y + dirY * walked, dotRadius);
                                innerG.endFill();
                                innerG.lineStyle({ ...lineOpts, color: currentColor });
                                sinceDot = 0;
                            }

                            if (walked >= segDist)
                                break;

                            const step = Math.min(segDist - walked, dotSpacing - sinceDot);
                            walked += step;
                            sinceDot += step;
                        }

                        cursor = { x: segEnd.x, y: segEnd.y };
                        innerG.moveTo(cursor.x, cursor.y);
                        drawing = true;
                        remaining = dashLen;
                        continue;
                    }

                    let walked = 0;

                    while (walked < segDist)
                    {
                        const step = Math.min(segDist - walked, remaining);
                        const next = { x: cursor.x + dirX * step, y: cursor.y + dirY * step };

                        if (drawing)
                        {
                            const frac = (walked + step / 2) / segDist;
                            const col = colorAtFrac(frac);

                            if (col !== currentColor)
                            {
                                innerG.lineStyle({ ...lineOpts, color: col });
                                currentColor = col;
                            }

                            innerG.lineTo(next.x, next.y);
                        }
                        else
                            innerG.moveTo(next.x, next.y);
                        cursor = next;
                        walked += step;
                        remaining -= step;

                        if (remaining <= 0)
                        {
                            drawing = !drawing;
                            remaining = drawing ? dashLen : dashGapLen;
                        }
                    }

                    sinceDot = dotSpacing;
                }

                lineLayer.addChild(innerG);
                bandSpots = this._drawBandStarts(validSegs, renderPts, textLayer);
            }
        }

        if (Array.isArray(cells) && cells.length)
        {
            const fontSize = Math.max(10, Math.round(canvas.grid.size * 0.15));

            const textStyle = foundry.canvas.containers.PreciseText.getTextStyle({
                fontFamily: 'Signika',
                fontSize,
                fontWeight: '700',
                fill: '#ffffff',
                stroke: '#000000',
                strokeThickness: Math.max(3, Math.round(fontSize * 0.2)),
                align: 'center'
            });

            for (const cell of cells)
            {
                const label = `${cell.delta > 0 ? '↑' : '↓'}${Math.abs(cell.delta)}`;
                const text = new foundry.canvas.containers.PreciseText(label, textStyle);
                text.anchor.set(0.5, 0.5);
                text.position.set(cell.x, cell.y);
                _applyIsoCounter(text);
                textLayer.addChild(text);
            }
        }

        const besideBand = (cell) =>
        {
            const spot = bandSpots.find(entry => Math.hypot(entry.point.x - cell.x, entry.point.y - cell.y) < canvas.grid.size * 0.2);
            return spot ? { x: spot.from.x + (spot.to.x - spot.from.x) * 0.8, y: spot.from.y + (spot.to.y - spot.from.y) * 0.8 } : cell;
        };

        const warnSize = Math.max(10, Math.round(canvas.grid.size * 0.15));
        const featherSize = Math.max(9, Math.round(canvas.grid.size * 0.13));

        const warnStyle = foundry.canvas.containers.PreciseText.getTextStyle({
            fontFamily: 'Signika',
            fontSize: warnSize,
            fontWeight: '700',
            fill: '#ff6d33ff',
            stroke: '#000000',
            strokeThickness: Math.max(3, Math.round(warnSize * 0.2)),
            align: 'center'
        });

        const featherStyle = foundry.canvas.containers.PreciseText.getTextStyle({
            fontFamily: 'Font Awesome 6 Pro',
            fontSize: featherSize,
            fontWeight: '900',
            fill: '#66bb6a',
            stroke: '#000000',
            strokeThickness: Math.max(3, Math.round(featherSize * 0.25)),
            align: 'center'
        });

        for (const terrainCell of terrainCells ?? [])
            textLayer.addChild(pathGlyph(besideBand(terrainCell), '⚠', warnStyle));

        for (const savedCell of savedCells ?? [])
            textLayer.addChild(pathGlyph(besideBand(savedCell), '\uf52d', featherStyle));
    }

    /**
     * Badge on the dragged path where a Boost or Overcharge band starts.
     * @param {object[]} segLines pending segment lines of this refresh
     * @param {{x: number, y: number, color: number, waypointKey: string, planned: boolean, isFree: boolean, isForce: boolean}[]} renderPts path points with their tier colors
     * @param {PIXI.Container} textLayer
     * @returns {{from: {x: number, y: number}, to: {x: number, y: number}, point: {x: number, y: number}}[]} the badge spots
     */
    _drawBandStarts(segLines, renderPts, textLayer)
    {
        const ranges = this._speedRanges();

        const starts = ranges
            .map((range, index) => ({ range, before: ranges[index - 1] }))
            .filter(({ range, before }) => before && (range.icon || BAND_START_ICONS[range.name]));

        if (!starts.length)
            return [];

        const segByKey = new Map(segLines.map(segLine => [segLine.waypointKey, segLine]));
        const spots = [];
        const spotAt = (range, from, to, frac) => ({ range, from, to, point: { x: from.x + (to.x - from.x) * frac, y: from.y + (to.y - from.y) * frac } });

        for (let index = 1; index < renderPts.length; index++)
        {
            const from = renderPts[index - 1];
            const to = renderPts[index];

            if (!to.planned || to.isFree || to.isForce)
                continue;

            const segLine = segByKey.get(to.waypointKey);

            if (segLine?.isBlink && !(segLine.centroids?.length >= 2))
            {
                const baseCum = Number(segLine.baseCum ?? 0);
                const segCost = Number(segLine.segCost ?? 0);

                if (!(segCost > 0))
                    continue;

                for (const { range, before } of starts)
                {
                    if (baseCum <= before.max + 1e-9 && baseCum + segCost > before.max + 1e-9)
                        spots.push(spotAt(range, from, to, (before.max - baseCum) / segCost));
                }

                continue;
            }

            for (const { range, before } of starts)
            {
                if (from.color === Number(before.color) && to.color === Number(range.color))
                    spots.push(spotAt(range, from, to, 0.5));
            }
        }

        const scale = pathBadgeScale();

        for (const { range, point } of spots)
        {
            const badge = pathBadge(point.x, point.y, scale);
            addBandIcon(badge, range.icon || BAND_START_ICONS[range.name], scale);
            textLayer.addChild(badge);
        }

        return spots;
    }

    /** LA move-data for a PASSED waypoint by movementId; null for live drag (no movementId) or no LA entry (pre-LA or debug move). */
    _passedMoveData(waypoint)
    {
        if (waypoint?.stage !== 'passed' || !waypoint.movementId)
            return null;

        const laApi = game.modules.get(MODULE_ID)?.api;
        const moves = laApi?.getMoveDataList?.(this.token.document.id) ?? [];
        return moves.find(move => move.movementId === waypoint.movementId) || null;
    }

    // Sums regular move costs up to this waypoint; free moves contribute 0, matching the cap exclusion.
    _cumulativeRegularCostThrough(waypoint)
    {
        const sourceHistory = this.token.document._source?._movementHistory ?? [];
        if (!sourceHistory.length)
            return 0;

        const laApi = game.modules.get(MODULE_ID)?.api;
        const moves = laApi?.getMoveDataList?.(this.token.document.id) ?? [];
        const sceneDistance = canvas.scene?.dimensions?.distance ?? 1;

        if (this._laRegularMovesSource !== moves)
        {
            this._laRegularMovesSource = moves;
            this._laRegularMoves = new Map(
                moves.filter(moveEntry => moveEntry.isDrag && !moveEntry.isFreeMovement && moveEntry.movementId).map(moveEntry => [moveEntry.movementId, moveEntry])
            );
        }

        const regularMoves = this._laRegularMoves;

        let total = 0;
        const countedOverrides = new Set();
        let inWaypointMove = false;

        for (const entry of sourceHistory)
        {
            if (entry.movementId === waypoint.movementId)
                inWaypointMove = true;
            else if (inWaypointMove)
                break;

            const laMove = regularMoves.get(entry.movementId);

            if (laMove?.costOverridden)
            {
                // Billed once per movement, not per measured segment.
                if (!countedOverrides.has(entry.movementId))
                {
                    countedOverrides.add(entry.movementId);
                    total += (laMove.movementCost ?? 0) * sceneDistance;
                }
            }
            else if (laMove)
            {
                const cost = entry.cost;
                if (cost !== null && cost !== undefined && cost !== Infinity)
                    total += cost;
            }

            // hex centers are irrational, so snapped vs recorded coords drift by float hairs
            if (entry.movementId === waypoint.movementId
                && Math.abs(entry.x - waypoint.x) < 1 && Math.abs(entry.y - waypoint.y) < 1
                && Math.abs((entry.elevation ?? 0) - (waypoint.elevation ?? 0)) < 0.001)
                break;
        }

        return total;
    }

    _tierForWaypoint(waypoint)
    {
        if (!settingOn())
            return undefined;
        if (waypoint.measurement?.lancerStraightBlocked)
            return null;

        const ranges = this._speedRanges();
        if (!ranges.length)
            return undefined;

        const total = this._tierTotalFor(waypoint);

        for (const range of ranges)
        {
            if (total <= range.max + 1e-9)
                return range;
        }

        return null; // over max
    }

    _tierTotalFor(waypoint)
    {
        const mCost = Number(waypoint.measurement?.cost);

        if (waypoint.stage === 'passed' && this._passedMoveData(waypoint))
            return this._cumulativeRegularCostThrough(waypoint);
        if (Number.isFinite(mCost))
            return mCost;
        if (waypoint.stage === 'passed')
            return this._cumulativeRegularCostThrough(waypoint);

        const laApi = game.modules.get(MODULE_ID)?.api;
        const prior = Number(laApi?.getIntentionalMoveData?.(this.token.document.id)?.moved ?? 0);
        let lastPassed = waypoint.previous;
        while (lastPassed && lastPassed.stage !== 'passed')
            lastPassed = lastPassed.previous;

        const passedCost = Number(lastPassed?.measurement?.cost ?? 0);
        const dragDelta = Math.max(0, Number(waypoint.measurement?.cost ?? 0) - passedCost);
        return prior + dragDelta;
    }

    _bandIndexFor(waypoint)
    {
        if (!settingOn())
            return null;

        const ranges = this._speedRanges();
        if (!ranges.length)
            return null;

        const total = this._tierTotalFor(waypoint);
        const index = ranges.findIndex(range => total <= range.max + 1e-9);
        if (index >= 0)
            return index;

        const lastMax = ranges.at(-1).max;
        const size = lastMax - (ranges.at(-2)?.max ?? 0);
        return ranges.length + (size > 0 ? Math.floor((total - lastMax - 1e-9) / size) : 0);
    }

    _computeSegmentStyle(waypoint)
    {
        const base = super._getSegmentStyle(waypoint);
        if (!settingOn())
            return base;
        if (!base.width)
            return base;
        if (waypoint.action === 'forced')
            return { ...base, color: forceMoveColor() };
        if (parseAction(waypoint.action).free)
            return { ...base, color: freeMoveColor() };

        if (waypoint.stage !== 'passed')
        {
            if (isForceDebugMovement())
                return { ...base, alpha: 0 };
            if (isForceFreeMovement())
                return { ...base, color: freeMoveColor() };
        }
        else
        {
            const moveData = this._passedMoveData(waypoint);
            if (moveData && moveData.isForceMovement)
                return { ...base, color: forceMoveColor() };
            if (moveData && (moveData.isFreeMovement || !moveData.isDrag))
                return { ...base, color: freeMoveColor() };
            // No LA entry but a real movementId = debug-mode move; skip drawing it.
            if (waypoint.movementId && moveData === null
                && (game.modules.get(MODULE_ID)?.api?.getMoveDataList?.(this.token.document.id)?.length ?? 0) > 0)

                return { ...base, alpha: 0 };

        }

        const tier = this._tierForWaypoint(waypoint);
        if (tier === undefined)
            return base;
        if (tier === null)
            return { ...base, color: 0x000000, alpha: 0.6 };
        return { ...base, color: tier.color };
    }

    _getWaypointStyle(waypoint)
    {
        if (waypoint?._laSilent || this._quietBend(waypoint))
            return { radius: 0 };
        return super._getWaypointStyle(waypoint);
    }

    _quietBend(waypoint)
    {
        return !!waypoint && Number(waypoint.measurement?.lancerStraightLost ?? 0) <= 0 && waypoint.action !== 'climb' && waypoint.action !== 'ignore'
            && !!(/** @type {any} */ (this.token))._laRouteBends?.has(`${Math.round(waypoint.x)}|${Math.round(waypoint.y)}`);
    }

    _getSegmentStyle(waypoint)
    {
        if (waypoint?._laSilent)
            return { width: 0 };
        // Debug moves draw no cost decorations.
        if (waypoint?.stage !== 'passed' && isForceDebugMovement())
            return this._computeSegmentStyle(waypoint);
        // auto-climb sub-segment: the group's polyline handles it, hide the native line.
        if (waypoint?.measurement?.lancerSkipNativeSegment === true)
            return { width: 0 };

        const cells = waypoint?.measurement?.lancerClimbCells;
        if (!climbWaypointsOn() && waypoint?.stage !== 'passed' && Array.isArray(cells) && cells.length && Array.isArray(this._pendingClimbCells))
            this._pendingClimbCells.push(...cells);

        const tCells = waypoint?.measurement?.lancerTerrainCells;
        if (waypoint?.stage !== 'passed' && Array.isArray(tCells) && tCells.length && Array.isArray(this._pendingTerrainCells))
            this._pendingTerrainCells.push(...tCells);

        const sCells = waypoint?.measurement?.lancerSavedCells;
        if (waypoint?.stage !== 'passed' && Array.isArray(sCells) && sCells.length && Array.isArray(this._pendingSavedCells))
            this._pendingSavedCells.push(...sCells);

        const style = this._computeSegmentStyle(waypoint);
        if (!perStepRenderOn())
            return style;
        if (style.alpha === 0)
            return style;

        const centroids = waypoint?.measurement?.lancerStepCentroids;
        const hasCentroids = Array.isArray(centroids) && centroids.length >= 2;
        const isBlink = parseAction(waypoint.action).base === 'blink';
        const blinkWithoutCentroids = isBlink && !hasCentroids && !canvas.grid?.isGridless;

        if ((hasCentroids || blinkWithoutCentroids) && Array.isArray(this._pendingSegmentLines))
        {
            const baseCum = this._segmentBaseCumulative(waypoint);
            const isFree = style.color === freeMoveColor();
            const isForce = waypoint.action === 'forced' || style.color === forceMoveColor();
            const moveData = waypoint.stage === 'passed' ? this._passedMoveData(waypoint) : null;
            const sceneDistance = canvas.scene?.dimensions?.distance ?? 1;

            const turnBurn = moveData?.costOverridden ? 0 : Number(waypoint?.measurement?.lancerStraightBurn ?? 0);

            // Overridden legs color by billed cost, not the measured dogleg.
            const segCost = moveData?.costOverridden
                ? (moveData.movementCost ?? 0) * sceneDistance
                : Number(waypoint?.measurement?.backward?.cost ?? 0) - turnBurn;

            const waypointKey = `${Math.round(waypoint.x ?? 0)}|${Math.round(waypoint.y ?? 0)}|${Math.round((waypoint.elevation ?? 0) * 1000)}`;
            this._pendingSegmentLines.push({ centroids: hasCentroids ? centroids : [], style, baseCum: baseCum + turnBurn, segCost, isFree, isForce, isBlink, pattern: patternForWaypoint(waypoint), waypointKey });
            return { ...style, width: 0 };
        }

        // No polyline to draw (e.g. gridless), so keep the native line.
        return style;
    }

    _segmentBaseCumulative(waypoint)
    {
        if (waypoint?.stage === 'passed')
            return this._cumulativeRegularCostThrough(waypoint?.previous ?? waypoint);

        const laApi = game.modules.get(MODULE_ID)?.api;
        const prior = Number(laApi?.getIntentionalMoveData?.(this.token.document.id)?.moved ?? 0);
        let lastPassed = waypoint.previous;
        while (lastPassed && lastPassed.stage !== 'passed')
            lastPassed = lastPassed.previous;

        const passedCost = Number(lastPassed?.measurement?.cost ?? 0);
        const segStart = Number(waypoint.previous?.measurement?.cost ?? passedCost);
        return prior + Math.max(0, segStart - passedCost);
    }

    _tierColorAtDistance(totalDist)
    {
        if (!settingOn())
            return null;

        const ranges = this._speedRanges();
        if (!ranges.length)
            return null;

        for (const range of ranges)
        {
            if (totalDist <= range.max + 1e-9)
                return range.color;
        }

        return 0x000000;
    }

    _getGridHighlightStyle(waypoint, offset)
    {
        let style = this._laGridHighlightStyle(waypoint, offset);
        if (!(style?.alpha > 0))
            return style;

        if (waypoint._laBrushed || parseAction(waypoint.action).base === 'ignore')
        {
            const texture = hatchTexture();

            if (texture)
            {
                const scale = canvas.grid.size / (texture.width * HATCH_TILES);
                style = { ...style, texture, matrix: new PIXI.Matrix().scale(scale, scale) };
            }
        }

        if (isHexUnderTerrain(offset.j, offset.i, waypoint.elevation ?? 0))
            style = { ...style, alpha: style.alpha * UNDER_TERRAIN_ALPHA };
        return style;
    }

    _laGridHighlightStyle(waypoint, offset)
    {
        // Silent region-boundary waypoint (animation slowdown only).
        if (waypoint._laSilent)
            return { alpha: 0 };

        const base = super._getGridHighlightStyle(waypoint, offset);

        // Tag each cell with its waypoint key + Foundry's shape center so _flushClimbArrows draws the polyline through the black-dot center.
        if (base?.alpha > 0 && settingOn())
        {
            const anyGlobal = /** @type {any} */ (globalThis);
            anyGlobal._laHexPaintCellsOrdered = anyGlobal._laHexPaintCellsOrdered || [];
            let centerPt = waypoint.center;

            if (!centerPt)
            {
                try
                {
                    centerPt = this.token.document.getCenterPoint(waypoint);
                }
                catch
                {
                    centerPt = null;
                }
            }

            const waypointKey = `${Math.round(waypoint.x ?? 0)}|${Math.round(waypoint.y ?? 0)}|${Math.round((waypoint.elevation ?? 0) * 1000)}`;
            // Capture the tier color now so the polyline matches the hex paint (same cumulative cost).
            const isForcedHere = waypoint.action === 'forced';
            const isFreeHere = parseAction(waypoint.action).free || (waypoint.stage !== 'passed' && isForceFreeMovement());
            let tierColor = null;

            if (settingOn() && !isForcedHere
                && !(waypoint.stage !== 'passed' && isForceDebugMovement())
                && !isFreeHere)
            {
                const tier = this._tierForWaypoint(waypoint);
                if (tier === null)
                    tierColor = 0x000000;
                else if (tier !== undefined)
                    tierColor = tier.color;
            }

            anyGlobal._laHexPaintCellsOrdered.push({
                cellKey: `(${offset.i},${offset.j})`,
                offset: { i: offset.i, j: offset.j },
                waypoint,
                waypointKey,
                waypointCenter: centerPt ? { x: centerPt.x, y: centerPt.y } : null,
                tierColor,
                isForce: isForcedHere,
                isFree: isFreeHere,
                pattern: patternForWaypoint(waypoint)
            });
        }

        if (!settingOn())
            return base;
        if (!(base.alpha > 0))
            return base;
        if (waypoint.action === 'forced')
            return { ...base, color: forceMoveColor(), alpha: 0.35 };
        if (parseAction(waypoint.action).free)
            return { ...base, color: freeMoveColor(), alpha: 0.35 };

        if (waypoint.stage !== 'passed')
        {
            if (isForceDebugMovement())
                return { ...base, alpha: 0 };
            if (isForceFreeMovement())
                return { ...base, color: freeMoveColor(), alpha: 0.35 };
        }
        else
        {
            const moveData = this._passedMoveData(waypoint);
            if (moveData && moveData.isForceMovement)
                return { ...base, color: forceMoveColor(), alpha: 0.35 };
            if (moveData && (moveData.isFreeMovement || !moveData.isDrag))
                return { ...base, color: freeMoveColor(), alpha: 0.35 };
            if (waypoint.movementId && moveData === null
                && (game.modules.get(MODULE_ID)?.api?.getMoveDataList?.(this.token.document.id)?.length ?? 0) > 0)

                return { ...base, alpha: 0 };

        }

        const tier = this._tierForWaypoint(waypoint);
        if (tier === undefined)
            return base;
        if (tier === null)
            return { ...base, color: 0x000000, alpha: 0.35 };
        return { ...base, color: tier.color, alpha: 0.35 };
    }

    _getWaypointLabelContext(waypoint, _state)
    {
        if (!settingOn())
        {
            const base = super._getWaypointLabelContext(waypoint, _state);
            if (base?.position)
                base.position = _isoProjectLabelPos(base.position, this);
            return base;
        }

        if (!waypoint.previous)
            return null;
        const turnLabel = Number(waypoint.measurement?.lancerStraightLost ?? 0) > 0;
        if ((!waypoint.explicit || this._quietBend(waypoint)) && !turnLabel && waypoint.next
            && waypoint.actionConfig?.visualize && waypoint.next.actionConfig?.visualize
            && waypoint.action === waypoint.next.action)
            return null;
        if (waypoint.stage === 'passed' && waypoint.next?.stage === 'pending')
            return null;

        const measurement = waypoint.measurement;
        if (!measurement)
            return null;

        const ray = waypoint.ray;
        if (!ray)
            return null;

        const isForceLabel = waypoint.action === 'forced';
        const isFreeLabel = parseAction(waypoint.action).free;
        const isZeroCostLabel = isForceLabel || isFreeLabel;
        const ownLost = isZeroCostLabel ? 0 : Number(measurement.lancerStraightLost ?? 0);
        const totalCost = round(measurement.cost + ownLost);
        let deltaCost = round((measurement.backward?.cost ?? 0) + ownLost - Number(waypoint.previous?.measurement?.lancerStraightLost ?? 0));
        // Measure delta against the last user-clicked waypoint, skipping silents and intermediates.
        const skip = (wp) => wp && (!wp.explicit || wp.intermediate || this._quietBend(wp)) && Number(wp.measurement?.lancerStraightLost ?? 0) <= 0;

        if (skip(waypoint.previous))
        {
            let prev = waypoint.previous;
            while (skip(prev))
                prev = prev.previous;

            deltaCost = totalCost - round((prev?.measurement?.cost ?? 0) + Number(prev?.measurement?.lancerStraightLost ?? 0));
        }

        // Endpoint shows the landing elevation; mid-path waypoints show their planned (held) altitude.
        const destElev = (waypoint.next || waypoint.stage !== 'planned')
            ? (waypoint.elevation ?? this.token.document.elevation ?? 0)
            : elevationForPreview(this.token.document, waypoint);

        const leg = [waypoint.previous, waypoint];
        while (skip(leg[0]) && leg[0].previous)
            leg.unshift(leg[0].previous);

        const legElevation = wp => (wp === waypoint ? destElev : (wp.elevation ?? this.token.document.elevation ?? 0));
        const movedAcross = leg.slice(1).some((wp, index) => wp.x !== leg[index].x || wp.y !== leg[index].y);
        const across = movedAcross ? (measurement.distance ?? 0) - (leg[0].measurement?.distance ?? 0) : 0;
        const climbed = leg.slice(1).reduce((sum, wp, index) => sum + Math.abs(legElevation(wp) - legElevation(leg[index])), 0);
        const diagonal = movedAcross ? leg.slice(1).reduce((sum, wp) => sum + (Number(wp.measurement?.lancerDiagonal) || 0), 0) : 0;
        const legDistance = round(across + snapElevationForDisplay(climbed) - diagonal);

        let elevFrom = waypoint.previous;
        while (skip(elevFrom) && elevFrom.stage !== 'passed' && elevFrom.previous)
            elevFrom = elevFrom.previous;

        const prevElev = elevFrom?.elevation ?? this.token.document.elevation ?? 0;
        const elevDelta = snapElevationForDisplay(destElev - prevElev);

        const elevArrow = elevDelta > 0 ? 'fa-solid fa-arrow-up'
            : elevDelta < 0 ? 'fa-solid fa-arrow-down'
                : '';

        // Penalty stamps sit on group-end waypoints (silents split cost groups), so sum the whole leg.
        const debugMove = isForceDebugMovement();
        const extraOf = wp => (wp.measurement?.lancerClimbMalus ?? 0) + (wp.measurement?.lancerTerrainPenalty ?? 0) + (wp.measurement?.lancerJumpExtra ?? 0);
        let penaltyRaw = extraOf(waypoint);
        let zoneRaw = !!measurement.lancerPenaltyZone;
        let lostRaw = ownLost;

        for (let prevWp = waypoint.previous; prevWp && skip(prevWp) && prevWp.stage !== 'passed'; prevWp = prevWp.previous)
        {
            penaltyRaw += extraOf(prevWp);
            zoneRaw = zoneRaw || !!prevWp.measurement?.lancerPenaltyZone;
            lostRaw += Number(prevWp.measurement?.lancerStraightLost ?? 0);
        }

        const penalty = debugMove ? 0 : round(penaltyRaw);
        const penaltyZone = !debugMove && zoneRaw;
        const lost = debugMove || isZeroCostLabel ? 0 : round(lostRaw);

        const sceneDistance = canvas.scene?.dimensions?.distance ?? 1;
        const savedRaw = legDistance + penaltyRaw - (deltaCost - ownLost);
        const saved = debugMove || isZeroCostLabel || savedRaw < sceneDistance - 1e-6 ? 0 : round(savedRaw);
        const showSecondLine = !debugMove && !!(elevArrow || penalty || penaltyZone || saved);
        const units = canvas.scene?.grid?.units ?? '';
        const isLast = !waypoint.next;
        const uiScale = canvas.dimensions.uiScale;

        let ringColor = '';

        try
        {
            const kindColor = isFreeLabel ? freeMoveColor() : isForceLabel ? forceMoveColor() : this._tierForWaypoint(waypoint)?.color;
            if (kindColor !== undefined && kindColor !== null)
                ringColor = PIXI.Color.shared.setValue(kindColor).toHex();
        }
        catch
        { /* neutral ring */ }

        const labelPos = _isoProjectLabelPos({ x: ray.B.x, y: ray.B.y }, this);

        return {
            cssClass: [isLast ? 'last' : '', isForceLabel ? 'force' : '', isFreeLabel ? 'free' : ''].filter(Boolean).join(' '),
            position: labelPos,
            uiScale,
            action: waypoint.actionConfig,
            totalCost,
            showNotch: !debugMove,
            notch: legDistance,
            elevArrow,
            elevAbs: Math.abs(elevDelta),
            penalty,
            penaltyZone,
            saved,
            lost,
            showSecondLine,
            ringColor,
            showPathfind: isLast && !!getModuleSetting('pathfindDragMovement'),
            pathfindOn: pathfindDragEnabled(),
            showElevMode: isLast && !!currentElevationMode(),
            elevMode: currentElevationMode(),
            elevIcon: currentElevationMode() === 'hold' ? 'fa-arrow-up-to-line' : 'fa-arrow-down-to-line',
            showStraight: isLast,
            straightOn: straightLineFor(this.token.document, waypoint.action),
            straightIcon: STRAIGHT_BADGE_ICON,
            showElevationCost: isLast && parseAction(getCurrentMovementType()).base === 'walk',
            elevationCostOff: isClimbingImmune(this.token.document),
            elevationCostIcon: ELEVATION_COST_BADGE_ICON,
            units
        };
    }
}

import { thtGroundAt as _thtGroundAt } from './movement-utils.js';

function _measureTerrainElevDisabled()
{
    return getModuleSetting('terrainElevationMode', 'both') !== 'both';
}

const LOS_KEY = 'ruler-los';
const EMPTY_SPACE_HEIGHT = laTokenHeight(/** @type {any} */ ({ height: 1 }));

let _sightlineMode = false;
let _sightlineVerdict = null;

export function sightlineModeActive()
{
    return _sightlineMode;
}

function toggleSightlineMode()
{
    _sightlineMode = !_sightlineMode;
    _sightlineVerdict = null;
    clearSightlines(LOS_KEY);
    const ruler = canvas.controls?.ruler;
    ruler?._refreshSightlines?.();
    Hooks.callAll('lancer-automations.sightlineModeChanged', _sightlineMode);
    ruler?.refresh();
}

function _sightlineRef(point)
{
    const token = canvas.tokens?.placeables?.find(candidate => tokenHitTest(candidate, point.x, point.y)) ?? null;
    if (token)
        return token;

    const center = canvas.grid.getCenterPoint(point);
    const ground = _thtGroundAt(center);
    return {
        x: center.x,
        y: center.y,
        h: ground + (point.elevation || 0) + EMPTY_SPACE_HEIGHT,
        cells: [center]
    };
}

function _sightlineVerdictFor(result)
{
    if (!result)
        return null;
    if (result.rays.some(ray => ray.clear))
        return 'clear';
    return result.witness ? 'peek' : 'blocked';
}

// Recasts the core measure-label context into the token-ruler badge shape.
function _measureBadgeContext(ctx, waypoint)
{
    const isLast = !waypoint.next;
    // The arrow carries the direction, so the row shows how far this step climbed or dropped, never the absolute height.
    const step = Number(ctx.elevation?.step ?? 0) || 0;
    const elevIcon = step > 0 ? 'fa-solid fa-arrow-up' : step < 0 ? 'fa-solid fa-arrow-down' : '';
    const delta = ctx.distance?.delta ?? '';
    const total = ctx.distance?.total ?? '';
    const horizontal = ctx.distance?.flatHidden === false ? ctx.distance.flat : '';
    const los = isLast ? _sightlineVerdict : null;
    const deltaDistance = los ? '' : delta;

    // Core lifts every label 16px; the endpoint needs it because the cursor sits there, the rest read better centred.
    const position = isLast
        ? ctx.position
        : { x: ctx.position.x, y: ctx.position.y + (16 * ctx.uiScale) };

    return {
        ...ctx,
        cssClass: [isLast ? 'last' : '', ctx.secret ? 'secret' : '', los ? `los-${los}` : ''].filter(Boolean).join(' '),
        position,
        iconClass: _sightlineMode ? 'fa-solid fa-eye' : (ctx.action?.icon ?? 'fa-solid fa-ruler'),
        totalDistance: total,
        horizontal,
        deltaDistance,
        los,
        losIcon: los === 'blocked' ? 'fa-solid fa-eye-slash' : 'fa-solid fa-eye',
        losLabel: los ? localize(`LA.ruler.los.${los}`) : '',
        elevIcon,
        elevAbs: Math.abs(step),
        showSecondLine: !!(deltaDistance || horizontal !== '' || elevIcon)
    };
}

class LancerCanvasRuler extends foundry.canvas.interaction.Ruler
{
    static get WAYPOINT_LABEL_TEMPLATE()
    {
        if (!settingOn())
            return foundry.canvas.interaction.Ruler.WAYPOINT_LABEL_TEMPLATE;
        return MEASURE_LABEL_TEMPLATE;
    }

    static getSnappedPoint(point)
    {
        if (!getModuleSetting(MEASURE_SNAP_CENTER))
            return super.getSnappedPoint(point);
        return canvas.grid.getSnappedPoint({ x: point.x, y: point.y }, { mode: globalThis.CONST.GRID_SNAPPING_MODES.CENTER, resolution: 1 });
    }

    _onDragStart(event)
    {
        super._onDragStart(event);
        this._laLastCell = undefined;
    }

    _onPathChange()
    {
        this._laLegs = null;
        this._refreshSightlines();
        super._onPathChange();
    }

    _refreshSightlines()
    {
        if (!this.user?.isSelf)
            return;
        _sightlineVerdict = null;

        if (!_sightlineMode || !this.active || !getModuleSetting('lancerLos'))
        {
            clearSightlines(LOS_KEY);
            return;
        }

        const path = this.path;
        const from = path?.[0];
        const to = path?.at?.(-1);

        if (!from || from === to)
        {
            clearSightlines(LOS_KEY);
            return;
        }

        const viewer = _sightlineRef(from);
        const target = _sightlineRef(to);

        if (viewer === target)
        {
            clearSightlines(LOS_KEY);
            return;
        }

        const [result] = drawSightlines(LOS_KEY, viewer, [target]);
        _sightlineVerdict = _sightlineVerdictFor(result);
    }

    destroy()
    {
        clearSightlines(LOS_KEY);
        return super.destroy();
    }

    _getSegmentStyle(waypoint)
    {
        if (this.user?.isSelf && _sightlineMode && getModuleSetting('lancerLos') && (this.path?.length ?? 0) === 2)
            return { width: 0, alpha: 0 };
        return super._getSegmentStyle(waypoint);
    }

    _onMouseMove(event)
    {
        super._onMouseMove(event);
        if (!this.active)
            return;

        const end = this.path?.at?.(-1);
        if (!end)
            return;

        const offset = canvas.grid.getOffset(end);
        const key = `${offset.i},${offset.j}`;

        if (key === this._laLastCell)
            return;
        if (this._laLastCell !== undefined)
            playUiSound('tokenDrag');
        this._laLastCell = key;
    }

    _addDragWaypoint(point, options)
    {
        const before = this.path?.length ?? 0;
        const result = super._addDragWaypoint(point, options);

        if ((this.path?.length ?? 0) > before)
            playUiSound(WAYPOINT_ADD_SOUND);
        return result;
    }

    _removeDragWaypoint()
    {
        const hadWaypoint = (this.path?.length ?? 0) > 2;
        const result = super._removeDragWaypoint();

        if (hadWaypoint)
            playUiSound(WAYPOINT_REMOVE_SOUND);
        return result;
    }

    _getWaypointLabelContext(waypoint, state)
    {
        const ctx = this._coreLabelContext(waypoint, state);
        if (!ctx || !settingOn())
            return ctx;
        return _measureBadgeContext(ctx, waypoint);
    }

    _measureLegs()
    {
        const path = this.path ?? [];

        if (path.length < 2)
        {
            this._laLegs = null;
            return null;
        }

        const ignoreGround = _measureTerrainElevDisabled();

        const full = path.map(point => ({
            x: point.x,
            y: point.y,
            elevation: (ignoreGround ? 0 : _thtGroundAt(point)) + (point.elevation || 0)
        }));

        const flat = path.map(point => ({ x: point.x, y: point.y, elevation: 0 }));
        this._laLegs = {
            length: path.length,
            total: canvas.grid.measurePath(full).waypoints.map(entry => entry.distance),
            flat: canvas.grid.measurePath(flat).waypoints.map(entry => entry.distance)
        };
        return this._laLegs;
    }

    _legsFor(waypoint)
    {
        let legs = this._laLegs;
        if (!legs || legs.length !== (this.path?.length ?? 0))
            legs = this._measureLegs();
        if (!legs)
            return null;

        const total = legs.total[waypoint.index];
        const flat = legs.flat[waypoint.index];

        if (!Number.isFinite(total) || !Number.isFinite(flat))
            return null;
        return { total, flat, back: total - (legs.total[waypoint.index - 1] ?? total) };
    }

    _coreLabelContext(waypoint, state)
    {
        const ctx = super._getWaypointLabelContext(waypoint, state);
        if (ctx?.position)
            ctx.position = _isoProjectLabelPos(ctx.position, this);
        if (!settingOn())
            return ctx;

        const legs = ctx?.distance ? this._legsFor(waypoint) : null;

        if (legs)
        {
            const total = round(legs.total);
            const flat = round(legs.flat);
            ctx.distance.total = total.toLocaleString(game.i18n.lang);
            ctx.distance.flat = flat.toLocaleString(game.i18n.lang);
            ctx.distance.flatHidden = total === flat;
            const back = round(legs.back);
            if (waypoint.index >= 2 && back)
                ctx.distance.delta = signedNumber(back);
        }

        if (!ctx?.elevation || !waypoint.previous)
            return ctx;

        const groundHere = _measureTerrainElevDisabled() ? 0 : _thtGroundAt(waypoint);
        const groundPrev = _measureTerrainElevDisabled() ? 0 : _thtGroundAt(waypoint.previous);
        const here = groundHere + (waypoint.elevation || 0);
        const prev = groundPrev + (waypoint.previous.elevation || 0);
        const delta = here - prev;
        ctx.elevation.total = here;
        ctx.elevation.step = delta;
        ctx.elevation.hidden = here === 0 && delta === 0;
        if (delta > 0)
        {
            ctx.elevation.icon = 'fa-solid fa-arrow-up';
            ctx.elevation.delta = `+${delta}`;
        }
        else if (delta < 0)
        {
            ctx.elevation.icon = 'fa-solid fa-arrow-down';
            ctx.elevation.delta = `${delta}`;
        }
        else
            delete ctx.elevation.delta;
        return ctx;
    }
}

function _applyLabelScale(value)
{
    document.documentElement.style.setProperty('--la-ruler-label-scale', String(Number(value) || 1));
}

function _applyLabelZoomBoost()
{
    const el = document.getElementById('measurement');
    if (!el || !canvas?.ready)
        return;

    const value = String(_labelZoomBoost());

    if (el.style.getPropertyValue('--la-ruler-zoom-boost') !== value)
        el.style.setProperty('--la-ruler-zoom-boost', value);
}

Hooks.once('init', () =>
{
    CONFIG.Token.rulerClass = LancerTokenRuler;
    CONFIG.Canvas.rulerClass = LancerCanvasRuler;
    game.settings.register(MODULE_ID, PER_STEP_RENDER, {
        scope: 'client',
        config: false,
        type: Boolean,
        default: true
    });
    game.settings.register(MODULE_ID, MEASURE_SNAP_CENTER, {
        scope: 'client',
        config: false,
        type: Boolean,
        default: true
    });
    game.settings.register(MODULE_ID, LABEL_SCALE, {
        scope: 'client',
        config: false,
        type: Number,
        default: 1,
        range: { min: 0.5, max: 2, step: 0.05 },
        onChange: value => _applyLabelScale(value)
    });
    _applyLabelScale(getModuleSetting(LABEL_SCALE));
    game.settings.register(MODULE_ID, LABEL_MIN_ZOOM, {
        scope: 'client',
        config: false,
        type: Number,
        default: 1,
        range: { min: 0, max: 2, step: 0.1 },
        onChange: () => _applyLabelZoomBoost()
    });
    game.keybindings.register(MODULE_ID, 'sightlineRuler', {
        name: 'LA.keybindings.sightlineRuler.name',
        hint: 'LA.keybindings.sightlineRuler.hint',
        editable: [{ key: 'Tab' }],
        onDown: () =>
        {
            if (game.activeTool !== 'ruler')
                return false;
            if (!getModuleSetting('lancerLos'))
                return false;
            toggleSightlineMode();
            return true;
        },
        repeat: false,
        precedence: globalThis.CONST.KEYBINDING_PRECEDENCE.PRIORITY
    });
});

Hooks.on('canvasPan', () => _applyLabelZoomBoost());

Hooks.on('canvasInit', board =>
{
    if (settingOn())
        board.loadTexturesOptions.additionalSources.push(...Object.values(BAND_START_ICONS));
});

// HUD only realigns on canvas.pan(); without this kick, waypoint labels stay at the previous scene's offsets after a swap.
Hooks.on('canvasReady', () =>
{
    _applyLabelZoomBoost();

    try
    {
        canvas.hud?.align();
    }
    catch
    {
        /* hud may not be rendered yet */
    }
});
