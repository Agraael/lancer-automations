import { api } from '../../../../api.js';

/** @type {AutomationGroup} */
const deathcounterAutomation = {
    itemType: "npc_feature",
    reactions: [
        {
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                await api.ensureLinkedBonus({
                    items: [item],
                    bonusData: {
                        id: `deathcounter-${item.id}`,
                        name: "Deathcounter",
                        type: 'immunity',
                        subtype: 'damage',
                        damageTypes: ['all'],
                        condition: (state, actor, data, context) =>
                        {
                            if (!state?.item?.is_weapon?.())
                                return false;

                            const owner = canvas.tokens.get(context?.ownerTokenId);
                            const roundKey = game.combat ? `${game.combat.id}:${game.combat.round}` : 'free';

                            if (!owner || api.getLAFlag(owner.document, 'deathcounterArmed') !== roundKey)
                                return false;

                            const entry = (data?.targets ?? []).find(target => target?.target?.id === context?.ownerTokenId);
                            return entry?.hit === true || entry?.crit === true;
                        }
                    },
                    addOptions: { duration: 'constant' }
                });
            }
        },
        {
            triggers: ["onHit"],
            triggerSelf: false,
            triggerOther: false,
            triggerTarget: true,
            outOfCombat: true,
            autoActivate: true,
            awaitActivationCompletion: true,
            ...api.presets.codeInstead(),
            evaluate: function (triggerType, triggerData, reactorToken)
            {
                return (triggerData.hitTokens ?? []).some(target => target.id === reactorToken.id);
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                if (!await api.consumeGate(reactorToken, 'deathcounter', { rounds: 1 }))
                    return;
                await api.setLAFlag(reactorToken.document, 'deathcounterArmed', game.combat ? `${game.combat.id}:${game.combat.round}` : 'free');
                await triggerData.startRelatedFlow();
            }
        },
        {
            triggers: ["onDamage"],
            triggerSelf: false,
            triggerOther: false,
            triggerTarget: true,
            outOfCombat: true,
            autoActivate: true,
            ...api.presets.codeInstead(),
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                return triggerData.target?.id === reactorToken.id && !!api.getLAFlag(reactorToken.document, 'deathcounterArmed');
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await api.setLAFlag(reactorToken.document, 'deathcounterArmed', null);
            }
        }
    ]
};

export const items = {
    "npc-rebake_npcf_deathcounter_bastion": deathcounterAutomation,
};
