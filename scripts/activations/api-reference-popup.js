import { getApiEntries, getTriggerHelperEntries, apiDocUrl } from '../setup/codemirror-hints.js';
import { localizeFormat } from '../tools/string-utils.js';
import { laTemplatePath, renderLATemplate } from '../tools/template-utils.js';

const MAX_HITS = 80;

// Shown before any search; everything else is reachable from the search box.
const CURATED_GROUPS = [
    { label: 'LA.apiRef.group.cancelModify', names: ['triggerData.cancel', 'triggerData.cancelAction', 'triggerData.cancelAttack', 'triggerData.cancelTechAttack', 'triggerData.cancelCheck', 'triggerData.cancelChange', 'triggerData.cancelTriggeredMove', 'triggerData.changeTriggeredMove', 'triggerData.cancelStructure', 'triggerData.cancelStress', 'triggerData.cancelStructureOutcome', 'triggerData.cancelStressOutcome', 'triggerData.cancelHpChange', 'triggerData.cancelHeatChange', 'triggerData.modifyHpChange', 'triggerData.modifyHeatChange', 'triggerData.modifyRoll', 'triggerData.reroll', 'triggerData.changeRoll'] },
    { label: 'LA.apiRef.group.reachReactor', names: ['triggerData.startRelatedFlow', 'triggerData.startRelatedFlowToReactor', 'triggerData.sendMessageToReactor', 'triggerData.askToActivate', 'asOwner', 'triggerData.endActivation', 'triggerData.debugActivation'] },
    { label: 'LA.apiRef.group.attacksRolls', names: ['executeBasicAttack', 'executeTechAttack', 'executeDamageRoll', 'executeSkirmish', 'executeBarrage', 'attackWith', 'beginWeaponAttackFlow', 'executeStatRoll', 'executeForceCheck', 'executeContestedCheck', 'openHaseContestCard', 'executeSaveVsEffect'] },
    { label: 'LA.apiRef.group.activations', names: ['executeSimpleActivation', 'executeItemActivation', 'setItemAsActivated', 'getActivatedItems', 'isItemActivated', 'endItemActivation'] },
    { label: 'LA.apiRef.group.effects', names: ['applyEffectsToTokens', 'removeEffectsByNameFromTokens', 'findEffectOnToken', 'findEffectsOnToken', 'findEffectFrom', 'hasStatus', 'getAllEffects', 'deleteEffect', 'consumeEffectCharge', 'triggerEffectImmunity', 'ensureLinkedEffect', 'linkEffectToItem', 'applyMark', 'findMarkedTokens', 'clearMarks'] },
    { label: 'LA.apiRef.group.bonuses', names: ['addGlobalBonus', 'removeGlobalBonus', 'addConstantBonus', 'removeConstantBonus', 'getGlobalBonuses', 'getConstantBonuses', 'ensureLinkedBonus', 'linkBonusToItem', 'unlinkBonusFromItem', 'getLinkedBonuses', 'injectBonusToFlowState'] },
    { label: 'LA.apiRef.group.cardsChoices', names: ['startChoiceCard', 'confirmCard', 'askCard', 'pickCard', 'pickItem', 'startVoteCard', 'openChoiceMenu'] },
    { label: 'LA.apiRef.group.tokensCanvas', names: ['chooseToken', 'placeToken', 'moveToken', 'knockBackToken', 'placeZone', 'findZones', 'clearZones', 'placeDeployable', 'spawnHardCover', 'createAura', 'ensureAura', 'findAura', 'getTokensInAura', 'deleteAuras'] },
    { label: 'LA.apiRef.group.hudActions', names: ['addExtraActions', 'removeExtraActions', 'resolveGrant', 'findGrantedAction', 'isGrantStale', 'sweepStaleGrants', 'lockActorAction', 'unlockActorAction', 'lockActorActionTypes', 'unlockActorActionTypes', 'disableActorAction', 'enableActorAction', 'disableActorActionTypes', 'enableActorActionTypes', 'destroyItem', 'disableItem', 'restoreItem', 'setActionOverlay', 'getActionOverlay', 'addExtraDeploymentLids', 'setHidePrimaryAction'] },
    { label: 'LA.apiRef.group.flagsGates', names: ['getActorFlags', 'addActorFlags', 'removeActorFlags', 'getItemFlags', 'addItemFlags', 'getTokenFlags', 'addTokenFlags', 'consumeGate', 'checkGate', 'clearGate', 'consumeOncePerRound', 'consumeOncePerTurn', 'getFlowFlag', 'setFlowFlag'] },
    { label: 'LA.apiRef.group.queries', names: ['getTokenDistance', 'getMinGridDistance', 'findItemByLid', 'getWeapons', 'getMaxWeaponRanges_WithBonus', 'isHostile', 'isFriendly', 'canProvokeReaction', 'hasLineOfSight', 'consumeItemResource', 'consumeAction', 'gainAction', 'getTier', 'tierValue'] },
];

function rowData(entry)
{
    const docName = entry.docName ?? entry.name;
    return { ...entry, docName, hasDoc: !!apiDocUrl(docName) };
}

function listContext(entries, byName, query)
{
    if (!query)
    {
        const groups = CURATED_GROUPS.map(group => ({ label: group.label, rows: group.names.map(name => byName.get(name)).filter(Boolean).map(rowData) }));
        return { groups: groups.filter(group => group.rows.length) };
    }

    const needle = query.toLowerCase();

    const hits = entries.filter(entry =>
        entry.name.toLowerCase().includes(needle) || (entry.summary ?? '').toLowerCase().includes(needle));

    const hidden = hits.length - MAX_HITS;

    return {
        query,
        hits: hits.slice(0, MAX_HITS).map(rowData),
        empty: localizeFormat('LA.apiRef.noMatch', { query }),
        more: hidden > 0 ? localizeFormat('LA.apiRef.moreMatches', { count: hidden }) : '',
    };
}

// Split on commas, honoring (), {}, and [] nesting
function splitFields(help)
{
    const fields = [];
    let depth = 0;
    let current = '';

    for (const char of help.replace(/^\{\s*|\s*\}$/g, ''))
    {
        if (char === '(' || char === '{' || char === '[')
            depth++;
        else if (char === ')' || char === '}' || char === ']')
            depth--;

        if (char === ',' && depth === 0)
        {
            fields.push(current.trim());
            current = '';
        }
        else
            current += char;
    }

    if (current.trim())
        fields.push(current.trim());

    return fields;
}

function fieldData(field)
{
    const call = /^(\w+)\((.+)\)$/.exec(field);
    if (call)
        return { text: `${call[1]}()`, fn: true, title: `${call[1]}( ${call[2]} )` };
    return { text: field, fn: /^\w+\(\)$/.test(field) };
}

async function openReferencePopup(template, context, className)
{
    const popup = document.createElement('div');
    popup.className = `la-ref-popup ${className}`;
    popup.innerHTML = await renderLATemplate(template, context);

    let dragging = false;
    let dx = 0;
    let dy = 0;

    popup.querySelector('.la-ref-popup-head').addEventListener('mousedown', (event) =>
    {
        dragging = true;
        dx = event.clientX - popup.offsetLeft;
        dy = event.clientY - popup.offsetTop;
        event.preventDefault();
    });

    const onDocMove = (event) =>
    {
        if (!dragging)
            return;
        popup.style.left = `${event.clientX - dx}px`;
        popup.style.top = `${event.clientY - dy}px`;
    };

    const onDocUp = () =>
    {
        dragging = false;
    };

    document.addEventListener('mousemove', onDocMove);
    document.addEventListener('mouseup', onDocUp);

    const destroy = () =>
    {
        document.removeEventListener('mousemove', onDocMove);
        document.removeEventListener('mouseup', onDocUp);
        popup.remove();
    };

    popup.addEventListener('click', (event) =>
    {
        const target = /** @type {HTMLElement} */ (event.target);

        if (target.closest('.la-ref-popup-close'))
            return destroy();

        const head = target.closest('.la-trigger-ref-head, .la-api-ref-head');

        if (head)
        {
            const open = head.nextElementSibling.classList.toggle('open');
            head.querySelector('.la-caret').textContent = open ? '\u25BC' : '\u25B6';
            return;
        }

        const docEl = /** @type {HTMLElement} */ (target.closest('.la-api-ref-doc'));
        const url = docEl && apiDocUrl(docEl.dataset.name);

        if (url)
            window.open(url, '_blank', 'noopener');
    });

    document.body.appendChild(popup);
    return { element: popup, destroy };
}

export function openTriggerRefPopup(triggerHelp, checked)
{
    const rows = Object.entries(triggerHelp)
        .sort((left, right) => left[0].localeCompare(right[0]))
        .map(([key, help]) => ({ key, active: checked.includes(key), fields: splitFields(help).map(fieldData) }));

    return openReferencePopup('trigger-ref-popup.html', { rows }, 'la-trigger-ref-popup');
}

/**
 * Draggable API reference panel for the activation editors.
 * @returns {Promise<{element: HTMLElement, destroy: Function}>}
 */
export async function openApiRefPopup()
{
    const entries = [...getTriggerHelperEntries(), ...getApiEntries()];
    const byName = new Map(entries.map(entry => [entry.name, entry]));
    const listTemplate = await foundry.applications.handlebars.getTemplate(laTemplatePath('api-ref-list.html'));
    const renderList = (query) => listTemplate(listContext(entries, byName, query));

    const popup = await openReferencePopup('api-ref-popup.html', { list: renderList('') }, 'la-api-ref-popup');
    const list = popup.element.querySelector('.la-api-ref-list');

    popup.element.querySelector('.la-api-ref-search').addEventListener('input', (event) =>
    {
        list.innerHTML = renderList(String(event.currentTarget.value ?? '').trim());
    });

    return popup;
}
