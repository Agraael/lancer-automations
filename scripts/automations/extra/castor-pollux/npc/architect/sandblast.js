import { api } from '../../../../api.js';
import { zoneGraphics } from '../../../../shared/shared.js';

const SANDBLAST_ZONE_GRAPHICS = zoneGraphics({
    lineColor: "#8b7355",
    fillColor: "#fcb383",
    fillOpacity: 0.5,
    fillTexture: "modules/jb2a_patreon/Library/Generic/Template/Circle/Aura/AuraLoop02_01_Regular_Yellow_500x500.webm",
    fillTextureScale: { x: 75, y: 75 },
    aboveTokens: true
});

// Sandblast entered/onInside hook: add invisible target_modifier bonus + soft cover to tokens in the zone.
async function _sandblastEnteredHookFn(template, scene, token)
{
    if (!api || !token?.actor)
        return;

    const existing = (api.getLAFlag(token.actor,'global_bonuses') || []);
    if (existing.some(bonus => bonus.id === 'sandblast-invis-' + template.id))
        return;
    await api.addGlobalBonus(token.actor, {
        id: 'sandblast-invis-' + template.id,
        name: 'Sandblast',
        type: 'target_modifier',
        subtype: 'invisible'
    }, { duration: 'indefinite' });
    await api.applyEffectsToTokens({
        tokens: [token],
        effectNames: ['cover_soft'],
        note: 'Sandblast'
    }, { sandblastTemplateId: template.id });
}

// Sandblast left hook: remove invisible bonus and soft cover when token leaves the zone.
async function _sandblastLeftHookFn(template, scene, token)
{
    if (!api || !token?.actor)
        return;
    await api.removeGlobalBonus(token.actor, 'sandblast-invis-' + template.id);
    await api.removeEffectsByNameFromTokens({
        tokens: [token],
        effectNames: ['cover_soft'],
        extraFlags: { sandblastTemplateId: template.id }
    });
}

async function _sandblastDeletedHookFn(template, scene, token, context)
{
    if (!api)
        return;

    for (const inside of context?.contained ?? [])
    {
        if (!inside?.actor)
            continue;
        await api.removeGlobalBonus(inside.actor, 'sandblast-invis-' + template.id);
        await api.removeEffectsByNameFromTokens({
            tokens: [inside],
            effectNames: ['cover_soft'],
            extraFlags: { sandblastTemplateId: template.id }
        });
    }
}

// Sandblast turn-end hook: deal 3 AP Kinetic damage (no save, bypasses armor).
async function _sandblastTurnEndHookFn(template, scene, token)
{
    if (!api || !token?.actor)
        return;

    const architect = canvas.tokens.get(api.getLAFlag(template, 'zoneKey')?.tokenId) ?? token;
    await api.executeDamageRoll(architect, [token], 3, "Kinetic", "Sandblast", { ap: true });
}

export const items = {
    "cap_npc_architect_sandblast": {
        itemType: "npc_feature",
        reactions: [
            {
                ...api.presets.setup(),
                onInit: async function (token, item, api)
                {
                    await api.addItemFlags(item, { hudRange: 'sensors' });
                }
            },
            {
                ...api.presets.ownActivation(),
                activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
                {
                    await api.placeZone(reactorToken, {
                        range: reactorToken.actor.system.sensor_range,
                        size: 2,
                        type: "Blast",
                        count: 1,
                        fillColor: "#c4a55a",
                        borderColor: "#8b7355",
                        tmacGraphics: SANDBLAST_ZONE_GRAPHICS,
                        title: "SANDBLAST",
                        description: "Place a Blast 2 particulate zone within Sensors.",
                        icon: "fas fa-wind",
                        centerLabel: "Sand",
                        expires: { on: 'ownerTurnEnd', turns: 2 },
                        hooks: {
                            onInside: { function: _sandblastEnteredHookFn, asGM: true },
                            onLeave: { function: _sandblastLeftHookFn, asGM: true },
                            turnEnd: { function: _sandblastTurnEndHookFn, asGM: true },
                            deleted: { function: _sandblastDeletedHookFn, asGM: true }
                        },
                        key: 'sandblast',
                        replace: true
                    });
                }
            }]
    },
};
