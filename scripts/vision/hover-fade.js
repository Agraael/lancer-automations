import { MODULE_ID } from '../tools/constants.js';

const WARMUP_MS = 32;
const MAX_ART_PIXELS = 2048 * 2048;
export let hoverFadeWarmup = null;

// The stage is still hidden here. A first read during hover would wait for all queued scene draws.
function warmHoverTextures(layer)
{
    if (!canvas.loading || canvas.stage.visible)
        return;

    const start = performance.now();
    const maps = new Set();
    let firstMs = null;
    let limited = false;
    let failed = 0;

    for (const token of layer.placeables)
    {
        const doc = token.document;
        if (doc.hidden && !game.user.isGM)
            continue;
        if (doc.elevation <= canvas.primary.hoverFadeElevation || !(doc.texture.alphaThreshold > 0) || doc.texture.alphaThreshold > 1)
            continue;

        const texture = token.mesh?.texture;
        if (!texture?.valid || token.mesh.isVideo || texture.width * texture.height * texture.resolution ** 2 > MAX_ART_PIXELS)
            continue;

        // A synchronous read cannot be interrupted. Stop starting new ones after the budget.
        if (performance.now() - start >= WARMUP_MS)
        {
            limited = true;
            break;
        }

        try
        {
            // Match PrimarySpriteMesh's quarter-resolution cache key, including atlas frames.
            const before = performance.now();
            const data = foundry.canvas.TextureLoader.getTextureAlphaData(texture, 0.25);
            firstMs ??= +(performance.now() - before).toFixed(1);
            if (data)
                maps.add(data);
        }
        catch
        {
            // Leave unavailable artwork to Foundry's normal on-demand path.
            failed++;
        }
    }

    hoverFadeWarmup = { maps: maps.size, firstMs, ms: +(performance.now() - start).toFixed(1), limited, failed };
}

export function initHoverFade()
{
    Hooks.once('setup', () =>
    {
        if (game.release.generation !== 13 || typeof libWrapper === 'undefined')
            return;

        Hooks.on('drawTokenLayer', warmHoverTextures);

        // v13 passes this exact point to the primary meshes during its synchronous hover scan.
        let hoverPoint = null;

        libWrapper.register(MODULE_ID, 'foundry.canvas.groups.PrimaryCanvasGroup.prototype._onMouseMove', function (wrapped, point, ...args)
        {
            const previous = hoverPoint;
            hoverPoint = point;

            try
            {
                return wrapped.call(this, point, ...args);
            }
            finally
            {
                hoverPoint = previous;
            }
        }, 'WRAPPER');

        libWrapper.register(MODULE_ID, 'foundry.canvas.primary.PrimarySpriteMesh.prototype.containsCanvasPoint', function (wrapped, point, ...args)
        {
            if (hoverPoint && point === hoverPoint && !args.length && this.parent === canvas.primary)
            {
                // Hits are sorted highest first. Fading stops at this elevation.
                if (this.elevation <= canvas.primary.hoverFadeElevation)
                    return false;

                // Foundry also removes the hovered placeable itself, even above the fade elevation.
                const layer = canvas.activeLayer;
                const hovered = layer instanceof foundry.canvas.layers.PlaceablesLayer ? layer.hover : null;
                const { Token, Tile } = foundry.canvas.placeables;

                if ((hovered instanceof Token || hovered instanceof Tile) && hovered.mesh === this)
                    return false;
            }

            return wrapped.call(this, point, ...args);
        }, 'MIXED');
    });
}
