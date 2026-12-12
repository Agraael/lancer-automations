import { deployableOwnerActor, deployableOwnerToken, registerOwnActions, registerOwnMove } from './deployable-owner.js';
import { getExtraDeployableOpts } from './extra-deployables.js';
import { itemHasDeployable } from './deployable-lookup.js';
import { getLAFlag } from '../tools/flag-utils.js';
import { localize } from '../tools/string-utils.js';
import { renderLATemplateSync } from '../tools/template-utils.js';

function sourceItemSync(doc, lid)
{
    const stamped = getLAFlag(doc, 'sourceItemUuid');
    const item = stamped ? fromUuidSync(stamped) : null;
    if (item)
        return item;
    return deployableOwnerActor(doc)?.items?.find(candidate => itemHasDeployable(candidate, lid)) ?? null;
}

export function deployableSettings(tokenOrDoc)
{
    const doc = tokenOrDoc?.document ?? tokenOrDoc;
    const actor = doc?.actor;
    const lid = actor?.type === 'deployable' ? actor.system?.lid : null;
    if (!lid)
        return {};

    const uuidKey = doc.baseActor?.uuid ?? actor.uuid;

    for (const host of [sourceItemSync(doc, lid), deployableOwnerActor(doc)])
    {
        const opts = host ? (getExtraDeployableOpts(host, lid) ?? getExtraDeployableOpts(host, uuidKey)) : null;
        if (opts)
            return opts;
    }

    return {};
}

export function ownsActions(tokenOrDoc)
{
    return !!deployableSettings(tokenOrDoc).ownActions;
}

export function ownMoveCap(token)
{
    const settings = deployableSettings(token);
    if (!settings.ownMove)
        return null;

    const own = Number(settings.speed) || Number(token?.actor?.system?.speed) || 0;
    return own > 0 ? own : (Number(deployableOwnerToken(token)?.actor?.system?.speed) || 0);
}

export function ownEconomyControls(opts = {}, dataAttrs = '', indent = 38)
{
    return renderLATemplateSync('interactive/own-economy.html', {
        dataAttrs,
        indent,
        ownMove: opts.ownMove,
        ownActions: opts.ownActions,
        speed: opts.speed ?? '',
        moveLabel: localize('LA.ownEconomy.ownMove'),
        moveHint: localize('LA.ownEconomy.ownMoveHint'),
        speedLabel: localize('LA.ownEconomy.speed'),
        speedHint: localize('LA.ownEconomy.speedHint'),
        autoLabel: localize('LA.ownEconomy.auto'),
        actionsLabel: localize('LA.ownEconomy.ownActions'),
        actionsHint: localize('LA.ownEconomy.ownActionsHint'),
    });
}

export function bindOwnEconomy($root, onChange)
{
    $root.find('.la-own-economy [data-opt]').on('change', function ()
    {
        const row = this.closest('.la-own-economy');
        const key = this.dataset.opt;
        if (!row || !key)
            return;

        if (key === 'speed')
        {
            const raw = String(this.value ?? '').trim();
            onChange?.({ speed: raw === '' ? null : Number(raw) }, row);
            return;
        }

        if (key === 'ownMove')
        {
            const speed = row.querySelector('[data-opt="speed"]');
            if (speed)
                speed.disabled = !this.checked;
        }

        onChange?.({ [key]: this.checked || null }, row);
    });
}

export function readOwnEconomy(row)
{
    const field = key => row?.querySelector(`[data-opt="${key}"]`);
    const speed = String(field('speed')?.value ?? '').trim();
    return {
        ownMove: field('ownMove')?.checked || null,
        speed: speed === '' ? null : Number(speed),
        ownActions: field('ownActions')?.checked || null,
    };
}

registerOwnActions(ownsActions);
registerOwnMove(ownMoveCap);
