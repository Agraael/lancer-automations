import { api } from '../../../../api.js';
import { whiteIcon } from '../../../../shared/shared.js';

const WITCH_TEAR_DOWN_EFFECT = "Tear Down";

const WITCH_TEAR_DOWN_FLAG = "tearDownWitchId";

const WITCH_PAIN_TRANSFERENCE_LID = "npc-rebake_npcf_pain_transference_witch";

/** @type {AutomationGroup} */
const witchTearDownAutomation = {
    itemType: "npc_feature",
    reactions: [
        {
            ...api.presets.selfTrigger(["onTechHit"]),
            onlyOnSourceMatch: true,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const targets = triggerData.hitTokens;
                if (!targets.length)
                    return;
                api.afterFx(() => api.executeDamageRoll(reactorToken, targets, api.tierValue(reactorToken, [1, 2, 3]), "Heat", "Tear Down"));

                const fresh = targets.filter(target => !api.findEffectOnToken(target, WITCH_TEAR_DOWN_EFFECT));
                if (!fresh.length)
                    return;
                await api.applyMark(reactorToken, fresh, {
                    effect: {
                        name: WITCH_TEAR_DOWN_EFFECT,
                        icon: whiteIcon(item.img),
                        isCustom: true,
                        description: "4 Heat at the Witch's turn start. Someone adjacent can Stabilize to end it instead of cooling."
                    },
                    note: "Tear Down",
                    duration: { label: 'indefinite' },
                    flagKey: WITCH_TEAR_DOWN_FLAG,
                    extraOptions: { endsOnStabilize: { sourceId: reactorToken.id } }
                });
            }
        },
        {
            triggers: ["onTurnStart"],
            triggerSelf: true,
            triggerOther: false,
            autoActivate: true,
            ...api.presets.codeInstead(),
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const marked = api.findMarkedTokens(reactorToken, WITCH_TEAR_DOWN_EFFECT, { flagKey: WITCH_TEAR_DOWN_FLAG });
                if (!marked.length)
                    return;

                const painTransference = !!api.findItemByLid(reactorToken.actor, WITCH_PAIN_TRANSFERENCE_LID);

                for (const token of marked)
                {
                    await api.executeDamageRoll(reactorToken, [token], 4, "Heat", "Tear Down");
                    if (!painTransference)
                        continue;

                    const victim = token.actor;

                    const resisted = !victim?.system?.statuses?.shredded
                        && (!!victim?.system?.resistances?.heat || api.checkDamageResistances(victim, 'heat').length > 0);

                    const taken = resisted ? 2 : 4;

                    const splash = canvas.tokens.placeables.filter(other => other.id !== token.id
                        && other.actor
                        && other.actor.type !== 'deployable'
                        && api.isHostile(reactorToken, other)
                        && api.getTokenDistance(token, other) <= 3);

                    if (splash.length)
                        await api.executeDamageRoll(reactorToken, splash, taken, "Heat", "Pain Transference");
                }

                await api.clearMarks(reactorToken, WITCH_TEAR_DOWN_EFFECT, { flagKey: WITCH_TEAR_DOWN_FLAG });
            }
        }
    ]
};

export const items = {
    "npc-rebake_npcf_tear_down_witch": witchTearDownAutomation,
};
