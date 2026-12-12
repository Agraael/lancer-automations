import { api } from '../../../../api.js';

const INVISIBLE_AURA = {
    lineType:           0,
    fillType:           0,
    ownerVisibility:    { default: false, hovered: false, controlled: false, dragging: false, targeted: false, turn: false },
    nonOwnerVisibility: { default: false, hovered: false, controlled: false, dragging: false, targeted: false, turn: false }
};

const ROTARY_LAUNCHER_LID = "npc-rebake_npcf_rotary_grenade_launcher_bastion";

const ASSISTED_RELOAD_ACTION = "Assisted Reload";

function _assistedReloadGrant(triggerData, reactorToken, api)
{
    const action = triggerData.actionData?.action;
    if (action?._grant)
        return { action, ...(api.resolveGrant(action) ?? {}) };
    return api.findGrantedAction(reactorToken, ASSISTED_RELOAD_ACTION);
}

function assistedReloadCondition(allyActor, action)
{
    const la = game.modules.get('lancer-automations')?.api;
    const grant = la?.resolveGrant(action);
    const weapon = grant?.item;

    if (!weapon || weapon.system?.destroyed)
        return 'hidden';

    const allyToken = allyActor?.getActiveTokens?.()?.[0];
    if (!allyToken || la.getTokenDistance(allyToken, grant.token) > 1)
        return 'hidden';
    return weapon.system?.loaded === false ? 'visible' : 'disabled';
}

function buildAssistedReloadAuraCallback()
{
    return async (token, parent, aura, options) =>
    {
        if (options.isPreview)
            return;

        const la = api;
        if (!la || !token?.actor || !parent?.actor || token.id === parent.id)
            return;
        if (!la.isFriendly(parent, token))
            return;

        const weapon = la.findItemByLid(parent.actor, la.helpers.rotary.launcherLid);
        if (!weapon)
            return;

        if (options.hasEntered)
        {
            await la.addExtraActions(token.actor, {
                name: la.helpers.rotary.actionName,
                activation: "Quick",
                icon: "modules/lancer-automations/icons/reload.svg",
                detail: `Reload <b>${parent.name}</b>'s ${weapon.name}.`,
                condition: la.helpers.rotary.assistedReloadCondition
            }, {
                grant: {
                    tokenId: parent.id,
                    actorUuid: parent.actor.uuid,
                    itemId: weapon.id,
                    label: weapon.name
                }
            });
        }
        else
        {
            await la.removeExtraActions(token.actor,
                entry => entry.name === la.helpers.rotary.actionName && entry._grant?.tokenId === parent.id);
        }
    };
}

/** @type {AutomationGroup} */
const rotaryGrenadeLauncherAutomation = {
    itemType: "npc_feature",
    reactions: [{
        ...api.presets.setup(),
        onInit: async function (token, item, api)
        {
            await api.ensureAura(token, {
                name: ASSISTED_RELOAD_ACTION,
                radius: 1,
                elevationAware: true,
                ...INVISIBLE_AURA,
                macros: [{ function: buildAssistedReloadAuraCallback() }]
            });
        }
    }]
};

/** @type {AutomationGroup} */
const assistedReloadGeneralAutomation = {
    reactions: [{
        name: ASSISTED_RELOAD_ACTION,
        ...api.presets.ownActivation(),
        actionType: "Quick Action",
        awaitActivationCompletion: true,
        evaluate: function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            return _assistedReloadGrant(triggerData, reactorToken, api)?.item?.system?.loaded === false;
        },
        activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
        {
            const granted = _assistedReloadGrant(triggerData, reactorToken, api);
            const weapon = granted?.item;

            if (!weapon)
                return;

            await api.rechargeItemResource(weapon, 'loading');

            ui.notifications.info(game.i18n.format('LA.notify.reloadedAllyWeapon', { name: reactorToken.name, target: granted.token.name, weapon: weapon.name }));
        }
    }]
};

api.registerUserHelper('rotary.launcherLid', ROTARY_LAUNCHER_LID);

api.registerUserHelper('rotary.actionName', ASSISTED_RELOAD_ACTION);

api.registerUserHelper('rotary.assistedReloadCondition', assistedReloadCondition);

export const items = {
    "npc-rebake_npcf_rotary_grenade_launcher_bastion": rotaryGrenadeLauncherAutomation,
};

export const generals = {
    "Assisted Reload": assistedReloadGeneralAutomation,
};
