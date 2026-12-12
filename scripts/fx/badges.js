import { getModuleSetting } from '../tools/settings-utils.js';
import { escapeHtml } from '../tools/string-utils.js';
import { laSequence } from './sequence.js';
import { _weaponFx, _canPlay, _effectVolume, ACTION_FX_PREVIEW, _appendActionBadge } from './fx-kit.js';

// Per-action deltas for the shared action-badge chain; audio comes from ACTION_FX_PREVIEW (paths verified identical).
export const BADGE_FX = {
    freeAction: {
        svg: 'modules/lancer-automations/FX/svg/FreeAction.svg',
        heartbeat: 'jb2a.ui.heartbeat.01.green',
        heartbeatTint: 0xdcffdc,
        mid: [{ file: 'jb2a.extras.tmfx.inpulse.circle.01.normal', scaleToObject: 1.8, tint: 0xdcffdc }],
    },
    corePower: {
        svg: 'modules/lancer-automations/FX/svg/CorePower.svg',
        duration: 4500,
        // kept verbatim: preloads the blue heartbeat although the yellow one plays
        preload: [
            'modules/lancer-automations/FX/audio/corepower.wav',
            'modules/lancer-automations/FX/svg/CorePower.svg',
            'jb2a.on_token_buff.002.002.orangeyellow',
            'jb2a.template_circle.out_pulse.02.burst.greenorange',
            'jb2a.static_electricity.01.yellow',
            'jb2a.ui.heartbeat.01.blue',
        ],
        heartbeat: 'jb2a.ui.heartbeat.01.yellow',
        heartbeatTint: 0xff9930,
        mid: [
            { file: 'jb2a.template_circle.out_pulse.02.burst.greenorange', scaleToObject: 2.5, belowTokens: true },
            { file: 'jb2a.on_token_buff.002.002.orangeyellow', scaleToObject: 2 },
            { file: 'jb2a.static_electricity.01.yellow', scaleToObject: 1.4, opacity: 0.85, mask: true },
        ],
    },
    protocol: {
        svg: 'modules/lancer-automations/FX/svg/Protocol.svg',
        heartbeat: 'jb2a.ui.heartbeat.01.green',
        heartbeatTint: 0x20dfff,
        mid: [{ file: 'jb2a.extras.tmfx.inpulse.circle.01.normal', scaleToObject: 1.8, tint: 0x20dfff }],
    },
    activation: {
        svg: 'modules/lancer-automations/FX/svg/Activate.svg',
        heartbeat: 'jb2a.ui.heartbeat.01.green',
        heartbeatTint: 0x3fe6b8,
        mid: [{ file: 'jb2a.extras.tmfx.inpulse.circle.01.normal', scaleToObject: 1.8, tint: 0x3fe6b8 }],
    },
    reaction: {
        svg: 'modules/lancer-automations/FX/svg/Reaction.svg',
        heartbeat: 'jb2a.ui.heartbeat.01.purple',
        mid: [{ file: 'jb2a.extras.tmfx.inpulse.circle.01.normal', scaleToObject: 1.8, tint: 0xb070ff }],
    },
    fullAction: {
        svg: 'modules/lancer-automations/FX/svg/FullAction.svg',
        heartbeat: 'jb2a.ui.heartbeat.01.blue',
        mid: [{ file: 'jb2a.extras.tmfx.inpulse.circle.01.normal', scaleToObject: 1.8, tint: 0x4a9eff }],
    },
    quickAction: {
        svg: 'modules/lancer-automations/FX/svg/QuickAction.svg',
        heartbeat: 'jb2a.ui.heartbeat.01.blue',
        mid: [{ file: 'jb2a.extras.tmfx.inpulse.circle.01.normal', scaleToObject: 1.8, tint: 0x4a9eff }],
    },
    standingUp: {
        svg: 'modules/lancer-automations/FX/svg/Standing.svg',
        short: true,
        mid: [{ file: 'jb2a.extras.tmfx.inpulse.circle.01.normal', scaleToObject: 2 }],
    },
    prepare: {
        svg: 'modules/lancer-automations/FX/svg/Prepare.svg',
        short: true,
        mid: [{ file: 'jb2a.extras.tmfx.inpulse.circle.01.normal', scaleToObject: 2 }],
    },
    interact: {
        svg: 'modules/lancer-automations/FX/svg/Interact.svg',
        short: true,
        mid: [{ file: 'jb2a.extras.tmfx.inpulse.circle.01.normal', scaleToObject: 2 }],
    },
    handle: {
        svg: 'modules/lancer-automations/FX/svg/Handle.svg',
        short: true,
        mid: [{ file: 'jb2a.extras.tmfx.inpulse.circle.01.normal', scaleToObject: 2 }],
    },
    fullTech: {
        svg: 'modules/lancer-automations/FX/svg/FullTech.svg',
        heartbeat: 'jb2a.ui.heartbeat.01.green',
        heartbeatTint: 0x148a14,
        mid: [
            { file: 'jb2a.extras.tmfx.inpulse.circle.01.normal', scaleToObject: 2.5, tint: 0x3a7fff },
            { file: 'jb2a.static_electricity.03.blue02', scaleToObject: 2, playbackRate: 1.5 },
        ],
    },
    quickTech: {
        svg: 'modules/lancer-automations/FX/svg/QuickTech.svg',
        heartbeat: 'jb2a.ui.heartbeat.01.green',
        heartbeatTint: 0x148a14,
        mid: [
            { file: 'jb2a.extras.tmfx.inpulse.circle.01.normal', scaleToObject: 2, tint: 0x66aaff },
            { file: 'jb2a.static_electricity.03.blue02', scaleToObject: 1.5, playbackRate: 2 },
        ],
    },
    invade: {
        svg: 'modules/lancer-automations/FX/svg/Invade.svg',
        heartbeat: 'jb2a.ui.heartbeat.01.green',
        heartbeatTint: 0x148a14,
        mid: [
            { file: 'jb2a.extras.tmfx.inpulse.circle.01.normal', scaleToObject: 2, tint: 0x66ff66 },
            { file: 'jb2a.static_electricity.03.green02', scaleToObject: 1.5, playbackRate: 2 },
        ],
    },
    profile: {
        svg: 'modules/lancer-automations/FX/svg/Profile.svg',
        short: true,
        pulse: true,
        heartbeat: 'jb2a.ui.heartbeat.01.blue',
        heartbeatTint: 0x5f8dd3,
        mid: [{ file: 'jb2a.extras.tmfx.inpulse.circle.01.normal', scaleToObject: 2, tint: 0x5f8dd3 }],
    },
    mod: {
        svg: 'modules/lancer-automations/FX/svg/Mod.svg',
        short: true,
        pulse: true,
        heartbeat: 'jb2a.ui.heartbeat.01.yellow',
        heartbeatTint: 0xffdd55,
        mid: [{ file: 'jb2a.extras.tmfx.inpulse.circle.01.normal', scaleToObject: 2, tint: 0xffdd55 }],
    },
    attack: {
        svg: 'modules/lancer-automations/FX/svg/Attack.svg',
        heartbeat: 'jb2a.ui.heartbeat.01.blue',
        heartbeatTint: 0xe8e8e8,
        mid: [{ file: 'jb2a.extras.tmfx.inpulse.circle.01.normal', scaleToObject: 2, tint: 0xdddddd }],
    },
    damage: {
        svg: 'modules/lancer-automations/FX/svg/Damage.svg',
        heartbeat: 'jb2a.ui.heartbeat.01.red',
        heartbeatTint: 0xff8080,
        mid: [{ file: 'jb2a.extras.tmfx.inpulse.circle.01.normal', scaleToObject: 2, tint: 0xff8080 }],
    },
    hase: {
        svg: 'modules/lancer-automations/FX/svg/Hull.svg',
        heartbeat: 'jb2a.ui.heartbeat.01.blue',
        mid: [{ file: 'jb2a.extras.tmfx.inpulse.circle.01.normal', scaleToObject: 2 }],
    },
    skill: {
        svg: 'modules/lancer-automations/FX/svg/Skill.svg',
        heartbeat: 'jb2a.ui.heartbeat.01.purple',
        heartbeatTint: 0xcd87de,
        mid: [{ file: 'jb2a.extras.tmfx.inpulse.circle.01.normal', scaleToObject: 2, tint: 0xcd87de }],
    },
};

export function badgeItemNameOn()
{
    return getModuleSetting('actionBadgeItemName') === true;
}

const _svgTextCache = new Map();
const _svgLabelCache = new Map();
const _svgAdvanceCache = new Map();

// Rendered advance of each tspan, in the text's local units.
function _measureTspanAdvances(svgMarkup)
{
    try
    {
        const holder = document.createElement('div');
        holder.style.cssText = 'position:absolute;left:-10000px;top:-10000px;visibility:hidden;';
        holder.innerHTML = svgMarkup.slice(svgMarkup.indexOf('<svg'));
        document.body.appendChild(holder);

        try
        {
            return [.../** @type {NodeListOf<SVGTSpanElement>} */ (holder.querySelectorAll('text tspan'))].map(el => el.getComputedTextLength?.() ?? 0);
        }
        finally
        {
            holder.remove();
        }
    }
    catch
    {
        return null;
    }
}

function _measureOriginalAdvance(svgPath, raw)
{
    if (_svgAdvanceCache.has(svgPath))
        return _svgAdvanceCache.get(svgPath);

    const advance = _measureTspanAdvances(raw)?.[0] ?? null;
    _svgAdvanceCache.set(svgPath, advance);
    return advance;
}

// Swap the banner's baked tspan text for a custom label; two lines + font shrink when it overflows.

export async function _badgeSvgWithLabel(svgPath, label)
{
    const key = `${svgPath}|${label}`;
    const cached = _svgLabelCache.get(key);

    if (cached)
        return cached;

    let raw = _svgTextCache.get(svgPath);

    if (!raw)
    {
        const response = await fetch(svgPath);
        if (!response.ok)
            return null;
        raw = await response.text();
        _svgTextCache.set(svgPath, raw);
    }

    const tspanMatch = raw.match(/(<tspan\b[^>]*>)([^<]+)(<\/tspan>)/);
    if (!tspanMatch)
        return null;

    const [full, open, original] = tspanMatch;
    const fontMatch = raw.match(/font-size:([\d.]+)px/);
    const fontSize = fontMatch ? Number(fontMatch[1]) : 74;
    const fitLen = Math.max(original.length, 12);
    const maxAdvance = Math.round(_measureOriginalAdvance(svgPath, raw) ?? (original.length * 0.62 * fontSize));
    const yMatch = open.match(/\by="([\d.-]+)"/);

    let lines;
    let initialScale;

    if (label.length > 20 && label.includes(' ') && yMatch)
    {
        // two small lines inside the strip: line 2 keeps the baked baseline, line 1 fills the vacated cap space
        initialScale = 0.44;
        const mid = Math.floor(label.length / 2);
        let split = -1;

        for (let pos = 0; pos < label.length; pos++)
        {
            if (label[pos] === ' ' && (split === -1 || Math.abs(pos - mid) < Math.abs(split - mid)))
                split = pos;
        }

        lines = [label.slice(0, split), label.slice(split + 1)];
    }
    else
    {
        initialScale = 1;
        lines = [label];
    }

    const buildSvg = (scaleValue) =>
    {
        const line1Y = yMatch ? (Number(yMatch[1]) - 0.72 * fontSize * (1 - scaleValue) + 1).toFixed(2) : null;

        const opens = lines.map((line, index) =>
        {
            let openTag = open;
            if (lines.length === 2 && index === 0)
                openTag = openTag.replace(/\by="[\d.-]+"/, `y="${line1Y}"`);
            if (index > 0)
                openTag = openTag.replace(/\bid="[^"]*"\s*/, '');
            return openTag;
        });

        let out = raw.replace(full, opens.map((openTag, index) => `${openTag}${escapeHtml(lines[index])}</tspan>`).join(''));
        if (scaleValue < 1)
            out = out.replace(/font-size:[\d.]+px/, `font-size:${(fontSize * scaleValue).toFixed(2)}px`);
        return out;
    };

    // shrink-only fit: measure the candidate, scale the font down if a line overflows the baked span
    let svg = buildSvg(initialScale);
    const advances = _measureTspanAdvances(svg);

    if (advances)
    {
        const worst = Math.max(...lines.map((line, index) => advances[index] ?? 0));
        if (worst > maxAdvance)
            svg = buildSvg(initialScale * (maxAdvance / worst));
    }
    else if (lines.length === 1 && label.length > fitLen)
        svg = buildSvg(Math.max(0.5, fitLen / label.length));

    const uri = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
    _svgLabelCache.set(key, uri);
    return uri;
}

// Shared chain: sound, badge, mid effects, heartbeat pair; short rows use the _appendActionBadge form instead.
async function _playBadgeFX(caster, action, svgOverride, label = null, tintOverride = null, heartbeatOverride = null)
{
    const fx = _weaponFx();
    if (!fx || !_canPlay())
        return;

    const entry = BADGE_FX[action];
    let svg = svgOverride ?? entry.svg;
    const audioSrc = ACTION_FX_PREVIEW[action].src;
    const audio = typeof audioSrc === 'function' ? audioSrc() : audioSrc;
    let preload = entry.preload;

    if (!preload)
    {
        preload = [audio, svg, ...entry.mid.map(part => part.file)];
        const heartbeatFile = heartbeatOverride ?? entry.heartbeat;
        if (heartbeatFile)
            preload.push(heartbeatFile);
    }

    await Sequencer.Preloader.preloadForClients(preload);

    if (label && badgeItemNameOn())
    {
        try
        {
            svg = (await _badgeSvgWithLabel(svg, label)) ?? svg;
        }
        catch
        { /* stock banner */ }
    }

    const seq = laSequence()
        .sound()
        .file(audio)
        .volume(_effectVolume(fx, action));

    if (!entry.short)
    {
        seq.effect()
            .xray(true)
            .aboveInterface(fx.isEffectIgnoreLightingColoration())
            .file(svg)
            .attachTo(caster, { align: 'bottom', edge: 'outer', offset: { y: -0.2 }, gridUnits: true })
            .scale(entry.scale ?? 0.09)
            .filter('Glow', { distance: 2, color: 0x000000 })
            .aboveInterface()
            .duration(entry.duration ?? 4000)
            .fadeIn(400)
            .fadeOut(800, { delay: -1200 });
    }

    for (const part of entry.mid)
    {
        const effect = seq.effect()
            .xray(true)
            .aboveInterface(fx.isEffectIgnoreLightingColoration())
            .file(part.file)
            .atLocation(caster)
            .scaleToObject(part.scaleToObject);

        if (tintOverride !== null)
            effect.tint(tintOverride);
        else if (part.tint !== undefined)
            effect.tint(part.tint);
        if (part.belowTokens)
            effect.belowTokens();
        if (part.opacity !== undefined)
            effect.opacity(part.opacity);
        if (part.mask)
            effect.mask(caster);
        if (part.playbackRate !== undefined)
            effect.playbackRate(part.playbackRate);
    }

    if (entry.short)
    {
        _appendActionBadge(seq, caster, svg, entry.duration ?? 3000, entry.badgeScale ?? 0.09);

        if (!entry.pulse)
        {
            await seq.play();
            return;
        }
    }

    for (const flipped of [false, true])
    {
        const beat = seq.effect()
            .xray(true)
            .aboveInterface(fx.isEffectIgnoreLightingColoration())
            .file(heartbeatOverride ?? entry.heartbeat)
            .attachTo(caster, { align: 'bottom', edge: 'outer' })
            .scale(0.4);

        if (flipped)
            beat.rotate(180);

        const beatTint = heartbeatOverride ? entry.heartbeatTint : (tintOverride ?? entry.heartbeatTint);
        if (beatTint !== undefined && beatTint !== null)
            beat.tint(beatTint);
        beat.filter('Glow', { distance: 2, color: 0x000000 })
            .aboveInterface()
            .playbackRate(1.8)
            .spriteAnchor({ y: flipped ? 0.1 : 1.05 });
    }

    await seq.play();
}

export async function playFreeActionFX(caster, svg = 'modules/lancer-automations/FX/svg/FreeAction.svg', label = null)
{
    await _playBadgeFX(caster, 'freeAction', svg, label);
}

export async function playCorePowerFX(caster, label = null)
{
    await _playBadgeFX(caster, 'corePower', undefined, label);
}

export async function playProtocolFX(caster, label = null)
{
    await _playBadgeFX(caster, 'protocol', undefined, label);
}

export async function playProfileFX(caster, label = null)
{
    await _playBadgeFX(caster, 'profile', undefined, label);
}

export async function playModFX(caster, label = null)
{
    await _playBadgeFX(caster, 'mod', undefined, label);
}

const ATTACK_TYPE_SVGS = {
    cqb: 'modules/lancer-automations/FX/svg/CQB.svg',
    cannon: 'modules/lancer-automations/FX/svg/Cannon.svg',
    launcher: 'modules/lancer-automations/FX/svg/Launcher.svg',
    melee: 'modules/lancer-automations/FX/svg/Melee.svg',
    nexus: 'modules/lancer-automations/FX/svg/Nexus.svg',
    rifle: 'modules/lancer-automations/FX/svg/Rifle.svg',
};

function _weaponAttackSvg(weapon)
{
    if (!weapon)
        return 'modules/lancer-automations/FX/svg/Attack.svg';

    const sys = weapon.system ?? {};
    const profile = sys.active_profile ?? sys.profiles?.[sys.selected_profile_index ?? 0];
    const words = `${profile?.type ?? ''} ${sys.weapon_type ?? ''}`.toLowerCase().split(/[^a-z]+/);

    for (const word of words)
    {
        if (ATTACK_TYPE_SVGS[word])
            return ATTACK_TYPE_SVGS[word];
    }

    return 'modules/lancer-automations/FX/svg/Weapon.svg';
}

export async function playAttackRollFX(token, weapon, title = null)
{
    await _playBadgeFX(token, 'attack', _weaponAttackSvg(weapon), weapon?.name ?? title);
}

export async function playDamageRollFX(token, title = null)
{
    await _playBadgeFX(token, 'damage', undefined, title);
}

export const HASE_FX = {
    hull: { svg: 'modules/lancer-automations/FX/svg/Hull.svg', tint: 0x800000, heartbeat: 'jb2a.ui.heartbeat.01.red' },
    agi: { svg: 'modules/lancer-automations/FX/svg/Agility.svg', tint: 0x808000, heartbeat: 'jb2a.ui.heartbeat.01.yellow' },
    sys: { svg: 'modules/lancer-automations/FX/svg/System.svg', tint: 0x008080, heartbeat: 'jb2a.ui.heartbeat.01.blue' },
    eng: { svg: 'modules/lancer-automations/FX/svg/Engineer.svg', tint: 0x008000, heartbeat: 'jb2a.ui.heartbeat.01.green' },
    grit: { svg: 'modules/lancer-automations/FX/svg/Grit.svg', tint: 0xff6600, heartbeat: 'jb2a.ui.heartbeat.01.yellow' },
    tier: { svg: 'modules/lancer-automations/FX/svg/Tier.svg', tint: 0xff6600, heartbeat: 'jb2a.ui.heartbeat.01.yellow' },
};

export async function playStatRollFX(token, statPath, skillItem = null, title = null)
{
    if (skillItem?.type === 'skill' || statPath === 'system.curr_rank')
    {
        await _playBadgeFX(token, 'skill', undefined, skillItem?.name ?? title);
        return;
    }

    const statFx = HASE_FX[String(statPath ?? '').replace(/^system\./, '')];

    if (statFx)
    {
        await _playBadgeFX(token, 'hase', statFx.svg, null, statFx.tint, statFx.heartbeat);
        return;
    }

    await _playBadgeFX(token, 'skill', undefined, title);
}


export async function playActivationFX(caster, svg = 'modules/lancer-automations/FX/svg/Activate.svg', label = null)
{
    await _playBadgeFX(caster, 'activation', svg, label);
}

export async function playReactionFX(caster, svg = 'modules/lancer-automations/FX/svg/Reaction.svg', label = null)
{
    await _playBadgeFX(caster, 'reaction', svg, label);
}

export async function playFullActionFX(caster, label = null)
{
    await _playBadgeFX(caster, 'fullAction', undefined, label);
}

export async function playQuickActionFX(caster, label = null)
{
    await _playBadgeFX(caster, 'quickAction', undefined, label);
}

export async function playStandingUpFX(caster)
{
    await _playBadgeFX(caster, 'standingUp');
}

export async function playPrepareFX(caster)
{
    await _playBadgeFX(caster, 'prepare');
}

export async function playInteractFX(caster)
{
    await _playBadgeFX(caster, 'interact');
}

export async function playHandleFX(caster)
{
    await _playBadgeFX(caster, 'handle');
}

export async function playFullTechFX(caster, label = null)
{
    await _playBadgeFX(caster, 'fullTech', undefined, label);
}

export async function playQuickTechFX(caster, label = null)
{
    await _playBadgeFX(caster, 'quickTech', undefined, label);
}

export async function playInvadeFX(caster, label = null)
{
    await _playBadgeFX(caster, 'invade', undefined, label);
}
