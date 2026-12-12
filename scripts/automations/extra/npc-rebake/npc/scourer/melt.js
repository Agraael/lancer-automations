import { api } from '../../../../api.js';
import { SCOURER_LANCE_LID, _focusDownTargets, _markSupercharged, _stampThermalLanceHits } from '../../../../shared/npc-rebake/npc/scourer/shared.js';

const SCOURER_FOCUS_DOWN_LID = "npc-rebake_npcf_focus_down_scourer";

const meltAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.setup(),
        onInit: async function (token, item, api)
        {
            if (!api.getActionOverlay(item, item.name)?.range)
                await api.setActionOverlay(item, item.name, { range: [{ type: "Range", val: 10 }] });
        }
    },
    {
        ...api.presets.ownActivation(),
        awaitActivationCompletion: true,
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const chosen = await api.chooseToken(reactorToken, {
                range: 10,
                count: 1,
                includeSelf: false,
                includeHidden: false,
                filter: target => target.actor?.type === 'deployable',
                filterWarning: "Not an object, Deployable or Drone",
                title: "MELT",
                description: "Choose an object, deployable or Drone within Range 10."
            });

            if (!chosen?.length)
                return;

            const target = chosen[0];
            const lance = api.findItemByLid(reactorToken, SCOURER_LANCE_LID);
            await api.executeBasicAttack(reactorToken.actor, {
                item,
                targets: [target],
                flat_bonus: api.getTier(reactorToken),
                damage: [{ val: "20", type: "Energy" }],
                tags: [{ lid: 'tg_ap', name: 'Armor Piercing' }],
                ...(lance ? { fxItem: lance } : {})
            });
        }
    },
    {
        ...api.presets.selfTrigger(["onDamage"]),
        onlyOnSourceMatch: true,
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            api.playBurstFX(triggerData.target, {
                file: "jb2a.lava_spout.001.001.complete.orangeyellow",
                size: 1,
                sound: "modules/lancer-automations/FX/audio/extra/melt.wav",
                volume: 0.75
            });

            if (api.findItemByLid(reactorToken, SCOURER_FOCUS_DOWN_LID))
            {
                const splashed = api.getTokensInRange(triggerData.target, { range: 2, includeSelf: true });
                const primed = _focusDownTargets(api, reactorToken, splashed);
                await _stampThermalLanceHits(api, reactorToken, splashed);

                if (primed.length)
                {
                    api.afterFlow(triggerData, async () =>
                    {
                        await _markSupercharged(api, reactorToken, primed);
                        await api.executeDamageRoll(reactorToken, primed, api.tierValue(reactorToken, [5, 6, 7]), "Burn", "Focus Down");
                    });
                }
            }
        }
    }]
};

export const items = {
    "npc-rebake_npcf_melt_scourer": meltAutomation,
};
