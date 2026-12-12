/* global game, canvas, Hooks, libWrapper, PIXI, CONFIG, requestAnimationFrame */

import { MODULE_ID } from '../tools/constants.js';
import { getModuleSetting, getExternalSetting } from '../tools/settings-utils.js';
import { LA_SEQUENCE_MODULE, LWFX_SEQUENCE_MODULE } from '../fx/sequence.js';

export const ISO_PERSPECTIVE_ID = 'isometric-perspective';
export const GRAPE_ISO_ID = 'grape_juice-isometrics';

export const ISO_SETTINGS = {
    statBar: 'iso.statBar',
    tacticalDistance: 'iso.tacticalDistance',
    elevationAnimation: 'iso.elevationAnimation',
    restoreAnchor: 'iso.restoreAnchor',
    scrollingText: 'iso.scrollingText',
    targetReticle: 'iso.targetReticle',
    clickZone: 'iso.clickZone',
    selectionMarquee: 'iso.selectionMarquee',
    moduleLabels: 'iso.moduleLabels',
    effectAspect: 'iso.effectAspect',
    tokenFx: 'iso.tokenFx',
    rangeReach: 'iso.rangeReach',
    rangeDetail: 'iso.rangeDetail',
    areaShape: 'iso.areaShape',
    areaDetail: 'iso.areaDetail',
    sightlineHeight: 'iso.sightlineHeight',
    debugSelectionOverlay: 'iso.debugSelectionOverlay',
};

const DEFS = [
    {
        key: ISO_SETTINGS.statBar,
        name: 'LA.settings.iso.statBar.name',
        hint: 'LA.settings.iso.statBar.hint',
    },
    {
        key: ISO_SETTINGS.tacticalDistance,
        name: 'LA.settings.iso.tacticalDistance.name',
        hint: 'LA.settings.iso.tacticalDistance.hint',
    },
    {
        key: ISO_SETTINGS.elevationAnimation,
        name: 'LA.settings.iso.elevationAnimation.name',
        hint: 'LA.settings.iso.elevationAnimation.hint',
    },
    {
        key: ISO_SETTINGS.restoreAnchor,
        name: 'LA.settings.iso.restoreAnchor.name',
        hint: 'LA.settings.iso.restoreAnchor.hint',
    },
    {
        key: ISO_SETTINGS.scrollingText,
        name: 'LA.settings.iso.scrollingText.name',
        hint: 'LA.settings.iso.scrollingText.hint',
    },
    {
        key: ISO_SETTINGS.targetReticle,
        name: 'LA.settings.iso.targetReticle.name',
        hint: 'LA.settings.iso.targetReticle.hint',
    },
    {
        key: ISO_SETTINGS.clickZone,
        name: 'LA.settings.iso.clickZone.name',
        hint: 'LA.settings.iso.clickZone.hint',
    },
    {
        key: ISO_SETTINGS.selectionMarquee,
        name: 'LA.settings.iso.selectionMarquee.name',
        hint: 'LA.settings.iso.selectionMarquee.hint',
    },
    {
        key: ISO_SETTINGS.moduleLabels,
        name: 'LA.settings.iso.moduleLabels.name',
        hint: 'LA.settings.iso.moduleLabels.hint',
    },
    {
        key: ISO_SETTINGS.effectAspect,
        name: 'LA.settings.iso.effectAspect.name',
        hint: 'LA.settings.iso.effectAspect.hint',
    },
    {
        key: ISO_SETTINGS.tokenFx,
        name: 'LA.settings.iso.tokenFx.name',
        hint: 'LA.settings.iso.tokenFx.hint',
        onChange: () => Hooks.callAll('lancer-automations.isoTokenFx'),
    },
    {
        key: ISO_SETTINGS.rangeReach,
        name: 'LA.settings.iso.rangeReach.name',
        hint: 'LA.settings.iso.rangeReach.hint',
        type: String,
        defaultValue: 'forcefield',
        choices: {
            off: 'LA.settings.iso.rangeReach.choices.off',
            forcefield: 'LA.settings.iso.rangeReach.choices.forcefield',
            forcefieldDome: 'LA.settings.iso.rangeReach.choices.forcefieldDome',
            forcefieldCylinder: 'LA.settings.iso.rangeReach.choices.forcefieldCylinder',
        },
    },
    {
        key: ISO_SETTINGS.rangeDetail,
        name: 'LA.settings.iso.rangeDetail.name',
        hint: 'LA.settings.iso.rangeDetail.hint',
        defaultValue: false,
    },
    {
        key: ISO_SETTINGS.areaShape,
        name: 'LA.settings.iso.areaShape.name',
        hint: 'LA.settings.iso.areaShape.hint',
        type: String,
        defaultValue: 'forcefield',
        choices: {
            off: 'LA.settings.iso.areaShape.choices.off',
            forcefield: 'LA.settings.iso.areaShape.choices.forcefield',
            forcefieldGrape: 'LA.settings.iso.areaShape.choices.forcefieldGrape',
            forcefieldCylinder: 'LA.settings.iso.areaShape.choices.forcefieldCylinder',
        },
    },
    {
        key: ISO_SETTINGS.areaDetail,
        name: 'LA.settings.iso.areaDetail.name',
        hint: 'LA.settings.iso.areaDetail.hint',
    },
    {
        key: ISO_SETTINGS.sightlineHeight,
        name: 'LA.settings.iso.sightlineHeight.name',
        hint: 'LA.settings.iso.sightlineHeight.hint',
    },
    {
        key: ISO_SETTINGS.debugSelectionOverlay,
        name: 'LA.settings.iso.debugSelectionOverlay.name',
        hint: 'LA.settings.iso.debugSelectionOverlay.hint',
        defaultValue: false,
        scope: 'client',
    },
];

export function registerIsoSettings()
{
    for (const def of DEFS)
    {
        game.settings.register(MODULE_ID, def.key, {
            name: def.name,
            hint: def.hint,
            scope: /** @type {'world' | 'client'} */ (def.scope ?? 'world'),
            config: false,
            type: def.type ?? Boolean,
            choices: def.choices,
            default: def.defaultValue ?? true,
            onChange: def.onChange ?? (def.key === ISO_SETTINGS.debugSelectionOverlay ? _refreshAllTokensIsoDebug : undefined),
        });
    }
}

Hooks.on('refreshToken', (token) => _refreshTokenIsoDebug(token));
Hooks.on('canvasReady', _refreshAllTokensIsoDebug);

export function isIsoPerspectiveActive()
{
    const mod = game.modules.get(ISO_PERSPECTIVE_ID);
    if (!mod?.active)
        return false;
    return !!getExternalSetting(ISO_PERSPECTIVE_ID, 'worldIsometricFlag', false);
}

export function isGrapeIsoActive()
{
    return !!game.modules.get(GRAPE_ISO_ID)?.active;
}

export function isAnyIsoModuleActive()
{
    return isIsoPerspectiveActive() || isGrapeIsoActive();
}

// Iso counter-transform state for a token, or null if not applicable.
export function getIsoStateForToken(token, featureKey = null)
{
    if (featureKey && !getModuleSetting(featureKey))
        return null;

    const provider = getIsoProvider(token?.scene);
    if (!provider || provider.isTokenDisabled(token))
        return null;
    return {
        reverseRotation: provider.reverseRotation,
        reverseSkewX: provider.reverseSkewX,
        reverseSkewY: provider.reverseSkewY,
        counterScale: provider.counterScale,
    };
}

let _uprightFxFrame = -1;
let _uprightFxScene = null;
let _uprightFxProvider = null;

export function isTokenFxUpright(token)
{
    const scene = token?.scene;
    const frame = canvas.app?.ticker?.lastTime ?? 0;

    if (frame !== _uprightFxFrame || scene !== _uprightFxScene)
    {
        _uprightFxFrame = frame;
        _uprightFxScene = scene;
        _uprightFxProvider = scene && getModuleSetting(ISO_SETTINGS.tokenFx) ? getIsoProvider(scene) : null;
    }

    return !!_uprightFxProvider && !_uprightFxProvider.isTokenDisabled(token);
}

// Active iso provider for the scene, or null.
export function getIsoProvider(scene)
{
    const activeScene = scene ?? canvas.scene;
    if (!activeScene)
        return null;

    if (isIsoPerspectiveActive())
    {
        if (activeScene.getFlag(ISO_PERSPECTIVE_ID, 'isometricEnabled'))
            return ISO_PERSPECTIVE_PROVIDER;
    }

    if (isGrapeIsoActive())
    {
        if (activeScene.getFlag(GRAPE_ISO_ID, 'is_isometric'))
            return GRAPE_PROVIDER;
    }

    return null;
}

export function isoArtLifted(provider)
{
    return provider.id === ISO_PERSPECTIVE_ID
        ? getExternalSetting(ISO_PERSPECTIVE_ID, 'enableHeightAdjustment', false)
        : getExternalSetting(GRAPE_ISO_ID, 'token_elevation', true);
}

const COUNTER_SCALE = 0.76; // 1/sqrt(sqrt(3)), cancels True Iso aspect on both modules.

const ISO_PERSPECTIVE_PROVIDER = {
    id: ISO_PERSPECTIVE_ID,
    isTokenDisabled(token)
    {
        return !!token?.document?.getFlag(ISO_PERSPECTIVE_ID, 'isoTokenDisabled');
    },
    reverseRotation: Math.PI / 4,
    reverseSkewX: 0,
    reverseSkewY: 0,
    counterScale: COUNTER_SCALE,
    elevationDelta(elevation)
    {
        const scale = canvas.scene.grid.size / canvas.scene.grid.distance;
        const elevationOffset = elevation * scale;
        return { x: elevationOffset, y: -elevationOffset };
    },
};

const GRAPE_PROVIDER = {
    id: GRAPE_ISO_ID,
    isTokenDisabled(token)
    {
        return !!token?.document?.getFlag(GRAPE_ISO_ID, 'disable_isometric_token');
    },
    reverseRotation: Math.PI / 4,
    reverseSkewX: 0,
    reverseSkewY: 0,
    counterScale: COUNTER_SCALE,
    elevationDelta(elevation)
    {
        const multiplier = Number(getExternalSetting(GRAPE_ISO_ID, 'iso_elevation_multiplier', 1)) || 1;
        const lift = canvas.scene.grid.size * (elevation / canvas.scene.grid.distance) * multiplier;
        const ground = canvas.stage.toLocal(new PIXI.Point(0, 0));
        const raised = canvas.stage.toLocal(new PIXI.Point(0, lift));
        return { x: (ground.x - raised.x) * canvas.stage.scale.x, y: (ground.y - raised.y) * canvas.stage.scale.y };
    },
};

export function isIsoFeatureEnabled(featureKey)
{
    if (!isAnyIsoModuleActive())
        return false;
    return !!getModuleSetting(featureKey);
}

// Some features only make sense for iso-perspective (elevationAnimation, restoreAnchor).
export function isIsoPerspectiveFeatureEnabled(featureKey)
{
    if (!isIsoPerspectiveActive())
        return false;
    return !!getModuleSetting(featureKey);
}

// Skew/scale that cancels the iso stage so a label reads flat (set via obj.skew/scale, rotation 0).
// Decomposed by hand because setFromMatrix collapses skewX+skewY≈0 to a rotation and loses the shear.
export function isoLabelTransform(scene, settingKey = null)
{
    if (settingKey)
    {
        try
        {
            if (!getModuleSetting(settingKey))
                return null;
        }
        catch
        {
            return null;
        }
    }

    if (!getIsoProvider(scene))
        return null;

    const stage = canvas.app?.stage;
    if (!stage)
        return null;

    const transform = new PIXI.Transform();
    transform.rotation = stage.rotation;
    transform.skew.set(stage.skew.x, stage.skew.y);
    transform.updateLocalTransform();
    const invertedMatrix = transform.localTransform.clone().invert();
    return {
        skewX: -Math.atan2(-invertedMatrix.c, invertedMatrix.d),
        skewY: Math.atan2(invertedMatrix.b, invertedMatrix.a),
        scaleX: Math.hypot(invertedMatrix.a, invertedMatrix.b),
        scaleY: Math.hypot(invertedMatrix.c, invertedMatrix.d),
    };
}

// Stage skew sticks around between scenes, so clear any leftover when the new scene isn't iso.
Hooks.on('canvasReady', () =>
{
    if (!isAnyIsoModuleActive())
        return;
    if (getIsoProvider(canvas.scene))
        return; // iso scene: leave the transform to the iso module

    const stage = canvas.app?.stage;
    if (!stage)
        return;
    if (stage.rotation !== 0)
        stage.rotation = 0;
    if (stage.skew?.x !== 0 || stage.skew?.y !== 0)
        stage.skew.set(0, 0);
});

// Turning iso off leaves stale iso transforms on tokens, tiles and the background. Redraw the scene.
Hooks.on('updateScene', (scene, changes) =>
{
    if (!isAnyIsoModuleActive() || scene.id !== canvas.scene?.id)
        return;

    const flags = changes.flags ?? {};
    if (!(ISO_PERSPECTIVE_ID in flags) && !(GRAPE_ISO_ID in flags))
        return;
    if (getIsoProvider(scene))
        return; // turned on instead, iso handles it
    requestAnimationFrame(() => canvas.draw());
});

Hooks.once('setup', () =>
{
    if (!game.modules.get(ISO_PERSPECTIVE_ID)?.active)
        return;

    let proto = CONFIG.Token.objectClass?.prototype;
    while (proto && !(proto.constructor?.name === 'DepthSortPlaceable' && Object.hasOwn(proto, 'applyRenderFlags')))
        proto = Object.getPrototypeOf(proto);
    if (!proto)
        return;

    const parent = Object.getPrototypeOf(proto);
    const onIsoScene = token => getIsoProvider(token.scene)?.id === ISO_PERSPECTIVE_ID;

    for (const name of ['applyRenderFlags', '_onAnimationUpdate'])
    {
        const sorted = Object.hasOwn(proto, name) ? proto[name] : null;
        if (typeof sorted !== 'function' || typeof parent[name] !== 'function')
            continue;

        proto[name] = function (...args)
        {
            return (onIsoScene(this) ? sorted : parent[name]).apply(this, args);
        };
    }
});

// Scrolling combat text (damage / status) over the sprite.

// #scrollingText is private, so find it by its config zIndex.
function _scrollTextContainer()
{
    const zIndex = CONFIG?.Canvas?.groups?.interface?.zIndexScrollingText ?? 1100;
    return (canvas.interface?.children ?? []).find(child => child instanceof PIXI.Container && child.zIndex === zIndex) ?? null;
}

// Only set while it holds the iso recipe. The text wrapper maps origins through it.
let _scrollContainer = null;

function _tokenAtPoint(point)
{
    const tokens = canvas.tokens?.placeables ?? [];

    for (const token of tokens)
    {
        const center = token.center;
        if (center && Math.abs(center.x - point.x) < 1 && Math.abs(center.y - point.y) < 1)
            return token;
    }

    return tokens.find(token => token.bounds?.contains?.(point.x, point.y)) ?? null;
}

// Give the container the stat-bar recipe so the text reads the same way as the bars.
Hooks.on('canvasReady', () =>
{
    const container = _scrollTextContainer();

    if (!container)
    {
        _scrollContainer = null; return;
    }

    const iso = isIsoFeatureEnabled(ISO_SETTINGS.scrollingText) ? getIsoProvider(canvas.scene) : null;

    if (iso)
    {
        container.position.set(0, 0);
        container.pivot.set(0, 0);
        container.rotation = iso.reverseRotation;
        container.skew.set(iso.reverseSkewX, iso.reverseSkewY);
        container.scale.set(iso.counterScale, 1 / iso.counterScale);
        _scrollContainer = container;
    }
    else
    {
        container.rotation = 0;
        container.skew.set(0, 0);
        container.scale.set(1, 1);
        _scrollContainer = null;
    }

    container.transform.updateLocalTransform();
});

function _marqueeActive()
{
    return isIsoFeatureEnabled(ISO_SETTINGS.selectionMarquee) && !!getIsoProvider(canvas.scene);
}

// The drawn screen rectangle as a world quad, so the marquee and selection match what's boxed.
function _isoSelectQuad()
{
    const interaction = canvas.mouseInteractionManager?.interactionData;
    if (!interaction?.origin || !interaction?.destination)
        return null;

    const worldTransform = canvas.stage.worldTransform;
    const screenOrigin = worldTransform.apply(new PIXI.Point(interaction.origin.x, interaction.origin.y));
    const screenDest = worldTransform.apply(new PIXI.Point(interaction.destination.x, interaction.destination.y));

    const screen = [
        new PIXI.Point(screenOrigin.x, screenOrigin.y), new PIXI.Point(screenDest.x, screenOrigin.y),
        new PIXI.Point(screenDest.x, screenDest.y), new PIXI.Point(screenOrigin.x, screenDest.y),
    ];

    return screen.map(screenPoint => worldTransform.applyInverse(screenPoint));
}

function _isoSelectPolygon(quad)
{
    return new PIXI.Polygon(quad.flatMap(vertex => [vertex.x, vertex.y]));
}

// In iso the sprite (and its click zone) sits away from the cell center, so box either point.
function _inSelectPoly(poly, placeable)
{
    const center = placeable.center;
    if (center && poly.contains(center.x, center.y))
        return true;

    const meshPos = placeable.mesh?.position;
    return !!(meshPos && poly.contains(meshPos.x, meshPos.y));
}

function _debugOverlayOn()
{
    try
    {
        return !!getModuleSetting(ISO_SETTINGS.debugSelectionOverlay);
    }
    catch
    {
        return false;
    }
}

// Shows both test points per token: click-zone rect (red), native bounds (yellow), center (cyan), mesh.position (magenta).
function _refreshTokenIsoDebug(token)
{
    if (!token?.mesh)
        return;

    const on = _debugOverlayOn();
    const existing = token._laIsoDebugGfx;

    if (!on)
    {
        if (existing && !existing.destroyed)
            existing.destroy({ children: true });
        token._laIsoDebugGfx = null;
        return;
    }

    const gfx = existing && !existing.destroyed
        ? existing
        : new PIXI.Graphics();

    if (!existing || existing.destroyed)
    {
        token._laIsoDebugGfx = gfx;
        canvas.tokens?.addChild(gfx);
    }

    gfx.clear();
    const halfW = (token.w ?? 0) / 2;
    const halfH = (token.h ?? 0) / 2;
    const meshPos = token.mesh.position;
    gfx.lineStyle(2, 0xFF3B3B, 0.9)
        .drawRect(meshPos.x - halfW, meshPos.y - halfH, halfW * 2, halfH * 2);

    if (token.shape)
    {
        try
        {
            const bounds = token.shape.getBounds?.() ?? token.bounds ?? null;

            if (bounds)
            {
                gfx.lineStyle(1, 0xFFEB3B, 0.5)
                    .drawRect(token.position.x + bounds.x, token.position.y + bounds.y, bounds.width, bounds.height);
            }
        }
        catch
        {
            // ignore bounds errors
        }
    }

    const center = token.center;
    if (center)
        gfx.beginFill(0x00E5FF, 1).drawCircle(center.x, center.y, 4).endFill();
    gfx.beginFill(0xFF00FF, 1).drawCircle(meshPos.x, meshPos.y, 4).endFill();
}

function _refreshAllTokensIsoDebug()
{
    for (const token of canvas.tokens?.placeables ?? [])
        _refreshTokenIsoDebug(token);
}

Hooks.once('ready', () =>
{
    if (!game.modules.get('lib-wrapper')?.active)
        return;
    libWrapper.register(MODULE_ID, 'foundry.canvas.groups.InterfaceCanvasGroup.prototype.createScrollingText',
        function (wrapped, origin, content, options)
        {
            const container = _scrollContainer;
            if (!container || container.destroyed || !origin)
                return wrapped.call(this, origin, content, options);

            const token = _tokenAtPoint(origin);
            const target = token?.mesh ? token.mesh.position : origin;
            // inverse-map through the recipe so it lands at `target` on screen, uprighted
            container.transform.updateLocalTransform();
            const local = container.localTransform.applyInverse(new PIXI.Point(target.x, target.y));
            return wrapped.call(this, local, content, options);
        }, 'WRAPPER');

    libWrapper.register(MODULE_ID, 'foundry.canvas.layers.ControlsLayer.prototype.drawSelect',
        function (wrapped, coords)
        {
            if (!_marqueeActive())
                return wrapped.call(this, coords);

            const quad = _isoSelectQuad();
            if (!quad)
                return wrapped.call(this, coords);
            this.select.clear()
                .lineStyle(3 * canvas.dimensions.uiScale, 0xFF9829, 0.9)
                .drawPolygon(quad.flatMap(p => [p.x, p.y]));
        }, 'MIXED');

    libWrapper.register(MODULE_ID, 'foundry.canvas.layers.PlaceablesLayer.prototype.selectObjects',
        function (wrapped, coords, opts = {})
        {
            if (!this.options.controllableObjects || !_marqueeActive())
                return wrapped.call(this, coords, opts);

            const quad = _isoSelectQuad();
            if (!quad)
                return wrapped.call(this, coords, opts);

            const poly = _isoSelectPolygon(quad);
            const releaseOthers = opts.releaseOthers ?? true;
            const oldSet = new Set(this.controlled);
            const newSet = new Set();

            for (const placeable of this.controllableObjects())
            {
                if (_inSelectPoly(poly, placeable))
                    newSet.add(placeable);
            }

            const toRelease = oldSet.difference(newSet);
            if (releaseOthers)
                toRelease.forEach(placeable => placeable.release());

            const toControl = newSet.difference(oldSet);
            toControl.forEach(placeable => placeable.control({ releaseOthers: false }));
            return (releaseOthers && toRelease.size > 0) || toControl.size > 0;
        }, 'MIXED');

    libWrapper.register(MODULE_ID, 'foundry.canvas.layers.TokenLayer.prototype.targetObjects',
        function (wrapped, coords, opts = {})
        {
            if (!_marqueeActive())
                return wrapped.call(this, coords, opts);

            const quad = _isoSelectQuad();
            if (!quad)
                return wrapped.call(this, coords, opts);

            const poly = _isoSelectPolygon(quad);
            const targets = [];

            for (const token of this.placeables)
            {
                if (!token.visible || !token.renderable || token.document.isSecret)
                    continue;
                if (_inSelectPoly(poly, token))
                    targets.push(token.id);
            }

            return this.setTargets(targets, { mode: (opts.releaseOthers ?? true) ? 'replace' : 'acquire' });
        }, 'MIXED');
});

// Sequencer's iso plugin skews stretchTo/overlay effects without checking the scene flag.
// CanvasEffect isn't exported, so patch its prototype off the first effect we see.
let _flatScenePatched = false;

function _effectOnFlatScene(effect)
{
    if (!isIsoFeatureEnabled(ISO_SETTINGS.effectAspect))
        return false;

    const scene = game.scenes.get(effect?.data?.sceneId) ?? canvas.scene;
    return !getIsoProvider(scene);
}

function _flattenIsoContainer(effect)
{
    const container = effect?.isometricContainer;
    if (!container || container.destroyed || !_effectOnFlatScene(effect))
        return;
    container.skew.set(0, 0);
    container.scale.set(1, 1);
    container.rotation = 0;
}

function _patchSequencerFlatScenes(effect)
{
    if (_flatScenePatched)
        return;

    let proto = Object.getPrototypeOf(effect);
    while (proto && !Object.hasOwn(proto, '_transformSprite'))
        proto = Object.getPrototypeOf(proto);
    if (!proto)
        return;
    _flatScenePatched = true;

    for (const name of ['_transformSprite', '_rotateTowards', '_transformAttachedNoStretchSprite'])
    {
        const original = proto[name];
        if (typeof original !== 'function')
            continue;

        proto[name] = function (...args)
        {
            const result = original.apply(this, args);

            if (result instanceof Promise)
            {
                return result.then((value) =>
                {
                    _flattenIsoContainer(this);
                    return value;
                });
            }

            _flattenIsoContainer(this);
            return result;
        };
    }
}

Hooks.on('createSequencerEffect', _patchSequencerFlatScenes);

const ASPECT_FX_MODULES = new Set([LA_SEQUENCE_MODULE, LWFX_SEQUENCE_MODULE]);

// Sequencer's iso plugin stands effects up (45deg on isometricContainer) but skips the aspect
// counter-scale, so billboarded FX render squashed. Overlay and beam effects use other paths.
Hooks.on('createSequencerEffect', (effect) =>
{
    if (!isIsoFeatureEnabled(ISO_SETTINGS.effectAspect))
        return;
    if (effect?.data?.screenSpace || effect?.data?.screenSpaceAboveUI)
        return;
    if (!ASPECT_FX_MODULES.has(effect?.data?.moduleName))
        return;

    const iso = getIsoProvider(canvas.scene);
    if (!iso)
        return;
    if (effect?.data?.isometric?.overlay || effect?.data?.rotateTowards || effect?.data?.stretchTo)
        return;

    let tries = 0;

    const apply = () =>
    {
        const container = effect?.isometricContainer;

        if (!container || container.destroyed)
        {
            if (tries++ < 120)
                requestAnimationFrame(apply);
            return;
        }

        container.scale.set(iso.counterScale, 1 / iso.counterScale);
    };

    apply();
});

const ATTACH_ALIGNS = {
    'top-left': { x: 0.5, y: 0.5 },
    top: { x: 0, y: 0.5 },
    'top-right': { x: -0.5, y: 0.5 },
    left: { x: 0.5, y: 0 },
    center: { x: 0, y: 0 },
    right: { x: -0.5, y: 0 },
    'bottom-left': { x: 0.5, y: -0.5 },
    bottom: { x: 0, y: -0.5 },
    'bottom-right': { x: -0.5, y: -0.5 },
};

let _artAttachPatched = false;

function _artAttachedMesh(effect)
{
    const data = effect?.data;
    if (!data?.attachTo?.active || !ASPECT_FX_MODULES.has(data.moduleName))
        return null;
    if (data.screenSpace || data.screenSpaceAboveUI || data.stretchTo || data.rotateTowards)
        return null;
    if (!isIsoFeatureEnabled(ISO_SETTINGS.effectAspect))
        return null;

    const scene = game.scenes.get(data.sceneId) ?? canvas.scene;
    if (!getIsoProvider(scene))
        return null;

    const mesh = effect.source?.mesh;
    if (!mesh || mesh.destroyed || !effect.sprite || effect.sprite.destroyed)
        return null;
    return mesh;
}

function _artAttachedPosition(effect, mesh)
{
    const art = mesh.getBounds(false);
    const sprite = effect.sprite.getBounds(false);
    const zoom = canvas.stage.scale.x || 1;
    const ratio = ATTACH_ALIGNS[effect.data.attachTo.align] ?? ATTACH_ALIGNS.center;
    const edge = effect.data.attachTo.edge;
    const edgeSign = edge === 'outer' ? 1 : (edge === 'inner' ? -1 : 0);
    const userOffset = effect._getOffset(effect.data.source, true);

    return canvas.stage.worldTransform.applyInverse({
        x: art.x + art.width / 2 - (ratio.x * (art.width + edgeSign * sprite.width) + userOffset.x * zoom),
        y: art.y + art.height / 2 - (ratio.y * (art.height + edgeSign * sprite.height) + userOffset.y * zoom),
    });
}

function _patchSequencerArtAttach(effect)
{
    if (_artAttachPatched)
        return;

    let proto = Object.getPrototypeOf(effect);
    while (proto && !Object.hasOwn(proto, '_resolveSourcePosition'))
        proto = Object.getPrototypeOf(proto);
    if (!proto)
        return;
    _artAttachPatched = true;

    const original = proto._resolveSourcePosition;

    proto._resolveSourcePosition = function (sourceData)
    {
        const mesh = _artAttachedMesh(this);
        return mesh ? _artAttachedPosition(this, mesh) : original.call(this, sourceData);
    };
}

Hooks.on('createSequencerEffect', _patchSequencerArtAttach);
