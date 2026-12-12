import { api } from '../../../../api.js';

/** @type {AutomationGroup} */
const witchPredatoryLogicAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.selfTrigger(["onTechHit"]),
        onlyOnSourceMatch: true,
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const target = triggerData.hitTokens[0];
            if (!target)
                return;

            if (!api.inDangerZone(target) && target.actor?.type === 'mech' && api.hasReactionAvailable(target))
            {
                const brace = await api.askCard({
                    title: "PREDATORY LOGIC",
                    description: `<b>${target.name}</b> can take the <b>Brace</b> reaction to ignore this.`,
                    yesText: "Brace",
                    noText: "Take it",
                    owner: target
                });

                if (brace?.confirmed)
                {
                    await api.activateGeneralAction(target, "Brace");
                    return;
                }
            }

            api.afterFx(async () =>
            {
                const weapons = api.getWeapons(target).filter((weapon) =>
                {
                    const sys = weapon.system;
                    if (sys?.destroyed || sys?.disabled || sys?.loaded === false)
                        return false;
                    return api.getWeaponSize(weapon) !== 'Superheavy';
                });

                if (!weapons.length)
                    return ui.notifications.info(game.i18n.format('LA.notify.predatoryLogicNoWeapon', { name: target.name }));

                const weapon = await api.pickCard(weapons, {
                    title: "PREDATORY LOGIC",
                    description: `Choose the weapon <b>${target.name}</b> attacks with.`,
                    entryIcon: (entry) => entry.img
                });

                if (!weapon)
                    return;

                if (game.settings.get('lancer-automations', 'consumeReaction'))
                    await api.consumeAction(target, 'reaction');
                await api.beginWeaponAttackFlow(weapon, {}, { predatoryLogic: true, tapeAction: { name: weapon.name, activation: 'Reaction' } });
            });
        }
    }, {
        ...api.presets.selfTrigger(["onInitTechAttack"]),
        onlyOnSourceMatch: true,
        evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            return (triggerData.targets ?? []).some(target => target.actor?.type !== 'deployable' && !api.hasReactionAvailable(target));
        },
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const spent = (triggerData.targets ?? []).filter(target => !api.hasReactionAvailable(target)).map(target => target.name).join(', ');
            triggerData.cancelTechAttack(`${spent} has no reaction left to attack with.`, "PREDATORY LOGIC");
        }
    }]
};

export const items = {
    "npc-rebake_npcf_predatory_logic_witch": witchPredatoryLogicAutomation,
};
