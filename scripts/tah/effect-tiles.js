import { statusIconEntries, statusBadge, durationBadge } from '../bonuses/flagged-effects.js';
import { renderLATemplateSync } from '../tools/template-utils.js';

export function effectTileEntries(actor)
{
    return statusIconEntries(actor);
}

export function effectTilesHtml(entries, { names = false, titles = true } = {})
{
    const items = entries.map(entry =>
    {
        const effect = entry.effect;
        const duration = durationBadge(effect);
        const count = statusBadge(entry);

        const badges = [
            duration ? { position: names ? '' : 'la-tl', color: duration.color, text: String(duration.text) } : null,
            count ? { position: names ? '' : 'la-br', color: count.color, text: String(count.count) } : null,
            count && count.uses !== null ? { position: names ? '' : 'la-tr', color: count.usesColor, text: String(count.uses) } : null,
        ].filter(Boolean);

        return { img: effect.img, name: effect.name, badges };
    });

    return renderLATemplateSync('tah/effect-tiles.html', { names, titles, items });
}
