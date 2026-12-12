import { isHexGrid, getHexCenter, drawHexAt, _cellCorners } from "../combat/grid-helpers.js";
import { getIsoProvider } from "../setup/iso-settings.js";
import { gridScale } from "../tools/canvas-utils.js";

/** Unparent + destroy a PIXI display object (containers destroy their children too). Safe with null/undefined. */
export function destroyGraphics(graphic)
{
    if (graphic?.labelLayer)
        destroyGraphics(graphic.labelLayer);
    if (!graphic || graphic.destroyed)
        return;
    if (graphic.parent)
        graphic.parent.removeChild(graphic);
    graphic.destroy({ children: true });
}

/** Insert a graphic below the tokens layer (so tokens overlay it), or fall back to canvas.stage. */
export function addGraphicsBelowTokens(graphic)
{
    graphic.eventMode = 'none';
    if (canvas.tokens?.parent)
        canvas.tokens.parent.addChildAt(graphic, canvas.tokens.parent.getChildIndex(canvas.tokens));
    else
        canvas.stage.addChild(graphic);
    return graphic;
}

/** Insert a graphic above the tokens (canvas.stage, same layer the cursor labels use). */
export function addGraphicsAboveTokens(graphic)
{
    graphic.eventMode = 'none';
    canvas.stage.addChild(graphic);
    return graphic;
}

/** Paint a list of cells (hex or square) onto a PIXI.Graphics. Caller sets fill/stroke. */
export function _paintCells(graphics, cells, { gridSize = canvas.grid.size } = {})
{
    const hex = isHexGrid();

    for (const cell of cells)
    {
        const col = typeof cell === 'string' ? Number(cell.split(',')[0]) : cell.col;
        const row = typeof cell === 'string' ? Number(cell.split(',')[1]) : cell.row;

        if (hex)
            drawHexAt(graphics, col, row);
        else
        {
            const cellCenter = getHexCenter(col, row);
            graphics.drawRect(cellCenter.x - gridSize / 2, cellCenter.y - gridSize / 2, gridSize, gridSize);
        }
    }
}

/** World-space stroke width scaled to the grid (calibrated on a 100px grid), min 1px. */
export function gridLineWidth(base = 2)
{
    return Math.max(1, base * gridScale());
}

export function drawDashedEdges(graphic, edges, dash, gap, phase)
{
    const step = dash + gap;
    const offset = ((phase % step) + step) % step;

    for (const [from, to] of edges)
    {
        const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
        const ux = (to.x - from.x) / len;
        const uy = (to.y - from.y) / len;

        for (let pos = -offset; pos < len; pos += step)
        {
            const start = Math.max(0, pos);
            const end = Math.min(pos + dash, len);

            if (end <= start)
                continue;
            graphic.moveTo(from.x + ux * start, from.y + uy * start);
            graphic.lineTo(from.x + ux * end, from.y + uy * end);
        }
    }
}

export function paintWithHalo(graphic, drawGeometry, { color = 0xffffff, lineWidth = 2, lineAlpha = 0.8, fillColor = null, fillAlpha = 0 } = {})
{
    const stroke = gridLineWidth(lineWidth);
    const halo = stroke + Math.max(1, 2 * gridScale());

    if (lineAlpha > 0)
    {
        graphic.lineStyle(halo, 0x000000, lineAlpha);
        drawGeometry(graphic);
        graphic.lineStyle(stroke, color, lineAlpha);
    }

    if (fillAlpha > 0)
        graphic.beginFill(fillColor ?? color, fillAlpha);
    drawGeometry(graphic);
    if (fillAlpha > 0)
        graphic.endFill();
}

export function _perimeterEdges(cells)
{
    const round = (value) => Math.round(value * 10) / 10;
    const edges = new Map();

    for (const cell of cells)
    {
        const col = typeof cell === 'string' ? Number(cell.split(',')[0]) : cell.col;
        const row = typeof cell === 'string' ? Number(cell.split(',')[1]) : cell.row;
        const corners = _cellCorners(col, row);

        for (let index = 0; index < corners.length; index++)
        {
            const start = corners[index];
            const end = corners[(index + 1) % corners.length];
            const startKey = `${round(start.x)},${round(start.y)}`;
            const endKey = `${round(end.x)},${round(end.y)}`;
            const edgeKey = startKey < endKey ? `${startKey}|${endKey}` : `${endKey}|${startKey}`;
            const existing = edges.get(edgeKey);

            if (existing)
                existing.count += 1;
            else
                edges.set(edgeKey, { count: 1, ax: start.x, ay: start.y, bx: end.x, by: end.y });
        }
    }

    const boundary = [];

    for (const edge of edges.values())
    {
        if (edge.count === 1)
            boundary.push(edge);
    }

    return boundary;
}

export function paintAreaOutline(graphic, cells, { color = 0xffffff, lineWidth = 2, lineAlpha = 0.8, fillAlpha = 0, innerAlpha = 0.18 } = {})
{
    if (fillAlpha > 0)
    {
        graphic.lineStyle(0);
        graphic.beginFill(color, fillAlpha);
        _paintCells(graphic, cells);
        graphic.endFill();
    }

    if (innerAlpha > 0)
    {
        graphic.lineStyle(gridLineWidth(1), color, innerAlpha);
        _paintCells(graphic, cells);
    }

    const edges = _perimeterEdges(cells);

    const strokes = [
        [gridLineWidth(lineWidth * 2.6), 0x000000, Math.min(1, lineAlpha + 0.1)],
        [gridLineWidth(lineWidth * 1.4), color, lineAlpha],
    ];

    for (const [width, strokeColor, alpha] of strokes)
    {
        graphic.lineStyle(width, strokeColor, alpha);

        for (const edge of edges)
        {
            graphic.moveTo(edge.ax, edge.ay);
            graphic.lineTo(edge.bx, edge.by);
        }
    }

    graphic.lineStyle(0);
}

/** Text rasterisation resolution that keeps labels crisp when zoomed in (small grids upscale more). */
export function gridTextResolution()
{
    const dpr = canvas.app?.renderer?.resolution ?? 1;
    const zoom = canvas.stage?.scale?.x ?? 1;
    const factor = Math.max(1, zoom, 100 / canvas.grid.size);
    return Math.min(10, dpr * factor * 1.5);
}

const _liveTexts = new Set();
let _lastTextResolution = null;

Hooks.on('canvasPan', () =>
{
    const resolution = Math.round(gridTextResolution() * 4) / 4;
    if (resolution === _lastTextResolution)
        return;
    _lastTextResolution = resolution;

    for (const pixiText of _liveTexts)
        pixiText.resolution = resolution;
});

Hooks.on('canvasTearDown', () =>
{
    _liveTexts.clear();
    _lastTextResolution = null;
});

/** PIXI.Text with zoom-aware resolution (crisp when zoomed in on small grids). */
export function makeText(text, style)
{
    const pixiText = new PIXI.Text(text, style);
    pixiText.resolution = gridTextResolution();
    _liveTexts.add(pixiText);
    pixiText.once('destroyed', () => _liveTexts.delete(pixiText));
    const iso = getIsoProvider();

    if (iso)
    {
        pixiText.rotation = iso.reverseRotation;
        pixiText.skew.set(iso.reverseSkewX, iso.reverseSkewY);
        pixiText.scale.set(iso.counterScale, 1 / iso.counterScale);
    }

    return pixiText;
}
