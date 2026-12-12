import { api } from '../../../../api.js';

const INTERDICTION_LID = "npc-rebake_npcf_friendly_interdiction_bastion";

/** @type {AutomationGroup} */
const fearlessDefenderAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.reaction(["onDamage"]),
        checkUsage: true,
        evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const ally = triggerData.target;
            if (!ally || ally.id === reactorToken.id)
                return false;
            if (api.hasStatus(reactorToken, 'immobilized', 'slow', 'stunned') || (api.tokenSpeed(reactorToken) ?? 0) <= 0)
                return false;
            if (!(triggerData.damages ?? []).some(amount => Number(amount) > 0))
                return false;
            if (api.getTokenDistance(reactorToken, ally) > 5)
                return false;
            return api.isFriendly(reactorToken, ally);
        },
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const ally = triggerData.target;

            const entry = (triggerData.flowState?.data?.targets ?? [])
                .find(candidate => candidate?.target?.id === ally.id);

            const redirected = (entry?.damage ?? []).map(damage => ({
                val: String(damage.amount ?? damage.val ?? 0),
                type: damage.type
            })).filter(damage => Number(damage.val) > 0);

            if (!redirected.length)
                return;

            const summary = redirected.map(damage => `${damage.val} ${damage.type}`).join(' + ');

            const ask = await triggerData.askToActivate({
                title: "FEARLESS DEFENDER",
                description: `<b>${ally.name}</b> is taking ${summary}. Take it instead?`,
                originToken: ally,
                relatedToken: reactorToken,
                yesText: "Intercept",
                yesIcon: "fas fa-shield-halved",
                noText: "Stand down"
            }, { wait: false });

            if (!ask.confirmed)
                return;

            const owner = api.asOwner(reactorToken);
            await owner.moveTokenRuler(reactorToken, {
                free: true,
                title: "FEARLESS DEFENDER",
                description: `Move <b>${reactorToken.name}</b> to a space adjacent to <b>${ally.name}</b>.`
            });

            for (const damage of entry.damage ?? [])
            {
                if (damage.amount !== undefined)
                    damage.amount = 0;
                if (damage.val !== undefined)
                    damage.val = 0;
            }

            // Actor-sourced roll, so it carries no weapon and never reads as a hit on the Bastion.
            const sourceData = triggerData.flowState?.data ?? {};

            await api.executeDamageRoll(triggerData.triggeringToken, [reactorToken], null, null,
                `Fearless Defender - intercepted for ${ally.name}`, {
                    damage: redirected,
                    ap: !!(entry.ap || sourceData.ap),
                    paracausal: !!(entry.paracausal || sourceData.paracausal)
                });

            const interdiction = api.findItemByLid(reactorToken.actor, INTERDICTION_LID);
            if (interdiction)
                await owner.executeItemActivation(interdiction, {}, { interdictionAlly: ally.id });
        }
    }]
};

export const items = {
    "npc-rebake_npcf_fearless_defender_bastion": fearlessDefenderAutomation,
};
