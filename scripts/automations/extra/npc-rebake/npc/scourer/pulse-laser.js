import { api } from '../../../../api.js';
import { SCOURER_LANCE_LID } from '../../../../shared/npc-rebake/npc/scourer/shared.js';

const pulseLaserAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.ownActivation(),
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            await api.addGlobalBonus(reactorToken.actor, {
                name: "Pulse Laser",
                type: "target_modifier",
                subtype: "half_damage",
                itemLids: [SCOURER_LANCE_LID]
            }, {
                origin: reactorToken,
                consumption: { trigger: "onDamage", itemLid: SCOURER_LANCE_LID }
            });
        }
    }]
};

export const items = {
    "npc-rebake_npcf_pulse_laser_scourer": pulseLaserAutomation,
};
