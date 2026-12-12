import { api } from '../../../../api.js';
import { ENGINEER_MARK_NAME } from '../../../../shared/shared.js';

/** @type {AutomationGroup} */
const engineersMarkAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.setup(),
        onInit: async function (token, item, api)
        {
            await api.addItemFlags(item, { hudRange: 10 });
        }
    }, {
        ...api.presets.ownActivation(),
        actionType: "Quick Action",
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            await api.removeEffectsByNameFromTokens({ tokens: [reactorToken], effectNames: [ENGINEER_MARK_NAME] });
            await api.applyEffectsToTokens({
                tokens: [reactorToken],
                effectNames: [{
                    name: ENGINEER_MARK_NAME,
                    isCustom: true,
                    icon: "modules/lancer-automations/icons/cross-mark.svg",
                    description: "Deployable Turrets attack a target of their choice within Range 10 instead of the nearest hostile."
                }],
                note: "Turrets choose their targets",
                duration: api.untilEndOfTurn(reactorToken)
            });
        }
    }]
};

export const items = {
    "npcf_engineers_mark_engineer": engineersMarkAutomation,
};
