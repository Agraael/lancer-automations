import { api } from '../../../../api.js';

// Driven by Tear Down's burn; registered so the HUD marks it automated.
/** @type {AutomationGroup} */
const witchPainTransferenceAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.setup()
    }]
};

export const items = {
    "npc-rebake_npcf_pain_transference_witch": witchPainTransferenceAutomation,
};
