import { api } from '../../../../api.js';

export const items = {
    "npc_sergeant_SquadLeader": {
        itemType: "npc_feature",
        reactions: [{
            onInit: async function (token, item, api)
            {
                await api.addItemFlags(item, { hudRange: 'sensors' });
            },
            ...api.presets.ownActivation(),
            actionType: "Quick Action",
            frequency: "1/Round",
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                return !api.hasStatus(reactorToken, 'jammed');
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await api.consumeGate(reactorToken, 'squad_leader', { rounds: 1 });

                const targets = await api.chooseToken(reactorToken, {
                    count: 2,
                    range: 'sensors',
                    title: "SQUAD LEADER",
                    description: "Select up to 2 allied characters within Sensors",
                    includeSelf: false,
                    disposition: 'friendly'
                });

                if (!targets?.length)
                    return;

                for (const target of targets)
                {
                    await api.addGlobalBonus(target.actor, {
                        name: "Squad Leader",
                        val: 1,
                        type: "accuracy",
                        rollTypes: ["attack"],
                        uses: 1
                    }, {
                        duration: "end",
                        origin: target,
                        effectFlags: { squadLeaderSource: reactorToken.id },
                        consumption: {
                            trigger: "onAttack",
                            role: "source"
                        }
                    });
                }
            }
        }, {
            ...api.presets.selfTrigger(["onInitActivation"]),
            onlyOnSourceMatch: true,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                return !api.checkGate(reactorToken, 'squad_leader');
            },
            activationCode: async function (triggerType, triggerData)
            {
                triggerData.cancelAction("Squad Leader was already used this round.", "SQUAD LEADER");
            }
        }, {
            triggers: ["onInitCheck", "onCheck"],
            triggerSelf: false,
            triggerOther: true,
            outOfCombat: false,
            autoActivate: true,
            ...api.presets.codeInstead(),
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const target = triggerData.checkAgainstToken;
                if (!target)
                    return false;
                if (!(triggerData.flowState?.la_extraData?.rollTypes ?? []).includes('save'))
                    return false;
                return api.findEffectsOnToken(target, "Squad Leader", { extraFlags: { squadLeaderSource: reactorToken.id } }).length > 0;
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const target = triggerData.checkAgainstToken;
                const roller = triggerData.triggeringToken;

                const effect = api.findEffectsOnToken(target, "Squad Leader", { extraFlags: { squadLeaderSource: reactorToken.id } })[0];

                if (effect && roller)
                {
                    if (triggerType === "onInitCheck")
                    {
                        triggerData.flowState.injectBonus({
                            name: "Squad Leader",
                            val: 1,
                            type: "difficulty"
                        });

                    }
                    else if (triggerType === "onCheck")
                        await api.consumeEffectCharge(effect);
                }
            }
        }]
    },
};
