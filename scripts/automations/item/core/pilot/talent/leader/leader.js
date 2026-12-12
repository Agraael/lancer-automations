import { api } from '../../../../../api.js';

export const items = {
    "t_leader": {
        itemType: "talent",
        reactions: [{
            name: "Leadership Dice",
            ...api.presets.setup(),
            outOfCombat: true,
            onInit: async function (token, item, api)
            {
                const rank = Math.min(3, Math.max(1, item.system.curr_rank ?? 1));
                const max = [3, 5, 6][rank - 1];
                const ranks = item.system.ranks ?? [];

                for (let rankIdx = 0; rankIdx < ranks.length; rankIdx++)
                {
                    const counters = ranks[rankIdx]?.counters ?? [];
                    const cidx = counters.findIndex(counter => counter.lid === "ctr_leader");

                    if (cidx < 0)
                        continue;

                    const counter = counters[cidx];
                    const firstInit = !api.getItemFlags(item, 'leadershipDiceFilled');
                    const value = firstInit ? max : Math.min(counter.value ?? 0, max);

                    if (counter.max !== max || counter.value !== value)
                    {
                        await item.update({
                            [`system.ranks.${rankIdx}.counters.${cidx}.max`]: max,
                            [`system.ranks.${rankIdx}.counters.${cidx}.value`]: value
                        });
                    }

                    if (firstInit)
                        await api.addItemFlags(item, { leadershipDiceFilled: true });
                    return;
                }
            }
        }]
    },
};
