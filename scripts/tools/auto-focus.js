import { _flowSourceToken } from '../fx/actionFX.js';
import { getModuleSetting } from './settings-utils.js';
import { getLAFlags } from './flag-utils.js';

const SOCKET_CHANNEL = 'module.lancer-automations';
const DEFAULT_PAN_DURATION_MS = 1000;
const ACTIVATION_DEBOUNCE_MS = 300;

const SETTING_BY_KIND = {
    cards: 'autoFocusCards',
    attack: 'autoFocusAttack',
    damage: 'autoFocusDamage',
    check: 'autoFocusCheck',
    activation: 'autoFocusActivation'
};

const lastActivationFocus = new Map();

function isFocusEnabled(focusKind)
{
    const settingKey = SETTING_BY_KIND[focusKind];
    if (!settingKey || getModuleSetting('autoFocusEnabled') !== true)
        return false;
    return getModuleSetting(settingKey) === true;
}

function panDurationMs()
{
    try
    {
        const duration = Number(getModuleSetting('autoFocusDuration'));
        return Number.isFinite(duration) && duration > 0 ? duration : DEFAULT_PAN_DURATION_MS;
    }
    catch
    {
        return DEFAULT_PAN_DURATION_MS;
    }
}

// Pilot rolls have no token, _flowSourceToken falls back to the mech.
function flowActorToken(state)
{
    return _flowSourceToken({ state });
}

function entryTokens(entries)
{
    return (entries ?? []).map(entry => entry?.target?.object ?? entry?.target).filter(Boolean);
}

function fitCardView(placeables, avoidRect)
{
    const left = document.getElementById('scene-controls')?.getBoundingClientRect().right ?? 0;
    const right = avoidRect?.left > left ? avoidRect.left : window.innerWidth;
    const width = right - left;
    const height = window.innerHeight;
    const margin = canvas.grid.size * 1.5;
    const xs = placeables.map(placeable => placeable.center.x);
    const ys = placeables.map(placeable => placeable.center.y);
    const spanX = Math.max(...xs) - Math.min(...xs) + margin * 2;
    const spanY = Math.max(...ys) - Math.min(...ys) + margin * 2;
    const scale = Math.min(canvas.stage.scale.x, width / spanX, height / spanY);
    const midX = (Math.max(...xs) + Math.min(...xs)) / 2;
    const midY = (Math.max(...ys) + Math.min(...ys)) / 2;
    return { x: midX + (window.innerWidth / 2 - (left + width / 2)) / scale, y: midY, scale };
}

// Pan only, never control.
export function focusTokens(focusKind, tokens, { avoidRect = null } = {})
{
    if (!isFocusEnabled(focusKind) || !canvas?.ready)
        return;

    const placeables = [];
    const seenOnly = focusKind === 'cards' && !game.user.isGM;

    for (const token of tokens ?? [])
    {
        const placeable = token?.id ? canvas.tokens.get(token.id) : null;
        if (placeable && !placeables.includes(placeable) && (!seenOnly || placeable.visible))
            placeables.push(placeable);
    }

    if (placeables.length === 0)
        return;

    if (focusKind === 'cards' && placeables.length > 1)
    {
        canvas.animatePan({ ...fitCardView(placeables, avoidRect), duration: panDurationMs() });
        return;
    }

    const centerX = placeables.reduce((sum, placeable) => sum + placeable.center.x, 0) / placeables.length;
    const centerY = placeables.reduce((sum, placeable) => sum + placeable.center.y, 0) / placeables.length;
    canvas.animatePan({ x: centerX, y: centerY, duration: panDurationMs() });
}

export function focusTokenIds(focusKind, tokenIds)
{
    focusTokens(focusKind, (tokenIds ?? []).map(tokenId => canvas.tokens?.get(tokenId)));
}

// Everyone follows rolls and action FX, except the roller when they control the acting token.
export function broadcastFocus(focusKind, tokens)
{
    if (!canvas.scene)
        return;
    if (!canvas.tokens.get(tokens?.[0]?.id)?.controlled)
        focusTokens(focusKind, tokens);

    const tokenIds = [...new Set((tokens ?? []).map(token => token?.id).filter(Boolean))];
    if (tokenIds.length === 0)
        return;
    game.socket.emit(SOCKET_CHANNEL, {
        action: 'autoFocus',
        payload: { kind: focusKind, sceneId: canvas.scene.id, tokenIds }
    });
}

export function handleRemoteFocus({ kind, sceneId, tokenIds } = {})
{
    if (!kind || sceneId !== canvas.scene?.id)
        return;
    focusTokenIds(kind, tokenIds);
}

// Everything not listed counts as an item activation.
const FOCUS_CATEGORY_BY_FX = {
    attack: 'attack',
    damage: 'damage',
    hase: 'hase',
    skill: 'skill',
    profile: 'profile',
    mod: 'mod',
    quickTech: 'tech',
    fullTech: 'tech',
    invade: 'tech',
};

function isActionFocusEnabled(actionKey)
{
    if (!actionKey)
        return true;

    try
    {
        return getModuleSetting(`autoFocusAction.${FOCUS_CATEGORY_BY_FX[actionKey] ?? 'activation'}`) !== false;
    }
    catch
    {
        return true;
    }
}

// One pan per FX burst.
function focusActivationToken(token, actionKey = null)
{
    if (!token?.id || !isActionFocusEnabled(actionKey))
        return;

    const now = Date.now();
    if ((lastActivationFocus.get(token.id) ?? 0) > now - ACTIVATION_DEBOUNCE_MS)
        return;
    lastActivationFocus.set(token.id, now);
    broadcastFocus('activation', [token]);
}

const FOCUS_BY_PRINT_STEP = {
    printAttackCard: state => ({ focusKind: 'attack', tokens: [flowActorToken(state), ...entryTokens(state.data?.acc_diff?.targets)] }),
    printTechAttackCard: state => ({ focusKind: 'attack', tokens: [flowActorToken(state), ...entryTokens(state.data?.acc_diff?.targets)] }),
    printDamageCard: state => ({ focusKind: 'damage', tokens: [flowActorToken(state), ...entryTokens(state.data?.targets)] }),
    printStatRollCard: state => ({ focusKind: 'check', tokens: [flowActorToken(state), canvas.tokens.get(state.la_extraData?.targetTokenId)] })
};

// Print steps are roller-only, the message flag carries the focus to the clients that see the card.
export function registerCardFocusFlags()
{
    for (const [stepName, resolveFocus] of Object.entries(FOCUS_BY_PRINT_STEP))
    {
        const originalStep = game.lancer.flowSteps.get(stepName);
        if (!originalStep)
            continue;
        game.lancer.flowSteps.set(stepName, async function (state, options)
        {
            const { focusKind, tokens } = resolveFocus(state);
            const tokenIds = [...new Set(tokens.map(token => token?.id).filter(Boolean))];
            const actorId = state.actor?.id ?? null;

            const hookId = tokenIds.length > 0
                ? Hooks.on('preCreateChatMessage', (message) =>
                {
                    if (actorId && message.speaker?.actor !== actorId)
                        return;
                    message.updateSource({ 'flags.lancer-automations.focus': { kind: focusKind, tokenIds } });
                    Hooks.off('preCreateChatMessage', hookId);
                })
                : null;

            try
            {
                return await originalStep(state, options);
            }
            finally
            {
                if (hookId)
                    Hooks.off('preCreateChatMessage', hookId);
            }
        });
    }
}

export function initAutoFocus()
{
    // The roller focused at the roll itself, everyone else follows the card they can see.
    Hooks.on('createChatMessage', chatMessage =>
    {
        const focus = getLAFlags(chatMessage)?.focus;
        if (!focus?.kind || !Array.isArray(focus.tokenIds))
            return;
        if (chatMessage.author?.id === game.user.id || !chatMessage.visible)
            return;
        focusTokenIds(focus.kind, focus.tokenIds);
    });
    Hooks.on('lancer-automations.actionFx', focusActivationToken);
}
