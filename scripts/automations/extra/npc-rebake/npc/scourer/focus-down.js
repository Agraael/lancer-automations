import { api } from '../../../../api.js';
import { SCOURER_LANCE_LID, SCOURER_MARK_FLAG, SCOURER_MARK_NAME, _focusDownTargets, _markSupercharged, _stampThermalLanceHits } from '../../../../shared/npc-rebake/npc/scourer/shared.js';
import { _queueAfterDamage } from '../../../../shared/shared.js';

const focusDownAutomation = {
    itemType: "npc_feature",
    reactions: [
        {
            ...api.presets.selfTrigger(["onHit"]),
            outOfCombat: false,
            awaitActivationCompletion: true,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                if (triggerData.weapon?.system?.lid !== SCOURER_LANCE_LID)
                    return false;
                return (triggerData.hitTokens ?? []).length > 0;
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const hitTokens = triggerData.hitTokens ?? [];
                const burnTargets = _focusDownTargets(api, reactorToken, hitTokens);

                if (burnTargets.length)
                {
                    await api.injectBonusToFlowState(triggerData.flowState, {
                        name: "Focus Down",
                        type: "damage",
                        damage: [{ val: String(api.tierValue(reactorToken, [5, 6, 7])), type: "Burn" }],
                        applyTo: burnTargets.map(target => target.id)
                    });
                    await _markSupercharged(api, reactorToken, burnTargets);
                }

                await _stampThermalLanceHits(api, reactorToken, hitTokens);
            }
        },
        {
            ...api.presets.selfTrigger(["onDamage"]),
            outOfCombat: false,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const pending = api.getLAFlag(reactorToken.document, 'superchargedPending') ?? [];
                if (!pending.includes(triggerData.target?.id))
                    return false;
                return triggerData.weapon?.system?.lid === SCOURER_LANCE_LID || triggerData.actionName === "Focus Down";
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const target = triggerData.target;
                _queueAfterDamage(triggerData, target, { effectNames: ["shredded", "slow"], note: "Supercharged", duration: api.untilEndOfTurn(target) });

                const pending = api.getLAFlag(reactorToken.document, 'superchargedPending') ?? [];
                await api.setLAFlag(reactorToken.document, 'superchargedPending', pending.filter(id => id !== target.id));
            }
        },
        {
            ...api.presets.selfTrigger(["onExitCombat"]),
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await api.clearMarks(reactorToken, SCOURER_MARK_NAME, { flagKey: SCOURER_MARK_FLAG });
            }
        }
    ]
};

export const items = {
    "npc-rebake_npcf_focus_down_scourer": focusDownAutomation,
};
