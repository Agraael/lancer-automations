/* global canvas, PIXI, game, setInterval, clearInterval */
// Cardless AoE target picker built on the shared shape-placement engine. style:ignore

import { getInRangeOffsets, isElevationCheckActive } from "../../combat/grid-helpers.js";
import {
    destroyGraphics, makeHitLabel, hitLabelAnchor,
    gridTextResolution, applyTargetInfoLabel, TG,
} from "../canvas-helpers.js";
import { RANGE_GLOW } from "../canvas-palette.js";
import { createShapePlacement, createPlacedShapeStore, buildAreaLabels } from "../shape-placement-engine.js";
import { coneAimReach } from "../area-geometry.js";
import { laTokenGameplayHeight } from "../../tools/token-height.js";
import { broadcastToolPresence, clearToolPresence } from "../presence.js";
import { playUiSound } from "../../tah/sound.js";

let _activeCancel = null;

export function isAreaPickerActive()
{
    return !!_activeCancel;
}

export function cancelAreaPicker()
{
    if (_activeCancel)
        _activeCancel();
}

// Placed shapes + targeted ids, kept after the picker exits (cleared on restart/HUD-close/scene-change).
let _placedStore = null;
const _placedBlastCenters = [];
const _placedAreas = [];
const _persistTargetIds = new Set();
let _persistRelated = null;
let _persistBeat = null;

function ensurePlacedStore()
{
    if (!_placedStore)
        _placedStore = createPlacedShapeStore();
    return _placedStore;
}

function startPersistBeat()
{
    if (_persistBeat)
        return;
    _persistBeat = setInterval(() =>
    {
        if (!_placedStore?.cells.length)
        {
            stopPersistBeat();
            return;
        }

        broadcastToolPresence('areaPick', { placedCells: _placedStore.cells, labels: _placedStore.labels, relatedToken: _persistRelated });
    }, 1200);
}

function stopPersistBeat()
{
    if (_persistBeat)
    {
        clearInterval(_persistBeat);
        _persistBeat = null;
    }
}

export function getPlacedBlastCenters()
{
    return _placedBlastCenters.map(blast => ({ center: { ...blast.center }, tokenIds: [...blast.tokenIds] }));
}

export function getPlacedAreas()
{
    return _placedAreas.map(area => ({ ...area, center: { ...area.center }, cells: [...area.cells], tokenIds: [...area.tokenIds] }));
}

export function clearAreaTargetShape()
{
    stopPersistBeat();

    if (_placedStore)
    {
        _placedStore.destroy();
        _placedStore = null;
    }

    _placedBlastCenters.length = 0;
    _placedAreas.length = 0;
    _persistTargetIds.clear();
    _persistRelated = null;
    clearToolPresence('areaPick');
}

export function seedPlacedAreas(casterToken, areas)
{
    clearAreaTargetShape();
    _persistRelated = casterToken;
    const store = ensurePlacedStore();

    for (const area of areas ?? [])
    {
        if (!area?.center || !area.cells?.length)
            continue;

        const center = { x: area.center.x, y: area.center.y };
        const tokenIds = [...(area.tokenIds ?? [])];

        if (area.pattern === 'blast')
            _placedBlastCenters.push({ center, tokenIds });
        _placedAreas.push({ pattern: area.pattern, areaRange: area.areaRange, center, cells: [...area.cells], tokenIds });
        store.addShape({ affected: new Set(area.cells), labelPt: center, elevAware: false });
    }

    if (!store.cells.length)
        return;

    broadcastToolPresence('areaPick', { placedCells: store.cells, labels: store.labels, relatedToken: _persistRelated });
    startPersistBeat();
}

function releasePickerTargets()
{
    const release = [..._persistTargetIds].filter(id => canvas.tokens.get(id));

    if (release.length)
        /** @type {any} */ (canvas.tokens).setTargets(release, { mode: 'release' });

    _persistTargetIds.clear();
}

export function createAreaReachRules({ casterToken, castRange, pattern, areaRange, originRange = 0, rangeGlow = RANGE_GLOW.manual })
{
    const casterBand = (reach) =>
    {
        const casterElev = Number(casterToken.document?.elevation) || 0;
        return { bot: casterElev - reach, top: casterElev + laTokenGameplayHeight(casterToken.document) + reach };
    };

    const burstSize = Math.max(1, Number(originRange) || 0);
    const startBand = (result) => (result.coneFirer || result.hostToken ? null : casterBand(burstSize));

    const verticalLimits = (result) =>
    {
        if (castRange < 0 || !casterToken || !result?.elevAware || !isElevationCheckActive())
            return null;

        const start = pattern === 'cone' || pattern === 'line' ? startBand(result) : null;
        const reach = casterBand(burstSize + Math.max(1, Number(areaRange) || 1));
        return { bot: reach.bot, top: reach.top - 1, start, color: rangeGlow };
    };

    const startOutOfReach = (result) =>
    {
        const burst = verticalLimits(result) ? startBand(result) : null;
        return !!burst && (result.elev < burst.bot || result.elev >= burst.top);
    };

    const coneOutOfReach = (result) =>
    {
        const limits = result.rangeByCell ? verticalLimits(result) : null;
        return !!limits && [...result.rangeByCell.values()].some(span => span.bot < limits.bot || span.top - 1 > limits.top);
    };

    const inRangeSets = new Map();

    // Red unless the whole shape fits within reach (base range + shape size).
    const colorFor = (result) =>
    {
        if (castRange < 0 || !casterToken || !result?.affected)
            return TG.inRange;

        const reach = coneAimReach(castRange, areaRange, result.coneAim);
        const casterDoc = casterToken.document;
        const reachKey = `${casterDoc?.x},${casterDoc?.y},${casterDoc?.elevation},${casterDoc?.width},${casterDoc?.height},${casterDoc?.shape},${reach}`;

        if (!inRangeSets.has(reachKey))
            inRangeSets.set(reachKey, getInRangeOffsets(casterToken, reach, { includeSelf: true, elevationAware: false }));

        const inRangeSet = inRangeSets.get(reachKey);

        if ([...result.affected, ...(result.dropped?.keys() ?? [])].some(cell => !inRangeSet.has(cell)))
            return TG.outOfRange;

        return startOutOfReach(result) || coneOutOfReach(result) ? TG.outOfRange : TG.inRange;
    };

    return { verticalLimits, colorFor };
}

export function pickAreaTargetToggle(casterToken = null, opts = {})
{
    const {
        pattern = 'blast',
        areaRange = 1,
        size = 1,
        includeSelf = true,
        includeHidden = true,
        keepExisting = false,
        getToggles = () => ({ elevationAware: true, autoElevation: true, propagation: true }),
        hitChanceFor = null,
        castRange = -1,
        startAtCaster = false,
        onConeAim = () =>
        {},
        rangeGlow = RANGE_GLOW.manual,
        originRange = 0,
    } = opts;

    playUiSound('targeting');

    return new Promise((resolve) =>
    {
        if (!keepExisting)
        {
            releasePickerTargets();
            clearAreaTargetShape();
        }

        _persistRelated = casterToken;
        const store = ensurePlacedStore();

        const hitLabelLayer = new PIXI.Container();
        canvas.stage.addChild(hitLabelLayer).eventMode = 'none';
        const hitLabels = new Map();

        const updateHitLabels = (caught) =>
        {
            if (!hitChanceFor)
                return;

            const wanted = new Set();

            for (const token of caught)
            {
                const chance = hitChanceFor(token);
                if (!chance)
                    continue;
                wanted.add(token.id);
                let label = hitLabels.get(token.id);

                if (!label)
                {
                    label = makeHitLabel(hitLabelLayer);
                    hitLabels.set(token.id, label);
                }

                applyTargetInfoLabel(label, chance);
                label.resolution = gridTextResolution();
                const anchor = hitLabelAnchor(token);
                label.position.set(anchor.x, anchor.y);
            }

            for (const [id, label] of hitLabels)
            {
                if (!wanted.has(id))
                {
                    label.destroy();
                    hitLabels.delete(id);
                }
            }
        };

        const { verticalLimits, colorFor } = createAreaReachRules({ casterToken, castRange, pattern, areaRange, originRange, rangeGlow });

        const onHover = (result) =>
        {
            if (!result)
            {
                updateHitLabels([]);
                broadcastToolPresence('areaPick', { cells: [], tokens: [], placedCells: store.cells, labels: store.labels, relatedToken: _persistRelated });
                return;
            }

            updateHitLabels(result.caught);
            broadcastToolPresence('areaPick', {
                cells: [...result.affected],
                tokens: result.caught.map(token => token.id),
                placedCells: store.cells,
                labels: [...store.labels, ...buildAreaLabels(result)],
                relatedToken: _persistRelated,
            });
        };

        const onPlace = (result) =>
        {
            if (pattern === 'blast' && result.labelPt)
                _placedBlastCenters.push({ center: { x: result.labelPt.x, y: result.labelPt.y }, tokenIds: result.caught.map(token => token.id) });
            if (result.labelPt)
                _placedAreas.push({ pattern, areaRange, center: { x: result.labelPt.x, y: result.labelPt.y }, cells: [...result.affected], tokenIds: result.caught.map(token => token.id) });

            const acquire = result.caught.filter(token => !Array.from(game.user.targets ?? []).some(target => target.id === token.id)).map(token => token.id);

            if (acquire.length)
                /** @type {any} */ (canvas.tokens).setTargets(acquire, { mode: 'acquire' });
            acquire.forEach(id => _persistTargetIds.add(id));
        };

        const onDispose = () =>
        {
            _activeCancel = null;
            if (store.cells.length)
            {
                broadcastToolPresence('areaPick', { placedCells: store.cells, labels: store.labels, relatedToken: _persistRelated });
                startPersistBeat();
            }
            else
                clearToolPresence('areaPick');
            for (const label of hitLabels.values())
                label.destroy();
            hitLabels.clear();
            destroyGraphics(hitLabelLayer);
        };

        const controller = createShapePlacement({
            casterToken,
            baseElevation: startAtCaster && casterToken ? Number(casterToken.document?.elevation) || 0 : null,
            pattern,
            areaRange,
            size,
            includeSelf,
            includeHidden,
            getToggles,
            cancelOnRightClick: true,
            placedStore: store,
            colorFor,
            verticalLimits,
            onConeAim,
            onHover,
            onPlace,
            onResolve: (result) =>
            {
                playUiSound('targetingConfirm');
                resolve(result.caught);
            },
            onCancel: () =>
            {
                playUiSound('toggle');
                resolve(null);
            },
            onDispose,
        });

        _activeCancel = () =>
        {
            playUiSound('toggle');
            controller.dispose();
            resolve(null);
        };

        controller.start();
    });
}
