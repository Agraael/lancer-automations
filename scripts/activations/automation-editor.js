import { MODULE_ID, PILOT_LINKED_ITEM_TYPES as RUNS_ON_ITEM_TYPES, RUNS_ON_CHOICES } from "../tools/constants.js";
import { getModuleSetting } from "../tools/settings-utils.js";
import { localize, localizeFormat } from "../tools/string-utils.js";
import { cancelButton } from "../tools/dialog-utils.js";
import { LADialog } from "../tools/la-dialog.js";
import { addResizeIcon } from "../tools/dom-utils.js";
import { renderLATemplate } from "../tools/template-utils.js";
import { openItemBrowserDialog, attachEditorResizeObserver } from "../tools/misc-tools.js";
import { installLancerHints } from "../setup/codemirror-hints.js";
import { openApiRefPopup, openTriggerRefPopup } from "./api-reference-popup.js";
import { openDeployablePicker, openDocumentPicker } from "../interactive/deployables.js";
import { getDefaultGeneralAutomationRegistry } from "./automation-registry.js";
import { ACTIVATION_TRIGGER_SELECTOR, BUILT_IN_TRIGGERS, TRIGGER_GROUPS, TARGET_CAPABLE_TRIGGERS, SOURCE_MATCH_TRIGGERS } from "./trigger-catalog.js";
import { AutomationManager, clearScriptCache, stringToFunction, stringToAsyncFunction } from "./automation-manager.js";
import { BlocksDrawer, quote } from "./automation-blocks.js";

let lastEditorSection = 'triggers';

// "Actor.<id>" keys point at a world actor rather than a compendium item.
function resolveKeyedDocument(lid)
{
    const match = /^Actor\.([A-Za-z0-9]+)$/.exec(lid ?? '');
    return match ? (game.actors.get(match[1]) ?? null) : null;
}

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class AutomationEditor extends HandlebarsApplicationMixin(ApplicationV2)
{

    static DEFAULT_OPTIONS = {
        id: "reaction-editor",
        tag: "form",
        classes: ["lancer-reaction-editor", "lancer-dialog-base", "lancer-no-title", "themed", "theme-light"],
        window: {
            title: 'LA.dialogTitle.editActivation',
            resizable: true
        },
        position: {
            width: 860
        },
        form: {
            handler: AutomationEditor.#onSubmitForm,
            closeOnSubmit: false
        }
    };

    static PARTS = {
        form: { template: `modules/lancer-automations/templates/automation-editor.html` }
    };

    constructor(object = {}, options = {})
    {
        super(foundry.utils.mergeObject({ position: { height: Math.min(1100, Math.max(640, Math.round(document.documentElement.clientHeight * 0.9))) } }, options));
        this.object = object;
    }

    async render(options, _options)
    {
        const open = foundry.applications.instances.get(this.id);

        if (open && open !== this && open.rendered)
        {
            await open.close();

            if (open.rendered)
            {
                open.bringToFront();
                return this;
            }
        }

        return super.render(options, _options);
    }

    async _renderFrame(options)
    {
        const frame = await super._renderFrame(options);
        addResizeIcon(frame);
        return frame;
    }

    async _onRender()
    {
        this.activateListeners($(this.element).find('.la-ed-form'));
    }

    /** @this {AutomationEditor} */
    static async #onSubmitForm(event, form, formData)
    {
        await this._onSubmit(event, formData.object);
    }

    async _prepareContext()
    {
        const config = this.object;
        const automation = config.reaction || {};

        let foundItemName = null;
        let foundItemUuid = null;
        let foundItemKind = "Item";
        let foundItemType = null;

        const keyedDoc = (!config.isGeneral && config.lid) ? resolveKeyedDocument(config.lid) : null;

        if (keyedDoc)
        {
            foundItemName = keyedDoc.name;
            foundItemUuid = keyedDoc.uuid;
            foundItemKind = keyedDoc.documentName;
        }
        else if (!config.isGeneral && config.lid)
        {
            for (const pack of game.packs)
            {
                if (pack.documentName !== "Item")
                    continue;

                const index = await pack.getIndex({ fields: ["system.lid"] });
                const entry = index.find(idxEntry => idxEntry.system?.lid === config.lid);

                if (entry)
                {
                    foundItemName = entry.name;
                    foundItemUuid = entry.uuid;
                    break;
                }
            }
        }

        let foundActionName = null;
        let foundEffectDescription = "";
        const reactionPath = automation.reactionPath || "";

        if (foundItemUuid)
        {
            try
            {
                const item = await fromUuid(foundItemUuid);

                if (item)
                {
                    foundItemType = item.type;
                    const rootSystem = item.system;
                    let actionData = rootSystem;

                    if (!reactionPath || reactionPath === "system" || reactionPath === "")
                        foundActionName = item.name;
                    else
                    {
                        const pathParts = reactionPath.split(/\.|\[|\]/).filter(segment => segment !== "");

                        for (const part of pathParts)
                        {
                            if (actionData && (typeof actionData === 'object' || Array.isArray(actionData)))
                                actionData = actionData[part];
                            else
                            {
                                actionData = null;
                                break;
                            }
                        }

                        if (actionData?.name)
                            foundActionName = actionData.name;
                        else
                            foundActionName = item.name;
                    }

                    foundEffectDescription = actionData?.effect || actionData?.on_hit || actionData?.on_crit || rootSystem?.effect || rootSystem?.on_hit || rootSystem?.on_crit || "";
                }
            }
            catch (error)
            {
                console.warn("lancer-automations | Could not load item for action name:", error);
            }
        }

        this._triggerHelp = {
            onAttack: "{ triggeringToken, weapon, targets, hitTokens, attackType, actionName, tags, actionData, flowState, distanceToTrigger, canTriggerReaction}",
            onHit: "{ triggeringToken, weapon, targets: [{target, roll, crit}], hitTokens, attackType, actionName, tags, actionData, flowState, distanceToTrigger, canTriggerReaction}",
            onMiss: "{ triggeringToken, weapon, targets: [{target, roll}], hitTokens, attackType, actionName, tags, actionData, flowState, distanceToTrigger, canTriggerReaction}",
            onPreDamage: "{ triggeringToken, weapon, targets, hitTokens, attackType, actionName, tags, actionData, flowState, distanceToTrigger, canTriggerReaction}",
            onDamage: "{ triggeringToken, weapon, target, hitTokens, damages, types, isCrit, isHit, attackType, actionName, tags, actionData, flowState, distanceToTrigger, canTriggerReaction}",
            onPreMove: "{ triggeringToken, distanceToMove, elevationToMove, startPos, endPos, isDrag, moveInfo: { isInvoluntary, isTeleport, isUndo, isModified, pathHexes }, cancel(), cancelTriggeredMove(reasonText, allowConfirm, userIdControl, preConfirm, postChoice), changeTriggeredMove(position, extraData, reasonText, allowConfirm, userIdControl, preConfirm, postChoice), distanceToTrigger, canTriggerReaction}",
            onMove: "{ triggeringToken, distanceMoved, elevationMoved, startPos, endPos, isDrag, moveInfo: { isInvoluntary, isTeleport, pathHexes, isFreeMovement, movementCost, isModified, extraData }, moveLeg: { start, end, boosted, granted, spentBefore, spentAfter, boostId, endsBoost }, distanceToTrigger, canTriggerReaction}",
            onPostMove: "{ triggeringToken, distanceMoved, elevationMoved, startPos, endPos, isDrag, moveInfo: { isInvoluntary, isTeleport, pathHexes, isFreeMovement, movementCost, isModified, extraData }, moveLeg: { start, end, boosted, granted, spentBefore, spentAfter, boostId, endsBoost }, distanceToTrigger, canTriggerReaction}",
            onTurnStart: "{ triggeringToken, distanceToTrigger, canTriggerReaction}",
            onTurnEnd: "{ triggeringToken, distanceToTrigger, canTriggerReaction}",
            onRoundStart: "{ combat, round, canTriggerReaction}",
            onRoundEnd: "{ combat, round, canTriggerReaction}",
            onCombatStart: "{ combat, canTriggerReaction}",
            onCombatEnd: "{ combat, canTriggerReaction}",
            onPreStatusApplied: "{ triggeringToken, statusId, effect, cancelChange(reasonText, title, allowConfirm, userIdControl), canTriggerReaction}",
            onPreStatusRemoved: "{ triggeringToken, statusId, effect, cancelChange(reasonText, title, allowConfirm, userIdControl), canTriggerReaction}",
            onStatusApplied: "{ triggeringToken, statusId, effect, distanceToTrigger, canTriggerReaction}",
            onStatusRemoved: "{ triggeringToken, statusId, effect, distanceToTrigger, canTriggerReaction}",
            onPreStructure: "{ triggeringToken, remainingStructure, cancelStructure(reasonText, title, allowConfirm, userIdControl), flowState, distanceToTrigger, canTriggerReaction}",
            onStructure: "{ triggeringToken, remainingStructure, rollResult, rollDice, cancelStructureOutcome(reasonText, title, allowConfirm, userIdControl), modifyRoll(newTotal), flowState, distanceToTrigger, canTriggerReaction}",
            onPreStress: "{ triggeringToken, remainingStress, cancelStress(reasonText, title, allowConfirm, userIdControl), flowState, distanceToTrigger, canTriggerReaction}",
            onStress: "{ triggeringToken, remainingStress, rollResult, rollDice, cancelStressOutcome(reasonText, title, allowConfirm, userIdControl), modifyRoll(newTotal), flowState, distanceToTrigger, canTriggerReaction}",
            onHeatGain: "{ triggeringToken, heatChange, currentHeat, inDangerZone, distanceToTrigger, canTriggerReaction}",
            onDestroyed: "{ triggeringToken, cause, distanceToTrigger, canTriggerReaction}",
            onTokenCreated: "{ triggeringToken, distanceToTrigger, canTriggerReaction}",
            onTokenRemoved: "{ triggeringToken, distanceToTrigger, canTriggerReaction}",
            onTokenVisibility: "{ triggeringToken, isHidden, distanceToTrigger, canTriggerReaction}",
            onTechAttack: "{ triggeringToken, techItem, targets, hitTokens, actionName, isInvade, tags, actionData, flowState, distanceToTrigger, canTriggerReaction}",
            onTechHit: "{ triggeringToken, techItem, targets: [{target, roll, crit}], hitTokens, actionName, isInvade, tags, actionData, flowState, distanceToTrigger, canTriggerReaction}",
            onTechMiss: "{ triggeringToken, techItem, targets: [{target, roll}], hitTokens, actionName, isInvade, tags, actionData, flowState, distanceToTrigger, canTriggerReaction}",
            onInvadeHit: "{ triggeringToken, techItem, targets: [{target, roll, crit}], hitTokens, actionName, isInvade, tags, actionData, flowState, distanceToTrigger, canTriggerReaction}",
            onCheck: "{ triggeringToken, statName, roll, total, success, checkAgainstToken, targetVal, flowState, distanceToTrigger, canTriggerReaction}",
            onInitCheck: "{ triggeringToken, statName, checkAgainstToken, targetVal, cancelCheck(reasonText, title, allowConfirm, userIdControl), flowState, distanceToTrigger, canTriggerReaction}",
            onSearch: "{ triggeringToken, target, hitTokens, found, distanceToTrigger, canTriggerReaction}",
            onInitAttack: "{ triggeringToken, weapon, targets, hitTokens, actionName, tags, actionData, cancelAttack(reasonText, title, allowConfirm, userIdControl), flowState, distanceToTrigger, canTriggerReaction}",
            onInitTechAttack: "{ triggeringToken, techItem, targets, hitTokens, actionName, isInvade, tags, actionData, cancelTechAttack(reasonText, title, allowConfirm, userIdControl), flowState, distanceToTrigger, canTriggerReaction}",
            onInitActivation: "{ triggeringToken, actionType, actionName, item, actionData, deployable, endActivation, cancelAction(reasonText, title, allowConfirm, userIdControl), flowState, distanceToTrigger, canTriggerReaction}",
            onActivation: "{ triggeringToken, actionType, actionName, item, actionData, deployable, reactionJustConsumed, endActivation, extraData, flowState, distanceToTrigger, canTriggerReaction}",
            onInitEndActivation: "{ triggeringToken, actionType, actionName, item, actionData, deployable, endActivation, cancelAction(reasonText, title, allowConfirm, userIdControl), flowState, distanceToTrigger, canTriggerReaction}",
            onEndActivation: "{ triggeringToken, actionType, actionName, item, actionData, deployable, reactionJustConsumed, endActivation, extraData, flowState, distanceToTrigger, canTriggerReaction}",
            onPostActivation: "{ triggeringToken, actionType, actionName, item, actionData, deployable, reactionJustConsumed, endActivation, extraData, flowState, results, distanceToTrigger, canTriggerReaction}",
            onPostEndActivation: "{ triggeringToken, actionType, actionName, item, actionData, deployable, reactionJustConsumed, endActivation, extraData, flowState, results, distanceToTrigger, canTriggerReaction}",
            onPreHpChange: "{ triggeringToken, previousHP, newHP, delta, cancelHpChange(reasonText, title, allowConfirm, userIdControl), modifyHpChange(newValue, reasonText, allowConfirm, userIdControl, preConfirm, postChoice), distanceToTrigger, canTriggerReaction}",
            onHpGain: "{ triggeringToken, hpChange, currentHP, maxHP, distanceToTrigger, canTriggerReaction}",
            onHpLoss: "{ triggeringToken, hpLost, currentHP, distanceToTrigger, canTriggerReaction}",
            onPreHeatChange: "{ triggeringToken, previousHeat, newHeat, delta, cancelHeatChange(reasonText, title, allowConfirm, userIdControl), modifyHeatChange(newValue, reasonText, allowConfirm, userIdControl, preConfirm, postChoice), distanceToTrigger, canTriggerReaction}",
            onHeatLoss: "{ triggeringToken, heatCleared, currentHeat, distanceToTrigger, canTriggerReaction}",
            onPreInvoluntaryMove: "{ triggeringToken, distanceToMove, elevationToMove, startPos, endPos, isDrag, moveInfo: { isInvoluntary, isTeleport, isUndo, isModified, pathHexes }, sourceToken, actionName, item, cancel(), cancelTriggeredMove(reasonText, allowConfirm, userIdControl, preConfirm, postChoice), changeTriggeredMove(position, extraData, reasonText, allowConfirm, userIdControl, preConfirm, postChoice), distanceToTrigger, canTriggerReaction}",
            onInvoluntaryMove: "{ triggeringToken, distanceMoved, elevationMoved, startPos, endPos, isDrag, moveInfo: { isInvoluntary, isTeleport, pathHexes, isFreeMovement, movementCost, isModified, extraData }, sourceToken, actionName, item, distanceToTrigger, canTriggerReaction}",
            onPostInvoluntaryMove: "{ triggeringToken, distanceMoved, elevationMoved, startPos, endPos, isDrag, moveInfo: { isInvoluntary, isTeleport, pathHexes, isFreeMovement, movementCost, isModified, extraData }, sourceToken, actionName, item, distanceToTrigger, canTriggerReaction}",
            onRoll: "{ triggeringToken, rollType: 'attackRoll'|'techAttackRoll'|'damageRoll'|'skillRoll'|'structureRoll'|'stressRoll', roll, total, success, targets, item, isReroll, rerollCount, hitTokens, reroll(reasonText, subtype, title, allowConfirm, userIdControl), changeRoll(newTotal, reasonText, title, allowConfirm, userIdControl), flowState, distanceToTrigger, canTriggerReaction}",
            onDeploy: "{ triggeringToken, item, deployedTokens, deployType, distanceToTrigger, canTriggerReaction}",
            onUpdate: "{ triggeringToken, document, change, options, distanceToTrigger, canTriggerReaction}",
            onEnterCombat: "{ triggeringToken, distanceToTrigger, canTriggerReaction}",
            onExitCombat: "{ triggeringToken, distanceToTrigger, canTriggerReaction}",
            onFullRepair: "{ triggeringToken, distanceToTrigger, canTriggerReaction}"
        };

        const triggerGroups = this._getTriggerOptions(automation.triggers || []);
        const triggerPairs = [];
        for (let start = 0; start < triggerGroups.length; start += 2)
            triggerPairs.push(triggerGroups.slice(start, start + 2));

        const result = {
            isGeneral: config.isGeneral || false,
            name: config.name || "",
            lid: config.lid || "",
            foundItemName: foundItemName,
            foundItemKind,
            foundItemUuid: foundItemUuid,
            foundActionName: foundActionName,
            reactionPath: automation.reactionPath || "",
            triggerDescription: automation.triggerDescription || "",
            effectDescription: automation.effectDescription || foundEffectDescription || "",
            comments: automation.comments || "",
            isReaction: automation.isReaction !== false,
            isReactionDefined: automation.isReaction !== undefined,
            triggerSelf: automation.triggerSelf === true,
            triggerOther: automation.triggerOther !== false,
            triggerTarget: automation.triggerTarget === true,
            triggerEnvironment: automation.triggerEnvironment === true,
            outOfCombat: automation.outOfCombat === true,
            autoActivate: automation.autoActivate || false,
            awaitActivationCompletion: automation.awaitActivationCompletion ?? (automation.autoActivate ?? false),
            onlyOnSourceMatch: automation.onlyOnSourceMatch || false,
            runsOn: RUNS_ON_CHOICES.includes(automation.runsOn) ? automation.runsOn : "mech",
            runsOnApplies: !config.isGeneral && RUNS_ON_ITEM_TYPES.includes(foundItemType),
            sceneReactor: automation.sceneReactor || "off",
            sceneId: automation.sceneId || "",
            sceneOptions: game.scenes.map(scene => ({ id: scene.id, name: scene.name })).sort((left, right) => left.name.localeCompare(right.name)),
            triggerPairs,
            customTriggers: (automation.triggers || []).filter(trigger => !BUILT_IN_TRIGGERS.has(trigger)).join(", "),
            evaluate: automation.evaluate?.toString() || "return true;",
            triggerHelp: this._triggerHelp,
            activationType: automation.activationType || "flow",
            activationMode: automation.activationMode || "instead",
            activationMacro: automation.activationMacro || "",
            activationCode: typeof automation.activationCode === 'function' ? automation.activationCode.toString() : (automation.activationCode || ""),
            automationIndex: config.automationIndex,
            workshopId: automation.workshopId || "",
            workshopAuthor: (automation.workshopId || "").split('/')[0] || "",
            workshopPreview: config.workshopPreview === true,
            originalName: config.name || "",
            onInit: typeof automation.onInit === 'function' ? automation.onInit.toString() : (automation.onInit || ""),
            onMessage: typeof automation.onMessage === 'function' ? automation.onMessage.toString() : (automation.onMessage || ""),
            actionType: automation.actionType || "Automation",
            checkReaction: automation.checkReaction === true,
            requireCanProvoke: automation.requireCanProvoke === true,
            checkUsage: automation.checkUsage ?? true,
            actionTypeOptions: {
                "Automation": "Automation",
                "Reaction": "Reaction",
                "Free Action": "Free Action",
                "Quick Action": "Quick Action",
                "Full Action": "Full Action",
                "Protocol": "Protocol",
                "Other": "Other"
            },
            reminderAudience: automation.reminderAudience || "",
            reminderAudienceOptions: {
                "": localize('LA.reactionEditor.reminderAudienceWorld'),
                owner: localize('LA.reactionEditor.reminderAudienceOwner'),
                gm: localize('LA.reactionEditor.reminderAudienceGm'),
                both: localize('LA.reactionEditor.reminderAudienceBoth')
            },
            reminderLine: automation.reminderLine || "",
            reminderButton: automation.reminderButton || "",
            frequency: automation.frequency || "Unlimited",
            frequencyOptions: {
                "1/Round": "1/Round",
                "Unlimited": "Unlimited",
                "1/Scene": "1/Scene",
                "1/Combat": "1/Combat",
                "Other": "Other"
            },
            dispositionFilter: {
                friendly: automation.dispositionFilter?.includes('friendly') || false,
                neutral: automation.dispositionFilter?.includes('neutral') || false,
                hostile: automation.dispositionFilter?.includes('hostile') || false,
                secret: automation.dispositionFilter?.includes('secret') || false
            }
        };

        return /** @type {any} */ (result);
    }

    activateListeners(html)
    {
        this._bindDirtyTracking(html);
        html.find('.la-close-btn').on('click', () => this.close());

        const generalCheckbox = html.find('#isGeneral');
        const generalOnlyFields = html.find('.general-only');
        const itemOnlyFields = html.find('.item-only');

        const toggleFields = () =>
        {
            const isGeneral = generalCheckbox.prop('checked');
            generalOnlyFields.toggle(isGeneral);
            itemOnlyFields.toggle(!isGeneral);
        };

        generalCheckbox.on('change', toggleFields);
        toggleFields();

        const titleName = html.find('.la-ed-title-name');
        const titleSub = html.find('.la-ed-title-sub');
        let foundItemTitle = generalCheckbox.prop('checked') ? null : (titleName.text().trim() || null);

        const updateTitle = () =>
        {
            const isGeneral = generalCheckbox.prop('checked');
            const lid = String(html.find('input[name="lid"]').val() ?? '').trim();
            const name = isGeneral ? String(html.find('input[name="name"]').val() ?? '').trim() : (lid ? foundItemTitle : null);
            const sub = isGeneral ? localize('LA.reactionEditor.scopeGeneralHint') : (lid || localize('LA.reactionEditor.notBoundYet'));
            titleName.text(name || localize(isGeneral ? 'LA.reactionEditor.newGeneralAutomation' : 'LA.reactionEditor.newAutomation'));
            titleSub.text(sub).attr('title', sub);
            html.find('.la-scope-switch button').each(function ()
            {
                this.setAttribute('aria-pressed', String((this.dataset.scope === 'general') === isGeneral));
            });
        };

        const setFoundItemTitle = (name) =>
        {
            foundItemTitle = name;
            updateTitle();
        };

        html.find('.la-scope-switch button').on('click', (event) =>
        {
            generalCheckbox.prop('checked', event.currentTarget.dataset.scope === 'general').trigger('change');
        });
        generalCheckbox.on('change', updateTitle);
        html.find('input[name="name"], input[name="lid"]').on('input', updateTitle);
        updateTitle();

        // Clipboard copy: read live form + editor values
        html.find('.clipboard-copy').on('click', async () =>
        {
            try
            {
                const existingAutomation = this.object?.reaction ?? {};
                const triggers = [];
                html.find('input[name^="trigger."]').each(function ()
                {
                    if ($(this).prop('checked'))
                        triggers.push($(this).attr('name').replace('trigger.', ''));
                });

                const dispositionFilter = [];
                ['friendly', 'neutral', 'hostile', 'secret'].forEach(disposition =>
                {
                    if (html.find(`input[name="dispositionFilter.${disposition}"]`).prop('checked'))
                        dispositionFilter.push(disposition);
                });

                const automation = {
                    triggers,
                    evaluate: this.evaluateEditor ? this.evaluateEditor.getValue() : (html.find('textarea[name="evaluate"]').val() || ""),
                    triggerDescription: String(html.find('textarea[name="triggerDescription"]').val() || ""),
                    effectDescription: String(html.find('textarea[name="effectDescription"]').val() || ""),
                    actionType: String(html.find('select[name="actionType"]').val() || existingAutomation.actionType || "Automation"),
                    frequency: String(html.find('select[name="frequency"]').val() || existingAutomation.frequency || "Unlimited"),
                    reminderAudience: String(html.find('select[name="reminderAudience"]').val() || ""),
                    reminderLine: String(html.find('input[name="reminderLine"]').val() || ""),
                    reminderButton: String(html.find('input[name="reminderButton"]').val() || ""),
                    checkReaction: html.find('input[name="checkReaction"]').prop('checked'),
                    requireCanProvoke: html.find('input[name="requireCanProvoke"]').prop('checked'),
                    checkUsage: html.find('input[name="checkUsage"]').prop('checked'),
                    autoActivate: html.find('input[name="autoActivate"]').prop('checked'),
                    awaitActivationCompletion: html.find('input[name="awaitActivationCompletion"]').prop('checked'),
                    triggerSelf: html.find('input[name="triggerSelf"]').prop('checked'),
                    triggerOther: html.find('input[name="triggerOther"]').prop('checked'),
                    triggerTarget: html.find('input[name="triggerTarget"]').prop('checked'),
                    triggerEnvironment: html.find('input[name="triggerEnvironment"]').prop('checked'),
                    outOfCombat: html.find('input[name="outOfCombat"]').prop('checked'),
                    onlyOnSourceMatch: html.find('input[name="onlyOnSourceMatch"]').filter(':checked').length > 0,
                    sceneReactor: String(html.find('select[name="sceneReactor"]').val() || existingAutomation.sceneReactor || "off"),
                    sceneId: String(html.find('select[name="sceneId"]').val() || ""),
                    activationType: String(html.find('select[name="activationType"]').val() || existingAutomation.activationType || "flow"),
                    activationMode: String(html.find('select[name="activationMode"]').val() || existingAutomation.activationMode || "instead"),
                    activationMacro: String(html.find('input[name="activationMacro"]').val() || ""),
                    activationCode: this.codeEditor ? this.codeEditor.getValue() : (html.find('textarea[name="activationCode"]').val() || ""),
                    onInit: this.onInitEditor ? this.onInitEditor.getValue() : (html.find('textarea[name="onInit"]').val() || ""),
                    onMessage: this.onMessageEditor ? this.onMessageEditor.getValue() : (html.find('textarea[name="onMessage"]').val() || ""),
                    reactionPath: String(html.find('input[name="reactionPath"]').val() || ""),
                    comments: String(html.find(html.find('#isGeneral').prop('checked') ? 'input[name="commentsGeneral"]' : 'input[name="commentsItem"]').val() || ""),
                    dispositionFilter: dispositionFilter.length ? dispositionFilter : null,
                };

                const runsOn = String(html.find('input[name="runsOn"]:checked').val() || 'mech');
                if (runsOn !== 'mech')
                    automation.runsOn = runsOn;

                const isGeneral = html.find('#isGeneral').prop('checked');
                const name = isGeneral ? String(html.find('input[name="name"]').val() || "") : "";
                const lid = isGeneral ? name : String(html.find('input[name="lid"]').val() || "");
                const payload = { isGeneral, lid, name, reaction: automation };
                await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
                ui.notifications.info(localize('LA.notify.activationCopiedToClipboard'));
            }
            catch (error)
            {
                ui.notifications.error(localize('LA.notify.failedToCopyToClipboard'));
            }
        });

        // compile now under the engine's source names so devtools lists them before the first trigger
        html.find('.debug-preload').on('click', () =>
        {
            const isGeneral = html.find('input[name="isGeneral"]').prop('checked');
            const generalName = String(html.find('input[name="name"]').val() || 'activation');
            const lid = String(html.find('input[name="lid"]').val() || '');
            const automationIndex = Number(html.find('input[name="automationIndex"]').val() || 0);
            const base = isGeneral ? generalName : `${lid || 'item'}/${automationIndex}`;
            // LEGACY NAME `reactorToken`: saved automation code reads it. See the note on AutomationManager.
            const triggerArgs = ["triggerType", "triggerData", "reactorToken", "item", "activationName", "api"];

            const sources = [
                { code: this.evaluateEditor?.getValue(), role: 'evaluate', sync: true, args: triggerArgs },
                { code: this.codeEditor?.getValue(), role: 'activation', sync: false, args: triggerArgs },
                { code: this.onInitEditor?.getValue(), role: 'onInit', sync: true, args: ["token", "item", "api"] },
                { code: this.onMessageEditor?.getValue(), role: 'onMessage', sync: false, args: ["triggerType", "data", "reactorToken", "item", "activationName", "api"] }
            ];

            let compiled = 0;

            for (const entry of sources)
            {
                if (!entry.code?.trim())
                    continue;

                try
                {
                    if (entry.sync)
                        stringToFunction(entry.code, entry.args, null, `${base}/${entry.role}`);
                    else
                        stringToAsyncFunction(entry.code, entry.args, `${base}/${entry.role}`);
                    compiled++;
                }
                catch (error)
                {
                    ui.notifications.error(localizeFormat('LA.notify.labeledError', { label: entry.role, error: error.message }));
                }
            }

            if (compiled)
                ui.notifications.info(localizeFormat('LA.notify.compiledFunctions', { count: compiled, base }));
        });

        html.find('.la-copy-toggle-macro').on('click', () => this._copyToggleMacro(html));

        html.find('.clipboard-paste').on('click', async () =>
        {
            try
            {
                const text = await navigator.clipboard.readText();
                const payload = JSON.parse(text);

                if (!payload?.reaction)
                {
                    ui.notifications.error(localize('LA.notify.clipboardDoesNotContainAValidActivation'));
                    return;
                }

                this.object = { ...this.object, ...payload, name: payload.name ?? (payload.isGeneral ? payload.lid : (this.object.name ?? "")) };
                this.render();
            }
            catch (error)
            {
                ui.notifications.error(localize('LA.notify.failedToLoadFromClipboardInvalidJson'));
            }
        });

        let syncGroupCounts = () => { };
        const onlyOnSourceMatchCheckbox = html.find('input[name="onlyOnSourceMatch"]');
        const triggerTargetCheckbox = html.find('input[name="triggerTarget"]');
        const triggerCheckboxes = html.find('input[name^="trigger."]');

        const sourceMatchTriggers = SOURCE_MATCH_TRIGGERS;

        const toggleSourceMatchTriggers = () =>
        {
            const isSourceMatch = onlyOnSourceMatchCheckbox.filter(':checked').length > 0;
            const isTargetOn = triggerTargetCheckbox.prop('checked');
            const isGeneral = generalCheckbox.prop('checked');

            triggerCheckboxes.each(function ()
            {
                const triggerName = $(this).attr('name').replace('trigger.', '');
                let isCompatible = sourceMatchTriggers.has(triggerName);

                // onDeploy source matching only makes sense for Item reactions, not General
                if (triggerName === 'onDeploy' && isGeneral)
                    isCompatible = false;

                if ((isSourceMatch && !isCompatible) || (isTargetOn && !TARGET_CAPABLE_TRIGGERS.has(triggerName)))
                {
                    $(this).prop('disabled', true);
                    $(this).prop('checked', false);
                    $(this).closest('label').addClass('locked').css('opacity', '');
                }
                else
                {
                    $(this).closest('label').removeClass('locked').css('opacity', '');
                    $(this).prop('disabled', false);
                }
            });
            syncGroupCounts();
        };

        onlyOnSourceMatchCheckbox.on('change', toggleSourceMatchTriggers);
        triggerTargetCheckbox.on('change', toggleSourceMatchTriggers);
        toggleSourceMatchTriggers();

        const activationTypeSelect = html.find('#activationType');
        const activationModeSelect = html.find('#activationMode');
        const macroFields = html.find('.activation-macro');
        const codeFields = html.find('.activation-code');

        const recursionWarning = html.find('#activation-recursion-warning');
        const afterModeWarning = html.find('#activation-after-warning');

        const toggleRecursionWarning = () =>
        {
            const type = activationTypeSelect.val();
            const mode = activationModeSelect.val();
            const hasActivationTrigger = html.find(ACTIVATION_TRIGGER_SELECTOR).is(':checked');
            const risky = hasActivationTrigger && (type === 'flow' || ((type === 'macro' || type === 'code') && mode === 'after'));
            recursionWarning.toggle(!!risky);
            afterModeWarning.toggle((type === 'macro' || type === 'code') && mode === 'after');
        };

        const toggleActivationFields = () =>
        {
            const type = activationTypeSelect.val();
            macroFields.toggle(type === 'macro');
            codeFields.toggle(type === 'code');
            activationModeSelect.toggle(type === 'macro' || type === 'code');
            toggleRecursionWarning();
        };

        activationTypeSelect.on('change', toggleActivationFields);
        activationModeSelect.on('change', toggleRecursionWarning);
        html.on('change', ACTIVATION_TRIGGER_SELECTOR, toggleRecursionWarning);
        toggleActivationFields();

        const alsoBox = html.find('.la-do-also-box');

        const activationCase = () =>
        {
            const type = activationTypeSelect.val();
            const isGeneral = generalCheckbox.prop('checked');

            if (type === 'flow')
                return [isGeneral ? 'flowGeneral' : 'flowItem'];
            if (type !== 'macro' && type !== 'code')
                return ['none'];
            return activationModeSelect.val() === 'after' ? [type, isGeneral ? 'alsoCard' : 'alsoItem'] : [type];
        };

        const describeActivation = () => activationCase().map(key => localize(`LA.reactionEditor.doDesc${key[0].toUpperCase()}${key.slice(1)}`)).join(' ');

        const syncDoButtons = () =>
        {
            const type = activationTypeSelect.val();
            html.find('[data-activation-type]').each(function ()
            {
                this.setAttribute('aria-pressed', String(this.dataset.activationType === type));
            });
            alsoBox.prop('checked', activationModeSelect.val() === 'after');
            html.find('.la-do-also').toggle(type === 'macro' || type === 'code');
            html.find('.la-do-desc').text(describeActivation());
        };

        html.find('[data-activation-type]').on('click', (event) =>
        {
            activationTypeSelect.val(event.currentTarget.dataset.activationType).trigger('change');
        });
        alsoBox.on('change', () =>
        {
            activationModeSelect.val(alsoBox.prop('checked') ? 'after' : 'instead').trigger('change');
        });
        activationTypeSelect.on('change', syncDoButtons);
        activationModeSelect.on('change', syncDoButtons);
        generalCheckbox.on('change', syncDoButtons);
        syncDoButtons();

        html.find('.show-item-btn').on('click', async (ev) =>
        {
            ev.preventDefault();
            const uuid = $(ev.currentTarget).data('uuid');

            if (uuid)
            {
                const item = /** @type {Item} */ (await fromUuid(uuid));
                if (item)
                    item.sheet.render(true);
            }
        });

        const lidInput = html.find('input[name="lid"]');
        const pathInput = html.find('input[name="reactionPath"]');
        const previewContainer = html.find('.item-preview-container');
        const showItemBtn = html.find('.show-item-btn');
        const previewItemName = html.find('#preview-item-name');
        const lidHint = html.find('.la-lid-hint');

        const setPreviewState = (state) =>
        {
            lidHint.toggle(state === 'empty');
            previewContainer.toggle(state !== 'empty');
            previewContainer.toggleClass('la-found', state === 'found').toggleClass('la-missing', state === 'missing');
        };

        const actionTypeSelect = html.find('#actionType');
        const frequencySelect = html.find('#frequency');

        const autoActivateCheckbox = html.find('input[name="autoActivate"]');
        const forceSyncOption = html.find('.force-sync-option');
        const frequencyOption = html.find('.frequency-option');
        const reminderOption = html.find('.reminder-option');

        const syncAutoActivateLock = () =>
        {
            const checked = autoActivateCheckbox.prop('checked');
            forceSyncOption.toggle(checked);
            frequencyOption.toggle(!checked);
            reminderOption.toggle(!checked);
        };

        autoActivateCheckbox.on('change', syncAutoActivateLock);
        syncAutoActivateLock();

        const updatePreview = async (autoSelect = true) =>
        {
            const lid = lidInput.val()?.trim();
            const reactionPath = pathInput.val()?.trim() || "";

            if (!lid)
            {
                setPreviewState('empty');
                setFoundItemTitle(null);
                return;
            }

            let foundItemUuid = null;
            let foundItemName = null;
            let foundItemKind = "Item";

            const keyedDoc = resolveKeyedDocument(lid);

            if (keyedDoc)
            {
                foundItemUuid = keyedDoc.uuid;
                foundItemName = keyedDoc.name;
                foundItemKind = keyedDoc.documentName;
            }
            else
            {
                for (const pack of game.packs)
                {
                    if (pack.documentName !== "Item")
                        continue;

                    const index = await pack.getIndex({ fields: ["system.lid"] });
                    const entry = index.find(indexEntry => indexEntry.system?.lid === lid);

                    if (entry)
                    {
                        foundItemUuid = entry.uuid;
                        foundItemName = entry.name;
                        break;
                    }
                }
            }

            if (!foundItemUuid)
            {
                previewItemName.text(localize('LA.reactionEditor.noItemFound'));
                html.find('#preview-action-name').hide();
                setPreviewState('missing');
                setFoundItemTitle(null);
                return;
            }

            let foundActionName = null;
            let detectedActionType = null;
            let detectedFrequency = null;

            try
            {
                const item = await fromUuid(foundItemUuid);

                if (item)
                {
                    html.find('.la-runs-on').toggle(!html.find('#isGeneral').prop('checked') && RUNS_ON_ITEM_TYPES.includes(item.type));

                    if (!reactionPath || reactionPath === "" || reactionPath === "system" || reactionPath === "system.trigger")
                        foundActionName = item.name;
                    else
                    {
                        const pathParts = reactionPath.split(/\.|\[|\]/).filter(segment => segment !== "");
                        let actionData = item.system;

                        for (const part of pathParts)
                        {
                            if (actionData && (typeof actionData === 'object' || Array.isArray(actionData)))
                                actionData = actionData[part];
                            else
                            {
                                actionData = null;
                                break;
                            }
                        }

                        foundActionName = actionData?.name || item.name;

                        const activation = actionData?.activation;

                        if (activation)
                        {
                            if (activation === "Quick")
                                detectedActionType = "Quick Action";
                            else if (activation === "Full")
                                detectedActionType = "Full Action";
                            else if (activation === "Reaction")
                                detectedActionType = "Reaction";
                            else if (activation === "Free")
                                detectedActionType = "Free Action";
                            else if (activation === "Protocol")
                                detectedActionType = "Protocol";
                            else
                                detectedActionType = activation;
                        }

                        if (actionData?.frequency)
                            detectedFrequency = actionData.frequency;
                        else if (item.system?.frequency)
                            detectedFrequency = item.system.frequency;
                        else if (item.system?.uses?.per)
                        {
                            const per = item.system.uses.per;
                            if (per === "Round")
                                detectedFrequency = "1/Round";
                            else if (per === "Scene")
                                detectedFrequency = "1/Scene";
                            else if (per === "Combat")
                                detectedFrequency = "1/Combat";
                            else if (per === "Mission")
                                detectedFrequency = "1/Mission";
                        }
                        else if (detectedActionType === "Reaction" || detectedActionType === "Free Action")
                            detectedFrequency = "1/Round";
                    }
                }
            }
            catch (error)
            {
                console.warn("lancer-automations | Error resolving action name:", error);
            }

            previewItemName.html((await renderLATemplate('editor/preview-label.html', { label: foundItemKind, value: foundItemName })).trim());

            if (foundItemUuid)
            {
                showItemBtn.data('uuid', foundItemUuid);
                showItemBtn.attr('data-uuid', foundItemUuid);
                showItemBtn.show();
            }
            else
                showItemBtn.hide();

            const $existingAction = html.find('#preview-action-name');
            if (foundActionName && foundActionName !== foundItemName)
            {
                if ($existingAction.length)
                    $existingAction.html((await renderLATemplate('editor/preview-label.html', { label: 'Action', value: foundActionName })).trim()).show();
                else
                    previewItemName.after((await renderLATemplate('editor/preview-action.html', { value: foundActionName })).trim());
            }
            else
                $existingAction.hide();

            if (detectedActionType)
            {
                const options = new Set(["Reaction", "Free Action", "Quick Action", "Full Action", "Protocol", "Other"]);

                const $options = actionTypeSelect.find('option');
                $options.removeClass('la-detected-option');
                $options.each(function ()
                {
                    if ($(this).val() === detectedActionType)
                        $(this).addClass('la-detected-option');
                });

                if (autoSelect && (options.has(detectedActionType) || detectedActionType === "Other"))
                    actionTypeSelect.val(options.has(detectedActionType) ? detectedActionType : "Other");
            }

            if (detectedFrequency)
            {
                const options = new Set(["1/Round", "Unlimited", "1/Scene", "1/Combat", "Other"]);
                const $options = frequencySelect.find('option');
                $options.removeClass('la-detected-option');
                $options.each(function ()
                {
                    if ($(this).val() === detectedFrequency)
                        $(this).addClass('la-detected-option');
                });

                if (autoSelect && (options.has(detectedFrequency) || detectedFrequency === "Other"))
                    frequencySelect.val(options.has(detectedFrequency) ? detectedFrequency : "Other");
            }

            showItemBtn.data('uuid', foundItemUuid);
            setPreviewState('found');
            setFoundItemTitle(foundItemName);
        };

        const debouncedUpdate = foundry.utils.debounce(() => updatePreview(), 300);

        lidInput.on('input', debouncedUpdate);
        pathInput.on('input', debouncedUpdate);

        if (lidInput.val())
            updatePreview(false);

        if (typeof CodeMirror !== 'undefined')
        {
            const evaluateTextarea = html.find('textarea[name="evaluate"]')[0];

            if (evaluateTextarea)
            {
                this.evaluateEditor = CodeMirror.fromTextArea(evaluateTextarea, {
                    mode: 'javascript',
                    theme: 'monokai',
                    lineNumbers: true,
                    matchBrackets: true,
                    styleActiveLine: true,
                    indentUnit: 4,
                    smartIndent: true,
                    lineWrapping: false,
                    scrollbarStyle: "native"
                });
                this.evaluateEditor.on('change', (editor) =>
                {
                    editor.save();
                    this._markDirty();
                });
                installLancerHints(this.evaluateEditor, 'evaluate');
            }

            const activationCodeTextarea = html.find('textarea[name="activationCode"]')[0];

            if (activationCodeTextarea)
            {
                this.codeEditor = CodeMirror.fromTextArea(activationCodeTextarea, {
                    mode: 'javascript',
                    theme: 'monokai',
                    lineNumbers: true,
                    matchBrackets: true,
                    styleActiveLine: true,
                    indentUnit: 4,
                    smartIndent: true,
                    lineWrapping: false,
                    scrollbarStyle: "native"
                });
                this.codeEditor.on('change', (editor) =>
                {
                    editor.save();
                    this._markDirty();
                });
                installLancerHints(this.codeEditor, 'activationCode');
            }

            const onInitTextarea = html.find('textarea[name="onInit"]')[0];

            if (onInitTextarea)
            {
                this.onInitEditor = CodeMirror.fromTextArea(onInitTextarea, {
                    mode: 'javascript',
                    theme: 'monokai',
                    lineNumbers: true,
                    matchBrackets: true,
                    styleActiveLine: true,
                    indentUnit: 4,
                    smartIndent: true,
                    lineWrapping: false,
                    scrollbarStyle: "native"
                });
                this.onInitEditor.on('change', (editor) =>
                {
                    editor.save();
                    this._markDirty();
                });
                installLancerHints(this.onInitEditor, 'onInit');
            }

            const onMessageTextarea = html.find('textarea[name="onMessage"]')[0];

            if (onMessageTextarea)
            {
                this.onMessageEditor = CodeMirror.fromTextArea(onMessageTextarea, {
                    mode: 'javascript',
                    theme: 'monokai',
                    lineNumbers: true,
                    matchBrackets: true,
                    styleActiveLine: true,
                    indentUnit: 4,
                    smartIndent: true,
                    lineWrapping: false,
                    scrollbarStyle: "native"
                });
                this.onMessageEditor.on('change', (editor) =>
                {
                    editor.save();
                    this._markDirty();
                });
                installLancerHints(this.onMessageEditor, 'onMessage');
            }

            const refreshEditors = () =>
            {
                if (this.evaluateEditor)
                    this.evaluateEditor.refresh();
                if (this.codeEditor)
                    this.codeEditor.refresh();
                if (this.onInitEditor)
                    this.onInitEditor.refresh();
                if (this.onMessageEditor)
                    this.onMessageEditor.refresh();
            };

            activationTypeSelect.on('change', () =>
            {
                setTimeout(refreshEditors, 50);
            });

            this._refreshCodeEditors = () => setTimeout(refreshEditors, 0);
            setTimeout(refreshEditors, 100);
        }

        const summaryLine = html.find('.la-ed-summary');
        const isTicked = (name) => !!html.find(`input[name="${name}"]`).prop('checked');
        const summaryText = (key) => localize(`LA.reactionEditor.summary.${key}`);
        const renderSummary = async (context) => summaryLine.html((await renderLATemplate('editor/summary-line.html', context)).trim());

        const updateSummary = async () =>
        {
            const triggers = [
                ...html.find('input[name^="trigger."]:checked').map((_, input) => String($(input).attr('name')).replace('trigger.', '')).get(),
                ...String(html.find('#custom-triggers').val() ?? '').split(',').map(entry => entry.trim()).filter(Boolean),
            ];

            summaryLine.toggleClass('la-empty', !triggers.length);
            const text = Object.fromEntries(['noTrigger', 'noTriggerText', 'when', 'from', 'onlyIf', 'then'].map(key => [key, summaryText(key)]));

            if (!triggers.length)
            {
                await renderSummary({ empty: true, text });
                return;
            }

            const from = [
                isTicked('triggerSelf') && summaryText('itself'),
                isTicked('triggerOther') && summaryText('otherTokens'),
                isTicked('triggerTarget') && summaryText('targetingIt'),
                isTicked('triggerEnvironment') && summaryText('environment'),
            ].filter(Boolean);

            const dispositions = html.find('input[name^="dispositionFilter."]:checked').map((_, input) => $(input).closest('label').find('span').text().trim()).get();

            const conditions = [
                !isTicked('outOfCombat') && summaryText('inCombat'),
                isTicked('checkReaction') && summaryText('reactionLeft'),
                isTicked('onlyOnSourceMatch') && summaryText('sourceMatches'),
                isTicked('requireCanProvoke') && summaryText('canBeProvoked'),
            ].filter(Boolean);

            const doing = activationCase().map(summaryText).join(' ');

            await renderSummary({
                text,
                triggers: triggers.join(', '),
                from: from.join(', ') || summaryText('nobody'),
                dispositions: dispositions.join(', '),
                conditions,
                doing,
                after: summaryText(isTicked('autoActivate') ? 'byItself' : 'afterReminder'),
            });
        };

        html.on('change input', updateSummary);
        updateSummary();

        const showSection = (sectionId) =>
        {
            const section = html.find(`.la-ed-section[data-ed-section="${sectionId}"]`).length ? sectionId : 'triggers';
            html.find('.la-ed-rail a').each(function ()
            {
                $(this).toggleClass('active', this.dataset.edSection === section);
            });
            html.find('.la-ed-section').each(/** @this {HTMLElement} */ function ()
            {
                this.hidden = this.dataset.edSection !== section;
            });
            lastEditorSection = section;
            this._refreshCodeEditors?.();
        };

        this._showSection = showSection;
        html.find('.la-ed-rail a').on('click', (event) =>
        {
            event.preventDefault();
            showSection(event.currentTarget.dataset.edSection);
        });
        showSection(lastEditorSection);

        this._blocksDrawer ??= new BlocksDrawer(this);
        this._blocksDrawer.attach();

        html.find('.find-item-btn').on('click', async (ev) =>
        {
            ev.preventDefault();
            ev.stopPropagation();
            await this._openItemBrowser(lidInput, pathInput, updatePreview, previewContainer);
        });

        html.find('.find-action-btn').on('click', async (ev) =>
        {
            ev.preventDefault();
            ev.stopPropagation();
            await this._openActionBrowser(lidInput.val(), pathInput, updatePreview);
        });

        html.find('.find-deployable-btn').on('click', async (ev) =>
        {
            ev.preventDefault();
            ev.stopPropagation();
            await this._openDeployableBrowser(lidInput, pathInput, updatePreview);
        });

        html.find('.find-document-btn').on('click', async (ev) =>
        {
            ev.preventDefault();
            ev.stopPropagation();
            await this._openDocumentBrowser(lidInput, pathInput, updatePreview);
        });

        html.find('.expand-editor').on('click', this._onExpandEditor.bind(this));

        const slideMs = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 150;

        const groupBody = (header) => html.find(`.trigger-group-body[data-group="${$(header).data('group')}"]`);

        const setGroupCollapsed = (header, collapsed) =>
        {
            $(header).toggleClass('collapsed', collapsed);
            groupBody(header).stop(true, true).toggleClass('collapsed', collapsed);
        };

        const updateGroupCounts = () =>
        {
            html.find('.trigger-group-header').each(function ()
            {
                const checked = groupBody(this).find('input:checked').length;
                $(this).find('.trigger-group-count').text(checked > 0 ? `(${checked})` : '');
            });

            const customCount = String(html.find('#custom-triggers').val() ?? '').split(',').filter(entry => entry.trim()).length;
            const total = html.find('input[name^="trigger."]:checked').length + customCount;
            html.find('.trigger-selected-count').text(`${total} selected`);
            updateSummary();
        };

        syncGroupCounts = updateGroupCounts;
        html.find('.trigger-group-header').on('click', function ()
        {
            const collapsed = !$(this).hasClass('collapsed');
            const body = groupBody(this).stop(true, true);
            $(this).toggleClass('collapsed', collapsed);

            if (collapsed)
            {
                body.slideUp(slideMs, () => body.addClass('collapsed').css('display', ''));
                return;
            }

            body.removeClass('collapsed').hide().slideDown(slideMs, () => body.css('display', ''));
        });
        html.find('.trigger-group-body input').on('change', updateGroupCounts);
        html.find('#custom-triggers').on('input', updateGroupCounts);
        updateGroupCounts();

        html.find('.trigger-group-header').each(function ()
        {
            if (groupBody(this).find('input:checked').length === 0)
                setGroupCollapsed(this, true);
        });

        const triggerSearch = html.find('#trigger-search');
        triggerSearch.on('input', function ()
        {
            const query = String($(this).val() || '').trim().toLowerCase();
            html.find('.trigger-group-header').each(function ()
            {
                const body = groupBody(this);
                let visible = 0;
                body.find('.trigger-item').each(function ()
                {
                    const key = String($(this).find('input').attr('name') || '').replace('trigger.', '');
                    const match = !query || `${key} ${$(this).find('.trigger-label').text()}`.toLowerCase().includes(query);
                    $(this).toggle(match);
                    if (match)
                        visible++;
                });
                if (query)
                    setGroupCollapsed(this, false);
                else if (body.find('input:checked').length === 0)
                    setGroupCollapsed(this, true);
                $(this).css('display', visible > 0 ? '' : 'none');
                body.css('display', visible > 0 ? '' : 'none');
            });
        });

        html.find('#open-api-ref').on('click', async (event) =>
        {
            event.preventDefault();

            if (this._apiRefPopup && document.body.contains(this._apiRefPopup.element))
            {
                this._closeApiRefPopup();
                return;
            }

            this._apiRefPopup = await openApiRefPopup();
        });

        html.find('#open-trigger-ref').on('click', async (event) =>
        {
            event.preventDefault();

            if (this._triggerRefPopup && document.body.contains(this._triggerRefPopup.element))
            {
                this._closeTriggerRefPopup();
                return;
            }

            const checked = html.find('input[name^="trigger."]:checked').map((_, input) => input.name.replace('trigger.', '')).get();
            this._triggerRefPopup = await openTriggerRefPopup(this._triggerHelp ?? {}, checked);
        });
    }

    _closeTriggerRefPopup()
    {
        this._triggerRefPopup?.destroy();
        this._triggerRefPopup = null;
    }

    _closeApiRefPopup()
    {
        this._apiRefPopup?.destroy();
        this._apiRefPopup = null;
    }

    _bindDirtyTracking(html)
    {
        this._dirty = false;
        html.find('input, select, textarea').on('change input', () => this._markDirty());
        // CodeMirror fires change while it builds, so only arm once the render settles.
        setTimeout(() =>
        {
            this._dirty = false;
            this._refreshDirtyMark();
        }, 0);
    }

    _markDirty()
    {
        if (this._dirty)
            return;
        this._dirty = true;
        this._refreshDirtyMark();
    }

    _refreshDirtyMark()
    {
        $(this.element).find('.la-dirty-star').text(this._dirty ? ' *' : '');
    }

    async _onSubmit(event, formData)
    {
        this._lastSaveOk = false;
        const icon = $(this.element).find('.la-save-icon');
        icon.removeClass('far fa-save').addClass('fas fa-spinner fa-spin');

        try
        {
            await Promise.all([
                this._saveForm(event, formData),
                new Promise(resolve => setTimeout(resolve, 400)),
            ]);

            if (this._lastSaveOk)
            {
                this._dirty = false;
                this._refreshDirtyMark();
            }
        }
        finally
        {
            icon.removeClass('fas fa-spinner fa-spin').addClass('far fa-save');
        }
    }

    async _saveForm(event, formData)
    {
        if (this._submitting)
            return;
        this._submitting = true;

        try
        {
            await this._updateObject(event, formData);
        }
        catch (error)
        {
            console.error(error);
        }
        finally
        {
            this._submitting = false;
        }
    }

    async _copyToggleMacro(html)
    {
        const isGeneral = html.find('#isGeneral').prop('checked');
        const rawIndex = String(html.find('input[name="automationIndex"]').val() ?? '');
        const index = rawIndex === '' ? Number.NaN : Number.parseInt(rawIndex);

        const target = isGeneral
            ? { name: String(html.find('input[name="name"]').val() ?? '').trim(), ...(Number.isFinite(index) ? { index } : {}) }
            : { lid: String(html.find('input[name="lid"]').val() ?? '').trim(), index };

        if ((!isGeneral && !Number.isFinite(index)) || AutomationManager.isAutomationEnabled(target) === null)
        {
            ui.notifications.warn(localize('LA.notify.saveAutomationFirst'));
            return;
        }

        const targetCode = `{ ${Object.entries(target).map(([key, value]) => `${key}: ${typeof value === 'string' ? quote(value) : value}`).join(', ')} }`;

        const lines = {
            toggle: `await api.toggleAutomation(${targetCode});`,
            on: `await api.setAutomationEnabled(${targetCode}, true);`,
            off: `await api.setAutomationEnabled(${targetCode}, false);`,
        };

        const copyLine = async (choice) =>
        {
            await navigator.clipboard.writeText(`const api = game.modules.get('${MODULE_ID}').api;\n${lines[choice]}`);
            ui.notifications.info(localize('LA.notify.toggleMacroCopied'));
        };

        new LADialog({
            title: localize('LA.reactionEditor.toggleMacroTitle'),
            content: await renderLATemplate('editor/toggle-macro.html', { text: localize('LA.reactionEditor.toggleMacroText'), code: lines.toggle }),
            buttons: {
                toggle: { icon: '<i class="fas fa-power-off"></i>', label: localize('LA.reactionEditor.macroToggle'), callback: () => copyLine('toggle') },
                on: { icon: '<i class="fas fa-toggle-on"></i>', label: localize('LA.reactionEditor.macroTurnOn'), callback: () => copyLine('on') },
                off: { icon: '<i class="fas fa-toggle-off"></i>', label: localize('LA.reactionEditor.macroTurnOff'), callback: () => copyLine('off') },
            },
            default: 'toggle',
        }, { width: 520, classes: ['lancer-dialog-base'] }).render(true);
    }

    _confirmUnsaved()
    {
        return new Promise((resolve) =>
        {
            let picked = 'cancel';
            new LADialog({
                title: localize('LA.dialogTitle.unsavedChanges'),
                content: localize('LA.activationManager.content.thisActivationHasUnsavedChanges'),
                buttons: {
                    save: {
                        icon: '<i class="far fa-save"></i>',
                        label: localize("LA.common.saveAndClose"),
                        callback: () =>
                        {
                            picked = 'save';
                        }
                    },
                    discard: {
                        icon: '<i class="fas fa-trash"></i>',
                        label: localize("LA.common.discard"),
                        callback: () =>
                        {
                            picked = 'discard';
                        }
                    },
                    cancel: {
                        icon: '<i class="fas fa-arrow-left"></i>',
                        label: localize("LA.common.keepEditing"),
                        callback: () =>
                        {
                            picked = 'cancel';
                        }
                    }
                },
                default: 'save',
                close: () => resolve(picked)
            }, { classes: ["lancer-dialog-base", "lancer-no-title"] }).render(true);
        });
    }

    async close(options = {})
    {
        if (this._dirty && !options.force)
        {
            const picked = await this._confirmUnsaved();
            if (picked === 'cancel')
                return;

            if (picked === 'save')
            {
                await this.submit();
                if (!this._lastSaveOk)
                    return;
            }
        }

        this._closeTriggerRefPopup();
        this._closeApiRefPopup();
        this._blocksDrawer?.destroy();
        this._blocksDrawer = null;
        return super.close(options);
    }

    setPosition(position)
    {
        const result = super.setPosition(position);
        this._blocksDrawer?.reposition();
        return result;
    }

    bringToFront()
    {
        super.bringToFront();
        this._blocksDrawer?.reposition();
    }

    async minimize()
    {
        await super.minimize();
        this._blocksDrawer?.reposition();
    }

    async maximize()
    {
        await super.maximize();
        this._blocksDrawer?.reposition();
    }

    async _onExpandEditor(event)
    {
        event.preventDefault();
        const targetName = $(event.currentTarget).data('target');
        let editorInstance;
        let title;

        if (targetName === 'evaluate')
        {
            editorInstance = this.evaluateEditor;
            title = "Evaluate Function";
        }
        else if (targetName === 'activationCode')
        {
            editorInstance = this.codeEditor;
            title = "Activation Code";
        }
        else if (targetName === 'onInit')
        {
            editorInstance = this.onInitEditor;
            title = "onInit Code";
        }
        else if (targetName === 'onMessage')
        {
            editorInstance = this.onMessageEditor;
            title = "onMessage Code";
        }

        if (!editorInstance)
            return;

        const content = editorInstance.getValue();

        const dialogContent = '<div class="expanded-cm-host"></div>';

        let expandedEditor;
        let resizeObserver;

        new LADialog({
            title: localizeFormat('LA.effectManager.editTitle', { title }),
            content: dialogContent,
            buttons: {
                save: {
                    label: localize("LA.common.saveAndClose"),
                    icon: '<i class="fas fa-save la-dlg-save-icon"></i>',
                    callback: () =>
                    {
                        editorInstance.setValue(expandedEditor.getValue());
                    }
                }
            },
            default: "save",
            render: (html) =>
            {
                const host = html.find('.expanded-cm-host')[0];
                expandedEditor = CodeMirror(host, {
                    value: content,
                    mode: 'javascript',
                    theme: 'monokai',
                    lineNumbers: true,
                    matchBrackets: true,
                    styleActiveLine: true,
                    indentUnit: 4,
                    smartIndent: true,
                    lineWrapping: false,
                    scrollbarStyle: "native"
                });
                installLancerHints(expandedEditor, targetName);

                const windowEl = html.closest('.window-app, .application')[0];
                resizeObserver = attachEditorResizeObserver(expandedEditor, windowEl);
            },
            close: () =>
            {
                resizeObserver?.disconnect();
            }
        }, {
            width: 800,
            height: 600,
            resizable: true,
            classes: ["dialog", "expanded-editor-dialog", 'lancer-dialog-base', 'lancer-no-title']
        }).render(true);
    }

    async _openItemBrowser(lidInput, pathInput, updatePreview, previewContainer)
    {
        const selectedItem = await openItemBrowserDialog();

        if (!selectedItem)
            return;

        const item = await fromUuid(selectedItem.uuid);
        if (!item)
            return;

        const actions = this._getItemActions(item);

        const selectedPath = await this._showActionSelectionDialog(item.name, actions);
        if (selectedPath === null)
            return;

        lidInput.val(selectedItem.lid);
        pathInput.val(selectedPath);

        await updatePreview();
    }

    async _openActionBrowser(lid, pathInput, updatePreview)
    {
        if (!lid)
        {
            ui.notifications.warn(localize('LA.notify.pleaseSelectAnItemOrDeployableFirst'));
            return;
        }

        let item = null;

        for (const pack of game.packs)
        {
            if (pack.documentName !== "Item")
                continue;

            const index = await pack.getIndex({ fields: ["system.lid", "type", "system.actions", "system.ranks", "system.profiles", "system.trigger"] });
            const entry = index.find(indexEntry => indexEntry.system?.lid === lid);

            if (entry)
            {
                item = await fromUuid(entry.uuid);
                break;
            }
        }

        // Fallback: deployable actor compendiums.
        if (!item)
        {
            for (const pack of game.packs)
            {
                if (pack.documentName !== "Actor")
                    continue;

                const index = await pack.getIndex({ fields: ["system.lid", "type", "system.actions", "system.activation"] });
                const entry = index.find(indexEntry => indexEntry.type === 'deployable' && indexEntry.system?.lid === lid);

                if (entry)
                {
                    item = await fromUuid(entry.uuid);
                    break;
                }
            }
        }

        if (!item)
        {
            ui.notifications.error(localizeFormat('LA.notify.lidNotFound', { lid }));
            return;
        }

        const actions = this._getItemActions(item);

        const selectedPath = await this._showActionSelectionDialog(item.name, actions);

        if (selectedPath !== null)
        {
            pathInput.val(selectedPath);
            await updatePreview();
        }
    }

    _getItemActions(item)
    {
        const actions = [];

        if (item.type === "deployable")
        {
            // Top-level "Activate" itself (empty path matches the activate click).
            actions.push({ name: `${item.name} (Activate)`, path: "", isDefault: true });
            const list = item.system?.actions ?? [];
            list.forEach((action, idx) =>
            {
                const name = action.name || `Action ${idx + 1}`;
                actions.push({ name, path: `actions.${name}` });
            });
            return actions;
        }

        if (item.type === "bond")
        {
            (item.system?.powers ?? []).forEach((power, powerIdx) =>
            {
                const rank = power.master ? ' (Master)' : power.veteran ? ' (Veteran)' : '';
                actions.push({ name: `${power.name || `Power ${powerIdx + 1}`}${rank}`, path: `powers[${powerIdx}]` });
            });
            return actions;
        }

        if (item.type === "npc_feature")
        {
            if (item.system?.trigger)
                actions.push({ name: item.name, path: "", isDefault: true });

            if (item.system?.actions)
            {
                item.system.actions.forEach((action, idx) =>
                {
                    actions.push({ name: action.name || `Action ${idx + 1}`, path: `actions[${idx}]` });
                });
            }
        }
        else
        {
            if (item.system?.ranks)
            {
                item.system.ranks.forEach((rank, rIdx) =>
                {
                    actions.push({ name: `${rank.name || `Rank ${rIdx + 1}`} (Rank ${rIdx + 1})`, path: `ranks[${rIdx}]` });

                    if (rank.actions)
                    {
                        rank.actions.forEach((action, aIdx) =>
                        {
                            actions.push({
                                name: `${action.name || 'Action'} (Rank ${rIdx + 1})`,
                                path: `ranks[${rIdx}].actions[${aIdx}]`
                            });
                        });
                    }
                });
            }

            if (item.system?.profiles)
            {
                item.system.profiles.forEach((profile, pIdx) =>
                {
                    actions.push({
                        name: `${profile.name || `Profile ${pIdx + 1}`} (profile)`,
                        path: `profiles[${pIdx}]`
                    });

                    if (profile.actions)
                    {
                        profile.actions.forEach((action, aIdx) =>
                        {
                            actions.push({
                                name: `${action.name || 'Action'} (Profile: ${profile.name || pIdx + 1})`,
                                path: `profiles[${pIdx}].actions[${aIdx}]`
                            });
                        });
                    }
                });
            }

            if (item.system?.actions)
            {
                item.system.actions.forEach((action, idx) =>
                {
                    actions.push({ name: action.name || `Action ${idx + 1}`, path: `actions[${idx}]` });
                });
            }

            // Frame: core power + frame trait actions.
            if (item.type === "frame")
            {
                const coreSystem = item.system?.core_system;

                if (coreSystem)
                {
                    if (coreSystem.active_name)
                        actions.push({ name: `${coreSystem.active_name} (Core Power)`, path: `core_system` });
                    (coreSystem.active_actions ?? []).forEach((action, idx) =>
                    {
                        actions.push({
                            name: `${action.name || `Active Action ${idx + 1}`} (Core)`,
                            path: `core_system.active_actions[${idx}]`
                        });
                    });
                    (coreSystem.passive_actions ?? []).forEach((action, idx) =>
                    {
                        actions.push({
                            name: `${action.name || `Passive Action ${idx + 1}`} (Core Passive)`,
                            path: `core_system.passive_actions[${idx}]`
                        });
                    });
                }

                (item.system?.traits ?? []).forEach((trait, tIdx) =>
                {
                    actions.push({ name: `${trait.name || `Trait ${tIdx + 1}`} (Trait)`, path: `traits[${tIdx}]` });
                    (trait.actions ?? []).forEach((action, aIdx) =>
                    {
                        actions.push({
                            name: `${action.name || 'Action'} (Trait: ${trait.name || tIdx + 1})`,
                            path: `traits[${tIdx}].actions[${aIdx}]`
                        });
                    });
                });
            }
        }

        if (actions.length === 0)
            actions.push({ name: item.name, path: "", isDefault: true });
        return actions;
    }

    async _showActionSelectionDialog(itemName, actions)
    {
        const content = await renderLATemplate('editor/select-action.html', { itemName, actions });

        return await new Promise((resolve) =>
        {
            const dialog = new LADialog({
                title: localize('LA.dialogTitle.selectAction'),
                content,
                buttons: {
                    noAction: {
                        label: `<i class="fas fa-minus"></i> ${localize("LA.activationManager.noSpecificAction")}`,
                        callback: () => resolve("")
                    },
                    cancel: cancelButton(() => resolve(null))
                },
                render: (html) =>
                {
                    html.find('.action-browser-entry').on('click', (ev) =>
                    {
                        resolve($(ev.currentTarget).data('path'));
                        dialog.close();
                    });
                },
                default: "cancel"
            }, {
                width: 400,
                classes: ["lancer-dialog-base", "lancer-action-browser-dialog", 'lancer-no-title']
            });

            dialog.render(true);
        });
    }

    _getTriggerOptions(selected)
    {
        const help = this._triggerHelp ?? {};
        const hasCancelFn = (triggerKey) => /\w+\s*\(/.test(help[triggerKey] ?? "");

        return TRIGGER_GROUPS.map((group, index) => ({
            index,
            label: localize(group.label),
            items: group.triggers.map(triggerKey => ({
                key: triggerKey,
                label: localize(`LA.triggerName.${triggerKey}`),
                checked: selected.includes(triggerKey),
                cx: hasCancelFn(triggerKey),
                tg: TARGET_CAPABLE_TRIGGERS.has(triggerKey),
                sm: SOURCE_MATCH_TRIGGERS.has(triggerKey)
            }))
        }));
    }

    /**
     * Compile each non-empty code field so a syntax error is reported here
     * instead of surfacing later inside the engine's error boundary.
     * @param {Record<string, any>} formData
     * @returns {string|null} the first field name that failed to compile
     */
    _findSyntaxError(formData)
    {
        const fields = [
            { name: "Evaluate Function", code: formData.evaluate, args: ["triggerType", "triggerData", "reactorToken", "item", "activationName", "api"], async: false },
            { name: "Activation Code", code: formData.activationCode, args: ["triggerType", "triggerData", "reactorToken", "item", "activationName", "api"], async: true },
            { name: "onInit Code", code: formData.onInit, args: ["token", "item", "api"], async: false },
            { name: "onMessage Code", code: formData.onMessage, args: ["triggerType", "data", "reactorToken", "item", "activationName", "api"], async: true }
        ];

        for (const field of fields)
        {
            const code = String(field.code ?? "").trim();
            if (!code)
                continue;

            try
            {
                if (field.async)
                    stringToAsyncFunction(code, field.args, `validate-${field.name}`);
                else
                    stringToFunction(code, field.args, null, `validate-${field.name}`);
            }
            catch (error)
            {
                ui.notifications.error(localizeFormat('LA.notify.labeledError', { label: field.name, error: error.message }));
                return field.name;
            }
        }

        return null;
    }

    async _updateObject(event, formData)
    {
        this._lastSaveOk = false;

        if (this._findSyntaxError(formData))
            return;

        const isGeneral = formData.isGeneral === true;

        const triggers = [];

        for (const [key, value] of Object.entries(formData))
        {
            if (key.startsWith("trigger.") && value)
                triggers.push(key.replace("trigger.", ""));
        }

        for (const entry of String(formData.customTriggers ?? "").split(","))
        {
            const customTrigger = entry.trim();
            if (!customTrigger || triggers.includes(customTrigger))
                continue;
            if (customTrigger.startsWith("onInit"))
                return ui.notifications.error(localizeFormat('LA.notify.customTriggerOnInit', { name: customTrigger }));
            triggers.push(customTrigger);
        }

        const dispositionFilter = [];
        if (formData['dispositionFilter.friendly'])
            dispositionFilter.push('friendly');
        if (formData['dispositionFilter.neutral'])
            dispositionFilter.push('neutral');
        if (formData['dispositionFilter.hostile'])
            dispositionFilter.push('hostile');
        if (formData['dispositionFilter.secret'])
            dispositionFilter.push('secret');

        const isSourceMatch = formData.onlyOnSourceMatch === true || formData.onlyOnSourceMatch === "on";

        if (isGeneral)
        {
            const name = formData.name;
            if (!name)
                return ui.notifications.error(localize('LA.notify.activationNameIsRequiredForGeneralActivations'));

            const newAutomation = {
                triggers: triggers,
                evaluate: formData.evaluate,
                comments: formData.commentsGeneral || "",
                triggerDescription: formData.triggerDescription || "",
                effectDescription: formData.effectDescription || "",
                isReaction: formData.actionType === "Reaction",
                actionType: formData.actionType || "Automation",
                frequency: formData.frequency || "1/Round",
                reminderAudience: formData.reminderAudience || "",
                reminderLine: formData.reminderLine || "",
                reminderButton: formData.reminderButton || "",
                checkReaction: formData.checkReaction === true,
                requireCanProvoke: formData.requireCanProvoke === true,
                checkUsage: formData.checkUsage === true,
                autoActivate: formData.autoActivate === true,
                awaitActivationCompletion: formData.awaitActivationCompletion === true,
                onlyOnSourceMatch: isSourceMatch,
                sceneReactor: formData.sceneReactor || "off",
                sceneId: formData.sceneId || "",
                activationType: formData.activationType || "flow",
                activationMode: formData.activationMode || "instead",
                activationMacro: formData.activationMacro || "",
                activationCode: formData.activationCode || "",
                onInit: formData.onInit || "",
                onMessage: formData.onMessage || "",
                triggerSelf: formData.triggerSelf === true,
                triggerOther: formData.triggerOther === true,
                triggerTarget: formData.triggerTarget === true,
                triggerEnvironment: formData.triggerEnvironment === true,
                outOfCombat: formData.outOfCombat === true,
                dispositionFilter: dispositionFilter.length > 0 ? dispositionFilter : null
            };

            if (formData.workshopId && formData.name === formData.originalName)
                newAutomation.workshopId = formData.workshopId;

            if (newAutomation.workshopId)
            {
                const savedGenerals = getModuleSetting(AutomationManager.SETTING_GENERAL_AUTOMATIONS);
                let staleRemoved = false;

                for (const [otherName, other] of Object.entries(savedGenerals))
                {
                    if (otherName !== name && other?.workshopId === newAutomation.workshopId)
                    {
                        delete savedGenerals[otherName];
                        staleRemoved = true;
                    }
                }

                if (staleRemoved)
                    await game.settings.set(AutomationManager.ID, AutomationManager.SETTING_GENERAL_AUTOMATIONS, savedGenerals);
            }

            const defEntry = getDefaultGeneralAutomationRegistry()[name];
            const subIdx = Number.parseInt(formData.automationIndex);

            if (Array.isArray(defEntry?.reactions) && Number.isFinite(subIdx) && defEntry.reactions[subIdx])
            {
                // Overriding one sub of a grouped default: store in its slot, keep the others on defaults
                const userSaved = getModuleSetting(AutomationManager.SETTING_GENERAL_AUTOMATIONS) || {};
                const existing = userSaved[name];
                const subs = Array.isArray(existing?.reactions) ? existing.reactions : [];
                subs[subIdx] = newAutomation;
                userSaved[name] = { reactions: subs };
                clearScriptCache();
                await game.settings.set(AutomationManager.ID, AutomationManager.SETTING_GENERAL_AUTOMATIONS, userSaved);
            }
            else
                await AutomationManager.saveGeneralAutomation(name, newAutomation);
        }
        else
        {
            const lid = formData.lid;
            if (!lid)
                return ui.notifications.error(localize('LA.notify.itemLidIsRequired'));

            const newAutomation = {
                reactionPath: formData.reactionPath || "",
                triggers: triggers,
                evaluate: formData.evaluate,
                comments: formData.commentsItem || "",
                triggerDescription: formData.triggerDescription || "",
                effectDescription: formData.effectDescription || "",
                isReaction: formData.actionType === "Reaction",
                actionType: formData.actionType || "Automation",
                frequency: formData.frequency || "1/Round",
                reminderAudience: formData.reminderAudience || "",
                reminderLine: formData.reminderLine || "",
                reminderButton: formData.reminderButton || "",
                checkReaction: formData.checkReaction === true,
                requireCanProvoke: formData.requireCanProvoke === true,
                checkUsage: formData.checkUsage === true,
                autoActivate: formData.autoActivate === true,
                awaitActivationCompletion: formData.awaitActivationCompletion === true,
                onlyOnSourceMatch: isSourceMatch,
                sceneReactor: formData.sceneReactor || "off",
                sceneId: formData.sceneId || "",
                activationType: formData.activationType || "flow",
                activationMode: formData.activationMode || "instead",
                activationMacro: formData.activationMacro || "",
                activationCode: formData.activationCode || "",
                onInit: formData.onInit || "",
                onMessage: formData.onMessage || "",
                triggerSelf: formData.triggerSelf === true,
                triggerOther: formData.triggerOther === true,
                triggerTarget: formData.triggerTarget === true,
                triggerEnvironment: formData.triggerEnvironment === true,
                outOfCombat: formData.outOfCombat === true,
                dispositionFilter: dispositionFilter.length > 0 ? dispositionFilter : null
            };

            if (RUNS_ON_CHOICES.includes(formData.runsOn) && formData.runsOn !== 'mech')
                newAutomation.runsOn = formData.runsOn;

            if (formData.workshopId)
                newAutomation.workshopId = formData.workshopId;

            let userAutomations = getModuleSetting(AutomationManager.SETTING_AUTOMATIONS);

            if (!userAutomations[lid])
                userAutomations[lid] = AutomationManager.newSavedItemEntry(lid);

            let index = String(lid) === String(this.object.lid ?? '') ? formData.automationIndex : '';

            if ((index === undefined || index === null || index === "") && newAutomation.workshopId)
            {
                const existing = userAutomations[lid].reactions.findIndex(entry => entry?.workshopId === newAutomation.workshopId);
                if (existing >= 0)
                    index = existing;
            }

            if (index !== undefined && index !== null && index !== "")
            {
                if (userAutomations[lid].reactions[index])
                    userAutomations[lid].reactions[index] = newAutomation;
                else
                    userAutomations[lid].reactions.push(newAutomation);
            }
            else
                userAutomations[lid].reactions.push(newAutomation);

            await game.settings.set(AutomationManager.ID, AutomationManager.SETTING_AUTOMATIONS, userAutomations);
        }

        if (this.object.workshopPreview && String(formData.workshopId || "").includes('/') &&
            (!isGeneral || formData.name === formData.originalName))
        {
            const author = formData.workshopId.split('/')[0];
            await AutomationManager.createFolder(author);
            await AutomationManager.assignToFolder(author, isGeneral ? `general::${formData.name}` : `item::${formData.lid}`);
        }

        this._lastSaveOk = true;
        clearScriptCache();
        foundry.applications.instances.get('reaction-manager-config')?.render();
    }

    /** Like item browser but for deployable actors. Omit lidInput for copy-only mode. */
    async _openDeployableBrowser(lidInput = null, pathInput = null, updatePreview = null)
    {
        await openDeployablePicker({
            onPick: lidInput ? async (entry) =>
            {
                const actor = /** @type {any} */ (await fromUuid(entry.uuid));
                if (!actor)
                    return 'keep-open';

                const actions = this._getItemActions(actor);
                const selectedPath = await this._showActionSelectionDialog(actor.name, actions);

                if (selectedPath === null)
                    return 'keep-open';
                lidInput.val(entry.lid);
                if (pathInput)
                    pathInput.val(selectedPath);
                if (typeof updatePreview === 'function')
                    await updatePreview();
            } : null,
        });
    }

    async _openDocumentBrowser(lidInput, pathInput, updatePreview)
    {
        await openDocumentPicker({
            title: localize('LA.dialogTitle.findActor'),
            documentTypes: ['Actor'],
            onPick: async (entry) =>
            {
                const actor = game.actors.get(entry.id);
                if (!actor)
                    return 'keep-open';

                const selectedPath = await this._showActionSelectionDialog(actor.name, this._getItemActions(actor));
                if (selectedPath === null)
                    return 'keep-open';
                lidInput.val(entry.uuid);
                pathInput.val(selectedPath);
                await updatePreview();
            }
        });
    }
}
