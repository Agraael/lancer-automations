import { api } from '../../../../api.js';

/** @type {AutomationGroup} */
const movingTargetSniperAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.reaction(["onPreMove"]),
        requireCanProvoke: true,
        checkUsage: true,
        evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const mover = triggerData.triggeringToken;
            if (triggerData.moveInfo?.isInvoluntary)
                return false;
            if (triggerData.distanceToTrigger > 20)
                return false;
            if (!api.hasLineOfSight(reactorToken, mover))
                return false;
            return api.isHostile(reactorToken, mover);
        },
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const mover = triggerData.triggeringToken;
            const rifle = api.findItemByLid(reactorToken.actor, "npcf_anti_materiel_rifle_sniper");

            if (!rifle)
            {
                ui.notifications.warn(game.i18n.format('LA.notify.movingTargetRifleMissing', { name: reactorToken.name }));
                return;
            }

            if (rifle.system.loaded === false)
            {
                const reload = await triggerData.askToActivate({
                    title: "MOVING TARGET",
                    description: `<b>${mover.name}</b> moves in <b>${reactorToken.name}</b>'s sights, but the Anti-materiel Rifle isn't loaded. Reload it instead?`,
                    originToken: reactorToken,
                    relatedToken: mover,
                    yesText: "Reload",
                    yesIcon: "fas fa-sync",
                    noText: "Let pass"
                });

                if (!reload.confirmed)
                    return;

                await api.setItemResource(rifle, true);
                ChatMessage.create({
                    content: `<div class="lancer-chat-message"><b>${reactorToken.name} - Moving Target</b><br>The Anti-materiel Rifle wasn't loaded. ${reactorToken.name} reloads.</div>`,
                    speaker: ChatMessage.getSpeaker({ token: reactorToken.document })
                });
                return;
            }

            const preConfirm = async () =>
            {
                const ask = await triggerData.askToActivate({
                    title: "INTERRUPT MOVEMENT?",
                    description: `<b>${mover.name}</b> is moving into <b>${reactorToken.name}</b> sights. It movement can be interrupted`,
                    originToken: mover,
                    relatedToken: reactorToken,
                    yesText: "Interrupt",
                    yesIcon: "fas fa-crosshairs",
                    noText: "Let pass"
                }, { background: true });

                return ask.confirmed;
            };

            const postChoice = async (chose) =>
            {
                if (chose)
                    return;
                await api.asOwner(reactorToken, {
                    title: "MOVING TARGET",
                    description: `Waiting for <b>${reactorToken.name}</b>'s player to fire…`,
                    item,
                    relatedToken: mover
                }).attackWith(rifle, [mover]);
            };

            triggerData.cancelTriggeredMove?.(
                `<b>${reactorToken.name}</b> is interrupting <b>${mover.name}</b>'s movement.`,
                true,
                api.getTokenOwnerUserId(mover),
                preConfirm,
                postChoice,
                { item, originToken: reactorToken, relatedToken: mover }
            );
        }
    }]
};

export const items = {
    "npcf_moving_target_sniper": movingTargetSniperAutomation,
};
