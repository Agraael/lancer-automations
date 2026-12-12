import { escapeHtml, localize } from '../tools/string-utils.js';
import { htmlToElement } from '../tools/dom-utils.js';
import { renderLATemplateSync } from '../tools/template-utils.js';
import { targetingPreview, aoeRanges, UNKNOWN_CHANCE } from '../activations/targeting-ui.js';
import { laLiveLine, liveLineHtml } from '../activations/roll-card-header.js';
import { fireStripPreview } from '../tools/fire-chain.js';
import { weaponTypeIcon } from '../tah/item-helpers.js';
import { getWeapons } from '../interactive/actor-items.js';
import { getMaxItemRanges_WithBonus } from '../tools/weapon-bonus-utils.js';
import { hitChanceColor } from '../interactive/canvas-helpers.js';
import { TG } from '../interactive/canvas-palette.js';
import { COLOR_CLEAR, COLOR_CLEAR_CORE, COLOR_BLOCKED } from '../vision/sightlines.js';
import { getModuleSetting } from '../tools/settings-utils.js';
import { FALLBACK_ART, artOf, cssColor, worldUnits, subjectToken, hexPoints } from './tour-samples.js';
import { vulnerableRowHtml, vulnerableBoxHtml, vulnerableTypeFor, vulnerableTypeChoicesFor, vulnerableDieLabel } from '../bonuses/vulnerable-consume.js';
import { variableRowHtml } from '../bonuses/variable-damage.js';
import { HEX_RADIUS, HEX_WIDTH, SCALE, lineWidth, hexDistance, point, dashedMark, haloShape, distanceLabel, unitSvg, terrainSvg, cellCorners, cursorSvg, boardElement } from './tour-board.js';
import { HIDDEN_FILL } from '../combat/hidden-targets.js';
import { hiddenChipHtml } from '../bonuses/roll-card-rows.js';

const HUD = 'svelte-13q4b2q';
const CHECK = 'svelte-14gn6zy';
const TOTAL = 'svelte-16bpf9g';
const ADJUST = 'svelte-1fyd22x';
const ZONE = 'svelte-imp4iy';
const DAMAGE_HUD = 'svelte-1nxk1l1';
const DAMAGE_CARD = 'svelte-5uy3s3';
const DAMAGE_INPUT = 'svelte-1u0z4l8';
const HIT_RADIO = 'svelte-x2k5tj';
const DAMAGE_TYPES = ['Kinetic', 'Energy', 'Explosive', 'Heat', 'Burn', 'Variable'];
const GRIT = 2;
const RANGE_TYPES = ['Range', 'Threat', 'Thrown'];
const SAMPLE_AREA = [{ type: 'Cone', val: 3 }];
const SAMPLE_RANGED_LINE = { ranges: [{ type: 'Range', val: 10 }], damage: [{ type: 'Kinetic', val: '1d6' }] };
const SAMPLE_AREA_LINE = { ranges: SAMPLE_AREA, damage: [{ type: 'Energy', val: '1d6' }] };
const SAMPLE_HIT = 0.72;

const HIT_FONT = Math.max(12, HEX_WIDTH * 0.18);
const CUT_HALF = 5;

const TARGET_CELLS = { attacker: [0, 2], targetA: [4, 0], targetB: [4, 2], other: [2, 3] };
const SEEN = { targetA: false, targetB: true, other: true };
const TERRAIN_CELL = [2, 1];
const RAY_OFFSETS = [-36, 0, 18];
const AREA_CELLS = { attacker: [1, 0], caughtA: [3, 1], caughtB: [2, 2], other: [5, 2], cursor: [3, 2] };
const CONE_CELLS = [[2, 0], [1, 1], [3, 0], [2, 1], [1, 2], [4, 0], [3, 1], [2, 2], [1, 3]];

function attacker()
{
    const token = subjectToken();
    const actor = token?.actor ?? game.actors.find(entry => entry.type === 'mech' && entry.isOwner && entry.hasPlayerOwner) ?? null;

    return {
        actor,
        name: token?.name ?? actor?.prototypeToken?.name ?? actor?.name ?? localize('LA.tour.demo.mech'),
        img: token?.document?.texture?.src ?? (actor ? artOf(actor) : FALLBACK_ART),
        weapons: getWeapons(actor),
    };
}

async function weaponInfo(weapon, actor, fallbackKey, fallbackLine)
{
    if (!weapon)
        return { name: localize(fallbackKey), icon: null, line: fallbackLine, ranges: {} };

    const ranges = await getMaxItemRanges_WithBonus(weapon, actor);
    return { name: weapon.name, icon: weaponTypeIcon(weapon), line: laLiveLine({ data: { lancerItem: weapon }, item: weapon }, 'accdiff', ranges), ranges };
}

function rangeLabel(ranges)
{
    const type = RANGE_TYPES.find(key => Number(ranges?.[key]) > 0);
    return type ? `${type} ${ranges[type]}` : 'Range 10';
}

function headerIcon(icon)
{
    if (!icon)
        return '<i class="cci cci-weapon i--4 i--light"></i>';

    const url = escapeHtml(foundry.utils.getRoute(icon));
    return `<i class="cci cci-weapon i--4 i--light la-hud-weapon-icon" style="-webkit-mask:url('${url}') center / contain no-repeat;mask:url('${url}') center / contain no-repeat"></i>`;
}

function windowHtml(info, who)
{
    return renderLATemplateSync('tour/attack-hud.html', {
        hud: HUD,
        check: CHECK,
        total: TOTAL,
        adjust: ADJUST,
        headerIcon: headerIcon(info.icon),
        title: info.name,
        who: { name: who.name, img: who.img },
        profile: info.line ? liveLineHtml(info.line.ranges, info.line.damage) : '',
        grit: GRIT,
    });
}

function hudZone(form)
{
    const zone = document.createElement('div');
    zone.id = 'hudzone';
    zone.className = `lancer-hud-zone ${ZONE}`;
    zone.style.bottom = '0';
    zone.style.right = `${document.getElementById('sidebar')?.offsetWidth ?? 0}px`;

    const component = document.createElement('div');
    component.className = `component grid-enforcement ${ZONE}`;
    component.append(form);
    zone.append(component);
    return zone;
}

function chainShots(weapons)
{
    const names = weapons.length >= 2
        ? weapons.slice(0, 3).map(weapon => weapon.name)
        : [localize('LA.tour.demo.weaponB'), localize('LA.tour.demo.weapon'), localize('LA.tour.demo.weaponC')];

    return names.map((name, index) => ({ weapon: { name }, hasBonus: index !== 1, state: index === 0 ? 'done' : '' }));
}

export async function attackWindowDemo(kind)
{
    const who = attacker();
    const area = kind === 'area' || kind === 'strip';
    const ranged = who.weapons.find(weapon => !aoeRanges(weapon).length) ?? null;
    const areaWeapon = who.weapons.find(weapon => aoeRanges(weapon).length) ?? null;
    const chainWeapon = kind === 'chain' && who.weapons.length >= 2 ? who.weapons[1] : null;

    let info;
    if (area)
        info = await weaponInfo(areaWeapon, who.actor, 'LA.tour.demo.areaWeapon', SAMPLE_AREA_LINE);
    else
        info = await weaponInfo(chainWeapon ?? ranged, who.actor, 'LA.tour.demo.weapon', SAMPLE_RANGED_LINE);

    const form = htmlToElement(windowHtml(info, who));
    form.addEventListener('submit', event => event.preventDefault());

    if (area)
    {
        const aoe = areaWeapon ? aoeRanges(areaWeapon) : SAMPLE_AREA;
        const shape = { pattern: String(aoe[0].type).toLowerCase(), size: Number(aoe[0].val) || 1, range: 0 };
        form.querySelector('.la-ts-adjust').append(targetingPreview({ aoe, shape, stripOpen: kind === 'strip', active: kind === 'area' }));
    }
    else
        form.querySelector('.accdiff-footer').before(targetingPreview({ label: rangeLabel(info.ranges), active: kind === 'target' }));

    if (kind === 'hidden')
        form.querySelector('.accdiff-footer label.total-label')?.parentElement?.after(htmlToElement(hiddenChipHtml('la-hidden-warn--total')));

    if (kind === 'chain')
    {
        const shots = chainShots(who.weapons);
        form.prepend(fireStripPreview({ action: shots.length > 2 ? 'BARRAGE' : 'SKIRMISH', shots, index: 1, phase: 'attack' }));
    }

    return hudZone(form);
}

function damageWindowHtml(info, who, damage, extraRow, targets, reliableType, extraArea)
{
    const knockback = !!getModuleSetting('enableKnockbackFlow');
    const areas = ['"title title"', '"ap overkill"', '"paracausal reliable"', `"halfdamage ${knockback ? 'knockback' : 'empty'}"`, '"nobonusdmg throttled"', extraArea];

    return renderLATemplateSync('tour/damage-hud.html', {
        hud: DAMAGE_HUD,
        check: CHECK,
        card: DAMAGE_CARD,
        input: DAMAGE_INPUT,
        radio: HIT_RADIO,
        headerIcon: headerIcon(info.icon),
        title: info.name,
        who: { name: who.name, img: who.img },
        profile: info.line ? liveLineHtml(info.line.ranges, info.line.damage) : '',
        damage: damage.map(entry => ({ lower: String(entry.type).toLowerCase(), val: entry.val, options: DAMAGE_TYPES.map(type => ({ type, selected: type === entry.type })) })),
        areas: areas.join(' '),
        knockback,
        reliable: reliableType ? reliableType.toLowerCase() : '',
        extraRow,
        ...targets,
    });
}

export async function damageWindowDemo(kind)
{
    const who = attacker();
    const ranged = who.weapons.find(weapon => !aoeRanges(weapon).length) ?? null;
    const info = await weaponInfo(ranged, who.actor, 'LA.tour.demo.weapon', SAMPLE_RANGED_LINE);
    const weaponDamage = info.line?.damage?.length ? info.line.damage : SAMPLE_RANGED_LINE.damage;
    const addedType = ['Energy', 'Kinetic', 'Explosive'].find(type => !weaponDamage.some(entry => entry.type === type)) ?? null;
    const reliable = kind === 'reliable';
    const variable = kind === 'variable';
    let damage = reliable && addedType ? [...weaponDamage, { type: addedType, val: '2' }] : weaponDamage;
    if (variable)
        damage = [{ type: 'Energy', val: weaponDamage[0]?.val ?? '1d6' }];
    const reliableType = reliable ? (addedType ?? weaponDamage[0].type) : null;
    const [unitA, unitB] = worldUnits(actor => actor.type === 'npc', ['LA.tour.demo.unitA', 'LA.tour.demo.unitB']);
    const multi = kind === 'multi';
    const type = vulnerableTypeFor(damage);
    const die = vulnerableDieLabel(multi);

    const extraRow = variable
        ? variableRowHtml({ pick: 'Energy', hudScope: DAMAGE_HUD })
        : vulnerableRowHtml({ checked: true, partial: false, type, die, cycles: vulnerableTypeChoicesFor(damage).length > 1, scope: CHECK, hudScope: DAMAGE_HUD });
    const targets = multi
        ? { multi, targets: [{ name: unitA.name, img: unitA.img, vulnerableBox: vulnerableBoxHtml({ checked: true, name: unitA.name, type, die, scope: CHECK }) }, { name: unitB.name, img: unitB.img, vulnerableBox: '' }] }
        : { multi, target: { name: unitA.name, img: unitA.img } };

    const form = htmlToElement(damageWindowHtml(info, who, damage, extraRow, targets, reliableType, variable ? '"variable variable"' : '"vulnerable ."'));
    form.addEventListener('submit', event => event.preventDefault());
    return hudZone(form);
}

function hitLabel(center, text, color)
{
    return `<text class="la-ts-hit" x="${center.x.toFixed(1)}" y="${(center.y - HEX_RADIUS - lineWidth(3)).toFixed(1)}" fill="${color}" font-size="${HIT_FONT.toFixed(1)}" text-anchor="middle">${escapeHtml(text)}</text>`;
}

function glowRay(from, to)
{
    const segment = `x1="${from.x.toFixed(1)}" y1="${from.y.toFixed(1)}" x2="${to.x.toFixed(1)}" y2="${to.y.toFixed(1)}"`;
    return `<line ${segment} stroke="${cssColor(COLOR_CLEAR)}" stroke-opacity="0.16" stroke-width="7"/>`
        + `<line ${segment} stroke="${cssColor(COLOR_CLEAR)}" stroke-width="2.5"/>`
        + `<line ${segment} stroke="${cssColor(COLOR_CLEAR_CORE)}" stroke-opacity="0.8" stroke-width="1"/>`;
}

function cutRay(from, to, cut)
{
    const blocked = cssColor(COLOR_BLOCKED);
    return `<line x1="${from.x.toFixed(1)}" y1="${from.y.toFixed(1)}" x2="${cut.x.toFixed(1)}" y2="${cut.y.toFixed(1)}" stroke="${blocked}" stroke-opacity="0.75" stroke-width="2"/>`
        + `<line x1="${cut.x.toFixed(1)}" y1="${cut.y.toFixed(1)}" x2="${to.x.toFixed(1)}" y2="${to.y.toFixed(1)}" stroke="${blocked}" stroke-opacity="0.18" stroke-width="1.5" stroke-dasharray="4 7"/>`
        + `<path d="M${cut.x - CUT_HALF} ${cut.y - CUT_HALF}L${cut.x + CUT_HALF} ${cut.y + CUT_HALF}M${cut.x + CUT_HALF} ${cut.y - CUT_HALF}L${cut.x - CUT_HALF} ${cut.y + CUT_HALF}" stroke="${blocked}" stroke-width="2"/>`;
}

function firstHit(from, to, polygon)
{
    const rayX = to.x - from.x;
    const rayY = to.y - from.y;
    let best = null;

    for (let index = 0; index < polygon.length; index++)
    {
        const start = polygon[index];
        const end = polygon[(index + 1) % polygon.length];
        const edgeX = end.x - start.x;
        const edgeY = end.y - start.y;
        const denominator = rayX * edgeY - rayY * edgeX;
        if (Math.abs(denominator) < 1e-9)
            continue;

        const along = ((start.x - from.x) * edgeY - (start.y - from.y) * edgeX) / denominator;
        const across = ((start.x - from.x) * rayY - (start.y - from.y) * rayX) / denominator;
        if (along > 0 && along < 1 && across >= 0 && across <= 1 && (best === null || along < best))
            best = along;
    }

    return best === null ? null : { x: from.x + rayX * best, y: from.y + rayY * best };
}

function raysSvg()
{
    const from = point(TARGET_CELLS.attacker);
    const to = point(TARGET_CELLS.targetB);
    const [terrain] = cellCorners([TERRAIN_CELL]);
    const rays = RAY_OFFSETS.map(offset => ({ from: { x: from.x + HEX_WIDTH * 0.3, y: from.y + offset }, to: { x: to.x - HEX_WIDTH * 0.3, y: to.y + offset * 0.7 } }));

    return `<g class="la-ts-rays">${rays.map((ray) =>
    {
        const cut = firstHit(ray.from, ray.to, terrain);
        return cut ? cutRay(ray.from, ray.to, cut) : glowRay(ray.from, ray.to);
    }).join('')}</g>`;
}

function targetsSvg(los, hidden = false)
{
    const [unitA, unitB, unitC] = worldUnits(actor => actor.type === 'npc', ['LA.tour.demo.unitA', 'LA.tour.demo.unitB', 'LA.tour.demo.unitC']);
    const who = attacker();
    const placed = cssColor(TG.placed);
    const eyes = los || getModuleSetting('lancerLos') === true;
    const distance = key => distanceLabel(point(TARGET_CELLS[key]), hexDistance(TARGET_CELLS.attacker, TARGET_CELLS[key]), eyes ? SEEN[key] : null);
    const hovered = los ? '' : haloShape([hexPoints(point(TARGET_CELLS.other), HEX_RADIUS)], cssColor(TG.target), 4, 0.8, 0.2);

    return terrainSvg([TERRAIN_CELL])
        + unitSvg('la-ts-attacker', TARGET_CELLS.attacker, who, dashedMark(point(TARGET_CELLS.attacker), cssColor(TG.reference), true))
        + unitSvg('la-ts-target-a', TARGET_CELLS.targetA, unitA, dashedMark(point(TARGET_CELLS.targetA), placed) + hitLabel(point(TARGET_CELLS.targetA), `${Math.round(SAMPLE_HIT * 100)}%`, cssColor(hitChanceColor(SAMPLE_HIT))) + distance('targetA'))
        + unitSvg('la-ts-target-b', TARGET_CELLS.targetB, unitB, dashedMark(point(TARGET_CELLS.targetB), placed) + (hidden
            ? hitLabel(point(TARGET_CELLS.targetB), localize('LA.hide.mapLabel'), cssColor(HIDDEN_FILL))
            : hitLabel(point(TARGET_CELLS.targetB), UNKNOWN_CHANCE.label, cssColor(UNKNOWN_CHANCE.fill))) + distance('targetB'))
        + unitSvg('la-ts-other', TARGET_CELLS.other, unitC, hovered + distance('other'))
        + (los ? raysSvg() : '');
}

function areaSvg()
{
    const [unitA, unitB, unitC] = worldUnits(actor => actor.type === 'npc', ['LA.tour.demo.unitA', 'LA.tour.demo.unitB', 'LA.tour.demo.unitC']);
    const who = attacker();
    const origin = point(AREA_CELLS.attacker);
    const cursor = point(AREA_CELLS.cursor);
    const cone = haloShape(CONE_CELLS.map(cell => hexPoints(point(cell), HEX_RADIUS)), cssColor(TG.inRange), 2, 0.6, 0.12);
    const caught = haloShape([AREA_CELLS.caughtA, AREA_CELLS.caughtB].map(cell => hexPoints(point(cell), HEX_RADIUS)), cssColor(TG.target), 4, 0.8, 0.2);
    const traceStroke = lineWidth(1.5);
    const traceHalo = traceStroke + Math.max(1, 2 * SCALE);
    const trace = `M${origin.x.toFixed(1)} ${origin.y.toFixed(1)}L${cursor.x.toFixed(1)} ${cursor.y.toFixed(1)}`;
    const dot = Math.max(4, HEX_WIDTH * 0.14);
    const circle = `cx="${origin.x.toFixed(1)}" cy="${origin.y.toFixed(1)}" r="${dot.toFixed(1)}" fill="none"`;

    return unitSvg('la-ts-attacker', AREA_CELLS.attacker, who, dashedMark(origin, cssColor(TG.reference), true))
        + unitSvg('la-ts-caught-a', AREA_CELLS.caughtA, unitA)
        + unitSvg('la-ts-caught-b', AREA_CELLS.caughtB, unitB)
        + unitSvg('la-ts-other', AREA_CELLS.other, unitC)
        + `<g class="la-ts-cone">${cone}${caught}`
        + `<path d="${trace}" stroke="#000" stroke-opacity="0.8" stroke-width="${traceHalo.toFixed(2)}" fill="none"/><circle ${circle} stroke="#000" stroke-opacity="0.8" stroke-width="${traceHalo.toFixed(2)}"/>`
        + `<path d="${trace}" stroke="${cssColor(TG.traceLine)}" stroke-opacity="0.8" stroke-width="${traceStroke.toFixed(2)}" fill="none"/><circle ${circle} stroke="${cssColor(TG.traceLine)}" stroke-opacity="0.8" stroke-width="${traceStroke.toFixed(2)}"/>`
        + `${cursorSvg(cursor)}</g>`;
}

export function attackBoardDemo(kind)
{
    return boardElement(kind === 'area' ? areaSvg() : targetsSvg(kind === 'los', kind === 'hidden'));
}
