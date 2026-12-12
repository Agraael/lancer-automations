import { api } from '../../../../api.js';

const SCOURER_PULSE_LID = "npc-rebake_npcf_pulse_laser_scourer";

const coolingModuleAutomation = {
    itemType: "npc_feature",
    reactions: [
        {
            ...api.presets.selfTrigger(["onTurnEnd"]),
            outOfCombat: false,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await api.setLAFlag(reactorToken.document,'coolingModuleMove', {
                    combatId: game.combat?.id ?? null,
                    moved: false
                });
            }
        },
        {
            ...api.presets.selfTrigger(["onMove", "onInvoluntaryMove"]),
            outOfCombat: false,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const saved = api.getLAFlag(reactorToken.document,'coolingModuleMove');
                return !!saved && !saved.moved;
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const saved = api.getLAFlag(reactorToken.document,'coolingModuleMove');
                await api.setLAFlag(reactorToken.document,'coolingModuleMove', { ...saved, moved: true });
            }
        },
        {
            ...api.presets.selfTrigger(["onTurnStart"]),
            outOfCombat: false,
            awaitActivationCompletion: true,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const saved = api.getLAFlag(reactorToken.document,'coolingModuleMove');
                if (!saved || saved.combatId !== (game.combat?.id ?? null) || saved.moved)
                    return false;

                const pulse = api.findItemByLid(reactorToken, SCOURER_PULSE_LID);
                return (reactorToken.actor.system.heat?.value ?? 0) > 0 || pulse?.system?.charged === false;
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await triggerData.startRelatedFlow();
            }
        },
        {
            ...api.presets.ownActivation(),
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                if ((reactorToken.actor.system.heat?.value ?? 0) > 0)
                    await reactorToken.actor.update({ 'system.heat.value': 0 });

                const pulse = api.findItemByLid(reactorToken, SCOURER_PULSE_LID);
                if (pulse?.system?.charged === false)
                    await pulse.update({ 'system.charged': true });
            }
        }
    ]
};

export const items = {
    "npc-rebake_npcf_cooling_module_scourer": coolingModuleAutomation,
};
