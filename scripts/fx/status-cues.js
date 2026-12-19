import { getModuleSetting } from '../tools/settings-utils.js';
import { getOccupiedOffsets } from '../combat/grid-helpers.js';
import { MODULE_ID } from '../tools/constants.js';
import { isDifficultTerrainToken } from '../movement/ground.js';

const BASE_GRID = 100;
const CUE_SORT_LAYER = 690;

const CUE_STATUSES = [
    ['bulwark', 0x000000],
    ['guardian', 0x757575]
];

const BRACKET_REACH = 16;
const BRACKET_WIDTH = 6;
const HAIRLINE_WIDTH = 1;
const CIRCLE_POINTS = 48;
const CIRCLE_CORNER_STEP = 8;
const SHARD_START = 4;
const SHARD_STEP = 8;
const SHARD_STEP_JITTER = 6;
const SHARD_DEPTH_MIN = 3;
const SHARD_DEPTH_RANGE = 12;
const SHARD_SIZE_MIN = 4;
const SHARD_SIZE_RANGE = 4;
const BAND_COLOR = 0x8B4513;
const BAND_SETTINGS = new Set([`${MODULE_ID}.wreckAuraColor`, `${MODULE_ID}.wreckAuraOpacity`]);

/** @typedef {PIXI.Container & { elevation: number, sortLayer: number, sort: number }} CueLayer */

/** @type {Map<string, CueLayer>} */
const cues = new Map();
const cueKeys = new Map();
const bands = new Map();
const bandKeys = new Map();

function cueMode()
{
    return getModuleSetting('guardianBulwarkAuraMode') || 'combat';
}

function cueColor(token)
{
    const statuses = token?.actor?.statuses;
    if (!statuses)
        return null;

    for (const [statusId, color] of CUE_STATUSES)
    {
        if (statuses.has(statusId))
            return color;
    }

    return null;
}

function removeCue(id)
{
    const cue = cues.get(id);
    cueKeys.delete(id);
    if (!cue)
        return;
    cue.parent?.removeChild(cue);
    if (!cue.destroyed)
        cue.destroy({ children: true });
    cues.delete(id);
}

export function clearStatusCues()
{
    for (const id of [...cues.keys()])
        removeCue(id);
}

function pointKey(point)
{
    return `${Math.round(point.x * 100) / 100},${Math.round(point.y * 100) / 100}`;
}

function dropCollinear(points)
{
    return points.filter((point, index) =>
    {
        const before = points[(index - 1 + points.length) % points.length];
        const after = points[(index + 1) % points.length];
        const cross = (point.x - before.x) * (after.y - point.y) - (point.y - before.y) * (after.x - point.x);
        return Math.abs(cross) > 1;
    });
}

function circleOutline(token)
{
    const doc = token.document;
    const width = (doc.width ?? 1) * canvas.grid.sizeX;
    const height = (doc.height ?? 1) * canvas.grid.sizeY;
    const centerX = doc.x + (width / 2);
    const centerY = doc.y + (height / 2);
    const radius = Math.max(width, height) / 2;

    const points = [];
    const corners = [];

    for (let index = 0; index < CIRCLE_POINTS; index++)
    {
        const angle = (index / CIRCLE_POINTS) * Math.PI * 2;
        points.push({ x: centerX + (Math.cos(angle) * radius), y: centerY + (Math.sin(angle) * radius) });
        if (index % CIRCLE_CORNER_STEP === 0)
            corners.push(index);
    }

    return { points, corners };
}

function footprintOutline(token)
{
    const offsets = getOccupiedOffsets(token) ?? [];
    if (!offsets.length)
        return circleOutline(token);

    const edgeCount = new Map();
    const edges = [];

    for (const offset of offsets)
    {
        const vertices = canvas.grid.getVertices({ i: offset.row, j: offset.col });

        for (let index = 0; index < vertices.length; index++)
        {
            const from = vertices[index];
            const to = vertices[(index + 1) % vertices.length];
            const fromKey = pointKey(from);
            const toKey = pointKey(to);
            const key = fromKey < toKey ? `${fromKey}|${toKey}` : `${toKey}|${fromKey}`;
            edgeCount.set(key, (edgeCount.get(key) ?? 0) + 1);
            edges.push({ from, to, key });
        }
    }

    const neighbours = new Map();

    for (const edge of edges)
    {
        if (edgeCount.get(edge.key) !== 1)
            continue;

        for (const [point, other] of [[edge.from, edge.to], [edge.to, edge.from]])
        {
            const key = pointKey(point);
            if (!neighbours.has(key))
                neighbours.set(key, []);
            neighbours.get(key).push(other);
        }
    }

    const start = neighbours.keys().next().value;
    if (!start)
        return { points: [], corners: [] };

    const walked = [];
    let current = start;
    let previous = null;

    while (current && walked.length <= neighbours.size)
    {
        const [x, y] = current.split(',').map(Number);
        walked.push({ x, y });
        const next = (neighbours.get(current) ?? []).find(point => pointKey(point) !== previous);
        if (!next)
            break;
        previous = current;
        current = pointKey(next);
        if (current === start)
            break;
    }

    const points = dropCollinear(walked);
    return { points, corners: points.map((_point, index) => index) };
}

function drawCue(cue, shape, color, scale)
{
    const [mask, art] = cue.children;
    const flat = shape.points.flatMap(point => [point.x, point.y]);

    mask.clear();
    mask.beginFill(0xffffff);
    mask.drawPolygon(flat);
    mask.endFill();

    art.clear();
    art.lineStyle(HAIRLINE_WIDTH * scale * 2, color, 0.3);
    art.drawPolygon(flat);

    art.lineStyle({
        width: BRACKET_WIDTH * scale * 2,
        color,
        alpha: 0.9,
        join: PIXI.LINE_JOIN.MITER,
        cap: PIXI.LINE_CAP.BUTT,
        miterLimit: 12
    });

    const reach = BRACKET_REACH * scale;
    const points = shape.points;

    for (const index of shape.corners)
    {
        const vertex = points[index];

        const toward = (point) =>
        {
            const length = Math.hypot(point.x - vertex.x, point.y - vertex.y) || 1;
            const step = Math.min(reach, length * 0.45);
            return {
                x: vertex.x + ((point.x - vertex.x) / length * step),
                y: vertex.y + ((point.y - vertex.y) / length * step)
            };
        };

        const from = toward(points[(index - 1 + points.length) % points.length]);
        const to = toward(points[(index + 1) % points.length]);
        art.moveTo(from.x, from.y);
        art.lineTo(vertex.x, vertex.y);
        art.lineTo(to.x, to.y);
    }
}

export function refreshStatusCue(token)
{
    const id = token?.document?.id;
    if (!id || !canvas?.ready)
        return;

    const mode = cueMode();
    const shown = mode !== 'off' && (mode !== 'combat' || !!game.combat);
    const color = cueColor(token);

    if (!shown || color === null || token.document.hidden || !token.visible)
    {
        removeCue(id);
        return;
    }

    const doc = token.document;
    const cells = getOccupiedOffsets(token) ?? [];
    const where = cells.length ? cells.map(offset => `${offset.col},${offset.row}`).join(';') : `${doc.x},${doc.y}`;
    const key = [where, doc.width, doc.height, doc.shape, color, canvas.grid.size].join(':');

    let cue = cues.get(id);

    if (!cue)
    {
        cue = /** @type {CueLayer} */ (/** @type {any} */ (new PIXI.Container()));
        cue.eventMode = 'none';
        const mask = new PIXI.Graphics();
        const art = new PIXI.Graphics();
        art.mask = mask;
        cue.addChild(mask, art);

        cue.elevation = doc.elevation ?? 0;
        cue.sortLayer = CUE_SORT_LAYER;
        cue.sort = doc.sort ?? 0;

        canvas.primary.addChild(cue);
        cues.set(id, cue);
    }

    cue.elevation = doc.elevation ?? 0;
    cue.sort = doc.sort ?? 0;

    if (cueKeys.get(id) === key)
        return;
    cueKeys.set(id, key);

    const shape = footprintOutline(token);

    if (shape.points.length < 3)
    {
        removeCue(id);
        return;
    }

    drawCue(cue, shape, color, canvas.grid.size / BASE_GRID);
}

export function refreshAllStatusCues()
{
    for (const token of canvas.tokens?.placeables ?? [])
        refreshStatusCue(token);
}

function refreshActorCues(actor)
{
    if (!actor || !canvas?.ready)
        return;

    for (const token of canvas.tokens?.placeables ?? [])
    {
        if (token.actor === actor || token.actor?.id === actor.id)
            refreshStatusCue(token);
    }
}

function removeBand(id)
{
    const band = bands.get(id);
    bandKeys.delete(id);
    if (!band)
        return;
    band.parent?.removeChild(band);
    if (!band.destroyed)
        band.destroy({ children: true });
    bands.delete(id);
}

function clearDifficultBands()
{
    for (const id of [...bands.keys()])
        removeBand(id);
}

function bandStyle()
{
    const colorSetting = foundry.utils.Color.from(getModuleSetting('wreckAuraColor') || BAND_COLOR);
    const opacity = Number(getModuleSetting('wreckAuraOpacity'));
    return {
        color: colorSetting.valid ? Number(colorSetting) : BAND_COLOR,
        alpha: Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity) * 4) : 0.8
    };
}

function seededRandom(text)
{
    let seed = [...text].reduce((acc, char) => ((acc * 31) + char.charCodeAt(0)) >>> 0, 7);

    return () =>
    {
        seed = (seed + 0x6D2B79F5) >>> 0;
        let value = seed;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}

function drawBand(band, shape, color, alpha, scale, seed)
{
    const [clip, inside] = band.children;
    const [shards, hairline] = inside.children;
    const flat = shape.points.flatMap(point => [point.x, point.y]);
    const random = seededRandom(seed);
    const strength = alpha / 0.8;

    clip.clear();
    clip.beginFill(0xffffff);
    clip.drawPolygon(flat);
    clip.endFill();

    shards.clear();

    for (let index = 0; index < shape.points.length; index++)
    {
        const from = shape.points[index];
        const to = shape.points[(index + 1) % shape.points.length];
        const length = Math.hypot(to.x - from.x, to.y - from.y);

        if (!length)
            continue;

        const unitX = (to.x - from.x) / length;
        const unitY = (to.y - from.y) / length;

        for (let along = SHARD_START * scale; along < length; along += (SHARD_STEP + (random() * SHARD_STEP_JITTER)) * scale)
        {
            const depth = (SHARD_DEPTH_MIN + (random() * SHARD_DEPTH_RANGE)) * scale;
            const size = (SHARD_SIZE_MIN + (random() * SHARD_SIZE_RANGE)) * scale;
            const angle = random() * Math.PI * 2;

            for (const side of [-1, 1])
            {
                const pointX = from.x + (unitX * along) + (side * unitY * depth);
                const pointY = from.y + (unitY * along) - (side * unitX * depth);
                shards.beginFill(color, Math.min(1, (0.55 + (random() * 0.4)) * strength));
                shards.drawPolygon([0, 1, 2].flatMap(corner =>
                {
                    const turn = angle + (corner * 2.2) + (random() * 0.6);
                    const reach = size * (0.6 + (random() * 0.6));
                    return [pointX + (Math.cos(turn) * reach), pointY + (Math.sin(turn) * reach)];
                }));
                shards.endFill();
            }
        }
    }

    hairline.clear();
    hairline.lineStyle(HAIRLINE_WIDTH * scale * 2, color, alpha * 0.35);
    hairline.drawPolygon(flat);
}

function refreshDifficultBand(token)
{
    const id = token?.document?.id;
    if (!id || !canvas?.ready)
        return;

    const doc = token.document;

    if (!isDifficultTerrainToken(doc) || doc.hidden || !token.visible)
    {
        removeBand(id);
        return;
    }

    const { color, alpha } = bandStyle();

    if (alpha <= 0)
    {
        removeBand(id);
        return;
    }

    const cells = getOccupiedOffsets(token) ?? [];
    const where = cells.length ? cells.map(offset => `${offset.col},${offset.row}`).join(';') : `${doc.x},${doc.y}`;
    const key = [where, doc.width, doc.height, doc.shape, color, alpha, canvas.grid.size].join(':');

    let band = bands.get(id);

    if (!band)
    {
        band = /** @type {CueLayer} */ (/** @type {any} */ (new PIXI.Container()));
        band.eventMode = 'none';
        const clip = new PIXI.Graphics();
        const inside = new PIXI.Container();
        inside.mask = clip;
        inside.addChild(new PIXI.Graphics(), new PIXI.Graphics());
        band.addChild(clip, inside);
        band.sortLayer = CUE_SORT_LAYER;

        canvas.primary.addChild(band);
        bands.set(id, band);
    }

    band.elevation = doc.elevation ?? 0;
    band.sort = doc.sort ?? 0;

    if (bandKeys.get(id) === key)
        return;
    bandKeys.set(id, key);

    const shape = footprintOutline(token);

    if (shape.points.length < 3)
    {
        removeBand(id);
        return;
    }

    drawBand(band, shape, color, alpha, canvas.grid.size / BASE_GRID, id);
}

function refreshAllDifficultBands()
{
    for (const token of canvas.tokens?.placeables ?? [])
        refreshDifficultBand(token);
}

Hooks.on('refreshToken', refreshStatusCue);
Hooks.on('destroyToken', token => removeCue(token?.document?.id));
Hooks.on('canvasTearDown', clearStatusCues);
Hooks.on('canvasReady', () => refreshAllStatusCues());
Hooks.on('createActiveEffect', effect => refreshActorCues(effect?.parent));
Hooks.on('deleteActiveEffect', effect => refreshActorCues(effect?.parent));
Hooks.on('createCombat', () => refreshAllStatusCues());
Hooks.on('deleteCombat', () => refreshAllStatusCues());

Hooks.on('refreshToken', refreshDifficultBand);
Hooks.on('destroyToken', token => removeBand(token?.document?.id));
Hooks.on('canvasTearDown', clearDifficultBands);
Hooks.on('canvasReady', () => refreshAllDifficultBands());
Hooks.on('updateToken', (doc, change) =>
{
    if (change.flags?.[MODULE_ID] && doc.object)
        refreshDifficultBand(doc.object);
});
Hooks.on('updateSetting', setting =>
{
    if (BAND_SETTINGS.has(setting.key))
        refreshAllDifficultBands();
});
