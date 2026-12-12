import { addGraphicsBelowTokens, destroyGraphics, gridLineWidth, paintDashedFootprint, RANGE_GLOW, makeText } from "../canvas-helpers.js";
import { getSpeedRanges } from "../../combat/speed-provider.js";
import { _transformFoundPath } from "../../movement/terrain-trigger-waypoints.js";
import { pathfindDragEnabled } from "../../movement/keybindings.js";
import { getOccupiedOffsets, pixelToOffset } from "../../combat/grid-helpers.js";
import { ISO_PERSPECTIVE_ID, getIsoProvider, isoArtLifted } from "../../setup/iso-settings.js";
import { getExternalSetting } from "../../tools/settings-utils.js";
import { badgeElevation, buildElevationBadge, _placeElevationBadge } from "../../tah/statbar/elevation-badge.js";
import { _getIsoState } from "../../tah/statbar/rules.js";
import { _overlayHubs } from "../../tah/statbar/state.js";

const PREVIEW_ALPHA = 0.8;
const ARROW_INSET = 0.42;
const ARROW_HEAD = 0.18;
const WAYPOINT_DOT = 0.09;
const WAYPOINT_HIT = 0.22;
const REBUILD_KEYS = ['width', 'height', 'shape', 'texture'];

function makeCarrier(token)
{
    const previous = token._preview;
    const carrier = token.clone();
    token._preview = previous;
    return carrier;
}

function disposeCarrier(carrier)
{
    carrier.document.baseActor?._unregisterDependentToken?.(carrier.document);
}

function artLift(token)
{
    const provider = getIsoProvider(canvas.scene);
    if (!provider || provider.isTokenDisabled?.(token))
        return null;

    return isoArtLifted(provider) ? provider : null;
}

const CRT_FRAGMENT = `
varying vec2 vTextureCoord;
uniform sampler2D uSampler;
uniform highp vec4 inputSize;
uniform highp vec4 outputFrame;
uniform vec4 inputClamp;
uniform float time;

float hash(vec2 p)
{
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main(void)
{
    vec2 shift = vec2(1.5 * inputSize.z, 0.0);
    vec4 base = texture2D(uSampler, vTextureCoord);
    vec4 red = texture2D(uSampler, clamp(vTextureCoord + shift, inputClamp.xy, inputClamp.zw));
    vec4 blue = texture2D(uSampler, clamp(vTextureCoord - shift, inputClamp.xy, inputClamp.zw));
    vec4 color = vec4(red.r, base.g, blue.b, max(base.a, max(red.a, blue.a)));

    vec2 screen = vTextureCoord * inputSize.xy + outputFrame.xy;
    float scan = 1.0 - 0.3 * (0.5 + 0.5 * cos(6.2831853 * screen.y / 3.0));
    float v = vTextureCoord.y * inputSize.y / outputFrame.w;
    float roll = 1.0 + 0.2 * (1.0 - smoothstep(0.0, 0.08, abs(v - fract(time * 0.25))));
    float flicker = 0.97 + 0.03 * sin(time * 47.0);
    float grain = (hash(floor(screen) + fract(time) * 91.0) - 0.5) * 0.08;

    color.rgb = clamp(color.rgb * scan * roll * flicker + grain * color.a, vec3(0.0), vec3(color.a));
    gl_FragColor = color;
}`;

function routedPath(token, waypoints)
{
    const landings = token._laRoutedLandings;
    const bends = token._laRouteBends;

    try
    {
        return _transformFoundPath(token, waypoints);
    }
    finally
    {
        token._laRoutedLandings = landings;
        token._laRouteBends = bends;
    }
}

function measuredPath(token, positions)
{
    const doc = token.document;
    const { width, height, shape } = doc._source;
    const action = doc.movementAction;
    const waypoints = positions.map(position => ({ x: position.x, y: position.y, elevation: position.elevation, width, height, shape, action, snapped: true, explicit: true, checkpoint: true }));

    try
    {
        const path = doc.getCompleteMovementPath(token.createTerrainMovementPath(routedPath(token, waypoints), { preview: true }));
        const history = doc.movementHistory ?? [];
        const measured = token.measureMovementPath([...history, ...path], { preview: true });
        return path.map((waypoint, index) => ({ center: token.getCenterPoint(waypoint), cost: Number(measured.waypoints[history.length + index]?.cost ?? 0) }));
    }
    catch (error)
    {
        console.warn('lancer-automations | ghost path measure failed', error);
        return positions.map(position => ({ center: token.getCenterPoint(position), cost: null }));
    }
}

function bandStyle(ranges, cost)
{
    if (cost === null || !ranges.length)
        return { color: 0xffffff, alpha: 0.85 };

    const range = ranges.find(entry => cost <= entry.max + 1e-9);
    return range ? { color: Number(range.color), alpha: 0.9 } : { color: 0x000000, alpha: 0.6 };
}

function drawPath(gfx, steps, ranges, dots)
{
    gfx.clear();
    if (steps.length < 2)
        return null;

    const points = steps.map(step => step.center);
    const end = points.at(-1);
    const before = points.at(-2);
    const angle = Math.atan2(end.y - before.y, end.x - before.x);
    const inset = canvas.grid.size * ARROW_INSET;
    const head = canvas.grid.size * ARROW_HEAD;
    const withHead = Math.hypot(end.x - before.x, end.y - before.y) > inset + head;
    const tip = withHead ? { x: end.x - Math.cos(angle) * inset, y: end.y - Math.sin(angle) * inset } : end;
    const lineEnd = withHead ? { x: tip.x - Math.cos(angle) * head * 0.8, y: tip.y - Math.sin(angle) * head * 0.8 } : end;
    const line = [...points.slice(0, -1), lineEnd];
    const last = bandStyle(ranges, steps.at(-1).cost);

    gfx.lineStyle(gridLineWidth(5), 0x000000, 0.45);
    gfx.moveTo(line[0].x, line[0].y);
    for (const point of line.slice(1))
        gfx.lineTo(point.x, point.y);

    for (let index = 1; index < line.length; index++)
    {
        const style = bandStyle(ranges, steps[index].cost);
        gfx.lineStyle(gridLineWidth(2), style.color, style.alpha);
        gfx.moveTo(line[index - 1].x, line[index - 1].y);
        gfx.lineTo(line[index].x, line[index].y);
    }

    if (withHead)
    {
        const wing = side => [tip.x - head * Math.cos(angle + side * 0.45), tip.y - head * Math.sin(angle + side * 0.45)];
        gfx.lineStyle(gridLineWidth(1.5), 0x000000, 0.45);
        gfx.beginFill(last.color, last.alpha);
        gfx.drawPolygon([tip.x, tip.y, ...wing(-1), ...wing(1)]);
        gfx.endFill();
    }

    for (const dot of dots)
    {
        gfx.lineStyle(gridLineWidth(1.5), 0x000000, 0.8);
        gfx.beginFill(0xffffff, 1);
        gfx.drawCircle(dot.x, dot.y, canvas.grid.size * WAYPOINT_DOT);
        gfx.endFill();
    }

    return { at: { x: (before.x + lineEnd.x) / 2, y: (before.y + lineEnd.y) / 2 }, style: last };
}

function createGhostStore({ onChange = () =>
{}, isKnown = () => true } = {})
{
    const ghosts = new Map();
    const container = new PIXI.Container();
    container.eventMode = 'none';
    addGraphicsBelowTokens(container);

    const upper = new PIXI.Container();
    upper.eventMode = 'none';
    upper.interactiveChildren = false;
    canvas.tokens.addChildAt(upper, 0);

    const crt = new PIXI.Filter(undefined, CRT_FRAGMENT, { time: 0 });
    crt.padding = 2;

    const tick = () =>
    {
        const now = performance.now();
        crt.uniforms.time = now / 1000;

        if (!container.visible)
            return;

        for (const ghost of ghosts.values())
        {
            ghost.mark.clear();
            ghost.mark.alpha = 0.65 + 0.35 * Math.sin(now / 280);
            paintDashedFootprint(ghost.mark, ghost.cells, RANGE_GLOW.mark);
        }
    };

    canvas.app.ticker.add(tick);

    const redrawPath = (ghost) =>
    {
        if (ghost.token.destroyed)
            return;

        const doc = ghost.token.document;
        const positions = [{ x: doc.x, y: doc.y, elevation: doc.elevation }, ...ghost.waypoints, { x: ghost.x, y: ghost.y, elevation: ghost.elevation }];
        const key = JSON.stringify([positions.map(position => [position.x, position.y, position.elevation]), doc.movementAction, doc.movementHistory?.length ?? 0, pathfindDragEnabled()]);

        if (key !== ghost.pathKey)
        {
            ghost.pathKey = key;
            ghost.pathSteps = measuredPath(ghost.token, positions);
        }

        const steps = ghost.pathSteps;
        const known = isKnown(ghost.token);
        const drawn = drawPath(ghost.arrow, steps, known ? getSpeedRanges(ghost.token) : [], ghost.waypoints.map(point => ghost.token.getCenterPoint(point)));
        const first = steps[0]?.cost;
        const total = steps.at(-1)?.cost;

        if (!known || !drawn || first === null || total === null || first === undefined || total === undefined)
        {
            ghost.cost.visible = false;
            return;
        }

        const units = canvas.scene?.grid?.units ?? '';
        ghost.cost.text = `${Math.round((total - first) * 100) / 100}${units ? ` ${units}` : ''}`;
        ghost.cost.tint = drawn.style.color === 0x000000 ? 0xffffff : drawn.style.color;
        ghost.cost.position.set(drawn.at.x, drawn.at.y);
        ghost.cost.visible = true;
    };

    const makeCostLabel = () =>
    {
        const label = makeText('', {
            fontFamily: CONFIG.canvasTextStyle?.fontFamily ?? 'Signika',
            fontSize: Math.max(14, canvas.grid.size * 0.24),
            fill: 0xffffff,
            stroke: 0x000000,
            strokeThickness: gridLineWidth(4),
            fontWeight: 'bold',
        });

        label.anchor.set(0.5);
        label.visible = false;
        return label;
    };

    const redrawArt = (ghost) =>
    {
        for (const child of ghost.art.removeChildren())
            child.destroy();
        ghost.carrier._laGhostArt = null;

        const mesh = ghost.token.mesh;
        if (!mesh || mesh.destroyed || !mesh.texture)
            return;

        const hole = new PIXI.Sprite(mesh.texture);
        hole.anchor.copyFrom(mesh.anchor);
        hole.alpha = PREVIEW_ALPHA;
        hole.blendMode = PIXI.BLEND_MODES.ERASE;

        const sprite = new PIXI.Sprite(mesh.texture);
        sprite.anchor.copyFrom(mesh.anchor);
        sprite.tint = mesh.tint;
        sprite.alpha = PREVIEW_ALPHA;
        sprite.filters = [crt];

        const placed = canvas.stage.worldTransform.clone().invert().append(mesh.worldTransform);
        placed.tx += ghost.carrier.center.x - ghost.token.center.x;
        placed.ty += ghost.carrier.center.y - ghost.token.center.y;
        const lift = artLift(ghost.token);

        if (lift)
        {
            const from = lift.elevationDelta(Number(ghost.token.document.elevation) || 0);
            const to = lift.elevationDelta(Number(ghost.elevation) || 0);
            placed.tx += to.x - from.x;
            placed.ty += to.y - from.y;
        }

        hole.transform.setFromMatrix(placed);
        sprite.transform.setFromMatrix(placed);
        ghost.art.addChild(hole, sprite);
        ghost.carrier._laGhostArt = sprite;
    };

    const redrawFrame = (ghost) =>
    {
        for (const child of [...ghost.frame.removeChildren(), ...ghost.top.removeChildren()])
            child.destroy({ children: true });

        ghost.frame.position.set(ghost.x, ghost.y);
        ghost.top.position.set(ghost.x, ghost.y);
        drawElevationLine(ghost);
        drawElevationBadge(ghost);

        ghost.cells = getOccupiedOffsets(ghost.carrier).map(offset => [offset.col, offset.row]);
    };

    const drawElevationBadge = (ghost) =>
    {
        const elevation = badgeElevation(Number(ghost.elevation));

        if (elevation === null || !_overlayHubs.has(ghost.token.id) || _getIsoState(ghost.token))
            return;

        const badge = buildElevationBadge(elevation);
        _placeElevationBadge(ghost.token, badge, null);
        ghost.top.addChild(badge);
    };

    const drawElevationLine = (ghost) =>
    {
        const lift = artLift(ghost.token);
        const elevation = Number(ghost.elevation) || 0;

        if (!lift || elevation <= 0)
            return;
        if (lift.id === ISO_PERSPECTIVE_ID && !getExternalSetting(ISO_PERSPECTIVE_ID, 'enableTokenVisuals', false))
            return;

        const { w, h } = ghost.token;
        const centerX = w ? w / 2 : h / 2;
        const centerY = h / 2;
        const delta = lift.elevationDelta(elevation);

        const shadow = new PIXI.Graphics();
        shadow.beginFill(0x000000, 0.3);
        shadow.drawCircle(0, 0, (canvas.grid.size / 2) * (h / canvas.grid.size));
        shadow.endFill();
        shadow.position.set(centerX, centerY);

        const line = new PIXI.Graphics();
        line.lineStyle(2, 0xff0000, 0.5);
        line.moveTo(centerX, centerY).lineTo(centerX + delta.x, centerY + delta.y);
        ghost.frame.addChild(shadow, line);
    };

    const moveCarrier = (ghost) =>
    {
        ghost.carrier.document.updateSource({ x: ghost.x, y: ghost.y, elevation: ghost.elevation });
        ghost.carrier.position.set(ghost.x, ghost.y);
    };

    const discard = (ghost) =>
    {
        disposeCarrier(ghost.carrier);
        destroyGraphics(ghost.arrow);
        destroyGraphics(ghost.mark);
        destroyGraphics(ghost.cost);
        ghost.art.destroy({ children: true });
        ghost.top.destroy({ children: true });
        ghost.frame.destroy({ children: true });
    };

    const redraw = (ghost) =>
    {
        redrawArt(ghost);
        redrawFrame(ghost);
        redrawPath(ghost);
    };

    const onRefresh = (token, flags) =>
    {
        const ghost = ghosts.get(token.id);
        if (!ghost || token.isPreview || token !== ghost.token)
            return;

        if (flags?.refreshPosition || flags?.refreshSize || flags?.refreshMesh || flags?.refreshTransform || flags?.refreshState || flags?.refreshBorder)
            redraw(ghost);
    };

    const onUpdate = (doc, changes) =>
    {
        const ghost = ghosts.get(doc.id);
        if (!ghost)
            return;

        if (!REBUILD_KEYS.some(key => key in changes))
        {
            redrawPath(ghost);
            return;
        }

        disposeCarrier(ghost.carrier);
        ghost.carrier = makeCarrier(ghost.token);
        moveCarrier(ghost);
        redraw(ghost);
        onChange();
    };

    const onDelete = (doc) =>
    {
        if (ghosts.has(doc.id))
            store.remove(doc.id);
    };

    const refreshHook = Hooks.on('refreshToken', onRefresh);
    const updateHook = Hooks.on('updateToken', onUpdate);
    const deleteHook = Hooks.on('deleteToken', onDelete);

    const store = {
        place(token, x, y, elevation, steps = 0, waypoints = undefined)
        {
            let ghost = ghosts.get(token.id);

            if (!ghost)
            {
                ghost = { token, carrier: makeCarrier(token), art: new PIXI.Container(), top: new PIXI.Container(), frame: new PIXI.Container(), mark: new PIXI.Graphics(), arrow: new PIXI.Graphics(), cost: makeCostLabel(), cells: [], waypoints: [] };
                ghost.arrow.filters = [crt];
                ghost.cost.filters = [crt];
                container.addChild(ghost.frame, ghost.mark, ghost.arrow, ghost.cost);
                upper.addChild(ghost.art, ghost.top);
                ghosts.set(token.id, ghost);
            }

            ghost.x = x;
            ghost.y = y;
            ghost.elevation = elevation;
            ghost.steps = steps;
            if (waypoints)
                ghost.waypoints = waypoints.map(point => ({ ...point }));
            moveCarrier(ghost);
            redraw(ghost);
            onChange();
        },
        setWaypoints(tokenId, waypoints)
        {
            const ghost = ghosts.get(tokenId);
            if (!ghost)
                return;

            ghost.waypoints = waypoints.map(point => ({ ...point }));
            redrawPath(ghost);
        },
        waypointAt(worldX, worldY)
        {
            const reach = canvas.grid.size * WAYPOINT_HIT;

            for (const [tokenId, ghost] of ghosts)
            {
                const index = ghost.waypoints.findIndex((point) =>
                {
                    const center = ghost.token.getCenterPoint(point);
                    return Math.hypot(center.x - worldX, center.y - worldY) <= reach;
                });

                if (index >= 0)
                    return { tokenId, index };
            }

            return null;
        },
        remove(tokenId)
        {
            const ghost = ghosts.get(tokenId);
            if (!ghost)
                return;

            ghosts.delete(tokenId);
            discard(ghost);
            onChange();
        },
        clear()
        {
            if (!ghosts.size)
                return;

            for (const ghost of ghosts.values())
                discard(ghost);
            ghosts.clear();
            onChange();
        },
        carrier(tokenId)
        {
            return ghosts.get(tokenId)?.carrier ?? null;
        },
        position(tokenId)
        {
            const ghost = ghosts.get(tokenId);
            return ghost ? { x: ghost.x, y: ghost.y, elevation: ghost.elevation, steps: ghost.steps, waypoints: ghost.waypoints.map(point => ({ ...point })) } : null;
        },
        at(worldX, worldY)
        {
            const cell = pixelToOffset(worldX, worldY);
            const point = canvas.stage.worldTransform.apply(new PIXI.Point(worldX, worldY));

            for (const [tokenId, ghost] of ghosts)
            {
                if (ghost.art.children.length && ghost.art.getBounds().contains(point.x, point.y))
                    return tokenId;
                if (getOccupiedOffsets(ghost.carrier).some(offset => offset.col === cell.col && offset.row === cell.row))
                    return tokenId;
            }

            return null;
        },
        get size()
        {
            return ghosts.size;
        },
        arts()
        {
            if (!container.visible)
                return [];

            return [...ghosts.values()]
                .filter(ghost => ghost.carrier._laGhostArt && !ghost.carrier._laGhostArt.destroyed)
                .map(ghost => ({ mesh: ghost.carrier._laGhostArt, center: ghost.carrier.center }));
        },
        setVisible(visible)
        {
            container.visible = visible;
            upper.visible = visible;
        },
        destroy()
        {
            Hooks.off('refreshToken', refreshHook);
            Hooks.off('updateToken', updateHook);
            Hooks.off('deleteToken', deleteHook);
            canvas.app.ticker.remove(tick);

            for (const ghost of ghosts.values())
                disposeCarrier(ghost.carrier);
            ghosts.clear();

            for (const layer of [container, upper])
            {
                if (!layer.destroyed)
                    layer.destroy({ children: true });
            }
        },
    };

    return store;
}

export { createGhostStore };
