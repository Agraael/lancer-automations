import { api } from '../../../../api.js';
import { applyTurretAttackOverlay, engineerTurretSpec, engineerTurrets, turretAttackAutomation } from '../../../../shared/shared.js';

const CORE_TURRET_LIDS = [1, 2, 3].map(tier => engineerTurretSpec(tier, false).lid);

const turretShutdownOnDeathAutomation = {
    ...api.presets.selfTrigger(["onDestroyed"]),
    activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
    {
        const turrets = engineerTurrets(reactorToken, api, CORE_TURRET_LIDS);

        if (turrets.length)
            await api.applyEffectsToTokens({ tokens: turrets, effectNames: ['shutdown'], note: 'Owner destroyed', duration: { label: 'unlimited' } });
    }
};

const turretDeployOverlayAutomation = {
    ...api.presets.ownDeploy(),
    activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
    {
        const deployed = triggerData.deployedTokens ?? [];
        await applyTurretAttackOverlay(api, reactorToken, deployed);

        const excess = engineerTurrets(reactorToken, api, CORE_TURRET_LIDS).length - 6;

        if (excess <= 0)
            return;

        const extraIds = deployed.map(token => token?.id).filter(Boolean).slice(-excess);
        if (extraIds.length)
            await canvas.scene.deleteEmbeddedDocuments("Token", extraIds);
        ui.notifications.warn(game.i18n.format('LA.notify.engineerTurretCap', { name: reactorToken.name }));
    }
};

const coreTurretAttackAutomation = turretAttackAutomation(CORE_TURRET_LIDS, false);

export const items = {
    "npcf_deployable_turret_engineer": {
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                await api.addItemFlags(item, { deployRange: 1 });
                for (const tier of [1, 2, 3])
                    await api.addDeployableSpec(item, engineerTurretSpec(tier, false), { tier });
                for (const lid of CORE_TURRET_LIDS)
                    await api.setExtraDeployableOpts(item, lid, { activationAction: false });
                await api.setHidePrimaryAction(item);
            }
        }, turretDeployOverlayAutomation, coreTurretAttackAutomation, turretShutdownOnDeathAutomation]
    },
};
