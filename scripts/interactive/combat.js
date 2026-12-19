/* global canvas, PIXI, game, ui, $ */

import { startChoiceCard, startVoteCard } from "./network.js";
import { getModuleSetting } from "../tools/settings-utils.js";
import { localize, localizeFormat } from "../tools/string-utils.js";
import { cancelButton } from "../tools/dialog-utils.js";
import { MODULE_ID } from "../tools/constants.js";
import { isWhiteSvgIcon } from "./cards.js";
import { startPickCard, profileChips, pickRowsText } from "./pick-card.js";
import { toggleDetailPopup } from "../tah/hud-popups.js";
import { weaponPopupOptions } from "../tah/weapon-popup.js";
import { weaponTypeIcon } from "../tah/item-helpers.js";
import { mountLabel } from "../utils/lancer-token.js";
import { resolveDeployable, getItemDeployables, getItemActions, pickItem } from "./deployables.js";
import { laPositionPopup, laRenderTags, laRenderTextSection, laRenderActions, laRenderDeployables, laDetailPopup } from "./detail-renderers.js";
import { getWeaponProfiles_WithBonus, getActorActionItems, isItemUsable } from "../tools/misc-tools.js";
import { plannedBonus, orderMount, bonusGoesToFirst } from "../tools/fire-chain.js";
import { clearTokenMovementHistory, revertLastMovement, getRecordedWaypoints } from "../movement/history.js";
import { LADialog } from "../tools/la-dialog.js";
import { renderLATemplateSync } from "../tools/template-utils.js";

/**
 * Opens a dialog to select and throw a weapon.
 * @param {Actor} [actor] - The actor throwing the weapon. Defaults to the character of the first controlled token.
 * @returns {Promise<void>}
 */
export async function openThrowMenu(actor)
{
    const controlled = canvas.tokens.controlled;
    const activeActor = actor || controlled[0]?.actor;

    if (!activeActor)
    {
        ui.notifications.warn(localize('LA.notify.noActorFoundSelectATokenOr'));
        return;
    }

    const token = activeActor.getActiveTokens()?.[0] || controlled[0];

    const throwWeapons = activeActor.items.filter(item =>
    {
        if (item.type === 'mech_weapon')
        {
            const profiles = item.system?.profiles ?? [];
            const activeProfileIndex = item.system?.selected_profile_index ?? 0;
            const activeProfile = profiles[activeProfileIndex];

            if (!activeProfile)
                return false;

            const tags = activeProfile.tags ?? [];
            return tags.some(tag => tag.id === 'tg_thrown' || tag.lid === 'tg_thrown' || (typeof tag === 'string' && tag.toLowerCase().includes('throw')));
        }
        else if (item.type === 'npc_feature' && item.system?.type === 'Weapon')
        {
            const tags = item.system?.tags ?? [];
            return tags.some(tag => tag.id === 'tg_thrown' || tag.lid === 'tg_thrown' || (typeof tag === 'string' && tag.toLowerCase().includes('throw')));
        }

        return false;
    });

    if (throwWeapons.length === 0)
    {
        ui.notifications.warn(localizeFormat('LA.notify.noThrowableWeapons', { name: activeActor.name }));
        return;
    }

    const available = throwWeapons.filter(weapon =>
    {
        const uses = weapon.system?.uses;
        const hasUses = uses && typeof uses.max === 'number' && uses.max > 0;
        const noUsesLeft = hasUses && uses.value <= 0;
        const isDestroyed = weapon.system?.destroyed ?? false;
        const isLoaded = weapon.type === 'mech_weapon' ? (weapon.system?.loaded ?? true) : true;
        return !noUsesLeft && !isDestroyed && isLoaded && !weapon.system?.disabled;
    });

    if (available.length === 0)
    {
        ui.notifications.warn(localizeFormat('LA.notify.throwableUnavailable', { name: activeActor.name }));
        return;
    }

    const weapon = await pickItem(available, {
        title: localize('LA.dialogTitle.throwWeapon'),
        description: localize('LA.choiceCard.selectAThrowableWeaponToAttack'),
        icon: "cci cci-weapon-range",
        relatedToken: token,
        formatText: (weapon) =>
        {
            const profile = getWeaponProfiles_WithBonus(weapon, activeActor)?.[weapon.system?.selected_profile_index ?? 0];
            const tags = profile?.all_tags ?? profile?.tags ?? weapon.system?.tags ?? [];
            const thrown = tags.find(tag => tag.lid === 'tg_thrown' || tag.id === 'tg_thrown');
            const throwRange = thrown?.val || thrown?.num_val || '?';
            const dmg = (profile?.damage ?? []).map(dmgPart => `${dmgPart.val} ${dmgPart.type}`).join(' + ');
            const parts = [];

            if (dmg)
                parts.push(dmg);
            parts.push(`Throw ${throwRange}`);
            return `${weapon.name} (${parts.join(', ')})`;
        }
    });

    if (!weapon)
        return;

    const api = game.modules.get(MODULE_ID)?.api;

    if (api?.beginWeaponThrowFlow)
        await api.beginWeaponThrowFlow(weapon);
    else if (/** @type {any} */ (weapon).beginWeaponAttackFlow)
    {
        await /** @type {any} */ (weapon).beginWeaponAttackFlow(true);
        if (api?.deployWeaponToken)
            await api.deployWeaponToken(weapon, activeActor, token);
    }
}

/**
 * Revert a token's movement to the previous position in history or a specific destination.
 * @param {Token} token - The token to revert
 * @param {Object} [destination=null] - Optional explicit destination override.
 * @returns {Promise<boolean>} - True if history is clean (0 or 1 point remain), false otherwise.
 */
export async function revertMovement(token, destination = null)
{
    if (!token)
        return true;

    const getDist = (p1, p2) =>
    {
        const rawDist = canvas.grid.measurePath([p1, p2], {}).distance;
        return Math.round(rawDist / canvas.scene.grid.distance);
    };

    if (!token.document.isOwner)
    {
        ui.notifications.warn(localizeFormat('LA.notify.cannotRevertNotOwner', { name: token.name }));
        return false;
    }

    const sourceHistory = token.document._source?._movementHistory ?? [];
    const recorded = getRecordedWaypoints(token);
    const _laDebug = !!getModuleSetting('debugMovement');

    if (_laDebug)
    {
        console.log('lancer-automations | revertMovement', {
            tokenId: token.id,
            recordedLen: recorded.length,
            sourceLen: sourceHistory.length,
            hasDestination: !!destination
        });
    }

    if (sourceHistory.length > 0)
    {
        const currentPos = { x: token.document.x, y: token.document.y };
        const movementId = sourceHistory.at(-1)?.movementId ?? null;
        const isClean = await revertLastMovement(token);
        const newPos = { x: token.document.x, y: token.document.y };
        const dist = getDist(currentPos, newPos);
        await /** @type {any} */ (game.modules.get(MODULE_ID))?.api?.undoMoveData(token.id, dist, movementId);
        return isClean;
    }

    if (destination)
    {
        const currentPos = { x: token.document.x, y: token.document.y };
        const dist = getDist(currentPos, destination);
        await token.document.update(destination, /** @type {any} */ ({ isUndo: true }));
        game.modules.get(MODULE_ID)?.api?.undoMoveData(token.id, dist);
        return true;
    }

    ui.notifications.info(localizeFormat('LA.notify.noMovementHistory', { name: token.name }));
    return true;
}

/**
 * Clear movement history for tokens.
 * @param {Token|Token[]} tokens - Token or list of tokens to clear
 * @param {boolean} [revert=false] - Whether to also revert movement visually
 * @returns {Promise<void>}
 */
export async function clearMovementHistory(tokens, revert = false)
{
    const tokenList = Array.isArray(tokens) ? tokens : [tokens];
    if (tokenList.length === 0)
        return;

    const lancerAutomations = game.modules.get(MODULE_ID);

    for (const token of tokenList)
    {
        if (revert)
        {
            while (true)
            {
                const before = token.document._source?._movementHistory?.length ?? 0;
                const isClean = await revertMovement(token);
                const after = token.document._source?._movementHistory?.length ?? 0;

                if (isClean || after >= before)
                    break;
                await new Promise(resolve => setTimeout(resolve, 250));
            }
        }

        await clearTokenMovementHistory(token);
        lancerAutomations?.api?.clearMoveData?.(token.document.id);
        Hooks.callAll('lancer-automations.movementHistoryCleared', token);
    }

    const tokenNames = tokenList.map(token => token.name).join(", ");
    ui.notifications.info(localizeFormat('LA.notify.movementHistoryCleared', { names: tokenNames }));
}

export async function resetMovementCap(token)
{
    const api = game.modules.get(MODULE_ID)?.api;
    api.initMovementCap(token.document.id);
}

/**
 * Opens a dialog menu to configure and send a custom choice card to one or more active users.
 * On response, a chat message from the requester is posted showing the selection.
 * @returns {Promise<void>}
 */
const CHOICE_MODES = [['vote', 'Vote'], ['vote-hidden', 'Hidden Vote'], ['or', 'Pick One (OR)'], ['and', 'Pick All (AND)']];

export async function openChoiceMenu()
{
    const activeUsers = game.users.filter(user => user.active);

    if (activeUsers.length === 0)
    {
        ui.notifications.warn(localize('LA.notify.noActiveUsersFound'));
        return;
    }

    let choicesInfo = [
        { text: "Confirm" },
        { text: "Decline" }
    ];

    let selectedUserIds = [];
    let title = "CHOICE";
    let description = "Please select an option:";
    let mode = "vote";
    let hidden = false;

    function refresh(html)
    {
        html.find('.la-choice-users-grid').html(renderLATemplateSync('combat/choice-menu-users.html', {
            users: activeUsers.map(user => ({ id: user.id, name: user.name, avatar: user.avatar || 'icons/svg/user.svg', isGM: user.isGM, selected: selectedUserIds.includes(user.id) })),
        }));

        html.find('.la-choice-mode-container').html(renderLATemplateSync('combat/choice-menu-mode.html', {
            modes: CHOICE_MODES.map(([value, label]) => ({ value, label, selected: mode === value })),
        }));

        html.find('.la-choices-container').html(renderLATemplateSync('combat/choice-menu-options.html', {
            options: choicesInfo.map((choice, idx) => ({ number: idx + 1, text: choice.text || '' })),
            placeholder: localize('LA.choiceCard.optionText'),
        }));

        html.find('.la-choice-user-card').off('click').on('click', function ()
        {
            const id = $(this).data('user-id');
            if (selectedUserIds.includes(id))
                selectedUserIds = selectedUserIds.filter(uid => uid !== id);
            else
                selectedUserIds.push(id);
            refresh(html);
        });

        html.find('.la-choice-remove').off('click').on('click', function ()
        {
            const idx = Number.parseInt($(this).closest('.la-choice-row').data('idx'));

            if (!Number.isNaN(idx))
            {
                choicesInfo.splice(idx, 1);
                refresh(html);
            }
        });

        html.find('.la-choice-text').off('input').on('input', function ()
        {
            const idx = Number.parseInt($(this).closest('.la-choice-row').data('idx'));
            if (!Number.isNaN(idx))
                choicesInfo[idx].text = $(this).val();
        });

        html.find('.la-choice-mode').off('change').on('change', function ()
        {
            mode = $(this).val();
            hidden = mode === "vote-hidden";
        });

        if (typeof this?.setPosition === "function")
            this.setPosition({ height: "auto" });
    }

    const htmlContent = renderLATemplateSync('combat/choice-menu.html', { title, description, count: activeUsers.length });

    const dialogObj = new LADialog({
        title: localize('LA.dialogTitle.choiceConfiguration'),
        content: htmlContent,
        buttons: {
            send: {
                icon: '<i class="fas fa-paper-plane"></i>',
                label: localize("LA.common.send"),
                callback: async (html) =>
                {
                    const finalTitle = String(html.find('.la-choice-title').val() || "Choice");
                    const finalDesc = String(html.find('.la-choice-description').val() || "");

                    if (selectedUserIds.length === 0)
                    {
                        ui.notifications.warn(localize('LA.notify.noRecipientsSelected'));
                        return;
                    }

                    if (choicesInfo.length === 0)
                    {
                        ui.notifications.warn(localize('LA.notify.noOptionsProvided'));
                        return;
                    }

                    if (mode === "vote" || mode === "vote-hidden")
                    {
                        // Vote mode: one winner callback posted as chat when creator confirms
                        const voteChoices = choicesInfo.map((choice, idx) => ({
                            text: `${idx + 1}. ${choice.text}`,
                            data: { text: choice.text, number: idx + 1 },
                            callback: async (data) =>
                            {
                                await ChatMessage.create({
                                    content: renderLATemplateSync('chat/choice-result.html', { title: `${finalTitle}: Vote Result`, subtitle: 'The vote has concluded. Winner:', number: data.number, text: data.text }),
                                    speaker: ChatMessage.getSpeaker({ alias: game.user.name })
                                });
                            }
                        }));

                        startVoteCard({
                            choices: voteChoices,
                            title: finalTitle,
                            description: finalDesc,
                            userIdControl: selectedUserIds,
                            hidden
                        });
                    }
                    else
                    {
                        const mappedChoices = choicesInfo.map((choice, idx) => ({
                            text: `${idx + 1}. ${choice.text}`,
                            data: { text: choice.text, number: idx + 1 },
                            callback: async (data) =>
                            {
                                const name = data.responderName || "A user";
                                await ChatMessage.create({
                                    content: renderLATemplateSync('chat/choice-result.html', { title: finalTitle, subtitle: `<b>${name}</b> selected:`, number: data.number, text: data.text }),
                                    speaker: ChatMessage.getSpeaker({ alias: game.user.name })
                                });
                            }
                        }));

                        startChoiceCard(/** @type {any} */ ({
                            choices: mappedChoices,
                            title: finalTitle,
                            description: finalDesc,
                            userIdControl: selectedUserIds,
                            mode: mode,
                            forceSocket: true
                        }));
                    }

                    ui.notifications.info(localizeFormat('LA.notify.sentCardToUsers', { count: selectedUserIds.length }));
                }
            },
            cancel: cancelButton()
        },
        default: "send",
        render: (html) =>
        {
            refresh.call(dialogObj, html);
            html.find('.la-choice-add').on('click', () =>
            {
                choicesInfo.push({ text: "Option " + (choicesInfo.length + 1) });
                refresh.call(dialogObj, html);
            });
        }
    }, { width: 400, height: "auto", classes: ['lancer-dialog-base', 'lancer-no-title'] });

    dialogObj.render(true);
}

const choiceLabelHtml = (entry, info = {}) => renderLATemplateSync('combat/choice-label.html', {
    name: entry.name,
    destroyed: entry.destroyed,
    disabled: entry.disabled,
    disabledOnly: !entry.destroyed && entry.disabled,
    ...info,
});

/**
 * Builds and renders the standard multi-select choice dialog.
 * Used by choseMount, choseSystem, choseTrait.
 * @param {Array<{id:number,item:any,img:string,labelHtml:string,sublabel:string,selectable:boolean,destroyed:boolean}>} choices
 * @param {{title:string,titleHtml:string,subtitle:string,hint:string,numberToChoose:number,selectionValidator:Function|null,onContextMenu:Function|null,resolve:Function}} opts
 */
export function _buildChoiceDialog(choices, { title, titleHtml, subtitle, hint, numberToChoose, selectionValidator, onContextMenu, resolve })
{
    const content = renderLATemplateSync('combat/choice-dialog.html', {
        titleHtml,
        subtitle,
        hint,
        choices: choices.map(choice =>
        {
            // SVGs are monochrome and get colour-filtered; raster art is left untouched
            const svg = typeof choice.img === 'string' && choice.img.endsWith('.svg');
            return { ...choice, svg, white: svg && isWhiteSvgIcon(choice.img) };
        }),
    });

    let selectedIndices = new Set();

    const dialog = new LADialog({
        title,
        content,
        buttons: {
            confirm: {
                icon: '<i class="fas fa-check"></i>',
                label: localize("LA.common.confirm"),
                callback: () => resolve(Array.from(selectedIndices).map(idx => choices[idx].item))
            },
            cancel: cancelButton(() => resolve(null))
        },
        default: "confirm",
        close: () => resolve(null),
        render: (html) =>
        {
            const listItems = html.find('.la-choice-item');
            const confirmBtn = html.parent().find('button.confirm');
            const validationMsg = html.find('.la-selection-validation-msg');

            const updateValidation = () =>
            {
                if (selectionValidator)
                {
                    const selectedItems = Array.from(selectedIndices).map(i => choices[i].item);
                    const result = selectionValidator(selectedItems);
                    confirmBtn.prop('disabled', !result.valid);
                    validationMsg.text(result.message || '');
                    validationMsg.removeClass('la-valid-success la-valid-error la-valid-warning');
                    if (result.level === 'success')
                        validationMsg.addClass('la-valid-success');
                    else if (result.level === 'error')
                        validationMsg.addClass('la-valid-error');
                    else
                        validationMsg.addClass('la-valid-warning');
                }
                else
                {
                    confirmBtn.prop('disabled', selectedIndices.size === 0);
                    validationMsg.text('');
                }
            };

            updateValidation();

            if (onContextMenu)
            {
                listItems.on('contextmenu', function(e)
                {
                    e.preventDefault();
                    onContextMenu(choices[Number.parseInt($(this).data('idx'))], html);
                });
            }

            listItems.filter(':not(.unselectable)').click(function()
            {
                const idx = Number.parseInt($(this).data('idx'));

                if (selectedIndices.has(idx))
                {
                    selectedIndices.delete(idx);
                    $(this).removeClass('la-pickdlg-selected');
                }
                else
                {
                    if (numberToChoose === 1)
                    {
                        selectedIndices.clear();
                        listItems.removeClass('la-pickdlg-selected');
                    }

                    if (selectedIndices.size < numberToChoose)
                    {
                        selectedIndices.add(idx);
                        $(this).addClass('la-pickdlg-selected');
                    }
                }

                updateValidation();
            });
        }
    }, {
        classes: ['lancer-dialog-base', 'lancer-no-title'],
        width: 480,
        top: 450,
        left: 150
    });

    dialog.render(true);
}

const mountPickTags = weapon => [
    ...(weapon.destroyed ? [{ text: localize('LA.altStruct.badgeDestroyed'), tone: 'bad' }] : []),
    ...(weapon.disabled ? [{ text: 'DISABLED', tone: 'warn' }] : []),
    ...(weapon.mod ? [{ text: `MOD: ${weapon.mod}`, short: 'MOD' }] : []),
    ...(weapon.loadStatus ? [{ text: weapon.loadStatus }] : []),
    ...(weapon.chargeStatus ? [{ text: weapon.chargeStatus }] : []),
    ...(weapon.usesText ? [{ text: weapon.usesText }] : []),
];

const MOUNT_DETAIL_HINT = 'Right-click a row for weapon details';

function showWeaponDetail(actor, row, card, anchor)
{
    if (!row.weapon)
        return;
    toggleDetailPopup({ ...weaponPopupOptions(row.weapon, row.modItem ?? null, actor), row: null, showPopupAt: popup => laPositionPopup(popup, card.element, anchor) });
}

function mountRowLock(choices, chosenIds, selectionValidator, choice)
{
    if (!selectionValidator || chosenIds.includes(choice.id))
        return '';

    const chosen = chosenIds.map(id => choices[id].item);
    const verdict = selectionValidator([...chosen, choice.item]);

    if (verdict.level === 'error')
        return verdict.message;

    const canFinish = verdict.valid || choices.some(other => other !== choice && other.selectable && selectionValidator([...chosen, choice.item, other.item]).valid);
    return canFinish ? '' : localize('LA.choiceCard.barrageNeedsSecond');
}

/**
 * Prompts the user to choose one or more weapon mounts (Mechs) or weapons (NPCs/Pilots).
 * @param {Actor|Token} actorOrToken
 * @param {number} numberToChoose - Maximum number of items to choose
 * @param {Function} [filterPredicate] - Optional predicate to filter weapons
 * @param {string[]} [allowedMountTypes] - Optional list of allowed mount types (Mech only)
 * @param {string} [title] - Optional custom title
 * @param {Function} [selectionValidator] - Optional (selectedItems) => { valid, message, level }
 * @param {Function} [filterReason] - Optional (weapon) => why the filter refused it
 * @returns {Promise<any[]|null>} Resolves to an array of selected mounts/items, or null if cancelled.
 */
export async function choseMount(actorOrToken, numberToChoose = 1, filterPredicate = null, allowedMountTypes = null, title = null, selectionValidator = null, filterReason = null)
{
    const actor = /** @type {Actor} */ ((/** @type {Token} */ (actorOrToken))?.actor || actorOrToken);
    if (!actor)
        return null;

    const isMech = actor.type === 'mech' && actor.system.loadout?.weapon_mounts;
    const choices = mountPickChoices(actor, filterPredicate, allowedMountTypes, filterReason);

    if (choices.length === 0)
    {
        ui.notifications.warn(localizeFormat('LA.notify.noMountsOrWeapons', { kind: isMech ? 'mounts' : 'weapons' }));
        return [];
    }

    return new Promise((resolve) =>
    {
        const selected = new Set();
        const selectedItems = () => [...selected].map(id => choices[id].item);
        const rowLock = choice => mountRowLock(choices, [...selected], selectionValidator, choice);

        resolve(startPickCard({
            title: title || `CHOOSE ${isMech ? 'MOUNT' : 'WEAPON'}`,
            origin: actor.name,
            description: selectionValidator
                ? selectionValidator([]).message
                : localizeFormat('LA.choiceCard.selectUpToKind', { count: numberToChoose, kind: isMech ? 'mount(s)' : 'weapon(s)' }),
            hint: MOUNT_DETAIL_HINT,
            fitRows: true,
            confirmText: !selectionValidator && numberToChoose > 1 ? localize('LA.common.confirm') : '',
            getRows: () => choices.flatMap((choice) =>
            {
                const lock = choice.selectable ? rowLock(choice) : '';
                return choice.pickRows.map(row => ({ ...row, choice, off: !choice.selectable || !!lock, picked: selected.has(choice.id), why: lock || row.why }));
            }),
            onPick: ({ choice }, card) =>
            {
                if (choice.warn)
                {
                    ui.notifications.warn(choice.warn);
                    return;
                }

                if (numberToChoose === 1)
                {
                    card.finish([choice.item]);
                    return;
                }

                if (selected.has(choice.id))
                    selected.delete(choice.id);
                else if (selected.size < numberToChoose)
                    selected.add(choice.id);

                const verdict = selectionValidator?.(selectedItems());

                if (verdict?.valid)
                {
                    card.finish(selectedItems());
                    return;
                }

                if (verdict)
                    card.setMessage(verdict.message);

                card.refresh();
            },
            onConfirm: (card) =>
            {
                if (selected.size > 0)
                    card.finish(selectedItems());
            },
            onContext: (row, card, element) => showWeaponDetail(actor, row, card, element),
        }));
    });
}

export function choseFiringOrder(actorOrToken, { count = 1, filterPredicate = null, title = null, selectionValidator = null, filterReason = null, originToken = null, relatedToken = null } = {})
{
    const actor = /** @type {Actor} */ ((/** @type {Token} */ (actorOrToken))?.actor || actorOrToken);
    if (!actor)
        return Promise.resolve(null);

    const isMech = actor.type === 'mech' && actor.system.loadout?.weapon_mounts;
    const choices = mountPickChoices(actor, filterPredicate, null, filterReason);

    if (choices.length === 0)
    {
        ui.notifications.warn(localizeFormat('LA.notify.noMountsOrWeapons', { kind: isMech ? 'mounts' : 'weapons' }));
        return Promise.resolve([]);
    }

    const picked = [];
    const weaponsOf = choice => (choice.item.slots ? choice.item.slots.map(slot => slot.weapon?.value).filter(Boolean) : [choice.item]);
    const groupOf = entry => orderMount(weaponsOf(entry.choice), entry.first);
    const instruction = localize(count > 1 ? 'LA.fireChain.barragePick' : 'LA.fireChain.skirmishPick');
    const verdict = () => selectionValidator?.(picked.map(entry => entry.choice.item)) ?? { valid: picked.length > 0, message: '' };

    const bonusTags = bonus => (bonus ? [] : [{ text: localize('LA.fireChain.noBonus'), tone: 'nobonus', corner: true }]);

    const skirmishMarks = (choice, row) =>
    {
        const weapons = weaponsOf(choice);
        if (weapons.length < 2 || !row.weapon)
            return {};

        if (!bonusGoesToFirst(weapons))
            return { tags: [...(row.tags ?? []), ...bonusTags(plannedBonus(weapons)[weapons.indexOf(row.weapon)])] };

        return {
            tags: [
                ...(row.tags ?? []),
                { text: localize('LA.fireChain.followNoBonus'), tone: 'nobonus', when: 'follow', corner: true },
            ],
        };
    };

    const firingMarks = (choice, row) =>
    {
        if (count === 1)
            return skirmishMarks(choice, row);

        const entry = picked.find(other => other.choice === choice);
        if (!entry)
            return {};

        const group = groupOf(entry);
        const position = group.indexOf(row.weapon);
        const bonus = plannedBonus(group)[position];
        const before = picked.slice(0, picked.indexOf(entry)).reduce((sum, other) => sum + groupOf(other).length, 0);

        return {
            badge: String(before + position + 1),
            tags: [...(row.tags ?? []), ...bonusTags(bonus)],
        };
    };

    const refreshFire = (card) =>
    {
        const check = verdict();
        const shots = picked.reduce((sum, entry) => sum + groupOf(entry).length, 0);
        card.setMessage(check.message ? `${instruction} ${check.message}` : instruction);
        card.setConfirm(shots > 1 ? localizeFormat('LA.fireChain.fireCount', { count: shots }) : localize('LA.fireChain.fire'), check.valid);
        card.refresh();
    };

    return startPickCard({
        title: title || `CHOOSE ${isMech ? 'MOUNT' : 'WEAPON'}`,
        origin: actor.name,
        originToken,
        relatedToken,
        description: instruction,
        hint: MOUNT_DETAIL_HINT,
        fitRows: true,
        confirmText: count > 1 ? localize('LA.fireChain.fire') : '',
        confirmIcon: 'fas fa-crosshairs',
        getRows: () => choices.flatMap((choice) =>
        {
            const lock = choice.selectable ? mountRowLock(choices, picked.map(entry => entry.choice.id), selectionValidator, choice) : '';
            const isPicked = picked.some(entry => entry.choice === choice);
            return choice.pickRows.map(row => ({ ...row, choice, off: !choice.selectable || !!lock, picked: isPicked, why: lock || row.why, ...firingMarks(choice, row) }));
        }),
        onPick: (row, card) =>
        {
            if (row.choice.warn)
            {
                ui.notifications.warn(row.choice.warn);
                return;
            }

            if (count === 1)
            {
                card.finish([orderMount(weaponsOf(row.choice), row.weapon)]);
                return;
            }

            const index = picked.findIndex(entry => entry.choice === row.choice);

            if (index >= 0)
                picked.splice(index, 1);
            else if (picked.length < count)
                picked.push({ choice: row.choice, first: row.weapon });

            refreshFire(card);
        },
        onConfirm: (card) =>
        {
            if (verdict().valid)
                card.finish(picked.map(groupOf));
        },
        onContext: (row, card, element) => showWeaponDetail(actor, row, card, element),
        onReady: count > 1 ? refreshFire : undefined,
    });
}

export async function choseBonusWeapons(actor, mounts, { firstWeapon = null, title = null } = {})
{
    const groups = [];

    for (const { label, weapons } of mounts)
    {
        const usable = weapons.filter(isItemUsable);
        const bonusPick = bonusGoesToFirst(weapons);

        if (usable.length < 2 || weapons.includes(firstWeapon) || !(firstWeapon || bonusPick))
        {
            groups.push(weapons);
            continue;
        }

        const bonus = plannedBonus(weapons);

        const first = await startPickCard({
            title: bonusPick ? localize('LA.fireChain.bonusPickTitle') : title || 'CHOOSE WEAPON',
            origin: label ? `${actor.name} · ${label}` : actor.name,
            description: localize(bonusPick ? 'LA.fireChain.bonusPickHint' : 'LA.fireChain.skirmishPick'),
            fitRows: true,
            getRows: () => usable.map(weapon => ({
                weapon,
                icon: weaponTypeIcon(weapon),
                name: weapon.name,
                sub: [weapon.system?.size, weapon.system?.active_profile?.type ?? weapon.system?.weapon_type].filter(Boolean).join(' '),
                tags: bonusPick || bonus[weapons.indexOf(weapon)] ? [] : [{ text: localize('LA.fireChain.noBonus'), tone: 'nobonus', corner: true }],
            })),
            onPick: (row, card) => card.finish(row.weapon),
        });

        if (!first)
            return null;
        groups.push(orderMount(weapons, first));
    }

    return groups;
}

export function mountPickChoices(actor, filterPredicate = null, allowedMountTypes = null, filterReason = null)
{
    const isMech = actor.type === 'mech' && actor.system.loadout?.weapon_mounts;
    let allItems = [];

    if (isMech)
    {
        allItems = actor.system.loadout.weapon_mounts.map(mount =>
        {
            if (allowedMountTypes && !allowedMountTypes.includes(mount.type))
                return { item: mount, hidden: true };

            const weaponData = mount.slots.map(slot =>
            {
                const weapon = slot.weapon?.value;
                if (!weapon)
                    return null;

                const sys = weapon.system;
                const profiles = sys?.profiles || [];
                const activeProfileIndex = sys?.selected_profile_index ?? 0;
                let profileName = "";

                if (profiles.length > 1 && profiles[activeProfileIndex])
                    profileName = profiles[activeProfileIndex].name;

                const allTags     = [...(sys?.active_profile?.tags ?? []), ...(sys?.all_base_tags ?? [])];
                const hasLoading  = allTags.some(tag => tag.lid === 'tg_loading'  || tag.id === 'tg_loading');
                const hasRecharge = allTags.some(tag => tag.lid === 'tg_recharge' || tag.id === 'tg_recharge');
                const hasLimited  = allTags.some(tag => tag.lid === 'tg_limited'  || tag.id === 'tg_limited');
                const loadStatus   = hasLoading  ? (sys.loaded  === false ? 'UNLOADED'  : 'LOADED')   : '';
                const chargeStatus = hasRecharge ? (sys.charged === false ? 'UNCHARGED' : 'CHARGED')  : '';
                let usesText = '';

                if (hasLimited)
                {
                    const usesValue = sys.uses == null ? 0 : typeof sys.uses === 'number' ? sys.uses : (sys.uses.value ?? 0);
                    const max = sys.uses == null ? 0 : typeof sys.uses === 'number' ? 0 : (sys.uses.max ?? 0);
                    usesText = `${usesValue}/${max}`;
                }

                return {
                    id: weapon.id,
                    name: weapon.name,
                    img: weapon.img,
                    mod: slot.mod?.value?.name || null,
                    modItem: slot.mod?.value || null,
                    destroyed: !!sys.destroyed,
                    disabled: !!sys.disabled,
                    unloaded: loadStatus === 'UNLOADED',
                    loadStatus,
                    chargeStatus,
                    usesText,
                    fitsFilter: !filterPredicate || filterPredicate(weapon),
                    type: sys?.active_profile?.type || sys?.type || "",
                    size: sys?.size?.toLowerCase() === 'superheavy' ? 'Superheavy' : (sys?.size || ""),
                    profileName: profileName,
                    value: weapon
                };
            }).filter(Boolean);

            const hasWeapon = weaponData.length > 0;
            // A mount is destroyed only if ALL weapons are destroyed
            const allDestroyed = hasWeapon && weaponData.every(weapon => weapon.destroyed);
            const allFitFilter = weaponData.every(weapon => weapon.fitsFilter);

            return {
                item: mount,
                weaponData,
                isMount: true,
                allDestroyed,
                selectable: allFitFilter && !allDestroyed && hasWeapon,
                hidden: false
            };
        }).filter(mountEntry => !mountEntry.hidden);
    }
    else
    {
        allItems = actor.items.filter(item =>
        {
            const isWeapon = ['mech_weapon', 'npc_feature', 'pilot_weapon'].includes(item.type);
            if (!isWeapon)
                return false;
            if (item.type === 'npc_feature' && item.system.type !== 'Weapon')
                return false;
            return true;
        }).map(item =>
        {
            const sys = item.system;
            const destroyed = !!sys.destroyed;
            const fitsFilter = !filterPredicate || filterPredicate(item);

            const profiles = sys?.profiles || [];
            const activeProfileIndex = sys?.selected_profile_index ?? 0;
            let profileName = "";

            if (item.type === 'npc_feature')
            {
                const tierOverride = sys?.tier_override ?? 0;
                const actorTier = actor.system?.tier ?? 1;
                profileName = `T${tierOverride > 0 ? tierOverride : actorTier}`;
            }
            else if (profiles.length > 1 && profiles[activeProfileIndex])
                profileName = profiles[activeProfileIndex].name;

            const allTagsNonMech  = [...(sys?.active_profile?.tags ?? []), ...(sys?.tags ?? [])];
            const hasLoading      = allTagsNonMech.some(tag => tag.lid === 'tg_loading');
            const hasRecharge   = allTagsNonMech.some(tag => tag.lid === 'tg_recharge');
            const hasLimited    = allTagsNonMech.some(tag => tag.lid === 'tg_limited');
            const loadStatus    = hasLoading  ? (sys.loaded  === false ? 'UNLOADED'  : 'LOADED')  : '';
            const chargeStatus  = hasRecharge ? (sys.charged === false ? 'UNCHARGED' : 'CHARGED') : '';
            let usesText = '';

            if (hasLimited)
            {
                const usesValue = sys.uses == null ? 0 : typeof sys.uses === 'number' ? sys.uses : (sys.uses.value ?? 0);
                const max = sys.uses == null ? 0 : typeof sys.uses === 'number' ? 0 : (sys.uses.max ?? 0);
                usesText = `${usesValue}/${max}`;
            }

            return {
                item,
                weaponData: [{
                    id: item.id,
                    name: item.name,
                    img: item.img,
                    destroyed,
                    disabled: !!sys.disabled,
                    unloaded: loadStatus === 'UNLOADED',
                    loadStatus,
                    chargeStatus,
                    usesText,
                    fitsFilter,
                    type: sys?.weapon_type || sys?.active_profile?.type || "",
                    size: sys?.weapon_type ? "" : (sys?.size?.toLowerCase() === 'superheavy' ? 'Superheavy' : (sys?.size || "")),
                    profileName: profileName,
                    modItem: null,
                    value: item
                }],
                isMount: false,
                allDestroyed: destroyed,
                selectable: !destroyed && fitsFilter,
                hidden: false
            };
        });
    }

    return allItems.map((choice, idx) =>
    {
        const weaponData = choice.weaponData;
        const isMount = choice.isMount;

        const sublabel = isMount ? `${choice.item.type} MOUNT` : (choice.item.type === 'npc_feature' ? choice.item.system.type : choice.item.type.replace('mech_', '').replace('pilot_', ''));

        const weaponDetails = weaponData.map(wData =>
        {
            const weaponItem = wData.value;
            if (!weaponItem?.system)
                return null;

            const sys = weaponItem.system;
            let allProfiles = [];

            if (weaponItem.type === 'npc_feature')
            {
                // NPC weapon: show only the effective tier
                const tierOverride = sys.tier_override ?? 0;
                const actorTier = actor.system?.tier ?? 1;
                const effectiveTier = tierOverride > 0 ? tierOverride : actorTier;
                const tierIndex = Math.max(0, Math.min(2, effectiveTier - 1));
                const tierDmg = (sys.damage ?? [])[tierIndex] ?? [];
                const _tierRegex = /\{(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)\}/g;
                const _resolveTier = str => String(str ?? '').replace(_tierRegex, (_, v1, v2, v3) => [v1, v2, v3][tierIndex] ?? v1);

                const resolvedTags = (sys.tags ?? []).map(tag =>
                {
                    const raw = tag.name ?? tag.lid ?? tag.id ?? '';
                    const resolvedVal = _resolveTier(tag.val);
                    const resolved = _resolveTier(raw).replace(/\{VAL\}/gi, resolvedVal);
                    return { ...tag, _resolvedName: resolved };
                });

                allProfiles.push({ name: null, damage: tierDmg, range: sys.range ?? [], tags: resolvedTags, effect: sys.effect || '', on_hit: sys.on_hit || '' });
            }
            else
                allProfiles = getWeaponProfiles_WithBonus(weaponItem, actor);
            if (allProfiles.length === 0)
                return null;
            return { name: weaponItem.name, img: weaponItem.img, size: wData.size, type: wData.type, mod: wData.mod || null, modItem: wData.modItem || null, profiles: allProfiles, actions: sys.actions ?? [], activeProfile: sys.selected_profile_index ?? 0 };
        }).filter(Boolean);

        const profileOf = (weapon) =>
        {
            const detail = weaponDetails.find(entry => entry.name === weapon.name);
            return detail?.profiles?.[detail.activeProfile] ?? detail?.profiles?.[0];
        };

        const section = isMount ? mountLabel(actor, choice.item) : null;

        const pickRows = weaponData.length
            ? weaponData.map((weapon, rowIdx) => ({
                group: idx,
                weapon: weapon.value,
                modItem: weapon.modItem ?? null,
                section: rowIdx === 0 ? section : null,
                icon: weaponTypeIcon(weapon.value),
                name: weapon.name,
                sub: `${[weapon.size, weapon.type].filter(Boolean).join(' ')}${weapon.profileName ? ` (${weapon.profileName})` : ''}`,
                chips: profileChips(profileOf(weapon)),
                tags: mountPickTags(weapon),
                why: !choice.selectable && !choice.allDestroyed && !weapon.fitsFilter ? (filterReason?.(weapon.value) ?? localize('LA.choiceCard.notUsableHere')) : '',
            }))
            : [{
                group: idx,
                section,
                icon: choice.item.bracing ? 'fas fa-lock' : 'fas fa-minus',
                name: localize(choice.item.bracing ? 'LA.choiceCard.mountLocked' : 'LA.choiceCard.mountEmpty'),
                why: choice.item.bracing ? localize('LA.choiceCard.mountBraces') : '',
            }];

        const warn = weaponData.length > 0 && weaponData.every(weapon => weapon.unloaded)
            ? localizeFormat('LA.notify.mountUnloaded', { name: weaponData[0].name })
            : '';

        return {
            item: choice.item,
            sublabel,
            id: idx,
            selectable: choice.selectable,
            weaponDetails,
            pickRows,
            warn,
            text: pickRowsText(section, pickRows),
            disabled: !choice.selectable || !!warn,
        };
    });
}

/**
 * Opens a dialog to select one or more systems from a mech or NPC actor.
 * For mechs: reads actor.system.loadout.systems[].value (mech_system items).
 * For NPCs/others: filters actor.items by npc_feature with type === 'System'.
 * @param {Actor|Token} actorOrToken
 * @param {number} [numberToChoose=1]
 * @param {Function|null} [filterPredicate=null] - (item) => boolean
 * @param {string[]|null} [allowedSystemTypes=null] - filter by item.system.type e.g. ['AI','Shield']
 * @param {string|null} [title=null]
 * @param {Function|null} [selectionValidator=null] - (items[]) => {valid, message, level}
 * @returns {Promise<Array|null>}
 */
export async function choseSystem(actorOrToken, numberToChoose = 1, filterPredicate = null, allowedSystemTypes = null, title = null, selectionValidator = null)
{
    const actor = /** @type {Actor} */ ((/** @type {Token} */ (actorOrToken))?.actor || actorOrToken);
    if (!actor)
        return null;

    const isMech = actor.type === 'mech';
    let allItems = [];

    if (isMech)
    {
        for (const slot of (actor.system?.loadout?.systems ?? []))
        {
            const item = slot?.value;
            if (!item)
                continue;

            const sys = item.system;
            if (allowedSystemTypes && !allowedSystemTypes.includes(sys?.type))
                continue;

            const destroyed = !!sys?.destroyed;
            const disabled = !!sys?.disabled;
            const uses = (sys?.uses?.max > 0) ? sys.uses : null;
            const fitsFilter = !filterPredicate || filterPredicate(item);
            allItems.push({
                item,
                id: item.id,
                name: item.name,
                img: item.img || "systems/lancer/assets/icons/mech_system.svg",
                systemType: sys?.type || "",
                sp: sys?.sp ?? 0,
                destroyed,
                disabled,
                uses,
                fitsFilter,
                selectable: !destroyed && fitsFilter,
                effect: sys?.effect || "",
                tags: sys?.tags ?? [],
                actions: getItemActions(item),
                deployableLids: getItemDeployables(item, actor),
                deployableActors: []
            });
        }
    }
    else
    {
        for (const item of actor.items)
        {
            if (item.type === 'npc_feature' && item.system?.type === 'System')
            {
                if (allowedSystemTypes && !allowedSystemTypes.includes(item.system.type))
                    continue;

                const sys = item.system;
                const destroyed = !!sys?.destroyed;
                const disabled = !!sys?.disabled;
                const uses = (sys?.uses?.max > 0) ? sys.uses : null;
                const fitsFilter = !filterPredicate || filterPredicate(item);
                allItems.push({
                    item,
                    id: item.id,
                    name: item.name,
                    img: item.img || "systems/lancer/assets/icons/generic_item.svg",
                    systemType: "System",
                    sp: sys?.sp ?? 0,
                    destroyed,
                    disabled,
                    uses,
                    fitsFilter,
                    selectable: !destroyed && fitsFilter,
                    effect: sys?.effect || "",
                    tags: sys?.tags ?? [],
                    actions: getItemActions(item),
                    deployableLids: getItemDeployables(item, actor),
                    deployableActors: []
                });
            }
        }
    }

    // Resolve deployable actors (checks world then compendium)
    for (const entry of allItems)
    {
        if (entry.deployableLids.length > 0)
        {
            const resolved = await Promise.all(
                entry.deployableLids.map(lid => resolveDeployable(lid, actor))
            );

            entry.deployableActors = resolved.map(resolution => resolution.deployable).filter(Boolean);
        }
    }

    if (allItems.length === 0)
    {
        ui.notifications.warn(localize('LA.notify.noSystemsFound'));
        return [];
    }

    return new Promise((resolve) =>
    {
        const choices = allItems.map((entry, idx) =>
        {
            const labelHtml = choiceLabelHtml(entry, {
                sp: entry.sp > 0 ? entry.sp : null,
                uses: entry.uses ?? null,
                usesOut: !!entry.uses && entry.uses.value <= 0,
            });

            return {
                item: entry.item,
                labelHtml,
                sublabel: entry.systemType || "SYSTEM",
                img: entry.img,
                id: idx,
                selectable: entry.selectable,
                destroyed: entry.destroyed,
                effect: entry.effect,
                tags: entry.tags,
                actions: entry.actions,
                deployableActors: entry.deployableActors,
                systemType: entry.systemType,
                sp: entry.sp
            };
        });

        _buildChoiceDialog(choices, {
            title: title || 'Choose System',
            titleHtml: title || 'CHOOSE SYSTEM',
            subtitle: localizeFormat('LA.choiceCard.selectUpToSystems', { count: numberToChoose }),
            hint: 'Right-click a row for system details',
            numberToChoose,
            selectionValidator,
            onContextMenu: (choice, html) =>
            {
                document.querySelectorAll('.la-system-detail-popup').forEach(node => node.remove());
                if (!choice.effect && !choice.tags?.length && !choice.actions?.length && !choice.deployableActors?.length)
                    return;

                const bodyHtml = laRenderTextSection('EFFECT', choice.effect, '#e65100')
                    + laRenderTags(choice.tags)
                    + laRenderActions(choice.actions)
                    + laRenderDeployables(choice.deployableActors);

                const subtitle = [choice.systemType, choice.sp > 0 ? `${choice.sp} SP` : ''].filter(Boolean).join(' · ');
                const popup = laDetailPopup('la-system-detail-popup', choice.item.name, subtitle, bodyHtml, 'system');
                laPositionPopup(popup, html);
            },
            resolve
        });
    });
}

/**
 * Opens a dialog to select one or more traits from an NPC actor.
 * Only works with NPC actors (npc_feature items with type === 'Trait').
 * @param {Actor|Token} actorOrToken
 * @param {number} [numberToChoose=1]
 * @param {Function|null} [filterPredicate=null] - (item) => boolean
 * @param {string|null} [title=null]
 * @param {Function|null} [selectionValidator=null] - (items[]) => {valid, message, level}
 * @returns {Promise<Array|null>}
 */
export async function choseTrait(actorOrToken, numberToChoose = 1, filterPredicate = null, title = null, selectionValidator = null)
{
    const actor = /** @type {Actor} */ ((/** @type {Token} */ (actorOrToken))?.actor || actorOrToken);
    if (!actor)
        return null;

    if (actor.type !== 'npc')
    {
        ui.notifications.warn(localize('LA.notify.choseTraitNpcOnly'));
        return null;
    }

    const tier = actor.system?.tier ?? 1;

    const allItems = [];

    for (const item of actor.items)
    {
        if (item.type !== 'npc_feature' || item.system?.type !== 'Trait')
            continue;

        const sys = item.system;
        const destroyed = !!sys?.destroyed;
        const disabled = !!sys?.disabled;
        const fitsFilter = !filterPredicate || filterPredicate(item);
        allItems.push({
            item,
            name: item.name,
            img: item.img || "systems/lancer/assets/icons/generic_item.svg",
            tier,
            destroyed,
            disabled,
            fitsFilter,
            selectable: !destroyed && fitsFilter,
            effect: sys?.effect || "",
            tags: sys?.tags ?? [],
            actions: getItemActions(item)
        });
    }

    if (allItems.length === 0)
    {
        ui.notifications.warn(localize('LA.notify.noTraitsFound'));
        return [];
    }

    return new Promise((resolve) =>
    {
        const choices = allItems.map((entry, idx) =>
        {
            const labelHtml = choiceLabelHtml(entry);

            return {
                item: entry.item,
                labelHtml,
                sublabel: `TRAIT · T${entry.tier}`,
                img: entry.img,
                id: idx,
                selectable: entry.selectable,
                destroyed: entry.destroyed,
                effect: entry.effect,
                tags: entry.tags,
                actions: entry.actions
            };
        });

        _buildChoiceDialog(choices, {
            title: title || 'Choose Trait',
            titleHtml: title || 'CHOOSE TRAIT',
            subtitle: localizeFormat('LA.choiceCard.selectUpToTraits', { count: numberToChoose }),
            hint: 'Right-click a row for trait details',
            numberToChoose,
            selectionValidator,
            onContextMenu: (choice, html) =>
            {
                document.querySelectorAll('.la-trait-detail-popup').forEach(node => node.remove());
                if (!choice.effect && !choice.tags?.length && !choice.actions?.length)
                    return;

                const _resolveTierStr = (s) =>
                {
                    const tierIndex = Math.max(0, Math.min(2, (choice.item.system?.tier_override > 0 ? choice.item.system.tier_override : tier) - 1));
                    return String(s ?? '').replaceAll(/\{(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)\}/g, (_, v1, v2, v3) => [v1, v2, v3][tierIndex] ?? v1);
                };

                const bodyHtml = laRenderTextSection('EFFECT', choice.effect, '#e65100', _resolveTierStr)
                    + laRenderTags(choice.tags, _resolveTierStr)
                    + laRenderActions(choice.actions, _resolveTierStr);

                const popup = laDetailPopup('la-trait-detail-popup', choice.item.name, `TRAIT · T${tier}`, bodyHtml, 'trait');
                laPositionPopup(popup, html);
            },
            resolve
        });
    });
}

/**
 * Prompts the user to choose an invade option for a tech attack.
 * Always includes the built-in Fragment Signal. Collects item-based invades
 * from mech loadout systems (and frame core) or NPC/other actor items.
 * @param {Actor|Token} actorOrToken
 * @returns {Promise<Object|null>} Selected invade entry or null if cancelled.
 */
export async function chooseInvade(actorOrToken)
{
    const actor = /** @type {Actor} */ ((/** @type {Token} */ (actorOrToken))?.actor || actorOrToken);
    if (!actor)
        return null;

    const isNPC = actor.type === 'npc';

    const invades = [];

    // Built-in Fragment Signal
    const fragDetail = isNPC
        ? "Target becomes IMPAIRED until the end of their next turn."
        : "Target becomes IMPAIRED and SLOWED until the end of their next turn.";

    invades.push({
        name: isNPC ? "Fragment Signal (NPC)" : "Fragment Signal",
        detail: fragDetail,
        item: null,
        action: null,
        tags: [],
        isFragmentSignal: true,
        sourceItemName: "Built-in",
        img: "systems/lancer/assets/icons/tech_quick.svg"
    });

    for (const { action, sourceItem } of getActorActionItems(actor, 'Invade'))
    {
        invades.push({
            name: action.name,
            detail: action.detail || '',
            item: sourceItem ?? null,
            action,
            tags: sourceItem?.system?.active_profile?.tags ?? sourceItem?.system?.tags ?? action.tags ?? [],
            isFragmentSignal: false,
            sourceItemName: sourceItem?.name ?? 'Extra Action',
            img: sourceItem?.img || "systems/lancer/assets/icons/mech_system.svg"
        });
    }

    const showInvadeDetail = (inv, html) =>
    {
        document.querySelectorAll('.la-invade-detail-popup').forEach(node => node.remove());

        const bodyHtml = laRenderTextSection('EFFECT', inv.detail, '#e65100')
            + laRenderTags(inv.tags);

        const popup = laDetailPopup('la-invade-detail-popup', inv.name, inv.sourceItemName, bodyHtml, 'weapon');
        laPositionPopup(popup, html);
    };

    return startPickCard({
        title: 'CHOOSE INVADE',
        origin: actor.name,
        description: 'Select an invade option.',
        hint: 'Right-click a row for details',
        getRows: () => invades.map(inv => ({ inv, icon: inv.img, name: inv.name, sub: inv.sourceItemName, lines: inv.isFragmentSignal ? [inv.detail] : [] })),
        onPick: ({ inv }, card) => card.finish(inv),
        onContext: ({ inv }, card) => showInvadeDetail(inv, card.element),
    });
}
