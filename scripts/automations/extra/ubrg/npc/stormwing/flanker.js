import { api } from '../../../../api.js';

const flankerAutomation = {
    itemType: "npc_feature",
    reactions: [{
        triggers: ["onTurnStart"],
        triggerSelf: true,
        triggerOther: false,
        autoActivate: true,
        ...api.presets.codeInstead(),
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            await api.removeGlobalBonus(reactorToken.actor, `flanker-${item.id}`);

            const unseen = canvas.tokens.placeables.filter(other => other.id !== reactorToken.id
                && api.isHostile(reactorToken, other)
                && !api.hasLineOfSight(reactorToken, other));

            if (!unseen.length)
                return;
            await api.addGlobalBonus(reactorToken.actor, {
                id: `flanker-${item.id}`,
                name: "Flanker",
                type: "accuracy",
                val: 1,
                rollTypes: ["attack", "tech_attack"],
                applyTo: unseen.map(target => target.id)
            }, { duration: "end", durationTurns: 0, origin: reactorToken });
        }
    }]
};

export const items = {
    "ubrg_npcf_flanker_stormwing": flankerAutomation,
};
