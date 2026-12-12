// Serialized onto the bonus, so it reads the chosen enemy off the bearer's own mark.
function interdictionAppliesTo(target, state, reactorToken)
{
    const api = game.modules.get('lancer-automations')?.api;
    if (!api || !target?.id)
        return false;
    return api.findEffectsOnToken(reactorToken, "Friendly Interdiction")
        .some(mark => api.getLAFlag(mark, 'interdictionEnemyId') === target.id);
}

export {
    interdictionAppliesTo,
};
