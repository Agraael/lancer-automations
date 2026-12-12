import { tierGateControl } from "../interactive/tier-gate.js";
import { localize } from "../tools/string-utils.js";
import { CUSTOM_STATUS_ICON } from "../tools/constants.js";
import { STATUS_GROUP_ORDER, statusGroupKey } from "../tah/status-groups.js";
import { renderLATemplate } from "../tools/template-utils.js";

// Bonus composition modes. First entry is the default for backward compatibility.
const DAMAGE_BONUS_MODES = [
    { value: 'add', label: 'LA.effectManager.mode.bonus' },
    { value: 'add_base', label: 'LA.effectManager.mode.add' },
    { value: 'replace', label: 'LA.effectManager.mode.replace' },
    { value: 'change_type', label: 'LA.effectManager.mode.changeType' },
];

const DAMAGE_CHANGE_TYPE_SCOPES = [
    { value: 'base', label: 'LA.effectManager.mode.weaponDamage' },
    { value: 'bonus', label: 'LA.effectManager.mode.bonusDamage' },
    { value: 'all', label: 'LA.effectManager.mode.both' },
];

const STAT_BONUS_MODES = [
    { value: 'add', label: 'LA.effectManager.mode.add' },
    { value: 'replace_base', label: 'LA.effectManager.mode.replaceBase' },
    { value: 'overwrite', label: 'LA.effectManager.mode.highestWins' },
    { value: 'replace', label: 'LA.effectManager.mode.setFinal' },
];

export const DAMAGE_CHANGE_TYPE_ALL = 'all';

export const DAMAGE_TYPE_NAMES = ['Kinetic', 'Explosive', 'Energy', 'Heat', 'Burn', 'Infection', 'Variable'];

const GRANTS_PLACEHOLDER = "[{ name: 'Break Free', activation: 'Quick', detail: '...' }]";

const PARTIALS = ['effect-manager/code-field.html', 'effect-manager/preset-bar.html', 'effect-manager/trigger-fields.html', 'effect-manager/options.html', 'effect-manager/origin-options.html', 'effect-manager/damage-entry.html'];

/** Renders a code field row: preview badge + Edit/Clear buttons; code stored in a hidden input. */
const codeField = (id, label, placeholder) => ({ id, label, placeholder });

const CONSUMPTION_TRIGGER_LIST = [
    { value: 'onAttack', label: 'LA.effectManager.trigger.onAttack' },
    { value: 'onHit', label: 'LA.effectManager.trigger.onHit' },
    { value: 'onMiss', label: 'LA.effectManager.trigger.onMiss' },
    { value: 'onPreDamage', label: 'LA.effectManager.trigger.onPreDamage' },
    { value: 'onDamage', label: 'LA.effectManager.trigger.onDamage' },
    { value: 'onTechAttack', label: 'LA.effectManager.trigger.onTechAttack' },
    { value: 'onTechHit', label: 'LA.effectManager.trigger.onTechHit' },
    { value: 'onInvadeHit', label: 'LA.effectManager.trigger.onInvadeHit' },
    { value: 'onMove', label: 'LA.effectManager.trigger.onMove' },
    { value: 'onPostMove', label: 'LA.effectManager.trigger.onPostMove' },
    { value: 'onPreMove', label: 'LA.effectManager.trigger.onPreMove' },
    { value: 'onInitActivation', label: 'LA.effectManager.trigger.onInitActivation' },
    { value: 'onActivation', label: 'LA.effectManager.trigger.onActivation' },
    { value: 'onInitEndActivation', label: 'LA.effectManager.trigger.onInitEndActivation' },
    { value: 'onEndActivation', label: 'LA.effectManager.trigger.onEndActivation' },
    { value: 'onPostActivation', label: 'LA.effectManager.trigger.onPostActivation' },
    { value: 'onPostEndActivation', label: 'LA.effectManager.trigger.onPostEndActivation' },
    { value: 'onDeploy', label: 'LA.effectManager.trigger.onDeploy' },
    { value: 'onCheck', label: 'LA.effectManager.trigger.onCheck' },
    { value: 'onSearch', label: 'LA.effectManager.trigger.onSearch' },
    { value: 'onHeatGain', label: 'LA.effectManager.trigger.onHeatGain' },
    { value: 'onHpLoss', label: 'LA.effectManager.trigger.onHpLoss' },
    { value: 'onTurnStart', label: 'LA.effectManager.trigger.onTurnStart' },
    { value: 'onTurnEnd', label: 'LA.effectManager.trigger.onTurnEnd' },
    { value: 'onRoundStart', label: 'LA.effectManager.trigger.onRoundStart' },
    { value: 'onRoundEnd', label: 'LA.effectManager.trigger.onRoundEnd' },
    { value: 'onCombatStart', label: 'LA.effectManager.trigger.onCombatStart' },
    { value: 'onCombatEnd', label: 'LA.effectManager.trigger.onCombatEnd' },
    { value: 'onEnterCombat', label: 'LA.effectManager.trigger.onEnterCombat' },
    { value: 'onExitCombat', label: 'LA.effectManager.trigger.onExitCombat' },
    { value: 'onFullRepair', label: 'LA.effectManager.trigger.onFullRepair' },
    { value: 'onPreStatusApplied', label: 'LA.effectManager.trigger.onPreStatusApplied' },
    { value: 'onPreStatusRemoved', label: 'LA.effectManager.trigger.onPreStatusRemoved' },
    { value: 'onStatusApplied', label: 'LA.effectManager.trigger.onStatusApplied' },
    { value: 'onStatusRemoved', label: 'LA.effectManager.trigger.onStatusRemoved' }
];

/**
 * Generate inline trigger fields HTML for a given prefix (std/cust)
 */
function triggerFields(prefix)
{
    return { prefix, evaluate: codeField(`${prefix}-evaluate`, 'Evaluate', '(triggerType, triggerData, effectBearerToken, effect) => true') };
}

function statusGroups()
{
    return STATUS_GROUP_ORDER.filter(groupKey => groupKey !== 'favorites').map(groupKey =>
    {
        const members = /** @type {any[]} */ ([...CONFIG.statusEffects])
            .filter(statusEffect => statusGroupKey(statusEffect.id) === groupKey)
            .sort((left, right) => (localize(left.name) || left.name).localeCompare(localize(right.name) || right.name));

        if (!members.length)
            return null;
        return {
            key: groupKey,
            label: localize(`LA.tokenHud.statusGroup.${groupKey}`),
            members: members.map(statusEffect => ({ id: statusEffect.name, label: localize(statusEffect.name), icon: statusEffect.img || statusEffect.icon })),
        };
    }).filter(Boolean);
}

export function buildEffectManagerContent(view)
{
    return renderLATemplate('effect-manager/main.html', {
        ...view,
        tierGate: {
            std: tierGateControl(null, 'data-role="em-std"'),
            cust: tierGateControl(null, 'data-role="em-cust"'),
            bonus: tierGateControl(null, 'data-role="em-bonus"'),
        },
        customStatusIcon: CUSTOM_STATUS_ICON,
        changeTypeAll: DAMAGE_CHANGE_TYPE_ALL,
        consumptionTriggers: CONSUMPTION_TRIGGER_LIST,
        statModes: STAT_BONUS_MODES,
        damageModes: DAMAGE_BONUS_MODES,
        damageScopes: DAMAGE_CHANGE_TYPE_SCOPES,
        statGroups: view.STAT_BONUS_GROUPS.map(group => ({ label: group.label, stats: Object.entries(group.stats).map(([value, label]) => ({ value, label })) })),
        statusGroups: statusGroups(),
        triggerFields: { std: triggerFields('std'), cust: triggerFields('cust') },
        codeFields: {
            stdGrants: codeField('std-grants', 'Granted Actions', GRANTS_PLACEHOLDER),
            custChanges: codeField('cust-changes', 'Active Effect Changes', '[{"key":"system.armor","mode":2,"value":"1"}]'),
            custGrants: codeField('cust-grants', 'Granted Actions', GRANTS_PLACEHOLDER),
            bonusCondition: codeField('bonus-condition', 'Condition', '(state, actor, data, context) => true'),
            bonusApplyToCondition: codeField('bonus-applyToCondition', 'Apply-to Condition', '(target, state, reactorToken) => true'),
        },
    }, PARTIALS);
}
