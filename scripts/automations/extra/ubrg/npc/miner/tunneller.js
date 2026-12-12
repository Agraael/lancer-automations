import { api } from '../../../../api.js';
import { TUNNELLER_BURROW_ID } from '../../../../shared/ubrg/npc/miner/shared.js';

/** @type {AutomationGroup} */
const tunnellerAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.selfTrigger(["onActivation", "onEndActivation"]),
        onlyOnSourceMatch: true,
        actionType: "Quick Action",
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            if (triggerType === "onEndActivation")
            {
                api.playBurstFX(reactorToken, {
                    file: "jb2a.impact.earth.01",
                    size: 1,
                    sound: "modules/lancer-automations/FX/audio/extra/earthImpact.wav",
                    volume: 0.75
                });

                await api.removeEffectsByNameFromTokens({
                    tokens: [reactorToken],
                    effectNames: ['invisible'],
                    extraFlags: { tunnellerSourceId: reactorToken.id }
                });
                await api.removeGlobalBonus(reactorToken.actor, `${TUNNELLER_BURROW_ID}-${item.id}`);
                await api.enableActorActionTypes(item);

                const check = await api.openForceCheckCard({
                    tokenA: reactorToken,
                    skill: "HULL",
                    saveVs: reactorToken,
                    range: [{ type: "Burst", val: 1 }],
                    title: "TUNNELLER",
                    description: '<span class="la-card-stakes-fail">Fail:</span> Prone'
                });

                const failed = (check?.results ?? [])
                    .filter(result => result.completed && !result.passed)
                    .map(result => result.token)
                    .filter(target => target?.actor && target.actor.type !== 'deployable');

                if (failed.length)
                {
                    await api.applyEffectsToTokens({
                        tokens: failed,
                        effectNames: ['prone'],
                        note: "Tunneller",
                        duration: { label: 'indefinite' }
                    });
                }

                return;
            }

            api.playBurstFX(reactorToken, {
                file: "jb2a.burrow.out.01.brown.1",
                sound: "modules/lancer-automations/FX/audio/extra/groundExplosion.wav"
            });

            await api.applyEffectsToTokens({
                tokens: [reactorToken],
                effectNames: ['invisible'],
                note: "Tunnelling",
                duration: { label: 'indefinite' }
            }, { tunnellerSourceId: reactorToken.id });

            await api.addGlobalBonus(reactorToken.actor, {
                id: `${TUNNELLER_BURROW_ID}-${item.id}`,
                name: "Burrow",
                type: "movement",
                subtype: "phasing"
            }, {
                duration: 'indefinite',
                origin: reactorToken
            });

            await api.disableActorActionTypes(item, ["Quick", "Full", "Protocol", "Reaction", "Free", "Quick Tech", "Full Tech", "Invade"], {
                except: ["Boost", item.name],
                reason: "Tunnelling: only Move, Boost or Emerge."
            });

            await api.setItemAsActivated(item, reactorToken, "Quick", "Emerge");
        }
    }, {
        ...api.presets.selfTrigger(["onInitEndActivation"]),
        onlyOnSourceMatch: true,
        evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            return canvas.tokens.placeables.some(other => other.id !== reactorToken.id
                && other.actor
                && !other.document.hidden
                && api.getTokenDistance(reactorToken, other, false) === 0);
        },
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            triggerData.cancelAction(`${reactorToken.name} needs a free space to emerge into.`, "TUNNELLER");
        }
    }]
};

export const items = {
    "ubrg_npcf_tunneller_miner": tunnellerAutomation,
};
