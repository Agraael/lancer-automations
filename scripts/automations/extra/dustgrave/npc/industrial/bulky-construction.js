import { api } from '../../../../api.js';

export const items = {
    "npcf_bulky_construction_industrial_mech": {
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                await api.lockActorAction(item, "Boost");
                await api.addExtraActions(item, [{
                    name: "Boost (Industrial)",
                    activation: "Full",
                    detail: "Move up to your SPEED. Industrial frames Boost as a full action."
                }]);
            }
        }]
    },
};

export const generals = {
    "Boost (Industrial)": {
        triggers: ["onActivation"],
        actionType: "Full Action",
        onlyOnSourceMatch: true,
        activationType: "code",
        activationMode: "after",
        triggerSelf: true,
        triggerOther: false,
        autoActivate: true,
        outOfCombat: true,
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const speed = reactorToken.actor?.system?.speed ?? 0;
            if (speed > 0)
                api.recordBoostCast(reactorToken, speed);
            await api.actionFX?.playBoostFX?.(reactorToken);
        }
    },
};
