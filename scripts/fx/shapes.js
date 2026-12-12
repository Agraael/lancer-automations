import { laSequence } from './sequence.js';
import { _weaponFx, _canPlay, _effectVolume } from './fx-kit.js';

/**
 * One effect sized to a Burst around `location`, with an optional sound.
 * @param {Token|{x: number, y: number}} location
 * @param {Object} options
 * @param {string} options.file - Sequencer database path or file path
 * @param {number} [options.size=0] - Burst size
 * @param {string} [options.sound]
 * @param {number} [options.volume]
 * @returns {Promise<void>}
 */
export async function playBurstFX(location, { file, size = 0, sound = null, volume = null } = /** @type {any} */ ({}))
{
    if (typeof Sequencer === 'undefined' || !file || !location)
        return;

    const seq = laSequence();

    if (sound)
    {
        const section = seq.sound().file(sound);
        if (volume !== null)
            section.volume(volume);
    }

    seq.effect().file(file).atLocation(location).preset('la_scaleToBurst', size);
    await seq.play();
}

const GRENADE_THROW = { file: 'jb2a.throwable.throw.grenade', sound: 'modules/lancer-automations/FX/audio/extra/Grenadethrow.wav' };

const BLAST_FX = {
    mine: { file: 'jb2a.explosion.01.orange', sound: 'modules/lancer-automations/FX/audio/extra/mineDetonation.wav' },
    frag: { file: 'jb2a.explosion.01.orange', sound: 'modules/lancer-automations/FX/audio/extra/GrenadeExpl.wav' },
    smoke: { file: 'jb2a.smoke.puff.ring.01.white', sound: 'modules/lancer-automations/FX/audio/extra/smokeExpl.wav' },
};

function _appendBlast(seq, fx, position, { file, sound, volumeKey, size })
{
    return seq
        .sound()
        .file(sound)
        .volume(_effectVolume(fx, volumeKey))
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file(file)
        .atLocation(position)
        .size(size, { gridUnits: true });
}

export async function playGrenadeFX(sourceToken, point, { kind = 'frag', size = 5 } = {})
{
    const fx = _weaponFx();
    if (!fx || !_canPlay() || !sourceToken || !point)
        return;

    const blast = BLAST_FX[kind] ?? BLAST_FX.frag;
    const position = { x: point.x, y: point.y };
    await Sequencer.Preloader.preloadForClients([GRENADE_THROW.file, GRENADE_THROW.sound, blast.sound, blast.file]);

    const seq = laSequence()
        .sound()
        .file(GRENADE_THROW.sound)
        .volume(_effectVolume(fx, 'itemFx') * 0.7)
        .delay(700)
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file(GRENADE_THROW.file)
        .atLocation(sourceToken)
        .stretchTo(position)
        .playbackRate(1.5)
        .waitUntilFinished(-200);

    await _appendBlast(seq, fx, position, { ...blast, volumeKey: 'itemFx', size }).play();
}

export async function playMineDetonationFX(mineToken, { kind = 'mine', size = 5 } = {})
{
    const fx = _weaponFx();
    if (!fx || !_canPlay() || !mineToken)
        return;

    const blast = BLAST_FX[kind] ?? BLAST_FX.mine;
    const position = { x: mineToken.center?.x ?? mineToken.x, y: mineToken.center?.y ?? mineToken.y };
    await Sequencer.Preloader.preloadForClients([
        blast.sound,
        'modules/lancer-automations/FX/svg/Mine.svg',
        blast.file,
    ]);
    await _appendBlast(laSequence(), fx, position, { ...blast, volumeKey: 'mineDetonation', size })
        .effect()
        .file('modules/lancer-automations/FX/svg/Mine.svg')
        .atLocation(position)
        .scaleIn(0.01, 500)
        .scale(0.09)
        .scaleOut(0.01, 900)
        .filter('Glow', { distance: 2, color: 0x000000 })
        .aboveInterface()
        .duration(3000)
        .fadeIn(400)
        .fadeOut(800)
        .play();
}

const BARRIER_FX = { flash: 'jb2a.impact.010.blue', panel: 'jb2a.wall_of_force.horizontal.blue' };

export async function playBarrierFX(fromToken, toToken)
{
    const fx = _weaponFx();
    if (!fx || !_canPlay() || !fromToken?.center || !toToken?.center)
        return;

    const middle = { x: (fromToken.center.x + toToken.center.x) / 2, y: (fromToken.center.y + toToken.center.y) / 2 };
    await Sequencer.Preloader.preloadForClients([BARRIER_FX.flash, BARRIER_FX.panel]);
    await laSequence()
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file(BARRIER_FX.flash)
        .atLocation(middle)
        .size(1.4, { gridUnits: true })
        .effect()
        .xray(true)
        .aboveInterface(fx.isEffectIgnoreLightingColoration())
        .file(BARRIER_FX.panel)
        .atLocation(middle)
        .rotateTowards({ x: toToken.center.x, y: toToken.center.y })
        .size({ width: 0.32, height: 2.3 }, { gridUnits: true })
        .delay(50)
        .duration(2600)
        .fadeIn(300)
        .fadeOut(600)
        .play();
}
