import { api } from '../../../../api.js';

/** @type {AutomationGroup} */
const squadPrimaryWeaponAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.selfTrigger(["onInitAttack"]),
        onlyOnSourceMatch: true,
        awaitActivationCompletion: true,
        isReaction: false,
        checkReaction: false,
        evaluate: function (triggerType, triggerData, reactorToken)
        {
            if (triggerData.flowState?.la_extraData?.squadExtraShot)
                return false;

            const hp = reactorToken.actor?.system?.hp;
            return !!hp?.max && hp.value * 2 >= hp.max;
        },
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const ask = await api.askCard({
                title: "PRIMARY WEAPON",
                description: `<b>${reactorToken.name}</b> can attack twice. Fire the extra attack first?`,
                item,
                originToken: reactorToken,
                owner: reactorToken,
                yesText: "Attack twice",
                yesIcon: "fas fa-crosshairs",
                noText: "Once"
            });

            if (ask?.confirmed)
                await api.beginWeaponAttackFlow(item, {}, { squadExtraShot: true });
        }
    }]
};

export const items = {
    "npcf_primary_weapon_squad": squadPrimaryWeaponAutomation,
};
