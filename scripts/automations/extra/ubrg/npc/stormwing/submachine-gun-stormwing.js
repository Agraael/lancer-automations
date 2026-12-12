import { api } from '../../../../api.js';

const submachineGunAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.selfTrigger(["onInitAttack"]),
        onlyOnSourceMatch: true,
        evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            return !!triggerData.flowState?.data?.acc_diff?.weapon?.engaged;
        },
        activationCode: function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            triggerData.flowState.data.acc_diff.weapon.engaged = false;
        }
    }]
};

export const items = {
    "ubrg_npcf_submachine_gun_stormwing": submachineGunAutomation,
};
