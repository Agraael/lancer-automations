// Extra Config dialog for items. First feature: per-type auto-consume opt-out.

import {
    CANONICAL_TYPES, RESOURCE_LABELS, CONSUME_ON_MODES,
    _detectResources, _subResources,
    getAutoConsumeDisabled,
    setItemAutoConsumeDisabled,
    setItemAutoConsumeDisabledAll,
    getSubAutoConsumeDisabled,
    setSubAutoConsumeDisabled,
    getConsumeOn,
    setConsumeOn,
} from './extra-config.js';
import { itemActionSubs, detectHitGatedScopes } from '../combat/per-frequency-tags.js';
import { localize, escapeHtml } from '../tools/string-utils.js';
import { getExtraDeployableOpts, setExtraDeployableOpts, getDeployableInfoSync, setHidePrimaryAction } from './deployables.js';
import { tierGateControl, bindTierGate, tierGateApplies } from './tier-gate.js';
import { ownEconomyControls, bindOwnEconomy } from './deployable-settings.js';
import { getLinkedDeployables } from './extra-deployables.js';
import { getLAFlag } from '../tools/flag-utils.js';
import { rootHiddenByDefault } from './root-activation.js';
import { isWeaponItem } from '../utils/lancer-token.js';
import { LADialog } from '../tools/la-dialog.js';
import { renderLATemplateSync } from '../tools/template-utils.js';

const TYPE_DESCRIPTIONS = {
    uses:        'Limited N - decrement uses on activation.',
    loading:     'Loading - flip to unloaded on activation.',
    charged:     'Recharge - flip to uncharged on activation (NPC features).',
    perTurn:     'Per-turn limit - increment used-this-turn counter.',
    perRound:    'Per-round limit - increment used-this-round counter.',
    perScene:    'Per-encounter limit - increment used-this-encounter counter.',
    perMission:  'Per-mission limit - increment used-this-mission counter, reset on full repair.',
    reserveUsed: 'Reserve - mark used on activation.',
};

const CONSUME_ON_LABELS = { auto: 'Auto', activation: 'On attack', hit: 'On hit' };
const PER_X_TYPES = new Set(['perTurn', 'perRound', 'perScene', 'perMission']);

export function openExtraConfigDialog(item)
{
    if (!item || item.documentName !== 'Item')
    {
        ui.notifications.warn(localize('LA.notify.extraConfigInvalidItem'));
        return;
    }

    const present = _detectResources(item);
    const subs = itemActionSubs(item).map(sub => ({ ...sub, types: _subResources(sub.data, { item, key: sub.key }) })).filter(sub => sub.types.length);
    const isWeapon = isWeaponItem(item);

    const renderContent = () =>
    {
        const disabled = getAutoConsumeDisabled(item);
        const detectedHit = new Set(detectHitGatedScopes(item));

        const consumeOn = (type) =>
        {
            if (!isWeapon || !PER_X_TYPES.has(type))
                return null;

            const mode = getConsumeOn(item, type);
            const autoLabel = `Auto (${detectedHit.has(type) ? 'on hit' : 'on attack'})`;
            return CONSUME_ON_MODES.map(candidate => ({ value: candidate, selected: candidate === mode, label: candidate === 'auto' ? autoLabel : CONSUME_ON_LABELS[candidate] }));
        };

        const typeRow = (type, off) => ({ type, off, label: RESOURCE_LABELS[type], desc: TYPE_DESCRIPTIONS[type] ?? '' });

        const autoConsume = present.length || subs.length
            ? {
                allDisabled: present.every(type => disabled.has(type))
                    && subs.every(sub => sub.types.every(type => getSubAutoConsumeDisabled(item, sub.key).has(type))),
                rows: present.map(type => ({ ...typeRow(type, disabled.has(type)), consumeOn: consumeOn(type) })),
                subs: subs.map(sub =>
                {
                    const subDisabled = getSubAutoConsumeDisabled(item, sub.key);
                    return { key: sub.key, title: sub.name ?? sub.key, rows: sub.types.map(type => typeRow(type, subDisabled.has(type))) };
                }),
            }
            : null;

        const nativeLids = item.type === 'frame'
            ? [...(item.system?.core_system?.deployables || []), ...(item.system?.traits ?? []).flatMap(trait => trait?.deployables ?? [])]
            : (item.system?.deployables || []);

        const actorKeys = new Set(getLAFlag(item, 'extraDeployableActors') || []);

        const deps = [...new Set([...nativeLids, ...getLinkedDeployables(item)])].map(lid =>
        {
            const linkedActor = actorKeys.has(lid) ? /** @type {any} */ (fromUuidSync(lid)) : null;

            const info = linkedActor
                ? { name: linkedActor.name, img: linkedActor.img, actions: (linkedActor.system?.actions ?? []).map(action => action?.name).filter(Boolean) }
                : (getDeployableInfoSync(lid, item.actor) || {});

            const safeLid = escapeHtml(lid);
            const opts = getExtraDeployableOpts(item, lid) || {};
            return {
                lid,
                name: info.name || lid,
                img: info.img || 'icons/svg/hazard.svg',
                range: opts.range ?? '',
                count: opts.count ?? '',
                tierGate: tierGateApplies(item) ? tierGateControl(opts.tier, `data-lid="${safeLid}"`) : '',
                ownEconomy: ownEconomyControls(opts, `data-lid="${safeLid}"`, 38, info.actions ?? []),
            };
        });

        return renderLATemplateSync('interactive/extra-config.html', { itemName: item.name, autoConsume, deps, hidePrimary: getLAFlag(item, 'hidePrimaryAction') ?? rootHiddenByDefault(item) });
    };

    const dlg = new LADialog({
        title: localize('LA.dialogTitle.extraConfig'),
        content: `<div class="la-ec-body">${renderContent()}</div>`,
        buttons: {
            close: { label: localize('LA.common.close') },
        },
        default: 'close',
        render: (html) =>
        {
            const wire = () =>
            {
                html.find('.la-ec-toggle').on('change', async (ev) =>
                {
                    const type = String($(ev.currentTarget).data('type') ?? '');
                    if (!CANONICAL_TYPES.includes(type))
                        return;

                    const checked = ev.currentTarget.checked === true;
                    await setItemAutoConsumeDisabled(item, type, !checked);
                    rerender();
                });
                html.find('.la-ec-sub-toggle').on('change', async (ev) =>
                {
                    const subKey = String($(ev.currentTarget).data('subKey') ?? '');
                    const type = String($(ev.currentTarget).data('type') ?? '');

                    if (!subKey || !PER_X_TYPES.has(type))
                        return;
                    await setSubAutoConsumeDisabled(item, subKey, type, ev.currentTarget.checked !== true);
                    rerender();
                });
                html.find('.la-ec-consume-on').on('change', async (ev) =>
                {
                    const type = String($(ev.currentTarget).data('type') ?? '');
                    const mode = String($(ev.currentTarget).val() ?? 'auto');

                    if (!PER_X_TYPES.has(type) || !CONSUME_ON_MODES.includes(mode))
                        return;
                    await setConsumeOn(item, type, mode);
                    rerender();
                });
                html.find('.la-ec-toggle-all').on('change', async (ev) =>
                {
                    const disableAll = ev.currentTarget.checked === true;
                    await setItemAutoConsumeDisabledAll(item, disableAll);
                    rerender();
                });
                html.find('.la-ec-dep-range').on('change', async (ev) =>
                {
                    const lid = String($(ev.currentTarget).data('lid') ?? '');
                    if (!lid)
                        return;

                    const raw = String($(ev.currentTarget).val() ?? '').trim();
                    const range = raw === '' ? null : Number(raw);
                    await setExtraDeployableOpts(item, lid, { range });
                });
                html.find('.la-ec-dep-count').on('change', async (ev) =>
                {
                    const lid = String($(ev.currentTarget).data('lid') ?? '');
                    if (!lid)
                        return;

                    const raw = String($(ev.currentTarget).val() ?? '').trim();
                    const count = raw === '' ? null : Number(raw);
                    await setExtraDeployableOpts(item, lid, { count });
                });
                html.find('.la-ec-hide-primary').on('change', async (ev) =>
                {
                    const hidden = /** @type {HTMLInputElement} */ (ev.currentTarget).checked === true;
                    await setHidePrimaryAction(item, hidden === rootHiddenByDefault(item) ? null : hidden);
                });
                bindTierGate(html, async (tier, gate) =>
                {
                    const lid = gate.getAttribute('data-lid');
                    if (lid)
                        await setExtraDeployableOpts(item, lid, { tier });
                });
                bindOwnEconomy(html, async (opts, row) =>
                {
                    const lid = row.dataset.lid;
                    if (lid)
                        await setExtraDeployableOpts(item, lid, opts);
                });
            };

            const rerender = () =>
            {
                html.find('.la-ec-body').html(renderContent());
                wire();
            };

            wire();
        },
    }, { width: 380, height: 'auto', classes: ['lancer-dialog-base', 'lancer-no-title'] });

    dlg.render(true);
}
