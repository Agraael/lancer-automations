/**
 * Localize a label, leaving anything that is not a non-empty string alone.
 * Foundry returns an unknown key unchanged, so plain English passes through.
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function localize(value)
{
    if (typeof value !== 'string' || !value)
        return value;
    return /** @type {T} */ (game.i18n?.localize(value) ?? value);
}

/**
 * Localize a key that carries {placeholders}.
 * @param {string} key
 * @param {Record<string, any>} data
 * @returns {string}
 */
export function localizeFormat(key, data)
{
    return game.i18n?.format(key, data) ?? key;
}

// Escape a string for safe HTML interpolation (covers & < > " ').
export function escapeHtml(value)
{
    return String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

export function signedNumber(value)
{
    const amount = Number(value) || 0;
    return amount >= 0 ? `+${amount}` : `${amount}`;
}

const ROMAN_DIGITS = [['M', 1000], ['CM', 900], ['D', 500], ['CD', 400], ['C', 100], ['XC', 90], ['L', 50], ['XL', 40], ['X', 10], ['IX', 9], ['V', 5], ['IV', 4], ['I', 1]];

export function romanNumeral(value)
{
    let rest = Math.max(1, Math.floor(Number(value) || 1));
    let out = '';

    for (const [symbol, amount] of ROMAN_DIGITS)
    {
        while (rest >= amount)
        {
            out += symbol;
            rest -= amount;
        }
    }

    return out;
}
