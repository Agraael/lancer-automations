import { api } from '../../../../api.js';

export const items = {
    "npcf_press_the_attack_commander": {
        itemType: "npc_feature",
        reactions: [
            // R0: onDamage - ally damaged → choice card → provoke the reaction's activation
            {
                ...api.presets.reaction(["onDamage"]),
                isReaction: true,
                requireCanProvoke: true,
                checkUsage: true,
                evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const attacker = triggerData.triggeringToken;
                    const damaged = triggerData.target;

                    if (!attacker || !damaged)
                        return false;
                    if (damaged.id === reactorToken.id)
                        return false;
                    if (!api?.isFriendly?.(reactorToken, damaged))
                        return false;
                    if (!api?.isHostile?.(reactorToken, attacker))
                        return false;
                    return true;
                },
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const attacker = triggerData.triggeringToken;
                    if (!attacker)
                        return;
                    await triggerData.askToActivate({
                        title: "PRESS THE ATTACK",
                        description: `<b>${attacker.name}</b> damaged <b>${triggerData.target?.name}</b>. Use Press the Attack? On hit, <b>${reactorToken.name}</b> deals half damage / heat / burn.`,
                        yesText: "Press the Attack",
                        yesIcon: "fas fa-crosshairs",
                        noText: "Skip"
                    }, { extraData: { pressTheAttackTargetId: attacker.id }, background: true });
                }
            },
            // R1: onActivation - picks a weapon and fires it with a flow-scoped half-damage bonus
            {
                ...api.presets.ownActivation(),
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    const attackerId = triggerData.extraData?.pressTheAttackTargetId;
                    const attacker = attackerId ? canvas.tokens.get(attackerId) : null;

                    const weapons = api.getWeapons(reactorToken)
                        .filter(weapon => api.isItemUsable(weapon));

                    const weapon = await api.pickItem(weapons, {
                        title: "PRESS THE ATTACK - Choose Weapon",
                        description: attacker
                            ? `Fire at <b>${attacker.name}</b>. The attack deals half damage.`
                            : `Choose a weapon. The attack deals half damage.`,
                        icon: "fas fa-crosshairs",
                        relatedToken: attacker ?? reactorToken
                    });

                    if (!weapon)
                        return;

                    const halfDamageBonus = {
                        id: `press-the-attack-${foundry.utils.randomID()}`,
                        name: 'Press the Attack',
                        type: 'target_modifier',
                        subtype: 'half_damage'
                    };

                    if (attacker)
                        /** @type {any} */ (canvas.tokens).setTargets([attacker.id]);
                    await api.beginWeaponAttackFlow(weapon, {}, { flow_bonus: [halfDamageBonus] });
                }
            }
        ]
    },
};
