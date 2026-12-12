import { AutomationManager } from '../activations/automation-manager.js';
import { ACTIVATION_TRIGGERS } from '../activations/trigger-catalog.js';
import { getLAFlag } from '../tools/flag-utils.js';
import { getItemActions } from './extra-actions.js';
import { getItemDeployables } from './extra-deployables.js';

export function hasRootAutomation(item)
{
    const lid = item?.system?.lid;
    const entry = lid ? AutomationManager.getAutomations(lid) : null;
    return !!entry?.reactions?.some(automation =>
    {
        const path = automation.reactionPath || '';
        return automation.enabled !== false
            && automation.onlyOnSourceMatch
            && (path === '' || path === 'system' || path === 'system.trigger')
            && (automation.triggers ?? []).some(trigger => ACTIVATION_TRIGGERS.has(trigger));
    });
}

export function rootHiddenByDefault(item)
{
    if (item?.type !== 'mech_system' || (item.system?.actions ?? []).length)
        return false;
    const hasOther = getItemDeployables(item).length > 0 || getItemActions(item, { extraOnly: true }).length > 0;
    return hasOther && !hasRootAutomation(item);
}

export function rootActivationHidden(item)
{
    const flag = getLAFlag(item, 'hidePrimaryAction');
    if (flag === true || flag === false)
        return flag;
    return rootHiddenByDefault(item);
}
