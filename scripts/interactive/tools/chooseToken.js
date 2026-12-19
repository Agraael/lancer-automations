/* global canvas, PIXI, game, ui, document, window */

import {
    isHexGrid, getHexCenter, pixelToOffset,
    drawHexAt, getOccupiedOffsets,
    getMinGridDistance,
    getInRangeOffsets, isPositionInRange,
} from "../../combat/grid-helpers.js";
import { getHexGroundElevation } from "../../combat/terrain-utils.js";
import { getModuleSetting } from "../../tools/settings-utils.js";
import { localizeFormat, localize } from "../../tools/string-utils.js";
import {
    _queueCard, _queueCardUrgent, _createInfoCard, _updateInfoCard, _removeInfoCard,
} from "../cards.js";

import {
    pointerToWorld, addGraphicsBelowTokens, addGraphicsAboveTokens, suppressTokenInteraction, destroyGraphics,
    createPickerSession, createCursorPreview, drawRangeHighlight, isPulseLosEnabled,
    _groupCellsByDistance, _makeRangePulseTick, gridLineWidth, makeText, TG, paintWithHalo, RANGE_GLOW, RANGE_PULSE_STYLE,
    usesArtOutline, paintArtOutline, clearArtOutline, tokenHitTest,
    _staticGridAlpha, resolveRangeGlow,
    suppressEvent, showOverlapStackPicker,
    teardownRangePulse,
} from "../canvas-helpers.js";
import { computeArea, CONE_AIM_ARROWS, coneFirerElevation } from "../area-geometry.js";
import { isoRangeReachActive, paintAreaShape } from "../iso-volume.js";
import { createShapePlacement, buildAreaLabels, tiltLabelEntries } from "../shape-placement-engine.js";
import { broadcastToolPresence, clearToolPresence } from "../presence.js";
import { isFriendly, isHostile } from "../../combat/overwatch.js";
import { hiddenFromActor } from "../../combat/hidden-targets.js";
import { playUiSound, playTargetingMove } from "../../tah/sound.js";
import { rangePulse, RANGE_PULSE_PRIORITY } from "../range-pulse-manager.js";
import { createAreaReachRules } from "./pickAreaTargetToggle.js";
import { weaponPulseRange } from "../../tools/weapon-bonus-utils.js";

/**
 * Prompts the user to select one or more tokens on the canvas.
 * @param {Token} [casterToken] - The token from which to measure range
 * @returns {Promise<Token[]|null>} Array of selected tokens or null if cancelled
 */
export function chooseToken(casterToken, options = {})
{
    const _opts = /** @type {any} */ (options);
    // A sensors range colors itself, anything else can name a glow or pass a raw color.
    const pickerGlow = resolveRangeGlow(_opts.glow ?? _opts.glowColor, _opts.range === 'sensors' ? RANGE_GLOW.sensor : RANGE_GLOW.manual);

    if (_opts.range === 'sensors')
        options = { ..._opts, range: casterToken?.actor?.system?.sensor_range ?? 10 };

    const disposition = /** @type {any} */ (options).disposition;

    if (disposition === 'friendly' || disposition === 'hostile')
    {
        const baseFilter = /** @type {any} */ (options).filter;
        const wantFriendly = disposition === 'friendly';
        options = { .../** @type {any} */ (options), filter: (token) =>
            (wantFriendly ? isFriendly(casterToken, token) : isHostile(casterToken, token))
            && (!baseFilter || baseFilter(token)) };
    }

    const _title = options.title || 'SELECT TARGETS';
    const _queue = options.urgent ? _queueCardUrgent : _queueCard;
    return _queue(() => new Promise((resolve) =>
    {
        const {
            range = null,
            includeSelf = true,
            filter = null,
            filterWarning = null,
            soft = true,
            selection = null,
            preSelected = [],
            count = 1,
            title,
            description = "",
            icon,
            headerClass = "",
            pattern = 'token',
            areaRange = null,
            areaCount = 1,
            elevationAware: optElevationAware = null,
            autoElevation: optAutoElevation = null,
            propagation: optPropagation = null,
            los: optLos = null,
            size = 1,
            allowEmptyConfirm = false,
            autoConfirm = false,
            warnHidden = true,
        } = /** @type {any} */ (options);

        const isBlastMode = pattern === 'blast';
        const isBurstMode = pattern === 'burst';
        const isConeMode = pattern === 'cone';
        const isLineMode = pattern === 'line';
        const isAreaMode = isBlastMode || isBurstMode || isConeMode || isLineMode;

        if (isAreaMode && (!areaRange || areaRange < 1))
        {
            console.error(`lancer-automations | chooseToken | pattern="${pattern}" requires areaRange >= 1`);
            resolve(null);
            return;
        }

        const effectiveAreaCount = isAreaMode ? (areaCount === 0 ? 1 : areaCount) : 0;

        let elevationAware = (optElevationAware === null || optElevationAware === undefined)
            ? !!getModuleSetting('tah.areaElevationAware')
            : !!optElevationAware;

        let autoElevation = (optAutoElevation === null || optAutoElevation === undefined)
            ? true
            : !!optAutoElevation;

        // Spread the area cell-to-cell from its origin; tall terrain blocks it. Needs elevationAware.
        let propagation = (optPropagation === null || optPropagation === undefined)
            ? !!getModuleSetting('areaSpread')
            : !!optPropagation;

        let losOn = (optLos === null || optLos === undefined) ? true : !!optLos;

        let selectionOnly = !!selection;
        const selectedTokens = new Set();
        const selectionHighlights = [];

        /** @type {Array<{id:number, center:{x:number,y:number}, graphics:any, affectedKeys:string[], candidates:Token[], included:Set<string>, ignoreFilter:boolean, elevation:number, elevationOffset:number, hostToken?:any, rotation?:number, tilt?:number, coneAim?:string|null, coneFirer?:any, outOfRange:boolean}>} */
        const placements = [];
        let placementSeq = 0;
        let areaController = null;

        const groundAtCenter = (centerPt) =>
        {
            const terrainAPI = globalThis.terrainHeightTools;
            if (!terrainAPI)
                return 0;

            const offset = pixelToOffset(centerPt.x, centerPt.y);
            return Number(getHexGroundElevation(offset.col, offset.row, terrainAPI)) || 0;
        };

        const resolvePlacementElevation = (placement) =>
            (autoElevation ? groundAtCenter(placement.center) : 0) + (Number(placement?.elevationOffset) || 0);

        const setPickerRangePulse = () =>
        {
            if (range === null || !casterToken)
                return;
            rangePulse.set('interactive:chooseToken', {
                priority: RANGE_PULSE_PRIORITY.INTERACTIVE,
                build: () =>
                {
                    const rangeHighlight = drawRangeHighlight(casterToken, range, RANGE_PULSE_STYLE.baseColor, RANGE_PULSE_STYLE.staticFillAlpha, includeSelf, {
                        glowColor: pickerGlow,
                        lineColor: RANGE_PULSE_STYLE.lineColor,
                        lineAlpha: _staticGridAlpha(RANGE_PULSE_STYLE.staticLineAlpha),
                        los: losOn,
                    });

                    const pulseGraphic = new PIXI.Graphics();
                    addGraphicsBelowTokens(pulseGraphic);

                    const hexesByDist = _groupCellsByDistance(
                        getOccupiedOffsets(casterToken),
                        getInRangeOffsets(casterToken, range, { includeSelf: true }),
                        isoRangeReachActive()
                    );

                    const wavePulse = _makeRangePulseTick(pulseGraphic, hexesByDist, range, { originToken: casterToken, glowColor: pickerGlow, los: losOn });
                    canvas.app.ticker.add(wavePulse);
                    return () => teardownRangePulse(wavePulse, rangeHighlight, pulseGraphic);
                },
            });
        };

        setPickerRangePulse();

        const { graphics: cursorPreview, dispose: disposeCursorPreview } = createCursorPreview();

        const hoverPulseGraphic = new PIXI.Graphics();
        canvas.stage.addChild(hoverPulseGraphic).eventMode = 'none';
        let hoverPulseToken = null;

        const footprintPath = (target, token) =>
        {
            if (isHexGrid())
            {
                for (const offset of getOccupiedOffsets(token))
                    drawHexAt(target, offset.col, offset.row);
            }
            else
                target.drawRect(token.document.x, token.document.y, token.document.width * canvas.grid.size, token.document.height * canvas.grid.size);
        };

        const hoverPulseTick = () =>
        {
            hoverPulseGraphic.clear();

            if (!hoverPulseToken)
            {
                clearArtOutline(hoverPulseGraphic);
                return;
            }

            if (usesArtOutline())
            {
                paintArtOutline(hoverPulseGraphic, hoverPulseToken, TG.inRange);
                return;
            }

            clearArtOutline(hoverPulseGraphic);
            const alpha = 0.35 + 0.55 * Math.abs(Math.sin(performance.now() / 220));
            paintWithHalo(hoverPulseGraphic, target => footprintPath(target, hoverPulseToken),
                { color: TG.inRange, lineWidth: 4, lineAlpha: alpha, fillAlpha: alpha * 0.25 });
        };

        canvas.app.ticker.add(hoverPulseTick);

        // repaint at the token's current cells each tick so the mark follows it
        const paintSelectionHighlight = (token, highlight) =>
        {
            highlight.clear();

            if (usesArtOutline())
            {
                paintArtOutline(highlight, token, TG.placed);
                return;
            }

            clearArtOutline(highlight);
            paintWithHalo(highlight, target => footprintPath(target, token),
                { color: TG.placed, lineWidth: 4, lineAlpha: 0.85, fillAlpha: 0.22 });
        };

        // Pulse the alpha of placed area graphics so the yellow highlight breathes.
        const areaPulseTick = () =>
        {
            if (placements.length === 0 && selectionHighlights.length === 0)
                return;

            const alpha = 0.65 + 0.35 * Math.sin(performance.now() / 280);

            for (const placement of placements)
            {
                if (placement.graphics)
                {
                    placement.graphics.alpha = alpha;
                    if (placement.graphics.labelLayer)
                        placement.graphics.labelLayer.alpha = alpha;
                }
            }

            for (const entry of selectionHighlights)
            {
                if (!entry.graphics)
                    continue;
                entry.graphics.alpha = usesArtOutline() ? 1 : alpha;
                const token = canvas.tokens.get(entry.tokenId);
                if (token)
                    paintSelectionHighlight(token, entry.graphics);
            }
        };

        canvas.app.ticker.add(areaPulseTick);

        const setHoverPulseTokenId = (tokenId) =>
        {
            hoverPulseToken = tokenId ? (canvas.tokens.get(tokenId) ?? null) : null;
        };

        const selectionIds = selection ? new Set(selection.map(token => token.id)) : null;
        const selectionHighlightGraphics = [];

        if (selection)
        {
            for (const token of selection)
            {
                const highlight = new PIXI.Graphics();
                paintWithHalo(highlight, target =>
                {
                    for (const offset of getOccupiedOffsets(token))
                    {
                        if (isHexGrid())
                            drawHexAt(target, offset.col, offset.row);
                        else
                        {
                            const cellCenter = getHexCenter(offset.col, offset.row);
                            target.drawRect(cellCenter.x - canvas.grid.size / 2, cellCenter.y - canvas.grid.size / 2, canvas.grid.size, canvas.grid.size);
                        }
                    }
                }, { color: TG.selected, lineWidth: 4, lineAlpha: 0.8, fillAlpha: 0.2 });
                canvas.stage.addChild(highlight).eventMode = 'none';
                selectionHighlightGraphics.push(highlight);
            }
        }

        const baseTokens = canvas.tokens.placeables.filter(token =>
        {
            if (!includeSelf && token.id === casterToken?.id)
                return false;
            if (token.document.hidden && !game.user.isGM)
                return false;
            if (!soft && filter && !filter(token))
                return false;
            return true;
        });

        const getActiveTokens = () =>
        {
            if (selectionOnly && selectionIds)
                return baseTokens.filter(token => selectionIds.has(token.id));
            return baseTokens;
        };

        let allTokens = getActiveTokens();

        const restoreTokenInteraction = suppressTokenInteraction();

        const doCleanup = () =>
        {
            clearToolPresence('chooseToken');
            disposeCursorPreview();
            canvas.app.ticker.remove(hoverPulseTick);
            canvas.app.ticker.remove(areaPulseTick);
            destroyGraphics(hoverPulseGraphic);
            rangePulse.clear('interactive:chooseToken');
            session.unbind();
            areaController?.dispose();
            selectionHighlightGraphics.forEach(destroyGraphics);
            selectionHighlights.forEach(entry => destroyGraphics(entry.graphics));
            for (const placement of placements)
                destroyGraphics(placement.graphics);
            placements.length = 0;

            restoreTokenInteraction();
            _removeInfoCard(cardEl);
            closeStackPopup();
        };

        const doConfirm = () =>
        {
            doCleanup();
            if (selectedTokens.size > 0)
                resolve(Array.from(selectedTokens));
            else
                resolve(allowEmptyConfirm ? [] : null);
        };

        const doCancel = () =>
        {
            doCleanup();
            resolve(null);
        };

        const computeWarnings = (token) =>
        {
            const msgs = [];

            if (!isAreaMode && range !== null && casterToken && !isPositionInRange(casterToken, token, range))
            {
                const dist = getMinGridDistance(casterToken, token);
                msgs.push(`Out of range (${dist} > ${range})`);
            }

            if (filter && !filter(token))
                msgs.push(filterWarning ?? 'Invalid target');

            if (warnHidden && !isAreaMode && hiddenFromActor(casterToken, token))
                msgs.push(localize('LA.hide.cardWarning'));
            return msgs;
        };

        // Recompute selectedTokens (union of per-placement included) + redraw selection highlights.
        const recomputeBlastSelection = () =>
        {
            selectionHighlights.splice(0).forEach(entry => destroyGraphics(entry.graphics));
            selectedTokens.clear();

            for (const placement of placements)
            {
                for (const id of placement.included)
                {
                    const token = canvas.tokens.get(id);
                    if (token)
                        selectedTokens.add(token);
                }
            }

            for (const token of selectedTokens)
                drawSelectionHighlight(token);
        };

        const enforceCountCap = () =>
        {
            if (count === -1)
                return;

            let total = 0;
            for (const placement of placements)
                total += placement.included.size;
            if (total <= count)
                return;

            for (let i = placements.length - 1; i >= 0 && total > count; i--)
            {
                const placement = placements[i];
                const ids = Array.from(placement.included);

                for (const id of ids)
                {
                    if (total <= count)
                        break;
                    placement.included.delete(id);
                    total--;
                }
            }
        };

        // Shared geometry (area-geometry.js). ctx carries the runtime toggles + token filters.
        const aoeCtx = () => ({ elevationAware, propagation, includeHidden: game.user.isGM, includeSelf, casterToken });

        // Burst: centered on a HOST token, symmetric [tokenElev - radius, tokenElev + radius].
        const tokensInBurst = (hostToken, radius) =>
            computeArea({ pattern: 'burst', hostToken, areaRange: radius }, aoeCtx());

        // caught/affected for a placement. tilt only matters for line; frozen placements pass theirs.
        const computeAreaFor = (center, elevation, rotation, tilt = 0, coneAim = 'flat', coneFirer = null) => computeArea({
            pattern: isLineMode ? 'line' : isConeMode ? 'cone' : 'blast',
            centerPt: center,
            areaRange,
            size,
            rotation,
            areaElev: elevation,
            tilt,
            coneAim,
            coneFirer,
        }, aoeCtx());

        // One elevation: ↑ positive / ↓ negative / ↕ for 0.
        const elevArrow = (elevation) =>
        {
            const value = Math.round(Number(elevation) || 0);
            return value > 0 ? `↑ ${value}` : value < 0 ? `↓ ${-value}` : `↕ 0`;
        };

        // Center elevation arrow + ±areaRange band suffix (blast/cone/burst reach).
        const bandStr = (elevation, coneAim = null) =>
        {
            const arrow = elevArrow(elevation);
            const extent = Math.round(areaRange);

            if (coneAim)
                return `${arrow}  ${CONE_AIM_ARROWS[coneAim] ?? ''}${extent}`;
            return extent > 0 ? `${arrow}  ±${extent}` : arrow;
        };

        const makeElevationLabel = (elev, center, gridSize) =>
        {
            const label = makeText(elevArrow(elev), {
                fontFamily: 'Arial',
                fontSize: Math.max(14, gridSize * 0.22),
                fill: 0xffffff,
                stroke: 0x000000,
                strokeThickness: gridLineWidth(4),
                fontWeight: 'bold',
            });

            label.anchor.set(0.5);
            label.x = center.x;
            label.y = center.y;
            return label;
        };

        // Single centered arrow + ±extent band (blast/cone/burst), matching the cursor's bandStr.
        const makeBandLabel = (elevation, center, coneAim = null, text = null) =>
        {
            const label = makeText(text ?? bandStr(elevation, coneAim), {
                fontFamily: 'Arial',
                fontSize: Math.max(14, canvas.grid.size * 0.22),
                fill: 0xffffff,
                stroke: 0x000000,
                strokeThickness: gridLineWidth(4),
                fontWeight: 'bold',
                align: 'center',
            });

            label.anchor.set(0.5);
            label.x = center.x;
            label.y = center.y;
            return label;
        };

        // Arrow label on one cell (tilted line).
        const makeCellNumber = (elevation, col, row) =>
        {
            const cellCenter = getHexCenter(col, row);

            const label = makeText(elevArrow(elevation), {
                fontFamily: 'Arial',
                fontSize: Math.max(11, canvas.grid.size * 0.18),
                fill: 0xffffff,
                stroke: 0x000000,
                strokeThickness: gridLineWidth(3),
                fontWeight: 'bold',
            });

            label.anchor.set(0.5);
            label.x = cellCenter.x;
            label.y = cellCenter.y;
            return label;
        };

        // A line is "tilted" only when its cells span more than one elevation.
        const cellsAreTilted = (elevByCell) =>
        {
            if (!elevByCell)
                return false;

            const elevations = [...elevByCell.values()];
            return elevations.some(elevation => elevation !== elevations[0]);
        };

        const drawBlastHighlight = (affected, { color = TG.placed, fillAlpha = 0.22, lineAlpha = 0.7, elevation = null, center = null, elevByCell = null, coneAim = null, rangeByCell = null, shape = null } = {}) =>
        {
            const container = new PIXI.Container();
            const gfx = new PIXI.Graphics();
            const labelLayer = new PIXI.Container();
            const above = new PIXI.Graphics();
            paintAreaShape(gfx, shape ? { pattern, centerPt: center, elev: elevation, areaRange, ...shape, affected, elevAware: elevationAware } : { affected }, { color, lineWidth: 2, lineAlpha: Math.min(1, lineAlpha + 0.1), fillAlpha }, gfx, above);
            container.addChild(gfx);
            labelLayer.addChild(above);

            if (elevationAware && cellsAreTilted(elevByCell))
            {
                for (const { col, row, elevation: cellElev } of tiltLabelEntries(elevByCell, center))
                    labelLayer.addChild(makeCellNumber(cellElev, col, row));
            }
            else if (elevationAware && center && elevByCell && rangeByCell?.size)
            {
                const spans = [...rangeByCell.values()];
                const text = `↑ ${Math.max(...spans.map(span => span.top)) - 1}\n↓ ${Math.min(...spans.map(span => span.bot))}`;
                labelLayer.addChild(makeBandLabel(elevation, center, null, text));
            }
            else if (elevationAware && center)
            {
                labelLayer.addChild(elevByCell
                    ? makeElevationLabel(elevation, center, canvas.grid.size)
                    : makeBandLabel(elevation, center, coneAim));
            }

            addGraphicsBelowTokens(container);
            if (labelLayer.children.length)
            {
                addGraphicsAboveTokens(labelLayer);
                container.labelLayer = labelLayer;
            }
            else
                labelLayer.destroy();
            return container;
        };

        const areaReach = range !== null || isConeMode || isLineMode ? weaponPulseRange({ Range: range ?? 0, Blast: areaRange }) : -1;
        const reachRules = isAreaMode ? createAreaReachRules({ casterToken, castRange: areaReach, pattern, areaRange, originRange: range ?? 0 }) : null;
        const areaOutOfRange = (result) => reachRules?.colorFor(result) === TG.outOfRange;

        const placeArea = (result) =>
        {
            if (!soft && areaOutOfRange(result))
            {
                ui.notifications.warn(localize(isBurstMode ? 'LA.notify.burstTargetOutOfRange' : isBlastMode ? 'LA.notify.blastCenterOutOfRange' : 'LA.notify.areaCenterOutOfRange'));
                return;
            }

            if (effectiveAreaCount !== -1 && placements.length >= effectiveAreaCount)
                destroyGraphics(placements.shift()?.graphics);

            const state = areaController.getState();
            const center = { x: result.labelPt.x, y: result.labelPt.y };

            const placement = {
                id: ++placementSeq,
                center,
                hostToken: result.hostToken,
                graphics: drawBlastHighlight(result.affected, { elevation: result.elev, center, elevByCell: result.elevByCell, coneAim: result.coneAim, rangeByCell: result.rangeByCell, shape: result }),
                affectedKeys: [...result.affected],
                candidates: result.caught,
                included: new Set(),
                ignoreFilter: false,
                elevation: result.elev,
                elevationOffset: isBurstMode ? 0 : state.elevOffset,
                rotation: state.rotation,
                tilt: state.tilt,
                coneAim: isConeMode ? (result.coneAim ?? 'flat') : null,
                coneFirer: result.coneFirer ?? null,
                outOfRange: areaOutOfRange(result),
            };

            for (const token of result.caught)
            {
                if (!filter || filter(token))
                    placement.included.add(token.id);
            }

            placements.push(placement);
            enforceCountCap();
            recomputeBlastSelection();
            refreshCard();
        };

        // Re-derive every placement from scratch (used when toggles change or Q/E is pressed).
        const recomputeAllPlacements = () =>
        {
            for (const placement of placements)
            {
                let caught, affected, elevByCell, rangeByCell, shape;

                if (placement.hostToken)
                {
                    placement.elevation = Number(placement.hostToken.document?.elevation) || 0;
                    shape = tokensInBurst(placement.hostToken, areaRange);
                    ({ caught, affected } = shape);
                }
                else
                {
                    placement.elevation = placement.coneFirer
                        ? coneFirerElevation(placement.coneFirer, autoElevation) + (Number(placement.elevationOffset) || 0)
                        : resolvePlacementElevation(placement);
                    shape = computeAreaFor(placement.center, placement.elevation, placement.rotation, placement.tilt, placement.coneAim ?? 'flat', placement.coneFirer);
                    ({ caught, affected, elevByCell, rangeByCell } = shape);
                }

                destroyGraphics(placement.graphics);
                placement.graphics = drawBlastHighlight(affected, { elevation: placement.elevation, center: placement.center, elevByCell, coneAim: placement.coneAim, rangeByCell, shape });
                placement.affectedKeys = [...affected];
                const oldIncluded = placement.included;
                placement.candidates = caught;
                // Preserve manual inclusions for tokens still in candidates; default-include new ones that pass filter.
                placement.included = new Set();

                for (const token of caught)
                {
                    if (oldIncluded.has(token.id))
                        placement.included.add(token.id);
                    else if (!filter || filter(token) || placement.ignoreFilter)
                        placement.included.add(token.id);
                }
            }

            enforceCountCap();
            recomputeBlastSelection();
            refreshCard();
            areaController?.redraw();
        };

        const removeBlast = (placementId) =>
        {
            const idx = placements.findIndex(placement => placement.id === placementId);
            if (idx === -1)
                return;
            destroyGraphics(placements[idx].graphics);
            placements.splice(idx, 1);
            recomputeBlastSelection();
            refreshCard();
        };

        const toggleAreaToken = (placementId, tokenId) =>
        {
            const placement = placements.find(candidate => candidate.id === placementId);
            if (!placement)
                return;

            if (placement.included.has(tokenId))
            {
                placement.included.delete(tokenId);
                recomputeBlastSelection();
                refreshCard();
                return;
            }

            const projected = new Set();

            for (const otherPlacement of placements)
            {
                for (const id of otherPlacement.included)
                    projected.add(id);
            }

            projected.add(tokenId);

            if (count !== -1 && projected.size > count)
            {
                ui.notifications.warn(localizeFormat('LA.notify.maxTargetsSelectedParen', { count }));
                return;
            }

            placement.included.add(tokenId);
            recomputeBlastSelection();
            refreshCard();
        };

        const toggleAreaFilter = (placementId) =>
        {
            const placement = placements.find(candidate => candidate.id === placementId);
            if (!placement)
                return;
            placement.ignoreFilter = !placement.ignoreFilter;
            refreshCard();
        };

        const blastPlacementData = () => placements.map((placement, idx) =>
        {
            const candidates = placement.candidates.map(candidateToken =>
            {
                const filterPass = !filter || filter(candidateToken);
                return {
                    id: candidateToken.id,
                    name: candidateToken.name,
                    img: candidateToken.document.texture.src,
                    included: placement.included.has(candidateToken.id),
                    filtered: !filterPass,
                    eligible: filterPass || placement.ignoreFilter,
                };
            });

            const hasFiltered = !!filter && candidates.some(candidate => candidate.filtered);

            return {
                id: placement.id,
                index: idx,
                label: localizeFormat('LA.measure.area', { n: idx + 1 }),
                count: placement.included.size,
                ignoreFilter: placement.ignoreFilter,
                hasFilter: !!filter,
                hasFiltered,
                centerOutOfRange: placement.outOfRange,
                elevation: Number(placement.elevation) || 0,
                elevationOffset: Number(placement.elevationOffset) || 0,
                candidates,
            };
        });

        const refreshCard = () =>
        {
            const warnings = {};

            for (const token of selectedTokens)
            {
                const msgs = computeWarnings(token);
                if (msgs.length > 0)
                    warnings[token.id] = msgs;
            }

            _updateInfoCard(cardEl, "chooseToken", {
                selectedTokens,
                warnings,
                pattern,
                placements: isAreaMode ? blastPlacementData() : null,
                areaCount: effectiveAreaCount,
                onDeselect: (tokenId) =>
                {
                    if (isBlastMode)
                    {
                        let changed = false;

                        for (const placement of placements)
                        {
                            if (placement.included.delete(tokenId))
                                changed = true;
                        }

                        if (changed)
                        {
                            recomputeBlastSelection();
                            refreshCard();
                        }

                        return;
                    }

                    const token = allTokens.find(candidate => candidate.id === tokenId);

                    if (token && selectedTokens.has(token))
                    {
                        selectedTokens.delete(token);
                        removeSelectionHighlight(token);
                        refreshCard();
                    }
                },
                onRemoveArea: removeBlast,
                onToggleAreaToken: toggleAreaToken,
                onToggleAreaFilter: toggleAreaFilter,
                onHoverToken: setHoverPulseTokenId,
                onUnhoverToken: () => setHoverPulseTokenId(null),
                elevationAware,
                autoElevation,
                onToggleElevationAware: () =>
                {
                    elevationAware = !elevationAware;
                    recomputeAllPlacements();
                },
                onToggleAutoElevation: () =>
                {
                    autoElevation = !autoElevation;
                    recomputeAllPlacements();
                },
                propagation,
                onTogglePropagation: () =>
                {
                    propagation = !propagation;
                    recomputeAllPlacements();
                },
            });
        };

        const cardEl = _createInfoCard("chooseToken", {
            title,
            icon: icon ?? (isBurstMode ? 'systems/lancer/assets/icons/aoe_burst.svg'
                : isConeMode ? 'systems/lancer/assets/icons/aoe_cone.svg'
                    : isLineMode ? 'systems/lancer/assets/icons/aoe_line.svg'
                        : isBlastMode ? 'systems/lancer/assets/icons/aoe_blast.svg'
                            : undefined),
            iconInvert: !icon && isAreaMode,
            headerClass,
            description,
            range,
            count,
            hasSelection: !!selection,
            showLosToggle: range !== null && !!casterToken && isPulseLosEnabled(),
            losOn,
            pattern,
            areaRange,
            areaCount: effectiveAreaCount,
            onConfirm: doConfirm,
            onCancel: doCancel
        });

        cardEl.find('[data-role="los-toggle"]').on('change', function ()
        {
            losOn = /** @type {HTMLInputElement} */ (this).checked;
            setPickerRangePulse();
        });

        if (selection)
        {
            cardEl.find('[data-role="selection-toggle"]').on('change', function ()
            {
                selectionOnly = /** @type {HTMLInputElement} */ (this).checked;
                allTokens = getActiveTokens();
            });
        }

        const drawSelectionHighlight = (token) =>
        {
            const highlight = new PIXI.Graphics();
            paintSelectionHighlight(token, highlight);
            canvas.stage.addChild(highlight).eventMode = 'none';
            selectionHighlights.push({ tokenId: token.id, graphics: highlight });
        };

        const removeSelectionHighlight = (token) =>
        {
            const idx = selectionHighlights.findIndex(entry => entry.tokenId === token.id);

            if (idx !== -1)
            {
                destroyGraphics(selectionHighlights[idx].graphics);
                selectionHighlights.splice(idx, 1);
            }
        };

        const drawCursorHighlight = (tx, ty) =>
        {
            cursorPreview.clear();

            // Check for a token under cursor first: supports tokens partially overlapping the range
            let hoveredToken = allTokens.find(token =>
            {
                if (tokenHitTest(token, tx, ty))
                {
                    if (!soft && range !== null && casterToken)
                        return isPositionInRange(casterToken, token, range);
                    return true;
                }

                return false;
            }) || null;

            const cursorCell = pixelToOffset(tx, ty);
            const rangeTarget = hoveredToken ?? getHexCenter(cursorCell.col, cursorCell.row);
            const outOfRange = range !== null && casterToken && !isPositionInRange(casterToken, rangeTarget, range);
            const color = outOfRange ? TG.outOfRange : (hoveredToken ? TG.target : TG.inRange);
            const gridSize = canvas.grid.size;

            if (hoveredToken && usesArtOutline())
                paintArtOutline(cursorPreview, hoveredToken, color);
            else
            {
                clearArtOutline(cursorPreview);
                paintWithHalo(cursorPreview, target =>
                {
                    if (hoveredToken)
                    {
                        if (isHexGrid())
                        {
                            for (const offset of getOccupiedOffsets(hoveredToken))
                                drawHexAt(target, offset.col, offset.row);
                        }
                        else
                            target.drawRect(hoveredToken.document.x, hoveredToken.document.y, hoveredToken.document.width * gridSize, hoveredToken.document.height * gridSize);
                    }
                    else if (isHexGrid())
                        drawHexAt(target, cursorCell.col, cursorCell.row);
                    else
                    {
                        const center = getHexCenter(cursorCell.col, cursorCell.row);
                        target.drawRect(center.x - gridSize / 2, center.y - gridSize / 2, gridSize, gridSize);
                    }
                }, { color, lineWidth: hoveredToken ? 4 : 2, lineAlpha: 0.8, fillAlpha: hoveredToken ? 0.2 : 0.4 });
            }

            const selectedCells = [];

            for (const token of selectedTokens)
            {
                for (const offset of getOccupiedOffsets(token))
                    selectedCells.push(`${offset.col},${offset.row}`);
            }

            broadcastToolPresence('chooseToken', {
                tokens: hoveredToken ? [hoveredToken.id] : [],
                cells: hoveredToken ? [] : [`${cursorCell.col},${cursorCell.row}`],
                placedCells: selectedCells,
                relatedToken: casterToken,
            });
        };

        const moveHandler = (event) =>
        {
            const { x: tx, y: ty } = pointerToWorld(event);
            drawCursorHighlight(tx, ty);
        };

        // Presence: placed shapes' cells + their elevation labels, read from the rendered graphics.
        const placedPresenceCells = () => placements.flatMap(placement => placement.affectedKeys ?? []);

        const placedPresenceLabels = () =>
        {
            const out = [];

            for (const placement of placements)
            {
                for (const child of placement.graphics?.labelLayer?.children ?? [])
                {
                    if (child instanceof PIXI.Text)
                        out.push({ x: child.x, y: child.y, text: child.text });
                }
            }

            return out;
        };

        const broadcastChoose = (cells, tokens, liveLabels = []) => broadcastToolPresence('chooseToken', {
            cells,
            tokens,
            placedCells: placedPresenceCells(),
            labels: [...placedPresenceLabels(), ...liveLabels],
            relatedToken: casterToken,
        });

        let closeStack = null;

        const closeStackPopup = () =>
        {
            closeStack?.();
            closeStack = null;
        };

        const toggleTokenSelection = (token) =>
        {
            if (!soft && range !== null && casterToken && !isPositionInRange(casterToken, token, range))
                return;

            if (selectedTokens.has(token))
            {
                selectedTokens.delete(token);
                removeSelectionHighlight(token);
                playUiSound('targetingConfirm');
                refreshCard();
                return;
            }

            if (count !== -1 && selectedTokens.size >= count)
            {
                if (count === 1)
                {
                    const oldToken = selectedTokens.values().next().value;
                    selectedTokens.delete(oldToken);
                    removeSelectionHighlight(oldToken);
                }
                else
                {
                    ui.notifications.warn(localizeFormat('LA.notify.maxTargetsSelected', { count }));
                    return;
                }
            }

            selectedTokens.add(token);
            drawSelectionHighlight(token);
            playUiSound('targetingConfirm');
            refreshCard();
            if (autoConfirm && count !== -1 && selectedTokens.size >= count)
                doConfirm();
        };

        const showStackPicker = (tokens, screenX, screenY) =>
        {
            closeStackPopup();
            closeStack = showOverlapStackPicker(tokens, screenX, screenY, {
                isSelected: (token) => selectedTokens.has(token),
                onPick: toggleTokenSelection,
            });
        };

        const clickHandler = (event) =>
        {
            const { x: tx, y: ty } = pointerToWorld(event);

            const tokensHere = allTokens.filter(token => tokenHitTest(token, tx, ty));

            if (tokensHere.length === 0)
                return;

            if (tokensHere.length === 1)
            {
                toggleTokenSelection(tokensHere[0]);
                return;
            }

            const originalEvent = event?.data?.originalEvent;
            const sx = originalEvent?.clientX ?? 0;
            const sy = originalEvent?.clientY ?? 0;
            showStackPicker(tokensHere, sx + 10, sy + 10);
        };

        const keyHandler = (event) =>
        {
            if (event.key === "Escape")
            {
                suppressEvent(event);

                if (document.querySelector('.la-stack-picker'))
                {
                    closeStackPopup();
                    return;
                }

                doCancel();
            }
        };

        // Apply pre-selected tokens (capped to count). Skipped in blast mode (no placement to attach them to).
        if (!isBlastMode && preSelected.length > 0)
        {
            const cap = count === -1 ? preSelected.length : count;
            if (preSelected.length > cap)
                ui.notifications.warn(localizeFormat('LA.notify.chooseTokenPreselectedOverflow', { selected: preSelected.length, count }));

            for (const token of preSelected.slice(0, cap))
            {
                if (!selectedTokens.has(token))
                {
                    selectedTokens.add(token);
                    drawSelectionHighlight(token);
                }
            }

            refreshCard();
        }

        // Bind the mode-toggle handlers up front so the first toggle click isn't a no-op.
        if (isAreaMode)
            refreshCard();

        const session = createPickerSession('chooseToken', doCancel);

        if (isAreaMode)
        {
            areaController = createShapePlacement({
                casterToken,
                pattern,
                areaRange,
                size,
                includeSelf,
                getToggles: () => ({ elevationAware, autoElevation, propagation }),
                resolveOnClick: false,
                cancelOnRightClick: true,
                caughtFilter: filter,
                colorFor: reachRules.colorFor,
                verticalLimits: reachRules.verticalLimits,
                onHover: (result) =>
                {
                    if (!result)
                    {
                        broadcastChoose([], []);
                        return;
                    }

                    broadcastChoose([...result.affected], result.caught.map(token => token.id), buildAreaLabels(result));
                },
                onPlace: placeArea,
                onCancel: () =>
                {
                    playUiSound('toggle');
                    doCancel();
                },
            });
            areaController.start();
            return;
        }

        session.bind({
            move: (event) =>
            {
                const { x, y } = pointerToWorld(event);
                const offset = pixelToOffset(x, y);
                playTargetingMove(offset.col, offset.row);
                moveHandler(event);
            },
            click: clickHandler,
            key: keyHandler,
        });
    }), _title);
}
