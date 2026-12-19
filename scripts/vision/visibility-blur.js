import { MODULE_ID } from '../tools/constants.js';
import { getModuleSetting } from '../tools/settings-utils.js';

const SETTING = 'visibilityBlur';
let restore = null;

function reducedBlur()
{
    const { blurPassClass: Pass, kernels, passes, strength } = canvas.blur;
    const horizontal = new Pass(true, strength, 1, PIXI.Filter.defaultResolution, kernels);
    const vertical = new Pass(false, strength, 1, PIXI.Filter.defaultResolution, kernels);
    horizontal.state.blend = vertical.state.blend = false;

    return (manager, input, radius) =>
    {
        // Foundry divides the sample spacing by the pass count. Approximate the combined spread.
        horizontal.strength = vertical.strength = radius / Math.sqrt(passes);
        const temporary = manager.getFilterTexture();

        try
        {
            horizontal.apply(manager, input, temporary, PIXI.CLEAR_MODES.NONE);
            vertical.apply(manager, temporary, input, PIXI.CLEAR_MODES.NONE);
        }
        finally
        {
            manager.returnFilterTexture(temporary);
        }
    };
}

// Panning redraws this cached mask separately from the final visibility pass.
function applyMaskBlur(mode)
{
    const mask = canvas.masks?.vision;
    const blur = mask?.blurFilter;

    if (!blur?.enabled || blur.constructor !== foundry.canvas.rendering.filters.AlphaBlurFilter || !mask.filters?.includes(blur))
        return null;

    const quality = blur.quality;

    if (mode === 'performance')
        blur.enabled = false;
    else if (quality > 1)
        blur.quality = 1;
    else
        return null;
    mask.renderDirty = true;

    return () =>
    {
        if (mask.blurFilter !== blur)
            return;
        if (mode === 'performance')
            blur.enabled = true;
        else if (blur.quality === 1)
            blur.quality = quality;
        mask.renderDirty = true;
    };
}

// Only replace the stock v13 visibility pass on this canvas. Keep lights and other blur filters intact.
export function applyVisibilityBlur(mode)
{
    const filter = canvas.visibility?.filter;
    const { VisibilityFilter, AbstractBaseMaskFilter } = foundry.canvas.rendering.filters;

    if (game.release.generation !== 13 || !canvas.blur?.enabled || !filter || filter.constructor !== VisibilityFilter || Object.hasOwn(filter, 'apply'))
        return null;
    if (mode !== 'optimized' && mode !== 'performance')
        return null;
    if (mode === 'optimized' && (canvas.blur.passes <= 1 || !Number.isFinite(filter.blur)))
        return null;

    const blur = mode === 'optimized' ? reducedBlur() : null;

    function apply(manager, input, output, clear)
    {
        this.calculateMatrix(manager);
        blur?.(manager, input, this.blur);
        AbstractBaseMaskFilter.prototype.apply.call(this, manager, input, output, clear);
    }

    const resetMask = applyMaskBlur(mode);
    filter.apply = apply;

    return () =>
    {
        resetMask?.();
        if (filter.apply === apply)
            delete filter.apply;
    };
}

function resetBlur()
{
    restore?.();
    restore = null;
}

function updateBlur(mode)
{
    resetBlur();
    if (mode !== 'default')
        restore = applyVisibilityBlur(mode);
}

export function initVisibilityBlur()
{
    game.settings.register(MODULE_ID, SETTING, {
        name: 'LA.settings.visibilityBlur.name',
        hint: 'LA.settings.visibilityBlur.hint',
        scope: 'client',
        config: false,
        type: String,
        default: 'default',
        choices: {
            default: 'LA.settings.visibilityBlur.choices.default',
            optimized: 'LA.settings.visibilityBlur.choices.optimized',
            performance: 'LA.settings.visibilityBlur.choices.performance'
        },
        onChange: updateBlur
    });

    Hooks.on('canvasReady', () => updateBlur(getModuleSetting(SETTING)));
    Hooks.on('canvasTearDown', resetBlur);
}
