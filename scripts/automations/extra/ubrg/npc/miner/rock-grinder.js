import { api } from '../../../../api.js';
import { _damageEntryFor, _queueAfterDamage } from '../../../../shared/shared.js';

/** @type {AutomationGroup} */
const rockGrinderAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.selfTrigger(["onDamage"]),
        onlyOnSourceMatch: true,
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const target = triggerData.target;
            if (!target?.actor)
                return;

            if (target.actor.type === 'deployable')
            {
                const entry = _damageEntryFor(triggerData, target);

                for (const damage of entry?.damage ?? [])
                {
                    if (damage.amount !== undefined)
                        damage.amount = 0;
                    if (damage.val !== undefined)
                        damage.val = 0;
                }

                api.afterFlow(triggerData, () => api.executeDamageRoll(reactorToken, [target], 10, "Kinetic", "Rock Grinder", { ap: true }));
                return;
            }

            if (triggerData.isHit && api.hasStatus(target, 'prone', 'stunned'))
                _queueAfterDamage(triggerData, target, { effectNames: ['shredded'], note: "Rock Grinder", duration: { label: 'end', turns: 1, rounds: 0 } });
        }
    }]
};

export const items = {
    "ubrg_npcf_rock_grinder_miner": rockGrinderAutomation,
};
