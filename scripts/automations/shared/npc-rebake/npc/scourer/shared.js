const SCOURER_LANCE_LID = "npc-rebake_npcf_thermal_lance_scourer";

const SCOURER_MARK_NAME = "Thermal Lance Mark";

const SCOURER_MARK_FLAG = 'thermalLanceSourceId';

async function _stampThermalLanceHits(api, reactorToken, targets)
{
    await api.applyMark(reactorToken, targets, {
        effect: {
            name: SCOURER_MARK_NAME,
            isCustom: true,
            icon: "modules/lancer-automations/icons/dice-fire.svg",
            description: "Hit by the Thermal Lance. Another hit next round adds Focus Down burn."
        },
        note: "Hit by the Thermal Lance",
        duration: api.untilEndOfRound(2),
        flagKey: SCOURER_MARK_FLAG,
        extraOptions: { refresh: true, thermalLanceRound: game.combat?.round }
    });
}

function _focusDownTargets(api, reactorToken, tokens)
{
    return tokens.filter(target => api.findEffectOnToken(target, effect =>
    {
        const flags = api.getLAFlags(effect);
        return effect.name === SCOURER_MARK_NAME
            && flags?.[SCOURER_MARK_FLAG] === reactorToken.id
            && flags?.thermalLanceRound === (game.combat?.round ?? 0) - 1;
    }));
}

const SCOURER_SUPERCHARGED_LID = "npc-rebake_npcf_supercharged_scourer";

async function _markSupercharged(api, reactorToken, targets)
{
    if (!targets.length || !api.findItemByLid(reactorToken, SCOURER_SUPERCHARGED_LID))
        return;

    const pending = api.getLAFlag(reactorToken.document, 'superchargedPending') ?? [];
    await api.setLAFlag(reactorToken.document, 'superchargedPending', [...new Set([...pending, ...targets.map(target => target.id)])]);
}

export {
    SCOURER_LANCE_LID,
    SCOURER_MARK_NAME,
    SCOURER_MARK_FLAG,
    _stampThermalLanceHits,
    _focusDownTargets,
    _markSupercharged,
};
