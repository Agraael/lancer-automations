import { api } from '../../../../api.js';

/** @type {AutomationGroup} */
const squadSpreadOutAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.setup(),
        onInit: async function (token, item, api)
        {
            await api.lockActorAction(item, "Grapple", { reason: "Spread Out: the Squad has no mass to grapple with." });
            await api.lockActorAction(item, "Ram", { reason: "Spread Out: the Squad has no mass to ram with." });
            if (token?.actor && !api.getActorFlags(token.actor, 'passableBody'))
                await api.addActorFlags(token.actor, { passableBody: true });
        }
    }]
};

export const items = {
    "npcf_spread_out_squad": squadSpreadOutAutomation,
};
