// Shared targeting machinery for the roll HUDs (attack accdiff + damage). Each HUD's
// injector locates/creates its row, then buildTargetingUI installs the full system.

import {
    pickSingleTargetToggle, isSingleTargetPickerActive, cancelSingleTargetPicker,
    pickAreaTargetToggle, isAreaPickerActive, cancelAreaPicker,
    clearSingleTargetShape, clearAreaTargetShape,
    rangePulse, RANGE_PULSE_PRIORITY, RANGE_GLOW,
} from '../interactive/canvas.js';
import { firstKeyFor, eventMatchesKeybind } from '../interactive/keybindings.js';
import { localize } from '../tools/string-utils.js';
import { htmlToElement } from '../tools/dom-utils.js';
import { renderLATemplateSync } from '../tools/template-utils.js';
import { getModuleSetting } from '../tools/settings-utils.js';
import { rollHitCritChance } from '../interactive/canvas-helpers.js';
import { getMaxItemRanges_WithBonus } from '../tools/misc-tools.js';
import { getItemAreaRanges_WithBonus, weaponPulseRange, thrownValue, shapeSpecFromRanges, getSensorRange_WithBonus, weaponIgnoresLineOfSight } from '../tools/weapon-bonus-utils.js';
import { isActorScannedForUser } from '../tools/scan-lookup.js';
import { playUiSound } from '../tah/sound.js';
import { usesLineOfSight } from '../tah/hover.js';
import { getSettingEnabled } from '../setup/settings-register.js';
import { setPickerTargetCursor } from '../interactive/tools/advancedMeasure.js';
import { isWeaponItem } from '../utils/lancer-token.js';
import { isVerticalConeAim, coneAimReach } from '../interactive/area-geometry.js';

// Who sees the target-info labels (hit chance / damage range): 'off' | 'gm' | 'all'.
export function targetInfoAllowed()
{
    let mode = 'gm';
    mode = getModuleSetting('targetInfoDisplay') ?? 'gm';
    return mode === 'all' || (mode === 'gm' && !!game.user?.isGM);
}

// Shown in place of a stat-derived chance when the viewer hasn't scanned the target.
export const UNKNOWN_CHANCE = { label: '??%', fill: 0x9e9e9e };

// Stat-derived labels (hit %, save %, contest %) read target defenses, so players only get them on owned or scanned actors.
export function targetInfoAllowedFor(actor)
{
    if (!targetInfoAllowed())
        return false;
    if (game.user?.isGM)
        return true;
    if (!actor)
        return false;
    if (actor.isOwner)
        return true;
    return isActorScannedForUser(actor, game.user);
}

export function chanceLabelsOn()
{
    return getModuleSetting('haseChanceLabels') === true;
}

const HASE_PATHS = { HULL: 'system.hull', AGI: 'system.agi', SYS: 'system.sys', ENG: 'system.eng', GRIT: 'system.grit' };

export function haseSuccessChance(actor, skill, dc, { netAcc = 0, applyStatuses = true } = {})
{
    const key = String(skill ?? '').toUpperCase();
    // npc grit rolls off tier
    const path = (key === 'GRIT' && actor?.type === 'npc') ? 'system.tier' : HASE_PATHS[key];

    if (!path || !actor?.system)
        return null;
    if (actor.statuses?.has?.('stunned') && (key === 'HULL' || key === 'AGI'))
        return { hit: 0, crit: 0 };

    const stat = Number(foundry.utils.getProperty(actor, path)) || 0;
    let acc = netAcc;

    if (applyStatuses)
    {
        if (actor.statuses?.has?.('impaired'))
            acc -= 1;
        if (actor.statuses?.has?.('bolster'))
            acc += 2;
    }

    const { hit } = rollHitCritChance(stat, acc, Math.max(1, Number(dc) || 10));
    return { hit, crit: 0 };
}

// P(A's total beats B's total), from the two CDFs; netAcc applies to A only.
export function contestWinChance(actorA, skillA, actorB, skillB, { netAcc = 0, winTies = false } = {})
{
    if (!haseSuccessChance(actorA, skillA, 10, { netAcc, applyStatuses: false })
        || !haseSuccessChance(actorB, skillB, 10, { netAcc: 0, applyStatuses: false }))
        return null;

    const successChanceA = (dc) => haseSuccessChance(actorA, skillA, dc, { netAcc, applyStatuses: false })?.hit ?? 0;
    const successChanceB = (dc) => haseSuccessChance(actorB, skillB, dc, { netAcc: 0, applyStatuses: false })?.hit ?? 0;
    let win = 0;
    // totals below the lowest tracked DC (difficulty dice can push under 1) collapse into one bucket
    const pLow = 1 - successChanceB(1);

    if (pLow > 0)
        win += pLow * successChanceA(1);

    for (let total = 1; total <= 46; total++)
    {
        const pB = successChanceB(total) - successChanceB(total + 1);
        if (pB > 0)
            win += pB * successChanceA(winTies ? total : total + 1);
    }

    return { hit: win, crit: 0 };
}

// Returns {val,type,canSwitch}. canSwitch when both Range and Threat differ (then useThreat picks); else larger wins, Range on ties.
async function resolveWeaponRange(state, useThreat = false)
{
    if (isTechAttack(state))
        return { val: sensorRange(state.actor), type: 'Sensors', canSwitch: false };

    const item = state.data?.lancerItem ?? state.item;
    const targeting = state.la_extraData?.laTargeting;

    if (!item && targeting?.rangeType)
        return { val: Number(targeting.range) || 0, type: targeting.rangeType, canSwitch: false };

    const thrown = !!state.data?.acc_diff?.weapon?.thrown;
    const throwDist = throwDistance(item);

    if (thrown && throwDist > 0)
        return { val: throwDist, type: 'Throw', canSwitch: false };

    const ranges = await getMaxItemRanges_WithBonus(item, state.actor);
    const rangeVal = ranges.Range ?? 0;
    const threatVal = ranges.Threat ?? 0;
    const canSwitch = rangeVal > 0 && threatVal > 0 && rangeVal !== threatVal;

    if (canSwitch)
    {
        return useThreat
            ? { val: threatVal, type: 'Threat', canSwitch: true }
            : { val: rangeVal, type: 'Range', canSwitch: true };
    }

    return threatVal > rangeVal
        ? { val: threatVal, type: 'Threat', canSwitch: false }
        : { val: rangeVal, type: 'Range', canSwitch: false };
}

// tg_thrown tag value, 0 if not throwable.
function throwDistance(lancerItem)
{
    return thrownValue(lancerItem?.system?.active_profile?.all_tags || lancerItem?.system?.tags || []);
}

function castRangeKey(resolved)
{
    return resolved.type === 'Threat' ? 'Threat' : 'Range';
}

// AoE ranges on the weapon → [{ type:'Blast'|'Burst'|'Cone'|'Line', val:number }].
export function aoeRanges(lancerItem)
{
    return getItemAreaRanges_WithBonus(lancerItem);
}

function sensorRange(actor)
{
    return actor?.type === 'pilot' ? 5 : getSensorRange_WithBonus(actor);
}

function isTechAttack(state)
{
    const lancerItem = state?.data?.lancerItem ?? state?.data?.acc_diff?.lancerItem;
    if (lancerItem)
        return !isWeaponItem(lancerItem);

    const title = String(state?.data?.title ?? '').toLowerCase();
    return title === 'tech attack' || title.includes('tech');
}

function readToggles($form)
{
    // Missing checkbox → default on for elevation/auto, off for propagation.
    return {
        elevationAware: $form.find('.la-tg-elev').prop('checked') !== false,
        autoElevation: $form.find('.la-tg-autoelev').prop('checked') !== false,
        propagation: !!$form.find('.la-tg-prop').prop('checked'),
        los: $form.find('.la-tg-los').prop('checked') !== false,
    };
}

export const targetingSectionHtml = () => renderLATemplateSync('activations/target-section.html');
const shapeSwitchHtml = () => renderLATemplateSync('targeting/icon-button.html', { className: 'la-accdiff-shape-switch', title: 'Shape / Size / Range', icon: 'fas fa-draw-polygon' });
const rangeSwitchHtml = () => renderLATemplateSync('targeting/icon-button.html', { className: 'la-accdiff-range-switch', title: 'Toggle Range / Threat', icon: 'fas fa-arrow-right-arrow-left', hidden: true });
const resetButtonHtml = () => renderLATemplateSync('targeting/icon-button.html', { className: 'la-bas-reset', title: 'Reset to weapon range', icon: 'fas fa-rotate-left' });
const HINT_HTML = '<div class="la-accdiff-hint" style="display:none;"></div>';
const TARGET_HINT = '⇧ multi-targets · Right-click / Esc cancels';

const targetButtonHtml = (label, labelled = true) => renderLATemplateSync('targeting/target-button.html', { label, labelled });

function shapeLabel(shape)
{
    if (shape?.pattern && shape.pattern !== 'target')
        return `${shape.pattern[0].toUpperCase() + shape.pattern.slice(1)} ${Math.max(1, Number(shape.size) || 1)}`;
    return shape?.range > 0 ? `Range ${shape.range}` : 'Target';
}

function areaHint(pattern)
{
    const keyLabel = (id) => (firstKeyFor(id) || '').replace(/^Key/, '');
    const tiltHint = pattern === 'line' || pattern === 'cone' ? ` · ${keyLabel('lineTiltDown')}/${keyLabel('lineTiltUp')}: ${pattern === 'cone' ? 'down/up' : 'tilt'}` : '';
    const aimHint = pattern === 'cone' || pattern === 'line' ? 'Drag: aim · ' : '';
    return `${aimHint}⇧ stack shapes · ${keyLabel('elevationDown')}/${keyLabel('elevationUp')}: elevation${tiltHint} · ${keyLabel('resetShape')}: reset · ${keyLabel('toggleSideView')}: side view · Right-click / Esc cancels`;
}

function toggleRowHtml(weapon)
{
    return renderLATemplateSync('targeting/toggle-row.html', {
        elevation: { label: localize('LA.measure.toggle.elevation'), hint: localize('LA.measure.toggle.elevationHint'), checked: getModuleSetting('tah.areaElevationAware', true) },
        terrain: { label: localize('LA.measure.toggle.terrain'), hint: localize('LA.measure.toggle.terrainHint') },
        spread: { label: localize('LA.measure.toggle.spread'), hint: localize('LA.measure.toggle.spreadHint'), checked: getModuleSetting('areaSpread', false) && !weaponIgnoresLineOfSight(weapon) },
        los: getSettingEnabled('rangePulseLos'),
    });
}

function injectToggleRow($form, $row, weapon = null)
{
    if ($form.find('.la-accdiff-area-toggles').length)
        return;

    const toggleRow = htmlToElement(toggleRowHtml(weapon));

    const $section = $row.closest('.accdiff-grid__section');
    if ($section.length)
        $section.append(toggleRow);
    else
        $row.after(toggleRow);
}

// Elevation / propagation only bite on areas; a single-target pick keeps the Line of sight toggle alone.
function syncAreaToggles($form, isArea)
{
    const $row = $form.find('.la-accdiff-area-toggles');
    if (!$row.length)
        return;
    $row.find('.la-tg-area-lbl').toggle(!!isArea);
    $row.toggle(!!isArea || $row.find('.la-tg-los').length > 0);
}

// The pulse reads state.__laLosPulse and redraws on the hook, so the toggle has to write both.
function bindLosToggle($form, state, onChange)
{
    $form.find('.la-tg-los').prop('checked', state.__laLosPulse !== false).off('change.laLos').on('change.laLos', function ()
    {
        state.__laLosPulse = /** @type {HTMLInputElement} */ (this).checked;
        Hooks.callAll('lancer-automations.attackRangeMode', state);
        onChange?.();
    });
}

// Shortcut hint shown below the buttons only while a picker is active.
function ensureHint($form, $row)
{
    let $hint = $form.find('.la-accdiff-hint');

    if (!$hint.length)
    {
        $hint = $(htmlToElement(HINT_HTML));
        const $section = $row.closest('.accdiff-grid__section');
        if ($section.length)
            $section.append($hint);
        else
            $row.after($hint);
    }

    return $hint;
}

let _cardToggle = null;

export function toggleCardTargeting()
{
    if (!_cardToggle || !document.querySelector('.la-accdiff-target-button'))
        return false;
    _cardToggle();
    return true;
}

// Own listener: a focused button inside the card form mutes every registered keybinding.
let _cardKeyBound = false;

function bindCardTargetingKey()
{
    if (_cardKeyBound)
        return;
    _cardKeyBound = true;
    document.addEventListener('keydown', (event) =>
    {
        if (event.repeat || !eventMatchesKeybind(event, 'cardTargeting'))
            return;
        if (!toggleCardTargeting())
            return;
        event.preventDefault();
        event.stopPropagation();
    }, true);
}

export async function buildTargetingUI(state, $form, $row, { weapon = null, aoe = [], hitChanceForFactory = () => null, hudHasTargets = null, autoStart = 'setting', pulseOwner = null } = {})
{
    // pulseOwner: range pulse shown only while a picker from this HUD is running
    let lastPickRange = 0;

    const pulseLos = () => usesLineOfSight(null, weapon, null) && readToggles($form).los;
    const pulseGlow = () => state.__laPulseGlow ?? (weapon ? RANGE_GLOW.weapon : RANGE_GLOW.manual);

    const setPickPulse = (rangeVal) =>
    {
        if (!pulseOwner)
            return;
        lastPickRange = rangeVal;
        const token = state.actor?.getActiveTokens?.()[0] ?? null;
        if (token && rangeVal > 0)
            rangePulse.setRange(pulseOwner, { token, range: rangeVal, includeSelf: true, priority: RANGE_PULSE_PRIORITY.ATTACK_CARD, glowColor: pulseGlow(), los: pulseLos() });
        else
            rangePulse.clear(pulseOwner);
    };

    let lastConeAimPulse = null;

    const setConeAimPulse = (aim, flatReach, size) =>
    {
        lastConeAimPulse = { aim, flatReach, size };
        const token = state.actor?.getActiveTokens?.()[0] ?? null;
        const reach = coneAimReach(flatReach, size, aim);

        if (!token || !isVerticalConeAim(aim))
            rangePulse.clear(CONE_AIM_PULSE_OWNER);
        else if (reach > 0)
            rangePulse.setRange(CONE_AIM_PULSE_OWNER, { token, range: reach, includeSelf: true, priority: RANGE_PULSE_PRIORITY.INTERACTIVE, glowColor: pulseGlow(), los: pulseLos() });
        else
            rangePulse.set(CONE_AIM_PULSE_OWNER, { priority: RANGE_PULSE_PRIORITY.INTERACTIVE, build: () => null, signature: 'none' });
    };

    const clearPickPulse = () =>
    {
        lastConeAimPulse = null;
        rangePulse.clear(CONE_AIM_PULSE_OWNER);
        if (pulseOwner)
            rangePulse.clear(pulseOwner);
    };

    const refreshPickPulse = () =>
    {
        if (pulseOwner && rangePulse.has(pulseOwner))
            setPickPulse(lastPickRange);
        if (lastConeAimPulse && rangePulse.has(CONE_AIM_PULSE_OWNER))
            setConeAimPulse(lastConeAimPulse.aim, lastConeAimPulse.flatReach, lastConeAimPulse.size);
    };

    if (aoe.length)
    {
        // Replace the native template buttons with our cardless AoE pickers.
        $row.empty();
        const caster = () => state.actor?.getActiveTokens?.()[0] ?? null;
        $row.css({ justifyContent: 'center', alignItems: 'center', position: 'relative' });
        const $shapeToggle = $(htmlToElement(shapeSwitchHtml()));
        $row.append($shapeToggle);

        // hang the toggle off the left edge of the (centered) button group
        const positionShapeToggle = () =>
        {
            requestAnimationFrame(() =>
            {
                const buttons = $row.find('.la-accdiff-target-button').toArray();
                if (!buttons.length)
                    return;

                const firstRect = buttons[0].getBoundingClientRect();
                const lastRect = buttons[buttons.length - 1].getBoundingClientRect();
                const half = Math.round((lastRect.right - firstRect.left) / 2) + 1;
                $shapeToggle.css('right', `calc(50% + ${half}px)`);
            });
        };

        const resolved = await resolveWeaponRange(state);
        const firstAoe = aoe[0];
        state.__laAttackShapeDefaults = shapeSpecFromRanges([{ type: castRangeKey(resolved), val: resolved.val }, firstAoe]);
        state.__laAttackShape = state.__laAttackShape ?? { ...state.__laAttackShapeDefaults };

        // while the strip is open it drives every button; closed = native per-pattern behavior
        const stripDrives = () => !!state.__laAttackShapeVisible;
        let pickerRun = null;
        let $lastActive = null;

        const launchStripPicker = ($activeBtn, keepExisting = false) =>
        {
            const $hint = ensureHint($form, $row);
            const shape = state.__laAttackShape ?? state.__laAttackShapeDefaults;
            const isArea = !!shape.pattern && shape.pattern !== 'target';

            $hint.text(isArea ? areaHint(shape.pattern) : TARGET_HINT).stop(true, true).slideDown(120);
            $lastActive = $activeBtn;
            $activeBtn.addClass('la-targeting-active');
            setPickPulse(shapeReach(shape));
            setPickerTargetCursor(true);
            pickerRun = (async () =>
            {
                try
                {
                    if (isArea)
                    {
                        await pickAreaTargetToggle(caster(), {
                            pattern: shape.pattern,
                            areaRange: Math.max(1, Number(shape.size) || 1),
                            keepExisting,
                            getToggles: () => readToggles($form),
                            hitChanceFor: hitChanceForFactory(state),
                            castRange: shapeReach(shape) > 0 ? shapeReach(shape) : -1,
                            startAtCaster: true,
                            onConeAim: (aim) => setConeAimPulse(aim, shapeReach(shape), shape.size),
                            rangeGlow: pulseGlow(),
                            originRange: shape.range,
                        });
                    }
                    else
                    {
                        await pickSingleTargetToggle(caster(), {
                            hitChanceFor: hitChanceForFactory(state),
                            range: shape.range > 0 ? shape.range : null,
                            includeSelf: true,
                        });
                    }
                }
                finally
                {
                    $hint.stop(true, true).slideUp(120);
                    $activeBtn.removeClass('la-targeting-active');
                    clearPickPulse();
                    setPickerTargetCursor(false);
                }
            })();
            return pickerRun;
        };

        const launchAoePicker = ($aoeBtn, aoeRange, keepExisting = false) =>
        {
            const pattern = aoeRange.type.toLowerCase();
            const $hint = ensureHint($form, $row);
            $hint.text(areaHint(pattern)).stop(true, true).slideDown(120);
            $lastActive = $aoeBtn;
            $aoeBtn.addClass('la-targeting-active');
            setPickerTargetCursor(true);
            pickerRun = (async () =>
            {
                try
                {
                    const weaponRange = await resolveWeaponRange(state);
                    const castReach = weaponPulseRange({ [castRangeKey(weaponRange)]: weaponRange.val, [aoeRange.type]: aoeRange.val });
                    const castRange = castReach > 0 ? castReach : -1;
                    setPickPulse(castRange);
                    await pickAreaTargetToggle(caster(), {
                        pattern,
                        areaRange: aoeRange.val,
                        size: 1,
                        keepExisting,
                        getToggles: () => readToggles($form),
                        hitChanceFor: hitChanceForFactory(state),
                        castRange,
                        startAtCaster: true,
                        onConeAim: (aim) => setConeAimPulse(aim, castRange, aoeRange.val),
                        rangeGlow: pulseGlow(),
                        originRange: weaponRange.val,
                    });
                }
                finally
                {
                    $hint.stop(true, true).slideUp(120);
                    $aoeBtn.removeClass('la-targeting-active');
                    clearPickPulse();
                    setPickerTargetCursor(false);
                }
            })();
            return pickerRun;
        };

        const aoeButtons = [];

        for (const aoeRange of aoe)
        {
            const nativeLabel = `${aoeRange.type} ${aoeRange.val}`;
            const $aoeBtn = $(htmlToElement(targetButtonHtml(nativeLabel)));
            aoeButtons.push({ $btn: $aoeBtn, aoeRange, nativeLabel });
            $aoeBtn.on('click', async (ev) =>
            {
                ev.preventDefault();
                ev.stopPropagation();

                if (isAreaPickerActive())
                {
                    cancelAreaPicker();
                    return;
                }

                if (isSingleTargetPickerActive())
                {
                    cancelSingleTargetPicker();
                    return;
                }

                if (stripDrives())
                {
                    launchStripPicker($aoeBtn, ev.shiftKey);
                    return;
                }

                await launchAoePicker($aoeBtn, aoeRange, ev.shiftKey);
            });
            $row.append($aoeBtn);
        }

        const relabelAreaButtons = () =>
        {
            const shape = state.__laAttackShape ?? state.__laAttackShapeDefaults;
            for (const entry of aoeButtons)
                entry.$btn.find('.la-tgt-label').text(stripDrives() ? shapeLabel(shape) : entry.nativeLabel);
            positionShapeToggle();
        };

        relabelAreaButtons();

        // Shortcut mirrors the last used pattern button, falling back to the first.
        _cardToggle = () =>
        {
            playUiSound('toggle');

            if (isAreaPickerActive())
            {
                cancelAreaPicker();
                return;
            }

            if (isSingleTargetPickerActive())
            {
                cancelSingleTargetPicker();
                return;
            }

            const entry = aoeButtons.find(candidate => $lastActive && candidate.$btn.is($lastActive)) ?? aoeButtons[0];
            if (stripDrives())
                launchStripPicker(entry.$btn);
            else
                launchAoePicker(entry.$btn, entry.aoeRange);
        };

        bindCardTargetingKey();

        injectToggleRow($form, $row, weapon);
        bindLosToggle($form, state, () =>
        {
            refreshPickPulse();
            strip.refreshPreview();
        });
        // strip closed: the pattern buttons always place an area, so the elevation toggles stay relevant
        const syncToggles = () => syncAreaToggles($form, !stripDrives() || (state.__laAttackShape?.pattern ?? 'target') !== 'target');
        syncToggles();

        let restartTimer = null;

        const onShapeStripChange = () =>
        {
            syncToggles();
            relabelAreaButtons();
            if (!stripDrives())
                return;
            if (!isAreaPickerActive() && !isSingleTargetPickerActive())
                return;
            if (restartTimer)
                clearTimeout(restartTimer);
            restartTimer = setTimeout(async () =>
            {
                restartTimer = null;
                if (state.__laHudClosed)
                    return;
                if (isAreaPickerActive())
                    cancelAreaPicker();
                if (isSingleTargetPickerActive())
                    cancelSingleTargetPicker();

                try
                {
                    await pickerRun;
                }
                catch
                {
                    // prior picker resolves to null on cancel; ignore
                }

                if (!state.__laHudClosed)
                    launchStripPicker($lastActive ?? $row.find('.la-accdiff-target-button').first());
            }, 250);
        };

        const strip = injectAttackShapeStrip($form, $row, state, { onCommit: onShapeStripChange, showReset: true, getLos: pulseLos });
        strip.$strip.toggle(!!state.__laAttackShapeVisible);
        $shapeToggle.on('click', (ev) =>
        {
            ev.preventDefault();
            ev.stopPropagation();
            const next = !strip.$strip.is(':visible');
            state.__laAttackShapeVisible = next;
            syncToggles();
            relabelAreaButtons();
            if (next)
                strip.$strip.stop(true, true).slideDown(120);
            else
                strip.$strip.stop(true, true).slideUp(120);
        });
        maybeAutoStart(state, $form, $row, { mode: autoStart, hudHasTargets });
        return;
    }

    // Simple range / tech: single-target picker driven by the editable shape state.
    const $targetBtn = $(htmlToElement(targetButtonHtml('…')));
    let useThreat = false;
    let switchResets = false;
    const $switch = $(htmlToElement(rangeSwitchHtml()));
    const isBasicAttack = !weapon;
    const $shapeToggle = $(htmlToElement(shapeSwitchHtml()));

    // keep the big button dead-center: side buttons hang off it at a measured offset
    const positionSideButtons = () =>
    {
        requestAnimationFrame(() =>
        {
            const half = Math.round(($targetBtn.outerWidth() || 0) / 2) + 1;
            $shapeToggle.css('right', `calc(50% + ${half}px)`);
            $switch.css('left', `calc(50% + ${half}px)`);
        });
    };

    let strip = null;
    const initialResolved = await resolveWeaponRange(state, useThreat);
    state.__laAttackShapeDefaults = { pattern: 'target', size: 1, range: Math.max(0, initialResolved.val || 0) };
    state.__laAttackShape = state.__laAttackShape ?? { ...state.__laAttackShapeDefaults };

    const relabel = () =>
    {
        return resolveWeaponRange(state, useThreat).then(({ val, type, canSwitch }) =>
        {
            const native = { pattern: 'target', size: 1, range: Math.max(0, val || 0) };

            // follow the native range (thrown toggle, bonuses) while the shape is untouched
            if (shapesEqual(state.__laAttackShape, state.__laAttackShapeDefaults) && !shapesEqual(state.__laAttackShape, native))
            {
                state.__laAttackShape = { ...native };
                strip?.setFields(native);
            }

            state.__laAttackShapeDefaults = native;
            const shape = state.__laAttackShape ?? native;
            let label = 'Target';

            if (shape.pattern && shape.pattern !== 'target')
                label = `${shape.pattern[0].toUpperCase() + shape.pattern.slice(1)} ${Math.max(1, Number(shape.size) || 1)}`;
            else if (shape.range > 0)
                label = shape.range === val ? `${type} ${shape.range}` : `Range ${shape.range}`;
            $targetBtn.find('.la-tgt-label').text(label);
            switchResets = !isBasicAttack && !shapesEqual(shape, native);
            $switch.css('display', switchResets || canSwitch ? '' : 'none');
            $switch.attr('title', switchResets ? 'Reset to weapon range' : 'Toggle Range / Threat');
            $switch.find('i').attr('class', switchResets ? 'fas fa-rotate-left' : 'fas fa-arrow-right-arrow-left');
            if (!canSwitch)
                useThreat = false;
            positionSideButtons();
        });
    };

    relabel();
    $form.on('change.laTargetBtn', 'input[type="checkbox"]', relabel);

    let pickerRun = null;

    const launchPicker = () =>
    {
        const $hint = ensureHint($form, $row);
        const shape = state.__laAttackShape ?? state.__laAttackShapeDefaults ?? { pattern: 'target', size: 1, range: 0 };
        const isArea = !!shape.pattern && shape.pattern !== 'target';

        $hint.text(isArea ? areaHint(shape.pattern) : TARGET_HINT).stop(true, true).slideDown(120);
        $targetBtn.addClass('la-targeting-active');
        setPickPulse(shapeReach(shape));
        setPickerTargetCursor(true);
        pickerRun = (async () =>
        {
            try
            {
                if (isArea)
                {
                    await pickAreaTargetToggle(state.actor?.getActiveTokens?.()[0] ?? null, {
                        pattern: shape.pattern,
                        areaRange: Math.max(1, Number(shape.size) || 1),
                        getToggles: () => readToggles($form),
                        hitChanceFor: hitChanceForFactory(state),
                        castRange: shapeReach(shape) > 0 ? shapeReach(shape) : -1,
                        includeSelf: true,
                        startAtCaster: true,
                        onConeAim: (aim) => setConeAimPulse(aim, shapeReach(shape), shape.size),
                        rangeGlow: pulseGlow(),
                        originRange: shape.range,
                    });
                }
                else
                {
                    await pickSingleTargetToggle(state.actor?.getActiveTokens?.()[0] ?? null, {
                        hitChanceFor: hitChanceForFactory(state),
                        range: shape.range > 0 ? shape.range : null,
                        includeSelf: true,
                    });
                }
            }
            finally
            {
                $hint.stop(true, true).slideUp(120);
                $targetBtn.removeClass('la-targeting-active');
                clearPickPulse();
                setPickerTargetCursor(false);
            }
        })();
        return pickerRun;
    };

    const toggleTargeting = () =>
    {
        playUiSound('toggle');
        if (isSingleTargetPickerActive())
            cancelSingleTargetPicker();
        else if (isAreaPickerActive())
            cancelAreaPicker();
        else
            launchPicker();
    };

    _cardToggle = toggleTargeting;
    bindCardTargetingKey();
    $targetBtn.on('click', (ev) =>
    {
        ev.preventDefault();
        ev.stopPropagation();
        toggleTargeting();
    });
    // The range pulse (tah/index.js) reads state.__laUseThreat and redraws on the hook; restart an open picker so its check follows.
    $switch.on('click', async (ev) =>
    {
        ev.preventDefault();
        ev.stopPropagation();

        if (switchResets)
        {
            strip?.reset();
            return;
        }

        useThreat = !useThreat;
        state.__laUseThreat = useThreat;
        const resolved = await resolveWeaponRange(state, useThreat);
        const native = { pattern: 'target', size: 1, range: Math.max(0, resolved.val || 0) };
        state.__laAttackShapeDefaults = native;
        state.__laAttackShape = { ...(state.__laAttackShape ?? native), range: native.range };
        strip?.setFields(state.__laAttackShape);
        await relabel();
        Hooks.callAll('lancer-automations.attackRangeMode', state);

        if (isSingleTargetPickerActive() || isAreaPickerActive())
        {
            if (isSingleTargetPickerActive())
                cancelSingleTargetPicker();
            if (isAreaPickerActive())
                cancelAreaPicker();
            await pickerRun;
            launchPicker();
        }
    });
    $row.css({ justifyContent: 'center', alignItems: 'center', gap: '6px', position: 'relative' });
    $row.append($shapeToggle, $targetBtn, $switch);
    positionSideButtons();

    injectToggleRow($form, $row, weapon);
    bindLosToggle($form, state, () =>
    {
        refreshPickPulse();
        strip?.refreshPreview();
    });
    const syncToggles = () => syncAreaToggles($form, (state.__laAttackShape?.pattern ?? 'target') !== 'target');
    syncToggles();

    let restartTimer = null;

    const onShapeStripChange = () =>
    {
        syncToggles();
        relabel();
        if (!isAreaPickerActive() && !isSingleTargetPickerActive())
            return;
        if (restartTimer)
            clearTimeout(restartTimer);
        restartTimer = setTimeout(async () =>
        {
            restartTimer = null;
            if (state.__laHudClosed)
                return;
            if (isAreaPickerActive())
                cancelAreaPicker();
            if (isSingleTargetPickerActive())
                cancelSingleTargetPicker();

            try
            {
                await pickerRun;
            }
            catch
            {
                // prior picker resolves to null on cancel; ignore
            }

            if (!state.__laHudClosed)
                launchPicker();
        }, 250);
    };

    strip = injectAttackShapeStrip($form, $row, state, { onCommit: onShapeStripChange, showReset: !isBasicAttack, getLos: pulseLos });
    strip.$strip.toggle(!!state.__laAttackShapeVisible);
    $shapeToggle.on('click', (ev) =>
    {
        ev.preventDefault();
        ev.stopPropagation();
        const next = !strip.$strip.is(':visible');
        state.__laAttackShapeVisible = next;
        if (next)
            strip.$strip.stop(true, true).slideDown(120);
        else
            strip.$strip.stop(true, true).slideUp(120);
    });
    maybeAutoStart(state, $form, $row, { mode: autoStart, hudHasTargets });
}

// Display keeps the base range; placement/pulse reach adds the area size under the hood.
function shapeReach(shape)
{
    const range = Math.max(0, Number(shape.range) || 0);
    if (shape.pattern && shape.pattern !== 'target')
        return weaponPulseRange({ Range: range, Blast: Math.max(1, Number(shape.size) || 1) });
    return range;
}

const CONE_AIM_PULSE_OWNER = 'la-cone-aim';

function shapesEqual(shapeA, shapeB)
{
    return !!shapeA && !!shapeB && shapeA.pattern === shapeB.pattern
        && Number(shapeA.size) === Number(shapeB.size) && Number(shapeA.range) === Number(shapeB.range);
}

function shapeStripHtml(shape)
{
    return renderLATemplateSync('targeting/shape-strip.html', { size: shape.size, range: shape.range });
}

// Inline shape/size/range editor: writes state.__laAttackShape and calls onCommit() so a running picker restarts with the new shape.
function injectAttackShapeStrip($form, $targetRow, state, { onCommit = null, showReset = false, getLos = null } = {})
{
    $form.find('.la-attack-shape-strip').remove();
    const shape = state.__laAttackShape ?? { pattern: 'target', size: 1, range: 0 };
    const caster = state.actor?.getActiveTokens?.()[0] ?? null;

    const $strip = $(htmlToElement(shapeStripHtml(shape)));

    $strip.find('.la-bas-shape').val(shape.pattern);
    const $sizeLbl = $strip.find('.la-bas-size-lbl');
    let lastPattern = shape.pattern ?? 'target';

    const syncSizeVisibility = () =>
    {
        const isTarget = String($strip.find('.la-bas-shape').val()) === 'target';
        $sizeLbl.toggle(!isTarget);
    };

    syncSizeVisibility();

    // the custom preview pulse only runs once the shape differs from the roll's native one
    const syncPreview = (next) =>
    {
        if (shapesEqual(next, state.__laAttackShapeDefaults))
            clearAttackShapePreview();
        else
            updateAttackShapePreview(caster, shapeReach(next), getLos?.() ?? false);
    };

    const setFields = (next) =>
    {
        lastPattern = next.pattern ?? 'target';
        $strip.find('.la-bas-shape').val(lastPattern);
        $strip.find('.la-bas-size').val(Math.max(1, Number(next.size) || 1));
        $strip.find('.la-bas-range').val(Math.max(0, Number(next.range) || 0));
        syncSizeVisibility();
        syncPreview(next);
    };

    const commit = () =>
    {
        const next = {
            pattern: String($strip.find('.la-bas-shape').val()),
            size: Math.min(99, Math.max(1, Number($strip.find('.la-bas-size').val()) || 1)),
            range: Math.min(99, Math.max(0, Number($strip.find('.la-bas-range').val()) || 0)),
        };

        state.__laAttackShape = next;
        syncPreview(next);
        onCommit?.();
    };

    $strip.on('change input', '.la-bas-shape', () =>
    {
        const pattern = String($strip.find('.la-bas-shape').val());
        const $size = $strip.find('.la-bas-size');
        const $range = $strip.find('.la-bas-range');
        const size = Math.max(1, Number($size.val()) || 1);
        const range = Math.max(0, Number($range.val()) || 0);

        if (pattern === lastPattern)
            return;
        if (lastPattern === 'target')
        {
            $size.val(Math.max(1, range));
            $range.val(0);
        }
        else if (pattern === 'target')
            $range.val(size + range);

        lastPattern = pattern;
    });

    $strip.on('change input', 'select,input', () =>
    {
        syncSizeVisibility();
        commit();
    });

    const reset = () =>
    {
        setFields(state.__laAttackShapeDefaults ?? { pattern: 'target', size: 1, range: 0 });
        commit();
    };

    if (showReset)
    {
        const resetBtn = htmlToElement(resetButtonHtml());
        resetBtn.addEventListener('click', (ev) =>
        {
            ev.preventDefault();
            ev.stopPropagation();
            reset();
        });
        $strip.append(resetBtn);
    }

    $targetRow.before($strip);
    syncPreview(shape);
    return { $strip, setFields, reset, refreshPreview: () => syncPreview(state.__laAttackShape ?? shape) };
}

export function targetingPreview({ label = 'Target', aoe = [], shape = null, stripOpen = false, active = true } = {})
{
    const isArea = aoe.length > 0;
    const section = htmlToElement(targetingSectionHtml());
    section.classList.add('la-targeting-section');
    const row = /** @type {HTMLElement} */ (section.querySelector('.accdiff-ranges'));
    Object.assign(row.style, { justifyContent: 'center', alignItems: 'center', position: 'relative' }, isArea ? {} : { gap: '6px' });

    const shapeSwitch = htmlToElement(shapeSwitchHtml());
    const buttons = isArea ? aoe.map(entry => htmlToElement(targetButtonHtml(`${entry.type} ${entry.val}`, false))) : [htmlToElement(targetButtonHtml(label))];
    const rangeSwitch = isArea ? null : htmlToElement(rangeSwitchHtml());
    row.append(shapeSwitch, ...buttons, ...(rangeSwitch ? [rangeSwitch] : []));
    buttons[0].classList.toggle('la-targeting-active', active);

    const stripShape = shape ?? { pattern: 'target', size: 1, range: 0 };
    const strip = htmlToElement(shapeStripHtml(stripShape));
    /** @type {HTMLSelectElement} */ (strip.querySelector('.la-bas-shape')).value = stripShape.pattern;
    /** @type {HTMLElement} */ (strip.querySelector('.la-bas-size-lbl')).style.display = stripShape.pattern === 'target' ? 'none' : 'flex';
    strip.append(htmlToElement(resetButtonHtml()));
    strip.style.display = stripOpen ? 'flex' : 'none';
    row.before(strip);

    const toggles = htmlToElement(toggleRowHtml());
    const areaToggles = isArea || stripShape.pattern !== 'target';
    toggles.querySelectorAll('.la-tg-area-lbl').forEach((element) => { /** @type {HTMLElement} */ (element).style.display = areaToggles ? '' : 'none'; });
    toggles.style.display = areaToggles || toggles.querySelector('.la-tg-los') ? '' : 'none';
    section.append(toggles);

    if (active)
    {
        const hint = htmlToElement(HINT_HTML);
        hint.textContent = areaToggles ? areaHint(isArea ? String(aoe[0].type).toLowerCase() : stripShape.pattern) : TARGET_HINT;
        hint.style.display = 'block';
        section.append(hint);
    }

    requestAnimationFrame(() =>
    {
        const first = buttons[0].getBoundingClientRect();
        const last = buttons.at(-1).getBoundingClientRect();
        const half = Math.round((last.right - first.left) / 2) + 1;
        shapeSwitch.style.right = `calc(50% + ${half}px)`;
        if (rangeSwitch)
            rangeSwitch.style.left = `calc(50% + ${half}px)`;
    });

    return section;
}

const ATTACK_SHAPE_RANGE_OWNER = 'la-attack-shape';

export function clearAttackShapePreview()
{
    rangePulse.clear(ATTACK_SHAPE_RANGE_OWNER);
}

export function clearAllAttackShapes()
{
    clearSingleTargetShape(); // end session first so the area clear's resync is a no-op
    clearAreaTargetShape();
    clearAttackShapePreview();
}

// Poll for a HUD form (50ms up to 2s), then hand it to the injector.
export function pollForForm(findForm, onFound)
{
    let elapsed = 0;

    const tick = () =>
    {
        const $form = findForm();

        if ($form && $form.length)
        {
            onFound($form);
            return;
        }

        elapsed += 50;
        if (elapsed > 2000)
            return;
        setTimeout(tick, 50);
    };

    tick();
}

/** @param {any} state @param {() => any} findForm @param {(state: any, $form: any) => any} inject @param {string} label */
export function injectWhenReady(state, findForm, inject, label)
{
    pollForForm(findForm, async ($form) =>
    {
        try
        {
            await inject(state, $form);
        }
        catch (err)
        {
            console.warn(`lancer-automations | ${label} inject failed`, err);
        }
    });
}

function updateAttackShapePreview(casterToken, range, los = false)
{
    if (!casterToken || range <= 0)
    {
        clearAttackShapePreview();
        return;
    }

    rangePulse.setRange(ATTACK_SHAPE_RANGE_OWNER, {
        token: casterToken,
        range,
        includeSelf: true,
        priority: RANGE_PULSE_PRIORITY.ATTACK_CARD,
        los,
    });
}

// Auto-launch first targeting button. mode: 'setting' (opt-in world setting), 'ifEmpty' (no target set), 'force' (always), 'never'.
function maybeAutoStart(state, $form, $row, { mode = 'setting', hudHasTargets = null } = {})
{
    if (mode === 'never')
        return;

    if (mode === 'setting')
    {
        if (getModuleSetting('attackTargeting', 'auto') !== 'auto')
            return;
    }

    if (mode !== 'force')
    {
        if (hudHasTargets?.())
            return;
        if ((game.user.targets?.size ?? 0) > 0)
            return;
    }

    if (isAreaPickerActive() || isSingleTargetPickerActive())
        return;

    const $targetBtn = $row.find('.la-accdiff-target-button').first();

    if ($targetBtn.length)
    {
        setTimeout(() =>
        {
            if (!state.__laHudClosed)
                $targetBtn.trigger('click');
        }, 50);
    }
}
