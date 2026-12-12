// Shared segmented T1|T2|T3 tier-gate control. Blank = Any. Reused across every LA link dialog.
import { renderLATemplateSync } from '../tools/template-utils.js';

// True where a tier can ever matter: NPC actor, NPC-owned item, or unowned item. Mech/pilot/deployable get no pills.
export function tierGateApplies(target)
{
    if (!target)
        return false;

    const doc = target.documentName ? target : (target.actor ?? target.document ?? target);

    if (doc.documentName === 'Item')
    {
        const owner = doc.parent;
        return !owner || owner.type === 'npc';
    }

    return doc.type === 'npc';
}

export function tierGateControl(currentTier = null, dataAttrs = '')
{
    const cur = Number(currentTier) || 0;
    const pills = [1, 2, 3].map(tier => ({ tier, active: cur === tier }));
    return renderLATemplateSync('interactive/tier-gate.html', { tier: cur || '', dataAttrs, pills });
}

export function readTierGate(gate)
{
    const el = gate?.jquery ? gate[0] : gate;
    const raw = Number(el?.getAttribute?.('data-tier')) || 0;
    return raw > 0 ? raw : null;
}

// $root is a jQuery element. onChange(tier|null, gateDomElement) fires on each pill click.
export function bindTierGate($root, onChange)
{
    $root.find('.la-tier-gate .la-tier-pill').on('click', function ()
    {
        const gate = this.closest('.la-tier-gate');
        if (!gate)
            return;

        const clicked = Number(this.getAttribute('data-tier')) || 0;
        const cur = Number(gate.getAttribute('data-tier')) || 0;
        const next = clicked === cur ? 0 : clicked;
        gate.setAttribute('data-tier', next ? String(next) : '');
        gate.querySelectorAll('.la-tier-pill').forEach(node =>
        {
            const tier = Number(node.getAttribute('data-tier')) || 0;
            node.classList.toggle('is-active', tier === next);
        });
        onChange?.(next > 0 ? next : null, gate);
    });
}

// NPC tier honoring tier_override, null for non-NPC / unowned (never tier-gated).
export function getOwnerTier(ownerActor, item = null)
{
    if (ownerActor?.type !== 'npc')
        return null;

    const override = Number(item?.system?.tier_override ?? 0);
    const tier = override > 0 ? override : (Number(ownerActor.system?.tier) || 1);
    return Math.max(1, Math.min(3, tier));
}

// A link applies unless gated to a tier the NPC owner is not. Non-NPC owners ignore the gate.
export function linkTierGate(entry, ownerActor, item = null)
{
    const gate = Number(entry?.tier ?? 0);
    if (!gate)
        return true;

    const ownerTier = getOwnerTier(ownerActor, item);
    if (ownerTier == null)
        return true;
    return gate === ownerTier;
}
