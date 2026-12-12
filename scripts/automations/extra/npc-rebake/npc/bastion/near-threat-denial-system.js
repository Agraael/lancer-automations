import { api } from '../../../../api.js';
import { INTERDICTION_FLAG, INTERDICTION_NAME } from '../../../../shared/npc-rebake/npc/bastion/shared.js';

function nearThreatCovers(reactorToken, triggerData, api)
{
    const covered = new Set([reactorToken.id]);
    for (const bearer of api.findMarkedTokens(reactorToken, INTERDICTION_NAME, { flagKey: INTERDICTION_FLAG }))
        covered.add(bearer.id);
    return (triggerData.hitTokens ?? []).some(target => covered.has(target?.id));
}

/** @type {AutomationGroup} */
const nearThreatDenialAutomation = {
    itemType: "npc_feature",
    reactions: [{
        triggers: ["onInitAttack", "onInitTechAttack"],
        triggerSelf: false,
        triggerOther: true,
        outOfCombat: true,
        autoActivate: true,
        awaitActivationCompletion: true,
        dispositionFilter: ['hostile'],
        ...api.presets.codeInstead(),
        evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            if ((triggerData.distanceToTrigger ?? Infinity) > 3)
                return false;
            return nearThreatCovers(reactorToken, triggerData, api);
        },
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            await api.asOwner(reactorToken).executeDamageRoll(
                reactorToken, [triggerData.triggeringToken],
                api.tierValue(reactorToken, [2, 3, 4]), 'Explosive',
                "Near-Threat Denial System", { ap: true }
            );
        }
    }]
};

export const items = {
    "npc-rebake_npcf_near_threat_denial_system_bastion": nearThreatDenialAutomation,
};
