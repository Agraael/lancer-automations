import { api } from '../../../../api.js';
import { whiteIcon } from '../../../../shared/shared.js';

const instinctModeAutomation = {
    itemType: "npc_feature",
    reactions: [
        {
            ...api.presets.ownActivation(),
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await api.applyEffectsToTokens({
                    tokens: [reactorToken],
                    effectNames: [{
                        name: "Instinct Mode",
                        isCustom: true,
                        icon: whiteIcon(item.img),
                        description: "Once per turn, a ranged attack in line of sight lets the Ronin boost to the attacker and strike."
                    }],
                    duration: api.untilEndOfTurn(reactorToken),
                    refresh: true
                });
            }
        },
        {
            triggers: ["onAttack"],
            triggerSelf: false,
            triggerOther: true,
            outOfCombat: false,
            autoActivate: true,
            awaitActivationCompletion: true,
            dispositionFilter: ['hostile'],
            ...api.presets.codeInstead(),
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                if (!api.findEffectOnToken(reactorToken, effect => effect.name === "Instinct Mode"))
                    return false;
                if (!api.hasReactionAvailable(reactorToken))
                    return false;

                const attacker = triggerData.triggeringToken;
                if (!attacker)
                    return false;
                if (!triggerData.isRangedAttack())
                    return false;
                if (!api.hasLineOfSight(reactorToken, attacker))
                    return false;
                return api.checkGate(reactorToken, 'instinct_mode');
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const attacker = triggerData.triggeringToken;
                await api.consumeOncePerTurn(reactorToken, 'instinct_mode');

                const ask = await api.askCard({
                    title: "INSTINCT MODE",
                    description: `Boost towards <b>${attacker?.name ?? 'the attacker'}</b> and strike with the Carbon Fiber Sword?`,
                    item,
                    originToken: reactorToken,
                    relatedToken: attacker,
                    owner: reactorToken
                });

                if (!ask.confirmed)
                    return;

                const owner = api.asOwner(reactorToken);
                await owner.executeSimpleActivation(reactorToken, {
                    title: "Instinct Mode",
                    action: { name: "Instinct Mode", activation: "Reaction" },
                    detail: "Boost towards the attacker, then strike with the Carbon Fiber Sword."
                });

                api.afterFlow(triggerData, async () =>
                {
                    await owner.boostMove(reactorToken, {
                        title: "INSTINCT MODE",
                        description: "Boost towards the attacker."
                    });

                    const sword = api.findItemByLid(reactorToken, "npc-rebake_npcf_carbon_fiber_sword_ronin");
                    if (!sword)
                        return;

                    const threat = api.getMaxWeaponRanges_WithBonus(sword).Threat ?? 1;
                    if (api.getTokenDistance(reactorToken, attacker) <= threat)
                        await owner.attackWith(sword, [attacker]);
                });
            }
        }
    ]
};

export const items = {
    "npc-rebake_npcf_instinct_mode_ronin": instinctModeAutomation,
};
