// Triggers whose payload carries targets, the only ones React as Target / consumption role can key on.
export const TARGET_CAPABLE_TRIGGERS = new Set([
    'onInitAttack', 'onAttack', 'onHit', 'onMiss', 'onPreDamage', 'onDamage',
    'onInitTechAttack', 'onTechAttack', 'onTechHit', 'onTechMiss', 'onInvadeHit',
    'onRoll', 'onCheck', 'onInitCheck', 'onSearch'
]);

// Triggers that report a source, the only ones Only On Source Match can key on.
export const SOURCE_MATCH_TRIGGERS = new Set([
    'onAttack', 'onHit', 'onMiss', 'onPreDamage', 'onDamage',
    'onTechAttack', 'onTechHit', 'onTechMiss', 'onInvadeHit', 'onActivation', 'onInitActivation',
    'onEndActivation', 'onInitEndActivation', 'onPostActivation', 'onPostEndActivation',
    'onInitAttack', 'onInitTechAttack', 'onPreInvoluntaryMove', 'onInvoluntaryMove', 'onPostInvoluntaryMove', 'onDeploy', 'onRoll'
]);

// Editor picker groups, also the complete built-in list: any other trigger name is a custom trigger.
export const TRIGGER_GROUPS = [
    { label: "LA.triggerGroup.combat", triggers: ["onCombatStart", "onCombatEnd", "onEnterCombat", "onExitCombat", "onRoundStart", "onRoundEnd", "onTurnStart", "onTurnEnd"] },
    { label: "LA.triggerGroup.movement", triggers: ["onPreMove", "onMove", "onPostMove", "onPreInvoluntaryMove", "onInvoluntaryMove", "onPostInvoluntaryMove"] },
    { label: "LA.triggerGroup.rolls", triggers: ["onRoll"] },
    { label: "LA.triggerGroup.attack", triggers: ["onInitAttack", "onAttack", "onHit", "onMiss", "onPreDamage", "onDamage"] },
    { label: "LA.triggerGroup.tech", triggers: ["onInitTechAttack", "onTechAttack", "onTechHit", "onTechMiss", "onInvadeHit"] },
    { label: "LA.triggerGroup.activation", triggers: ["onInitActivation", "onActivation", "onInitEndActivation", "onEndActivation", "onPostActivation", "onPostEndActivation", "onInitCheck", "onCheck", "onSearch", "onDeploy"] },
    { label: "LA.triggerGroup.status", triggers: ["onPreStatusApplied", "onPreStatusRemoved", "onStatusApplied", "onStatusRemoved"] },
    { label: "LA.triggerGroup.hpHeat", triggers: ["onPreHpChange", "onHpGain", "onHpLoss", "onPreHeatChange", "onHeatGain", "onHeatLoss"] },
    { label: "LA.triggerGroup.structureStress", triggers: ["onPreStructure", "onStructure", "onPreStress", "onStress", "onDestroyed", "onFullRepair"] },
    { label: "LA.triggerGroup.token", triggers: ["onTokenCreated", "onTokenRemoved", "onTokenVisibility"] },
    { label: "LA.triggerGroup.other", triggers: ["onUpdate"] }
];
export const BUILT_IN_TRIGGERS = new Set(TRIGGER_GROUPS.flatMap(group => group.triggers));

export const ACTIVATION_TRIGGERS = new Set(['onActivation', 'onInitActivation', 'onEndActivation', 'onInitEndActivation', 'onPostActivation', 'onPostEndActivation']);
const ACTIVATION_TRIGGER_SELECTOR = [...ACTIVATION_TRIGGERS].map(trigger => `input[name="trigger.${trigger}"]`).join(', ');

const sameTriggerSet = (left, right) => Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every(trigger => right.includes(trigger));

export { ACTIVATION_TRIGGER_SELECTOR, sameTriggerSet };
