import { api } from '../../../../api.js';
import { whiteIcon } from '../../../../shared/shared.js';

const fullSpectrumOverloadAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.selfTrigger(["onTechHit"]),
        onlyOnSourceMatch: true,
        awaitActivationCompletion: true,
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const targets = triggerData.hitTokens ?? [];
            if (!targets.length)
                return;
            api.afterFx(async () =>
            {
                await api.executeDamageRoll(reactorToken, targets, api.tierValue(reactorToken, [2, 3, 4]), "Heat", "Full-Spectrum Overload");

                for (const target of targets)
                {
                    await api.applyEffectsToTokens({
                        tokens: [target],
                        effectNames: [{
                            name: "No Reactions",
                            isCustom: true,
                            icon: whiteIcon("systems/lancer/assets/icons/reaction.svg"),
                            description: "Cannot take reactions."
                        }],
                        note: "Full-Spectrum Overload",
                        duration: api.untilEndOfTurn(target)
                    }, {
                        changes: [{ key: "system.action_tracker.reaction", mode: CONST.ACTIVE_EFFECT_MODES.OVERRIDE, value: "false" }]
                    });
                }
            });
        }
    }]
};

export const items = {
    "ubrg_npcf_full_spectrum_overload_stormwing": fullSpectrumOverloadAutomation,
};
