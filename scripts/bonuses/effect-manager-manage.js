import { _resolveEmTarget } from "./effect-manager-targets.js";
import { getLAFlag, setLAFlag, unsetLAFlag, getLAFlags } from "../tools/flag-utils.js";
import {
    removeGlobalBonus,
    removeConstantBonus,
    unlinkBonusFromItem,
    unlinkBonusFromActor,
    getBonusDetailString,
    getBonusUsesInfo,
    getV3DefenseRows,
    setItemBonusOff,
    isItemBonusOff,
    itemAttachmentOrigin,
} from "./genericBonuses.js";
import { getBonusConditionHint } from "./bonus-condition.js";
import { tierGateControl, bindTierGate, tierGateApplies } from "../interactive/tier-gate.js";
import { htmlToElement } from "../tools/dom-utils.js";
import { renderLATemplateSync } from "../tools/template-utils.js";
import { durationText, sourceName } from "./status-tooltip.js";
import { v3ConditionLabel } from "../tools/v3-condition.js";
import { updateRouted, deleteRouted } from "../tools/routed-update.js";

async function modifyEffectStack(targetID, effectID, delta)
{
    const target = canvas.tokens.get(targetID);
    if (!target)
        return;

    if (!game.user.isGM && !target.actor?.isOwner)
    {
        const effect = target.actor?.effects.get(effectID);
        if (!effect)
            return;

        const newStack = (effect.flags?.statuscounter?.value || effect.getFlag("temporary-custom-statuses", "stack") || 1) + delta;
        if (newStack <= 0)
            await deleteRouted(effect);
        else
            await updateRouted(effect, { "flags.statuscounter.value": newStack, ...(newStack > 1 ? { "flags.statuscounter.visible": true } : {}) });
        return;
    }

    const customStatusApi = game.modules.get("temporary-custom-statuses")?.api;

    if (customStatusApi)
    {
        await customStatusApi.modifyStack(target.actor, effectID, delta);

        const effect = target.actor.effects.get(effectID);

        if (effect)
        {
            const newStack = effect.flags?.statuscounter?.value || effect.getFlag("temporary-custom-statuses", "stack") || 1;

            if (newStack > 1)
            {
                await effect.update(/** @type {any} */({
                    "flags.statuscounter.visible": true
                }));
            }
        }
    }
    else
    {
        const effect = target.actor.effects.get(effectID);

        if (effect)
        {
            const currentStack = effect.flags?.statuscounter?.value || effect.getFlag("temporary-custom-statuses", "stack") || 1;
            const newStack = currentStack + delta;

            if (newStack <= 0)
                await effect.delete();
            else
            {
                await effect.update(/** @type {any} */({
                    "flags.statuscounter.value": newStack,
                    "flags.statuscounter.visible": newStack > 1
                }));
            }
        }
    }
}

async function pushRemoveEffect(targetID, effectID)
{
    // Supports token id (scene token), actor UUID (prototype), and item UUID (item-carried).
    const { actor, item, token } = _resolveEmTarget(targetID);
    const doc = item ?? (token ? token.actor : actor);

    if (!doc)
        return;

    const canWrite = game.user.isGM || doc.isOwner;

    if (canWrite)
        await doc.deleteEmbeddedDocuments("ActiveEffect", [effectID]);
    else if (item || (actor && !token))
    {
        game.socket.emit('module.lancer-automations', {
            action: "removeEffectFromDoc",
            payload: {
                docUuid: doc.uuid,
                effectID
            }
        });
    }
    else
    {
        game.socket.emit('module.lancer-automations', {
            action: "removeEffectById",
            payload: {
                targetID: token.id,
                sceneId: token.document?.parent?.id ?? null,
                effectID
            }
        });
    }
}

function renderBonusDetails(bonus)
{
    if (bonus.type === 'multi' && Array.isArray(bonus.bonuses))
        return `[${bonus.bonuses.map(getBonusDetailString).join(' | ')}]`;
    return `(${getBonusDetailString(bonus)})`;
}

// Manage Tab. Templates are `disabled:true` by design; still show them so users can remove.
function isTemplateAE(effect)
{
    const laFlags = getLAFlags(effect);
    return laFlags?.isItemTemplate === true || laFlags?.isActorTemplate === true;
}

export function updateManageTabCount(html)
{
    const targetID = String(html.find('#manage-target').val());
    const { actor } = _resolveEmTarget(targetID);

    if (!actor)
    {
        html.find('#manage-tab-count').text('');
        return;
    }

    const effectCount = actor.effects.filter(effect =>
        (isTemplateAE(effect) || !effect.disabled) && (effect.icon || effect.img) && !getLAFlag(effect,"linkedBonusId")
    ).length;

    const bonusCount = (getLAFlag(actor,"global_bonuses") || []).length
        + (getLAFlag(actor,"constant_bonuses") || []).length
        + (getLAFlag(actor,"bonusTemplates") || []).length
        + getV3DefenseRows(actor).length;

    const total = effectCount + bonusCount;
    html.find('#manage-tab-count').text(total > 0 ? `(${total})` : '');
}

export function updateManageList(html, dialog)
{
    const targetID = String(html.find('#manage-target').val());
    const { actor } = _resolveEmTarget(targetID);
    const list = html.find('#manage-list');
    list.empty();

    if (!actor)
        return;

    const effects = actor.effects.filter(effect =>
        (isTemplateAE(effect) || !effect.disabled) &&
        (effect.icon || effect.img) &&
        !getLAFlag(effect,"linkedBonusId")
    );

    if (effects.length === 0)
        list.html('<p class="te-manage-empty">No effects found.</p>');

    effects.forEach(effect =>
    {
        const dur = getLAFlag(effect,'duration') || (game.modules.get('csm-lancer-qol')?.active ? effect.getFlag('csm-lancer-qol', 'duration') : null);
        const consumption = getLAFlag(effect,'consumption');

        const stack = effect.flags?.statuscounter?.value ||
            effect.flags?.['temporary-custom-statuses']?.stack || 0;

        let durText = "Indefinite";
        if (getLAFlags(effect))
            durText = durationText(effect) || "Indefinite";
        else if (dur)
            durText = `${dur.label}, ${dur.turns}t`;

        let triggerLabel = null;

        if (consumption?.trigger)
        {
            triggerLabel = Array.isArray(consumption.trigger)
                ? consumption.trigger.join(', ')
                : consumption.trigger;

            if (consumption.itemId)
                triggerLabel += ` ID:${consumption.itemId}`;
            else if (consumption.itemLid)
                triggerLabel += ` ${consumption.itemLid}`;
        }

        const item = $(htmlToElement(renderLATemplateSync('effect-manager/manage-effect-row.html', {
            img: effect.img,
            name: effect.name,
            duration: durText,
            trigger: triggerLabel,
            hasTrigger: triggerLabel !== null,
            stack: stack > 0 ? stack : 0,
            tierGate: isTemplateAE(effect) && tierGateApplies(actor) ? tierGateControl(getLAFlag(effect,'tier'), `data-effect-id="${effect.id}"`) : '',
        })));

        bindTierGate(item, async (tier) =>
        {
            if (tier)
                await setLAFlag(effect,'tier', tier);
            else
                await unsetLAFlag(effect,'tier');
        });

        item.find('.te-delete-btn').click(async () =>
        {
            await pushRemoveEffect(targetID, effect.id);
            setTimeout(() => updateManageList(html, dialog), 200);
        });

        item.find('.stack-btn').click(async (ev) =>
        {
            const action = $(ev.currentTarget).data('action');
            const delta = action === 'inc' ? 1 : -1;
            await modifyEffectStack(targetID, effect.id, delta);
            setTimeout(() => updateManageList(html, dialog), 200);
        });

        list.append(item);
    });

    const bonusList = html.find('#manage-bonus-list');
    bonusList.empty();
    const globalBonuses = getLAFlag(actor,"global_bonuses") || [];
    const constantBonuses = getLAFlag(actor,"constant_bonuses") || [];
    const bonusTemplates = getLAFlag(actor,"bonusTemplates") || [];

    const allBonuses = [
        ...globalBonuses.map(bonus => ({ ...bonus, _kind: 'global', _off: isItemBonusOff(actor, bonus) })),
        ...constantBonuses.map(bonus => ({ ...bonus, _kind: 'constant', _off: isItemBonusOff(actor, bonus) })),
        ...bonusTemplates.map(template => ({ ...(template.bonusData || {}), _kind: 'template', _templateId: template.id, _addOptions: template.addOptions, uses: template.lastRuntimeUses ?? template.bonusData?.uses })),
        ...getV3DefenseRows(actor).map(({ bonus, off, inactive, replaced }) => ({ ...bonus, _kind: 'data', _off: off, _inactive: inactive, _replaced: replaced }))
    ];

    updateManageTabCount(html);

    if (allBonuses.length > 0)
    {
        bonusList.append(htmlToElement('<p class="te-manage-heading">Bonuses</p>'));
        allBonuses.forEach(bonus =>
        {
            const source = sourceName(bonus);
            const origin = itemAttachmentOrigin(bonus);
            let sourceIcon = 'fa-link';
            let sourceText = source || '';

            if (source && origin === 'automation')
            {
                sourceIcon = 'fa-gear';
                sourceText = `Automation on ${source}`;
            }
            else if (source && origin === 'hand')
                sourceText = `${source} · remove it in its L.A menu`;

            if (bonus._replaced)
            {
                sourceIcon = 'fa-right-left';
                sourceText = 'Replaced by automation';
            }

            const condHint = getBonusConditionHint(bonus);
            const uses = getBonusUsesInfo(actor, bonus);

            const bonusRow = $(htmlToElement(renderLATemplateSync('effect-manager/manage-bonus-row.html', {
                id: bonus.id,
                name: bonus.name,
                kindKey: bonus._kind,
                kind: { constant: 'constant', template: 'template', data: 'data' }[bonus._kind] ?? '',
                isData: bonus._kind === 'data',
                laMark: !!origin,
                conditional: !!condHint,
                details: renderBonusDetails(bonus),
                replaced: !!bonus._replaced,
                off: !!bonus._off,
                inactive: !!bonus._inactive,
                dimmed: !!(bonus._off || bonus._inactive || bonus._replaced),
                switchable: !bonus._replaced && (bonus._kind === 'data' || (bonus._kind !== 'template' && !!bonus.sourceItemUuid)),
                hasUses: !!uses,
                uses: uses?.label,
                onUse: !!uses?.onUse,
                lids: bonus.itemLids?.length > 0 ? bonus.itemLids.join(', ') : '',
                itemId: bonus.itemId,
                flows: bonus.rollTypes?.length > 0 ? bonus.rollTypes.join(', ') : '',
                sourceIcon,
                sourceText,
                dataCondition: bonus.dataCondition ? `while ${v3ConditionLabel(bonus.dataCondition)}` : '',
                tierGate: tierGateApplies(actor) && bonus._kind !== 'data' ? tierGateControl(bonus.tier, `data-bonus-id="${bonus.id}"`) : '',
            })));

            bonusRow.find('.manage-bonus-toggle-btn').click(async () =>
            {
                await setItemBonusOff(actor, bonus.id, !bonus._off);
                setTimeout(() => updateManageList(html, dialog), 200);
            });
            if (condHint)
                bonusRow.find('.te-bonus-cond').attr('title', condHint);

            bindTierGate(bonusRow, async (tier) =>
            {
                if (bonus._kind === 'template')
                {
                    const templates = foundry.utils.deepClone(getLAFlag(actor,'bonusTemplates') || []);
                    const record = templates.find((/** @type {any} */ tpl) => tpl.id === bonus._templateId);

                    if (!record)
                        return;
                    record.bonusData = record.bonusData ?? {};
                    if (tier)
                        record.bonusData.tier = tier;
                    else
                        delete record.bonusData.tier;
                    await setLAFlag(actor,'bonusTemplates', templates);
                    return;
                }

                const flagKey = bonus._kind === 'constant' ? 'constant_bonuses' : 'global_bonuses';
                const listCopy = foundry.utils.deepClone(getLAFlag(actor,flagKey) || []);
                const entry = listCopy.find((/** @type {any} */ stored) => stored.id === bonus.id);

                if (!entry)
                    return;
                if (tier)
                    entry.tier = tier;
                else
                    delete entry.tier;
                await setLAFlag(actor,flagKey, listCopy);
            });

            bonusRow.find('.manage-bonus-remove-btn').click(async () =>
            {
                if (bonus._kind === 'template')
                {
                    if (actor.documentName === 'Item')
                        await unlinkBonusFromItem({ items: [actor], templateId: bonus._templateId });
                    else
                        await unlinkBonusFromActor({ actors: [actor], templateId: bonus._templateId });
                }
                else if (bonus._kind === 'constant')
                    await removeConstantBonus(actor, bonus.id);
                else if (bonus.sourceItemUuid || bonus.sourceActorUuid)
                {
                    const source = /** @type {any} */ (fromUuidSync(bonus.sourceItemUuid ?? bonus.sourceActorUuid));
                    if (source?.documentName === 'Item')
                        await unlinkBonusFromItem({ items: [source], templateId: bonus.sourceTemplateId });
                    else if (source?.documentName === 'Actor')
                        await unlinkBonusFromActor({ actors: [source], templateId: bonus.sourceTemplateId });
                    else
                        await removeGlobalBonus(actor, bonus.id);
                }
                else
                    await removeGlobalBonus(actor, bonus.id);
                setTimeout(() => updateManageList(html, dialog), 200);
            });

            bonusList.append(bonusRow);
        });
    }

    if (dialog.position)
        dialog.setPosition({ height: 'auto', left: dialog.position.left, top: dialog.position.top });
}
