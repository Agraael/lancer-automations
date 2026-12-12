import { api } from '../../../../api.js';

export const items = {
    "npc_sergeant_TrueGrit": {
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.reaction(["onPreHpChange"]),
            checkUsage: true,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                if (triggerData.newHP > 0)
                    return false;
                if (triggerData.previousHP <= 0)
                    return false;

                const sensors = reactorToken.actor?.system?.sensor_range ?? 0;
                if ((triggerData.distanceToTrigger ?? Infinity) > sensors)
                    return false;
                return api.isFriendly(reactorToken, triggerData.triggeringToken);
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const ally = triggerData.triggeringToken;

                const preConfirm = async () =>
                {
                    const ask = await triggerData.askToActivate({
                        title: "TRUE GRIT",
                        description: `<b>${ally.name}</b> would fall to 0 HP. Keep at 1 HP?`,
                        originToken: ally,
                        relatedToken: reactorToken
                    }, { background: true });

                    return ask.confirmed;
                };

                triggerData.modifyHpChange(
                    1,
                    `<b>${reactorToken.name}</b> keeps <b>${ally.name}</b> alive at 1 HP via True Grit.`,
                    false,
                    api.getTokenOwnerUserId(ally),
                    preConfirm,
                    null,
                    { item, originToken: reactorToken, relatedToken: ally }
                );
            }
        }]
    },
};
