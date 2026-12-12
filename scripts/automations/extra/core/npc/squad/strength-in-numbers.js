import { api } from '../../../../api.js';

/** @type {AutomationGroup} */
const squadStrengthInNumbersAutomation = {
    itemType: "npc_feature",
    reactions: [
        {
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                await api.ensureLinkedBonus({
                    items: [item],
                    bonusData: {
                        id: `squad_sin_immunities_${item.id}`,
                        name: "Strength in Numbers",
                        type: "multi",
                        bonuses: [
                            { type: "immunity", subtype: "effect", effects: ["grappled"] },
                            { type: "immunity", subtype: "effect", effects: ["stunned"] }
                        ]
                    },
                    addOptions: { duration: 'constant' }
                });
                await api.ensureLinkedBonus({
                    items: [item],
                    bonusData: {
                        id: `squad_sin_resist_${item.id}`,
                        name: "Strength in Numbers",
                        type: "resistance",
                        damageTypes: ["all"],
                        condition: (state) =>
                        {
                            const weapon = state?.item;
                            if (!weapon)
                                return false;

                            const areaTypes = ['line', 'cone', 'burst', 'blast'];
                            if (areaTypes.includes(String(state?.la_extraData?.laTargeting?.pattern ?? '').toLowerCase()))
                                return false;

                            const profile = weapon?.currentProfile?.();
                            const ranges = weapon?.rangesFor?.(profile) ?? profile?.range ?? weapon?.system?.range ?? [];
                            return !ranges.some(range => areaTypes.includes(String(range?.type ?? '').toLowerCase()));
                        }
                    },
                    addOptions: { duration: 'constant' }
                });
            }
        },
        {
            ...api.presets.selfTrigger(["onPreInvoluntaryMove"]),
            isReaction: false,
            checkReaction: false,
            activationCode: function (triggerType, triggerData, reactorToken)
            {
                triggerData.cancelTriggeredMove(`${reactorToken.name} is immune to Knockback.`);
            }
        },
        {
            triggers: ["onInitAttack"],
            triggerSelf: false,
            triggerOther: true,
            autoActivate: true,
            awaitActivationCompletion: true,
            isReaction: false,
            checkReaction: false,
            outOfCombat: true,
            ...api.presets.codeInstead(),
            evaluate: function (triggerType, triggerData)
            {
                return String(triggerData.actionName ?? '').toLowerCase() === 'ram'
                    && triggerData.isTarget;
            },
            activationCode: function (triggerType, triggerData, reactorToken)
            {
                triggerData.cancelAttack(`${reactorToken.name} is immune to Ram.`);
            }
        }
    ]
};

export const items = {
    "npcf_strength_in_numbers_squad": squadStrengthInNumbersAutomation,
};
