import { api } from '../../../../api.js';
import { SNIPER_MARK_NAME } from '../../../../shared/core/npc/sniper/shared.js';

// Anti-Materiel Rifle
/** @type {AutomationGroup} */
const antiMaterielRifleAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.selfTrigger(["onHit"]),
        onlyOnSourceMatch: true,
        actionType: "Automation",
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const covered = (triggerData.flowState?.data?.acc_diff?.targets ?? [])
                .filter(entry => Number(entry.cover) > 0)
                .map(entry => entry.targetUuid);

            await api.addItemFlags(item, { sniperMarkCovered: covered });
        }
    }, {
        ...api.presets.selfTrigger(["onPreDamage"]),
        onlyOnSourceMatch: true,
        awaitActivationCompletion: true,
        checkUsage: false,
        actionType: "Automation",
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            let replacedDamage = false;
            const covered = api.getItemFlags(item, 'sniperMarkCovered') ?? [];

            for (const target of triggerData.hitTokens ?? [])
            {
                const actor = target?.actor;
                if (!actor)
                    continue;
                if (!api.findEffectsOnToken(target, SNIPER_MARK_NAME, { extraFlags: { sniperSourceId: reactorToken.id } }).length)
                    continue;
                if (api.hasStatus(target, 'prone', 'cover_hard', 'cover_soft') || covered.includes(target.document.uuid))
                    continue;

                await (/** @type {any} */(actor)).update({ "system.hp.value": actor.system.hp.value - actor.system.hp.max });
                replacedDamage = true;
            }

            if (replacedDamage)
                await triggerData.cancelDamage("Sniper's Mark replaces the Anti-Materiel Rifle's damage.", "SNIPER'S MARK", false);
        }
    }]
};

export const items = {
    "npcf_anti_materiel_rifle_sniper": antiMaterielRifleAutomation,
};
