import { api } from '../../../../api.js';
import { TUNNELLER_BURROW_ID } from '../../../../shared/ubrg/npc/miner/shared.js';

const TUNNELLER_LID = 'ubrg_npcf_tunneller_miner';

const PULVERIZER_MINE_LIDS = [
    "la_dep_miner_pulverizer_charge_t1_npc",
    "la_dep_miner_pulverizer_charge_t2_npc",
    "la_dep_miner_pulverizer_charge_t3_npc"
];

function pulverizerChargeSpec(tier)
{
    const defense = [10, 12, 14][tier - 1];
    return {
        lid: PULVERIZER_MINE_LIDS[tier - 1],
        name: "Pulverizer Charge",
        type: "Mine",
        size: 0.5,
        hp: 1,
        evasion: defense,
        edef: defense,
        armor: 0,
        speed: 0,
        activation: "Quick",
        detail: `<p>Deployed in a free space within Range 3. Invisible and untargetable, but can be revealed or disarmed via the usual rules for mines. It does not detonate by proximity: the Miner sets it off with a Quick Action.</p><p>On detonation it deals 10 AP explosive damage to any objects or terrain adjacent to it, and turns its space and any clear adjacent spaces into difficult terrain. Characters on or adjacent to the mine must pass a Hull save or be knocked Prone. Burrowing or tunnelling targets in the area are forced to the surface automatically and take ${[5, 7, 9][tier - 1]} explosive damage.</p>`
    };
}

/** @type {AutomationGroup} */
const pulverizerChargeAutomation = {
    itemType: "npc_feature",
    reactions: [
        {
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                await api.addItemFlags(item, { deployRange: 3, deployCount: 1 });
                await api.addExtraDeploymentLids(item, PULVERIZER_MINE_LIDS.map((lid, index) => ({ lid, tier: index + 1 })));
                await api.setHidePrimaryAction(item);
            }
        },
        {
            ...api.presets.ownDeploy(),
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                for (const mine of (triggerData.deployedTokens ?? []))
                {
                    if (mine?.actor)
                        await api.addActorFlags(mine.actor, { customMineDetection: true });
                }
            }
        }
    ]
};

/** @type {AutomationGroup} */
const pulverizerDetonationAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.ownActivation(),
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const [zone] = await api.placeZone(reactorToken, {
                x: reactorToken.center.x,
                y: reactorToken.center.y,
                size: 1,
                type: "Burst",
                fillColor: "#8b5a2b",
                borderColor: "#5c3a1a",
                difficultTerrain: { movementPenalty: 1, isFlatPenalty: true },
                title: "PULVERIZER CHARGE",
                centerLabel: "Rubble"
            });

            const caught = api.tokensInTemplate(zone).filter(target => target.id !== reactorToken.id);
            const objects = caught.filter(target => target.actor.type === 'deployable');
            const characters = caught.filter(target => target.actor.type !== 'deployable');

            const burrowed = characters.filter(target =>
                api.getMovementBonuses(target.actor, 'phasing').some(bonus => bonus.name === 'Burrow'));

            const minerActor = await fromUuid(api.getLAFlag(reactorToken.document, 'ownerActorUuid') ?? '');
            const miner = minerActor?.getActiveTokens?.()?.[0] ?? reactorToken;

            if (objects.length)
                await api.executeDamageRoll(reactorToken, objects, 10, "Explosive", "Pulverizer Charge", { ap: true });

            if (burrowed.length)
            {
                for (const target of burrowed)
                {
                    const tunneller = api.findItemByLid(target, TUNNELLER_LID);
                    await api.removeEffectsByNameFromTokens({
                        tokens: [target],
                        effectNames: ['invisible'],
                        extraFlags: { tunnellerSourceId: target.id }
                    });
                    if (!tunneller)
                        continue;
                    await api.removeGlobalBonus(target.actor, `${TUNNELLER_BURROW_ID}-${tunneller.id}`);
                    await api.enableActorActionTypes(tunneller);
                    await api.removeItemFlags(tunneller, { activeStateData: true });
                    await api.unlockActorAction(tunneller, tunneller.name);
                }

                const tier = Math.max(1, PULVERIZER_MINE_LIDS.indexOf(reactorToken.actor?.system?.lid) + 1);
                await api.executeDamageRoll(reactorToken, burrowed, [5, 7, 9][tier - 1], "Explosive", "Pulverizer Charge");
            }

            if (characters.length)
            {
                await api.executeSaveVsEffect(characters, {
                    stat: "HULL",
                    title: "Pulverizer Charge - Hull Save",
                    origin: miner,
                    cardTitle: "PULVERIZER CHARGE - HULL SAVE",
                    cardDescription: (target) => `<b>${target.name}</b> must pass a Hull save or be knocked Prone.`,
                    effects: ['prone'],
                    note: "Pulverizer Charge"
                });
            }

            await reactorToken.document.delete();
        }
    }]
};

api.registerDeployables(Object.fromEntries([1, 2, 3]
    .map(tier => pulverizerChargeSpec(tier))
    .map(spec => [spec.lid, spec])));

export const items = {
    "ubrg_npcf_pulverizer_charge_miner": pulverizerChargeAutomation,
    "la_dep_miner_pulverizer_charge_t1_npc": pulverizerDetonationAutomation,
    "la_dep_miner_pulverizer_charge_t2_npc": pulverizerDetonationAutomation,
    "la_dep_miner_pulverizer_charge_t3_npc": pulverizerDetonationAutomation,
};
