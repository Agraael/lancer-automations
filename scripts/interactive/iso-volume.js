import { getHexCenter, getOriginElevation, pixelToOffset, getInRangeOffsets, offsetDistance, _cellCorners, _cellColRow } from "../combat/grid-helpers.js";
import { getHexGroundElevation } from "../combat/terrain-utils.js";
import { ISO_SETTINGS, getIsoProvider } from "../setup/iso-settings.js";
import { getModuleSetting } from "../tools/settings-utils.js";
import { mixColor } from "../tools/color-utils.js";
import { gridLineWidth, _perimeterEdges, drawDashedEdges, paintAreaOutline } from "./canvas-primitives.js";
import { areaFloorPlan } from "./area-side-view.js";

function isoVolumeActive(settingKey)
{
    const value = getModuleSetting(settingKey);
    if (!value || value === 'off')
        return false;
    return !!getIsoProvider(canvas.scene);
}

export const isoRangeReachActive = () => isoVolumeActive(ISO_SETTINGS.rangeReach);

export function isoReachSpans(origin, range, cells)
{
    const elevation = getOriginElevation(origin);
    const reach = range * canvas.scene.grid.distance;

    return new Map([...cells].map(cell =>
    {
        const key = typeof cell === 'string' ? cell : `${cell.col},${cell.row}`;
        const [col, row] = key.split(',').map(Number);
        return /** @type {[string, {bot: number, top: number}]} */ ([key, { bot: Math.max(Number(getHexGroundElevation(col, row)) || 0, elevation - reach), top: elevation + reach }]);
    }).filter(([, span]) => span.top > span.bot));
}

export const isoPulseBottom = (origin, range) => getOriginElevation(origin) - range * canvas.scene.grid.distance;

export function isoGroundPulse(bottom)
{
    const provider = getIsoProvider(canvas.scene);
    const cache = new Map();

    return (col, row) =>
    {
        const key = `${col},${row}`;
        let entry = cache.get(key);

        if (!entry)
        {
            const ground = Number(getHexGroundElevation(col, row)) || 0;
            const level = Math.max(bottom, ground);
            entry = { level, surface: ground >= bottom, lift: provider.elevationDelta(level), groundLift: provider.elevationDelta(ground) };
            cache.set(key, entry);
        }

        return entry;
    };
}

function cellCorners(key)
{
    const { col, row } = _cellColRow(String(key));
    return _cellCorners(col, row);
}

function convexHull(points)
{
    const sorted = [...points].sort((first, second) => first.x - second.x || first.y - second.y);
    const cross = (origin, first, second) => (first.x - origin.x) * (second.y - origin.y) - (first.y - origin.y) * (second.x - origin.x);

    const half = (list) =>
    {
        const chain = [];

        for (const point of list)
        {
            while (chain.length >= 2 && cross(chain.at(-2), chain.at(-1), point) <= 0)
                chain.pop();
            chain.push(point);
        }

        return chain.slice(0, -1);
    };

    return [...half(sorted), ...half([...sorted].reverse())];
}

export function isoVolumeContours(spans)
{
    const provider = getIsoProvider(canvas.scene);
    const scale = CONST.CLIPPER_SCALING_FACTOR;
    const clipper = new ClipperLib.Clipper();

    for (const [key, span] of spans)
    {
        const corners = cellCorners(key);
        const low = provider.elevationDelta(span.bot);
        const high = provider.elevationDelta(span.top);

        const hull = convexHull([
            ...corners.map(corner => ({ x: corner.x + low.x, y: corner.y + low.y })),
            ...corners.map(corner => ({ x: corner.x + high.x, y: corner.y + high.y })),
        ]);

        clipper.AddPath(hull.map(point => ({ X: Math.round(point.x * scale), Y: Math.round(point.y * scale) })), ClipperLib.PolyType.ptSubject, true);
    }

    const solution = new ClipperLib.Paths();
    clipper.Execute(ClipperLib.ClipType.ctUnion, solution, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
    return solution.map(path => path.map(point => ({ x: point.X / scale, y: point.Y / scale })));
}

export function traceContours(graphic, contours)
{
    for (const contour of contours)
    {
        if (contour.length < 3)
            continue;
        graphic.moveTo(contour[0].x, contour[0].y);
        for (let index = 1; index < contour.length; index++)
            graphic.lineTo(contour[index].x, contour[index].y);
        graphic.closePath();
    }
}

const toClipper = (points) => points.map(point => ({ X: Math.round(point.x * CONST.CLIPPER_SCALING_FACTOR), Y: Math.round(point.y * CONST.CLIPPER_SCALING_FACTOR) }));

function clipperRun(clipType, subject, clip)
{
    const clipper = new ClipperLib.Clipper();
    clipper.AddPaths(subject, ClipperLib.PolyType.ptSubject, true);
    if (clip.length)
        clipper.AddPaths(clip, ClipperLib.PolyType.ptClip, true);

    const solution = new ClipperLib.Paths();
    clipper.Execute(clipType, solution, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
    return solution;
}

export function paintIsoFaces(graphic, faces, color)
{
    const scale = CONST.CLIPPER_SCALING_FACTOR;
    const flat = (path) => path.flatMap(point => [point.X / scale, point.Y / scale]);
    graphic.lineStyle(0);

    for (const { paths, style } of faces)
    {
        const areas = paths.map(path => ClipperLib.Clipper.Area(path));
        const outerSign = Math.sign(areas.reduce((best, area) => (Math.abs(area) > Math.abs(best) ? area : best), 0)) || 1;
        graphic.beginFill(style.tint ? mixColor(color, style.tint > 0 ? 0xffffff : 0x000000, Math.abs(style.tint)) : color, style.alpha);

        paths.forEach((path, index) =>
        {
            if (Math.sign(areas[index]) !== outerSign)
                return;
            graphic.drawPolygon(flat(path));

            paths.forEach((hole, holeIndex) =>
            {
                if (Math.sign(areas[holeIndex]) === outerSign || ClipperLib.Clipper.PointInPolygon(hole[0], path) === 0)
                    return;
                graphic.beginHole();
                graphic.drawPolygon(flat(hole));
                graphic.endHole();
            });
        });

        graphic.endFill();
    }
}

function paintFaintFloorOutline(graphic, cells, color)
{
    const edges = _perimeterEdges(cells).map(edge => [{ x: edge.ax, y: edge.ay }, { x: edge.bx, y: edge.by }]);
    const dash = canvas.grid.size * 0.12;
    const gap = canvas.grid.size * 0.1;

    graphic.lineStyle(gridLineWidth(4.5), 0x000000, 0.4);
    drawDashedEdges(graphic, edges, dash, gap, 0);
    graphic.lineStyle(gridLineWidth(2), color, 0.55);
    drawDashedEdges(graphic, edges, dash, gap, 0);
    graphic.lineStyle(0);
}

const cellKeyAt = (point) =>
{
    const offset = pixelToOffset(point.x, point.y);
    return `${offset.col},${offset.row}`;
};

function cellSteps(fromKey, toKey)
{
    return offsetDistance(_cellColRow(fromKey), _cellColRow(toKey));
}

function cellMiddle(key)
{
    const [col, row] = key.split(',').map(Number);
    return getHexCenter(col, row);
}

function grapeView()
{
    const lift = getIsoProvider(canvas.scene).elevationDelta(1);
    return { project: (point) => ({ x: point.x + lift.x * point.z, y: point.y + lift.y * point.z }) };
}

function grapeShapeOf(result, spans, cylinder)
{
    const grid = canvas.grid.size;
    const keys = [...spans.keys()];
    const origin = result.pattern === 'burst' ? result.hostToken?.center ?? result.centerPt : result.centerPt;

    if (!keys.length || !origin)
        return null;

    const values = [...spans.values()];
    const bot = Math.min(...values.map(span => span.bot));
    const top = Math.max(...values.map(span => span.top));

    if (result.pattern === 'line')
    {
        const dir = result.lineDir ?? { x: 1, y: 0 };

        const sorted = keys.map(key => ({ key, center: cellMiddle(key) }))
            .map(entry => ({ ...entry, along: (entry.center.x - origin.x) * dir.x + (entry.center.y - origin.y) * dir.y }))
            .sort((first, second) => first.along - second.along);

        const half = grid / 2;
        const side = { x: -dir.y, y: dir.x };

        if (result.rangeByCell)
        {
            const centroid = (list) => list.reduce((sum, entry) => ({ x: sum.x + entry.center.x / list.length, y: sum.y + entry.center.y / list.length }), { x: 0, y: 0 });
            const low = centroid(sorted.filter(entry => spans.get(entry.key).bot === bot));
            const high = centroid(sorted.filter(entry => spans.get(entry.key).top === top));
            const width = Math.max(...sorted.map(entry => Math.abs((entry.center.x - low.x) * side.x + (entry.center.y - low.y) * side.y))) + half;

            return {
                kind: 'beam',
                corner: { x: low.x - dir.x * half - side.x * width, y: low.y - dir.y * half - side.y * width, z: bot },
                edges: [{ x: dir.x * grid, y: dir.y * grid, z: 0 }, { x: side.x * width * 2, y: side.y * width * 2, z: 0 }, { x: high.x - low.x, y: high.y - low.y, z: top - bot }],
            };
        }

        const first = spans.get(sorted[0].key);
        const last = spans.get(sorted.at(-1).key);
        const up = last.bot + last.top >= first.bot + first.top;
        const start = sorted[0].center;
        const end = sorted.at(-1).center;
        const zStart = up ? first.bot : first.top - 1;
        const zEnd = up ? last.top - 1 : last.bot;
        const length = Math.hypot(end.x - start.x, end.y - start.y);
        const along = length > 1 ? { x: (end.x - start.x) / length, y: (end.y - start.y) / length } : dir;
        const across = { x: -along.y, y: along.x };

        return {
            kind: 'beam',
            corner: { x: start.x - along.x * half - across.x * half, y: start.y - along.y * half - across.y * half, z: zStart },
            edges: [{ x: along.x * (length + grid), y: along.y * (length + grid), z: zEnd - zStart }, { x: across.x * grid, y: across.y * grid, z: 0 }, { x: 0, y: 0, z: 1 }],
        };
    }

    if (result.pattern === 'cone')
    {
        const z0 = (result.elev ?? bot) + 0.5;

        if (result.coneAim === 'up' || result.coneAim === 'down')
        {
            const apex = result.coneFirer?.center ?? origin;
            const up = result.coneAim === 'up';
            const baseKeys = keys.filter(key => (up ? spans.get(key).top === top : spans.get(key).bot === bot));
            const base = baseKeys.map(cellMiddle).reduce((sum, point, _, list) => ({ x: sum.x + point.x / list.length, y: sum.y + point.y / list.length }), { x: 0, y: 0 });
            const radius = Math.max(...baseKeys.map(key => Math.hypot(cellMiddle(key).x - base.x, cellMiddle(key).y - base.y))) + grid / 2;
            return { kind: 'cone', apex: { x: apex.x, y: apex.y, z: z0 }, base: { x: base.x, y: base.y, z: up ? top : bot }, u: { x: radius, y: 0, z: 0 }, v: { x: 0, y: radius, z: 0 } };
        }

        const originKey = cellKeyAt(origin);
        const cells = keys.map(key => ({ center: cellMiddle(key), steps: cellSteps(originKey, key) }));
        const farthest = Math.max(...cells.map(cell => cell.steps));
        const row = cells.filter(cell => cell.steps === farthest);
        const gap = (pair) => Math.hypot(pair[1].center.x - pair[0].center.x, pair[1].center.y - pair[0].center.y);
        const ends = row.flatMap(first => row.map(second => [first, second])).reduce((best, pair) => (gap(pair) > gap(best) ? pair : best), [row[0], row[0]]);
        const middle = { x: (ends[0].center.x + ends[1].center.x) / 2, y: (ends[0].center.y + ends[1].center.y) / 2 };
        const span = gap(ends);
        const distance = Math.hypot(middle.x - origin.x, middle.y - origin.y) || 1;
        const toward = { x: (middle.x - origin.x) / distance, y: (middle.y - origin.y) / distance };
        const across = span > 1 ? { x: (ends[1].center.x - ends[0].center.x) / span, y: (ends[1].center.y - ends[0].center.y) / span } : { x: -toward.y, y: toward.x };
        const facing = -across.y * toward.x + across.x * toward.y >= 0 ? 1 : -1;
        const half = span / 2 + grid / 2;
        const reach = row.map(cell => Math.hypot(cell.center.x - origin.x, cell.center.y - origin.y));
        const push = grid / 2 + (Math.max(...reach) - Math.min(...reach)) / 2;
        const size = result.coneSize ?? result.areaRange ?? farthest;
        return {
            kind: 'cone',
            apex: { x: origin.x, y: origin.y, z: z0 },
            base: { x: middle.x - across.y * facing * push, y: middle.y + across.x * facing * push, z: z0 },
            u: { x: across.x * half, y: across.y * half, z: 0 },
            v: { x: 0, y: 0, z: size / 2 },
        };
    }

    const originKey = cellKeyAt(origin);
    const steps = keys.map(key => cellSteps(originKey, key));
    const outer = Math.max(...steps);
    const ring = keys.filter((_, index) => steps[index] === outer).map(key => Math.hypot(cellMiddle(key).x - origin.x, cellMiddle(key).y - origin.y));
    const radius = (Math.min(...ring) + Math.max(...ring)) / 2 + grid / 2;
    const fullBot = Number.isFinite(result.elevBot) ? Math.min(result.elevBot, bot) : bot;
    const fullTop = Number.isFinite(result.elevTop) ? Math.max(result.elevTop, top) : top;

    if (cylinder)
        return { kind: 'cylinder', center: origin, radius, bot: Math.max(fullBot, bot), top: fullTop };
    return { kind: 'sphere', center: origin, radius, zMid: (fullBot + fullTop) / 2, zHalf: Math.max(0.5, (fullTop - fullBot) / 2), floor: bot };
}

const FORCEFIELD_RIM = [0.42, 0.3, 0.2, 0.12, 0.07, 0.03];

function forcefieldRims(paths)
{
    const step = canvas.grid.size * 0.05 * CONST.CLIPPER_SCALING_FACTOR;

    const inset = (index) =>
    {
        if (!index)
            return paths;

        const offset = new ClipperLib.ClipperOffset();
        offset.AddPaths(paths, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
        const out = new ClipperLib.Paths();
        offset.Execute(out, -index * step);
        return out;
    };

    const levels = Array.from({ length: FORCEFIELD_RIM.length + 1 }, (_, index) => inset(index));
    return FORCEFIELD_RIM.map((alpha, index) => ({ paths: clipperRun(ClipperLib.ClipType.ctDifference, levels[index], levels[index + 1]), style: { alpha, tint: 0 } }));
}

function spanContactSegments(spans)
{
    const provider = getIsoProvider(canvas.scene);
    const segments = [];

    for (const [key, span] of spans)
    {
        const [col, row] = key.split(',').map(Number);
        const resting = span.bot <= (Number(getHexGroundElevation(col, row)) || 0) + 0.01;
        const corners = cellCorners(key);
        const center = cellMiddle(key);
        const lift = provider.elevationDelta(span.bot);

        corners.forEach((corner, index) =>
        {
            const next = corners[(index + 1) % corners.length];
            const middle = { x: (corner.x + next.x) / 2, y: (corner.y + next.y) / 2 };
            const neighbor = spans.get(cellKeyAt({ x: middle.x + (middle.x - center.x) * 0.3, y: middle.y + (middle.y - center.y) * 0.3 }));

            if ((!neighbor && resting) || (neighbor && !resting && neighbor.bot > span.bot + 0.01))
                segments.push(Object.assign([{ x: corner.x + lift.x, y: corner.y + lift.y }, { x: next.x + lift.x, y: next.y + lift.y }], { ground: middle }));
        });
    }

    return segments;
}

function grapeForcefieldParts(shape, spans)
{
    const view = grapeView();

    const ground = Math.min(...[...spans.keys()].map(key =>
    {
        const [col, row] = key.split(',').map(Number);
        return Number(getHexGroundElevation(col, row)) || 0;
    }));

    const ring = (center, radius, level, count = 48) => Array.from({ length: count }, (_, index) => ({ x: center.x + radius * Math.cos(index / count * Math.PI * 2), y: center.y + radius * Math.sin(index / count * Math.PI * 2), z: level }));
    const loop = (points) => points.map((point, index) => Object.assign([view.project(point), view.project(points[(index + 1) % points.length])], { ground: segmentMiddle([point, points[(index + 1) % points.length]]) }));
    let points = [];
    let segments = [];

    if (shape.kind === 'sphere')
    {
        const { center, radius, zMid, zHalf, floor } = shape;

        for (let turn = 0; turn < 32; turn++)
        {
            for (let step = -6; step <= 6; step++)
            {
                const angle = turn / 32 * Math.PI * 2;
                const latitude = step / 6 * Math.PI / 2;
                points.push({ x: center.x + radius * Math.cos(latitude) * Math.cos(angle), y: center.y + radius * Math.cos(latitude) * Math.sin(angle), z: Math.max(floor, zMid + zHalf * Math.sin(latitude)) });
            }
        }

        if (floor > zMid - zHalf * 0.99)
            segments = loop(ring(center, radius * Math.cos(Math.asin(Math.max(-1, Math.min(1, (floor - zMid) / zHalf)))), floor));
    }
    else if (shape.kind === 'cylinder')
    {
        const { center, radius, bot, top } = shape;
        points = [...ring(center, radius, bot), ...ring(center, radius, top)];
        if (bot <= ground + 0.01)
            segments = loop(ring(center, radius, bot));
    }
    else if (shape.kind === 'cone')
    {
        const hull = grapeHullPoints(shape, ground);
        const clamp = (point) => ({ x: point.x, y: point.y, z: Math.max(ground, point.z) });
        points = hull.points;

        if (hull.foot)
            segments = loop(hull.foot);
        else
        {
            hull.rim.forEach((point, index) =>
            {
                const next = hull.rim[(index + 1) % hull.rim.length];
                if (point.z <= ground + 0.01 && next.z <= ground + 0.01)
                    segments.push(Object.assign([view.project(clamp(point)), view.project(clamp(next))], { ground: segmentMiddle([point, next]) }));
            });
        }
    }
    else
    {
        const hull = grapeHullPoints(shape, ground);
        points = hull.points;

        if (hull.foot)
            segments = loop(hull.foot);
    }

    return { paths: [toClipper(convexHull(points.map(point => view.project(point))))], segments, ground };
}

function grapeHullPoints(shape, ground)
{
    if (shape.kind === 'cone')
    {
        const { apex, base, u, v } = shape;

        const rim = Array.from({ length: 64 }, (_, index) =>
        {
            const angle = index / 64 * Math.PI * 2;
            return { x: base.x + u.x * Math.cos(angle) + v.x * Math.sin(angle), y: base.y + u.y * Math.cos(angle) + v.y * Math.sin(angle), z: base.z + u.z * Math.cos(angle) + v.z * Math.sin(angle) };
        });

        if (apex.z >= ground)
            return { rim, points: [apex, ...rim.map(point => ({ x: point.x, y: point.y, z: Math.max(ground, point.z) }))] };

        const foot = rim.map(point => (point.z <= ground ? { x: point.x, y: point.y, z: ground } : { ...lerpPoint(apex, point, (ground - apex.z) / (point.z - apex.z)), z: ground }));
        return { rim, foot, points: [...foot, ...rim.filter(point => point.z > ground)] };
    }

    const { corner, edges } = shape;
    const points = [];

    for (const along of [0, 1])
    {
        for (const across of [0, 1])
        {
            for (const rise of [0, 1])
            {
                const steps = [along, across, rise];
                points.push(edges.reduce((sum, edge, index) => ({ x: sum.x + edge.x * steps[index], y: sum.y + edge.y * steps[index], z: sum.z + edge.z * steps[index] }), corner));
            }
        }
    }

    if (!points.some(point => point.z < ground - LEVEL_EPS))
        return { rim: [], points };

    const touching = points.filter(point => Math.abs(point.z - ground) <= LEVEL_EPS);

    points.forEach((first, index) =>
    {
        for (const second of points.slice(index + 1))
        {
            if ((first.z - ground) * (second.z - ground) < 0)
                touching.push({ ...lerpPoint(first, second, (ground - first.z) / (second.z - first.z)), z: ground });
        }
    });

    const foot = convexHull(touching);
    return { rim: [], foot: foot.length >= 3 ? foot : null, points: [...points.filter(point => point.z > ground + LEVEL_EPS), ...touching] };
}

function grapeSpanOf(shape, ground, hull)
{
    const cross = (first, second) => ({ x: first.y * second.z - first.z * second.y, y: first.z * second.x - first.x * second.z, z: first.x * second.y - first.y * second.x });
    const dot = (first, second) => first.x * second.x + first.y * second.y + first.z * second.z;

    if (shape.kind !== 'cone')
    {
        const { corner, edges: [along, across, rise] } = shape;
        const sides = [cross(across, rise), cross(rise, along), cross(along, across)];
        const volume = dot(along, sides[0]);

        if (Math.abs(volume) < 1e-9)
            return () => null;

        return (point) =>
        {
            let bot = -Infinity;
            let top = Infinity;

            for (const row of sides)
            {
                const offset = (row.x * (point.x - corner.x) + row.y * (point.y - corner.y) - row.z * corner.z) / volume;
                const slope = row.z / volume;

                if (Math.abs(slope) < 1e-12)
                {
                    if (offset < -1e-6 || offset > 1 + 1e-6)
                        return null;
                    continue;
                }

                const [low, high] = [-offset / slope, (1 - offset) / slope].sort((first, second) => first - second);
                bot = Math.max(bot, low);
                top = Math.min(top, high);
            }

            bot = Math.max(bot, ground);
            return top > bot ? { bot, top } : null;
        };
    }

    const { apex, base, u, v } = shape;
    const flatBase = Math.abs(u.z) < 1e-6 && Math.abs(v.z) < 1e-6;
    const foot = flatBase ? { ...base, z: Math.max(base.z, ground) } : base;
    const axis = { x: foot.x - apex.x, y: foot.y - apex.y, z: foot.z - apex.z };
    const rows = [cross(u, v), cross(v, axis), cross(axis, u)];
    const det = dot(axis, rows[0]);

    if (Math.abs(det) < 1e-9)
        return () => null;

    const inside = (point, height) =>
    {
        const offset = { x: point.x - apex.x, y: point.y - apex.y, z: height - apex.z };
        const [along, first, second] = rows.map(row => dot(row, offset) / det);

        if (along < -1e-6 || along > 1 + 1e-6 || first * first + second * second > along * along + 1e-9)
            return false;
        return height >= ground - 1e-6 && (flatBase || along * (base.z - ground) + first * u.z + second * v.z >= -1e-6);
    };

    const low = Math.min(...hull.points.map(point => point.z));
    const high = Math.max(...hull.points.map(point => point.z));
    const count = 24;
    const heightAt = (index) => low + (high - low) * index / count;

    const edge = (point, inHeight, outHeight) =>
    {
        for (let step = 0; step < 10; step++)
        {
            const middle = (inHeight + outHeight) / 2;
            if (inside(point, middle))
                inHeight = middle;
            else
                outHeight = middle;
        }

        return inHeight;
    };

    return (point) =>
    {
        let first = -1;
        let last = -1;

        for (let index = 0; index <= count; index++)
        {
            if (!inside(point, heightAt(index)))
                continue;
            if (first < 0)
                first = index;
            last = index;
        }

        if (first < 0)
            return null;
        return { bot: first > 0 ? edge(point, heightAt(first), heightAt(first - 1)) : low, top: last < count ? edge(point, heightAt(last), heightAt(last + 1)) : high };
    };
}

function grapeSolid(span, points, cut)
{
    const memo = new Map();
    const centre = points.reduce((sum, point) => ({ x: sum.x + point.x / points.length, y: sum.y + point.y / points.length }), { x: 0, y: 0 });

    const spanAt = (point) =>
    {
        const key = `${Math.round(point.x * 2)},${Math.round(point.y * 2)}`;
        if (!memo.has(key))
            memo.set(key, span(point));
        return memo.get(key);
    };

    const near = (point) =>
    {
        const distance = Math.max(1, Math.hypot(point.x - centre.x, point.y - centre.y));

        for (let step = 0; step <= 8; step++)
        {
            const found = spanAt(lerpPoint(point, centre, step / distance));
            if (found)
                return found;
        }

        return null;
    };

    return {
        inD: (point) => !!spanAt(point),
        cut: (point) => cut.has(cellKeyAt(point)),
        top: (point) => near(point)?.top ?? -Infinity,
        floor: (point) => near(point)?.bot ?? Infinity,
    };
}

function cellsUnder(points)
{
    const step = canvas.grid.size / 3;
    const columns = points.map(point => point.x);
    const rows = points.map(point => point.y);
    const keys = new Set();

    for (let sampleX = Math.min(...columns); sampleX <= Math.max(...columns) + step; sampleX += step)
    {
        for (let sampleY = Math.min(...rows); sampleY <= Math.max(...rows) + step; sampleY += step)
            keys.add(cellKeyAt({ x: sampleX, y: sampleY }));
    }

    return keys;
}

function grapeLevelPolygons(points, cut)
{
    const above = (level) =>
    {
        const kept = points.filter(point => point.z >= level - LEVEL_EPS);

        points.forEach((first, index) =>
        {
            for (const second of points.slice(index + 1))
            {
                if ((first.z - level) * (second.z - level) < 0)
                    kept.push(lerpPoint(first, second, (level - first.z) / (second.z - first.z)));
            }
        });

        return kept.length >= 3 ? [orientedPath(convexHull(kept))] : [];
    };

    const byLevel = new Map();

    for (const key of cellsUnder(points))
    {
        if (cut.has(key))
            continue;

        const ground = groundOfKey(key);
        byLevel.set(ground, [...(byLevel.get(ground) ?? []), orientedPath(cellCorners(key))]);
    }

    const levels = new Map();

    for (const [ground, hexes] of byLevel)
    {
        const region = above(ground);
        const piece = region.length ? clipperRun(ClipperLib.ClipType.ctIntersection, clipperRun(ClipperLib.ClipType.ctUnion, hexes, []), region) : [];

        if (piece.length)
            levels.set(ground, piece);
    }

    return levels;
}

/** @type {Array<[number, string|number, number]>} */
const GLOW_STACK = [[9, 'color', 0.16], [5, 'color', 0.4], [2.2, 'color', 0.9], [1, 0xffffff, 0.85]];

function strokeGlow(graphic, segments, color, alpha)
{
    if (!segments.length || alpha <= 0.01)
        return;

    for (const [width, strokeColor, strength] of GLOW_STACK)
    {
        graphic.lineStyle(gridLineWidth(width), strokeColor === 'color' ? color : strokeColor, strength * alpha);

        for (const [from, to] of segments)
        {
            graphic.moveTo(from.x, from.y);
            graphic.lineTo(to.x, to.y);
        }
    }

    graphic.lineStyle(0);
}

function clipOpenLines(lines, region, clipType)
{
    const scale = CONST.CLIPPER_SCALING_FACTOR;
    const clipper = new ClipperLib.Clipper();

    for (const line of lines)
        clipper.AddPath(toClipper(line), ClipperLib.PolyType.ptSubject, false);
    clipper.AddPaths(region, ClipperLib.PolyType.ptClip, true);
    const tree = new ClipperLib.PolyTree();
    clipper.Execute(clipType, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
    return ClipperLib.Clipper.OpenPathsFromPolyTree(tree).map(path => path.map(point => ({ x: point.X / scale, y: point.Y / scale })));
}

function grownPaths(paths, pixels)
{
    const offset = new ClipperLib.ClipperOffset();
    offset.AddPaths(paths, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
    const grown = new ClipperLib.Paths();
    offset.Execute(grown, pixels * CONST.CLIPPER_SCALING_FACTOR);
    return grown;
}

function splitLinesByRegion(lines, region)
{
    if (!region?.length)
        return { below: lines, above: [] };

    const grown = grownPaths(region, 2);
    return { below: clipOpenLines(lines, grown, ClipperLib.ClipType.ctDifference), above: clipOpenLines(lines, grown, ClipperLib.ClipType.ctIntersection) };
}

function strokeLines(graphic, lines, edgeAlpha)
{
    if (!graphic || !lines.length)
        return;

    graphic.lineStyle(gridLineWidth(1.4), 0xffffff, 0.55 * edgeAlpha);

    for (const line of lines)
    {
        graphic.moveTo(line[0].x, line[0].y);
        for (const point of line.slice(1))
            graphic.lineTo(point.x, point.y);
    }
}

function paintForcefield(graphic, faceGraphic, paths, segments, color, { fillAlpha = 1, edgeAlpha = 1, rimPaths = null, outline = null, layer = null } = {})
{
    const rims = rimPaths ? forcefieldRims(rimPaths).map(rim => ({ ...rim, paths: clipperRun(ClipperLib.ClipType.ctIntersection, rim.paths, paths) })) : forcefieldRims(paths);
    const faces = [{ paths, style: { alpha: 0.08, tint: 0 } }, ...rims].map(face => ({ ...face, style: { ...face.style, alpha: face.style.alpha * fillAlpha } }));
    const scale = CONST.CLIPPER_SCALING_FACTOR;
    const region = layer?.region ?? [];

    if (!region.length)
    {
        paintIsoFaces(faceGraphic, faces, color);
        graphic.lineStyle(gridLineWidth(1.4), 0xffffff, 0.55 * edgeAlpha);

        if (outline)
        {
            for (const line of outline)
            {
                graphic.moveTo(line[0].x, line[0].y);
                for (const point of line.slice(1))
                    graphic.lineTo(point.x, point.y);
            }
        }
        else
            traceContours(graphic, paths.map(path => path.map(point => ({ x: point.X / scale, y: point.Y / scale }))));
    }
    else
    {
        paintIsoFaces(faceGraphic, faces.map(face => ({ ...face, paths: clipperRun(ClipperLib.ClipType.ctDifference, face.paths, region) })), color);
        paintIsoFaces(layer.graphic, faces.map(face => ({ ...face, paths: clipperRun(ClipperLib.ClipType.ctIntersection, face.paths, region) })), color);

        const loops = outline ?? paths.map(path => [...path, path[0]].map(point => ({ x: point.X / scale, y: point.Y / scale })));
        const split = splitLinesByRegion(loops, region);
        strokeLines(graphic, split.below, edgeAlpha);
        strokeLines(layer.graphic, split.above, edgeAlpha);
    }

    if (!layer)
    {
        strokeGlow(graphic, segments, color, edgeAlpha);
        return;
    }

    const { below, above } = splitByTokens(segments.map(segment => ({ line: segment, ground: segment.ground })), layer.arts);
    strokeGlow(graphic, below, color, edgeAlpha);
    strokeGlow(layer.graphic, above, color, edgeAlpha);
}

const RANGE_FORCEFIELDS = new Set(['forcefield', 'forcefieldDome', 'forcefieldCylinder']);

export function isoRangeReachShape()
{
    const value = String(getModuleSetting(ISO_SETTINGS.rangeReach));
    return RANGE_FORCEFIELDS.has(value) ? value : 'forcefield';
}

function ringPoints(center, radius, level, count = 48)
{
    return Array.from({ length: count }, (_, index) => ({ x: center.x + radius * Math.cos(index / count * Math.PI * 2), y: center.y + radius * Math.sin(index / count * Math.PI * 2), z: level }));
}

function prismFlashEdges(spans, view, center, top)
{
    const grid = canvas.grid.size;
    const edges = [];

    for (const [key, span] of spans)
    {
        const corners = cellCorners(key);
        const middleOfCell = cellMiddle(key);

        corners.forEach((corner, index) =>
        {
            const next = corners[(index + 1) % corners.length];
            const middle = { x: (corner.x + next.x) / 2, y: (corner.y + next.y) / 2 };
            const neighbor = spans.get(cellKeyAt({ x: middle.x + (middle.x - middleOfCell.x) * 0.3, y: middle.y + (middle.y - middleOfCell.y) * 0.3 }));
            const distance = Math.hypot(middle.x - center.x, middle.y - center.y) / grid;

            if (!neighbor)
                edges.push({ distance, ground: middle, segment: [view.project({ ...corner, z: top }), view.project({ ...next, z: top })] });
            if (!neighbor || Math.abs(neighbor.bot - span.bot) > 0.01)
                edges.push({ distance, ground: middle, segment: [view.project({ ...corner, z: span.bot }), view.project({ ...next, z: span.bot })] });
        });
    }

    return edges;
}

function buildRangeForcefield(origin, range, cells, ringCells = cells)
{
    const kind = isoRangeReachShape();
    const grid = canvas.grid.size;
    const view = grapeView();
    const keys = [...cells].map(cell => (typeof cell === 'string' ? cell : `${cell.col},${cell.row}`));
    const ringKeys = [...ringCells].map(cell => (typeof cell === 'string' ? cell : `${cell.col},${cell.row}`));
    const spans = isoReachSpans(origin, range, keys);
    const center = origin.center ?? { x: origin.x, y: origin.y };
    const zMid = getOriginElevation(origin);
    const zHalf = range * canvas.scene.grid.distance;

    if (kind === 'forcefield' || !keys.length)
    {
        return {
            kind: 'forcefield',
            view,
            center,
            spans,
            top: zMid + zHalf,
            paths: isoVolumeContours(spans).map(toClipper),
            contacts: spanContactSegments(spans),
            flashEdges: prismFlashEdges(spans, view, center, zMid + zHalf),
        };
    }

    const centerKey = cellKeyAt(center);
    const steps = ringKeys.map(key => cellSteps(centerKey, key));
    const outer = Math.max(...steps);
    const ring = ringKeys.filter((_, index) => steps[index] === outer).map(key => Math.hypot(cellMiddle(key).x - center.x, cellMiddle(key).y - center.y));
    const radius = (Math.min(...ring) + Math.max(...ring)) / 2 + grid / 2;
    return roundForcefield(kind, view, center, radius, zMid, zHalf);
}

function roundForcefield(kind, view, center, radius, zMid, zHalf)
{
    const dome = kind === 'forcefieldDome';
    let points;
    let groundCut;

    if (dome)
    {
        points = [];
        groundCut = zMid - zHalf < 0 ? radius * Math.sqrt(1 - (zMid / zHalf) ** 2) : 0;

        for (let turn = 0; turn < 32; turn++)
        {
            for (let step = -6; step <= 6; step++)
            {
                const angle = turn / 32 * Math.PI * 2;
                const latitude = step / 6 * Math.PI / 2;
                const height = zMid + zHalf * Math.sin(latitude);
                const reach = zMid < 0 && height < 0 ? groundCut : radius * Math.cos(latitude);
                points.push({ x: center.x + reach * Math.cos(angle), y: center.y + reach * Math.sin(angle), z: Math.max(0, height) });
            }
        }
    }
    else
    {
        points = [...ringPoints(center, radius, Math.max(0, zMid - zHalf)), ...ringPoints(center, radius, zMid + zHalf)];
        groundCut = zMid - zHalf <= 0 ? radius : 0;
    }

    const contactRing = groundCut > 0 ? ringPoints(center, groundCut, 0, 64).map(point => view.project(point)) : [];

    return {
        kind,
        view,
        center,
        radius,
        zMid,
        zHalf,
        groundCut,
        paths: [toClipper(convexHull(points.map(point => view.project(point))))],
        contacts: contactRing.map((point, index) => Object.assign([point, contactRing[(index + 1) % contactRing.length]], { ground: segmentMiddle([point, contactRing[(index + 1) % contactRing.length]]) })),
    };
}

const toCellKey = (cell) => (typeof cell === 'string' ? cell : `${cell.col},${cell.row}`);

function insidePaths(paths, point)
{
    const scale = CONST.CLIPPER_SCALING_FACTOR;
    const probe = { X: Math.round(point.x * scale), Y: Math.round(point.y * scale) };
    return paths.filter(path => ClipperLib.Clipper.PointInPolygon(probe, path) !== 0).length % 2 === 1;
}

const segmentMiddle = (segment) => ({ x: (segment[0].x + segment[1].x) / 2, y: (segment[0].y + segment[1].y) / 2 });

function orientedPath(points)
{
    const path = toClipper(points);
    return ClipperLib.Clipper.Orientation(path) ? path : path.reverse();
}

function roundCutFootprint(shape, cutKeys, full)
{
    const reach = shape.radius + canvas.grid.size;
    const parts = [];
    const sweeps = [];
    const cutSet = new Set(cutKeys);

    for (const key of cutKeys)
    {
        const corners = cellCorners(key);
        const middle = cellMiddle(key);
        parts.push(orientedPath(convexHull(corners)));

        const onEdge = corners.some((corner, index) =>
        {
            const next = corners[(index + 1) % corners.length];
            const side = { x: (corner.x + next.x) / 2, y: (corner.y + next.y) / 2 };
            return !full.has(cellKeyAt({ x: side.x + (side.x - middle.x) * 0.3, y: side.y + (side.y - middle.y) * 0.3 }));
        });

        const distance = Math.hypot(middle.x - shape.center.x, middle.y - shape.center.y);

        if (!onEdge || distance < 1)
            continue;

        const scale = Math.max(1, reach / distance);
        const swept = corners.map(corner => ({ x: shape.center.x + (corner.x - shape.center.x) * scale, y: shape.center.y + (corner.y - shape.center.y) * scale }));
        sweeps.push(orientedPath(convexHull([...corners, ...swept])));
    }

    const sweepPaths = sweeps.length ? clipperRun(ClipperLib.ClipType.ctUnion, sweeps, []) : [];

    shape.cutAt = (point) =>
    {
        const key = cellKeyAt(point);
        if (cutSet.has(key))
            return true;
        return !full.has(key) && sweepPaths.length > 0 && insidePaths(sweepPaths, point);
    };

    return parts.length || sweeps.length ? clipperRun(ClipperLib.ClipType.ctUnion, [...parts, ...sweeps], []) : [];
}

const LEVEL_EPS = 0.001;

const lerpPoint = (from, to, fraction) => ({ x: from.x + (to.x - from.x) * fraction, y: from.y + (to.y - from.y) * fraction });

function groundOfKey(key)
{
    const [col, row] = key.split(',').map(Number);
    return Number(getHexGroundElevation(col, row)) || 0;
}

const groundAtPoint = (point) => groundOfKey(cellKeyAt(point));

function rayIntervals(shape, footprint, angle)
{
    const step = canvas.grid.size / 8;
    const count = Math.ceil(shape.radius / step);
    const free = (distance) => !shape.cutAt({ x: shape.center.x + Math.cos(angle) * distance, y: shape.center.y + Math.sin(angle) * distance });
    const intervals = [];
    let start = free(0) ? 0 : null;
    let previous = 0;

    for (let index = 1; index <= count; index++)
    {
        const distance = Math.min(shape.radius, index * step);
        const isFree = free(distance);

        if (isFree !== (start !== null))
        {
            let low = previous;
            let high = distance;

            for (let refine = 0; refine < 8; refine++)
            {
                const middle = (low + high) / 2;
                if (free(middle) === isFree)
                    high = middle;
                else
                    low = middle;
            }

            if (isFree)
                start = (low + high) / 2;
            else
            {
                intervals.push([start, (low + high) / 2]);
                start = null;
            }
        }

        previous = distance;
    }

    if (start !== null)
        intervals.push([start, shape.radius]);
    return intervals;
}

function roundRemainingSilhouette(shape, footprint)
{
    const count = 240;
    const { center, radius, zMid, zHalf } = shape;
    const dome = shape.kind === 'forcefieldDome';
    const factorAt = (distance) => (dome ? Math.sqrt(Math.max(0, 1 - (distance / radius) ** 2)) : 1);
    const profile = dome ? Array.from({ length: 17 }, (_, index) => radius * Math.cos(index / 16 * Math.PI / 2)) : [];

    const pointAt = (angle, distance, upper) =>
    {
        const factor = factorAt(distance);
        return shape.view.project({ x: center.x + Math.cos(angle) * distance, y: center.y + Math.sin(angle) * distance, z: upper ? zMid + zHalf * factor : Math.max(0, zMid - zHalf * factor) });
    };

    const rays = Array.from({ length: count + 1 }, (_, index) => rayIntervals(shape, footprint, index / count * Math.PI * 2));
    const pieces = [];
    const whole = (ray) => ray.length === 1 && ray[0][0] <= 0 && ray[0][1] >= radius;
    const wholeWedge = (index) => whole(rays[index]) && whole(rays[index + 1]);
    const chunk = 24;

    for (let first = 0; first < count;)
    {
        if (!wholeWedge(first))
        {
            first++;
            continue;
        }

        let last = first;
        while (last + 1 < count && last + 1 - first < chunk && wholeWedge(last + 1))
            last++;

        const points = [];

        for (let edge = first; edge <= last + 1; edge += edge === last + 1 ? 1 : Math.min(4, last + 1 - edge))
        {
            const angle = edge / count * Math.PI * 2;
            for (const distance of [0, radius, ...profile])
                points.push(pointAt(angle, distance, true), pointAt(angle, distance, false));
        }

        pieces.push(orientedPath(convexHull(points)));
        first = last + 1;
    }

    for (let index = 0; index < count; index++)
    {
        if (wholeWedge(index))
            continue;

        const angles = [index / count * Math.PI * 2, (index + 1) / count * Math.PI * 2];
        let sides = [rays[index], rays[index + 1]];

        if (sides[0].length !== sides[1].length)
        {
            const middle = rayIntervals(shape, footprint, (angles[0] + angles[1]) / 2);
            sides = [middle, middle];
        }

        sides[0].forEach((interval, slot) =>
        {
            const other = sides[1][slot];
            const points = [];

            for (const [angle, [start, end]] of /** @type {Array<[number, number[]]>} */ ([[angles[0], interval], [angles[1], other]]))
            {
                for (const distance of [start, end, ...profile.filter(sample => sample > start && sample < end)])
                    points.push(pointAt(angle, distance, true), pointAt(angle, distance, false));
            }

            for (const fraction of [0.25, 0.5, 0.75])
            {
                const angle = angles[0] + (angles[1] - angles[0]) * fraction;
                const distance = interval[1] + (other[1] - interval[1]) * fraction;
                points.push(pointAt(angle, distance, true), pointAt(angle, distance, false));
            }

            pieces.push(orientedPath(convexHull(points)));
        });
    }

    return clipperRun(ClipperLib.ClipType.ctIntersection, clipperRun(ClipperLib.ClipType.ctUnion, pieces, []), shape.volumePaths);
}

function solidModel(shape, origin, range, lit, full)
{
    if (shape.kind === 'cells')
        return shape.cellModel;

    const zMid = shape.zMid ?? getOriginElevation(origin);
    const zHalf = shape.zHalf ?? range * canvas.scene.grid.distance;

    if (shape.kind === 'forcefield')
    {
        const floor = Math.max(0, zMid - zHalf);
        const inD = (point) => full.has(cellKeyAt(point));
        return { inD, cut: (point) => inD(point) && !lit.has(cellKeyAt(point)), top: () => zMid + zHalf, floor: () => floor };
    }

    const factorAt = (point) =>
    {
        if (shape.kind === 'forcefieldCylinder')
            return 1;

        const distance = Math.hypot(point.x - shape.center.x, point.y - shape.center.y);
        return Math.sqrt(Math.max(0, 1 - (distance / shape.radius) ** 2));
    };

    return {
        inD: (point) => Math.hypot(point.x - shape.center.x, point.y - shape.center.y) < shape.radius && (zMid >= 0 || zMid + zHalf * factorAt(point) > 0),
        cut: (point) => !!shape.cutAt && shape.cutAt(point),
        top: (point) => zMid + zHalf * factorAt(point),
        floor: (point) => Math.max(0, zMid - zHalf * factorAt(point)),
    };
}

function levelPolygons(shape, origin, range, lit, solid)
{
    const levels = new Map();

    const add = (level, paths) =>
    {
        if (paths.length)
            levels.set(level, [...(levels.get(level) ?? []), ...paths]);
    };

    if (shape.kind === 'forcefield' || shape.kind === 'cells')
    {
        for (const key of lit)
        {
            const ground = groundOfKey(key);
            if (ground <= solid.top(cellMiddle(key)) + LEVEL_EPS)
                add(ground, [orientedPath(cellCorners(key))]);
        }
    }
    else
    {
        const { zMid, zHalf } = shape;
        const byLevel = new Map();

        const radiusFor = (level) =>
        {
            if (level > zMid + zHalf + LEVEL_EPS)
                return 0;
            if (shape.kind === 'forcefieldCylinder' || level <= zMid)
                return shape.radius;
            return shape.radius * Math.sqrt(Math.max(0, 1 - ((level - zMid) / zHalf) ** 2));
        };

        for (const key of [...getInRangeOffsets({ x: shape.center.x, y: shape.center.y }, Math.ceil(shape.radius / canvas.grid.size) + 1, { includeSelf: true, elevationAware: false })].map(toCellKey))
        {
            const ground = groundOfKey(key);
            if (radiusFor(ground) > 1)
                byLevel.set(ground, [...(byLevel.get(ground) ?? []), orientedPath(cellCorners(key))]);
        }

        for (const [ground, hexes] of byLevel)
        {
            let piece = clipperRun(ClipperLib.ClipType.ctIntersection, clipperRun(ClipperLib.ClipType.ctUnion, hexes, []), [orientedPath(ringPoints(shape.center, radiusFor(ground), 0, 96))]);
            if (piece.length && shape.cutFootprint)
                piece = clipperRun(ClipperLib.ClipType.ctDifference, piece, shape.cutFootprint);
            add(ground, piece);
        }
    }

    return new Map([...levels].map(([level, paths]) => [level, clipperRun(ClipperLib.ClipType.ctUnion, paths, [])]));
}

function solidFeatures(shape, levels, solid)
{
    const member = (level, point) => Math.abs(groundAtPoint(point) - level) <= LEVEL_EPS && inF(point);
    const scale = CONST.CLIPPER_SCALING_FACTOR;
    const pieceLength = canvas.grid.size / 12;
    const perCell = shape.kind === 'cells';
    const contacts = [];
    const walls = [];
    const inF = (point) => solid.inD(point) && !solid.cut(point) && solid.top(point) >= Math.max(solid.floor(point), groundAtPoint(point)) - LEVEL_EPS;
    const contact = (kind, level, from, to, height) => contacts.push(Object.assign([shape.view.project({ ...from, z: height(from) }), shape.view.project({ ...to, z: height(to) })], { kind, level, ground: segmentMiddle([from, to]) }));

    const wall = (kind, from, to, bot, top) =>
    {
        if (top(segmentMiddle([from, to])) > bot(segmentMiddle([from, to])) + LEVEL_EPS)
            walls.push({ kind, from, to, bot: bot(from), top: top(from), botTo: bot(to), topTo: top(to) });
    };

    for (const [level, paths] of levels)
    {
        const classify = (from, to, probe, inside) =>
        {
            const middle = segmentMiddle([from, to]);
            const toward = (side) => (perCell ? (point) => ({ x: point.x + side.x - middle.x, y: point.y + side.y - middle.y }) : (point) => point);
            const at = toward(inside);
            const beside = toward(probe);
            const top = (point) => solid.top(at(point));
            const floor = (point) => solid.floor(at(point));
            const resting = (point) => level >= floor(point) - LEVEL_EPS;

            if (solid.cut(probe))
            {
                wall('cut', from, to, point => Math.max(floor(point), level), top);
                return;
            }

            const probeGround = groundAtPoint(probe);

            if (!solid.inD(probe) || Math.abs(probeGround - level) <= LEVEL_EPS)
            {
                if (resting(middle))
                    contact('outer', level, from, to, () => level);
                return;
            }

            if (probeGround < level)
            {
                if (resting(middle))
                    contact('rim', level, from, to, () => level);
                wall('step', from, to, point => Math.max(solid.floor(beside(point)), probeGround), point => Math.min(level, solid.top(beside(point))));
                return;
            }

            if (inF(probe))
            {
                if (!resting(middle) && floor(middle) < probeGround - LEVEL_EPS)
                    contact('floor', level, from, to, point => Math.min(floor(point), probeGround));
                return;
            }

            if (top(middle) > Math.max(floor(middle), level) + LEVEL_EPS)
            {
                contact('pierce', level, from, to, top);
                wall('pierce', from, to, point => Math.max(floor(point), level), top);
            }
        };

        for (const path of paths)
        {
            const points = path.map(point => ({ x: point.X / scale, y: point.Y / scale }));

            points.forEach((point, index) =>
            {
                const next = points[(index + 1) % points.length];
                const length = Math.hypot(next.x - point.x, next.y - point.y);

                if (length < 0.01)
                    return;

                const normal = { x: -(next.y - point.y) / length, y: (next.x - point.x) / length };
                const pieces = Math.max(1, Math.ceil(length / pieceLength));

                for (let piece = 0; piece < pieces; piece++)
                {
                    const from = lerpPoint(point, next, piece / pieces);
                    const to = lerpPoint(point, next, (piece + 1) / pieces);
                    const middle = segmentMiddle([from, to]);
                    const plus = { x: middle.x + normal.x * 4, y: middle.y + normal.y * 4 };
                    const minus = { x: middle.x - normal.x * 4, y: middle.y - normal.y * 4 };
                    const insidePlus = member(level, plus);

                    if (insidePlus !== member(level, minus))
                        classify(from, to, insidePlus ? minus : plus, insidePlus ? plus : minus);
                }
            });
        }
    }

    return { contacts, walls };
}

const forcefieldCache = new Map();

export function isoRangeForcefield(origin, range, cells, fullCells = null)
{
    const center = origin.center ?? { x: origin.x, y: origin.y };
    const keyOf = (list) => [...list].map(toCellKey).sort((first, second) => first.localeCompare(second)).join(';');
    const cacheKey = [isoRangeReachShape(), getModuleSetting(ISO_SETTINGS.rangeDetail), Math.round(center.x), Math.round(center.y), getOriginElevation(origin), range, canvas.grid.size, keyOf(cells), fullCells ? keyOf(fullCells) : ''].join('|');
    const cached = forcefieldCache.get(cacheKey);

    if (cached && cached.stage === canvas.stage && cached.scale === canvas.stage?.scale?.x && performance.now() - cached.time < 2000)
        return cached.shape;

    const shape = buildIsoRangeForcefield(origin, range, cells, fullCells);
    if (forcefieldCache.size > 8)
        forcefieldCache.clear();
    forcefieldCache.set(cacheKey, { shape, stage: canvas.stage, scale: canvas.stage?.scale?.x, time: performance.now() });
    return shape;
}

function buildIsoRangeForcefield(origin, range, cells, fullCells)
{
    const detail = getModuleSetting(ISO_SETTINGS.rangeDetail) !== false;
    const lit = new Set([...cells].map(toCellKey));
    const full = fullCells ? new Set([...fullCells].map(toCellKey)) : lit;
    const shape = buildRangeForcefield(origin, range, cells, full);
    shape.volumePaths = shape.paths;
    shape.walls = [];

    if (!detail)
        return shape;

    const cutKeys = [...full].filter(key => !lit.has(key));

    if (shape.kind !== 'forcefield' && cutKeys.length)
    {
        const footprint = roundCutFootprint(shape, cutKeys, full);

        if (footprint.length)
        {
            shape.cutFootprint = footprint;
            shape.paths = roundRemainingSilhouette(shape, footprint);
            shape.outline = outlineOutside(shape.volumePaths, clipperRun(ClipperLib.ClipType.ctDifference, shape.volumePaths, shape.paths));
        }
    }

    const solid = solidModel(shape, origin, range, lit, full);
    const { contacts, walls } = solidFeatures(shape, levelPolygons(shape, origin, range, lit, solid), solid);
    shape.contacts = contacts;
    shape.walls = walls;
    return shape;
}

function outlineOutside(loops, removed)
{
    const scale = CONST.CLIPPER_SCALING_FACTOR;
    if (!removed.length)
        return null;

    const offset = new ClipperLib.ClipperOffset();
    offset.AddPaths(removed, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
    const grown = new ClipperLib.Paths();
    offset.Execute(grown, 2 * scale);

    const clipper = new ClipperLib.Clipper();
    for (const loop of loops)
        clipper.AddPath([...loop, loop[0]], ClipperLib.PolyType.ptSubject, false);
    clipper.AddPaths(grown, ClipperLib.PolyType.ptClip, true);
    const tree = new ClipperLib.PolyTree();
    clipper.Execute(ClipperLib.ClipType.ctDifference, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
    return ClipperLib.Clipper.OpenPathsFromPolyTree(tree).map(path => path.map(point => ({ x: point.X / scale, y: point.Y / scale })));
}

export function paintRangeForcefield(graphic, shape, { color, fillAlpha = 1, edgeAlpha = 1, layer = null })
{
    paintForcefield(graphic, graphic, shape.paths, shape.contacts, color, { fillAlpha, edgeAlpha, rimPaths: shape.volumePaths, outline: shape.outline ?? null, layer });
}

export function paintRangeCurtains(graphic, shape, { color, fillAlpha = 1, layer = null })
{
    const quads = (shape.walls ?? []).filter(wall => wall.kind === 'cut').map(wall => ({
        ground: segmentMiddle([wall.from, wall.to]),
        line: [
            shape.view.project({ ...wall.from, z: wall.bot }),
            shape.view.project({ ...wall.to, z: wall.botTo }),
            shape.view.project({ ...wall.to, z: wall.topTo }),
            shape.view.project({ ...wall.from, z: wall.top }),
        ],
    }));

    if (!quads.length)
        return;

    const { below, above } = layer ? splitByTokens(quads, layer.arts) : { below: quads.map(quad => quad.line), above: [] };

    const paint = (target, list) =>
    {
        if (target && list.length)
            paintIsoFaces(target, [{ paths: clipperRun(ClipperLib.ClipType.ctUnion, list.map(corners => orientedPath(convexHull(corners))), []), style: { alpha: 0.2 * fillAlpha, tint: 0 } }], color);
    };

    paint(graphic, below);
    paint(layer?.graphic, above);
}

function screenAxes()
{
    const transform = canvas.stage?.worldTransform;
    if (!transform)
        return { right: { x: 1, y: 0 }, toward: { x: -1, y: 1 }, toScreen: (point) => point, toLocal: (point) => point };

    const { a, b, c, d, tx, ty } = transform;
    const det = (a * d - b * c) || 1;

    const unit = (vector) =>
    {
        const length = Math.hypot(vector.x, vector.y) || 1;
        return { x: vector.x / length, y: vector.y / length };
    };

    return {
        right: unit({ x: d / det, y: -b / det }),
        toward: unit({ x: -c / det, y: a / det }),
        toScreen: (point) => ({ x: a * point.x + c * point.y + tx, y: b * point.x + d * point.y + ty }),
        toLocal: (point) => ({ x: (d * (point.x - tx) - c * (point.y - ty)) / det, y: (a * (point.y - ty) - b * (point.x - tx)) / det }),
    };
}

let _extraTokenArts = null;

export function setIsoExtraTokenArts(provider)
{
    _extraTokenArts = provider;
}

function tokenArts()
{
    const { toward, toLocal } = screenAxes();

    const sources = (canvas.tokens?.placeables ?? [])
        .filter(token => token.visible !== false && token.mesh?.getBounds)
        .map(token => ({ mesh: token.mesh, center: token.center }));

    return [...sources, ...(_extraTokenArts?.() ?? [])].map(({ mesh, center }) =>
    {
        const bounds = mesh.getBounds(false);
        const corners = [{ x: bounds.x, y: bounds.y }, { x: bounds.x + bounds.width, y: bounds.y }, { x: bounds.x + bounds.width, y: bounds.y + bounds.height }, { x: bounds.x, y: bounds.y + bounds.height }];
        return { bounds, path: orientedPath(corners.map(toLocal)), depth: center.x * toward.x + center.y * toward.y };
    });
}

const boundsOverlap = (bounds, points) => bounds.x <= Math.max(...points.map(point => point.x)) && bounds.x + bounds.width >= Math.min(...points.map(point => point.x))
    && bounds.y <= Math.max(...points.map(point => point.y)) && bounds.y + bounds.height >= Math.min(...points.map(point => point.y));

function frontRegion(columns, silhouette, arts, view)
{
    if (!arts.length || !silhouette.length || !columns.length)
        return [];

    const { toward, toScreen } = screenAxes();
    const scale = CONST.CLIPPER_SCALING_FACTOR;
    const depthOf = (point) => point.x * toward.x + point.y * toward.y;
    const across = { x: -toward.y, y: toward.x };
    const far = (canvas.dimensions?.width ?? 10000) + (canvas.dimensions?.height ?? 10000);
    const outline = silhouette.flatMap(path => path.map(point => toScreen({ x: point.X / scale, y: point.Y / scale })));
    const fronts = [];
    const covers = [];

    for (const art of arts)
    {
        if (!boundsOverlap(art.bounds, outline))
            continue;

        const base = { x: toward.x * art.depth, y: toward.y * art.depth };

        const half = orientedPath([
            { x: base.x + across.x * far, y: base.y + across.y * far },
            { x: base.x - across.x * far, y: base.y - across.y * far },
            { x: base.x - across.x * far + toward.x * far, y: base.y - across.y * far + toward.y * far },
            { x: base.x + across.x * far + toward.x * far, y: base.y + across.y * far + toward.y * far },
        ]);

        const pieces = [];

        for (const column of columns)
        {
            const depths = column.corners.map(depthOf);
            if (Math.max(...depths) <= art.depth)
                continue;

            const extrude = (corners) => corners.flatMap(corner => [view.project({ ...corner, z: column.bot }), view.project({ ...corner, z: column.top })]);
            if (!boundsOverlap(art.bounds, extrude(column.corners).map(toScreen)))
                continue;

            const grounds = Math.min(...depths) >= art.depth
                ? [column.corners]
                : clipperRun(ClipperLib.ClipType.ctIntersection, [orientedPath(column.corners)], [half]).map(path => path.map(point => ({ x: point.X / scale, y: point.Y / scale })));

            for (const ground of grounds)
                pieces.push(orientedPath(convexHull(extrude(ground))));
        }

        const front = pieces.length ? clipperRun(ClipperLib.ClipType.ctIntersection, clipperRun(ClipperLib.ClipType.ctUnion, pieces, []), [art.path]) : [];
        fronts.push(...front);
        covers.push(...clipperRun(ClipperLib.ClipType.ctDifference, [art.path], front));
    }

    const region = fronts.length ? clipperRun(ClipperLib.ClipType.ctIntersection, clipperRun(ClipperLib.ClipType.ctUnion, fronts, []), silhouette) : [];
    return region.length && covers.length ? clipperRun(ClipperLib.ClipType.ctDifference, region, covers) : region;
}

function spanColumns(spans)
{
    return [...spans].map(([key, span]) => ({ corners: cellCorners(key), bot: span.bot, top: span.top }));
}

function solidColumns(solid, keys)
{
    const columns = [];

    for (const key of keys)
    {
        const corners = cellCorners(key);
        const middle = cellMiddle(key);
        const samples = [middle, ...corners.map(corner => lerpPoint(corner, middle, 0.05))].filter(point => solid.inD(point) && !solid.cut(point));

        if (samples.length)
            columns.push({ corners, bot: Math.min(...samples.map(point => solid.floor(point))), top: Math.max(...samples.map(point => solid.top(point))) });
    }

    return columns;
}

function keysAround(center, radius)
{
    return [...getInRangeOffsets({ x: center.x, y: center.y }, Math.ceil(radius / canvas.grid.size) + 1, { includeSelf: true, elevationAware: false })].map(toCellKey);
}

function forcefieldColumns(shape)
{
    if (shape.kind === 'forcefield')
        return spanColumns(shape.spans);
    return solidColumns(solidModel(shape, null, null, null, null), keysAround(shape.center, shape.radius));
}

export function isoTokenLayer(shape, graphic)
{
    const arts = tokenArts();
    return { arts, graphic, region: frontRegion(forcefieldColumns(shape), shape.paths, arts, shape.view) };
}

function cutEdgeLines(shape, edges)
{
    const { right } = screenAxes();
    const lines = [];
    const vertices = new Map();
    const vertexKey = (point) => `${Math.round(point.x)},${Math.round(point.y)}`;

    const visit = (point, other, bot, top) =>
    {
        const key = vertexKey(point);
        const entry = vertices.get(key) ?? { point, links: [] };
        entry.links.push({ other, bot, top });
        vertices.set(key, entry);
    };

    for (const edge of edges)
    {
        const topTo = edge.topTo ?? edge.top;
        const botTo = edge.botTo ?? edge.bot;

        if (edge.kind === 'cut' && (edge.top > edge.bot || topTo > botTo))
            lines.push({ line: [shape.view.project({ ...edge.from, z: edge.top }), shape.view.project({ ...edge.to, z: topTo })], ground: segmentMiddle([edge.from, edge.to]) });
        visit(edge.from, edge.to, edge.bot, edge.top);
        visit(edge.to, edge.from, botTo, topTo);
    }

    for (const { point, links } of vertices.values())
    {
        const sides = links.map(link => Math.sign((link.other.x - point.x) * right.x + (link.other.y - point.y) * right.y));
        const fold = links.length !== 2 || sides[0] === sides[1];
        const bot = Math.min(...links.map(link => link.bot));
        const top = Math.max(...links.map(link => link.top));

        if (fold && top > bot)
            lines.push({ line: [shape.view.project({ ...point, z: bot }), shape.view.project({ ...point, z: top })], ground: point });
    }

    return lines;
}

function inFrontOfTokens(line, ground, arts, axes)
{
    if (!ground || !arts.length)
        return false;

    const depth = ground.x * axes.toward.x + ground.y * axes.toward.y;
    const ends = line.map(axes.toScreen);
    const covering = arts.filter(art => boundsOverlap(art.bounds, ends));
    return covering.length > 0 && covering.every(art => depth > art.depth + 1);
}

function splitByTokens(lines, arts = tokenArts())
{
    const axes = screenAxes();
    const below = [];
    const above = [];

    for (const { line, ground } of lines)
        (inFrontOfTokens(line, ground, arts, axes) ? above : below).push(line);

    return { below, above };
}

function strokeCutLines(graphic, lines, color, edgeAlpha)
{
    if (!graphic || !lines.length)
        return;

    for (const [width, strokeColor, alpha] of [[gridLineWidth(5), color, 0.25], [gridLineWidth(1.4), 0xffffff, 0.75]])
    {
        graphic.lineStyle(width, strokeColor, alpha * edgeAlpha);

        for (const [from, to] of lines)
        {
            graphic.moveTo(from.x, from.y);
            graphic.lineTo(to.x, to.y);
        }
    }

    graphic.lineStyle(0);
}

export function paintRangeCutEdges(graphic, aboveGraphic, shape, { color, edgeAlpha = 1 })
{
    if (!shape.walls?.length)
        return;

    const { below, above } = splitByTokens(cutEdgeLines(shape, shape.walls));
    strokeCutLines(graphic, below, color, edgeAlpha);
    strokeCutLines(aboveGraphic ?? graphic, above, color, edgeAlpha);
}

const SCAN_TRAIL = [[0, 1], [0.35, 0.55], [0.7, 0.25]];

const frontFlash = (front, at, width = 0.6) => Math.exp(-(((front - at) / width) ** 2));

export function paintIsoScan(graphic, shape, front, { color, alpha = 1, edgeAlpha = 1, layer = null })
{
    const grid = canvas.grid.size;
    const { view, center } = shape;
    const buckets = new Map();
    const aboveBuckets = new Map();
    const axes = screenAxes();

    const add = (segment, strength, ground = null, raised = false) =>
    {
        if (strength <= 0.03)
            return;

        const target = layer && (raised || inFrontOfTokens(segment, ground, layer.arts, axes)) ? aboveBuckets : buckets;
        const bucket = Math.round(strength * 8) / 8;
        target.set(bucket, [...(target.get(bucket) ?? []), segment]);
    };

    for (const [behind, weight] of SCAN_TRAIL)
    {
        const radius = (front - behind) * grid;
        if (radius <= 0)
            continue;

        const prism = shape.kind === 'forcefield';
        if (!prism && radius >= shape.radius)
            continue;

        const factor = shape.kind === 'forcefieldDome' ? Math.sqrt(1 - (radius / shape.radius) ** 2) : 1;
        const strength = prism ? weight * alpha : weight * alpha * (1 - (radius / shape.radius) ** 4);
        const loop = ringPoints(center, radius, 0, prism ? 96 : 72);
        let previousLower = null;

        loop.forEach((point, index) =>
        {
            const next = loop[(index + 1) % loop.length];
            const middle = segmentMiddle([point, next]);
            let upper;
            let lower;

            if (prism)
            {
                const span = shape.spans.get(cellKeyAt(middle));
                upper = span?.top;
                lower = span?.bot;
            }
            else if (!shape.cutAt?.(middle))
            {
                upper = shape.zMid + shape.zHalf * factor;
                lower = Math.max(0, shape.zMid - shape.zHalf * factor, groundAtPoint(middle));
            }

            if (upper === undefined || lower > upper + LEVEL_EPS)
            {
                previousLower = null;
                return;
            }

            add([view.project({ ...point, z: upper }), view.project({ ...next, z: upper })], strength, middle);
            add([view.project({ ...point, z: lower }), view.project({ ...next, z: lower })], strength, middle);
            if (previousLower !== null && Math.abs(previousLower - lower) > LEVEL_EPS)
                add([view.project({ ...point, z: previousLower }), view.project({ ...point, z: lower })], strength, point);
            previousLower = lower;
        });
    }

    if (shape.kind === 'forcefield')
    {
        for (const edge of shape.flashEdges)
            add(edge.segment, frontFlash(front, edge.distance) * edgeAlpha, edge.ground);
    }
    else
    {
        const flare = frontFlash(front, shape.radius / grid) * edgeAlpha;
        const scale = CONST.CLIPPER_SCALING_FACTOR;
        const loops = shape.paths.map(path => [...path, path[0]].map(point => ({ x: point.X / scale, y: point.Y / scale })));

        if (layer)
            layer.flare ??= splitLinesByRegion(loops, layer.region);

        for (const [lines, raised] of layer ? [[layer.flare.below, false], [layer.flare.above, true]] : [[loops, false]])
        {
            for (const line of lines)
                line.slice(1).forEach((point, index) => add([line[index], point], flare, null, raised));
        }
    }

    for (const [strength, segments] of buckets)
        strokeGlow(graphic, segments, color, strength);
    for (const [strength, segments] of aboveBuckets)
        strokeGlow(layer.graphic, segments, color, strength);
}

function cutWithMargin(model)
{
    const sides = (key) =>
    {
        const corners = cellCorners(key);
        const middle = cellMiddle(key);

        return corners.map((corner, index) =>
        {
            const next = corners[(index + 1) % corners.length];
            const side = { x: (corner.x + next.x) / 2, y: (corner.y + next.y) / 2 };
            return cellKeyAt({ x: side.x + (side.x - middle.x) * 0.3, y: side.y + (side.y - middle.y) * 0.3 });
        });
    };

    const margin = [...model.cut].flatMap(sides).filter(key => !model.footprint.has(key) && !sides(key).some(side => model.affected.has(side)));
    return new Set([...model.cut, ...margin]);
}

function grapeRemainingSilhouette(view, silhouette, span, hull, cut)
{
    const owners = hull.points.map(point => cellKeyAt(point));
    const kept = [];
    const removed = [];

    for (const key of cellsUnder(hull.points))
    {
        const corners = cellCorners(key);
        const points = hull.points.filter((_, index) => owners[index] === key).map(point => view.project(point));

        corners.forEach((corner, index) =>
        {
            const next = corners[(index + 1) % corners.length];

            for (let step = 0; step < 8; step++)
            {
                const at = lerpPoint(corner, next, step / 8);
                const range = span(at);

                if (range)
                    points.push(view.project({ ...at, z: range.bot }), view.project({ ...at, z: range.top }));
            }
        });

        const outline = points.length >= 3 ? convexHull(points) : [];

        if (outline.length >= 3)
            (cut.has(key) ? removed : kept).push(orientedPath(outline));
    }

    if (!removed.length)
        return silhouette;

    const lost = clipperRun(ClipperLib.ClipType.ctDifference, clipperRun(ClipperLib.ClipType.ctUnion, removed, []), kept);
    return clipperRun(ClipperLib.ClipType.ctDifference, silhouette, lost);
}

function areaCellModel(result, spans)
{
    const fallback = { bot: result.elevBot ?? result.elev ?? 0, top: result.elevTop ?? (result.elevBot ?? 0) + 1 };
    const rawSpans = result.rangeByCell ?? (result.elevByCell ? spans : null);
    const affected = new Set(spans.keys());
    const footprint = new Set([...(result.footprint ?? []), ...affected]);
    const cut = result.lost ?? new Set();
    const spanAt = (point) => spans.get(cellKeyAt(point));

    return {
        affected,
        footprint,
        cut,
        fallback,
        solid: {
            inD: (point) => footprint.has(cellKeyAt(point)),
            cut: (point) => cut.has(cellKeyAt(point)),
            top: (point) => (spanAt(point) ?? fallback).top,
            floor: (point) => (rawSpans ? rawSpans.get(cellKeyAt(point)) ?? fallback : fallback).bot,
        },
    };
}

const areaDetailCache = new Map();

function areaForcefieldDetail(result, spans, mode, shapeSpans = spans)
{
    const model = areaCellModel(result, spans);
    const view = grapeView();
    const grape = mode === 'forcefieldGrape' || mode === 'forcefieldCylinder' ? grapeShapeOf(result, shapeSpans, mode === 'forcefieldCylinder') : null;
    const spanText = (cells) => [...cells].map(([key, span]) => `${key}:${span.bot}:${span.top}`).sort((first, second) => first.localeCompare(second)).join(';');

    const cacheKey = [mode, result.pattern, Math.round(result.centerPt?.x ?? 0), Math.round(result.centerPt?.y ?? 0), result.elev, canvas.stage?.scale?.x,
        spanText(spans), shapeSpans === spans ? '' : spanText(shapeSpans),
        [...model.cut].sort((first, second) => first.localeCompare(second)).join(';'),
        [...model.footprint].sort((first, second) => first.localeCompare(second)).join(';')].join('|');

    const cached = areaDetailCache.get(cacheKey);

    if (cached && cached.stage === canvas.stage)
        return cached.detail;

    let detail;

    if (grape && (grape.kind === 'sphere' || grape.kind === 'cylinder'))
    {
        const dome = grape.kind === 'sphere';

        const round = roundForcefield(dome ? 'forcefieldDome' : 'forcefieldCylinder', view, grape.center, grape.radius,
            dome ? grape.zMid : (grape.bot + grape.top) / 2, dome ? grape.zHalf : (grape.top - grape.bot) / 2);

        round.volumePaths = round.paths;

        if (model.cut.size)
        {
            const footprint = roundCutFootprint(round, [...cutWithMargin(model)], model.footprint);

            if (footprint.length)
            {
                round.cutFootprint = footprint;
                round.paths = roundRemainingSilhouette(round, footprint);
                round.outline = outlineOutside(round.volumePaths, clipperRun(ClipperLib.ClipType.ctDifference, round.volumePaths, round.paths));
            }
        }

        const solid = solidModel(round, null, null, null, null);
        const features = solidFeatures(round, levelPolygons(round, null, null, null, solid), solid);
        detail = { view, paths: round.paths, rimPaths: round.volumePaths, outline: round.outline ?? null, contacts: features.contacts, walls: features.walls };
    }
    else if (grape)
    {
        const parts = grapeForcefieldParts(grape, spans);
        const hull = grapeHullPoints(grape, parts.ground);
        const span = grapeSpanOf(grape, parts.ground, hull);
        const cut = model.cut.size ? cutWithMargin(model) : model.cut;
        const solid = grapeSolid(span, hull.points, cut);
        const features = solidFeatures({ kind: grape.kind, view }, grapeLevelPolygons(hull.points, cut), solid);
        const paths = cut.size ? grapeRemainingSilhouette(view, parts.paths, span, hull, cut) : parts.paths;
        const outline = paths === parts.paths ? null : outlineOutside(parts.paths, clipperRun(ClipperLib.ClipType.ctDifference, parts.paths, paths));
        const contacts = [...parts.segments.filter(segment => !cut.has(cellKeyAt(segment.ground))), ...features.contacts.filter(segment => segment.kind !== 'outer' || segment.level > parts.ground + LEVEL_EPS)];
        detail = { view, paths, rimPaths: parts.paths, outline, contacts, walls: features.walls };
    }
    else
    {
        const shape = { kind: 'cells', view, cellModel: model.solid };
        const features = solidFeatures(shape, levelPolygons(shape, null, null, model.affected, model.solid), model.solid);
        detail = { view, paths: isoVolumeContours(spans).map(toClipper), rimPaths: null, outline: null, contacts: features.contacts, walls: features.walls };
    }

    if (areaDetailCache.size > 16)
        areaDetailCache.clear();
    areaDetailCache.set(cacheKey, { detail, stage: canvas.stage });
    return detail;
}

function isoAreaShapeMode()
{
    if (!getIsoProvider(canvas.scene))
        return 'off';
    return String(getModuleSetting(ISO_SETTINGS.areaShape));
}

function areaColumns(result, spans, mode, shapeSpans = spans)
{
    const grape = mode === 'forcefieldGrape' || mode === 'forcefieldCylinder' ? grapeShapeOf(result, shapeSpans, mode === 'forcefieldCylinder') : null;

    if (!grape)
        return spanColumns(spans);

    if (grape.kind === 'sphere' || grape.kind === 'cylinder')
    {
        const dome = grape.kind === 'sphere';
        const round = roundForcefield(dome ? 'forcefieldDome' : 'forcefieldCylinder', grapeView(), grape.center, grape.radius, dome ? grape.zMid : (grape.bot + grape.top) / 2, dome ? grape.zHalf : (grape.top - grape.bot) / 2);
        return solidColumns(solidModel(round, null, null, null, null), keysAround(grape.center, grape.radius));
    }

    const ground = Math.min(...[...spans.keys()].map(groundOfKey));
    const hull = grapeHullPoints(grape, ground);
    return solidColumns(grapeSolid(grapeSpanOf(grape, ground, hull), hull.points, new Set()), cellsUnder(hull.points));
}

export function paintAreaShape(graphic, result, style = {}, faceGraphic = graphic, aboveGraphic = null)
{
    const mode = result?.elevAware ? isoAreaShapeMode() : 'off';
    const { color = 0xffffff } = style;
    const { allSpans, shown, spans, gone, solid, dashed } = areaFloorPlan(result);

    if (gone)
    {
        paintFaintFloorOutline(graphic, dashed, color);
        return;
    }

    if (mode === 'off')
    {
        paintAreaOutline(graphic, result.affected, style);
        return;
    }

    if (dashed.size)
        paintFaintFloorOutline(graphic, dashed, color);
    if (solid.size)
        paintAreaOutline(graphic, solid, style);

    const arts = aboveGraphic ? tokenArts() : [];
    const lineGraphic = aboveGraphic ? faceGraphic : graphic;
    const layerFor = (paths) => (aboveGraphic ? { arts, graphic: aboveGraphic, region: frontRegion(areaColumns(shown, spans, mode, allSpans), paths, arts, grapeView()) } : null);

    if (getModuleSetting(ISO_SETTINGS.areaDetail) !== false)
    {
        const detail = areaForcefieldDetail(shown, spans, mode, allSpans);
        const layer = layerFor(detail.paths);
        paintForcefield(lineGraphic, faceGraphic, detail.paths, detail.contacts, color, { rimPaths: detail.rimPaths, outline: detail.outline, layer });
        paintRangeCurtains(faceGraphic, detail, { color, layer });
        paintRangeCutEdges(lineGraphic, aboveGraphic ?? graphic, detail, { color });
        return;
    }

    const shape = mode === 'forcefieldGrape' || mode === 'forcefieldCylinder' ? grapeShapeOf(shown, allSpans, mode === 'forcefieldCylinder') : null;
    const parts = shape ? grapeForcefieldParts(shape, spans) : { paths: isoVolumeContours(spans).map(toClipper), segments: spanContactSegments(spans) };
    paintForcefield(lineGraphic, faceGraphic, parts.paths, parts.segments, color, { layer: layerFor(parts.paths) });
}
