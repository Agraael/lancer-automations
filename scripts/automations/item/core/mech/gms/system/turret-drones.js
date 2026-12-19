import { api } from '../../../../../api.js';

const TURRET_ATTACK = { name: "Turret Attack", activation: "Reaction", frequency: "1/round" };

function turretDrones(ownerToken, item)
{
    return (canvas.tokens?.placeables ?? []).filter(token =>
        api.getLAFlag(token.document, 'systemItemId') === item.id
        && api.getLAFlag(token.document, 'ownerActorUuid') === ownerToken.actor?.uuid);
}

const turretAction = drone => (drone.actor?.system?.actions ?? []).find(entry => entry.name === TURRET_ATTACK.name) ?? TURRET_ATTACK;

function readyDrones(ownerToken, item, attacker)
{
    return turretDrones(ownerToken, item).filter(drone => api.getTokenDistance(drone, attacker) <= 10
        && api.checkGate(ownerToken, 'turret_drone_attack', drone));
}

const isTurretAttack = (triggerData, ownerToken, item) => triggerData.actionName === TURRET_ATTACK.name
    && turretDrones(ownerToken, item).some(drone => drone.id === triggerData.triggeringToken?.id);

const turretTarget = triggerData => canvas.tokens.get(triggerData.flowState?.la_extraData?.turretTarget) ?? [...(game.user?.targets ?? [])][0] ?? null;

function turretBlock(triggerData, ownerToken)
{
    const drone = triggerData.triggeringToken;
    const target = turretTarget(triggerData);

    if (!target)
        return game.i18n.localize('LA.notify.pleaseSelectATargetTokenFirst');
    if (!api.hasLineOfSight(drone, target))
        return game.i18n.localize('LA.notify.targetIsOutOfSight');
    if (!api.checkGate(ownerToken, 'turret_drone_attack', drone))
        return game.i18n.format('LA.notify.perRoundLimit', { name: drone.name });
    return null;
}

export const items = {
    "ms_turret_drones": {
        itemType: "mech_system",
        reactions: [{
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                for (const lid of item.system?.deployables ?? [])
                    await api.setExtraDeployableOpts(item, lid, { ownActions: null, activationAction: false });
            }
        }, {
            triggers: ["onHit", "onTechHit"],
            triggerSelf: false,
            triggerOther: true,
            autoActivate: true,
            outOfCombat: false,
            checkReaction: true,
            ...api.presets.codeInstead(),
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const attacker = triggerData.triggeringToken;
                if (!attacker || attacker.actor?.type === 'deployable' || item.system?.destroyed || !api.isFriendly(reactorToken, attacker))
                    return false;
                return readyDrones(reactorToken, item, attacker).length > 0;
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const attacker = triggerData.triggeringToken;
                const drones = readyDrones(reactorToken, item, attacker);
                const hit = (triggerData.targets ?? []).map(entry => entry.target).filter(Boolean);

                const shots = hit
                    .map(target => ({ target, drone: drones.find(drone => api.hasLineOfSight(drone, target)) }))
                    .filter(shot => shot.drone);

                if (!shots.length)
                    return;

                await api.startChoiceCard({
                    title: "TURRET ATTACK",
                    description: `${attacker.name} hit. A turret drone can deal 3 Kinetic to their target, using your reaction.`,
                    item,
                    originToken: shots[0].drone,
                    userIdControl: api.getTokenOwnerUserId(reactorToken)[0] ?? null,
                    choices: [
                        ...shots.map(({ target, drone }) => ({
                            text: target.name,
                            icon: "fas fa-crosshairs",
                            callback: async () =>
                            {
                                const action = turretAction(drone);
                                await api.asOwner(reactorToken).executeSimpleActivation(drone, {
                                    title: "Turret Attack",
                                    action,
                                    detail: action.detail ?? ""
                                }, { turretTarget: target.id, sourceTokenId: drone.id });
                            }
                        })),
                        { text: "Skip", icon: "fas fa-times" }
                    ]
                });
            }
        }, {
            triggers: ["onInitActivation"],
            triggerSelf: false,
            triggerOther: true,
            outOfCombat: true,
            autoActivate: true,
            ...api.presets.codeInstead(),
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                return isTurretAttack(triggerData, reactorToken, item) && !!turretBlock(triggerData, reactorToken);
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const reason = turretBlock(triggerData, reactorToken);
                if (!reason)
                    return;

                triggerData.cancelAction(reason, "TURRET ATTACK", false);
                ui.notifications.warn(reason);
            }
        }, {
            ...api.presets.ownActivation(),
            onlyOnSourceMatch: false,
            triggerSelf: false,
            triggerOther: true,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                return isTurretAttack(triggerData, reactorToken, item);
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const drone = triggerData.triggeringToken;
                const target = turretTarget(triggerData);
                const reason = turretBlock(triggerData, reactorToken);

                if (reason)
                {
                    ui.notifications.warn(reason);
                    return;
                }

                if (!(await api.consumeOncePerRound(reactorToken, 'turret_drone_attack', drone)))
                {
                    ui.notifications.warn(game.i18n.format('LA.notify.perRoundLimit', { name: drone.name }));
                    return;
                }

                api.playBasicAttackFX(drone, [target]).catch(error => console.error('lancer-automations | turret attack FX failed:', error));
                await api.executeDamageRoll(drone, [target], 3, "Kinetic", TURRET_ATTACK.name);
            }
        }, {
            ...api.presets.selfTrigger(["onCombatEnd"]),
            triggerOther: true,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                for (const drone of turretDrones(reactorToken, item))
                    await api.removeDeployableToken(drone);
            }
        }]
    },
};
