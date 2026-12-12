import { api } from '../../../../api.js';
import { INTERDICTION_FLAG, INTERDICTION_NAME } from '../../../../shared/npc-rebake/npc/bastion/shared.js';
import { interdictionAppliesTo } from '../../../../shared/npc-rebake/npc/shared.js';
import { whiteIcon } from '../../../../shared/shared.js';

async function releaseInterdiction(bearerToken, bastionToken, la)
{
    if (!bearerToken?.actor)
        return;
    await la.removeGlobalBonus(bearerToken.actor, `friendly-interdiction-${bastionToken.id}`);
}

async function clearInterdiction(bastionToken, la)
{
    for (const bearer of la.findMarkedTokens(bastionToken, INTERDICTION_NAME, { flagKey: INTERDICTION_FLAG }))
        await releaseInterdiction(bearer, bastionToken, la);
}

async function grantInterdiction(bearerToken, bastionToken, enemyToken, item, la)
{
    await la.addGlobalBonus(bearerToken.actor, {
        id: `friendly-interdiction-${bastionToken.id}`,
        name: INTERDICTION_NAME,
        type: 'resistance',
        damageTypes: ['all'],
        applyToCondition: interdictionAppliesTo,
        context: { ownerTokenId: bastionToken.id }
    }, {
        duration: 'indefinite',
        origin: bastionToken,
        icon: whiteIcon(item.img),
        effectFlags: { [INTERDICTION_FLAG]: bastionToken.id, interdictionEnemyId: enemyToken.id }
    });
}

/** @type {AutomationGroup} */
const friendlyInterdictionAutomation = {
    itemType: "npc_feature",
    reactions: [
        {
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                await api.addItemFlags(item, { hudRange: 1 });
            }
        },
        {
            triggers: ["onUpdate"],
            triggerSelf: true,
            triggerOther: true,
            outOfCombat: true,
            autoActivate: true,
            ...api.presets.codeInstead(),
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                if (!api.isPositionChange(triggerData.change))
                    return false;

                const mover = triggerData.triggeringToken;
                const marked = api.findMarkedTokens(reactorToken, INTERDICTION_NAME, { flagKey: INTERDICTION_FLAG });

                if (mover?.id !== reactorToken.id && !marked.some(entry => entry.id === mover?.id))
                    return false;
                return marked.some(entry => entry.id !== reactorToken.id && api.getTokenDistance(reactorToken, entry) > 1);
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const marked = api.findMarkedTokens(reactorToken, INTERDICTION_NAME, { flagKey: INTERDICTION_FLAG });

                for (const ally of marked)
                {
                    if (ally.id === reactorToken.id || api.getTokenDistance(reactorToken, ally) <= 1)
                        continue;
                    await releaseInterdiction(ally, reactorToken, api);
                }
            }
        },
        {
            ...api.presets.ownActivation(),
            actionType: "Protocol",
            awaitActivationCompletion: true,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const presetAllyId = triggerData.extraData?.interdictionAlly;
                let ally = presetAllyId ? canvas.tokens.get(presetAllyId) ?? null : null;

                if (!presetAllyId)
                {
                    const chosenAlly = await api.chooseToken(reactorToken, {
                        count: 1,
                        range: 1,
                        includeSelf: false,
                        disposition: 'friendly',
                        allowEmptyConfirm: true,
                        title: "FRIENDLY INTERDICTION",
                        description: "Choose one adjacent allied character to protect, or confirm with none.",
                        icon: "modules/lancer-automations/icons/brace.svg"
                    });

                    ally = chosenAlly?.[0] ?? null;
                }

                const chosenEnemy = await api.chooseToken(reactorToken, {
                    count: 1,
                    includeSelf: false,
                    filter: (target) => api.hasLineOfSight(reactorToken, target),
                    filterWarning: "No line of sight",
                    title: "FRIENDLY INTERDICTION",
                    description: "Choose the character to gain <b>Resistance</b> from.",
                    icon: "modules/lancer-automations/icons/brace.svg"
                });

                const enemy = chosenEnemy?.[0];
                if (!enemy)
                    return;

                await clearInterdiction(reactorToken, api);
                await grantInterdiction(reactorToken, reactorToken, enemy, item, api);
                if (ally)
                    await grantInterdiction(ally, reactorToken, enemy, item, api);
            }
        }
    ]
};

export const items = {
    "npc-rebake_npcf_friendly_interdiction_bastion": friendlyInterdictionAutomation,
};
