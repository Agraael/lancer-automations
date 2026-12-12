import { api } from '../../../../api.js';

const THUNDERBOLT_JUMPJETS_LID = "ubrg_npcf_thunderbolt_jumpjets_stormwing";

const stormfallAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.selfTrigger(["onMove"]),
        actionType: "Reaction",
        outOfCombat: false,
        checkUsage: true,
        checkReaction: true,
        evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            if (!triggerData.moveLeg?.boosted)
                return false;
            return !!api.findItemByLid(reactorToken, THUNDERBOLT_JUMPJETS_LID) || !!api.findEffectOnToken(reactorToken, 'flying');
        },
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            await triggerData.askToActivate({
                title: "STORMFALL",
                description: `<b>${reactorToken.name}</b> ends a Boost in which it flew. Emanate a Burst 2 pulse?`,
                originToken: reactorToken,
                yesText: "Stormfall",
                yesIcon: "fas fa-bolt",
                noText: "Skip"
            });
        }
    }, {
        ...api.presets.ownActivation(),
        awaitActivationCompletion: true,
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const inBurst = api.getTokensInRange(reactorToken, { range: 2, disposition: 'hostile', includeDeployables: false });

            const caught = await api.chooseToken(reactorToken, {
                title: "STORMFALL",
                description: "Burst 2 pulse of disrupting electricity.",
                pattern: 'burst',
                areaRange: 2,
                disposition: 'hostile',
                filterWarning: "Not an enemy",
                count: -1,
                preSelected: inBurst,
                allowEmptyConfirm: true
            });

            if (!caught?.length)
                return;
            api.playBurstFX(reactorToken, {
                file: "jb2a.impact.011.orange",
                size: 2,
                sound: "modules/lancer-automations/FX/audio/extra/stormfall.wav",
                volume: 0.75
            });

            const results = await api.executeSaveVsEffect(caught, {
                stat: "SYS",
                title: "Stormfall",
                origin: reactorToken,
                cardTitle: "STORMFALL - SYSTEMS SAVE",
                cardDescription: (target) => `<b>${target.name}</b> must pass a Systems save or take energy damage and be <b>Impaired</b>.`,
                onFail: (target) => api.applyEffectsToTokens({
                    tokens: [target], effectNames: ['impaired'], note: "Stormfall", duration: api.untilEndOfTurn(target)
                })
            });

            const failed = results.filter(entry => entry.result?.completed && !entry.passed).map(entry => entry.target);
            if (failed.length)
                await api.executeDamageRoll(reactorToken, failed, api.tierValue(reactorToken, [1, 2, 3]), "Energy", "Stormfall", { area: { range: [{ type: "Burst", val: 2 }], at: reactorToken } });
        }
    }]
};

export const items = {
    "ubrg_npcf_stormfall_stormwing": stormfallAutomation,
};
