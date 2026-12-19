import { api } from '../../../../api.js';

const BURST = [{ type: "Burst", val: 1 }];

export const items = {
    "pg_thermite_charge": {
        itemType: "pilot_gear",
        reactions: [{
            ...api.presets.ownActivation(),
            onlyOnSourceMatch: false,
            triggerOther: true,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                return triggerData.item?.uuid === item.uuid && triggerData.deployable?.actor?.system?.type === 'Mine';
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const mine = triggerData.triggeringToken;
                const caught = api.getTokensInRange(mine, { range: 1 });
                const characters = caught.filter(token => token.actor.type !== 'deployable');
                const objects = caught.filter(token => token.actor.type === 'deployable');
                const area = { range: BURST, at: mine };

                if (characters.length)
                {
                    const results = await api.executeSaveVsEffect(characters, {
                        stat: "ENG",
                        title: "Thermite Charge - Engineering Save",
                        origin: reactorToken,
                        cardTitle: "THERMITE CHARGE - ENGINEERING SAVE"
                    });

                    const failed = (results ?? []).filter(entry => entry.result?.completed && !entry.passed).map(entry => entry.target);

                    if (failed.length)
                        await api.executeDamageRoll(reactorToken, failed, 3, "Energy", "Thermite Charge", { ap: true, area });
                }

                if (objects.length)
                    await api.executeDamageRoll(reactorToken, objects, 10, "Energy", "Thermite Charge", { ap: true, area });
            }
        }, {
            ...api.presets.ownDeploy(),
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                for (const mine of (triggerData.deployedTokens ?? []))
                {
                    if (mine?.actor?.system?.type !== 'Mine')
                        continue;
                    await api.addActorFlags(mine.actor, { customMineDetection: true });
                    await api.setActionOverlay(mine.actor, "Detonate", { range: BURST, ignoresLineOfSight: true });
                }
            }
        }, {
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                for (const lid of item.system?.deployables ?? [])
                    await api.setExtraDeployableOpts(item, lid, { activationAction: "Detonate" });
            }
        }]
    },
};
