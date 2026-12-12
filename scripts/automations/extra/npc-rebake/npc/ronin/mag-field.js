import { api } from '../../../../api.js';

const magFieldAutomation = {
    itemType: "npc_feature",
    reactions: [{
        triggers: ["onDamage"],
        triggerSelf: false,
        triggerOther: false,
        triggerTarget: true,
        outOfCombat: false,
        autoActivate: true,
        awaitActivationCompletion: true,
        ...api.presets.codeInstead(),
        evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            if (triggerData.isHit)
                return false;

            const actor = reactorToken.actor;
            const sourceData = triggerData.flowState?.data ?? {};
            const ap = !!sourceData.ap || (triggerData.tags ?? []).some(tag => tag?.lid === 'tg_ap');
            let armor = ap || sourceData.paracausal || actor?.system?.statuses?.shredded ? 0 : Number(actor?.system?.armor ?? 0);
            let landed = 0;

            (triggerData.damages ?? []).forEach((value, index) =>
            {
                const amount = Number(value) || 0;

                if (!['Kinetic', 'Energy', 'Explosive', 'Variable'].includes(triggerData.types?.[index]))
                {
                    landed += amount;
                    return;
                }

                landed += Math.max(0, amount - armor);
                armor = Math.max(0, armor - amount);
            });

            return landed > 0;
        },
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            api.afterFlow(triggerData, async () =>
            {
                const ask = await triggerData.askToActivate({
                    title: "MAG FIELD",
                    description: "Use <b>Mag Field</b>?"
                });

                if (!ask.confirmed)
                    return;

                const chosen = await api.asOwner(reactorToken).chooseToken(reactorToken, {
                    range: 5,
                    count: 1,
                    includeSelf: false,
                    title: "MAG FIELD",
                    description: "Choose a character to also take the damage."
                });

                if (!chosen?.length)
                    return;

                const damage = (triggerData.damages ?? []).map((value, index) => ({
                    val: String(value),
                    type: triggerData.types?.[index] ?? 'Kinetic'
                }));

                const sourceData = triggerData.flowState?.data ?? {};
                const ap = !!sourceData.ap || (triggerData.tags ?? []).some(tag => tag?.lid === 'tg_ap');

                await api.asOwner(reactorToken).executeDamageRoll(reactorToken, [chosen[0]], null, null, "Mag Field", { damage, ap, paracausal: !!sourceData.paracausal });
            });
        }
    }]
};

export const items = {
    "npc-rebake_npcf_mag_field_ronin": magFieldAutomation,
};
