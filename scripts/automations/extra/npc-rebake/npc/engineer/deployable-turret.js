import { api } from '../../../../api.js';
import { applyTurretAttackOverlay, engineerTurretSpec, engineerTurrets, turretAttackAutomation } from '../../../../shared/shared.js';

const REBAKE_TURRET_LIDS = [1, 2, 3].map(tier => engineerTurretSpec(tier, true).lid);

const turretEndOfTurnAutomation = turretAttackAutomation(REBAKE_TURRET_LIDS, true);

const rebakeTurretDeployAutomation = {
    ...api.presets.ownDeploy(),
    activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
    {
        const deployed = triggerData.deployedTokens ?? [];
        await applyTurretAttackOverlay(api, reactorToken, deployed);

        if (api.findItemByLid(reactorToken, "npc-rebake_npcf_deployable_fortifications_engineer"))
        {
            await api.applyEffectsToTokens({
                tokens: deployed.map(token => token?.object ?? token).filter(token => token?.actor),
                effectNames: ['bulwark'],
                note: "Deployable Fortifications",
                duration: { label: 'permanent' }
            });
        }

        const turrets = engineerTurrets(reactorToken, api, REBAKE_TURRET_LIDS);
        const excess = turrets.length - 6;

        if (excess <= 0)
            return;

        const deployedIds = deployed.map(token => token?.id);
        const previous = turrets.filter(turret => !deployedIds.includes(turret.id));

        const chosen = await api.chooseToken(reactorToken, {
            count: excess,
            selection: previous,
            title: "DEPLOYABLE TURRET",
            description: `Six turrets at most. Choose ${excess} to destroy.`
        });

        const chosenIds = (chosen ?? []).map(turret => turret.id).slice(0, excess);
        const fillIds = previous.map(turret => turret.id).filter(id => !chosenIds.includes(id)).slice(0, excess - chosenIds.length);
        const destroyIds = [...chosenIds, ...fillIds];

        if (destroyIds.length)
            await canvas.scene.deleteEmbeddedDocuments("Token", destroyIds);
    }
};

const turretDestroyOnDeathAutomation = {
    ...api.presets.selfTrigger(["onDestroyed"]),
    activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
    {
        const turretIds = engineerTurrets(reactorToken, api, REBAKE_TURRET_LIDS).map(turret => turret.id);
        if (turretIds.length)
            await canvas.scene.deleteEmbeddedDocuments("Token", turretIds);
    }
};

export const items = {
    "npc-rebake_npcf_deployable_turret_engineer": {
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                await api.addItemFlags(item, { deployRange: 3, deployCount: 2 });
                const fortified = !!api.findItemByLid(token, "npc-rebake_npcf_deployable_fortifications_engineer");
                for (const tier of [1, 2, 3])
                    await api.addDeployableSpec(item, engineerTurretSpec(tier, true, fortified), { tier });
                for (const lid of REBAKE_TURRET_LIDS)
                    await api.setExtraDeployableOpts(item, lid, { activationAction: false });
                await api.setHidePrimaryAction(item);
            }
        }, rebakeTurretDeployAutomation, turretEndOfTurnAutomation, turretDestroyOnDeathAutomation]
    },
};
