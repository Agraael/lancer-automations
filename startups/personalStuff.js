/*global game, Hooks, console, foundry */
const ZDA_ACTOR_TYPES = new Set(['mech', 'npc', 'pilot']);

const ZDA_TEMPLATE = {
    _v: 1,
    unified: true,
    name: "ZDA",
    enabled: false,
    onlyEnabledInCombat: false,
    keyPressMode: "DISABLED",
    keyToPress: "AltLeft",
    lineType: 1,
    lineWidth: 3,
    lineColor: "#ff0000",
    lineOpacity: 1,
    lineDashSize: 10,
    lineGapSize: 10,
    fillType: 2,
    fillColor: "#b1ab06",
    fillOpacity: 0.5,
    fillTexture: "modules/terrain-height-tools/textures/hatching.png",
    fillTextureOffset: { x: 0, y: 0 },
    fillTextureOffsetAnimation: { x: 0, y: 0 },
    fillTextureScale: { x: 100, y: 100 },
    lineDashOffsetAnimation: 0,
    innerRadius: 0,
    ownerVisibility: {
        default: true,
        hovered: true,
        controlled: true,
        dragging: true,
        targeted: true,
        turn: true,
    },
    nonOwnerVisibility: {
        default: true,
        hovered: true,
        controlled: false,
        dragging: false,
        targeted: true,
        turn: true,
    },
    effects: [],
    macros: [],
    terrainHeightTools: {
        rulerOnDrag: "NONE",
        targetTokens: "",
        onlyWhenAltPressed: false,
    },
};

// Adds the ZDA aura (disabled, radius = 75% of sensors) if the token doesn't already have one.
async function ensureZDAAura(tokenDoc)
{
    if (!game.modules.get('grid-aware-auras')?.active)
        return;

    const actor = tokenDoc.actor;
    if (!actor)
        return;

    const sensors = actor.system?.sensor_range ?? 10;
    const aura = foundry.utils.deepClone(ZDA_TEMPLATE);
    aura.radius = Math.floor(sensors * 0.75).toString();
    await api.ensureAura(tokenDoc, aura);
}

api.registerDefaultGeneralAutomations({
    "ZDA Aura": {
        category: "LaSossis Personal Stuff/General",
        comments: "Zone of Deadly Approach aura, created disabled on every mech/npc/pilot token",
        triggers: [],
        triggerSelf: false,
        triggerOther: false,
        autoActivate: false,
        activationType: "none",
        onInit: async function (token, item, api)
        {
            if (!ZDA_ACTOR_TYPES.has(token.actor?.type))
                return;
            await ensureZDAAura(token.document);
        }
    }
});

// Macro entry point: toggle the ZDA aura on the selected tokens.
window.toggleLancerZDA = async function ()
{
    const controlled = canvas.tokens.controlled;

    if (!controlled.length)
    {
        ui.notifications.warn(game.i18n.localize('LA.notify.noTokensSelected'));
        return;
    }

    for (const token of controlled)
    {
        if (!ZDA_ACTOR_TYPES.has(token.actor?.type))
            continue;
        await ensureZDAAura(token.document);
        const auras = token.document.getFlag('grid-aware-auras', 'auras') ?? [];
        const zdaAura = auras.find(existing => existing.name === 'ZDA');

        if (!zdaAura)
            continue;
        zdaAura.enabled = !zdaAura.enabled;
        await token.document.setFlag('grid-aware-auras', 'auras', auras);
    }
};

const baserunnerDefenseAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.setup(),
        onInit: async function (token, item, api)
        {
            await api.lockActorAction(item, item.name, "Fires only at the end of the turn");
        }
    }, {
        triggers: ["onTurnEnd"],
        triggerSelf: true,
        triggerOther: false,
        autoActivate: true,
        ...api.presets.codeInstead(),
        evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            return !item.system?.destroyed && !item.system?.disabled;
        },
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const fire = await api.confirmCard({
                title: item.name,
                description: "Fire as a free action?",
                icon: "mdi mdi-target",
                relatedToken: reactorToken,
                item,
                confirmText: "Fire"
            });

            if (fire)
                await item.beginWeaponAttackFlow();
        }
    }]
};

function _damageEntryFor(triggerData, target)
{
    return (triggerData.flowState?.data?.targets ?? []).find(candidate => candidate?.target?.id === target?.id) ?? null;
}

api.registerDefaultItemAutomations({
    "Maneuver": {
        category: "LaSossis Personal Stuff/Desert of Kharak/NPC/DoK",
        itemType: "npc_feature",
        reactions: [{
            triggers: ["onDamage"],
            triggerSelf: false,
            triggerOther: true,
            outOfCombat: false,
            actionType: "Free Action",
            frequency: "1/Round",
            checkUsage: true,
            autoActivate: true,
            awaitActivationCompletion: true,
            ...api.presets.codeInstead(),
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName)
            {
                if (triggerData.target?.id !== reactorToken.id)
                    return false;
                if (triggerData.isHit)
                    return false;

                const tags = triggerData.weapon?.system?.tags || [];
                return tags.some(tag => tag.lid === 'tg_reliable');
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const ask = await triggerData.askToActivate({
                    title: "MANEUVER",
                    description: `Ignore the Reliable damage from <b>${triggerData.weapon?.name ?? 'this attack'}</b>?`,
                    yesText: "Ignore",
                    noText: "Take it"
                });

                if (!ask.confirmed)
                    return;

                for (const damage of _damageEntryFor(triggerData, reactorToken)?.damage ?? [])
                {
                    if (damage.amount !== undefined)
                        damage.amount = 0;
                    if (damage.val !== undefined)
                        damage.val = 0;
                }
            }
        }],
    },
    "fast_vehicle": {
        category: "LaSossis Personal Stuff/Desert of Kharak/NPC/DoK",
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.selfTrigger(["onCheck"]),
            evaluate: function (triggerType, triggerData)
            {
                return triggerData.success === true && (triggerData.flowState?.la_extraData?.rollTypes ?? []).includes('save');
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                await api.addGlobalBonus(reactorToken.actor, {
                    id: `fast-vehicle-save-${reactorToken.id}`,
                    name: "Fast Vehicle",
                    type: 'immunity',
                    subtype: 'damage',
                    damageTypes: ['all'],
                    condition: (state, actor, data, context) =>
                    {
                        const entry = (data?.targets ?? []).find(target => target?.target?.id === context?.ownerTokenId);
                        return !(entry?.hit || entry?.crit);
                    },
                    context: { ownerTokenId: reactorToken.id }
                }, {
                    duration: 'anyTurnEnd',
                    origin: reactorToken,
                    consumption: { trigger: 'onDamage', originId: reactorToken.id, role: 'target' }
                });
            }
        }, {
            ...api.presets.selfTrigger(["onActivation"]),
            actionType: "Free Action",
            frequency: "Unlimited",
            evaluate: function (triggerType, triggerData, reactorToken, item, activationName)
            {
                return triggerData.actionName === "Boost";
            },
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                if (api.findEffectsOnToken(reactorToken, "cover_soft", { extraFlags: { fastVehicleSource: reactorToken.id } }).length)
                    return;
                await api.applyEffectsToTokens({
                    tokens: [reactorToken],
                    effectNames: ["cover_soft"],
                    note: "Fast Vehicle Boost",
                    duration: { label: 'start', turns: 1, rounds: 0 }
                }, { fastVehicleSource: reactorToken.id });
            }
        }],
    },
    "moving_building": {
        category: "LaSossis Personal Stuff/Desert of Kharak/NPC/DoK",
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                await api.ensureLinkedEffect({
                    items: [item],
                    effectNames: ['bulwark'],
                    note: "Moving Building",
                    duration: { label: 'permanent' }
                });
            }
        }]
    },
    "baserunner_defense_system": { ...baserunnerDefenseAutomation, category: "LaSossis Personal Stuff/Desert of Kharak/NPC/DoK" },
});
