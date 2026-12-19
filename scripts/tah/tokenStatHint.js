/* global PIXI, canvas, game, Hooks, ui, document, window */
// Hover popup rendered as fixed-position DOM (browser font hinting = sharp text).

import { playUiSound } from './sound.js';
import {
    isLancerActor as isLancerCombatant,
    isTokenInCombat,
    isTokenVisible,
    corePowerState,
    corePowerDisplay,
    shortOverchargeTerm,
    isDangerZoneHeat,
    rankParts,
    hasReaction,
} from '../utils/lancer-token.js';
import { FLAG_EXTRAS, _resolveExtraBarValues } from './tokenStatBar.js';
import { REF_GRID_SIZE } from './statbar/config.js';
import { getTokenDispositionInfo } from '../tools/misc-tools.js';
import { DATALINKED_STATUS } from '../tools/scan-lookup.js';
import { intelLevel, canSee, intelNameView, unknownLabelFor, clearIntelCache } from '../tools/intel.js';

import { MODULE_ID } from '../tools/constants.js';
import { getLAFlag } from '../tools/flag-utils.js';
import { renderLATemplateSync } from '../tools/template-utils.js';
import { overchargeColor, REPAIR_COLOR_CSS, haseValueColor, cssHex, hpColorCss, heatColorCss, dangerHeatColorCss, pilotStressColorCss } from '../tools/color-utils.js';
import { effectTileEntries, effectTilesHtml } from './effect-tiles.js';
import { statPipsHtml } from '../tools/hase-chip.js';
import { reactionCounts } from '../combat/action-extras.js';
const SETTING_ENABLED = 'tokenStatHintEnabled';
const SETTING_DELAY_MS = 'tokenStatHintDelayMs';
const SETTING_SCALE = 'tokenStatHintScale';
const SETTING_PLACEMENT = 'tokenStatHintPlacement';
const SETTING_EFFECTS_MODE = 'tokenStatHintEffectsMode';
const SETTING_SHOW_CONTROLLED = 'tokenStatHintShowForControlled';
const SETTING_COMBAT_ONLY = 'tokenStatHintCombatOnly';
const SETTING_LABEL_MODE = 'tokenStatHintLabelMode';
const SETTING_UNKNOWN_LABEL = 'tokenStatHintUnknownLabel';
const SETTING_HIDE_CLASS_UNKNOWN = 'tokenStatHintHideClassWhenUnknown';
const SETTING_HIDE_CURRENT_ON_SCAN = 'tokenStatHintHideCurrentOnScan';
const SETTING_HIDE_CURRENT_FROM_ALLIES = 'tokenStatHintHideCurrentFromAllies';
const SETTING_HIDE_CURRENT_FROM_PLAYERS = 'tokenStatHintHideCurrentFromPlayers';
const SETTING_SHOW_HASE = 'tokenStatHintShowHase';

const LABEL_ACTOR = 'actor';   // always show the token name
const LABEL_SCAN = 'scan';     // tied to scan: name if scanned, "UNKNOWN" otherwise

const SYS = 'systems/lancer/assets/icons/white';

const ICON = {
    armor:    `${SYS}/shield_outline.svg`,
    evasion:  `${SYS}/evasion.svg`,
    edef:     `${SYS}/edef.svg`,
    save:     `${SYS}/save.svg`,
    sensors:  `${SYS}/sensor.svg`,
    techAtk:  `${SYS}/tech_quick.svg`,
    corePwr:  `${SYS}/corepower.svg`,
    reaction: `${SYS}/reaction.svg`,
    repair:   `${SYS}/repair.svg`,
};

const ANCHOR_GAP = 12;
const SLIDE_OFFSET = 28;
const DOCK_MARGIN = 8;
const DOCK_BOTTOM_GAP = 12;
const TERRAIN_GAP = 6;
const DOCK_TRANSITION_MS = 220;
const PLAYERS_FOLD_CLASS = 'la-stat-dock-fold';
const PLAYERS_FOLD_LISTS = '#players #players-active > .players-list';
const PLATE_NAME_MIN_PX = 11;
const PLATE_PAN_DELAY_MS = 700;
const PLATE_PAN_HOLD_MS = 1000;
const FULL_VIEW = { name: null, cls: true, condition: 'exact', maxima: true, mask: false, profile: true, effects: true, resources: true };

let _popupEl = null;
let _animEl = null;
let _sparePopup = null;
let _showTimer = null;
let _state = 'idle';
let _currentTokenId = null;
let _currentToken = null;
let _placeRight = true;
let _delayTimer = null;
let _outTimer = null;
let _hookedPan = false;
let _tahWatch = null;
let _hookedActorUpdate = false;

import { getModuleSetting } from "../tools/settings-utils.js";

function isEnabled()
{
    return getModuleSetting(SETTING_ENABLED);
}

function getDelayMs()
{
    const raw = Number(getModuleSetting(SETTING_DELAY_MS));
    return Number.isFinite(raw) && raw >= 0 ? raw : 500;
}

function isDocked()
{
    return getModuleSetting(SETTING_PLACEMENT, 'docked') === 'docked';
}

function syncDockedClass()
{
    const docked = isEnabled() === true && isDocked();
    document.body.classList.toggle('la-stat-docked', docked);
}

function getHintScale()
{
    const raw = Number(getModuleSetting(SETTING_SCALE));
    const userScale = Number.isFinite(raw) && raw > 0 ? raw : 1;

    if (getModuleSetting(SETTING_PLACEMENT, 'docked') !== 'zoom')
        return userScale;

    const zoom = canvas?.stage?.scale?.x || 1;
    const gridPx = canvas?.dimensions?.size ?? REF_GRID_SIZE;
    return userScale * zoom * gridPx / REF_GRID_SIZE;
}

function showForControlled()
{
    return getModuleSetting(SETTING_SHOW_CONTROLLED) !== false;
}

function isCombatOnly()
{
    return getModuleSetting(SETTING_COMBAT_ONLY) === true;
}

export function getUnknownLabel(tokenDoc)
{
    return unknownLabelFor(tokenDoc);
}

function isBurnEnabled()
{
    return getModuleSetting('enableBurnIntegration') !== false;
}

function isInfectionEnabled()
{
    return getModuleSetting('enableInfectionDamageIntegration') === true;
}

function hintView(token)
{
    const user = game.user;
    const condition = intelLevel(user, token, 'condition');
    const profile = canSee(user, token, 'profile');

    return {
        name: intelNameView(user, token),
        cls: canSee(user, token, 'class'),
        condition: condition === 'lost' && profile ? 'exact' : condition,
        maxima: profile,
        mask: condition === 'hide' && profile,
        profile,
        effects: canSee(user, token, 'effects'),
        resources: canSee(user, token, 'resources'),
    };
}

export function isActorRevealedToUser(actor)
{
    return !!actor && canSee(game.user, actor, 'profile');
}

// Bond XP color follows the auto-injected XP bar's color when one exists.
function _bondXpColor(actor)
{
    const tokenDoc = actor?.getActiveTokens?.()?.[0]?.document;
    const extras = getLAFlag(tokenDoc,FLAG_EXTRAS) ?? [];
    const entry = extras.find((/** @type {any} */ extra) => extra?.autoKey === 'bondXp');
    return entry?.color?.stops?.[0] || '#00b8d4';
}

function effectiveHpMax(actor)
{
    const sys = actor?.system;
    if (!sys)
        return 0;

    const max = sys.hp?.max ?? 0;
    const val = Math.max(0, sys.hp?.value ?? 0);
    const overshieldVal = Math.max(0, sys.overshield?.value ?? 0);
    return Math.max(max, val, overshieldVal);
}

export function getStatsForActor(actor)
{
    const sys = actor?.system ?? {};
    const reactions = reactionCounts(actor);
    return {
        type: actor.type,
        hpVal: sys.hp?.value ?? 0,
        hpMax: effectiveHpMax(actor),
        hpNominalMax: sys.hp?.max ?? 0,
        structVal: sys.structure?.value ?? 0,
        structMax: sys.structure?.max ?? 0,
        stressVal: sys.stress?.value ?? 0,
        stressMax: sys.stress?.max ?? 0,
        heatVal: sys.heat?.value ?? 0,
        heatMax: sys.heat?.max ?? 0,
        burn: sys.burn ?? 0,
        infection: sys.infection ?? 0,
        overshield: sys.overshield?.value ?? 0,
        armor: sys.armor ?? 0,
        evasion: sys.evasion ?? 0,
        edef: sys.edef ?? 0,
        techAtk: sys.tech_attack ?? 0,
        save: sys.save ?? 0,
        sensors: sys.sensor_range ?? 0,
        speed: sys.speed ?? 0,
        reaction: reactions.left,
        reactionText: reactions.text,
        overcharge: sys.overcharge ?? 0,
        ocSequence: sys.overcharge_sequence ?? null,
        core: corePowerState(actor),
        hasRepairs: sys.repairs != null,
        repairs: sys.repairs?.value ?? 0,
        repairsMax: sys.repairs?.max ?? 0,
        pilotStressVal: sys.bond_state?.stress?.value ?? 0,
        pilotStressMax: sys.bond_state?.stress?.max ?? 0,
        pilotXpVal: sys.bond_state?.xp?.value ?? 0,
        pilotXpMax: sys.bond_state?.xp?.max ?? 0,
        hasBond: !!actor?.items?.find?.((/** @type {any} */ ownedItem) => ownedItem.type === 'bond'),
        tier: sys.tier,
    };
}

function ocColorCss(value, max)
{
    if (max <= 0)
        return '#cccccc';
    return cssHex(overchargeColor(value, max));
}

import { escapeHtml as esc, signedNumber as signed } from "../tools/string-utils.js";

function svgIcon(url, color = '#fff')
{
    return `<img class="la-stat-hint-icon" src="${url}" style="filter: brightness(0) saturate(100%) invert(1);" data-color="${esc(color)}">`;
}

function cciIcon(name, color)
{
    return `<i class="cci ${name}" style="color:${esc(color)};font-size:18px;line-height:1;"></i>`;
}

function glyph(ch, color, size = 16)
{
    return `<span class="la-stat-hint-glyph" style="color:${esc(color)};font-size:${size}px;line-height:1;">${esc(ch)}</span>`;
}

function mdi(name, color)
{
    return `<i class="mdi ${name}" style="color:${esc(color)};font-size:18px;line-height:1;"></i>`;
}

function cell(iconHtml, value, color = '#ddd')
{
    return renderLATemplateSync('tah/hint-cell.html', { icon: iconHtml, color, value });
}

function haseChipCell(letter, value, chipClass = '')
{
    return cell(`<i class="la-hase-chip${chipClass}">${letter}</i>`, signed(value), haseValueColor(value));
}

function getActorSubtitleText(actor)
{
    if (!actor)
        return '';

    if (actor.type === 'npc')
    {
        try
        {
            const cls = actor.items?.find?.(item => item.is_npc_class?.());
            const templates = actor.items?.filter?.(item => item.is_npc_template?.()) ?? [];
            const parts = [];

            if (cls?.name)
                parts.push(cls.name);
            if (templates.length > 0)
                parts.push(templates.map(tmpl => tmpl.name).join(', '));
            return parts.join(' · ');
        }
        catch
        { /* ignore */ }

        return '';
    }

    if (actor.type === 'mech')
        return actor.system?.loadout?.frame?.value?.name ?? '';
    return '';
}

export function getTokenNameView(tokenDoc, actor = tokenDoc?.actor)
{
    return intelNameView(game.user, tokenDoc ?? actor);
}

function buildHeaderHtml(token, view)
{
    const actor = token.actor;
    const sub = view.cls ? getActorSubtitleText(actor) : '';
    const isMech = actor?.type === 'mech';

    return renderLATemplateSync('tah/hint-header.html', {
        unknown: view.name.unknown,
        rank: view.cls ? rankParts(actor) : null,
        label: String(view.name.text).toUpperCase(),
        number: view.name.number,
        frame: isMech ? sub : '',
        subtitle: isMech ? '' : sub,
    });
}

// Condition cells for one viewer: exact values (maximums only with Profile), "?/max" when masked, or lost values without maximums.
function vitalCells(stats, view, omitCombatState = false)
{
    const dimColor = '#555';
    const out = { structure: '', hp: '', stress: '', heat: '', pilotStress: '', overshield: '', burn: '', infection: '' };

    if (view.condition === 'hide' && !view.mask)
        return out;

    const mask = view.mask;
    const showStress = stats.stressMax > 0 && stats.heatMax > 0;

    if (view.condition === 'lost')
    {
        if (stats.structMax > 0 && stats.structVal < stats.structMax)
            out.structure = cell(cciIcon('cci-structure', '#e8d060'), `-${stats.structMax - stats.structVal}`, '#e8d060');
        if (stats.hpNominalMax > 0 && stats.hpVal < stats.hpNominalMax)
            out.hp = cell(glyph('♥', '#d74242', 16), `-${stats.hpNominalMax - stats.hpVal}`, '#d74242');
        if (showStress && stats.stressVal < stats.stressMax)
            out.stress = cell(cciIcon('cci-reactor', '#e07830'), `-${stats.stressMax - stats.stressVal}`, '#e07830');
        if (stats.heatMax > 0 && stats.heatVal > 0)
            out.heat = cell(glyph('🌡', '#ff8a00', 16), `+${stats.heatVal}`, '#ff8a00');
    }
    else
    {
        const withMax = (value, maxValue) => (view.maxima ? `${value}/${maxValue}` : String(value));
        const neutral = mask || !view.maxima;

        if (stats.structMax > 0)
            out.structure = cell(cciIcon('cci-structure', '#e8d060'), withMax(stats.structVal, stats.structMax), '#e8d060');

        const hpFull = stats.hpNominalMax || stats.hpMax;
        const hpColor = neutral ? hpColorCss(hpFull, hpFull) : hpColorCss(stats.hpVal, hpFull);
        out.hp = cell(glyph('♥', hpColor, 16), mask ? `?/${stats.hpNominalMax}` : withMax(stats.hpVal, stats.hpNominalMax), hpColor);

        if (showStress)
            out.stress = cell(cciIcon('cci-reactor', '#e07830'), withMax(stats.stressVal, stats.stressMax), '#e07830');

        if (stats.heatMax > 0)
        {
            const heatColor = neutral ? heatColorCss(0, stats.heatMax) : heatColorCss(stats.heatVal, stats.heatMax);
            out.heat = cell(glyph('🌡', heatColor, 16), mask ? `?/${stats.heatMax}` : withMax(stats.heatVal, stats.heatMax), heatColor);
        }
        else if (stats.type === 'pilot' && stats.pilotStressMax > 0)
            out.pilotStress = cell(mdi('mdi-brain', '#d9b800'), withMax(stats.pilotStressVal, stats.pilotStressMax), '#d9b800');
    }

    if (omitCombatState)
        return out;

    if (isBurnEnabled())
    {
        const burnCol = stats.burn > 0 ? '#d74242' : dimColor;
        out.burn = cell(cciIcon('cci-burn', burnCol), String(stats.burn), burnCol);
    }

    const overshieldColor = stats.overshield > 0 ? '#60a5fa' : dimColor;
    out.overshield = cell(mdi('mdi-hexagon-multiple-outline', overshieldColor), String(stats.overshield), overshieldColor);

    if (isInfectionEnabled())
    {
        const infectionColor = stats.infection > 0 ? '#1a8a3a' : dimColor;
        out.infection = cell(glyph('☣', infectionColor, 16), String(stats.infection), infectionColor);
    }

    return out;
}

function reactionCell(stats)
{
    const reactionColor = stats.reaction ? '#a855f7' : '#555';
    const reactionOpacity = stats.reaction ? 1 : 0.4;
    return cell(`<img class="la-stat-hint-icon" src="${ICON.reaction}" style="filter:brightness(0) saturate(100%) invert(1);opacity:${reactionOpacity};">`, stats.reactionText, reactionColor);
}

function mechResourceCells(stats)
{
    const parts = [];

    const ocSeq = typeof stats.ocSequence === 'string'
        ? stats.ocSequence.split(',').map(step => step.trim())
        : [];

    if (ocSeq.length > 0)
    {
        const ocLabel = shortOverchargeTerm(ocSeq[Math.min(stats.overcharge, ocSeq.length - 1)] ?? '—');
        const ocCol = ocColorCss(stats.overcharge, Math.max(1, ocSeq.length - 1));
        parts.push(cell(cciIcon('cci-overcharge', ocCol), String(ocLabel), ocCol));
    }

    if (stats.hasRepairs)
    {
        const repairsColor = stats.repairs > 0 ? REPAIR_COLOR_CSS : '#555';
        const repairsLabel = stats.repairsMax > 0 ? `${stats.repairs}/${stats.repairsMax}` : String(stats.repairs);
        parts.push(cell(svgIcon(ICON.repair), repairsLabel, repairsColor));
    }

    return parts;
}

function coreCell(stats)
{
    const coreShown = corePowerDisplay(stats.core);
    return cell(svgIcon(ICON.corePwr), coreShown.label, coreShown.color);
}

export function buildRevealRowsHtml(actor, stats, { omitCombatState = false, view = FULL_VIEW } = {})
{
    const rows = [];
    const dimColor = '#555';
    const isMechOrNpc = stats.type === 'mech' || stats.type === 'npc';
    const vitals = vitalCells(stats, view, omitCombatState);
    const armor = view.profile && isMechOrNpc ? cell(svgIcon(ICON.armor), String(stats.armor)) : '';
    const firstRow = [vitals.structure, vitals.hp, vitals.burn, armor, vitals.overshield].join('');

    if (firstRow)
        rows.push(firstRow);

    {
        const parts = [vitals.stress, vitals.heat || vitals.pilotStress];

        if (view.resources && stats.type === 'pilot' && stats.hasBond && stats.pilotXpMax > 0)
        {
            const xpColor = stats.pilotXpVal > 0 ? _bondXpColor(actor) : dimColor;
            parts.push(cell(mdi('mdi-head-cog-outline', xpColor), `${stats.pilotXpVal}/${stats.pilotXpMax}`, xpColor));
        }

        parts.push(vitals.infection);

        if (view.resources && stats.type !== 'deployable' && !omitCombatState)
            parts.push(reactionCell(stats));

        const html = parts.join('');
        if (html)
            rows.push(html);
    }

    if (isMechOrNpc && view.profile)
    {
        // NPCs absorb Save here so they don't get a lone row 4.
        const parts = [
            cell(mdi('mdi-arrow-right-bold-hexagon-outline', '#fff'), String(stats.speed)),
            cell(svgIcon(ICON.evasion), String(stats.evasion)),
            cell(svgIcon(ICON.edef),    String(stats.edef)),
            cell(svgIcon(ICON.sensors), String(stats.sensors)),
        ];

        if (stats.type === 'npc')
            parts.push(cell(svgIcon(ICON.save), signed(stats.save)));
        rows.push(parts.join(''));
    }

    if (stats.type === 'mech')
    {
        const parts = view.profile ? [cell(svgIcon(ICON.save), signed(stats.save))] : [];

        if (view.resources)
        {
            parts.push(...mechResourceCells(stats));
            if (stats.core.hasCore)
                parts.push(coreCell(stats));
        }

        if (parts.length)
            rows.push(parts.join(''));
    }

    return renderLATemplateSync('tah/hint-rows.html', { rows: rows.map((html, index) => ({ html, sep: index === 2 && rows.length > 2 })) });
}

/**
 * Two-zone statline for mechs and NPCs: vitals left, sheet right, HASE(+grit) under the sheet.
 * @param {any} actor
 * @param {any} stats getStatsForActor result
 * @param {object} [options]
 * @param {boolean} [options.omitCombatState] drop burn/overshield/infection/reaction (battle log)
 * @param {boolean} [options.showHase] include the HASE row
 * @param {any} [options.view] what the viewer may see, from hintView(); everything by default
 * @returns {string}
 */
export function buildTwoZoneStatsHtml(actor, stats, { omitCombatState = false, showHase = true, view = FULL_VIEW } = {})
{
    const sys = actor?.system ?? {};
    const vitalParts = vitalCells(stats, view, omitCombatState);
    const vitals = [vitalParts.structure, vitalParts.hp, vitalParts.stress, vitalParts.heat, vitalParts.burn, vitalParts.overshield, vitalParts.infection].filter(Boolean);

    if (!omitCombatState && view.resources)
        vitals.push(reactionCell(stats));

    const sheet = view.profile
        ? [
            cell(mdi('mdi-arrow-right-bold-hexagon-outline', '#fff'), String(stats.speed)),
            cell(svgIcon(ICON.armor), String(stats.armor)),
            cell(svgIcon(ICON.evasion), String(stats.evasion)),
            cell(svgIcon(ICON.edef), String(stats.edef)),
            cell(svgIcon(ICON.sensors), String(stats.sensors)),
            cell(svgIcon(ICON.save), signed(stats.save)),
        ]
        : [];

    if (stats.type === 'mech' && view.resources)
        sheet.push(...mechResourceCells(stats));

    let haseHtml = '';

    if (showHase && view.profile)
    {
        const parts = [
            haseChipCell('H', sys.hull ?? 0),
            haseChipCell('A', sys.agi ?? 0),
            haseChipCell('S', sys.sys ?? 0),
            haseChipCell('E', sys.eng ?? 0),
        ];

        // The battle log has no fourth line, so grit rides inline there.
        if (stats.type === 'mech' && omitCombatState)
            parts.push(haseChipCell('G', sys.grit ?? 0, ' la-grit'));
        haseHtml = parts.join('');
    }

    let extraLineHtml = '';

    if (stats.type === 'mech' && !omitCombatState)
    {
        const parts = [];
        if (showHase && view.profile)
            parts.push(haseChipCell('G', sys.grit ?? 0, ' la-grit'));
        if (view.resources && stats.core.hasCore)
            parts.push(coreCell(stats));

        extraLineHtml = parts.join('');
    }

    return renderLATemplateSync('tah/hint-zones.html', {
        vitals: vitals.join(''),
        sheet: sheet.join(''),
        hase: haseHtml,
        hasSheet: !!(sheet.length || haseHtml || extraLineHtml),
        inline: omitCombatState,
        extraLine: extraLineHtml,
    });
}

// Vitals only, for a viewer with no profile and no resources.
function buildVitalRowsHtml(stats, view)
{
    const vitals = vitalCells(stats, view);

    const rows = [
        [vitals.structure, vitals.hp, vitals.burn, vitals.overshield].join(''),
        [vitals.stress, vitals.heat || vitals.pilotStress, vitals.infection].join(''),
    ].filter(Boolean);

    return rows.length ? renderLATemplateSync('tah/hint-rows.html', { rows: rows.map(html => ({ html })) }) : '';
}

// User-defined extra bars; empty string when none are visible.
function buildExtrasHintHtml(token, actor, maskCurrent = false, compact = false)
{
    const tokenDoc = token?.document;
    if (!tokenDoc || !actor)
        return '';

    const extras = getLAFlag(tokenDoc,FLAG_EXTRAS) ?? [];
    if (!extras.length)
        return '';

    const visible = extras.filter(extra => !extra.hideInHint && _resolveExtraBarValues(actor, extra).ownerOk);
    if (!visible.length)
        return '';

    const rows = visible.map(extra =>
    {
        const { value, max } = _resolveExtraBarValues(actor, extra);
        // Bars set to 'all' are public even unscanned; only scan-gated bars mask.
        const entryVisibility = extra.visibility ?? (extra.ownerOnly === true ? 'owner' : extra.ownerOnly === false ? 'all' : 'scanned');
        const masked = maskCurrent && entryVisibility === 'scanned';
        const color = extra.color?.stops?.[0] ?? '#cccccc';
        const iconSrc = extra.icon || 'modules/lancer-automations/icons/perspective-dice-two.svg';

        return {
            image: /\.(svg|png|webp|jpe?g|gif)$/i.test(iconSrc),
            icon: iconSrc,
            color,
            value: masked ? `?/${max}` : `${value}/${max}`,
            label: extra.showLabelInHint && extra.label ? extra.label : '',
        };
    });

    return renderLATemplateSync('tah/hint-extras.html', { compact, rows });
}

function plateEffectsHtml(actor)
{
    const entries = effectTileEntries(actor);
    if (!entries.length)
        return '';

    const names = getModuleSetting(SETTING_EFFECTS_MODE) === 'names';
    return `<div class="la-stat-plate-fx">${effectTilesHtml(entries, { names })}</div>`;
}

function plateCell(color, iconClass, value, extraClass = '')
{
    return renderLATemplateSync('tah/plate-cell.html', { extra: extraClass, color, icon: iconClass, value: String(value) });
}

function plateHeatColor(val, max)
{
    if (val >= max)
        return '#ff5a4e';
    if (!isDangerZoneHeat(val, max))
        return heatColorCss(val, max);
    return dangerHeatColorCss(val, max);
}

function plateBandHtml(token, view)
{
    const actor = token.actor;

    return renderLATemplateSync('tah/plate-title.html', {
        rank: view.cls ? rankParts(actor) : null,
        name: String(view.name.text).toUpperCase(),
        number: view.name.number,
        glitch: view.name.unknown,
        sub: view.cls ? getActorSubtitleText(actor) : '',
    });
}

function plateStatsHtml(actor, stats, view)
{
    const SEP = '<span class="la-stats-sep">│</span>';
    const EMPTY = '<span></span>';
    const showStress = stats.stressMax > 0 && stats.heatMax > 0;
    const lost = view.condition === 'lost';
    const vitals = view.condition !== 'hide' || view.mask;
    const mask = view.mask;
    const cols = [];

    if (vitals && (stats.structMax > 0 || showStress))
    {
        const structLost = stats.structMax - stats.structVal;
        const stressLost = stats.stressMax - stats.stressVal;

        cols.push(lost
            ? {
                top: stats.structMax > 0 && structLost > 0 ? plateCell('#e8d060', 'cci cci-structure', `-${structLost}`) : '',
                bottom: showStress && stressLost > 0 ? plateCell('#e07830', 'cci cci-reactor', `-${stressLost}`) : '',
            }
            : {
                top: stats.structMax > 0 ? (view.maxima ? statPipsHtml('cci-structure', stats.structVal, stats.structMax, '#e8d060') : plateCell('#e8d060', 'cci cci-structure', stats.structVal)) : '',
                bottom: showStress ? (view.maxima ? statPipsHtml('cci-reactor', stats.stressVal, stats.stressMax, '#e07830') : plateCell('#e07830', 'cci cci-reactor', stats.stressVal)) : '',
            });
    }

    const overshield = vitals && stats.overshield > 0 ? plateCell('#60a5fa', 'mdi mdi-hexagon-multiple-outline', stats.overshield) : '';
    const withShield = (hpHtml) => [hpHtml, overshield].filter(Boolean).join(SEP);

    if (lost)
    {
        const hpLost = stats.hpNominalMax > 0 && stats.hpVal < stats.hpNominalMax;
        const heatUp = stats.heatMax > 0 && stats.heatVal > 0;
        const top = withShield(hpLost ? plateCell('#d74242', 'mdi mdi-heart', `-${stats.hpNominalMax - stats.hpVal}`) : '');
        cols.push({
            top: top ? `<span class="la-stats-group">${top}</span>` : '',
            bottom: heatUp ? plateCell('#ff8a00', 'cci cci-heat', `+${stats.heatVal}`) : '',
            anchor: heatUp,
        });
    }
    else if (vitals)
    {
        const withMax = (value, maxValue) => (view.maxima ? `${value}/${maxValue}` : String(value));
        const neutral = mask || !view.maxima;
        const hpFull = stats.hpNominalMax || stats.hpMax;
        const hpColor = neutral ? hpColorCss(hpFull, hpFull) : hpColorCss(stats.hpVal, hpFull);
        const hpCritical = !neutral && hpFull > 0 && stats.hpVal * 10 <= hpFull;
        const hp = plateCell(hpColor, 'mdi mdi-heart', mask ? `?/${stats.hpNominalMax}` : withMax(stats.hpVal, stats.hpNominalMax), hpCritical ? 'la-stats-critical' : '');
        let bottom = '';

        if (stats.heatMax > 0)
        {
            const danger = !neutral && isDangerZoneHeat(stats.heatVal, stats.heatMax);
            const atMax = !neutral && stats.heatVal >= stats.heatMax;
            const heatClass = atMax ? 'la-stats-critical' : (danger ? 'la-stats-heat--danger' : '');
            const heatColor = neutral ? heatColorCss(0, stats.heatMax) : plateHeatColor(stats.heatVal, stats.heatMax);
            bottom = plateCell(heatColor, danger ? 'cci cci-status-danger-zone' : 'cci cci-heat', mask ? `?/${stats.heatMax}` : withMax(stats.heatVal, stats.heatMax), heatClass);
        }
        else if (stats.type === 'pilot' && stats.pilotStressMax > 0)
        {
            const stressColor = view.maxima ? pilotStressColorCss(stats.pilotStressVal, stats.pilotStressMax) : pilotStressColorCss(0, stats.pilotStressMax);
            bottom = plateCell(stressColor, 'mdi mdi-brain', withMax(stats.pilotStressVal, stats.pilotStressMax));
        }

        cols.push({ top: `<span class="la-stats-group">${withShield(hp)}</span>`, bottom, anchor: !!bottom });
    }

    if (view.resources && stats.type === 'mech' && typeof stats.ocSequence === 'string')
    {
        const ocSeq = stats.ocSequence.split(',').map(step => step.trim());
        const ocMax = Math.max(1, ocSeq.length - 1);
        const ocLabel = shortOverchargeTerm(ocSeq[Math.min(stats.overcharge, ocSeq.length - 1)] ?? '—');
        const repairsLabel = stats.repairsMax > 0 ? `${stats.repairs}/${stats.repairsMax}` : stats.repairs;
        cols.push({
            top: stats.hasRepairs ? plateCell(stats.repairs > 0 ? REPAIR_COLOR_CSS : '#aaa', 'cci cci-repair', repairsLabel) : '',
            bottom: plateCell(ocColorCss(stats.overcharge, ocMax), 'cci cci-overcharge', ocLabel),
            anchor: true,
        });
    }

    if (view.resources && stats.type === 'pilot' && stats.hasBond && stats.pilotXpMax > 0)
    {
        const xpColor = stats.pilotXpVal > 0 ? _bondXpColor(actor) : '#888';
        cols.push({ top: '', bottom: plateCell(xpColor, 'mdi mdi-head-cog-outline', `${stats.pilotXpVal}/${stats.pilotXpMax}`), anchor: true });
    }

    const speed = view.profile && stats.type !== 'deployable' ? plateCell('#aaa', 'mdi mdi-arrow-right-bold-hexagon-outline', stats.speed, 'la-stats-move') : '';
    const reaction = view.resources && hasReaction(actor) ? plateCell(stats.reaction ? '#a855f7' : '#aaa', 'cci cci-reaction', stats.reactionText, 'la-stats-reaction') : '';

    if (speed || reaction)
        cols.push({ top: speed, bottom: reaction });

    const burn = vitals && isBurnEnabled() && stats.burn > 0 ? plateCell('#d74242', 'cci cci-burn', stats.burn) : '';
    const infection = vitals && isInfectionEnabled() && stats.infection > 0 ? plateCell('#1a8a3a', 'mdi mdi-biohazard', stats.infection) : '';

    if (burn || infection)
        cols.push({ top: burn, bottom: infection });

    const live = cols.filter(col => col.top || col.bottom);
    if (!live.length)
        return '';

    const folded = !live.some(col => col.anchor);
    const topRow = [];
    const bottomRow = [];
    live.forEach((col, index) =>
    {
        if (folded)
        {
            if (index > 0)
                topRow.push(SEP);

            const parts = [col.top, col.bottom].filter(Boolean);
            topRow.push(parts.length > 1 ? `<span class="la-stats-group la-stat-plate-pair">${parts.join('')}</span>` : parts[0]);
            return;
        }

        if (index > 0)
        {
            topRow.push(col.top ? SEP : EMPTY);
            bottomRow.push(col.bottom ? SEP : EMPTY);
        }

        topRow.push(col.top || EMPTY);
        bottomRow.push(col.bottom || EMPTY);
    });

    const cells = folded ? topRow : [...topRow, ...bottomRow];
    return renderLATemplateSync('tah/plate-stats.html', { columns: topRow.length, cells: cells.join('') });
}

function plateDefenseHtml(stats, view)
{
    const type = stats.type;
    const stat = (url, value) => ({ url, value: String(value) });
    const parts = [];

    if (view.profile)
    {
        parts.push(stat(ICON.armor, stats.armor), stat(ICON.evasion, stats.evasion), stat(ICON.edef, stats.edef));
        if (type === 'mech')
            parts.push(stat(ICON.techAtk, signed(stats.techAtk)));
        if (type !== 'pilot')
            parts.push(stat(ICON.save, stats.save));
        if (type === 'mech' || type === 'npc')
            parts.push(stat(ICON.sensors, stats.sensors));
    }

    let core = null;

    if (view.resources && type === 'mech' && stats.core.hasCore)
    {
        const shown = corePowerDisplay(stats.core);
        core = { color: shown.color, url: ICON.corePwr, label: shown.label };
    }

    if (!parts.length && !core)
        return '';
    return renderLATemplateSync('tah/plate-def.html', { stats: parts, core });
}

function plateHaseHtml(actor, stats)
{
    if (getModuleSetting(SETTING_SHOW_HASE) !== true || (stats.type !== 'mech' && stats.type !== 'npc'))
        return '';

    const sys = actor?.system ?? {};
    const parts = [haseChipCell('H', sys.hull ?? 0), haseChipCell('A', sys.agi ?? 0), haseChipCell('S', sys.sys ?? 0), haseChipCell('E', sys.eng ?? 0)];

    if (stats.type === 'mech')
        parts.push(haseChipCell('G', sys.grit ?? 0, ' la-grit'));
    return renderLATemplateSync('tah/plate-def.html', { hase: true, cells: parts.join('') });
}

function buildPopupDom(token)
{
    const actor = token.actor;
    if (!actor)
        return null;

    const view = hintView(token);
    const stats = getStatsForActor(actor);
    const viewMode = view.name.unknown ? 'unknown' : (game.user.isGM ? 'gm' : 'scanned');
    const docked = isDocked();
    let headerHtml;
    let rowsHtml = '';
    let bodyClass = 'la-stat-hint-body';

    if (docked)
    {
        headerHtml = plateBandHtml(token, view);
        rowsHtml = plateStatsHtml(actor, stats, view) + plateDefenseHtml(stats, view) + (view.profile ? plateHaseHtml(actor, stats) : '') + (view.effects ? plateEffectsHtml(actor) : '');
        bodyClass += ' la-stat-plate';
    }
    else
    {
        const isMechOrNpc = stats.type === 'mech' || stats.type === 'npc';
        headerHtml = buildHeaderHtml(token, view);

        if (!view.profile && !view.resources)
        {
            const vitalRows = buildVitalRowsHtml(stats, view);
            rowsHtml = vitalRows ? `<div class="la-stat-hint-rows">${vitalRows}</div>` : '';
        }
        else if (isMechOrNpc)
            rowsHtml = buildTwoZoneStatsHtml(actor, stats, { showHase: getModuleSetting(SETTING_SHOW_HASE) === true, view });
        else
            rowsHtml = `<div class="la-stat-hint-rows">${buildRevealRowsHtml(actor, stats, { view })}</div>`;
    }

    const extrasHtml = buildExtrasHintHtml(token, actor, view.mask, docked);

    const popup = _popupEl ?? _sparePopup ?? document.createElement('div');
    _sparePopup = null;
    popup.className = 'la-stat-hint-popup';
    const anim = popup.firstElementChild ?? document.createElement('div');
    anim.className = 'la-stat-hint-anim';
    anim.innerHTML = renderLATemplateSync('tah/hint-popup.html', {
        disp: getTokenDispositionInfo(token),
        bodyClass,
        header: headerHtml,
        rows: rowsHtml,
        extras: extrasHtml,
    });
    if (!anim.parentNode)
        popup.appendChild(anim);
    popup.dataset.viewMode = viewMode;
    popup.dataset.tokenId = token.id;
    return { popup, anim };
}

function usableScreenBounds()
{
    const viewW = window.innerWidth;
    let leftEdge = 0;
    let rightEdge = viewW;

    try
    {
        const controls = document.getElementById('controls')
            || document.querySelector('#ui-left')
            || document.querySelector('#scene-controls');

        if (controls)
        {
            const controlsRect = controls.getBoundingClientRect();
            if (controlsRect.width > 0 && controlsRect.right > leftEdge && controlsRect.left < viewW * 0.4)
                leftEdge = controlsRect.right;
        }
    }
    catch
    { /* ignore */ }

    try
    {
        const sidebar = document.getElementById('sidebar')
            || ui?.sidebar?.element
            || document.getElementById('ui-right');

        if (sidebar)
        {
            const sidebarRect = sidebar.getBoundingClientRect();
            if (sidebarRect.width > 0 && sidebarRect.left > viewW * 0.5 && sidebarRect.left < rightEdge)
                rightEdge = sidebarRect.left;
        }
    }
    catch
    { /* ignore */ }

    return { left: leftEdge, right: rightEdge, width: Math.max(0, rightEdge - leftEdge) };
}

function tokenScreenRect(token)
{
    if (!canvas?.stage || !canvas.app?.view || !token)
        return { left: 0, top: 0, right: 0, bottom: 0, w: 0, h: 0, cy: 0 };

    // toGlobal handles pivot/skew that plain stage.position+scale would miss.
    const tokenLocalX = token.x ?? 0;
    const tokenLocalY = token.y ?? 0;
    const tokenLocalW = token.w ?? 0;
    const tokenLocalH = token.h ?? 0;
    // Anchor on the sprite (mesh) when iso has shifted it off the cell; otherwise use the orthogonal cell.
    const meshPos = token.mesh?.position;
    const meshShifted = meshPos && (meshPos.x !== token.position?.x || meshPos.y !== token.position?.y);
    const rectCenterX = meshShifted ? meshPos.x : (tokenLocalX + tokenLocalW / 2);
    const rectCenterY = meshShifted ? meshPos.y : (tokenLocalY + tokenLocalH / 2);
    const halfW = tokenLocalW / 2;
    const halfH = tokenLocalH / 2;
    const topLeft = canvas.stage.toGlobal(new PIXI.Point(rectCenterX - halfW, rectCenterY - halfH));
    const bottomRight = canvas.stage.toGlobal(new PIXI.Point(rectCenterX + halfW, rectCenterY + halfH));
    const view = canvas.app.view;
    const viewRect = view.getBoundingClientRect?.() ?? { left: 0, top: 0, width: view.width, height: view.height };
    // toGlobal yields logical px; renderer.screen is that space (view.width is backing px, off by dpr)
    const screenW = canvas.app.renderer?.screen?.width || viewRect.width;
    const cssScale = screenW > 0 ? (viewRect.width / screenW) : 1;
    const left = viewRect.left + topLeft.x * cssScale;
    const top = viewRect.top + topLeft.y * cssScale;
    const right = viewRect.left + bottomRight.x * cssScale;
    const bottom = viewRect.top + bottomRight.y * cssScale;
    return { left, top, right, bottom, w: right - left, h: bottom - top, cy: (top + bottom) / 2 };
}

// Right-by-default. Flips only when the right side cannot show even half.
function computePlaceRight(token, popupScreenW)
{
    if (!canvas?.stage || !token)
        return true;

    const rect = tokenScreenRect(token);
    const bounds = usableScreenBounds();
    const gap = ANCHOR_GAP * getHintScale();
    const rightSpace = bounds.right - rect.right;
    const leftSpace = rect.left - bounds.left;
    const rightAcceptable = rightSpace >= (popupScreenW / 2 + gap);
    const leftFits = leftSpace >= (popupScreenW + gap);

    if (rightAcceptable)
        return true;
    if (leftFits)
        return false;
    return true;
}

function clearTerrainLift()
{
    const classes = document.body.classList;
    if (classes.contains('la-stat-dock-open'))
        classes.remove('la-stat-dock-open');
}

function setPlayersFold(fold)
{
    const classes = document.body.classList;
    const changing = classes.contains(PLAYERS_FOLD_CLASS) !== fold;

    if (!changing && !fold)
        return 0;

    const lists = [...document.querySelectorAll(PLAYERS_FOLD_LISTS)];
    let drop = 0;

    if (fold)
    {
        for (const list of lists)
        {
            const style = getComputedStyle(list);
            drop += list.getBoundingClientRect().height + (Number.parseFloat(style.marginTop) || 0) + (Number.parseFloat(style.marginBottom) || 0);
        }
    }

    if (!changing)
        return drop;

    const heights = lists.map(list => list.scrollHeight);

    for (const [index, list] of lists.entries())
    {
        list.style.maxHeight = `${heights[index]}px`;
        list.style.overflow = 'hidden';
    }

    document.body.getBoundingClientRect();
    classes.toggle(PLAYERS_FOLD_CLASS, fold);

    if (!fold)
    {
        setTimeout(() =>
        {
            if (classes.contains(PLAYERS_FOLD_CLASS))
                return;

            for (const list of lists)
            {
                list.style.maxHeight = '';
                list.style.overflow = '';
            }
        }, DOCK_TRANSITION_MS + 40);
    }

    return drop;
}

function clearDockOpen()
{
    clearTerrainLift();
    setPlayersFold(false);
}

function terrainViewerBottom()
{
    const viewer = document.getElementById('tht_terrainStackViewer');
    const viewerRect = viewer?.getBoundingClientRect();

    if (!viewer || !viewerRect?.height)
        return null;

    const transform = getComputedStyle(viewer).transform;
    const shift = transform && transform !== 'none' ? new DOMMatrixReadOnly(transform).m42 : 0;
    return viewerRect.bottom - shift;
}

function liftTerrainViewer(pendingDrop = 0)
{
    const body = document.body;
    const viewer = document.getElementById('tht_terrainStackViewer');

    if (!_popupEl || !viewer || !isDocked())
    {
        clearTerrainLift();
        return;
    }

    const naturalBottom = (terrainViewerBottom() ?? (document.getElementById('players')?.getBoundingClientRect().top ?? 0)) + pendingDrop;
    const lift = Math.max(0, Math.ceil(naturalBottom - _popupEl.getBoundingClientRect().top + TERRAIN_GAP));

    let liftStyle = document.getElementById('la-stat-dock-lift');

    if (!liftStyle)
    {
        liftStyle = document.createElement('style');
        liftStyle.id = 'la-stat-dock-lift';
        document.head.append(liftStyle);
    }

    const liftRule = `#tht_terrainStackViewer { --la-stat-dock-lift: ${lift}px; }`;
    if (liftStyle.textContent !== liftRule)
        liftStyle.textContent = liftRule;
    body.classList.toggle('la-stat-dock-open', lift > 0);
}

function placeDocked()
{
    const drop = setPlayersFold(true);
    const playersRect = document.getElementById('players')?.getBoundingClientRect();
    const left = playersRect?.width ? playersRect.left : DOCK_MARGIN;
    let bottom = playersRect?.height ? playersRect.top + drop - TERRAIN_GAP : window.innerHeight - DOCK_BOTTOM_GAP;
    const height = _popupEl.offsetHeight || 0;
    const measureBar = document.getElementById('la-measure-toolbar');

    if (measureBar?.classList.contains('la-show'))
    {
        const barRect = measureBar.getBoundingClientRect();
        const dockRight = left + (_popupEl.offsetWidth || 0);

        if (left < barRect.right && dockRight > barRect.left)
            bottom = Math.min(bottom, barRect.top - DOCK_MARGIN);
    }

    const pixelRatio = window.devicePixelRatio || 1;
    const snap = (value) => Math.round(value * pixelRatio) / pixelRatio;
    _popupEl.style.left = `${snap(left)}px`;
    _popupEl.style.top = `${snap(bottom - height)}px`;
    _popupEl.style.setProperty('--la-hint-slide-from', `${-SLIDE_OFFSET}px`);
    liftTerrainViewer(drop);
}

function scaledPopupWidth(fallback)
{
    _popupEl.style.setProperty('--la-hint-scale', String(getHintScale()));
    return _popupEl.offsetWidth || fallback;
}

function applyPosition(token)
{
    if (!_popupEl || !token || token.destroyed)
        return;

    const hintScale = getHintScale();
    _popupEl.style.setProperty('--la-hint-scale', String(hintScale));

    if (isDocked())
    {
        placeDocked();
        return;
    }

    const rect = tokenScreenRect(token);
    const anchorX = _placeRight ? rect.right : rect.left;
    const anchorY = rect.cy;
    const popupW = _popupEl.offsetWidth || 0;
    const popupH = _popupEl.offsetHeight || 0;

    if (_placeRight)
    {
        _popupEl.style.left = `${anchorX + ANCHOR_GAP * hintScale}px`;
        _popupEl.style.top = `${anchorY - popupH / 2}px`;
        _popupEl.style.setProperty('--la-hint-slide-from', `${SLIDE_OFFSET}px`);
    }
    else
    {
        _popupEl.style.left = `${anchorX - ANCHOR_GAP * hintScale - popupW}px`;
        _popupEl.style.top = `${anchorY - popupH / 2}px`;
        _popupEl.style.setProperty('--la-hint-slide-from', `${-SLIDE_OFFSET}px`);
    }
}

function clearDelay()
{
    if (_delayTimer)
    {
        clearTimeout(_delayTimer); _delayTimer = null;
    }
}

function clearOutTimer()
{
    if (_outTimer)
    {
        clearTimeout(_outTimer); _outTimer = null;
    }
}

function shouldShowHintFor(token)
{
    if (!isEnabled())
        return false;
    if (!token?.actor)
        return false;
    if (!isLancerCombatant(token.actor))
        return false;
    if (token.controlled && !showForControlled())
        return false;
    if (isCombatOnly() && !isTokenInCombat(token))
        return false;
    if (!isTokenVisible(token))
        return false;
    return true;
}

function destroyPopup()
{
    clearOutTimer();
    clearTimeout(_showTimer);
    _showTimer = null;
    _stopTahWatch();
    clearDockOpen();

    if (_popupEl)
    {
        _popupEl.remove();
        _animEl.replaceChildren();
        _sparePopup = _popupEl;
    }

    _popupEl = null;
    _animEl = null;
}

export function forceHideStatHint()
{
    forceHide();
}

function forceHide()
{
    clearDelay();
    destroyPopup();
    _state = 'idle';
    _currentTokenId = null;
    _currentToken = null;
}

// hoverToken only fires over the canvas, so cursor sliding onto #la-hud leaks the popup.
function _startTahWatch()
{
    if (_tahWatch)
        return;

    _tahWatch = (ev) =>
    {
        if (ev.target?.closest?.('#la-hud'))
            _hideOnTahEnter();
    };

    document.addEventListener('mouseover', _tahWatch, true);
}

function _stopTahWatch()
{
    if (!_tahWatch)
        return;
    document.removeEventListener('mouseover', _tahWatch, true);
    _tahWatch = null;
}

function _hideOnTahEnter()
{
    if (_state === 'idle' || _state === 'out')
        return;

    if (_state === 'delay')
    {
        clearDelay();
        _state = 'idle';
        _currentTokenId = null;
        _stopTahWatch();
        return;
    }

    _state = 'out';
    animateOut(() =>
    {
        if (_state === 'out')
        {
            _state = 'idle';
            _currentTokenId = null;
            _currentToken = null;
        }

        _stopTahWatch();
    });
}

function showFor(token)
{
    destroyPopup();
    const built = buildPopupDom(token);
    if (!built)
        return;
    _popupEl = built.popup;
    _animEl = built.anim;
    document.body.appendChild(_popupEl);
    _currentToken = token;
    fitPlateName();

    if (!isDocked())
        _placeRight = computePlaceRight(token, scaledPopupWidth(200));
    applyPosition(token);

    _state = 'in';
    playUiSound('details');
    _startTahWatch();
    void _animEl.offsetWidth;
    _animEl.classList.add('la-show');
    panPlateName();
    _showTimer = setTimeout(() =>
    {
        _showTimer = null;
        if (_state === 'in')
            _state = 'visible';
    }, 240);
}

function startHover(token)
{
    if (!shouldShowHintFor(token))
        return;
    clearDelay();

    if (_state === 'visible' && _currentTokenId && _currentTokenId !== token.id)
    {
        animateOut(() =>
        {
            _state = 'idle';
            _currentTokenId = token.id;
            scheduleShow(token);
        });
        return;
    }

    if ((_state === 'in' || _state === 'visible') && _currentTokenId === token.id)
        return;
    _currentTokenId = token.id;
    scheduleShow(token);
}

function scheduleShow(token)
{
    clearDelay();
    const delay = getDelayMs();
    _state = 'delay';
    _delayTimer = setTimeout(() =>
    {
        _delayTimer = null;
        if (_currentTokenId !== token.id)
            return;

        if (!shouldShowHintFor(token))
        {
            _state = 'idle';
            _currentTokenId = null;
            return;
        }

        showFor(token);
    }, delay);
}

function animateOut(done)
{
    clearOutTimer();
    clearTimeout(_showTimer);
    _showTimer = null;

    if (!_animEl || !_popupEl)
    {
        done?.(); return;
    }

    _animEl.classList.remove('la-show');
    clearDockOpen();
    _outTimer = setTimeout(() =>
    {
        _outTimer = null;
        destroyPopup();
        done?.();
    }, 220);
}

function endHover(token)
{
    if (_currentTokenId !== token?.id)
        return;
    clearDelay();

    if (_state === 'delay')
    {
        _state = 'idle';
        _currentTokenId = null;
        return;
    }

    if (!_popupEl)
    {
        _state = 'idle';
        _currentTokenId = null;
        return;
    }

    _state = 'out';
    playUiSound('details');
    animateOut(() =>
    {
        if (_state === 'out')
        {
            _state = 'idle';
            _currentTokenId = null;
            _currentToken = null;
        }
    });
}

function fitPlateName()
{
    const name = _popupEl?.querySelector('.la-stat-plate-nm');
    if (!(name instanceof HTMLElement))
        return;

    let size = parseFloat(getComputedStyle(name).fontSize);

    while (name.scrollWidth > name.clientWidth && size > PLATE_NAME_MIN_PX)
    {
        size = Math.max(PLATE_NAME_MIN_PX, size - 0.5);
        name.style.fontSize = `${size}px`;
    }
}

function panPlateName()
{
    const name = _popupEl?.querySelector('.la-stat-plate-nm');
    const text = name?.firstElementChild;

    if (!(name instanceof HTMLElement) || !(text instanceof HTMLElement) || name.scrollWidth <= name.clientWidth)
        return;
    name.classList.add('la-panning');
    const overflow = text.offsetWidth - name.clientWidth;

    if (overflow <= 0)
    {
        name.classList.remove('la-panning');
        return;
    }

    const travel = Math.min(2000, Math.max(500, overflow * 20));
    const total = PLATE_PAN_DELAY_MS + travel + PLATE_PAN_HOLD_MS;

    const pan = text.animate([
        { transform: 'translateX(0)', offset: 0 },
        { transform: 'translateX(0)', offset: PLATE_PAN_DELAY_MS / total },
        { transform: `translateX(${-overflow}px)`, offset: (PLATE_PAN_DELAY_MS + travel) / total },
        { transform: `translateX(${-overflow}px)`, offset: 1 },
    ], { duration: total, iterations: 1, easing: 'linear' });

    pan.finished
        .catch(() => null)
        .then(() => name.classList.remove('la-panning'));
}

function rebuildIfVisible(actor)
{
    if (!actor || _state !== 'visible' || !_popupEl || !_currentTokenId)
        return;

    const token = canvas?.tokens?.get(_currentTokenId);
    if (!token || token.actor?.uuid !== actor.uuid)
        return;

    // Preserve la-show so the swap doesn't replay the slide-in animation.
    const wasShown = _animEl.classList.contains('la-show');
    if (!buildPopupDom(token))
        return;

    if (wasShown)
        _animEl.classList.add('la-show');
    fitPlateName();
    if (!isDocked())
        _placeRight = computePlaceRight(token, scaledPopupWidth(200));
    applyPosition(token);
}

export function registerTokenStatHintSettings()
{
    game.settings.register(MODULE_ID, SETTING_ENABLED, {
        scope: 'world',
        config: false,
        type: Boolean,
        default: true,
        onChange: () => syncDockedClass(),
    });
    game.settings.register(MODULE_ID, SETTING_DELAY_MS, {
        scope: 'world',
        config: false,
        type: Number,
        default: 500,
        range: { min: 0, max: 2000, step: 50 },
    });
    game.settings.register(MODULE_ID, SETTING_SCALE, {
        scope: 'world',
        config: false,
        type: Number,
        default: 1,
        range: { min: 0.5, max: 2, step: 0.05 },
        onChange: () =>
        {
            if (_currentToken)
                applyPosition(_currentToken);
        },
    });
    game.settings.register(MODULE_ID, SETTING_PLACEMENT, {
        name: 'LA.settings.tokenStatHintPlacement.name',
        hint: 'LA.settings.tokenStatHintPlacement.hint',
        scope: 'client',
        config: false,
        type: String,
        choices: {
            token: 'LA.settings.tokenStatHintPlacement.choices.token',
            zoom: 'LA.settings.tokenStatHintPlacement.choices.zoom',
            docked: 'LA.settings.tokenStatHintPlacement.choices.docked',
        },
        default: 'docked',
        onChange: () =>
        {
            forceHide();
            syncDockedClass();
        },
    });
    game.settings.register(MODULE_ID, SETTING_EFFECTS_MODE, {
        scope: 'client',
        config: false,
        type: String,
        default: 'names',
        choices: { icons: 'Icons', names: 'Names' },
        onChange: () => forceHide(),
    });
    game.settings.register(MODULE_ID, SETTING_SHOW_CONTROLLED, {
        scope: 'world',
        config: false,
        type: Boolean,
        default: true,
    });
    game.settings.register(MODULE_ID, SETTING_COMBAT_ONLY, {
        scope: 'world',
        config: false,
        type: Boolean,
        default: false,
    });
    game.settings.register(MODULE_ID, SETTING_LABEL_MODE, {
        scope: 'world',
        config: false,
        type: String,
        default: LABEL_SCAN,
        choices: {
            [LABEL_ACTOR]: 'Always show name',
            [LABEL_SCAN]: 'Tied to scan (shows UNKNOWN until scanned)',
        },
    });
    game.settings.register(MODULE_ID, SETTING_UNKNOWN_LABEL, {
        scope: 'world',
        config: false,
        type: String,
        default: 'UNKNOWN',
    });
    game.settings.register(MODULE_ID, SETTING_HIDE_CLASS_UNKNOWN, {
        scope: 'world',
        config: false,
        type: Boolean,
        default: false,
    });
    game.settings.register(MODULE_ID, SETTING_HIDE_CURRENT_ON_SCAN, {
        scope: 'world',
        config: false,
        type: Boolean,
        default: false,
    });
    game.settings.register(MODULE_ID, SETTING_HIDE_CURRENT_FROM_ALLIES, {
        scope: 'world',
        config: false,
        type: Boolean,
        default: false,
    });
    game.settings.register(MODULE_ID, SETTING_HIDE_CURRENT_FROM_PLAYERS, {
        scope: 'world',
        config: false,
        type: Boolean,
        default: false,
    });
    game.settings.register(MODULE_ID, SETTING_SHOW_HASE, {
        scope: 'world',
        config: false,
        type: Boolean,
        default: true,
    });
}

export function initTokenStatHint()
{
    syncDockedClass();
    Hooks.on('hoverToken', (token, hovered) =>
    {
        if (!token?.actor)
            return;
        if (hovered)
            startHover(token);
        else
            endHover(token);
    });

    Hooks.on('controlToken', (token, controlled) =>
    {
        if (controlled && _currentTokenId === token?.id && !showForControlled())
            forceHide();
    });

    Hooks.on('deleteToken', (tokenDoc) =>
    {
        if (_currentTokenId === tokenDoc?.id)
            forceHide();
    });

    Hooks.on('canvasTearDown', () =>
    {
        forceHide();
        _sparePopup = null;
        clearIntelCache();
    });


    Hooks.on('updateToken', (tokenDoc) =>
    {
        if (_currentTokenId !== tokenDoc?.id)
            return;

        const token = canvas?.tokens?.get(tokenDoc.id);
        if (!token)
            return;
        _currentToken = token;
        applyPosition(token);
    });

    if (!_hookedPan)
    {
        _hookedPan = true;
        Hooks.on('canvasPan', () =>
        {
            if (!_popupEl || !_currentToken || isDocked())
                return;
            _placeRight = computePlaceRight(_currentToken, scaledPopupWidth(0));
            applyPosition(_currentToken);
        });
        Hooks.on('collapseSidebar', () =>
        {
            if (!_popupEl || !_currentToken)
                return;
            _placeRight = computePlaceRight(_currentToken, scaledPopupWidth(0));
            applyPosition(_currentToken);
        });
        Hooks.on('renderSidebar', () =>
        {
            if (!_popupEl || !_currentToken)
                return;
            _placeRight = computePlaceRight(_currentToken, scaledPopupWidth(0));
            applyPosition(_currentToken);
        });
    }

    if (!_hookedActorUpdate)
    {
        _hookedActorUpdate = true;
        Hooks.on('updateActor', (actor) =>
        {
            if (!isEnabled())
                return;
            rebuildIfVisible(actor);
        });

        for (const hook of /** @type {const} */ (['createActiveEffect', 'updateActiveEffect', 'deleteActiveEffect']))
        {
            Hooks.on(hook, (effect) =>
            {
                if (isEnabled() && (isDocked() || effect?.statuses?.has(DATALINKED_STATUS)))
                    rebuildIfVisible(effect?.parent);
            });
        }

        for (const hook of /** @type {const} */ (['createSetting', 'updateSetting', 'deleteSetting']))
        {
            Hooks.on(hook, setting =>
            {
                if (setting.key?.startsWith(`${MODULE_ID}.intel.`))
                    rebuildIfVisible(_currentToken?.actor);
            });
        }
    }
}
