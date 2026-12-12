import { api } from '../../../../api.js';
import { SNIPER_MARK_NAME } from '../../../../shared/core/npc/sniper/shared.js';

/** @type {AutomationGroup} */
const sniperMarkAutomation = {
    itemType: "npc_feature",
    reactions: [
        {
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                await api.addItemFlags(item, { hudRange: 25 });
            }
        },
        {
            ...api.presets.ownActivation(),
            actionType: "Full Action",
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const chosen = await api.chooseToken(reactorToken, {
                    count: 1,
                    range: 25,
                    filter: target => api.hasLineOfSight(reactorToken, target),
                    filterWarning: "No line of sight",
                    title: "SNIPER'S MARK",
                    description: "Choose a target to mark. The mark moves off any previous target."
                });

                if (!chosen?.length)
                    return;

                const target = chosen[0];

                await api.clearMarks(reactorToken, SNIPER_MARK_NAME, { flagKey: 'sniperSourceId' });
                await api.applyMark(reactorToken, [target], {
                    effect: {
                        name: SNIPER_MARK_NAME,
                        isCustom: true,
                        icon: "icons/svg/target.svg",
                        description: "Anti-Materiel Rifle deals 1 structure instead of its damage. Ignored in cover or Prone. Free action on your turn: drop Prone."
                    },
                    flagKey: 'sniperSourceId',
                    extraOptions: {
                        grantActions: [{
                            name: "Fall Prone (Sniper's Mark)",
                            activation: "Free",
                            detail: "On your turn, you may drop Prone as a free action. While in cover or Prone, you ignore the Sniper's Mark and take damage normally."
                        }]
                    }
                });
                ui.notifications.info(game.i18n.format('LA.notify.snipersMarkApplied', { name: target.name }));
            }
        }
    ]
};

export const items = {
    "npcf_snipers_mark_sniper": sniperMarkAutomation,
};

export const generals = {
    "Fall Prone (Sniper's Mark)": {
        ...api.presets.ownActivation(),
        actionType: "Free Action",
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            if (game.combat?.started && game.combat.combatant?.token?.id !== reactorToken.id)
            {
                ui.notifications.warn(game.i18n.format('LA.notify.snipersMarkProneTurn', { name: reactorToken.name }));
                return;
            }

            await api.applyEffectsToTokens({
                tokens: [reactorToken],
                effectNames: ['prone']
            });
        }
    },
};
