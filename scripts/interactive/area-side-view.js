import { getHexCenter, pixelToOffset, getOccupiedOffsets } from "../combat/grid-helpers.js";
import { getHexGroundElevation } from "../combat/terrain-utils.js";
import { laTokenGameplayHeight } from "../tools/token-height.js";
import { isTokenVisible } from "../utils/lancer-token.js";
import { TG } from "./canvas-palette.js";
import { cssHex } from "../tools/color-utils.js";
import { oneHighBands } from "./area-geometry.js";

const PANEL = { width: 200, height: 120 };
const PAD = { left: 24, right: 8, top: 8, bottom: 10 };
const CURSOR_GAP = 24;
const FONT_PX = 11;
const SAMPLE_STEP = 0.25;
const LIMIT_NEAR = 2;
const MIN_AXIS_CELLS = 7;
const CASTER_RING = '#5aa7ff';
const GROUND_FILL = '#7a6a54';
const GRID_LINE = 'rgba(255,255,255,0.06)';
const images = new Map();

const keyOf = (offset) => `${offset.col},${offset.row}`;

const groundOf = (key) =>
{
    const [col, row] = key.split(',').map(Number);
    return Number(getHexGroundElevation(col, row)) || 0;
};

function cssColor(color)
{
    return typeof color === 'number' ? cssHex(color) : color;
}

function withAlpha(color, alpha)
{
    const hex = cssColor(color).replace('#', '');
    const red = Number.parseInt(hex.slice(0, 2), 16);
    const green = Number.parseInt(hex.slice(2, 4), 16);
    const blue = Number.parseInt(hex.slice(4, 6), 16);
    return `rgba(${red},${green},${blue},${alpha})`;
}

function tokenImage(src, onLoad)
{
    if (!src)
        return null;

    let image = images.get(src);

    if (!image)
    {
        image = new Image();
        image.addEventListener('load', onLoad, { once: true });
        image.src = src;
        images.set(src, image);
    }

    return image;
}

function cellCenters(affected)
{
    return [...affected].map(key =>
    {
        const [col, row] = key.split(',').map(Number);
        return getHexCenter(col, row);
    });
}

function axisFor(result, pattern, areaRange)
{
    const axis = shapeAxis(result, pattern);
    const wanted = pattern === 'line' ? Math.max(axis.length, Math.round(areaRange) || 0) : axis.length;
    const length = Math.max(MIN_AXIS_CELLS, wanted);

    if (pattern === 'cone' || pattern === 'line')
        return { ...axis, length };

    const shift = ((length - axis.length) / 2) * canvas.grid.size;
    return { origin: { x: axis.origin.x - axis.dir.x * shift, y: axis.origin.y - axis.dir.y * shift }, dir: axis.dir, length };
}

function shapeAxis(result, pattern)
{
    const grid = canvas.grid.size;
    const origin = result.labelPt;
    const centers = cellCenters(result.affected.size ? result.affected : result.dropped?.keys() ?? []);

    if (result.coneDir || result.lineDir)
    {
        const dir = result.coneDir ?? result.lineDir;
        const alongs = [0, ...centers.map(center => ((center.x - origin.x) * dir.x + (center.y - origin.y) * dir.y) / grid)];
        const low = Math.min(...alongs);
        const high = Math.max(...alongs);
        return { origin: { x: origin.x + dir.x * (low - 0.5) * grid, y: origin.y + dir.y * (low - 0.5) * grid }, dir, length: high - low + 1 };
    }

    if (pattern === 'cone' || pattern === 'line')
    {
        let far = origin;
        let farDist = 0;

        for (const center of centers)
        {
            const dist = Math.hypot(center.x - origin.x, center.y - origin.y);

            if (dist > farDist)
            {
                farDist = dist;
                far = center;
            }
        }

        const dir = farDist > 0 ? { x: (far.x - origin.x) / farDist, y: (far.y - origin.y) / farDist } : { x: 1, y: 0 };
        return { origin: { x: origin.x - dir.x * grid * 0.5, y: origin.y - dir.y * grid * 0.5 }, dir, length: farDist / grid + 1 };
    }

    const xs = centers.map(center => center.x);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    return { origin: { x: minX - grid * 0.5, y: origin.y }, dir: { x: 1, y: 0 }, length: (maxX - minX) / grid + 1 };
}

function mergeSpans(spans)
{
    const merged = [];
    spans.sort((first, second) => first[0] - second[0]);

    for (const span of spans)
    {
        const last = merged.at(-1);

        if (last && span[0] <= last[1])
            last[1] = Math.max(last[1], span[1]);
        else
            merged.push([...span]);
    }

    return merged;
}

function subtractSpans(spans, cuts)
{
    const out = [];

    for (const [from, to] of spans)
    {
        let start = from;

        for (const [cutFrom, cutTo] of cuts)
        {
            if (cutTo <= start || cutFrom >= to)
                continue;
            if (cutFrom > start)
                out.push([start, cutFrom]);
            start = Math.max(start, cutTo);
        }

        if (start < to)
            out.push([start, to]);
    }

    return out;
}

export function groundClippedCells(affected, bot, top)
{
    const cells = new Map();

    for (const key of affected)
    {
        const [col, row] = key.split(',').map(Number);
        const floor = top > 0 ? Math.max(bot, Number(getHexGroundElevation(col, row)) || 0) : bot;

        if (floor < top)
            cells.set(key, { bot: floor, top });
    }

    return cells;
}

export function areaCellSpans(result)
{
    if (result.rangeByCell)
        return result.rangeByCell;
    if (result.elevByCell)
        return oneHighBands(result.elevByCell);

    const bot = result.elevBot ?? result.elev ?? 0;
    return groundClippedCells(result.affected, bot, result.elevTop ?? bot + 1);
}

function groundClippedArea(result, allSpans)
{
    const spans = new Map();
    const buried = new Set();
    let trimmed = false;

    for (const [key, span] of allSpans)
    {
        const bot = Math.max(span.bot, groundOf(key));
        trimmed ||= bot > span.bot;

        if (bot >= span.top)
            buried.add(key);
        else
            spans.set(key, bot > span.bot ? { bot, top: span.top } : span);
    }

    if (!trimmed || !spans.size)
        return { shown: result, spans: trimmed ? spans : allSpans, buried };

    const kept = (cells) => new Set([...(cells ?? [])].filter(key => !buried.has(key)));
    const shown = { ...result, affected: kept(result.affected), footprint: kept(result.footprint), elevBot: Math.min(...[...spans.values()].map(span => span.bot)) };

    if (result.rangeByCell)
        shown.rangeByCell = spans;
    if (result.elevByCell)
        shown.elevByCell = new Map([...result.elevByCell].filter(([key]) => !buried.has(key)));

    return { shown, spans, buried };
}

export function areaFloorPlan(result)
{
    const allSpans = result?.elevAware ? areaCellSpans(result) : new Map();
    const { shown, spans, buried } = groundClippedArea(result, allSpans);
    const affected = [...(result?.affected ?? [])];
    const dropped = [...(result?.dropped ?? [])];
    const gone = !!result?.elevAware && !spans.size;
    const sunk = dropped.filter(([, span]) => span.top <= 0).map(([key]) => key);
    const live = new Set(affected.filter(key => !buried.has(key)));
    const solid = new Set([...live].filter(key => (spans.get(key)?.bot ?? Infinity) <= groundOf(key) + 0.05));
    const dead = gone ? [...affected, ...dropped.map(([key]) => key)] : [...buried, ...sunk];

    return { allSpans, shown, spans, gone, live, solid, dashed: new Set([...dead, ...[...live].filter(key => !solid.has(key))]) };
}

function drawLimitMarkers(ctx2d, limits, { minLevel, maxLevel, screenY, plotH })
{
    const tipX = PAD.left - 1;
    const midX = tipX - 3;
    ctx2d.fillStyle = withAlpha(limits.color, 0.95);

    for (const [level, side] of [[limits.start.top - 1, -1], [limits.start.bot, 1]])
    {
        ctx2d.beginPath();

        if (level >= maxLevel || level < minLevel)
        {
            const edgeY = level >= maxLevel ? PAD.top : PAD.top + plotH;
            ctx2d.moveTo(midX, edgeY + side * 3);
            ctx2d.lineTo(midX - 3, edgeY - side * 2);
            ctx2d.lineTo(midX + 3, edgeY - side * 2);
        }
        else
        {
            const rowY = (screenY(level) + screenY(level + 1)) / 2;
            ctx2d.moveTo(tipX, rowY);
            ctx2d.lineTo(tipX - 5, rowY - 3);
            ctx2d.lineTo(tipX - 5, rowY + 3);
        }

        ctx2d.closePath();
        ctx2d.fill();
    }
}

function drawPanel(ctx2d, result, view, redraw)
{
    const { pattern, color, caster, includeHidden, visibleOnly, caught, areaRange } = view;
    const grid = canvas.grid.size;
    const axis = axisFor(result, pattern, areaRange);
    const levels = result.elevByCell && !result.rangeByCell ? [...result.elevByCell.values()] : null;
    const flatBot = result.elevBot ?? result.elev ?? 0;
    const spanCells = result.rangeByCell ?? (levels ? null : groundClippedCells(result.affected, flatBot, result.elevTop ?? flatBot + 1));
    const plan = areaFloorPlan(result);
    const ghost = plan.gone;
    const shownCells = ghost ? new Map([...plan.allSpans, ...(result.dropped ?? [])]) : spanCells;
    const spans = shownCells?.size ? [...shownCells.values()] : null;
    const bandBot = spans ? Math.min(...spans.map(span => span.bot)) : levels ? Math.min(...levels) : (result.elevBot ?? result.elev ?? 0);
    const bandTop = spans ? Math.max(...spans.map(span => span.top)) : levels ? Math.max(...levels) + 1 : (result.elevTop ?? bandBot);
    const limits = view.limits ?? null;
    const showTop = !!limits && bandTop >= limits.top - LIMIT_NEAR;
    const showBot = !!limits && bandBot <= limits.bot + LIMIT_NEAR;
    const minLevel = Math.min(0, Math.floor(bandBot), showBot ? limits.bot - 1 : 0);
    const maxLevel = Math.max(7, Math.ceil(bandTop) + 1, showTop ? limits.top + 1 : 0);
    const plotW = PANEL.width - PAD.left - PAD.right;
    const plotH = PANEL.height - PAD.top - PAD.bottom;
    const mirrored = (pattern === 'cone' || pattern === 'line') && axis.dir.x < -1e-6;
    const screenX = (along) => (mirrored ? PAD.left + plotW - (along / axis.length) * plotW : PAD.left + (along / axis.length) * plotW);
    const spanX = (from, to) => ({ x: Math.min(screenX(from), screenX(to)), w: Math.abs(screenX(to) - screenX(from)) });
    const screenY = (level) => PAD.top + plotH - ((level - minLevel) / (maxLevel - minLevel)) * plotH;
    const sample = (along) => pixelToOffset(axis.origin.x + axis.dir.x * along * grid, axis.origin.y + axis.dir.y * along * grid);
    const alongOf = (point) => ((point.x - axis.origin.x) * axis.dir.x + (point.y - axis.origin.y) * axis.dir.y) / grid;

    ctx2d.clearRect(0, 0, PANEL.width, PANEL.height);
    ctx2d.font = `600 ${FONT_PX}px "Work Sans", sans-serif`;
    ctx2d.fillStyle = 'rgba(255,255,255,0.55)';
    ctx2d.textBaseline = 'alphabetic';
    ctx2d.textAlign = 'right';

    for (let level = minLevel; level < maxLevel; level += 2)
        ctx2d.fillText(String(level), PAD.left - FONT_PX * 0.55, screenY(level) - 1);

    if (limits?.start)
        drawLimitMarkers(ctx2d, limits, { minLevel, maxLevel, screenY, plotH });

    ctx2d.save();
    ctx2d.beginPath();
    ctx2d.rect(PAD.left, PAD.top, plotW, plotH);
    ctx2d.clip();
    ctx2d.strokeStyle = GRID_LINE;
    ctx2d.lineWidth = 1;
    ctx2d.beginPath();

    for (let level = Math.ceil(minLevel); level <= maxLevel; level++)
    {
        ctx2d.moveTo(PAD.left, Math.round(screenY(level)) + 0.5);
        ctx2d.lineTo(PAD.left + plotW, Math.round(screenY(level)) + 0.5);
    }

    for (let along = 0; along <= axis.length; along++)
    {
        ctx2d.moveTo(Math.round(screenX(along)) + 0.5, PAD.top);
        ctx2d.lineTo(Math.round(screenX(along)) + 0.5, PAD.top + plotH);
    }

    ctx2d.stroke();

    const outlineColor = withAlpha(color === TG.inRange ? '#9fd3ff' : color, 0.9);
    let ghostLevels = null;

    const traceLevels = (spansByLevel) =>
    {
        const spansAt = (level) => spansByLevel.get(level) ?? [];
        ctx2d.beginPath();

        for (const [level, spans] of spansByLevel)
        {
            for (const [from, to] of spans)
            {
                ctx2d.moveTo(screenX(from), screenY(level));
                ctx2d.lineTo(screenX(from), screenY(level + 1));
                ctx2d.moveTo(screenX(to), screenY(level));
                ctx2d.lineTo(screenX(to), screenY(level + 1));
            }

            for (const [from, to] of subtractSpans(spans, spansAt(level + 1)))
            {
                ctx2d.moveTo(screenX(from), screenY(level + 1));
                ctx2d.lineTo(screenX(to), screenY(level + 1));
            }

            for (const [from, to] of subtractSpans(spans, spansAt(level - 1)))
            {
                ctx2d.moveTo(screenX(from), screenY(level));
                ctx2d.lineTo(screenX(to), screenY(level));
            }
        }

        ctx2d.stroke();
    };

    if (result.elevByCell && !result.rangeByCell && !ghost)
    {
        const spansByLevel = new Map();

        for (const [key, elevation] of result.elevByCell)
        {
            const [col, row] = key.split(',').map(Number);
            const along = alongOf(getHexCenter(col, row));

            if (!spansByLevel.has(elevation))
                spansByLevel.set(elevation, []);
            spansByLevel.get(elevation).push([along - 0.5, along + 0.5]);
        }

        ctx2d.fillStyle = withAlpha(color, 0.45);

        for (const [elevation, spans] of spansByLevel)
        {
            for (const [from, to] of mergeSpans(spans))
            {
                const box = spanX(from, to);
                ctx2d.fillRect(box.x, screenY(elevation + 1), box.w, screenY(elevation) - screenY(elevation + 1));
            }
        }
    }
    else
    {
        const isLine = !!result.rangeByCell && !result.coneAim;
        const rawByLevel = new Map();

        for (const [key, range] of shownCells ?? [])
        {
            const [col, row] = key.split(',').map(Number);
            const along = alongOf(getHexCenter(col, row));

            for (let level = range.bot; level < range.top; level++)
            {
                if (!rawByLevel.has(level))
                    rawByLevel.set(level, []);
                rawByLevel.get(level).push([along - 0.5, along + 0.5]);
            }
        }

        const spansByLevel = new Map([...rawByLevel].map(([level, spans]) => [level, mergeSpans(spans)]));

        if (ghost)
            ghostLevels = spansByLevel;
        else
        {
            ctx2d.fillStyle = withAlpha(color, isLine ? 0.45 : result.rangeByCell ? 0.35 : 0.3);

            for (const [level, spans] of spansByLevel)
            {
                for (const [from, to] of spans)
                {
                    const box = spanX(from, to);
                    ctx2d.fillRect(box.x, screenY(level + 1), box.w, screenY(level) - screenY(level + 1));
                }
            }

            if (!isLine)
            {
                ctx2d.strokeStyle = outlineColor;
                ctx2d.lineWidth = 1.2;
                traceLevels(spansByLevel);
            }
        }
    }

    ctx2d.fillStyle = GROUND_FILL;

    for (let along = 0; along < axis.length; along += SAMPLE_STEP)
    {
        const offset = sample(along);
        const ground = Number(getHexGroundElevation(offset.col, offset.row)) || 0;
        const cell = spanX(along, along + SAMPLE_STEP);

        if (ground > 0)
            ctx2d.fillRect(cell.x, screenY(ground), cell.w + 0.5, screenY(0) - screenY(ground));
    }

    ctx2d.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx2d.lineWidth = 1;
    ctx2d.beginPath();
    ctx2d.moveTo(screenX(0), screenY(0));
    ctx2d.lineTo(screenX(axis.length), screenY(0));
    ctx2d.stroke();

    if (ghostLevels)
    {
        ctx2d.save();
        ctx2d.setLineDash([4, 3]);
        ctx2d.strokeStyle = outlineColor;
        ctx2d.lineWidth = 1.2;
        traceLevels(ghostLevels);
        ctx2d.restore();
    }

    if (showTop || showBot)
    {
        ctx2d.save();
        ctx2d.setLineDash([4, 3]);
        ctx2d.strokeStyle = withAlpha(limits.color, 0.9);
        ctx2d.lineWidth = 1.5;
        ctx2d.beginPath();

        for (const level of [showTop ? limits.top : null, showBot ? limits.bot : null])
        {
            if (level === null)
                continue;
            ctx2d.moveTo(PAD.left, screenY(level));
            ctx2d.lineTo(PAD.left + plotW, screenY(level));
        }

        ctx2d.stroke();
        ctx2d.restore();
    }

    const caughtIds = new Set(caught.map(token => token.id));
    const aimed = pattern === 'cone' || pattern === 'line';

    for (const token of canvas.tokens?.placeables ?? [])
    {
        if (token.document.hidden && !includeHidden)
            continue;
        if (visibleOnly && !isTokenVisible(token))
            continue;

        const isCaster = !!caster && token.id === caster.id;
        const onShape = getOccupiedOffsets(token).some(offset => result.affected.has(keyOf(offset)));

        if (!onShape && !(isCaster && aimed))
            continue;

        const along = alongOf(token.center);

        if (along < -0.2 || along > axis.length + 0.2)
            continue;

        const elevation = Number(token.document.elevation) || 0;
        const tall = laTokenGameplayHeight(token.document);
        const wide = Math.max(1, Number(token.document.width) || 1);
        const radiusY = Math.max(4, (screenY(elevation) - screenY(elevation + tall)) * 0.5);
        const radiusX = wide === tall ? radiusY : Math.max(4, radiusY * wide / tall);
        const centerX = screenX(along);
        const centerY = (screenY(elevation) + screenY(elevation + tall)) / 2;
        const isCaught = caughtIds.has(token.id);

        const outline = () =>
        {
            ctx2d.beginPath();
            ctx2d.roundRect(centerX - radiusX, centerY - radiusY, radiusX * 2, radiusY * 2, Math.min(3, radiusY * 0.3));
        };

        ctx2d.save();
        outline();
        ctx2d.fillStyle = 'rgba(0,0,0,0.6)';
        ctx2d.fill();
        const image = tokenImage(token.document.texture?.src, redraw);

        if (image?.complete && image.naturalWidth)
        {
            ctx2d.clip();
            const fit = Math.min((radiusX * 2) / image.naturalWidth, (radiusY * 2) / image.naturalHeight);
            const drawW = image.naturalWidth * fit;
            const drawH = image.naturalHeight * fit;
            ctx2d.drawImage(image, centerX - drawW / 2, centerY - drawH / 2, drawW, drawH);
        }

        ctx2d.restore();
        ctx2d.strokeStyle = isCaster ? CASTER_RING : isCaught ? cssColor(TG.target) : 'rgba(255,255,255,0.55)';
        ctx2d.lineWidth = isCaught ? 2 : 1.2;
        outline();
        ctx2d.stroke();
    }

    ctx2d.restore();
}

export function createAreaSideView(title)
{
    const panel = document.createElement('div');
    panel.className = 'component grid-enforcement la-area-side-view';
    panel.dataset.cardType = 'sideView';
    const shell = document.createElement('div');
    shell.className = 'lancer lancer-hud window-content';
    const body = document.createElement('div');
    body.className = 'la-info-card-body';
    const heading = document.createElement('div');
    heading.className = 'la-area-side-view-title';
    const icon = document.createElement('i');
    icon.className = 'fas fa-ruler-vertical';
    const keyHint = document.createElement('span');
    keyHint.className = 'la-area-side-view-key';
    heading.append(icon, ` ${title}`, keyHint);
    const canvasEl = document.createElement('canvas');
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvasEl.width = PANEL.width * ratio;
    canvasEl.height = PANEL.height * ratio;
    canvasEl.style.width = `${PANEL.width}px`;
    canvasEl.style.height = `${PANEL.height}px`;
    body.append(heading, canvasEl);
    shell.append(body);
    panel.append(shell);
    panel.hidden = true;
    document.body.append(panel);
    const ctx2d = canvasEl.getContext('2d');
    let last = null;

    const draw = () =>
    {
        if (!last || !panel.isConnected)
            return;
        ctx2d.setTransform(ratio, 0, 0, ratio, 0, 0);
        drawPanel(ctx2d, last.result, last.view, draw);
    };

    const place = (client) =>
    {
        const width = panel.offsetWidth;
        const height = panel.offsetHeight;
        let left = client.x + CURSOR_GAP;
        let top = client.y + CURSOR_GAP;

        if (left + width > window.innerWidth - 8)
            left = client.x - CURSOR_GAP - width;
        if (top + height > window.innerHeight - 8)
            top = client.y - CURSOR_GAP - height;
        panel.style.left = `${Math.max(8, left)}px`;
        panel.style.top = `${Math.max(8, top)}px`;
    };

    return {
        update(result, view)
        {
            if (!(result?.affected?.size || result?.dropped?.size) || !result.elevAware || !result.labelPt || !view.client)
            {
                panel.hidden = true;
                return;
            }

            last = { result, view };
            keyHint.textContent = view.keyHint ?? '';
            panel.hidden = false;
            draw();
            place(view.client);
        },
        hide()
        {
            panel.hidden = true;
        },
        destroy()
        {
            last = null;
            panel.remove();
        },
    };
}
