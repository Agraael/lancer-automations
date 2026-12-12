import { api } from '../../../../api.js';

export const items = {
    "npcf_mech_splint_triage_maxt": {
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                await api.addItemFlags(item, { hudRange: 1 });
            }
        }, {
            ...api.presets.ownActivation(),
            actionType: "Full Action",
            frequency: "Unlimited",
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const targets = await api.chooseToken(reactorToken, {
                    range: 1,
                    count: 1,
                    includeSelf: false,
                    disposition: 'friendly',
                    title: "SPLINT TRIAGE",
                    description: "Select an adjacent ally to clear a condition.",
                    icon: "fas fa-briefcase-medical"
                });

                const target = targets?.[0];
                if (!target)
                    return;

                const conditions = api.getAllEffects(target).filter(effect => [...(effect.statuses ?? [])].some(statusId => api.isConditionStatus(statusId)));

                if (conditions.length === 0)
                {
                    ui.notifications.info(game.i18n.format('LA.notify.noConditionsToClear', { name: target.name }));
                    return;
                }

                // Multiple conditions - let user choose
                const chosenCondition = await api.pickCard(conditions, {
                    label: (effect) => effect.name,
                    entryIcon: (effect) => effect.icon || "fas fa-notes-medical",
                    title: "CLEAR CONDITION",
                    description: `Select a condition to clear from ${target.name}.`,
                    icon: "fas fa-briefcase-medical"
                });

                if (chosenCondition)
                {
                    await api.deleteEffect(target, chosenCondition);
                    ui.notifications.info(game.i18n.format('LA.notify.clearedConditionFrom', { condition: chosenCondition.name, name: target.name }));
                }
            }
        }]
    },
};
