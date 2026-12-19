import { api } from '../../../../../api.js';

const GATE_KEY = 'integrated_weapon_free';
const offeredChains = new Set();

function integratedWeapon(actor)
{
    const frameIntegrated = actor?.system?.loadout?.frame?.value?.system?.core_system?.integrated ?? [];

    for (const mount of actor?.system?.loadout?.weapon_mounts ?? [])
    {
        if (mount.type !== 'Integrated')
            continue;

        for (const slot of mount.slots ?? [])
        {
            const weapon = slot.weapon?.value ?? (slot.weapon?.id ? actor.items.get(slot.weapon.id) : null);
            if (weapon && !frameIntegrated.includes(weapon.system?.lid))
                return weapon;
        }
    }

    return null;
}

const canFire = weapon => !weapon.system?.destroyed && !weapon.system?.disabled && !(weapon.isLoading?.() && !weapon.system?.loaded);

export const items = {
    "cb_integrated_weapon": {
        itemType: "core_bonus",
        reactions: [{
            ...api.presets.selfTrigger(["onAttack"]),
            outOfCombat: false,
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const integrated = integratedWeapon(reactorToken.actor);
                const weapon = triggerData.weapon;
                const chain = triggerData.flowState?.la_extraData?._laChainId;

                return !!integrated && weapon?.type === 'mech_weapon' && weapon.id !== integrated.id && canFire(integrated)
                    && api.checkGate(reactorToken, GATE_KEY) && !(chain && offeredChains.has(chain));
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const integrated = integratedWeapon(reactorToken.actor);
                const chain = triggerData.flowState?.la_extraData?._laChainId;

                if (chain)
                    offeredChains.add(chain);

                await api.startChoiceCard({
                    title: "INTEGRATED WEAPON",
                    description: `Fire ${integrated.name} as a free action, 1/round.`,
                    item,
                    owner: reactorToken,
                    choices: [{
                        text: `Fire ${integrated.name}`,
                        icon: "fas fa-crosshairs",
                        callback: async () =>
                        {
                            if (!api.checkGate(reactorToken, GATE_KEY))
                            {
                                ui.notifications.warn(game.i18n.format('LA.notify.perRoundLimit', { name: integrated.name }));
                                return;
                            }

                            const { completed } = await api.beginWeaponAttackFlow(integrated, {}, { tapeAction: { name: integrated.name, activation: 'Free' } });
                            if (completed)
                                await api.consumeOncePerRound(reactorToken, GATE_KEY);
                        }
                    }, {
                        text: "Skip",
                        icon: "fas fa-times"
                    }]
                });
            }
        }]
    },
};
