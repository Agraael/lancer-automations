import { getTokensInRange, getEngagedTokens } from './overwatch.js';
import { getOccupiedOffsets } from './grid-helpers.js';
import { hasLineOfSight } from '../vision/losEngine.js';
import { getGateImmunityBonuses, consumeImmunityUse } from '../bonuses/genericBonuses.js';
import { startPickCard } from '../interactive/pick-card.js';
import { getLAFlag } from '../tools/flag-utils.js';
import { thtApi } from '../movement/movement-utils.js';
import { getSettingEnabled } from '../setup/settings-register.js';
import { localize, localizeFormat, escapeHtml } from '../tools/string-utils.js';
import { hoverSightlines, clearHoverSightlines } from '../vision/sightlines.js';

const ICONS = {
    hidden: 'systems/lancer/assets/icons/white/status_hidden.svg',
    engaged: 'systems/lancer/assets/icons/white/status_engaged.svg',
    sensor: 'systems/lancer/assets/icons/white/sensor.svg',
    invisible: 'systems/lancer/assets/icons/white/status_invisible.svg',
    softCover: 'systems/lancer/assets/icons/white/cover_soft.svg',
};

const NAMES_SHOWN = 3;

const isCharacter = token => token.actor.type !== 'deployable' || token.actor.system?.type === 'Drone';

export function hostileObservers(token)
{
    if (!token?.actor)
        return [];
    return getTokensInRange(token, { range: Infinity, disposition: 'hostile', filter: isCharacter });
}

function templateZone(effect)
{
    const templateId = effect.flags?.templatemacro?.sourceTemplate ?? getLAFlag(effect, 'sandblastTemplateId');
    const template = templateId ? canvas.scene?.templates?.get(templateId) : null;
    const occupied = template ? game.modules.get('templatemacro')?.api?.getTemplateOccupiedOffsets?.(template) : null;
    return occupied ? cell => occupied.has(`${cell.row},${cell.col}`) : null;
}

function auraZone(effect, elevation)
{
    const source = effect.flags?.['grid-aware-auras']?.source;
    const api = game.modules.get('grid-aware-auras')?.active ? game.modules.get('grid-aware-auras')?.api : null;

    if (!source || !api?.getAurasContainingPoint)
        return null;
    return cell => api.getAurasContainingPoint(cell.x, cell.y, { elevation })
        .some(({ parent, aura }) => parent?.document?.uuid === source.parentUuid && aura?.id === source.auraId);
}

function terrainZone(effect, elevation)
{
    const source = effect.flags?.['terrain-height-tools']?.source;
    const tht = thtApi();

    if (!source || !tht?.getShapesAtPoint)
        return null;

    const holds = shape => shape.terrainTypeId === source.terrainTypeId
        && (!shape.terrainType?.usesHeight || (elevation >= shape.bottom && elevation <= shape.top));

    return cell => tht.getShapesAtPoint(cell.x, cell.y).some(holds);
}

function insideCoverZone(token)
{
    const elevation = token.document?.elevation ?? 0;
    const cells = getOccupiedOffsets(token).map(cell => ({ ...cell, ...canvas.grid.getCenterPoint({ i: cell.row, j: cell.col }) }));

    if (!cells.length)
        return false;

    return (token.actor?.effects ?? []).some(effect =>
    {
        if (effect.disabled || !effect.statuses?.has('cover_soft'))
            return false;

        const covers = templateZone(effect) ?? auraZone(effect, elevation) ?? terrainZone(effect, elevation);
        return !!covers && cells.every(covers);
    });
}

const exemptRules = bonus => bonus.ignore ?? ['sight', 'engaged'];

const hideExemptionBonuses = token => getGateImmunityBonuses(token.actor, 'hide_rules', { ownerToken: token });

function hideExemptions(token)
{
    return new Set(hideExemptionBonuses(token).flatMap(exemptRules));
}

export function seenByHostiles(token)
{
    if (!token?.actor || !isCharacter(token) || !getSettingEnabled('lancerLos'))
        return [];
    if (token.actor.statuses?.has('invisible') || hideExemptions(token).has('sight') || insideCoverZone(token))
        return [];
    return hostileObservers(token).filter(hostile => hasLineOfSight(hostile, token));
}

export function hideCheck(token)
{
    const statuses = token?.actor?.statuses;
    const exemptions = hideExemptionBonuses(token);
    const exempt = new Set(exemptions.flatMap(exemptRules));
    const isEngaged = !!statuses?.has('engaged');
    const engaged = !exempt.has('engaged') && isEngaged;
    const losChecked = getSettingEnabled('lancerLos');
    const seenBy = losChecked ? hostileObservers(token).filter(hostile => hasLineOfSight(hostile, token)) : [];
    const invisible = !!statuses?.has('invisible');
    const inZone = insideCoverZone(token);
    const coveredAnyway = !losChecked || seenBy.length === 0 || invisible || inZone;
    const covered = exempt.has('sight') || coveredAnyway;
    const needed = new Set([...(isEngaged ? ['engaged'] : []), ...(coveredAnyway ? [] : ['sight'])]);

    return {
        engaged,
        engagedWith: engaged ? getEngagedTokens(token) : [],
        losChecked,
        seenBy,
        invisible,
        inZone,
        canHide: !engaged && covered,
        exemptionsUsed: exemptions.filter(bonus => exemptRules(bonus).some(rule => needed.has(rule))),
    };
}

function nameList(tokens)
{
    const shown = tokens.filter(token => token.visible);
    const names = shown.slice(0, NAMES_SHOWN).map(token => escapeHtml(token.name));

    if (shown.length > NAMES_SHOWN)
        names.push(localizeFormat('LA.hide.more', { count: shown.length - NAMES_SHOWN }));
    return names.length ? new Intl.ListFormat(game.i18n.lang, { type: 'conjunction' }).format(names) : '';
}

function seenText(seenBy)
{
    const names = nameList(seenBy);
    if (!names)
        return localize('LA.hide.seenByUnknown');
    return localizeFormat(seenBy.filter(token => token.visible).length === 1 ? 'LA.hide.seenByOne' : 'LA.hide.seenByMany', { names });
}

function hideRows(check)
{
    const yes = { text: localize('LA.hide.yes'), tone: 'steel' };
    const no = text => ({ text, tone: 'bad' });
    const unchecked = { sub: localize('LA.hide.unchecked'), tags: [{ text: localize('LA.hide.yourCall'), tone: 'warn' }] };
    const engagedNames = nameList(check.engagedWith);

    let sight = unchecked;
    if (check.losChecked)
        sight = check.seenBy.length ? { sub: seenText(check.seenBy), tags: [no(localize('LA.hide.seen'))] } : { sub: localize('LA.hide.unseen'), tags: [yes] };

    return [
        {
            section: localize('LA.hide.must'),
            icon: ICONS.engaged,
            name: localize('LA.hide.notEngaged'),
            sub: check.engaged && engagedNames ? localizeFormat('LA.hide.adjacentTo', { names: engagedNames }) : '',
            tags: [check.engaged ? no(localize('LA.hide.engaged')) : yes],
        },
        { section: localize('LA.hide.anyOf'), icon: ICONS.sensor, name: localize('LA.hide.outOfSight'), sight: true, ...sight },
        { icon: ICONS.invisible, name: localize('LA.hide.invisible'), tags: [check.invisible ? yes : no(localize('LA.hide.no'))] },
        { icon: ICONS.softCover, name: localize('LA.hide.softCover'), ...(check.inZone ? { sub: localize('LA.hide.inZone'), tags: [yes] } : unchecked) },
    ];
}

export function hideCardOptions(token, check)
{
    return {
        title: localize('LA.hide.title'),
        icon: ICONS.hidden,
        origin: token?.name ?? '',
        originToken: token,
        description: localize(check.canHide ? 'LA.hide.descriptionOk' : 'LA.hide.description'),
        foot: check.canHide ? '' : localize('LA.hide.foot'),
        confirmText: localize(check.canHide ? 'LA.hide.hide' : 'LA.hide.anyway'),
        confirmIcon: 'fas fa-eye-slash',
        helpTour: { id: 'cards-tour', step: 'hide-card' },
        getRows: () => hideRows(check),
        onConfirm: card => card.finish(true),
        onHover: (row, _card, entering) =>
        {
            if (!row.sight)
                return;
            if (entering)
                hoverSightlines(token, hostileObservers(token).filter(hostile => hostile.visible), { single: true, share: false });
            else
                clearHoverSightlines({ share: false });
        },
    };
}

export async function showHideCard(token, check)
{
    const result = await startPickCard({ ...hideCardOptions(token, check), onPick: () => null });
    clearHoverSightlines({ share: false });

    if (result === true && check.exemptionsUsed?.length)
    {
        const bonuses = check.exemptionsUsed.map(bonus => ({ ...bonus, context: { ...bonus.context, ownerTokenId: token.id } }));
        await consumeImmunityUse(token.actor, 'hide_rules', null, { bonuses });
    }

    return result === true;
}
