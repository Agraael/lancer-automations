import { api } from '../../../../api.js';

export const items = {
    "npcf_dispersal_shield_priest": {
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.ownActivation(),
            actionType: "Quick Action",
            frequency: "Unlimited",
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {

                // 1. Select allied target or self
                const targets = await api.chooseToken(reactorToken, {
                    count: 1,
                    range: 'sensors',
                    includeSelf: true,
                    disposition: 'friendly',
                    title: "DISPERSAL SHIELD",
                    description: "Select an allied target (or self) within Sensor Range.",
                    icon: "fas fa-shield-alt"
                });

                const target = targets?.[0];
                if (!target)
                    return;

                const roll = await new Roll("1d3").evaluate();
                await roll.toMessage({
                    speaker: ChatMessage.getSpeaker({ token: reactorToken.document }),
                    flavor: `${activationName} - Resistance charges`
                });

                const charges = roll.total;
                const resistances = ["resistance_all"];

                await api.removeEffectsByNameFromTokens({ tokens: [target], effectNames: resistances, extraFlags: { dispersalShield: true } });
                await api.applyEffectsToTokens({
                    tokens: [target],
                    effectNames: resistances,
                    note: `Dispersal Shield (${charges} charges)`,
                    duration: { label: 'indefinite', turns: null, rounds: null, overrideTurnOriginId: reactorToken.id },
                }, {
                    stack: charges,
                    dispersalShield: true,
                    consumption: {
                        trigger: "onDamage",
                        originId: target.id,
                        role: "target",
                        evaluate: "return triggerData.isHit === true;",
                        grouped: true
                    }
                });
            }
        }]
    },
};
