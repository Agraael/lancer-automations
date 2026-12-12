import { isRollResultFXEnabled } from './statusFX.js';
import { laSequence } from './sequence.js';
import { _weaponFx, _canPlay, _effectVolume, _appendActionBadge } from './fx-kit.js';

export async function playSkirmishFX(token)
{
    const fx = _weaponFx();
    if (!fx || !_canPlay())
        return;

    const soundFile = `modules/lancer-automations/FX/audio/skirmish_${1 + Math.floor(Math.random() * 3)}.wav`;
    await Sequencer.Preloader.preloadForClients([
        soundFile,
        'modules/lancer-automations/FX/svg/Skirmish.svg',
        'jb2a.ui.heartbeat.01.red',
        'jb2a.extras.tmfx.inpulse.circle.01.normal',
    ]);
    await laSequence()
        .sound()
        .file(soundFile)
        .volume(_effectVolume(fx, 'skirmish'))
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('modules/lancer-automations/FX/svg/Skirmish.svg')
        .attachTo(token, { align: 'bottom', edge: 'outer', offset: { y: -0.2 }, gridUnits: true })
        .scale(0.09)
        .filter('Glow', { distance: 2, color: 0x000000 })
        .aboveInterface()
        .duration(4000)
        .fadeIn(400)
        .fadeOut(800, { delay: -1200 })
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.extras.tmfx.inpulse.circle.01.normal')
        .atLocation(token)
        .scaleToObject(1.8)
        .tint(0xff3030)
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.ui.heartbeat.01.red')
        .attachTo(token, { align: 'bottom', edge: 'outer' })
        .scale(0.4)
        .tint(0xff1e1e)
        .filter('Glow', { distance: 2, color: 0x000000 })
        .aboveInterface()
        .playbackRate(1.8)
        .spriteAnchor({ y: 1.05 })
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.ui.heartbeat.01.red')
        .attachTo(token, { align: 'bottom', edge: 'outer' })
        .scale(0.4)
        .rotate(180)
        .tint(0xff1e1e)
        .filter('Glow', { distance: 2, color: 0x000000 })
        .aboveInterface()
        .playbackRate(1.8)
        .spriteAnchor({ y: 0.1 })
        .play();
}

export async function playFightFX(token)
{
    const fx = _weaponFx();
    if (!fx || !_canPlay() || !token)
        return;
    await Sequencer.Preloader.preloadForClients([
        'modules/lancer-automations/FX/audio/fight.wav',
        'modules/lancer-automations/FX/svg/Fight.svg',
        'jb2a.ui.heartbeat.01.red',
        'jb2a.extras.tmfx.inpulse.circle.01.normal',
    ]);

    const seq = laSequence()
        .sound()
        .file('modules/lancer-automations/FX/audio/fight.wav')
        .volume(_effectVolume(fx, 'fight'))
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.extras.tmfx.inpulse.circle.01.normal')
        .atLocation(token)
        .scaleToObject(1.8)
        .tint(0xff3030)
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.ui.heartbeat.01.red')
        .attachTo(token, { align: 'bottom', edge: 'outer' })
        .scale(0.4)
        .tint(0xff1e1e)
        .filter('Glow', { distance: 2, color: 0x000000 })
        .aboveInterface()
        .playbackRate(1.8)
        .spriteAnchor({ y: 1.05 })
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.ui.heartbeat.01.red')
        .attachTo(token, { align: 'bottom', edge: 'outer' })
        .scale(0.4)
        .rotate(180)
        .tint(0xff1e1e)
        .filter('Glow', { distance: 2, color: 0x000000 })
        .aboveInterface()
        .playbackRate(1.8)
        .spriteAnchor({ y: 0.1 });

    await _appendActionBadge(seq, token, 'modules/lancer-automations/FX/svg/Fight.svg').play();
}

export async function playEjectFX(source, dest)
{
    const fx = _weaponFx();
    if (!fx || !_canPlay())
        return;

    const pivotx = source.document?.flags?.['hex-size-support']?.pivotx || 0;
    const pivoty = source.document?.flags?.['hex-size-support']?.pivoty || 0;
    const negPivotX = -pivotx;
    const negPivotY = -pivoty;
    await Sequencer.Preloader.preloadForClients([
        'modules/lancer-automations/FX/audio/eject.wav',
        'modules/lancer-automations/FX/audio/ejectImpact.wav',
        'modules/lancer-automations/FX/svg/Eject.svg',
        'jb2a.pack_hound_missile',
        'jb2a.smoke.puff.ring.01.white',
        'jb2a.smoke.plumes.01.grey',
    ]);

    const sourceSeq = laSequence()
        .sound()
        .file('modules/lancer-automations/FX/audio/eject.wav')
        .volume(_effectVolume(fx, 'eject'))
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.smoke.plumes.01.grey')
        .atLocation(source, { offset: { x: negPivotX, y: negPivotY } })
        .opacity(0.34)
        .tint(0xcccccc)
        .filter('Blur', { blur: 1 })
        .scaleToObject(2)
        .fadeIn(1000)
        .fadeOut(3500, { delay: -800 })
        .rotate(-35)
        .belowTokens();

    _appendActionBadge(sourceSeq, source, 'modules/lancer-automations/FX/svg/Eject.svg');
    sourceSeq.play();

    if (dest)
    {
        await laSequence()
            .effect()
            .xray(true)
            .aboveInterface(fx.isEffectIgnoreLightingColoration())
            .file('jb2a.pack_hound_missile')
            .atLocation(source)
            .stretchTo(dest)
            .scale(1.6)
            .playbackRate(0.6)
            .waitUntilFinished(-5500)
            .effect()
            .xray(true)
            .aboveInterface(fx.isEffectIgnoreLightingColoration())
            .file('jb2a.smoke.puff.ring.01.white')
            .playbackRate(0.6)
            .atLocation(dest)
            .scaleToObject(5)
            .sound()
            .file('modules/lancer-automations/FX/audio/ejectImpact.wav')
            .volume(_effectVolume(fx, 'eject'))
            .play();
    }
}

export async function playSelfDestructFX(token)
{
    const fx = _weaponFx();
    if (!fx || !_canPlay())
        return;

    const pivotx = token.document?.flags?.['hex-size-support']?.pivotx || 0;
    const pivoty = token.document?.flags?.['hex-size-support']?.pivoty || 0;
    const negPivotX = -pivotx;
    const negPivotY = -pivoty;
    await Sequencer.Preloader.preloadForClients([
        'modules/lancer-weapon-fx/soundfx/dramaticSparkles.ogg',
        'modules/lancer-weapon-fx/soundfx/ReactorWarning.ogg',
        'modules/lancer-weapon-fx/soundfx/Annihilator.ogg',
        'modules/lancer-automations/FX/svg/Selfdead.svg',
        'jb2a.static_electricity.03.dark_red',
        'jb2a.smoke.plumes.01.grey',
        'jb2a.breath_weapons02.burst.line.fire.orange.01',
        'jb2a.moonbeam.01.loop',
    ]);
    await laSequence()
        .sound()
        .file('modules/lancer-weapon-fx/soundfx/dramaticSparkles.ogg')
        .volume(_effectVolume(fx, 'selfDestruct'))
        .sound()
        .file('modules/lancer-weapon-fx/soundfx/ReactorWarning.ogg')
        .volume(_effectVolume(fx, 'selfDestruct'))
        .repeats(3, 1000)
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.moonbeam.01.loop')
        .attachTo(token, { offset: { x: negPivotX, y: negPivotY } })
        .tint('#ff2a2a')
        .scaleToObject(2.4)
        .fadeIn(1700)
        .fadeOut(1000)
        .playbackRate(0.7)
        .opacity(0.5)
        .mask(token)
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('modules/lancer-automations/FX/svg/Selfdead.svg')
        .attachTo(token, { align: 'bottom-left', edge: 'inner', offset: { y: 0.1 }, gridUnits: true })
        .animateProperty('sprite', 'position.y', { from: 0, to: 1, duration: 3500, gridUnits: true, fromEnd: true })
        .scaleIn(0.01, 500)
        .scale(0.09)
        .filter('Glow', { distance: 2, color: 0x000000 })
        .aboveInterface()
        .duration(5000)
        .fadeIn(400)
        .fadeOut(800, { delay: -1200 })
        .waitUntilFinished(-2500)
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.static_electricity.03.dark_red')
        .atLocation(token, { offset: { x: negPivotX, y: negPivotY } })
        .scaleToObject(1)
        .opacity(0.8)
        .repeats(3, 300)
        .delay(500)
        .mask(token)
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.smoke.plumes.01.grey')
        .atLocation(token, { offset: { x: negPivotX, y: negPivotY } })
        .opacity(0.34)
        .tint(0x33ddff)
        .filter('Glow', { color: 0x00a1e6 })
        .filter('Blur', { blur: 1 })
        .scaleToObject(2)
        .fadeIn(1500)
        .fadeOut(4700, { delay: -800 })
        .rotate(-35)
        .belowTokens()
        .sound()
        .file('modules/lancer-weapon-fx/soundfx/Annihilator.ogg')
        .volume(_effectVolume(fx, 'selfDestruct'))
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.breath_weapons02.burst.line.fire.orange.01')
        .playbackRate(2.8)
        .tint(0xff2020)
        .filter('Glow', { distance: 10, color: 0xff2020, innerStrength: 10 })
        .opacity(0.5)
        .attachTo(token, { offset: { x: negPivotX, y: negPivotY } })
        .randomRotation()
        .spriteOffset({ x: 0.5 }, { gridUnits: true })
        .scaleToObject()
        .repeats(2)
        .belowTokens()
        .waitUntilFinished(-2000)
        .sound()
        .file('modules/lancer-weapon-fx/soundfx/Annihilator.ogg')
        .volume(_effectVolume(fx, 'selfDestruct'))
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.breath_weapons02.burst.line.fire.orange.01')
        .playbackRate(2.8)
        .tint(0xff2020)
        .filter('Glow', { distance: 3, color: 0xff2020, innerStrength: 4 })
        .opacity(0.5)
        .attachTo(token, { offset: { x: negPivotX, y: negPivotY } })
        .randomRotation()
        .spriteOffset({ x: 0.5 }, { gridUnits: true })
        .scaleToObject(0.9)
        .repeats(2)
        .belowTokens()
        .play();
}

export async function playTeleportFX(caster)
{
    if (!_canPlay())
        return;
    await Sequencer.Preloader.preloadForClients([
        'modules/lancer-automations/FX/svg/Teleport.svg',
    ]);
    await _appendActionBadge(laSequence(), caster, 'modules/lancer-automations/FX/svg/Teleport.svg').play();
}

export async function playTeleportSoundFX()
{
    if (!_canPlay())
        return;

    const fx = _weaponFx();
    await Sequencer.Preloader.preloadForClients([
        'modules/lancer-automations/FX/audio/teleport.wav',
    ]);
    await laSequence()
        .sound()
        .file('modules/lancer-automations/FX/audio/teleport.wav')
        .volume(_effectVolume(fx, 'teleport'))
        .play();
}

export function playTeleportMoveFX(token, startPos, endPos)
{
    if (!_canPlay())
        return;

    const startCenter = token.getCenterPoint(startPos);
    const endCenter = token.getCenterPoint(endPos);
    const tokenSize = Math.max(1, token.document.width ?? 1, token.document.height ?? 1) * canvas.grid.size;
    laSequence()
        .effect().file('jb2a.impact.003.yellow').atLocation(startCenter).size(tokenSize * 3).mirrorX().playbackRate(2)
        .effect().file('jb2a.impact.003.yellow').atLocation(endCenter).size(tokenSize * 3)
        .play();
    playTeleportSoundFX();
}

export async function playBootUpFX(caster)
{
    const fx = _weaponFx();
    if (!fx || !_canPlay())
        return;
    await Sequencer.Preloader.preloadForClients([
        'modules/lancer-automations/FX/audio/bootup.wav',
        'modules/lancer-automations/FX/svg/BootUp.svg',
        'jb2a.extras.tmfx.inpulse.circle.01.normal',
        'jb2a.energy_strands.in.yellow',
        'jb2a.ui.heartbeat.01.blue',
    ]);
    await laSequence()
        .sound()
        .file('modules/lancer-automations/FX/audio/bootup.wav')
        .volume(_effectVolume(fx, 'bootUp'))
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('modules/lancer-automations/FX/svg/BootUp.svg')
        .attachTo(caster, { align: 'bottom', edge: 'outer', offset: { y: -0.2 }, gridUnits: true })
        .scale(0.09)
        .filter('Glow', { distance: 2, color: 0x000000 })
        .aboveInterface()
        .duration(4000)
        .fadeIn(400)
        .fadeOut(800, { delay: -1200 })
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.energy_strands.in.yellow')
        .atLocation(caster)
        .scaleToObject(2)
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.extras.tmfx.inpulse.circle.01.normal')
        .atLocation(caster)
        .scaleToObject(2)
        .tint(0xffcc33)
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.ui.heartbeat.01.yellow')
        .attachTo(caster, { align: 'bottom', edge: 'outer' })
        .scale(0.4)
        .filter('Glow', { distance: 2, color: 0x000000 })
        .aboveInterface()
        .playbackRate(1.8)
        .spriteAnchor({ y: 1.05 })
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.ui.heartbeat.01.yellow')
        .attachTo(caster, { align: 'bottom', edge: 'outer' })
        .scale(0.4)
        .rotate(180)
        .filter('Glow', { distance: 2, color: 0x000000 })
        .aboveInterface()
        .playbackRate(1.8)
        .spriteAnchor({ y: 0.1 })
        .play();
}

export async function playDismountFX(caster)
{
    const fx = _weaponFx();
    if (!fx || !_canPlay())
        return;

    const pivotx = caster.document?.flags?.['hex-size-support']?.pivotx || 0;
    const pivoty = caster.document?.flags?.['hex-size-support']?.pivoty || 0;
    const negPivotX = -pivotx;
    const negPivotY = -pivoty;
    await Sequencer.Preloader.preloadForClients([
        'modules/lancer-automations/FX/audio/liftoff.wav',
        'modules/lancer-automations/FX/svg/Dismount.svg',
        'jb2a.extras.tmfx.inpulse.circle.01.normal',
        'jb2a.smoke.plumes.01.grey',
    ]);

    const seq = laSequence()
        .sound()
        .file('modules/lancer-automations/FX/audio/liftoff.wav')
        .volume(_effectVolume(fx, 'dismount'))
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.extras.tmfx.inpulse.circle.01.normal')
        .atLocation(caster)
        .scaleToObject(2)
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.smoke.plumes.01.grey')
        .atLocation(caster, { offset: { x: negPivotX, y: negPivotY } })
        .opacity(0.34)
        .tint(0xcccccc)
        .filter('Blur', { blur: 1 })
        .scaleToObject(2)
        .fadeIn(1000)
        .fadeOut(3500, { delay: -800 })
        .rotate(-35)
        .belowTokens();

    await _appendActionBadge(seq, caster, 'modules/lancer-automations/FX/svg/Dismount.svg').play();
}

export async function playMountFX(source, dest)
{
    const fx = _weaponFx();
    if (!fx || !_canPlay() || !dest)
        return;
    await Sequencer.Preloader.preloadForClients([
        'modules/lancer-automations/FX/audio/mount.ogg',
        'modules/lancer-automations/FX/svg/Mount.svg',
        'jb2a.extras.tmfx.inpulse.circle.01.normal',
        'jb2a.ui.heartbeat.01.blue',
    ]);

    const seq = laSequence()
        .sound()
        .file('modules/lancer-automations/FX/audio/mount.ogg')
        .volume(_effectVolume(fx, 'mount'))
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.extras.tmfx.inpulse.circle.01.normal')
        .atLocation(dest)
        .scaleToObject(2)
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.ui.heartbeat.01.blue')
        .attachTo(dest, { align: 'bottom', edge: 'outer' })
        .scale(0.4)
        .tint(0x4a9eff)
        .filter('Glow', { distance: 2, color: 0x000000 })
        .aboveInterface()
        .playbackRate(1.8)
        .spriteAnchor({ y: 1.05 })
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.ui.heartbeat.01.blue')
        .attachTo(dest, { align: 'bottom', edge: 'outer' })
        .scale(0.4)
        .tint(0x4a9eff)
        .filter('Glow', { distance: 2, color: 0x000000 })
        .aboveInterface()
        .playbackRate(1.8)
        .rotate(180)
        .spriteAnchor({ y: 0.1 });

    await _appendActionBadge(seq, dest, 'modules/lancer-automations/FX/svg/Mount.svg').play();
}

export async function playReloadFX(token)
{
    const fx = _weaponFx();
    if (!fx || !_canPlay() || !token)
        return;
    await Sequencer.Preloader.preloadForClients([
        'modules/lancer-automations/FX/audio/reload.wav',
        'modules/lancer-automations/FX/svg/Reload.svg',
        'jb2a.extras.tmfx.inpulse.circle.01.normal',
        'jb2a.zoning.inward.circle.once.bluegreen.01.02',
        'jb2a.ui.heartbeat.01.green',
    ]);

    const seq = laSequence()
        .sound()
        .file('modules/lancer-automations/FX/audio/reload.wav')
        .volume(_effectVolume(fx, 'reload'))
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.extras.tmfx.inpulse.circle.01.normal')
        .atLocation(token)
        .scaleToObject(2)
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.zoning.inward.circle.once.bluegreen.01.02')
        .atLocation(token)
        .scaleToObject(2)
        .belowTokens()
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.ui.heartbeat.01.green')
        .attachTo(token, { align: 'bottom', edge: 'outer' })
        .scale(0.4)
        .tint(0xb8e6b8)
        .filter('Glow', { distance: 2, color: 0x000000 })
        .aboveInterface()
        .playbackRate(1.8)
        .spriteAnchor({ y: 1.05 })
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.ui.heartbeat.01.green')
        .attachTo(token, { align: 'bottom', edge: 'outer' })
        .scale(0.4)
        .tint(0xb8e6b8)
        .filter('Glow', { distance: 2, color: 0x000000 })
        .aboveInterface()
        .playbackRate(1.8)
        .rotate(180)
        .spriteAnchor({ y: 0.1 });

    await _appendActionBadge(seq, token, 'modules/lancer-automations/FX/svg/Reload.svg').play();
}

export async function playDisengageFX(caster)
{
    const fx = _weaponFx();
    if (!fx || !_canPlay())
        return;
    await Sequencer.Preloader.preloadForClients([
        'modules/lancer-automations/FX/audio/disengage.wav',
        'modules/lancer-automations/FX/svg/Disengage.svg',
        'jb2a.extras.tmfx.outpulse.line.02.normal',
    ]);

    const seq = laSequence()
        .sound()
        .file('modules/lancer-automations/FX/audio/disengage.wav')
        .volume(_effectVolume(fx, 'disengage'))
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.extras.tmfx.outpulse.line.02.normal')
        .atLocation(caster)
        .scaleToObject(2);

    await _appendActionBadge(seq, caster, 'modules/lancer-automations/FX/svg/Disengage.svg').play();
}

export async function playDeployableFX(deployedToken)
{
    const fx = _weaponFx();
    if (!fx || !_canPlay())
        return;
    await Sequencer.Preloader.preloadForClients([
        'modules/lancer-automations/FX/audio/deploy.wav',
        'modules/lancer-automations/FX/svg/Deployable.svg',
        'jb2a.extras.tmfx.inpulse.circle.01.normal',
        'jb2a.ui.heartbeat.01.blue',
    ]);
    await laSequence()
        .sound()
        .file('modules/lancer-automations/FX/audio/deploy.wav')
        .volume(_effectVolume(fx, 'deployable'))
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('modules/lancer-automations/FX/svg/Deployable.svg')
        .attachTo(deployedToken, { align: 'bottom', edge: 'outer', offset: { y: -0.2 }, gridUnits: true })
        .scale(0.09)
        .filter('Glow', { distance: 2, color: 0x000000 })
        .aboveInterface()
        .duration(4000)
        .fadeIn(400)
        .fadeOut(800, { delay: -1200 })
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.extras.tmfx.inpulse.circle.01.normal')
        .atLocation(deployedToken)
        .scaleToObject(1.8)
        .tint(0x4a9eff)
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.ui.heartbeat.01.blue')
        .attachTo(deployedToken, { align: 'bottom', edge: 'outer' })
        .scale(0.4)
        .filter('Glow', { distance: 2, color: 0x000000 })
        .aboveInterface()
        .playbackRate(1.8)
        .spriteAnchor({ y: 1.05 })
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.ui.heartbeat.01.blue')
        .attachTo(deployedToken, { align: 'bottom', edge: 'outer' })
        .scale(0.4)
        .rotate(180)
        .filter('Glow', { distance: 2, color: 0x000000 })
        .aboveInterface()
        .playbackRate(1.8)
        .spriteAnchor({ y: 0.1 })
        .play();
}

export async function playGrappleFX(caster)
{
    const fx = _weaponFx();
    if (!fx || !_canPlay())
        return;
    await Sequencer.Preloader.preloadForClients([
        'modules/lancer-automations/FX/audio/grapple.wav',
        'modules/lancer-automations/FX/svg/Grapple.svg',
        'jb2a.extras.tmfx.inpulse.circle.04.normal',
    ]);

    const seq = laSequence()
        .sound()
        .file('modules/lancer-automations/FX/audio/grapple.wav')
        .volume(_effectVolume(fx, 'grapple'))
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.extras.tmfx.inpulse.circle.04.normal')
        .atLocation(caster)
        .preset('la_scaleToBurst', 0);

    await _appendActionBadge(seq, caster, 'modules/lancer-automations/FX/svg/Grapple.svg').play();
}

export async function playRamFX(caster, target)
{
    const fx = _weaponFx();
    if (!fx || !_canPlay())
        return;
    await Sequencer.Preloader.preloadForClients([
        'modules/lancer-automations/FX/audio/ram.wav',
        'modules/lancer-automations/FX/svg/Ram.svg',
        'jb2a.zoning.directional.once.redyellow.line200.01',
    ]);

    const seq = laSequence()
        .sound()
        .file('modules/lancer-automations/FX/audio/ram.wav')
        .volume(_effectVolume(fx, 'ram'));

    if (target)
    {
        seq.effect()
            .xray(true)
            .aboveInterface(fx.isEffectIgnoreLightingColoration())
            .file('jb2a.zoning.directional.once.redyellow.line200.01')
            .atLocation(caster)
            .rotateTowards(target)
            .scaleToObject(1.5)
            .playbackRate(1.5);
    }

    await _appendActionBadge(seq, caster, 'modules/lancer-automations/FX/svg/Ram.svg').play();
}

export async function playJockeyFX(caster, target)
{
    const fx = _weaponFx();
    if (!fx || !_canPlay() || !caster)
        return;
    await Sequencer.Preloader.preloadForClients([
        'modules/lancer-automations/FX/audio/jockey.wav',
        'modules/lancer-automations/FX/svg/Jockey.svg',
        'jb2a.zoning.directional.once.redyellow.line200.01',
        'jb2a.extras.tmfx.inpulse.circle.01.normal',
    ]);

    const seq = laSequence()
        .sound()
        .file('modules/lancer-automations/FX/audio/jockey.wav')
        .volume(_effectVolume(fx, 'jockey'))
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.extras.tmfx.inpulse.circle.01.normal')
        .atLocation(caster)
        .preset('la_scaleToBurst', 0);

    if (target)
    {
        seq.effect()
            .xray(true)
            .aboveInterface(fx.isEffectIgnoreLightingColoration())
            .file('jb2a.zoning.directional.once.redyellow.line200.01')
            .atLocation(caster)
            .rotateTowards(target)
            .scaleToObject(1.5)
            .playbackRate(1.5);
    }

    await _appendActionBadge(seq, caster, 'modules/lancer-automations/FX/svg/Jockey.svg').play();
}

export async function playBarrageFX(token)
{
    const fx = _weaponFx();
    if (!fx || !_canPlay())
        return;
    await Sequencer.Preloader.preloadForClients([
        'modules/lancer-automations/FX/audio/barrage.wav',
        'modules/lancer-automations/FX/svg/Barrage.svg',
        'jb2a.ui.heartbeat.01.red',
        'jb2a.extras.tmfx.inpulse.circle.01.normal',
    ]);
    await laSequence()
        .sound()
        .file('modules/lancer-automations/FX/audio/barrage.wav')
        .volume(_effectVolume(fx, 'barrage'))
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('modules/lancer-automations/FX/svg/Barrage.svg')
        .attachTo(token, { align: 'bottom', edge: 'outer', offset: { y: -0.2 }, gridUnits: true })
        .scale(0.09)
        .filter('Glow', { distance: 2, color: 0x000000 })
        .aboveInterface()
        .duration(4000)
        .fadeIn(400)
        .fadeOut(800, { delay: -1200 })
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.extras.tmfx.inpulse.circle.01.normal')
        .atLocation(token)
        .scaleToObject(1.8)
        .tint(0xff3030)
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.ui.heartbeat.01.red')
        .attachTo(token, { align: 'bottom', edge: 'outer' })
        .scale(0.4)
        .tint(0xff1e1e)
        .filter('Glow', { distance: 2, color: 0x000000 })
        .aboveInterface()
        .playbackRate(1.8)
        .spriteAnchor({ y: 1.05 })
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.ui.heartbeat.01.red')
        .attachTo(token, { align: 'bottom', edge: 'outer' })
        .scale(0.4)
        .rotate(180)
        .tint(0xff1e1e)
        .filter('Glow', { distance: 2, color: 0x000000 })
        .aboveInterface()
        .playbackRate(1.8)
        .spriteAnchor({ y: 0.1 })
        .play();
}

export async function playBoostFX(token)
{
    const fx = _weaponFx();
    if (!fx || !_canPlay())
        return;
    await Sequencer.Preloader.preloadForClients([
        'modules/lancer-automations/FX/audio/boost.wav',
        'modules/lancer-automations/FX/svg/Boost.svg',
        'jb2a.zoning.directional.once.redyellow.line200.01',
    ]);

    const seq = laSequence()
        .sound()
        .file('modules/lancer-automations/FX/audio/boost.wav')
        .volume(_effectVolume(fx, 'boost'))
        .effect()
        .file('jb2a.zoning.directional.once.redyellow.line200.01')
        .scaleToObject(1.5)
        .filter('Glow', { color: 0x00CED1 })
        .atLocation(token)
        .aboveLighting();

    await _appendActionBadge(seq, token, 'modules/lancer-automations/FX/svg/Boost.svg').play();
}

export async function playOverchargeNpcFX(token)
{
    const fx = _weaponFx();
    if (!fx || !_canPlay())
        return;

    const pivotx = token.document.flags['hex-size-support']?.pivotx || 0;
    const pivoty = token.document.flags['hex-size-support']?.pivoty || 0;
    const svgFile = 'modules/lancer-weapon-fx/advisories/OverchargeYellow.svg';
    await Sequencer.Preloader.preloadForClients([
        'modules/lancer-weapon-fx/soundfx/Overcharge.ogg',
        'jb2a.static_electricity.02.blue',
        'jb2a.template_circle.out_pulse.02.burst.bluewhite',
        'jb2a.static_electricity.03.red',
        'jb2a.smoke.plumes.01.grey',
        svgFile,
    ]);

    const seq = laSequence()
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file(svgFile)
        .attachTo(token, { align: 'bottom-left', edge: 'inner', offset: { x: -0.07, y: -0.07 }, gridUnits: true })
        .scaleIn(0.01, 500)
        .scale(0.09)
        .scaleOut(0.01, 900)
        .filter('Glow', { distance: 2, color: 0x000000 })
        .aboveInterface()
        .duration(4000)
        .fadeIn(400)
        .fadeOut(800)
        .sound()
        .file('modules/lancer-weapon-fx/soundfx/Overcharge.ogg')
        .volume(_effectVolume(fx, 'overchargeNpc'))
        .waitUntilFinished(-2700)
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.static_electricity.02.blue')
        .atLocation(token, { offset: { x: -pivotx, y: -pivoty } })
        .scaleToObject(1.2)
        .randomSpriteRotation()
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.template_circle.out_pulse.02.burst.bluewhite')
        .atLocation(token, { offset: { x: -pivotx, y: -pivoty } })
        .belowTokens()
        .playbackRate(1.3)
        .preset("la_scaleToBurst", 0)
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.static_electricity.03.red')
        .atLocation(token, { offset: { x: -pivotx, y: -pivoty } })
        .scaleToObject(1)
        .opacity(0.8)
        .mask(token)
        .delay(1500)
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file('jb2a.smoke.plumes.01.grey')
        .atLocation(token, { offset: { x: -pivotx, y: -pivoty } })
        .opacity(0.29)
        .tint(0x33ddff)
        .filter('Glow', { color: 0x00a1e6 })
        .filter('Blur', { blur: 5 })
        .scaleToObject(2)
        .fadeIn(1500)
        .fadeOut(4700, { delay: -800 })
        .rotate(-35)
        .belowTokens();

    await seq.play();
}

export async function playHideFX(token)
{
    if (!_canPlay())
        return;

    const fx = _weaponFx();

    const seq = laSequence()
        .effect()
        .file('jb2a.smoke.puff.centered.grey')
        .atLocation(token)
        .scale(1.1)
        .sound()
        .file('modules/lancer-automations/FX/audio/hide.wav')
        .volume(fx ? _effectVolume(fx, 'hide') : 0.7);

    await _appendActionBadge(seq, token, 'modules/lancer-automations/FX/svg/Hide.svg').play();
}

export async function playShutDownFX(token)
{
    const fx = _weaponFx();
    if (!fx || !_canPlay())
        return;
    await Sequencer.Preloader.preloadForClients([
        'modules/lancer-automations/FX/audio/shutdown.wav',
        'modules/lancer-automations/FX/svg/Shutdown.svg',
        'jb2a.extras.tmfx.inpulse.circle.02.normal',
        'jb2a.smoke.plumes.01.grey',
    ]);

    const seq = laSequence()
        .sound()
        .file('modules/lancer-automations/FX/audio/shutdown.wav')
        .volume(_effectVolume(fx, 'shutDown'))
        .atLocation(token)
        .effect()
        .file('jb2a.extras.tmfx.inpulse.circle.02.normal')
        .atLocation(token)
        .preset('la_scaleToBurst', 0)
        .effect()
        .file('jb2a.smoke.plumes.01.grey')
        .atLocation(token, { offset: { x: 0, y: -0.5 }, gridUnits: true })
        .scaleToObject(2)
        .opacity(0.5)
        .fadeIn(500)
        .fadeOut(1500);

    await _appendActionBadge(seq, token, 'modules/lancer-automations/FX/svg/Shutdown.svg').play();
}

export async function playFallFX(token)
{
    const fx = _weaponFx();
    if (!fx || !_canPlay())
        return;
    await Sequencer.Preloader.preloadForClients([
        'modules/lancer-automations/FX/audio/fall.mp3',
        'modules/lancer-automations/FX/svg/Falling.svg',
    ]);

    const seq = laSequence()
        .sound()
        .file('modules/lancer-automations/FX/audio/fall.mp3')
        .volume(_effectVolume(fx, 'fall'))
        .atLocation(token);

    await _appendActionBadge(seq, token, 'modules/lancer-automations/FX/svg/Falling.svg').play();
}

export async function playFallImpactFX(token)
{
    if (!_canPlay())
        return;
    await Sequencer.Preloader.preloadForClients([
        'jb2a.impact.boulder.02',
        'jb2a.impact.ground_crack.white.01',
        'modules/lancer-automations/FX/audio/fallImpact.mp3',
    ]);

    const scale = Math.floor(token.actor?.system?.size || 1);
    await laSequence()
        .effect()
        .file('jb2a.impact.boulder.02')
        .atLocation(token)
        .scale(scale / 2)
        .effect()
        .file('jb2a.impact.ground_crack.white.01')
        .atLocation(token)
        .scale(scale / 2)
        .belowTokens()
        .sound()
        .file('modules/lancer-automations/FX/audio/fallImpact.mp3')
        .volume(_weaponFx()?.getEffectVolume(0.7) ?? 0.7)
        .waitUntilFinished()
        .play();
}

export async function playSearchFX(token, target = null)
{
    if (!_canPlay())
        return;
    await Sequencer.Preloader.preloadForClients([
        'modules/lancer-automations/FX/audio/search.wav',
        'modules/lancer-automations/FX/svg/Search.svg',
        'jb2a.soundwave.01.blue',
        'jb2a.extras.tmfx.inpulse.circle.01.normal',
    ]);

    const seq = laSequence()
        .sound()
        .file('modules/lancer-automations/FX/audio/search.wav')
        .volume(_weaponFx()?.getEffectVolume(0.5) ?? 0.5)
        .effect()
        .file('jb2a.soundwave.01.blue')
        .atLocation(token)
        .scaleToObject(6);

    if (target)
    {
        seq.effect()
            .file('jb2a.extras.tmfx.inpulse.circle.01.normal')
            .atLocation(target)
            .preset('la_scaleToBurst', 0)
            .tint(0x4a9eff)
            .belowTokens();
    }

    await _appendActionBadge(seq, token, 'modules/lancer-automations/FX/svg/Search.svg').play();
}

export async function playSearchFoundFX(target)
{
    if (!_canPlay() || !target)
        return;
    await Sequencer.Preloader.preloadForClients([
        'modules/lancer-automations/FX/audio/found.wav',
        'jb2a.ui.indicator.bluegreen.02.03',
    ]);
    await laSequence()
        .sound()
        .file('modules/lancer-automations/FX/audio/found.wav')
        .volume(_weaponFx()?.getEffectVolume(0.5) ?? 0.5)
        .effect()
        .file('jb2a.ui.indicator.bluegreen.02.03')
        .atLocation(target)
        .scaleToObject(1.6)
        .duration(360)
        .fadeIn(90)
        .fadeOut(140)
        .repeats(5, 200)
        .play();
}

export async function playSearchFailFX(target)
{
    if (!_canPlay() || !target)
        return;
    await Sequencer.Preloader.preloadForClients([
        'modules/lancer-automations/FX/audio/foundfail.wav',
        'jb2a.extras.tmfx.outpulse.circle.01.normal',
    ]);
    await laSequence()
        .sound()
        .file('modules/lancer-automations/FX/audio/foundfail.wav')
        .volume(_weaponFx()?.getEffectVolume(0.5) ?? 0.5)
        .effect()
        .file('jb2a.extras.tmfx.outpulse.circle.01.normal')
        .atLocation(target)
        .preset("la_scaleToBurst", 0)
        .play();
}

export async function playScanFX(caster, target)
{
    if (!_canPlay())
        return;
    await Sequencer.Preloader.preloadForClients([
        'modules/lancer-automations/FX/audio/scan.mp3',
        'modules/lancer-automations/FX/svg/Scan.svg',
        'jb2a.markers_scifi.001.complete.003.white',
        'jb2a.zoning.outward.cone.once.bluegreen.01.02',
    ]);

    const seq = laSequence()
        .sound()
        .file('modules/lancer-automations/FX/audio/scan.mp3')
        .volume(_weaponFx()?.getEffectVolume(0.6) ?? 0.6);

    if (target)
    {
        seq.effect()
            .file('jb2a.zoning.outward.cone.once.bluegreen.01.02')
            .atLocation(caster)
            .rotateTowards(target)
            .scaleToObject(3)
            .effect()
            .file('jb2a.markers_scifi.001.complete.003.white')
            .atLocation(target)
            .scaleToObject(2.5)
            .belowTokens();
    }

    await _appendActionBadge(seq, caster, 'modules/lancer-automations/FX/svg/Scan.svg').play();
}

/** Success ping on a target: blue circle inpulse + confirm sound. */
export async function playTargetSuccessFX(token)
{
    if (!_canPlay())
        return;
    await Sequencer.Preloader.preloadForClients([
        'jb2a.extras.tmfx.inpulse.circle.03.fast',
        'modules/lancer-automations/FX/audio/targetSuccess.mp3',
    ]);
    await laSequence()
        .effect()
        .file('jb2a.extras.tmfx.inpulse.circle.03.fast')
        .atLocation(token)
        .preset("la_scaleToBurst", 0)
        .tint(0x4a9eff)
        .sound()
        .file('modules/lancer-automations/FX/audio/targetSuccess.mp3')
        .volume(_weaponFx()?.getEffectVolume(0.6) ?? 0.6)
        .play();
}

/** Builds attack context (source, targets, miss/crit sets) from a BasicAttackFlow state; used by the inline-FX map below. */
function _buildAttackContext(state)
{
    const sourceToken = state.actor?.getActiveTokens?.()[0] ?? state.actor?.token?.object ?? null;
    const hitResults = state.data?.hit_results ?? [];
    const accDiffTargets = state.data?.acc_diff?.targets ?? [];
    const targetTokens = [];

    for (let i = 0; i < Math.max(hitResults.length, accDiffTargets.length); i++)
    {
        const target = hitResults[i]?.target ?? accDiffTargets[i]?.target ?? null;
        if (target)
            targetTokens.push(target);
    }

    const targetsMissed = new Set(hitResults.filter(hitResult => !hitResult.hit).map(hitResult => hitResult.target?.id).filter(Boolean));
    const targetsCrit = new Set(hitResults.filter(hitResult => hitResult.crit).map(hitResult => hitResult.target?.id).filter(Boolean));
    return { sourceToken, targetTokens, targetsMissed, targetsCrit };
}

export async function playDefaultThrowFX(state)
{
    if (!_canPlay())
        return;

    const { sourceToken, targetTokens, targetsMissed } = _buildAttackContext(state);
    if (!sourceToken || targetTokens.length === 0)
        return;

    const fx = _weaponFx();
    await Sequencer.Preloader.preloadForClients([
        ...(fx ? ["modules/lancer-weapon-fx/soundfx/bladeswing.ogg", "modules/lancer-weapon-fx/soundfx/bladehit.ogg"] : []),
        "jb2a.ranged.02.projectile.01.yellow",
        "jb2a.impact.001.blue",
    ]);

    const volume = fx?.getEffectVolume(0.2) ?? 0.2;
    const launchDelay = 500;
    let launchIndex = 0;

    for (const target of targetTokens)
    {
        const seq = laSequence();
        const isFacingLeft = target.x < sourceToken.x;
        if (fx)
        {
            seq.sound()
                .file("modules/lancer-weapon-fx/soundfx/bladeswing.ogg")
                .volume(volume)
                .delay(750);
        }
        seq.effect()
            .xray(true)
            .aboveInterface(fx?.isEffectIgnoreLightingColoration() ?? false)
            .file("jb2a.ranged.02.projectile.01.yellow")
            .atLocation(sourceToken)
            .mirrorY(isFacingLeft)
            .stretchTo(target)
            .missed(targetsMissed.has(target.id))
            .waitUntilFinished(-700);

        if (!targetsMissed.has(target.id))
        {
            seq.effect()
                .xray(true)
                .aboveInterface(fx?.isEffectIgnoreLightingColoration() ?? false)
                .file("jb2a.impact.001.blue")
                .atLocation(target)
                .scale(0.5);
            if (fx)
            {
                seq.sound()
                    .file("modules/lancer-weapon-fx/soundfx/bladehit.ogg")
                    .volume(volume);
            }
        }

        const delayMs = launchDelay * launchIndex++;
        setTimeout(() => seq.play(), delayMs);
    }
}

/** Inline attack FX keyed by BasicAttackFlow state.data.title; main.js dispatches here after printAttackCard. */
export const LA_INLINE_ATTACK_FX = {
    'Ram': async (state) =>
    {
        if (!_canPlay())
            return;

        const { targetTokens, targetsMissed, targetsCrit } = _buildAttackContext(state);
        if (targetTokens.length === 0)
            return;

        const fx = _weaponFx();
        const volume = fx?.getEffectVolume(0.7) ?? 0.7;

        if (isRollResultFXEnabled())
            fx?.preloadMissAndCrit?.();

        const seq = laSequence();

        for (const target of targetTokens)
        {
            seq.sound()
                .file('modules/lancer-automations/FX/audio/ramImpact.wav')
                .playIf(!targetsMissed.has(target.id))
                .volume(volume);
            seq.effect()
                .xray(true)
                .aboveInterface(fx?.isEffectIgnoreLightingColoration() ?? false)
                .file('jb2a.impact.005.white')
                .playIf(!targetsMissed.has(target.id))
                .atLocation(target)
                .scaleToObject(2.5)
                .waitUntilFinished(-500);

            if (isRollResultFXEnabled())
            {
                if (targetsMissed.has(target.id) && fx?.addMissToSequence)
                    fx.addMissToSequence(seq, target.id);
                if (targetsCrit.has(target.id) && fx?.addCritToSequence)
                    fx.addCritToSequence(seq, target.id);
            }
        }

        await seq.play();
    },

    'Grapple': async (state) =>
    {
        if (!_canPlay())
            return;

        const { sourceToken, targetTokens, targetsMissed, targetsCrit } = _buildAttackContext(state);
        if (targetTokens.length === 0)
            return;

        const fx = _weaponFx();
        const volume = fx?.getEffectVolume(0.7) ?? 0.7;

        if (isRollResultFXEnabled())
            fx?.preloadMissAndCrit?.();

        const seq = laSequence();
        seq.sound()
            .file('modules/lancer-automations/FX/audio/grappleShot.wav')
            .volume(volume);

        for (const target of targetTokens)
        {
            if (sourceToken)
            {
                seq.effect()
                    .xray(true)
                    .aboveInterface(fx?.isEffectIgnoreLightingColoration() ?? false)
                    .file('jb2a.template_line_piercing.generic.01.orange')
                    .atLocation(sourceToken)
                    .stretchTo(target);
            }

            seq.sound()
                .file('modules/lancer-automations/FX/audio/grapplePull.wav')
                .playIf(!targetsMissed.has(target.id))
                .volume(volume);
            seq.effect()
                .xray(true)
                .aboveInterface(fx?.isEffectIgnoreLightingColoration() ?? false)
                .file('jb2a.markers.chain.standard.complete.02.grey')
                .playIf(!targetsMissed.has(target.id))
                .atLocation(target)
                .scaleToObject(1.5)
                .playbackRate(2)
                .fadeOut(500)
                .waitUntilFinished(-500);

            if (isRollResultFXEnabled())
            {
                if (targetsMissed.has(target.id) && fx?.addMissToSequence)
                    fx.addMissToSequence(seq, target.id);
                if (targetsCrit.has(target.id) && fx?.addCritToSequence)
                    fx.addCritToSequence(seq, target.id);
            }
        }

        await seq.play();
    }
};
