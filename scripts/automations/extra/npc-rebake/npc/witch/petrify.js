import { api } from '../../../../api.js';
import { whiteIcon } from '../../../../shared/shared.js';

const WITCH_PETRIFY_EFFECT = "Petrify";

const WITCH_PETRIFY_FLAG = "petrifyWitchId";

const WITCH_PETRIFY_CHAIN = ['slow', 'immobilized', 'stunned'];

function _petrifyEncounterKey()
{
    return game.combat?.id ?? canvas.scene?.id ?? '';
}

const witchPetrifyAutomation = {
    itemType: "npc_feature",
    reactions: [
        {
            ...api.presets.selfTrigger(["onInitTechAttack"]),
            onlyOnSourceMatch: true,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                if (api.findMarkedTokens(reactorToken, WITCH_PETRIFY_EFFECT, { flagKey: WITCH_PETRIFY_FLAG }).length)
                    return true;
                return (triggerData.targets ?? []).some(target => api.getActorFlags(target.actor, 'petrifiedEncounter') === _petrifyEncounterKey());
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                if (api.findMarkedTokens(reactorToken, WITCH_PETRIFY_EFFECT, { flagKey: WITCH_PETRIFY_FLAG }).length)
                {
                    triggerData.cancelTechAttack(game.i18n.localize('LA.notify.petrifyAlreadyActive'), "PETRIFY");
                    return;
                }

                const used = (triggerData.targets ?? []).find(target => api.getActorFlags(target.actor, 'petrifiedEncounter') === _petrifyEncounterKey());
                triggerData.cancelTechAttack(game.i18n.format('LA.notify.petrifyAlreadyUsed', { name: used?.name ?? '' }), "PETRIFY");
            }
        },
        {
            ...api.presets.selfTrigger(["onTechHit"]),
            onlyOnSourceMatch: true,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const target = triggerData.hitTokens[0];
                if (!target)
                    return;

                await api.addActorFlags(target.actor, { petrifiedEncounter: _petrifyEncounterKey() });
                await api.applyEffectsToTokens({
                    tokens: [target],
                    effectNames: [WITCH_PETRIFY_CHAIN[0]],
                    note: "Petrify",
                    duration: api.untilEndOfTurn(target)
                });
                await api.applyMark(reactorToken, [target], {
                    effect: {
                        name: WITCH_PETRIFY_EFFECT,
                        icon: whiteIcon(item.img),
                        isCustom: true,
                        description: "Worsens at the end of each of this character's turns: slowed, then immobilized, then stunned."
                    },
                    note: "Petrify",
                    duration: { label: 'indefinite' },
                    flagKey: WITCH_PETRIFY_FLAG,
                    extraOptions: { petrifyStage: 0, petrifyAppliedAt: api.currentTurnKey() }
                });
            }
        },
        {
            triggers: ["onTurnEnd"],
            triggerSelf: false,
            triggerOther: true,
            autoActivate: true,
            ...api.presets.codeInstead(),
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const marker = api.findEffectOnToken(triggerData.triggeringToken, WITCH_PETRIFY_EFFECT,
                    { extraFlags: { [WITCH_PETRIFY_FLAG]: reactorToken.id } });

                return !!marker && api.getLAFlags(marker)?.petrifyAppliedAt !== api.currentTurnKey();
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const target = triggerData.triggeringToken;

                const marker = api.findEffectOnToken(target, WITCH_PETRIFY_EFFECT,
                    { extraFlags: { [WITCH_PETRIFY_FLAG]: reactorToken.id } });

                const stage = api.getLAFlags(marker)?.petrifyStage ?? 0;

                await api.clearMarks(reactorToken, WITCH_PETRIFY_EFFECT, { flagKey: WITCH_PETRIFY_FLAG });

                const next = WITCH_PETRIFY_CHAIN[stage + 1];
                if (!next || !api.hasStatus(target, WITCH_PETRIFY_CHAIN[stage]))
                    return;
                await api.applyEffectsToTokens({
                    tokens: [target],
                    effectNames: [next],
                    note: "Petrify",
                    duration: api.untilEndOfTurn(target)
                });
                await api.applyMark(reactorToken, [target], {
                    effect: {
                        name: WITCH_PETRIFY_EFFECT,
                        icon: whiteIcon(item.img),
                        isCustom: true,
                        description: "Worsens at the end of each of this character's turns: slowed, then immobilized, then stunned."
                    },
                    note: "Petrify",
                    duration: { label: 'indefinite' },
                    flagKey: WITCH_PETRIFY_FLAG,
                    extraOptions: { petrifyStage: stage + 1, petrifyAppliedAt: api.currentTurnKey() }
                });
            }
        }
    ]
};

export const items = {
    "npc-rebake_npcf_petrify_witch": witchPetrifyAutomation,
};
