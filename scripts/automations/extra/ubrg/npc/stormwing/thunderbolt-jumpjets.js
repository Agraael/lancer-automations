import { api } from '../../../../api.js';

const thunderboltJumpjetsAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.selfTrigger(["onActivation"]),
        evaluate: function (triggerType, triggerData)
        {
            return triggerData.actionName === "Boost";
        },
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            await api.applyEffectsToTokens({
                tokens: [reactorToken],
                effectNames: ['flying'],
                note: "Thunderbolt Jumpjets",
                duration: api.untilEndOfTurn(reactorToken, 0)
            }, { thunderboltSource: reactorToken.id, fallsAtTurnEnd: true });
            await api.addGlobalBonus(reactorToken.actor, {
                id: `thunderbolt-jumpjets-${item.id}`,
                name: "Thunderbolt Jumpjets",
                type: "difficulty",
                val: 1,
                applyToTargetter: true,
                rollTypes: ["attack"]
            }, { duration: "end", durationTurns: 0, origin: reactorToken });
        }
    }, {
        ...api.presets.selfTrigger(["onMove"]),
        outOfCombat: false,
        evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const leg = triggerData.moveLeg;
            if (!leg?.boosted)
                return false;

            const boost = api.getMovementBands(reactorToken).find(band => band.name === 'boost');
            if (leg.end !== 'over-boost' && boost && leg.spentAfter < boost.max - 1e-9)
                return false;
            return api.findEffectsOnToken(reactorToken, 'flying', { extraFlags: { thunderboltSource: reactorToken.id } }).length > 0;
        },
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            await api.removeEffectsByNameFromTokens({
                tokens: [reactorToken],
                effectNames: ['flying'],
                extraFlags: { thunderboltSource: reactorToken.id }
            });
            await api.removeGlobalBonus(reactorToken.actor, `thunderbolt-jumpjets-${item.id}`);
        }
    }]
};

export const items = {
    "ubrg_npcf_thunderbolt_jumpjets_stormwing": thunderboltJumpjetsAutomation,
};
