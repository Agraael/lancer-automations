import { api } from '../../../../../api.js';

export const items = {
    "ms_pattern_a_jericho_deployable_cover": {
        itemType: "mech_system",
        reactions: [{
            ...api.presets.ownDeploy(),
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const flags = api.hardCoverTokenFlags();

                for (const section of (triggerData.deployedTokens ?? []))
                {
                    const doc = section?.document ?? section;
                    if (!doc)
                        continue;
                    for (const [key, value] of Object.entries(flags))
                        await api.setLAFlag(doc, key, value);
                }
            }
        }, {
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                for (const lid of item.system?.deployables ?? [])
                    await api.setExtraDeployableOpts(item, lid, { activationAction: false });
            }
        }]
    },
};
