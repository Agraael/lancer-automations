import { api } from '../../../../api.js';

export const items = {
    "npcf_press_on_commander": {
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.ownActivation(),
            actionType: "Quick Action",
            frequency: "Other",
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const targets = await api.chooseToken(reactorToken, {
                    count: 1,
                    disposition: 'friendly',
                    filter: token => api.hasStatus(token, 'stunned', 'jammed') && api.hasLineOfSight(reactorToken, token),
                    filterWarning: "Not Stunned or Jammed, or no line of sight",
                    title: "PRESS ON",
                    description: "Select an ally (Stunned or Jammed) within line of sight.",
                    icon: "fas fa-bullhorn"
                });

                const target = targets?.[0];
                if (!target)
                    return;

                const hasStunned = api.hasStatus(target, 'stunned');
                const hasJammed = api.hasStatus(target, 'jammed');

                const clear = async (statusId) =>
                {
                    await api.removeEffectsByNameFromTokens({
                        tokens: [target],
                        effectNames: [statusId]
                    });
                    ui.notifications.info(game.i18n.format('LA.notify.statusCleared', { name: target.name, status: statusId }));
                };

                if (hasStunned && !hasJammed)
                {
                    await clear('stunned');
                    return;
                }

                if (hasJammed && !hasStunned)
                {
                    await clear('jammed');
                    return;
                }

                await api.startChoiceCard({
                    title: "PRESS ON",
                    description: `Clear which condition from <b>${target.name}</b>?`,
                    item,
                    originToken: reactorToken,
                    relatedToken: target,
                    owner: reactorToken,
                    choices: [
                        { text: "Stunned", icon: "fas fa-bolt", callback: async () => clear('stunned') },
                        { text: "Jammed", icon: "fas fa-radiation", callback: async () => clear('jammed') }
                    ]
                });
            }
        }]
    },
};
