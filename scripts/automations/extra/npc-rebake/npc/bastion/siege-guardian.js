import { api } from '../../../../api.js';

function buildSiegeGuardianAuraCallback()
{
    return async (token, parent, aura, options) =>
    {
        if (options.isPreview || !api || !token?.actor || token.id === parent.id)
            return;

        if (!options.hasEntered)
        {
            await api.removeGlobalBonus(token.actor, `siege-guardian-${parent.id}`);
            return;
        }

        if (!api.isFriendly(parent, token))
            return;

        await api.addGlobalBonus(token.actor, {
            id: `siege-guardian-${parent.id}`,
            name: 'Siege Guardian',
            type: 'resistance',
            damageTypes: ['all'],
            condition: (state) =>
            {
                const weapon = state?.item;
                const profile = weapon?.currentProfile?.();
                const ranges = weapon?.rangesFor?.(profile) ?? profile?.range ?? weapon?.system?.range ?? [];
                return ranges.some(range => ['line', 'cone', 'burst', 'blast']
                    .includes(String(range?.type ?? '').toLowerCase()));
            },
            context: { ownerTokenId: parent.id }
        }, { duration: 'indefinite' });
    };
}

/** @type {AutomationGroup} */
const siegeGuardianAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.setup(),
        onInit: async function (token, item, api)
        {
            await api.ensureAura(item, {
                name: 'Siege Guardian',
                radius: 1,
                elevationAware: true,
                macros: [{ function: buildSiegeGuardianAuraCallback() }]
            });
        }
    }]
};

export const items = {
    "npc-rebake_npcf_siege_guardian_bastion": siegeGuardianAutomation,
};
