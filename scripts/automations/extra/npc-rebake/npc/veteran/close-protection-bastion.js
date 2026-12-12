import { api } from '../../../../api.js';
import { interdictionAppliesTo } from '../../../../shared/npc-rebake/npc/shared.js';
import { _queueAfterDamage, whiteIcon } from '../../../../shared/shared.js';

function closeProtectionCovers(reactorToken, targets, attacker, api)
{
    const bastionArmor = reactorToken.actor.system.armor;
    const guardian = api.hasStatus(reactorToken, 'guardian');

    return targets.filter(target => target?.actor
        && target.id !== reactorToken.id
        && api.isFriendly(reactorToken, target)
        && target.actor.system.armor < bastionArmor
        && (interdictionAppliesTo(attacker, null, target)
            || (guardian && !!attacker && reactorToken.bounds.lineSegmentIntersects(attacker.center, target.center, { inside: true }))));
}

/** @type {AutomationGroup} */
const closeProtectionAutomation = {
    itemType: "npc_feature",
    reactions: [{
        triggers: ["onDamage"],
        triggerSelf: false,
        triggerOther: true,
        outOfCombat: true,
        autoActivate: true,
        awaitActivationCompletion: true,
        ...api.presets.codeInstead(),
        evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            return closeProtectionCovers(reactorToken, [triggerData.target], triggerData.triggeringToken, api).length > 0;
        },
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const bastionArmor = reactorToken.actor.system.armor;

            for (const ally of closeProtectionCovers(reactorToken, [triggerData.target], triggerData.triggeringToken, api))
            {
                const ask = await api.askCard({
                    title: "CLOSE PROTECTION",
                    description: `<b>${ally.name}</b> is about to take damage. Use <b>${reactorToken.name}</b>'s Armor ${bastionArmor}?`,
                    item,
                    originToken: reactorToken,
                    relatedToken: ally,
                    owner: reactorToken,
                    yesText: "Use its Armor",
                    yesIcon: "fas fa-shield-halved",
                    noText: "Keep own"
                });

                if (!ask.confirmed)
                    continue;
                _queueAfterDamage(triggerData, ally, { removeBonusId: `close-protection-${reactorToken.id}` });
                await api.addGlobalBonus(ally.actor, {
                    id: `close-protection-${reactorToken.id}`,
                    name: "Close Protection",
                    type: 'stat',
                    stat: 'system.armor',
                    statMode: 'replace',
                    val: bastionArmor,
                    uses: 1
                }, {
                    duration: 'indefinite',
                    origin: reactorToken,
                    icon: whiteIcon(item.img),
                    consumption: { trigger: 'onHpLoss' }
                });
            }
        }
    }]
};

export const items = {
    "npc-rebake_npcf_close_protection_veteran": closeProtectionAutomation,
};
