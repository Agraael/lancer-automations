import { isActionFXEnabled, isRollResultFXEnabled, isDamageImpactFXEnabled } from './statusFX.js';
import { getModuleSetting } from '../tools/settings-utils.js';
import { getLAFlag } from '../tools/flag-utils.js';
import { flowActionTitle } from '../tools/flow-title.js';
import { playStatsSound, playStatusSfxSound } from '../tah/sound.js';
import { isFriendly } from '../combat/overwatch.js';
import { laSequence } from './sequence.js';
import { _weaponFx, _canPlay, _effectVolume, ACTION_FX_PREVIEW } from './fx-kit.js';
import { playMineDetonationFX } from './shapes.js';
import { deployableSettings } from '../interactive/deployable-settings.js';
import { BADGE_FX, badgeItemNameOn, _badgeSvgWithLabel, playFreeActionFX, playCorePowerFX, playProtocolFX, playProfileFX, playModFX, playAttackRollFX, playDamageRollFX, HASE_FX, playStatRollFX, playActivationFX, playReactionFX, playFullActionFX, playQuickActionFX, playPrepareFX, playInteractFX, playHandleFX, playFullTechFX, playQuickTechFX, playInvadeFX } from './badges.js';
import { playBoostFX } from './core-actions.js';

/**
 * Resolve a placeable token for an actor, preferring one on the current scene.
 */
function _tokenForActor(actor)
{
    if (!actor)
        return null;
    if (actor.token?.object)
        return actor.token.object;

    const sceneId = canvas?.scene?.id;
    const tokens = actor.getActiveTokens() || [];
    return tokens.find(token => token?.scene?.id === sceneId) || tokens[0] || null;
}

export function _flowSourceToken(flow)
{
    const actor = flow?.state?.actor;
    if (!actor)
        return null;

    const direct = _tokenForActor(actor);
    if (direct)
        return direct;

    // Pilot actor with no on-scene token: fall back to the active mech's token.
    const activeMech = actor.system?.active_mech?.value;
    return activeMech ? _tokenForActor(activeMech) : null;
}

/**
 * Resolve the action object from a flow (TechAttackFlow, ActivationFlow, SystemFlow).
 * preFlow hooks fire BEFORE initActivationData, so state.data.action/title are null;
 * fall back to state.data.action_path (Lancer's key) or the default "system.actions.0".
 */
function _flowAction(flow)
{
    const data = flow?.state?.data;
    if (!data)
        return null;
    if (data.action)
        return data.action;

    const item = flow.state.item;
    if (!item)
        return null;

    const path = data.action_path || data.path || 'system.actions.0';
    return foundry.utils.getProperty(item, path) || null;
}

/** Resolve the title for a flow, falling back to the resolved action's name or item name. */
function _flowTitle(flow)
{
    const title = flowActionTitle(flow?.state);
    if (title)
        return title;

    const action = _flowAction(flow);
    return action?.name || flow?.state?.item?.name || null;
}

/** Tag LID → activation label (mirror of ACTIVATION_TAG_MAP in misc-tools.js). */
const _NPC_TAG_TO_ACTIVATION = {
    tg_quick_action: 'Quick',
    tg_full_action: 'Full',
    tg_quick_tech: 'Quick Tech',
    tg_full_tech: 'Full Tech',
    tg_protocol: 'Protocol',
    tg_reaction: 'Reaction',
    tg_free_action: 'Free',
    tg_invade: 'Invade',
};

/**
 * Resolve the activation label (Quick / Full / Quick Tech / Full Tech / Protocol / …) for a flow.
 * Handles mech/pilot actions (action.activation), NPC tech features (system.tech_type),
 * and NPC feature SystemFlows (activation tag / system.type fallback).
 */
export function _flowResolveActivationLabel(flow)
{
    if (flow?.state?.la_extraData?.asReaction)
        return 'Reaction';
    if (flow?.state?.la_extraData?.costActivation)
        return flow.state.la_extraData.costActivation;

    const item = flow?.state?.item;

    if (item?.type === 'npc_feature')
    {
        if (item.system?.type === 'Tech')
        {
            const techType = item.system.tech_type;
            if (techType === 'Quick')
                return 'Quick Tech';
            if (techType === 'Full')
                return 'Full Tech';
        }

        for (const tag of (item.system?.tags ?? []))
        {
            const mapped = _NPC_TAG_TO_ACTIVATION[tag?.lid];
            if (mapped)
                return mapped;
        }

        const sysType = item.system?.type;
        if (sysType === 'Quick' || sysType === 'Full' || sysType === 'Protocol'
            || sysType === 'Reaction' || sysType === 'Free')
            return sysType;
    }

    return _flowAction(flow)?.activation || null;
}

/** Titles of actions that already play their own specific FX; skip generic Quick/Full dispatch for these. */
const _TITLES_WITH_SPECIFIC_FX = new Set([
    'Skirmish', 'Barrage', 'Ram', 'Grapple', 'End Grapple', 'Break Free',
    'Boost', 'Hide', 'Search', 'Scan', 'Handle', 'Interact', 'Prepare',
    'Disengage', 'Dismount', 'Eject', 'Boot Up', 'Shut Down', 'Standing Up',
    'Fall', 'Teleport', 'Reactor Meltdown', 'Fight', 'Fragment Signal', 'Fragment Signal (NPC)',
    'Overcharge', 'Overcharge (NPC)', 'Stabilize', 'Full Repair', 'Mount', 'Jockey',
    'Lock On', 'Bolster', 'Aid', 'Brace',
]);

// Queued action FX play one after another, each held at least this long since Sequencer's play() resolves early.
const FX_MIN_HOLD_MS = 1500;
let _actionFxChain = Promise.resolve();

// Play functions are async, a bare undefined means no FX (title handled elsewhere).
export function queueActionFx(fn, sourceToken = null, actionKey = null)
{
    const play = () =>
    {
        const result = fn();
        if (result && sourceToken)
            Hooks.callAll('lancer-automations.actionFx', sourceToken, typeof actionKey === 'function' ? actionKey() : actionKey);
        return result;
    };

    _actionFxChain = _actionFxChain.then(() =>
    {
        const result = play();
        if (!result)
            return undefined;
        return Promise.all([result, new Promise(resolve => setTimeout(resolve, FX_MIN_HOLD_MS))]);
    }).catch(err => console.error('lancer-automations | action FX failed:', err));
}

const _queueActionFx = queueActionFx;

/** Dispatch a tech-tier or generic-tier action FX based on activation + title. */
export function playActionFxByActivation(activation, token, title, { nameOnBadge = true } = {})
{
    _queueActionFx(() => _playActionFxForActivation(activation, token, title, nameOnBadge), token, () => _activationFxKey(activation, token, title));
}

/** Mirrors the dispatch below so callers can name the FX before it plays. */
function _activationFxKey(activation, token, title)
{
    if (_isMineDetonation(token, title))
        return 'mineDetonation';
    if (title === 'Boost')
        return 'boost';
    if (activation === 'Profile')
        return 'profile';
    if (activation === 'Mod')
        return 'mod';
    if (activation === 'Quick Tech')
        return 'quickTech';
    if (activation === 'Full Tech')
        return 'fullTech';
    if (_TITLES_WITH_SPECIFIC_FX.has(title))
        return null;
    if (activation === 'Quick')
        return 'quickAction';
    if (activation === 'Full')
        return 'fullAction';
    if (activation === 'Protocol')
        return 'protocol';
    if (activation === 'Free')
        return 'freeAction';
    if (activation === 'Reaction')
        return 'reaction';
    return 'activation';
}

const _SIMPLE_TITLE_FX = { Handle: 'handle', Interact: 'interact', Prepare: 'prepare' };

function _statRollFxKey(statPath, skillItem)
{
    if (skillItem?.type === 'skill' || statPath === 'system.curr_rank')
        return 'skill';
    return HASE_FX[String(statPath ?? '').replace(/^system\./, '')] ? 'hase' : 'skill';
}

function _isMineDetonation(token, title)
{
    const actor = token?.actor;
    if (actor?.type !== 'deployable' || actor.system?.type !== 'Mine')
        return false;
    return title === actor.name || title === deployableSettings(token).activationAction;
}

function _playActionFxForActivation(activation, token, title, nameOnBadge = true)
{
    const actor = token?.actor;

    if (_isMineDetonation(token, title))
    {
        if (!getLAFlag(actor,'mineFxDisabled'))
            return playMineDetonationFX(token);
        return undefined;
    }

    const label = nameOnBadge ? title : null;
    if (title === 'Boost')
        return playBoostFX(token);
    if (activation === 'Profile')
        return playProfileFX(token, label);
    if (activation === 'Mod')
        return playModFX(token, label);
    if (activation === 'Quick Tech')
        return playQuickTechFX(token, label);
    if (activation === 'Full Tech')
        return playFullTechFX(token, label);

    if (!_TITLES_WITH_SPECIFIC_FX.has(title))
    {
        if (activation === 'Quick')
            return playQuickActionFX(token, label);
        if (activation === 'Full')
            return playFullActionFX(token, label);
        if (activation === 'Protocol')
            return playProtocolFX(token, label);

        if (activation === 'Free')
        {
            const svg = title === 'Squeeze'
                ? 'modules/lancer-automations/FX/svg/Squeeze.svg'
                : 'modules/lancer-automations/FX/svg/FreeAction.svg';

            return playFreeActionFX(token, svg, title === 'Squeeze' ? null : label);
        }

        if (activation === 'Reaction')
        {
            const svg = title === 'Overwatch'
                ? 'modules/lancer-automations/FX/svg/Overwatch.svg'
                : 'modules/lancer-automations/FX/svg/Reaction.svg';

            return playReactionFX(token, svg, title === 'Overwatch' ? null : label);
        }

        return playActivationFX(token, undefined, label);
    }

    return undefined;
}

// Runs inside the flow queue's HUD gate so a queued card only badges when it actually shows.
export function playRollHudFx(stepName, state)
{
    try
    {
        const token = _flowSourceToken({ state });
        if (!token)
            return;

        if (stepName === 'showAttackHUD')
        {
            if (state.name !== 'WeaponAttackFlow' && state.name !== 'BasicAttackFlow')
                return;
            if (state.la_extraData?.suppressAttackFX)
                return;

            const weapon = state.item;
            const title = (state.data?.title || weapon?.name || 'Attack').replace(/^[A-Z][A-Z ]+ :: /, '');

            if (_TITLES_WITH_SPECIFIC_FX.has(title))
                return;
            _queueActionFx(() => playAttackRollFX(token, weapon, title), token, 'attack');
            return;
        }

        if (stepName === 'showDamageHUD')
        {
            if ((state.data?.hit_results?.length ?? 0) > 0 || state.la_extraData?.fromAttackCard)
                return;

            const damageTitle = state.data?.title;
            _queueActionFx(() => playDamageRollFX(token, damageTitle === 'Damage Roll' ? null : damageTitle || null), token, 'damage');
            return;
        }

        if (stepName === 'showStatRollHUD')
            _queueActionFx(() => playStatRollFX(token, state.data?.path, state.item, state.data?.title || null), token, () => _statRollFxKey(state.data?.path, state.item));
    }
    catch (err)
    {
        console.warn('lancer-automations | roll HUD fx failed:', err);
    }
}

/** Fires invade FX when TechAttackFlow starts with `invade: true`, else dispatches by activation. */
Hooks.on('lancer.preFlow.TechAttackFlow', (flow) =>
{
    const token = _flowSourceToken(flow);
    if (!token)
        return;

    if (flow.state.data?.invade)
    {
        _queueActionFx(() => playInvadeFX(token), token, 'invade');
        return;
    }

    _queueActionFx(() => _playActionFxForActivation(_flowResolveActivationLabel(flow), token, _flowTitle(flow)), token, () => _activationFxKey(_flowResolveActivationLabel(flow), token, _flowTitle(flow)));
});

/** Fires Core Power FX when a CoreActiveFlow starts. Skipped when no core energy remains (Lancer aborts at checkCorePower). */
Hooks.on('lancer.preFlow.CoreActiveFlow', (flow) =>
{
    const token = _flowSourceToken(flow);
    if (!token)
        return;
    if (token.actor?.system?.core_energy === 0)
        return;
    _queueActionFx(() => playCorePowerFX(token, _flowTitle(flow)), token, 'corePower');
});

/** Fires Quick/Full Tech or generic Quick FX when ActivationFlow/SystemFlow starts. */
Hooks.on('lancer.preFlow.ActivationFlow', (flow) =>
{
    const token = _flowSourceToken(flow);
    if (token)
        _queueActionFx(() => _playActionFxForActivation(_flowResolveActivationLabel(flow), token, _flowTitle(flow)), token, () => _activationFxKey(_flowResolveActivationLabel(flow), token, _flowTitle(flow)));
});
Hooks.on('lancer.preFlow.SystemFlow', (flow) =>
{
    const token = _flowSourceToken(flow);
    if (token)
        _queueActionFx(() => _playActionFxForActivation(_flowResolveActivationLabel(flow), token, _flowTitle(flow)), token, () => _activationFxKey(_flowResolveActivationLabel(flow), token, _flowTitle(flow)));
});

/** Fires the generic activation FX when a BondPowerFlow starts. */
Hooks.on('lancer.preFlow.BondPowerFlow', (flow) =>
{
    const token = _flowSourceToken(flow);
    if (token)
        _queueActionFx(() => playActivationFX(token, undefined, _flowTitle(flow)), token, 'activation');
});

/** Fires the generic activation FX when a TalentFlow prints a rank card. */
Hooks.on('lancer.preFlow.TalentFlow', (flow) =>
{
    const token = _flowSourceToken(flow);
    if (token)
        _queueActionFx(() => playActivationFX(token, undefined, _flowTitle(flow)), token, 'activation');
});

/** Fires named action FX when a SimpleActivationFlow starts with a matching title. */
Hooks.on('lancer.preFlow.SimpleActivationFlow', (flow) =>
{
    const token = _flowSourceToken(flow);
    if (!token)
        return;

    const title = _flowTitle(flow);
    if (title === 'Prepare' && !flow.state?.item)
        return;

    _queueActionFx(() =>
    {
        if (title === 'Handle')
            return playHandleFX(token);
        if (title === 'Interact')
            return playInteractFX(token);
        if (title === 'Prepare')
            return playPrepareFX(token);
        return _playActionFxForActivation(_flowResolveActivationLabel(flow), token, title);
    }, token, () => _SIMPLE_TITLE_FX[title] ?? _activationFxKey(_flowResolveActivationLabel(flow), token, title));
});

function _playGenericPrintActivationFX(flow)
{
    if (!getModuleSetting('treatGenericPrintAsActivation'))
        return;

    const token = _flowSourceToken(flow);
    if (token)
        _queueActionFx(() => playActivationFX(token), token, 'activation');
}

Hooks.on('lancer.preFlow.SimpleHTMLFlow', _playGenericPrintActivationFX);
Hooks.on('lancer.preFlow.SendUnknownToChat', _playGenericPrintActivationFX);

/** Per-damage-type JB2A impact sprite played on the damaged target token. */
const DAMAGE_IMPACT_FX = {
    kinetic:   'jb2a.impact.009.white',
    energy:    'jb2a.impact.003.blue',
    explosive: 'jb2a.impact.005.orange',
    variable:  'jb2a.impact.007.purple',
    infection: 'jb2a.impact.011.green02',
    heat:      'jb2a.impact.004.orange',
    burn:      'jb2a.impact.014.002.orangeyellow',
    armor:     'jb2a.impact.008.orange',
    hit_overshield: 'jb2a.impact.010.blue',
};

export const DAMAGE_IMPACT_DELAY_MS = 250;

export function damageImpactHits(amount)
{
    return Math.max(1, Math.floor((Number(amount) || 0) / 3));
}

/** Damage-type impact at the target token: one hit per 3 damage inflicted, staggered, each at a random offset. */
export async function playDamageImpactFX(type, target, amount = null)
{
    if (!isDamageImpactFXEnabled() || typeof Sequencer === 'undefined' || !target)
        return;

    const key = String(type ?? '').toLowerCase().trim();
    const file = DAMAGE_IMPACT_FX[key];

    if (!file)
        return;

    const tokenSize = Number(target?.document?.width ?? target?.w ?? 1);
    const gridSize = canvas?.grid?.size ?? 100;
    const radius = (tokenSize * gridSize) / 2;

    const randomOffset = () =>
    {
        const angle = Math.random() * Math.PI * 2;
        const randomRadius = Math.random() * radius;
        return { x: Math.cos(angle) * randomRadius, y: Math.sin(angle) * randomRadius };
    };

    const hits = damageImpactHits(amount);
    await Sequencer.Preloader.preloadForClients([file]);
    const seq = laSequence();

    for (let hit = 0; hit < hits; hit++)
    {
        const effect = seq.effect()
            .file(file)
            .atLocation(target, { offset: randomOffset() })
            .scaleToObject(2.5)
            .aboveInterface()
            .playbackRate(0.8)
            .delay(hit * DAMAGE_IMPACT_DELAY_MS);

        if (key === 'hit_overshield')
            effect.filter('ColorMatrix', { saturate: -1, brightness: 1.3 });
    }

    seq.play();
}

export async function playBonusAddedFX(token, origin = null)
{
    if (!_canPlay() || !token)
        return;

    const arrow = origin
        ? (isFriendly(origin, token)
            ? 'jb2a.zoning.directional.once.bluegreen.line400.03'
            : 'jb2a.zoning.directional.once.redyellow.line400.03')
        : null;

    const preload = ['jb2a.extras.tmfx.inpulse.circle.04'];
    if (arrow)
        preload.push(arrow);
    await Sequencer.Preloader.preloadForClients(preload);
    const seq = laSequence();

    if (arrow && origin && origin.id !== token.id)
    {
        seq.effect()
            .file(arrow)
            .atLocation(origin)
            .stretchTo(token)
            .playbackRate(2.5);
    }

    seq.effect()
        .file('jb2a.extras.tmfx.inpulse.circle.04')
        .atLocation(token)
        .preset('la_scaleToBurst', 0);
    seq.play();
    playStatusSfxSound('bonus');
}

/** Status applied on a token. Kept separate from the bonus ping so the two can diverge. */
export async function playStatusAddedFX(token, origin = null)
{
    if (!_canPlay() || !token)
        return;

    const arrow = origin
        ? (isFriendly(origin, token)
            ? 'jb2a.zoning.directional.once.bluegreen.line400.03'
            : 'jb2a.zoning.directional.once.redyellow.line400.03')
        : null;

    const preload = ['jb2a.extras.tmfx.inpulse.circle.04'];
    if (arrow)
        preload.push(arrow);
    await Sequencer.Preloader.preloadForClients(preload);
    const seq = laSequence();

    if (arrow && origin && origin.id !== token.id)
    {
        seq.effect()
            .file(arrow)
            .atLocation(origin)
            .stretchTo(token)
            .playbackRate(2.5);
    }

    seq.effect()
        .file('jb2a.extras.tmfx.inpulse.circle.04')
        .atLocation(token)
        .preset('la_scaleToBurst', 0);
    seq.play();
    playStatusSfxSound('status');
}

/** Failure ping on a target: red miss + border inpulse + deny sound. */
export async function playTargetFailFX(token)
{
    if (!_canPlay())
        return;
    await Sequencer.Preloader.preloadForClients([
        'jb2a.extras.tmfx.border.circle.inpulse.01.normal',
        'jb2a.ui.miss.red',
        'modules/lancer-automations/FX/audio/targetFail.wav',
    ]);
    await laSequence()
        .effect()
        .file('jb2a.extras.tmfx.border.circle.inpulse.01.normal')
        .atLocation(token)
        .scaleToObject(2)
        .effect()
        .file('jb2a.ui.miss.red')
        .atLocation(token)
        .scaleToObject(1.5)
        .xray(true)
        .aboveInterface()
        .sound()
        .file('modules/lancer-automations/FX/audio/targetFail.wav')
        .volume(_weaponFx()?.getEffectVolume(0.6) ?? 0.6)
        .play();
}

const _activeSeqBySource = new Map();
const _effectIdToSource = new Map();
const _sourceKey = (src) => src?.id ?? src?.uuid ?? (typeof src === 'string' ? src : null);

const _bumpSource = (key, delta) =>
{
    if (!key)
        return;

    const count = (_activeSeqBySource.get(key) ?? 0) + delta;
    if (count <= 0)
        _activeSeqBySource.delete(key);
    else
        _activeSeqBySource.set(key, count);
};

Hooks.on('createSequencerEffect', data =>
{
    const key = _sourceKey(data?.source);
    if (!key)
        return;

    const effectId = data?.id ?? data?.effectData?.id;
    if (effectId)
        _effectIdToSource.set(effectId, key);
    _bumpSource(key, +1);
});
Hooks.on('endedSequencerEffect', data =>
{
    const effectId = data?.id ?? data?.effectData?.id;

    if (effectId && _effectIdToSource.has(effectId))
    {
        const key = _effectIdToSource.get(effectId);
        _effectIdToSource.delete(effectId);
        _bumpSource(key, -1);
        return;
    }

    _bumpSource(_sourceKey(data?.source), -1);
});

async function _waitForSourceEffectsToEnd(sourceToken, { initialMs = 200, pollMs = 100, timeoutMs = 10000 } = {})
{
    if (!sourceToken)
        return;

    const id = sourceToken.id ?? sourceToken.uuid;
    const baseline = _activeSeqBySource.get(id) ?? 0;
    await new Promise(resolve => setTimeout(resolve, initialMs));
    const start = Date.now();

    while (Date.now() - start < timeoutMs)
    {
        if ((_activeSeqBySource.get(id) ?? 0) <= baseline)
            return;
        await new Promise(resolve => setTimeout(resolve, pollMs));
    }
}

const INVADE_INJECT_FILE = 'jb2a.energy_strands.in.green.01';

export async function playInvadeInjectFX(state)
{
    const choices = (state?.la_extraData?.invadeChoices ?? []).filter(choice => choice.name && choice.target);
    if (!choices.length || !isActionFXEnabled() || typeof Sequencer === 'undefined')
        return;

    try
    {
        const badgeSvg = BADGE_FX.invade.svg;
        await Sequencer.Preloader.preloadForClients([INVADE_INJECT_FILE, badgeSvg]);
        await _waitForSourceEffectsToEnd(state?.actor?.getActiveTokens?.()?.[0]);

        const fx = _weaponFx();
        const seq = laSequence();
        let index = 0;

        for (const choice of choices)
        {
            const token = /** @type {any} */ (fromUuidSync(choice.target))?.object;
            if (!token)
                continue;

            const badge = badgeItemNameOn() ? ((await _badgeSvgWithLabel(badgeSvg, choice.name)) ?? badgeSvg) : badgeSvg;
            const delay = index++ * 250;
            seq.effect()
                .file(INVADE_INJECT_FILE)
                .attachTo(token)
                .scaleToObject(1.6)
                .playbackRate(1.5)
                .xray(true)
                .delay(delay);
            seq.effect()
                .xray(true)
                .file(badge)
                .attachTo(token, { align: 'bottom', edge: 'outer', offset: { y: -0.2 }, gridUnits: true })
                .scale(BADGE_FX.invade.scale ?? 0.09)
                .filter('Glow', { distance: 2, color: 0x000000 })
                .aboveInterface()
                .duration(BADGE_FX.invade.duration ?? 4000)
                .fadeIn(400)
                .fadeOut(800, { delay: -1200 })
                .delay(delay);
            seq.sound()
                .file(ACTION_FX_PREVIEW.invadeHit.src())
                .volume(_effectVolume(fx, 'invadeHit'))
                .delay(delay);
        }

        await seq.play();
    }
    catch (e)
    {
        console.error('lancer-automations | invade inject fx failed:', e);
    }
}

export async function playHitMissMarkers(state, { waitUntilDone = false } = {})
{
    if (!isActionFXEnabled() || typeof Sequencer === 'undefined')
        return;

    try
    {
        const hitResults = state?.data?.hit_results ?? [];
        if (!hitResults.length)
            return;
        await Sequencer.Preloader.preloadForClients([
            'jb2a.ui.miss.red',
            'jb2a.ui.critical.yellow',
            'jb2a.ui.hit.blue',
        ]);

        const sourceToken = state?.actor?.getActiveTokens?.()?.[0];
        await _waitForSourceEffectsToEnd(sourceToken);
        const seq = laSequence();
        let last = null;
        let markerIndex = 0;

        for (const hitResult of hitResults)
        {
            const tokenObj = hitResult?.target?.object ?? hitResult?.target;
            if (!tokenObj)
                continue;

            let file;
            let soundKey;

            if (hitResult.crit)
            {
                file = 'jb2a.ui.critical.yellow';
                soundKey = 'crit';
            }
            else if (hitResult.hit)
            {
                file = 'jb2a.ui.hit.blue';
                soundKey = 'hit';
            }
            else
            {
                file = 'jb2a.ui.miss.red';
                soundKey = 'miss';
            }

            const delay = markerIndex++ * 250;
            last = seq.effect()
                .file(file)
                .attachTo(tokenObj)
                .scale(0.5)
                .xray(true)
                .aboveInterface()
                .delay(delay);
            setTimeout(() => playStatsSound(soundKey), delay);
        }

        if (waitUntilDone && last)
        {
            last.waitUntilFinished();
            await seq.play();
            return;
        }

        seq.play();
    }
    catch (e)
    {
        console.error('lancer-automations | miss/crit overlay failed:', e);
    }
}

const _missCritOverlayHandler = async (flow) =>
{
    if (flow?.state?.la_extraData?.invadeAfterHit)
        return;
    await playHitMissMarkers(flow?.state);
};

Hooks.on('lancer.postFlow.BasicAttackFlow', _missCritOverlayHandler);
Hooks.on('lancer.postFlow.WeaponAttackFlow', _missCritOverlayHandler);
Hooks.on('lancer.postFlow.TechAttackFlow', _missCritOverlayHandler);

const STAT_PULSE_SUCCESS = 'jb2a.template_circle.radar.loop.800px.001.pulse.greenpurple';
const STAT_PULSE_FAIL    = 'jb2a.template_circle.radar.loop.800px.001.pulse.purplered';

export async function playContestedOutcomeFX(winnerToken, loserToken)
{
    if (!isRollResultFXEnabled() || typeof Sequencer === 'undefined')
        return;

    try
    {
        await Sequencer.Preloader.preloadForClients([
            'jb2a.ui.success.green', 'jb2a.ui.failure.red',
            STAT_PULSE_SUCCESS, STAT_PULSE_FAIL
        ]);

        if (winnerToken)
        {
            laSequence()
                .effect()
                .file(STAT_PULSE_SUCCESS)
                .atLocation(winnerToken)
                .scaleToObject(3)
                .belowTokens()
                .duration(1500)
                .fadeIn(200)
                .fadeOut(400)
                .play();
            laSequence()
                .effect()
                .file('jb2a.ui.success.green')
                .attachTo(winnerToken)
                .scale(0.5)
                .xray(true)
                .aboveInterface()
                .play();
            playStatsSound('success');
        }

        if (loserToken)
        {
            laSequence()
                .effect()
                .file(STAT_PULSE_FAIL)
                .atLocation(loserToken)
                .scaleToObject(3)
                .belowTokens()
                .duration(1500)
                .fadeIn(200)
                .fadeOut(400)
                .play();
            laSequence()
                .effect()
                .file('jb2a.ui.failure.red')
                .attachTo(loserToken)
                .scale(0.5)
                .xray(true)
                .aboveInterface()
                .play();
            playStatsSound('fail');
        }
    }
    catch (e)
    {
        console.error('lancer-automations | contested outcome FX failed:', e);
    }
}

export async function playStatRollOutcomeFX(token, success, { waitForActiveFX = true } = {})
{
    if (!isRollResultFXEnabled() || typeof Sequencer === 'undefined' || !token)
        return;

    try
    {
        const file = success ? 'jb2a.ui.success.green' : 'jb2a.ui.failure.red';
        const pulse = success ? STAT_PULSE_SUCCESS : STAT_PULSE_FAIL;
        const soundKey = success ? 'success' : 'fail';
        await Sequencer.Preloader.preloadForClients([file, pulse]);

        if (waitForActiveFX)
        {
            await _waitForSourceEffectsToEnd(token);
            await new Promise((resolve) => setTimeout(resolve, 600));
        }

        laSequence()
            .effect()
            .file(pulse)
            .atLocation(token)
            .scaleToObject(3)
            .belowTokens()
            .duration(1500)
            .fadeIn(200)
            .fadeOut(400)
            .play();
        laSequence()
            .effect()
            .file(file)
            .attachTo(token)
            .scale(0.5)
            .xray(true)
            .aboveInterface()
            .play();
        playStatsSound(soundKey);
    }
    catch (e)
    {
        console.error('lancer-automations | stat roll overlay failed:', e);
    }
}

const _statRollOverlayHandler = async (flow) =>
{
    if (flow?.state?.la_extraData?.suppressStatFX)
        return;

    const total = flow?.state?.data?.result?.roll?.total;
    if (typeof total !== 'number')
        return;

    const sourceToken = flow?.state?.actor?.getActiveTokens?.()?.[0];
    if (!sourceToken)
        return;

    const targetVal = flow?.state?.la_extraData?.targetVal ?? 10;
    await playStatRollOutcomeFX(sourceToken, total >= targetVal);
};

Hooks.on('lancer.postFlow.StatRollFlow', _statRollOverlayHandler);
