import { MODULE_ID } from '../tools/constants.js';

function centerSmallSquareTokens(wrapped, data = {})
{
    const snapped = wrapped(data);
    const grid = this.parent?.grid;

    if (!grid?.isSquare)
        return snapped;

    const width = Math.round((data.width ?? this.width) * 2) / 2;
    const height = Math.round((data.height ?? this.height) * 2) / 2;

    if (width >= 1 && height >= 1)
        return snapped;

    const dims = { width, height, shape: data.shape ?? this.shape };
    const offset = this._positionToGridOffset({ x: data.x ?? this.x, y: data.y ?? this.y, elevation: snapped.elevation, ...dims });
    const { x, y } = this._gridOffsetToPosition(offset, dims);
    return { ...snapped, x, y };
}

export function initSmallTokenCentering()
{
    if (typeof libWrapper === 'undefined')
        return;

    libWrapper.register(MODULE_ID, 'foundry.documents.TokenDocument.prototype.getSnappedPosition', centerSmallSquareTokens, 'WRAPPER');
}
