import { isActionFXEnabled } from './statusFX.js';
import { getModuleSetting } from '../tools/settings-utils.js';
import { localizeFormat } from '../tools/string-utils.js';
import { laSequence, LWFX_SEQUENCE_MODULE } from './sequence.js';

// Action FX sequences; every one no-ops unless Sequencer and lancer-weapon-fx are active and Action FX is enabled.

export function _weaponFx()
{
    const mod = game.modules.get('lancer-weapon-fx');
    return mod?.active ? mod.api : null;
}

export function _canPlay()
{
    return isActionFXEnabled() && typeof Sequencer !== 'undefined';
}

// weapon-fx volume (raw scale without weapon-fx) × master, 0 if the per-action toggle is off. scale read from ACTION_FX_PREVIEW.
export function _effectVolume(fx, action)
{
    const scale = ACTION_FX_PREVIEW[action]?.scale ?? 0.5;
    if (getModuleSetting(`tah.actionFxSound.${action}`) === false)
        return 0;

    const master = Number(getModuleSetting('tah.actionFxVolume'));
    return (fx ? fx.getEffectVolume(scale) : scale) * (Number.isFinite(master) ? master : 1);
}

export function fxSequence()
{
    return _weaponFx() && _canPlay() ? laSequence() : null;
}

export function fxVolume(key = 'itemFx')
{
    return _effectVolume(_weaponFx(), key);
}

export const ACTION_FX_PREVIEW = {
    skirmish:    { src: () => `modules/lancer-automations/FX/audio/skirmish_${1 + Math.floor(Math.random() * 3)}.wav`, scale: 0.35 },
    barrage:     { src: 'modules/lancer-automations/FX/audio/barrage.wav', scale: 0.35 },
    eject:        { src: 'modules/lancer-automations/FX/audio/eject.wav', scale: 0.5 },
    selfDestruct: { src: 'modules/lancer-weapon-fx/soundfx/Annihilator.ogg', scale: 0.5 },
    bootUp:       { src: 'modules/lancer-automations/FX/audio/bootup.wav', scale: 0.5 },
    dismount:     { src: 'modules/lancer-automations/FX/audio/liftoff.wav', scale: 0.5 },
    mount:        { src: 'modules/lancer-automations/FX/audio/mount.ogg', scale: 0.5 },
    reload:       { src: 'modules/lancer-automations/FX/audio/reload.wav', scale: 0.5 },
    fight:        { src: 'modules/lancer-automations/FX/audio/fight.wav', scale: 0.35 },
    jockey:       { src: 'modules/lancer-automations/FX/audio/jockey.wav', scale: 0.5 },
    disengage:    { src: 'modules/lancer-automations/FX/audio/disengage.wav', scale: 0.5 },
    deployable:   { src: 'modules/lancer-automations/FX/audio/deploy.wav', scale: 0.3 },
    freeAction:   { src: 'modules/lancer-automations/FX/audio/free.wav', scale: 0.35 },
    corePower:    { src: 'modules/lancer-automations/FX/audio/corepower.wav', scale: 0.5 },
    protocol:     { src: 'modules/lancer-automations/FX/audio/protocol.wav', scale: 0.35 },
    activation:   { src: 'modules/lancer-automations/FX/audio/activation.wav', scale: 0.35 },
    reaction:     { src: 'modules/lancer-automations/FX/audio/reaction.wav', scale: 0.35 },
    fullAction:   { src: 'modules/lancer-automations/FX/audio/fullaction.wav', scale: 0.6 },
    quickAction:  { src: 'modules/lancer-automations/FX/audio/quickaction.wav', scale: 0.6 },
    standingUp:   { src: 'modules/lancer-automations/FX/audio/standingup.mp3', scale: 0.5 },
    prepare:      { src: 'modules/lancer-automations/FX/audio/prepare.wav', scale: 0.5 },
    interact:     { src: 'modules/lancer-automations/FX/audio/interact.wav', scale: 0.5 },
    handle:       { src: 'modules/lancer-automations/FX/audio/handle.wav', scale: 0.5 },
    fullTech:     { src: 'modules/lancer-automations/FX/audio/fulltech.wav', scale: 0.3 },
    quickTech:    { src: 'modules/lancer-automations/FX/audio/quicktech.wav', scale: 0.3 },
    invade:       { src: 'modules/lancer-automations/FX/audio/invade.wav', scale: 0.3 },
    invadeHit:    { src: () => `modules/lancer-automations/FX/audio/invade_hit_${1 + Math.floor(Math.random() * 2)}.wav`, scale: 0.35 },
    grapple:      { src: 'modules/lancer-automations/FX/audio/grapple.wav', scale: 0.5 },
    ram:          { src: 'modules/lancer-automations/FX/audio/ram.wav', scale: 0.5 },
    boost:        { src: 'modules/lancer-automations/FX/audio/boost.wav', scale: 0.3 },
    overchargeNpc:{ src: 'modules/lancer-weapon-fx/soundfx/Overcharge.ogg', scale: 0.5 },
    shutDown:     { src: 'modules/lancer-automations/FX/audio/shutdown.wav', scale: 0.7 },
    fall:         { src: 'modules/lancer-automations/FX/audio/fall.mp3', scale: 0.7 },
    fallImpact:   { src: 'modules/lancer-automations/FX/audio/fallImpact.mp3', scale: 0.5 },
    search:       { src: 'modules/lancer-automations/FX/audio/search.wav', scale: 0.5 },
    scan:         { src: 'modules/lancer-automations/FX/audio/scan.mp3', scale: 0.7 },
    targetSuccess:{ src: 'modules/lancer-automations/FX/audio/targetSuccess.mp3', scale: 0.5 },
    targetFail:   { src: 'modules/lancer-automations/FX/audio/targetFail.wav', scale: 0.5 },
    hide:         { src: 'modules/lancer-automations/FX/audio/hide.wav', scale: 0.7 },
    defaultThrow: { src: 'modules/lancer-weapon-fx/soundfx/bladeswing.ogg', scale: 0.2 },
    teleport:     { src: 'modules/lancer-automations/FX/audio/teleport.wav', scale: 0.2 },
    mineDetonation: { src: 'modules/lancer-automations/FX/audio/extra/mineDetonation.wav', scale: 0.5 },
    itemFx:       { src: 'modules/lancer-automations/FX/audio/extra/GrenadeExpl.wav', scale: 0.5 },
    profile:      { src: 'modules/lancer-automations/FX/audio/profile.wav', scale: 0.5 },
    mod:          { src: 'modules/lancer-automations/FX/audio/mod.wav', scale: 0.5 },
    attack:       { src: () => `modules/lancer-automations/FX/audio/weapon0${1 + Math.floor(Math.random() * 3)}.wav`, scale: 0.3 },
    damage:       { src: () => `modules/lancer-automations/FX/audio/Damage0${1 + Math.floor(Math.random() * 2)}.wav`, scale: 0.3 },
    hase:         { src: () => `modules/lancer-automations/FX/audio/HASE_0${1 + Math.floor(Math.random() * 3)}.wav`, scale: 0.5 },
    skill:        { src: 'modules/lancer-automations/FX/audio/skill.wav', scale: 0.5 },
};

/**
 * Lancer size of the `.atLocation()` source, under `system.stats` on deployables and `system` otherwise.
 * @param {any} source  Token, TokenDocument or Actor
 * @returns {number}
 */
function _lancerSize(source)
{
    const actor = source?.actor ?? source?.document?.actor ?? source;
    return actor?.system?.size ?? actor?.system?.stats?.size ?? 1;
}

let _LwfxSequence = null;

/**
 * Sequence factory stamping `moduleName`; shadows the global inside lwfx macros.
 * @returns {any}
 */
export function _lwfxTaggedSequence()
{
    if (_LwfxSequence)
        return _LwfxSequence;
    if (typeof Sequence === 'undefined')
        return null;

    _LwfxSequence = function (options = {}, softFail = false)
    {
        return new Sequence(typeof options === 'string' ? options : { moduleName: LWFX_SEQUENCE_MODULE, ...options }, softFail);
    };

    return _LwfxSequence;
}

/**
 * Lift lwfx effects above token art (Sequencer 4 started honoring `.belowTokens()` on v13).
 * @returns {void}
 */
export function registerWeaponFxAboveTokens()
{
    Hooks.on('preCreateSequencerEffect', (data) =>
    {
        if (data?.moduleName !== LWFX_SEQUENCE_MODULE)
            return;
        if (!getModuleSetting('weaponFxAboveTokens'))
            return;
        if (data.screenSpace || data.screenSpaceAboveUI || data.aboveInterface)
            return;
        data.aboveLighting = true;
    });
}

/**
 * `la_scaleToBurst` preset: sizes an effect to a Burst around its source, in grid units.
 * Reads the source from the section, so `.atLocation()` must come first.
 * @returns {void}
 */
export function registerSequencerPresets()
{
    if (typeof Sequencer === 'undefined')
        return;
    Sequencer.Presets.add('la_scaleToBurst', (effect, burst = 1, source = null) =>
    {
        const span = _lancerSize(source ?? effect._source) * 2 * (burst + 1);
        return effect.size({ width: span, height: span }, { gridUnits: true });
    }, true);
}

/** @param {string} action */
export function previewActionFxSound(action)
{
    const entry = ACTION_FX_PREVIEW[action];

    if (!entry)
    {
        ui.notifications.info(localizeFormat('LA.notify.noAudioPreview', { action }));
        return;
    }

    const src = typeof entry.src === 'function' ? entry.src() : entry.src;
    const fx = _weaponFx();
    const base = fx ? fx.getEffectVolume(entry.scale) : entry.scale;
    const masterRaw = Number(getModuleSetting('tah.actionFxVolume'));
    const master = Number.isFinite(masterRaw) ? masterRaw : 1;
    foundry.audio.AudioHelper.play(/** @type {any} */ ({ src, volume: base * master, autoplay: true, loop: false }), false);
}

/**
 * Shared "action badge" effect: the animated SVG corner icon + glow.
 * @param {any} seq  Existing Sequence to chain onto
 * @param {any} token
 * @param {string} svgFile
 * @param {number} [duration=3000]
 */
export function _appendActionBadge(seq, token, svgFile, duration = 3000, scale = 0.09)
{
    return seq.effect()
        .file(svgFile)
        .attachTo(token, { align: 'bottom-left', edge: 'inner', offset: { x: -0.07, y: -0.07 }, gridUnits: true })
        .scaleIn(0.01, 500)
        .scale(scale)
        .scaleOut(0.01, 900)
        .filter('Glow', { distance: 2, color: 0x000000 })
        .aboveInterface()
        .duration(duration)
        .fadeIn(400)
        .fadeOut(800);
}
