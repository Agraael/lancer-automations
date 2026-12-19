/*global PIXI, libWrapper */

// Side-effect modules (self-wire on import; order preserved)
import "./movement/token-ruler.js";
import "./movement/tactical-distance.js";
import "./movement/iso-elevation-anim.js";
import "./movement/elevation.js";
import { tokenHasMovementTrait } from "./movement/cost-rules.js";
import "./movement/vision-throttle.js";
import "./movement/movement-actions.js";
import "./movement/movement-wheel.js";
import "./tah/action-wheel.js";
import "./tah/status-wheel.js";
import "./clocks/panel.js";
import "./interactive/overlap-picker.js";
import "./interactive/deployable-settings.js";
import "./movement/history.js";
import "./movement/keybindings.js";
import './filters/customFilters.js';
import "./fx/token-ground-shadow.js";
import "./fx/status-cues.js";
import './setup/scene-dim-from-image.js';
import { getModuleSetting } from './tools/settings-utils.js';
import { MODULE_ID } from './tools/constants.js';
import { localize, localizeFormat } from './tools/string-utils.js';
import { htmlToElement } from './tools/dom-utils.js';
import { cancelButton } from './tools/dialog-utils.js';
import './setup/migrations.js';
import './setup/changed-defaults.js';
import "./setup/status-effects.js";
import "./setup/qol-compat.js";
import "./combat/actor-change-hooks.js";
import "./movement/token-move-hooks.js";

// Movement
import {
    _isActiveMoveStackFor, _wipeMoveStack, _advanceMoveStack,
    clearMoveData, undoMoveData, getCumulativeMoveData, getIntentionalMoveData,
    getMovementCap, getMoveDataList, getMovementHistory, isPositionChange,
    initMovementCap, increaseMovementCap, recordBoostCast, recordMovementExtra, hasBoostExtra, getMovementBands, tokenSpeed, _rulerMove
} from "./movement/move-tracking.js";
export { _isActiveMoveStackFor, _wipeMoveStack, _advanceMoveStack, _rulerMove };

// Combat
import { OverwatchAPI } from "./combat/overwatch.js";
import { hideCheck, showHideCard, seenByHostiles } from "./combat/hide-check.js";
import { hiddenFromActor } from "./combat/hidden-targets.js";
import { loseHiddenLine, revealHidden } from "./combat/lose-hidden.js";
import { refreshActionLimits, registerActionLimitsHooks } from "./combat/action-limits.js";
import { initActionCosts } from "./combat/action-costs.js";
import {
    snapTokenCenter, getOccupiedCenters, getHexCenter, pixelToOffset,
    measureGridDistance, neighborKeys, getCellToward
} from "./combat/grid-helpers.js";
import { TerrainAPI } from "./combat/terrain-utils.js";
import { laTokenHeight, laTokenGameplayHeight } from "./tools/token-height.js";
import { isSolidToken, isDifficultTerrainToken, solidTokenTopAt } from "./movement/ground.js";
import { initReinforcements, scheduleReinforcement, getReinforcements, removeReinforcement, updateReinforcement, landReinforcements } from "./combat/reinforcements.js";
import { initReinforcementMarkers } from "./combat/reinforcement-markers.js";
import { initReinforcementSelect } from "./combat/reinforcement-select.js";
import { initReinforcementBar, toggleReinforcementBar } from "./combat/reinforcement-bar.js";
import { openBattleArchive } from "./Battelog/archive-window.js";
import { initReinforcementSheets } from "./combat/reinforcement-sheet.js";
import { initGrappleTether } from "./combat/grapple-tether.js";
import { initLeaveBattlefield, toggleLeaving } from "./combat/leave-battlefield.js";
import { initLeavingRings } from "./fx/leaving-rings.js";
import { initArrivalFx } from "./fx/arrival-fx.js";
import { injectPerFrequencySchemaFields, registerPerFrequencyFlowSteps, initPerFrequencyHooks, onRenderActorSheetPerFrequency, resetPerFrequencyAtTurnStart } from "./combat/per-frequency-tags.js";
import { initActionExtras, resetActionExtras, expireSlotExtras } from "./combat/action-extras.js";

// Vision
import { initVisionFromEdge } from "./vision/visionFromEdge.js";
import { initTokenBlocksVision } from "./vision/tokenBlocksVision.js";
import { initLaWallLos } from "./vision/laWallLos.js";
import { initRayVision } from "./vision/rayVision.js";
import { initSightlines } from "./vision/sightlines.js";
import { initBlindedVision } from "./vision/blindedVision.js";
import { initLancerDetectionModes, hasLineOfSight } from "./vision/lancerDetectionModes.js";
import { smokeZoneGraphics, healCloudGraphics, importTemplateMacroPresets } from "./setup/tmac-presets.js";
import { initVisionDisableOnSelect } from "./vision/vision-disable-on-select.js";
import { initVisibilityBlur } from "./vision/visibility-blur.js";
import { initHoverFade } from "./vision/hover-fade.js";
import { initDragOriginSources } from "./vision/dragOriginSources.js";
import { initDeltaStatusGuard } from "./vision/deltaStatusGuard.js";

// Interactive
import { registerElevTiltKeybindings } from "./interactive/keybindings.js";
import {
    InteractiveAPI,
    startChoiceCard,
    revertMovement, clearMovementHistory,
    getActiveGMId, getTokenOwnerUserId,
    handleManualDeployLink,
    rechargeExtraActionsForActor,
    resetPerRoundExtraActionsForActor,
    resetPerTurnExtraActionsForActor,
    toggleAdvancedMeasure, initAdvancedMeasureAutoClose
} from './interactive/index.js';
import { ExtraConfigAPI, getAutoConsumeDisabled } from "./interactive/extra-config.js";
import { openExtrasDialog } from "./interactive/extras-dialog.js";
import { openExtraConfigDialog } from "./interactive/extra-config-dialog.js";
import { getActorActions, sweepStaleGrants } from "./interactive/deployables.js";
import { deployablesOf, movesOnItsOwn } from "./interactive/deployable-owner.js";

// Activations
import { AutomationManager, stringToAsyncFunction, AutomationConfig } from "./activations/automation-manager.js";
import { runDeprecationScans } from "./setup/deprecations.js";
import { AutomationsAPI } from "./activations/automation-registry.js";
import { loadAutomationTree } from "./automations/load-tree.js";
import { FILES as ITEM_FILES } from "./automations/item/files.js";
import { FILES as EXTRA_FILES } from "./automations/extra/files.js";
import { AutomationPresetsAPI } from "./activations/automation-presets.js";
import { registerUndoSnapshotStep } from "./tah/tape-changes.js";
import { registerModuleFlows, registerFlowStatePersistence,
    bindChatMessageStateInterceptor,
    forceTechHUDStep
} from "./activations/flows.js";
import { registerRerollFlowSteps, initForcedDice } from "./activations/reroll.js";
import { registerInvadeFlowSteps } from "./activations/invade-flow.js";
import { registerDiceFirstFlowSteps } from "./activations/dice-first.js";
import { registerPrepareFlow, usePrepared } from "./activations/prepare-flow.js";
import { bindAfterFxDrain } from "./activations/after-fx.js";
import { playWeaponFxDefault, playBasicAttackFX, loadLwfxKnownIds } from "./weapon-fx/index.js";
import { registerAccDiffTargetButton } from "./activations/accdiff-target-button.js";
import { registerStatRollTargetButton } from "./activations/statroll-target-button.js";
import { registerDamageTargetButton } from "./activations/damage-target-button.js";
import { initFlowQueue } from "./activations/flow-queue.js";
import { initGroupedStatRolls } from "./activations/stat-roll-group.js";
import { initAutoDamage } from "./activations/auto-damage.js";
import { initAutoStruct } from "./activations/auto-struct.js";
import { initCombatBannerFit } from "./tools/combat-banner-fit.js";
import {
    onAttackStep, hitImmunityStep, onHitMissStep, onPreDamageStep, onDamageStep,
    assertAttackTargetsStep, assertDamageTargetsStep,
    onPreStructureStep, onStructureStep, onPreStressStep, onStressStep,
    onTechAttackStep, onTechHitMissStep, onCheckStep,
    stunnedAutoFailStep, onInitCheckStep, onInitAttackStep, onInitTechAttackStep,
    onActivationStep, onInitActivationStep, consumeGenericPrintResourcesStep,
    _buildCancelFn
} from "./activations/flow-steps.js";
import { uplinkHudOpenStep } from "./uplink/live-rolls.js";
import { wrapOverchargeChoice } from "./tools/overcharge-choice.js";
import {
    noBonusDmgInjectStep,
    wrapRollDamageForNoBonusDmg,
    wrapStatRollFlatModifier,
    wrapRollReliable,
    wrapApplySelfHeat,
    wrapUpdateOverchargeActor,
    wrapApplyOverkillHeat,
    wrapExtraActionRecharge,
    wrapShowDamageHUD,
    wrapFreeUseCard,
    bonusDamageMutateStep
} from "./activations/flow-wraps.js";
import { vulnerableApplyStep } from "./bonuses/vulnerable-consume.js";
import { variableSetOnceStep, variableResolveStep } from "./bonuses/variable-damage.js";
import {
    getAutomationItems, checkOnMessageAutomations, _buildStartRelatedFlow,
    handleTrigger, dispatchCustomTrigger, deserializeTriggerData, serializeTriggerData, withReactorFunctions, checkOnInitAutomations,
    processEffectConsumption, isPilotToken, makeSceneReactor
} from "./activations/automation-engine.js";
export { getAutomationItems, checkOnMessageAutomations, _buildStartRelatedFlow, handleTrigger, dispatchCustomTrigger, deserializeTriggerData, serializeTriggerData, withReactorFunctions, makeSceneReactor };
import {
    syncThrowToAccDiffStep,
    syncAccDiffToThrowStep, throwDeployStep, knockbackInjectStep, knockbackDamageStep,
    playInlineAttackFX, playThrowFXIfNeeded, playBasicRangedFXIfNeeded, pullInjectedTagsFromAttack, applyFxItemStub,
    _actorSuppressId, _lwfxSuppressActors, _lwfxForceActors, _lwfxSourceRedirects
} from "./activations/flow-steps-extra.js";
import { laStabilizePrompt, laStabilizeExtras } from "./activations/stabilize-flow.js";

// Bonuses
import {
    EffectsAPI,
    processDurationEffects,
    initCollapseHook,
    runInOnInitTriggerContext,
    applyItemTemplatesToTokens,
    applyActorTemplatesToTokens,
    persistRuntimeStackToTemplate,
} from "./bonuses/flagged-effects.js";
import { onCombatClock, processEncounterEnd, processRoundEntries, processOriginDeparture } from "./bonuses/duration-clock.js";
import { initStatusIconHover } from "./bonuses/status-icon-hover.js";
import { initStatusCounter } from "./bonuses/status-counter.js";
import {
    genericBonusStepDamage,
    getImmunityBonuses,
    getResistanceBonuses,
    getVulnerabilityBonuses,
    getEffectImmunityBonuses,
    initDamageCalcWrapper,
    consumeImmunityUse,
    executeGenericBonusMenu,

    flattenBonuses,
    initConstantStatHooks,
    getConstantBonuses,
    getGlobalBonuses,
    getV3DataBonuses,
    isBonusApplicable,
    mutateDamageWithBonus,
    mutatesBaseDamage,
    genericAccuracyStepAttack,
    genericAccuracyStepTechAttack,
    genericAccuracyStepWeaponAttack,
    genericAccuracyStepStatRoll,
    applyItemBonusTemplatesToTokens,
    applyActorBonusTemplatesToTokens,
    cleanupItemBonusesFromActor,
    cleanupForeignBonusRuntimes,
    registerBonusFrequencyFlowSteps,
    initV3TimedDefenses,
    BonusesAPI
} from "./bonuses/genericBonuses.js";
import { EffectManagerAPI } from "./bonuses/effectManager.js";
import { injectInfectionSchemaField, injectInfectionDamageType, registerInfectionFlows, initInfectionHooks, applyInfection, onRenderActorSheetInfection } from "./bonuses/infection.js";

// Token Action HUD
import { registerTokenStatBarSettings, initTokenStatBar, ExtraBarsAPI, reinjectAutoBarsForActor } from "./tah/tokenStatBar.js";
import { initConsumeFeedback } from "./tah/consume-feedback.js";
import { registerTokenStatHintSettings, initTokenStatHint } from "./tah/tokenStatHint.js";
import { registerIntelSettings, initIntel } from "./tools/intel.js";
import { registerCarouselSettings, initCarousel } from "./carousel/carousel.js";

// FX
import { registerStatusFXSettings, initStatusFX } from "./fx/statusFX.js";
import * as actionFX from "./fx/actionFX.js";
import { installJb2aHooks } from "./fx/jb2a-fallback.js";
import { initDestroyedMeshGuard } from "./fx/destroyedMeshGuard.js";
import { initCombatBoosterMarkerGuard } from "./fx/combatBoosterMarkerGuard.js";

// Tools
import { CompendiumToolsAPI } from "./tools/compendium-tools.js";
import { MiscAPI, isExecutorGM } from "./tools/misc-tools.js";
import { DowntimeAPI } from "./tools/downtime.js";
import { initDowntimeItems } from "./tools/downtime-item.js";
import { RestAPI } from "./tools/rest.js";
import { ScanAPI, registerScanFlowSteps } from "./tools/scan.js";
import { V3DataAPI } from "./tools/v3-data.js";
import { itemAttachmentChips } from "./bonuses/status-tooltip.js";
import { FlagsAPI, getLAFlag, getLAFlags } from "./tools/flag-utils.js";
import { LAAuras, AurasAPI } from "./tools/aura.js";
import { preWreck, canvasReadyWreck, tileHUDButton, initWreckTokenConfig, registerStackViewerTokens, updateWreckCover } from "./tools/wreck.js";
import { isTemplateActor, TemplateActorsAPI } from "./tools/template-actors.js";
import { WorldClocksAPI } from "./tools/world-clocks.js";
import { initAutoFocus, registerCardFocusFlags } from "./tools/auto-focus.js";
import { dedupeWorldSettings } from "./setup/settings-dedupe.js";

// Setup
import { injectDisabledSchemaField, registerDisabledFlowSteps, registerPermanentStatusFlowSteps, onRenderActorSheet, onRenderItemSheet, ItemDisabledAPI, registerExtraTrackableAttributes, registerMeleeCoverFix, patchStatRollCardTemplate, initCustomFlowDispatch, registerUseAmmoFlow, repairLCPData, registerLcpFixesReminder, TriggerUseAmmoFlow, wrapInitTechAttackData, wrapInitAttackData, wrapSetDamageTags, registerNonTechAttackStep } from "./setup/lancer-modif.js";
import { registerSettingsMenus, LancerAutomationsConfig } from "./setup/settingsMenus.js";
import { registerSettings, getBoostOfferMode } from "./setup/settings-register.js";
import { registerTourBootstrap, startConfigTour, startActivationManagerTour } from "./setup/tour.js";
import { registerOnboardingBootstrap } from "./setup/settings-onboarding.js";
import { registerIsoSettings, getIsoProvider, isoLabelTransform } from "./setup/iso-settings.js";
import { checkCompatibility } from "./setup/checkCompatibility.js";

// Socket
import { initSocket, setTokenFlag, unsetTokenFlag, asOwner } from "./socket.js";
export { socketRequestWithAck, setTokenFlag, unsetTokenFlag } from "./socket.js";

// Utils
import {
    LANCER_ACTOR_TYPES,
    isLancerActor,
    hasMechStats,
    hasReaction,
    isTokenInCombat,
    isTokenVisible,
    isCombatant,
    isCurrentTurnActive,
    hasTurnAvailable,
    endRemovedTurn,
} from "./utils/lancer-token.js";

// Integrations / Alt-struct / Tests
import { injectBarToggles } from "./integrations/alt-sheets-flags.js";
import { injectNpcDeployables } from "./interactive/npc-sheet-deployables.js";
import { injectSheetClockPins, repaintSheetClockPins } from "./interactive/sheet-clock-pins.js";
import { reapplyIsometricTileTab } from "./integrations/isometric-tile-tab.js";
import { registerAltStructFlowSteps, initAltStructReady } from "./alt-struct/index.js";
import { CardStackTests } from "../tests/card-stack.js";
import { MovementCapTests } from "../tests/movement-cap.js";
import { FlowQueueTests } from "../tests/flow-queue.js";
import { StructStressTests } from "../tests/struct-stress.js";
import { V3LimitsTests } from "../tests/v3-limits.js";
import { LADialog } from "./tools/la-dialog.js";
import { resetItemSetup, resetActorSetup, resetChangedSetups, confirmSetupReset } from "./activations/setup-reset.js";
import { preloadLATemplates, renderLATemplateSync } from "./tools/template-utils.js";

// Eager registrations (all imports above evaluate first)
registerAccDiffTargetButton();
registerStatRollTargetButton();
registerDamageTargetButton();

initLancerDetectionModes();

let deployableConnectionsGraphic = null;
let _hoverConnectionToken = null;
let _hoverConnectionTicker = null;
let _hoverConnectionLinks = { deployables: [], partners: [] };
let _dashOffset = 0;

function _drawDashedLine(graphics, x1, y1, x2, y2, dashLength = 8, spaceLength = 14, offset = 0)
{
    const deltaX = x2 - x1;
    const deltaY = y2 - y1;
    const dist = Math.hypot(deltaX, deltaY);

    if (dist <= 0)
        return;

    const unitX = deltaX / dist;
    const unitY = deltaY / dist;
    const period = dashLength + spaceLength;
    const norm = ((offset % period) + period) % period;
    let traveled = -norm;

    while (traveled < dist)
    {
        const dashStart = Math.max(0, traveled);
        const dashEnd = Math.min(dist, traveled + dashLength);

        if (dashEnd > dashStart)
        {
            graphics.moveTo(x1 + unitX * dashStart, y1 + unitY * dashStart);
            graphics.lineTo(x1 + unitX * dashEnd, y1 + unitY * dashEnd);
        }

        traveled += period;
    }
}



// drop Lancer's Math.max(1, size) so 0.5-size tokens stick instead of reverting
function patchHalfSizeTokens()
{
    const docClass = /** @type {any} */ (CONFIG.Token.documentClass);
    if (!docClass)
        return;

    docClass.prototype._preCreate = async function (...[data, options, user])
    {
        const self = /** @type {any} */ (this);

        if (isLancerActor(self.actor)
            && game.settings.get(game.system.id, 'automationOptions')?.token_size
            && !self.getFlag(game.system.id, 'manual_token_size'))
        {
            const rawSize = self.actor?.system?.size;
            const newSize = typeof rawSize === 'number' && rawSize > 0 ? rawSize : 1;
            /** @type {Record<string, number>} */
            const updates = { width: newSize, height: newSize };

            // hex bbox isn't square; pointy and flat orientations need different offsets
            if (newSize < 1 && canvas?.grid)
            {
                const gridSize = canvas.grid.size;
                const gridType = canvas.grid.type;
                const HEX_ASPECT = 2 / Math.sqrt(3);
                const isPointy = (gridType === 2 || gridType === 3);
                const isFlat = (gridType === 4 || gridType === 5);
                const bboxWidth = isFlat ? gridSize * HEX_ASPECT : gridSize;
                const bboxHeight = isPointy ? gridSize * HEX_ASPECT : gridSize;

                const cellCenter = canvas.grid.getCenterPoint
                    ? canvas.grid.getCenterPoint({ x: self.x + bboxWidth / 2, y: self.y + bboxHeight / 2 })
                    : { x: self.x + gridSize / 2, y: self.y + gridSize / 2 };

                updates.x = cellCenter.x - (newSize * bboxWidth) / 2;
                updates.y = cellCenter.y - (newSize * bboxHeight) / 2;
            }

            self.updateSource(updates);
        }

        // skip Lancer's _preCreate (it has Math.max(1))
        const grandparent = /** @type {any} */ (TokenDocument.prototype);
        return grandparent._preCreate.call(this, data, options, user);
    };

    docClass.prototype._onRelatedUpdate = function (update, options)
    {
        // skip Lancer's _onRelatedUpdate (it has Math.max(1))
        const grandparent = /** @type {any} */ (TokenDocument.prototype);
        grandparent._onRelatedUpdate.call(this, update, options);
        const self = /** @type {any} */ (this);

        if (isLancerActor(self.actor)
            && game.settings.get(game.system.id, 'automationOptions')?.token_size
            && !self.getFlag(game.system.id, 'manual_token_size'))
        {
            const rawSize = self.actor?.system?.size;
            const newSize = typeof rawSize === 'number' && rawSize > 0 ? rawSize : undefined;

            if (self.isOwner && self.id && newSize !== undefined
                && (self.width !== newSize || self.height !== newSize))

                self.update({ width: newSize, height: newSize });

        }
    };

    console.log('lancer-automations | Patched token sizing to allow 0.5-size tokens');
}


function insertModuleFlowSteps(flowSteps, flows)
{
    flowSteps.set('lancer-automations:onAttack', onAttackStep);
    flowSteps.set('lancer-automations:hitImmunity', hitImmunityStep);
    flowSteps.set('lancer-automations:onHitMiss', onHitMissStep);
    flowSteps.set('lancer-automations:onPreDamage', onPreDamageStep);
    flowSteps.set('lancer-automations:onDamage', onDamageStep);
    flowSteps.set('lancer-automations:assertAttackTargets', assertAttackTargetsStep);
    flowSteps.set('lancer-automations:assertDamageTargets', assertDamageTargetsStep);
    flowSteps.set('lancer-automations:bonusDamageMutate', bonusDamageMutateStep);
    flowSteps.set('lancer-automations:onPreStructure', onPreStructureStep);
    flowSteps.set('lancer-automations:onStructure', onStructureStep);
    flowSteps.set('lancer-automations:onPreStress', onPreStressStep);
    flowSteps.set('lancer-automations:onStress', onStressStep);
    flowSteps.set('lancer-automations:onTechAttack', onTechAttackStep);
    flowSteps.set('lancer-automations:onTechHitMiss', onTechHitMissStep);
    flowSteps.set('lancer-automations:onCheck', onCheckStep);
    flowSteps.set('lancer-automations:onActivation', onActivationStep);
    flowSteps.set('lancer-automations:consumeGenericPrintResources', consumeGenericPrintResourcesStep);
    flowSteps.set('lancer-automations:onInitActivation', onInitActivationStep);
    flowSteps.set('lancer-automations:onInitCheck', onInitCheckStep);
    flowSteps.set('lancer-automations:stunnedAutoFail', stunnedAutoFailStep);
    flowSteps.set('lancer-automations:onInitAttack', onInitAttackStep);
    flowSteps.set('lancer-automations:onInitTechAttack', onInitTechAttackStep);
    flowSteps.set('lancer-automations:knockbackInject', knockbackInjectStep);
    flowSteps.set('lancer-automations:knockbackDamage', knockbackDamageStep);
    flowSteps.set('lancer-automations:noBonusDmgInject', noBonusDmgInjectStep);
    flowSteps.set('lancer-automations:vulnerableApply', vulnerableApplyStep);
    flowSteps.set('lancer-automations:variableSetOnce', variableSetOnceStep);
    flowSteps.set('lancer-automations:variableResolve', variableResolveStep);
    flowSteps.set('lancer-automations:pullInjectedTagsFromAttack', pullInjectedTagsFromAttack);
    flowSteps.set('lancer-automations:stubBasicAttackItemForFx', playInlineAttackFX);
    flowSteps.set('lancer-automations:applyFxItemStub', applyFxItemStub);
    flowSteps.set('lancer-automations:playThrowFXIfNeeded', playThrowFXIfNeeded);
    flowSteps.set('lancer-automations:playBasicRangedFXIfNeeded', playBasicRangedFXIfNeeded);
    flowSteps.set('lancer-automations:playWeaponFxDefault', playWeaponFxDefault);
    flowSteps.set('lancer-automations:throwDeploy', throwDeployStep);
    flowSteps.set('lancer-automations:syncThrowToAccDiff', syncThrowToAccDiffStep);
    flowSteps.set('lancer-automations:syncAccDiffToThrow', syncAccDiffToThrowStep);

    flowSteps.set('lancer-automations:genericAccuracyStepAttack', genericAccuracyStepAttack);
    flowSteps.set('lancer-automations:genericAccuracyStepTechAttack', genericAccuracyStepTechAttack);
    flowSteps.set('lancer-automations:genericAccuracyStepWeaponAttack', genericAccuracyStepWeaponAttack);
    flowSteps.set('lancer-automations:genericAccuracyStepStatRoll', genericAccuracyStepStatRoll);
    flowSteps.set('lancer-automations:genericBonusStepDamage', genericBonusStepDamage);

    flowSteps.set('lancer-automations:forceTechHUD', forceTechHUDStep);
    flowSteps.set('lancer-automations:uplinkHudOpen', uplinkHudOpenStep);

    flows.get('BasicAttackFlow')?.insertStepBefore('showAttackHUD', 'lancer-automations:genericAccuracyStepAttack');
    flows.get('TechAttackFlow')?.insertStepBefore('showAttackHUD', 'lancer-automations:genericAccuracyStepTechAttack');
    flows.get('TechAttackFlow')?.insertStepBefore('showAttackHUD', 'lancer-automations:forceTechHUD');
    flows.get('WeaponAttackFlow')?.insertStepBefore('showAttackHUD', 'lancer-automations:genericAccuracyStepWeaponAttack');

    flows.get('BasicAttackFlow')?.insertStepAfter('initAttackData', 'lancer-automations:onInitAttack');
    flows.get('WeaponAttackFlow')?.insertStepAfter('initAttackData', 'lancer-automations:onInitAttack');
    flows.get('TechAttackFlow')?.insertStepAfter('initTechAttackData', 'lancer-automations:onInitTechAttack');

    flows.get('StatRollFlow')?.insertStepBefore('showStatRollHUD', 'lancer-automations:genericAccuracyStepStatRoll');

    flows.get('DamageRollFlow')?.insertStepBefore('showDamageHUD', 'lancer-automations:genericBonusStepDamage');

    flows.get('BasicAttackFlow')?.insertStepBefore('showAttackHUD', 'lancer-automations:uplinkHudOpen');
    flows.get('WeaponAttackFlow')?.insertStepBefore('showAttackHUD', 'lancer-automations:uplinkHudOpen');
    flows.get('TechAttackFlow')?.insertStepBefore('showAttackHUD', 'lancer-automations:uplinkHudOpen');
    flows.get('StatRollFlow')?.insertStepBefore('showStatRollHUD', 'lancer-automations:uplinkHudOpen');
    flows.get('DamageRollFlow')?.insertStepBefore('showDamageHUD', 'lancer-automations:uplinkHudOpen');

    // mirror LA's throw choice into v3's native thrown flag (so the HUD opens with it ticked)
    flows.get('WeaponAttackFlow')?.insertStepAfter('lancer-automations:onInitAttack', 'lancer-automations:syncThrowToAccDiff');
    // mirror back: if the user ticks Thrown in the HUD, drive LA's throwDeploy step
    flows.get('WeaponAttackFlow')?.insertStepAfter('showAttackHUD', 'lancer-automations:syncAccDiffToThrow');
    flows.get('WeaponAttackFlow')?.insertStepAfter('showAttackHUD', 'lancer-automations:onAttack');
    flows.get('BasicAttackFlow')?.insertStepAfter('showAttackHUD', 'lancer-automations:onAttack');

    flows.get('WeaponAttackFlow')?.insertStepAfter('rollAttacks', 'lancer-automations:hitImmunity');
    flows.get('WeaponAttackFlow')?.insertStepAfter('lancer-automations:hitImmunity', 'lancer-automations:onHitMiss');
    flows.get('WeaponAttackFlow')?.insertStepAfter('lancer-automations:onHitMiss', 'lancer-automations:throwDeploy');

    flows.get('BasicAttackFlow')?.insertStepAfter('rollAttacks', 'lancer-automations:hitImmunity');
    flows.get('BasicAttackFlow')?.insertStepAfter('lancer-automations:hitImmunity', 'lancer-automations:onHitMiss');
    flows.get('BasicAttackFlow')?.insertStepAfter('printAttackCard', 'lancer-automations:stubBasicAttackItemForFx');
    flows.get('BasicAttackFlow')?.insertStepAfter('lancer-automations:stubBasicAttackItemForFx', 'lancer-automations:playThrowFXIfNeeded');
    flows.get('BasicAttackFlow')?.insertStepAfter('lancer-automations:playThrowFXIfNeeded', 'lancer-automations:applyFxItemStub');
    flows.get('BasicAttackFlow')?.insertStepAfter('lancer-automations:applyFxItemStub', 'lancer-automations:playBasicRangedFXIfNeeded');
    flows.get('BasicAttackFlow')?.insertStepAfter('lancer-automations:applyFxItemStub', 'lancer-automations:playWeaponFxDefault');
    flows.get('WeaponAttackFlow')?.insertStepAfter('printAttackCard', 'lancer-automations:playThrowFXIfNeeded');
    flows.get('WeaponAttackFlow')?.insertStepAfter('lancer-automations:playThrowFXIfNeeded', 'lancer-automations:playWeaponFxDefault');

    flows.get('TechAttackFlow')?.insertStepAfter('showAttackHUD', 'lancer-automations:onTechAttack');
    flows.get('TechAttackFlow')?.insertStepAfter('rollAttacks', 'lancer-automations:onTechHitMiss');

    // anchor onDamage/knockbackDamage after whichever of crit/normal actually ran
    const damageFlow = flows.get('DamageRollFlow');

    if (damageFlow?.steps)
    {
        const critIdx = damageFlow.steps.indexOf('rollCritDamage');
        const normIdx = damageFlow.steps.indexOf('rollNormalDamage');
        const anchorIdx = Math.max(critIdx, normIdx);

        if (anchorIdx >= 0)
            damageFlow.steps.splice(anchorIdx + 1, 0, 'lancer-automations:onDamage', 'lancer-automations:knockbackDamage');

        // rollReliable is the step that copies the HUD's bonus rows into the flow state.
        const reliableIdx = damageFlow.steps.indexOf('rollReliable');
        if (reliableIdx >= 0)
            damageFlow.steps.splice(reliableIdx + 1, 0, 'lancer-automations:bonusDamageMutate');
    }

    flows.get('DamageRollFlow')?.insertStepBefore('setDamageTags', 'lancer-automations:pullInjectedTagsFromAttack');
    flows.get('DamageRollFlow')?.insertStepBefore('showDamageHUD', 'lancer-automations:knockbackInject');
    flows.get('DamageRollFlow')?.insertStepBefore('showDamageHUD', 'lancer-automations:noBonusDmgInject');
    flows.get('DamageRollFlow')?.insertStepAfter('showDamageHUD', 'lancer-automations:vulnerableApply');
    flows.get('DamageRollFlow')?.insertStepAfter('showDamageHUD', 'lancer-automations:variableResolve');
    flows.get('DamageRollFlow')?.insertStepBefore('showDamageHUD', 'lancer-automations:variableSetOnce');
    flows.get('DamageRollFlow')?.insertStepBefore('showDamageHUD', 'lancer-automations:onPreDamage');
    flows.get('DamageRollFlow')?.insertStepBefore('showDamageHUD', 'lancer-automations:assertDamageTargets');
    for (const flowName of ['WeaponAttackFlow', 'BasicAttackFlow', 'TechAttackFlow'])
        flows.get(flowName)?.insertStepBefore('showAttackHUD', 'lancer-automations:assertAttackTargets');

    wrapStatRollFlatModifier(flowSteps);
    // knockback-only flows have no damage dice; keep rollReliable from aborting them
    wrapRollReliable(flowSteps);
    wrapRollDamageForNoBonusDmg(flowSteps);
    wrapApplySelfHeat(flowSteps);
    wrapUpdateOverchargeActor(flowSteps);
    wrapApplyOverkillHeat(flowSteps);
    wrapOverchargeChoice(flowSteps);
    wrapShowDamageHUD(flowSteps);
    // Fragment Signal's tech title gets clobbered without this
    wrapInitTechAttackData(flowSteps);
    // preserve caller-supplied title/action/effect on Ram and friends
    wrapInitAttackData(flowSteps);
    wrapSetDamageTags(flowSteps);
    registerNonTechAttackStep(flowSteps, flows);
    wrapExtraActionRecharge(flowSteps, flows);
    wrapFreeUseCard(flowSteps);

    flows.get('StructureFlow')?.insertStepBefore('preStructureRollChecks', 'lancer-automations:onPreStructure');
    flows.get('StructureFlow')?.insertStepAfter('rollStructureTable', 'lancer-automations:onStructure');
    flows.get('OverheatFlow')?.insertStepBefore('preOverheatRollChecks', 'lancer-automations:onPreStress');
    flows.get('OverheatFlow')?.insertStepAfter('rollOverheatTable', 'lancer-automations:onStress');
    flows.get('StructureFlow')?.insertStepBefore('preStructureRollChecks', 'lancer-automations:uplinkHudOpen');
    flows.get('OverheatFlow')?.insertStepBefore('preOverheatRollChecks', 'lancer-automations:uplinkHudOpen');

    flows.get('StatRollFlow')?.insertStepBefore('lancer-automations:genericAccuracyStepStatRoll', 'lancer-automations:onInitCheck');
    flows.get('StatRollFlow')?.insertStepBefore('rollCheck', 'lancer-automations:stunnedAutoFail');
    flows.get('StatRollFlow')?.insertStepAfter('rollCheck', 'lancer-automations:onCheck');

    flows.get('ActivationFlow')?.insertStepAfter('printActionUseCard', 'lancer-automations:onActivation');
    flows.get('SimpleActivationFlow')?.insertStepAfter('printActionUseCard', 'lancer-automations:onActivation');
    flows.get('SystemFlow')?.insertStepAfter('printSystemCard', 'lancer-automations:onActivation');
    flows.get('TalentFlow')?.insertStepAfter('printTalentCard', 'lancer-automations:onActivation');
    flows.get('CoreActiveFlow')?.insertStepAfter('printActionUseCard', 'lancer-automations:onActivation');
    flows.get('OverchargeFlow')?.insertStepAfter('printOverchargeCard', 'lancer-automations:onActivation');
    flows.get('StabilizeFlow')?.insertStepAfter('printStabilizeResult', 'lancer-automations:onActivation');
    flows.get('BondPowerFlow')?.insertStepAfter('printPowerCard', 'lancer-automations:onActivation');

    // sit before applySelfHeat where it exists; Talent/SimpleActivation have no consumption step
    flows.get('ActivationFlow')?.insertStepAfter('initActivationData', 'lancer-automations:onInitActivation');
    flows.get('CoreActiveFlow')?.insertStepAfter('initActivationData', 'lancer-automations:onInitActivation');
    flows.get('SystemFlow')?.insertStepAfter('initSystemUseData', 'lancer-automations:onInitActivation');
    flows.get('TalentFlow')?.insertStepBefore('printTalentCard', 'lancer-automations:onInitActivation');
    flows.get('BondPowerFlow')?.insertStepAfter('initPowerData', 'lancer-automations:onInitActivation');
    flows.get('SimpleActivationFlow')?.insertStepBefore('printActionUseCard', 'lancer-automations:onInitActivation');
    // Overcharge/Stabilize have no init step; put it at the start so they stay cancellable
    flows.get('OverchargeFlow')?.insertStepBefore('initOverchargeData', 'lancer-automations:onInitActivation');
    flows.get('StabilizeFlow')?.insertStepBefore('initializeStabilize', 'lancer-automations:onInitActivation');

}

function openResetMovementDialog(token)
{
    if (!token)
        return;
    new LADialog({
        title: localizeFormat('LA.dialogTitle.movementHistoryFor', { name: token.name }),
        content: renderLATemplateSync('main/movement-history.html', {
            title: localize('LA.movement.historyTitle'),
            name: token.name,
            prompt: localize('LA.movement.historyPrompt'),
        }),
        buttons: {
            revertOne: {
                icon: '<i class="fas fa-step-backward"></i>',
                label: localize("LA.movement.revertLastMove"),
                callback: () => revertMovement(token)
            },
            clear: {
                icon: '<i class="fas fa-trash"></i>',
                label: localize("LA.movement.resetHistory"),
                callback: () => clearMovementHistory(token, false)
            },
            revert: {
                icon: '<i class="fas fa-undo-alt"></i>',
                label: localize("LA.movement.resetAndRevertAll"),
                callback: () => clearMovementHistory(token, true)
            },
            cancel: cancelButton()
        },
        default: "clear"
    }, {
        classes: ["lancer-dialog-base", "lancer-no-title"],
        width: 400,
        height: 300
    }).render(true);
}

Hooks.on('init', () =>
{
    console.log('lancer-automations | Init');
    preloadLATemplates();
    initDowntimeItems(); // Downtime activity item sub-type + sheet
    registerSettings();
    registerStatusFXSettings(); // StatusFX settings + config menu
    registerSettingsMenus(); // Grouped Activations / Combat / Deployables menus
    registerOnboardingBootstrap(); // Setup wizard (runs before the tour)
    registerLcpFixesReminder();
    registerTourBootstrap();
    registerTokenStatBarSettings(); // Custom token stat bar (standalone setting)
    registerTokenStatHintSettings(); // Hover stat-hint popup
    registerIntelSettings();
    initIntel();
    registerCarouselSettings();
    registerIsoSettings(); // Isometric-perspective compat toggles
    registerFlowStatePersistence();
    registerCardFocusFlags();

    initVisionFromEdge();
    initRayVision(); // Lancer-style vision: spawn perimeter vision sources for flagged tokens
    initTokenBlocksVision(); // Per-token "Blocks Line of Sight" flag + Bulwark status auto-blocking
    initLaWallLos(); // Per-wall "Blocks LA Line of Sight" flag: LA-only mirror edges
    initSightlines(); // B1 sightline rays + attack-card hover takeover from THT
    initBlindedVision(); // Blinded status clamps the token's sight to one space
    registerActionLimitsHooks();
    initVisionDisableOnSelect();
    initVisibilityBlur();
    initHoverFade();
    initDragOriginSources();
    initDeltaStatusGuard();
    initDestroyedMeshGuard();
    initCombatBoosterMarkerGuard();
    injectDisabledSchemaField();
    injectInfectionSchemaField();

    if (getModuleSetting('enableInfectionDamageIntegration'))
    {
        injectInfectionDamageType(); // Add "Infection" to DamageField choices
        document.body.classList.add('la-infection-damage');
    }

    injectPerFrequencySchemaFields();
    patchStatRollCardTemplate();

    registerElevTiltKeybindings(); // Rebindable Q/E elevation + W/S line tilt
    game.keybindings.register(MODULE_ID,'resetMovement', {
        name: 'LA.keybindings.resetMovement.name',
        hint: 'LA.keybindings.resetMovement.hint',
        editable: [{ key: 'KeyH' }],
        onDown: () =>
        {
            const token = canvas.tokens?.controlled[0];

            if (!token)
            {
                ui.notifications.warn(localize('LA.notify.pleaseSelectATokenFirst'));
                return;
            }

            openResetMovementDialog(token);
        },
        precedence: CONST.KEYBINDING_PRECEDENCE.NORMAL
    });
    // No onDown: the card owns focus, so targeting-ui.js reads this binding from its own listener.
    game.keybindings.register(MODULE_ID,'cardTargeting', {
        name: 'LA.keybindings.cardTargeting.name',
        hint: 'LA.keybindings.cardTargeting.hint',
        editable: [{ key: 'KeyT', modifiers: ['Control'] }],
    });
    game.keybindings.register(MODULE_ID,'advancedMeasure', {
        name: 'LA.keybindings.advancedMeasure.name',
        hint: 'LA.keybindings.advancedMeasure.hint',
        editable: [{ key: 'KeyR', modifiers: ['Shift'] }],
        onDown: () =>
        {
            toggleAdvancedMeasure();
            return true;
        },
        precedence: CONST.KEYBINDING_PRECEDENCE.NORMAL
    });
});


// Replace Lancer's core auto-consume step so opt-out items never commit the disabled fields.
function wrapAutoConsumeOptOut(flowSteps)
{
    const original = flowSteps.get('updateItemAfterAction');
    if (typeof original !== 'function')
        return;
    flowSteps.set('updateItemAfterAction', async function laReplacedUpdateItemAfterAction(state)
    {
        const item = state?.item;
        if (!item)
            return original.call(this, state);

        const disabled = getAutoConsumeDisabled(item);
        if (!disabled.size)
            return original.call(this, state);

        let captured = null;
        const realUpdate = item.update.bind(item);

        item.update = async (data) =>
        {
            captured = data;
            return item;
        };

        try
        {
            await original.call(this, state);
        }
        finally
        {
            item.update = realUpdate;
        }

        if (!captured?.system)
            return true;

        const sys = { ...captured.system };
        if (disabled.has('uses'))
            delete sys.uses;
        if (disabled.has('loading'))
            delete sys.loaded;
        if (disabled.has('charged'))
            delete sys.charged;
        if (disabled.has('reserveUsed'))
            delete sys.used;

        if (Object.keys(sys).length)
        {
            try
            {
                await realUpdate({ system: sys });
            }
            catch (err)
            {
                console.warn('lancer-automations | auto-consume filtered update failed:', err);
            }
        }

        return true;
    });
}

Hooks.on("lancer.registerFlows", (flowSteps, flows) =>
{
    flowSteps.set('renderStabilizePrompt', laStabilizePrompt);
    flowSteps.set('lancer-automations:stabilizeExtras', laStabilizeExtras);

    try
    {
        flows.get('StabilizeFlow')?.insertStepAfter('applyStabilizeUpdates', 'lancer-automations:stabilizeExtras');
    }
    catch (e)
    {
        console.warn('lancer-automations | could not insert stabilizeExtras step:', e);
    }

    registerModuleFlows(flowSteps, flows);
    registerUndoSnapshotStep(flowSteps, flows);
    insertModuleFlowSteps(flowSteps, flows);
    wrapAutoConsumeOptOut(flowSteps);
    registerAltStructFlowSteps(flowSteps, flows);
    registerDisabledFlowSteps(flowSteps, flows); // Item Disabled system
    registerPermanentStatusFlowSteps(flowSteps, flows); // Permanent statuses survive Full Repair
    registerMeleeCoverFix(flowSteps, flows);
    registerUseAmmoFlow(flowSteps, flows); // Ammo flow
    registerInfectionFlows(flowSteps, flows); // Infection flow + stabilize/repair clearing
    registerBonusFrequencyFlowSteps(flowSteps, flows);
    registerRerollFlowSteps(flowSteps, flows); // onRoll trigger + reroll/changeRoll
    registerInvadeFlowSteps(flowSteps, flows);
    registerDiceFirstFlowSteps(flowSteps, flows);
    registerPrepareFlow(flowSteps, flows);
    registerScanFlowSteps(flowSteps, flows); // Override v3's printScanCard + post-process journal
});


// lancer-alternative-sheets reads prototypeToken on null compendium actors; resolve them here
function patchFromUuidSyncForCompendiumActors()
{
    if (typeof globalThis.fromUuidSync !== 'function')
        return;

    const original = /** @type {any} */ (globalThis.fromUuidSync);
    if (original._laCompendiumPatched)
        return;

    const patched = function (uuid, ...rest)
    {
        const result = original.call(this, uuid, ...rest);
        if (result || typeof uuid !== 'string' || !/^Actor\.[A-Za-z0-9]+$/.test(uuid))
            return result;

        const id = uuid.split('.').pop();

        for (const pack of game.packs?.filter(pack => pack.documentName === 'Actor') ?? [])
        {
            const doc = pack.get?.(id);
            if (doc)
                return doc;
        }

        return result;
    };

    patched._laCompendiumPatched = true;
    globalThis.fromUuidSync = patched;
}

Hooks.once('ready', async () =>
{
    setTimeout(bindAfterFxDrain, 0);
    installJb2aHooks();
    actionFX.registerSequencerPresets();
    actionFX.registerWeaponFxAboveTokens();
    loadLwfxKnownIds();
    initAltStructReady();
    patchFromUuidSyncForCompendiumActors();

    // Lancer's renderCombatDock listener does html.find(); v13 hands a raw HTMLElement, so wrap it
    if (typeof libWrapper !== 'undefined')
    {
        try
        {
            libWrapper.register(MODULE_ID,'Hooks.callAll', function (wrapped, hook, ...args)
            {
                if (hook === 'renderCombatDock' && args[1] instanceof HTMLElement)
                    args[1] = $(args[1]);
                return wrapped(hook, ...args);
            }, 'WRAPPER');
        }
        catch (e)
        {
            console.warn('lancer-automations | Could not wrap Hooks.callAll for renderCombatDock fix:', e);
        }

        try
        {
            libWrapper.register(MODULE_ID, 'CONFIG.Combat.documentClass.prototype._manageTurnEvents', function (wrapped, ...args)
            {
                const result = wrapped(...args);
                if (this.previous)
                    this.previous = { ...this.previous };
                return result;
            }, 'WRAPPER');
        }
        catch (e)
        {
            console.warn('lancer-automations | Could not wrap Combat._manageTurnEvents:', e);
        }

        try
        {
            libWrapper.register(MODULE_ID, 'foundry.documents.Combat._onDeleteTokens', function (wrapped, tokens, operation)
            {
                if (operation.pack)
                    return;

                const sceneId = operation.parent.id;
                const deletedIds = new Set(tokens.map(token => token.id));

                for (const combat of game.combats)
                {
                    if (combat.scene && combat.scene.id !== sceneId)
                        continue;

                    const updates = [];
                    const deletions = [];

                    for (const combatant of /** @type {Iterable<any>} */ (combat.combatants))
                    {
                        if (combatant.sceneId !== sceneId || !deletedIds.has(combatant.tokenId))
                            continue;

                        const replacement = operation.replacements?.[combatant.tokenId];
                        if (replacement)
                        {
                            const { primaryId, id } = foundry.utils.parseUuid(replacement);
                            updates.push({ _id: combatant.id, sceneId: primaryId, tokenId: id });
                        }
                        else
                            deletions.push(combatant.id);
                    }

                    if (updates.length)
                        combat.updateEmbeddedDocuments('Combatant', updates);
                    if (deletions.length)
                        endRemovedTurn(combat, deletions).then(() => combat.deleteEmbeddedDocuments('Combatant', deletions));
                }
            }, 'MIXED');
        }
        catch (e)
        {
            console.warn('lancer-automations | Could not wrap Combat._onDeleteTokens:', e);
        }

        // floor the TokenHUD at one grid cell so sub-1x1 tokens don't cram the buttons
        try
        {
            const hudNs = /** @type {any} */ (foundry.applications).hud;
            libWrapper.register(MODULE_ID,'foundry.applications.hud.BasePlaceableHUD.prototype._updatePosition', function (wrapped, position)
            {
                const result = wrapped(position);
                if (!(this instanceof hudNs.TokenHUD))
                    return result;

                try
                {
                    if (!getModuleSetting('tokenStatBar'))
                        return result;
                }
                catch
                {
                    return result;
                }

                const dims = /** @type {any} */ (canvas.dimensions);
                const uiScale = dims?.uiScale ?? 1;
                const gridSize = dims?.size ?? 100;
                const minSize = gridSize / uiScale;

                if (result.width < minSize)
                {
                    result.left -= ((minSize - result.width) / 2) * uiScale;
                    result.width = minSize;
                }

                if (result.height < minSize)
                {
                    result.top -= ((minSize - result.height) / 2) * uiScale;
                    result.height = minSize;
                }

                return result;
            }, 'WRAPPER');
        }
        catch (e)
        {
            console.warn('lancer-automations | Could not wrap TokenHUD _updatePosition:', e);
        }
    }

    // gated on a setting; deferred to 'ready' because registerFlows can fire before LA's init
    if (getModuleSetting('treatGenericPrintAsActivation'))
    {
        const flows = game.lancer?.flows;
        flows?.get('SimpleHTMLFlow')?.insertStepAfter('printGenericHTML', 'lancer-automations:onActivation');
        flows?.get('SimpleHTMLFlow')?.insertStepAfter('lancer-automations:onActivation', 'lancer-automations:consumeGenericPrintResources');
        flows?.get('SendUnknownToChat')?.insertStepAfter('printFeatureCard', 'lancer-automations:onActivation');
        flows?.get('SendUnknownToChat')?.insertStepAfter('lancer-automations:onActivation', 'lancer-automations:consumeGenericPrintResources');
    }

    if (game.lancer?.flowSteps && game.lancer?.flows)
        registerPerFrequencyFlowSteps(game.lancer.flowSteps, game.lancer.flows);

    initCollapseHook();
    initStatusIconHover();
    initStatusCounter();
    initV3TimedDefenses();
    initActionCosts();
    if (game.modules.get('status-halo')?.active && getModuleSetting('statusHalo'))
        ui.notifications.warn(localize('LA.notify.lancerAutomationsTheStatusIconHaloSetting'));

    if (typeof libWrapper !== 'undefined')
    {
        // intercept currentProfile/rangesFor to apply persistent range bonuses from actor flags
        const _ATTACK_TAGS = new Set(['all', 'attack']);

        function _getBaseDamageBonuses(item)
        {
            const actor = item.parent;
            if (!actor || item._laBaseDamageSwapped)
                return null;

            const state = { actor, item, data: {} };

            const bonuses = [
                ...flattenBonuses(getGlobalBonuses(actor)),
                ...getConstantBonuses(actor)
            ].filter(bonus => bonus?.type === 'damage' && mutatesBaseDamage(bonus) && isBonusApplicable(bonus, _ATTACK_TAGS, state));

            return bonuses.length ? bonuses : null;
        }

        // Clone, mutate, then rebuild as real Damage instances so the HUD's derived fields stay fresh.
        function _applyDamageBonusesToArray(baseDamage, bonuses, actor, item)
        {
            const DamageClass = baseDamage[0]?.constructor;
            const damage = baseDamage.map(entry => Object.assign(Object.create(Object.getPrototypeOf(entry)), entry));
            mutateDamageWithBonus({ actor, item, data: { damage } }, bonuses[0]);
            for (const bonus of bonuses.slice(1))
                mutateDamageWithBonus({ actor, item, data: { damage } }, bonus);
            if (!DamageClass || DamageClass === Object)
                return damage;
            return damage.map(entry => new DamageClass({ type: entry.type, val: String(entry.val) }));
        }

        function _getRangeBonuses(item)
        {
            const actor = item.parent;
            if (!actor)
                return null;

            const state = { actor, item, data: {} };

            const bonuses = [
                ...flattenBonuses(getGlobalBonuses(actor)),
                ...getConstantBonuses(actor),
                ...getV3DataBonuses(actor, ['range']).map(row => row.bonus)
            ].filter(bonus => bonus?.type === 'range' && isBonusApplicable(bonus, _ATTACK_TAGS, state));

            return bonuses.length ? bonuses : null;
        }

        function _applyRangeBonusesToArray(baseRange, bonuses)
        {
            const range = baseRange.map(rangeEntry => Object.assign(Object.create(Object.getPrototypeOf(rangeEntry)), rangeEntry));

            for (const bonus of bonuses)
            {
                const rangeType = bonus.rangeType;
                const rangeMode = bonus.rangeMode || 'add';
                const isOverride = rangeMode === 'override';
                const isChange = rangeMode === 'change';
                const amount = Number.parseInt(bonus.val) || 0;

                if (isChange)
                {
                    const RangeClass = range[0]?.constructor;
                    range.length = 0;
                    if (RangeClass && RangeClass !== Object)
                        range.push(new RangeClass({ type: rangeType, val: amount }));
                    else
                        range.push({ type: rangeType, val: amount, icon: `cci-${rangeType.toLowerCase()}`, formatted: `${rangeType} ${amount}` });
                }
                else
                {
                    const existingIdx = range.findIndex(rangeEntry => rangeEntry.type === rangeType);

                    if (existingIdx !== -1)
                    {
                        const entry = range[existingIdx];
                        const current = Number.parseInt(entry.val) || 0;
                        entry.val = isOverride ? amount : (rangeMode === 'at_least' ? Math.max(current, amount) : current + amount);
                    }
                    else if (rangeMode !== 'at_least' || rangeType === 'Threat')
                    {
                        const RangeClass = range[0]?.constructor;
                        if (RangeClass && RangeClass !== Object)
                            range.push(new RangeClass({ type: rangeType, val: amount }));
                        else
                            range.push({ type: rangeType, val: amount, icon: `cci-${rangeType.toLowerCase()}`, formatted: `${rangeType} ${amount}` });
                    }
                }
            }

            return range;
        }

        libWrapper.register(MODULE_ID,'CONFIG.Item.documentClass.prototype.currentProfile',
            function(wrapped)
            {
                const result = wrapped.call(this);
                const rangeBonuses = _getRangeBonuses(this);

                if (rangeBonuses)
                    result.range = _applyRangeBonusesToArray(result.range, rangeBonuses);

                const damageBonuses = Array.isArray(result.damage) && result.damage.length ? _getBaseDamageBonuses(this) : null;
                if (damageBonuses)
                    result.damage = _applyDamageBonusesToArray(result.damage, damageBonuses, this.parent, this);
                return result;
            }, 'WRAPPER');

        // attack HUD uses this to pick Blast/Burst/Cone/Line buttons; route through currentProfile
        libWrapper.register(MODULE_ID,'CONFIG.Item.documentClass.prototype.rangesFor',
            function(wrapped, types)
            {
                if (!_getRangeBonuses(this))
                    return wrapped.call(this, types);

                const filter = new Set(types);
                return this.currentProfile().range.filter(rangeEntry => filter.has(rangeEntry.type));
            }, 'MIXED');

        libWrapper.register(MODULE_ID,'Token.prototype._getVisionSourceData',
            function (wrapped, ...args)
            {
                const data = wrapped(...args);

                if (this.isPreview)
                {
                    const value = getModuleSetting('dragVisionMultiplier');
                    const mode = getModuleSetting('dragVisionMode', 'full');

                    if (mode === 'flat' && value > 0)
                    {
                        const px = this.getLightRadius(value);
                        data.radius = Math.min(data.radius, px);
                        data.lightRadius = Math.min(data.lightRadius, px);
                    }
                    else if (mode === 'ratio' && value < 1)
                    {
                        data.radius *= value;
                        data.lightRadius *= value;
                    }
                }

                return data;
            }, 'WRAPPER');

        // suppress lwfx's per-weapon FX if LA already played one inline (Ram/Grapple/throw)
        libWrapper.register(MODULE_ID,'Macro.prototype.execute',
            function (wrapped, ...args)
            {
                try
                {
                    const flowInfo = this.getFlag?.('lancer-weapon-fx', 'flowInfo');

                    if (flowInfo || this.pack?.startsWith?.('lancer-weapon-fx.'))
                    {
                        const TaggedSequence = actionFX._lwfxTaggedSequence();
                        const scope = args[0] ?? (args[0] = {});

                        if (TaggedSequence && scope.Sequence === undefined)
                            scope.Sequence = TaggedSequence;
                    }

                    if (flowInfo)
                    {
                        const id = _actorSuppressId(flowInfo.sourceToken)
                            ?? _actorSuppressId(flowInfo.sourceToken?.document);

                        if (id && _lwfxForceActors.has(id))
                            _lwfxForceActors.delete(id);
                        else if (id && _lwfxSuppressActors.has(id))
                        {
                            _lwfxSuppressActors.delete(id);
                            return;
                        }

                        const redirectSource = id ? _lwfxSourceRedirects.get(id) : null;

                        if (redirectSource && !redirectSource.destroyed)
                        {
                            _lwfxSourceRedirects.delete(id);
                            flowInfo.sourceToken = redirectSource;
                        }
                    }
                }
                catch
                { /* fall through */ }

                return wrapped.call(this, ...args);
            }, 'MIXED');
    }
});

// Force-refresh token effects so the collapse wrapper catches tokens drawn before our hook was registered.
Hooks.on('canvasReady', () =>
{
    canvas.tokens?.placeables.forEach(token => token.renderFlags?.set({ refreshEffects: true }));

    if (deployableConnectionsGraphic && !deployableConnectionsGraphic.destroyed)
        deployableConnectionsGraphic.destroy();
    deployableConnectionsGraphic = new PIXI.Graphics();
    if (canvas.tokens)
        canvas.tokens.addChild(deployableConnectionsGraphic);
});

function _redrawHoverConnections()
{
    if (!deployableConnectionsGraphic || deployableConnectionsGraphic.destroyed)
        return;
    deployableConnectionsGraphic.clear();
    const token = _hoverConnectionToken;
    if (!token)
        return;
    if (!token.actor?.isOwner)
        return;
    if (!getModuleSetting('showDeployableLines'))
        return;

    deployableConnectionsGraphic.lineStyle(2, 0xffd700, 0.6);

    for (const linked of _hoverConnectionLinks.deployables)
    {
        if (!linked.destroyed)
            _drawDashedLine(deployableConnectionsGraphic, token.center.x, token.center.y, linked.center.x, linked.center.y, 8, 14, _dashOffset);
    }

    if (_hoverConnectionLinks.partners.length)
        deployableConnectionsGraphic.lineStyle(2, 0x4caf50, 0.6);

    for (const partner of _hoverConnectionLinks.partners)
    {
        if (!partner.destroyed)
            _drawDashedLine(deployableConnectionsGraphic, token.center.x, token.center.y, partner.center.x, partner.center.y, 8, 14, _dashOffset);
    }
}

function _resolveHoverConnections(token)
{
    const links = { deployables: [], partners: [] };
    const sourceUuid = token?.actor?.uuid;

    if (!sourceUuid)
        return links;

    const ownerUuidFlag = getLAFlag(token.document,'ownerActorUuid');

    if (ownerUuidFlag)
    {
        const ownerToken = canvas.tokens.placeables.find(candidate => candidate.actor?.uuid === ownerUuidFlag);
        if (ownerToken)
            links.deployables.push(ownerToken);
    }
    else
    {
        links.deployables = canvas.tokens.placeables.filter(candidate =>
            getLAFlag(candidate.document,'ownerActorUuid') === sourceUuid
        );
    }

    const partnerUuids = [];
    const actor = token.actor;
    const pilotUuid = actor?.system?.pilot?.value?.uuid;
    const activeMechUuid = actor?.system?.active_mech?.value?.uuid;

    if (actor?.type === 'mech' && pilotUuid)
        partnerUuids.push(pilotUuid);
    if (actor?.type === 'pilot' && activeMechUuid)
        partnerUuids.push(activeMechUuid);

    for (const uuid of partnerUuids)
    {
        const partner = canvas.tokens.placeables.find(candidate => candidate.actor?.uuid === uuid);
        if (partner)
            links.partners.push(partner);
    }

    return links;
}

Hooks.on('hoverToken', (token, hovered) =>
{
    _hoverConnectionToken = hovered ? token : null;
    _hoverConnectionLinks = _resolveHoverConnections(_hoverConnectionToken);
    _redrawHoverConnections();

    if (_hoverConnectionToken && !_hoverConnectionTicker)
    {
        _hoverConnectionTicker = () =>
        {
            _dashOffset = (_dashOffset - 0.25) % 1000;
            _redrawHoverConnections();
        };

        canvas.app?.ticker?.add(_hoverConnectionTicker);
    }
    else if (!_hoverConnectionToken && _hoverConnectionTicker)
    {
        canvas.app?.ticker?.remove(_hoverConnectionTicker);
        _hoverConnectionTicker = null;
    }
});

// token destroyed mid-hover would otherwise leave a stale line
Hooks.on('deleteToken', () =>
{
    if (deployableConnectionsGraphic && !deployableConnectionsGraphic.destroyed)
        deployableConnectionsGraphic.clear();
});

const userHelpers = new Map();
const userHelperTree = {};

function registerUserHelper(name, value)
{
    if (typeof name !== 'string' || !name)
    {
        console.warn(`lancer-automations | registerUserHelper: invalid name "${name}".`);
        return;
    }

    userHelpers.set(name, value);
    foundry.utils.setProperty(userHelperTree, name, value);
}

function getUserHelper(name)
{
    return userHelpers.get(name) ?? null;
}

const builtinStartups = [];
let automationsRegistered = false;

function registerBuiltinStartup(entry)
{
    builtinStartups.push(entry);
}

async function syncBuiltinStartups()
{
    AutomationManager.builtinStartups = [];
    let persistentScripts = AutomationManager.getStartupScripts();
    let persistentChanged = false;

    if (persistentScripts.some(script => script.id === 'builtin-lasossis-items'))
    {
        persistentScripts = persistentScripts.filter(script => script.id !== 'builtin-lasossis-items');
        persistentChanged = true;
    }

    for (const entry of builtinStartups)
    {
        // Remove any world-saved copy; the builtin registry is the source of truth.
        const persistentIdx = persistentScripts.findIndex(script => script.id === entry.id);

        if (persistentIdx !== -1)
        {
            persistentScripts.splice(persistentIdx, 1);
            persistentChanged = true;
        }

        const settingEnabled = entry.settingKey
            ? (getModuleSetting(entry.settingKey) ?? true)
            : true;

        if (!settingEnabled)
            continue;

        try
        {
            const response = await fetch(`/modules/lancer-automations/${entry.filePath}`);
            const code = await response.text();
            AutomationManager.builtinStartups.push({
                id: entry.id,
                name: entry.name,
                description: entry.description,
                enabled: true,
                code,
                builtin: true
            });
            console.log(`lancer-automations | Registered built-in startup: ${entry.name}`);
        }
        catch (e)
        {
            console.error(`lancer-automations | Failed to load built-in startup "${entry.name}":`, e);
        }
    }

    if (persistentChanged)
        await AutomationManager.saveStartupScripts(persistentScripts);
}

function runStartupScripts(api)
{
    const userScripts = AutomationManager.getStartupScripts();
    const allScripts = [...AutomationManager.builtinStartups, ...userScripts];

    for (const script of allScripts)
    {
        if (!script.enabled)
            continue;

        try
        {
            const fn = stringToAsyncFunction(script.code, ['api'], script.name);
            fn(api);
        }
        catch (e)
        {
            console.error(`lancer-automations | Startup script "${script.name}" failed:`, e);
        }
    }
}

registerBuiltinStartup({
    id: 'builtin-lasossis-personal',
    settingKey: 'enablePersonalStuff',
    name: "LaSossis's Personal Stuff",
    description: localize('LA.main.personalTweaks'),
    filePath: 'startups/personalStuff.js'
});

Hooks.on('ready', async () =>
{
    console.log('lancer-automations | Ready');

    AutomationManager.initialize();
    LAAuras.init();
    reapplyIsometricTileTab();

    game.modules.get(MODULE_ID).api = /** @type {any} */ ({
        ...OverwatchAPI,
        ...AutomationsAPI,
        ...AutomationPresetsAPI,
        ...EffectsAPI,
        ...BonusesAPI,
        ...InteractiveAPI,
        ...MiscAPI,
        ...CompendiumToolsAPI,
        ...EffectManagerAPI,
        ...TerrainAPI,
        ...DowntimeAPI,
        ...ScanAPI,
        ...V3DataAPI,
        ...FlagsAPI,
        ...TemplateActorsAPI,
        ...WorldClocksAPI,
        ...RestAPI,
        ...AurasAPI,
        ...ItemDisabledAPI,
        ...ExtraBarsAPI,
        ...ExtraConfigAPI,
        applyInfection,
        playBasicAttackFX,
        openExtrasDialog,
        openItemLaMenu,
        getItemAttachmentChips: itemAttachmentChips,
        repairLCPData,
        TriggerUseAmmoFlow,
        setTokenFlag,
        unsetTokenFlag,
        asOwner,
        usePrepared,
        startConfigTour,
        startActivationManagerTour,
        clearMoveData,
        undoMoveData,
        getCumulativeMoveData,
        getIntentionalMoveData,
        getMovementHistory,
        getMoveDataList,
        getMovementCap,
        getMovementBands,
        hasMovementTrait: tokenHasMovementTrait,
        isPositionChange,
        tokenSpeed,
        laTokenHeight,
        laTokenGameplayHeight,
        isSolidToken,
        isDifficultTerrainToken,
        updateWreckCover,
        solidTokenTopAt,
        smokeZoneGraphics,
        healCloudGraphics,
        importTemplateMacroPresets,
        increaseMovementCap,
        recordBoostCast,
        recordMovementExtra,
        hasBoostExtra,
        initMovementCap,
        actionFX,
        playBurstFX: actionFX.playBurstFX,
        processEffectConsumption,
        handleTrigger,
        dispatchCustomTrigger,
        isAutomationEnabled: (target) => AutomationManager.isAutomationEnabled(target),
        setAutomationEnabled: (target, enabled) => AutomationManager.setAutomationEnabled(target, enabled),
        toggleAutomation: (target) => AutomationManager.toggleAutomation(target),
        checkOnInitAutomations,
        // LEGACY NAME, kept for user scripts. See the note on AutomationManager.
        checkOnInitReactions: checkOnInitAutomations,
        resetItemSetup,
        resetActorSetup,
        resetChangedSetups,
        isPilotToken,
        registerUserHelper,
        getUserHelper,
        helpers: userHelperTree,
        getActiveGMId,
        getTokenOwnerUserId,
        toggleReinforcementBar,
        openBattleArchive,
        toggleLeaving,
        scheduleReinforcement,
        getReinforcements,
        removeReinforcement,
        updateReinforcement,
        landReinforcements,
        getIsoProvider,
        isoLabelTransform,
        LANCER_ACTOR_TYPES,
        isLancerActor,
        hasMechStats,
        hasReaction,
        isTokenInCombat,
        isTokenVisible,
        isCombatant,
        isCurrentTurnActive,
        hasTurnAvailable,
        hasLineOfSight,
        hideCheck,
        showHideCard,
        seenByHostiles,
        hiddenFromActor,
        loseHiddenLine,
        revealHidden,
        snapTokenCenter,
        getOccupiedCenters,
        getHexCenter,
        pixelToOffset,
        measureGridDistance,
        neighborKeys,
        getCellToward,
        tests: {
            cardStack: CardStackTests,
            movementCap: MovementCapTests,
            flowQueue: FlowQueueTests,
            structStress: StructStressTests,
            v3Limits: V3LimitsTests,
        }
    });
    initSocket();
    initAutoFocus();
    dedupeWorldSettings().catch(error => console.error('lancer-automations | world settings dedupe failed:', error));
    // Refresh every placed token's ruler so free-move trails pick up the actor tier once the api is live.
    for (const token of canvas.tokens?.placeables ?? [])
        token.renderFlags?.set?.({ refreshRuler: true });
    // wait one tick so initFlowQueue ends up the outermost wrap on game.lancer.flowSteps
    setTimeout(initFlowQueue, 0);
    setTimeout(initGroupedStatRolls, 0);
    // after initFlowQueue so the measure auto-close wraps outermost (closes before HUD pulses)
    setTimeout(initAdvancedMeasureAutoClose, 0);

    initLeaveBattlefield();
    initLeavingRings();
    initReinforcements();
    initReinforcementMarkers();
    initReinforcementSelect();
    initReinforcementBar();
    initReinforcementSheets();
    initGrappleTether();
    initArrivalFx();
    await syncBuiltinStartups();
    if (getModuleSetting('enableLaSossisDefault') !== false)
        await loadAutomationTree(game.modules.get(MODULE_ID).api, 'item', 'LA - Item (v2 LCP)', ITEM_FILES);
    if (getModuleSetting('enableLaSossisItems'))
        await loadAutomationTree(game.modules.get(MODULE_ID).api, 'extra', 'LaSossis - Item Extra (v2 LCP)', EXTRA_FILES);
    runStartupScripts(game.modules.get(MODULE_ID).api);
    Hooks.callAll('lancer-automations.ready', game.modules.get(MODULE_ID).api);
    automationsRegistered = true;

    if (isExecutorGM())
    {
        for (const token of canvas.tokens?.placeables ?? [])
            await resetChangedSetups(token);
    }

    runDeprecationScans();

    registerExtraTrackableAttributes();
    initCustomFlowDispatch();

    initStatusFX();
    initTokenStatBar();
    initTokenStatHint();
    initCarousel();
    initConsumeFeedback();
    initAutoDamage();
    initAutoStruct();
    initCombatBannerFit();
    initDamageCalcWrapper();
    initForcedDice();
    if (getModuleSetting('enableInfectionDamageIntegration'))
        initInfectionHooks();
    initConstantStatHooks();
    initActionExtras();
    initPerFrequencyHooks();
    initWreckTokenConfig();
    registerStackViewerTokens();

    if (getModuleSetting('allowHalfSizeTokens'))
        patchHalfSizeTokens();

    checkCompatibility();
});

Hooks.on('renderActorSheet', onRenderActorSheet);
Hooks.on('renderActorSheet', (app, html, data) =>
{
    if (!getModuleSetting('enableInfectionDamageIntegration'))
        return;
    onRenderActorSheetInfection(app, html, data);
});

Hooks.on('renderActorSheet', (app, html) => onRenderActorSheetPerFrequency(app, html));
Hooks.on('renderActorSheet', (app, html) => injectBarToggles(app, html));
Hooks.on('renderActorSheet', (app, html) => injectNpcDeployables(app, html));
Hooks.on('renderActorSheet', (app, html) => injectSheetClockPins(app, html));
Hooks.on(`${MODULE_ID}.worldClocksChanged`, repaintSheetClockPins);
Hooks.on('renderActorSheetV2', (app, html) => injectBarToggles(app, html));
Hooks.on('renderActorSheetV2', (app, html) => onRenderActorSheetPerFrequency(app, html));

Hooks.on('renderItemSheet', onRenderItemSheet);

function _itemIsActive(item)
{
    return !(item?.system?.destroyed || item?.system?.disabled);
}

async function _applyItemTemplatesFromHook(item, tokens)
{
    await runInOnInitTriggerContext(async () =>
    {
        await applyItemTemplatesToTokens(item, tokens);
        await applyItemBonusTemplatesToTokens(item, tokens);
    });
}

async function _applyActorTemplatesFromHook(actor, tokens)
{
    await runInOnInitTriggerContext(async () =>
    {
        await applyActorTemplatesToTokens(actor, tokens);
        await applyActorBonusTemplatesToTokens(actor, tokens);
    });
}

async function _cleanupRuntimesByFilter(actor, filter)
{
    if (!actor)
        return;

    const runtimes = /** @type {any[]} */ (Array.from(actor.effects ?? [])).filter(filter);
    if (!runtimes.length)
        return;

    for (const runtime of runtimes)
    {
        try
        {
            await persistRuntimeStackToTemplate(runtime);
        }
        catch (err)
        {
            console.warn('lancer-automations | charge persist failed:', err);
        }
    }

    try
    {
        await actor.deleteEmbeddedDocuments("ActiveEffect", runtimes.map(runtime => runtime.id));
    }
    catch (err)
    {
        console.warn('lancer-automations | runtime cleanup failed:', err);
    }
}

async function _cleanupItemFromActor(item, actor)
{
    if (!actor)
        return;
    await _cleanupRuntimesByFilter(actor, effect =>
        getLAFlags(effect)?.sourceItemUuid === item.uuid);
    await cleanupItemBonusesFromActor(item, actor);
}

async function _cleanupItemTemplateFromActor(item, actor, templateId)
{
    if (!actor)
        return;
    await _cleanupRuntimesByFilter(actor, effect =>
    {
        const flags = getLAFlags(effect);
        return flags?.sourceItemUuid === item.uuid && flags?.sourceTemplateId === templateId;
    });
}

async function _cleanupActorTemplateFromTokens(actor, templateId)
{
    if (!actor)
        return;

    const tokens = actor.getActiveTokens?.() ?? [];

    for (const token of tokens)
    {
        const target = token.actor;
        if (!target)
            continue;
        await _cleanupRuntimesByFilter(target, effect =>
        {
            const flags = getLAFlags(effect);
            return flags?.sourceActorUuid === actor.uuid && flags?.sourceTemplateId === templateId;
        });
    }
}

Hooks.on('createItem', async (item, _options, _userId) =>
{
    if (!isExecutorGM())
        return;

    const actor = item.parent;
    if (!actor || actor.documentName !== 'Actor')
        return;
    await _applyItemTemplatesFromHook(item, actor.getActiveTokens?.() ?? []);
    if ((getLAFlag(item,'extraBarTemplates') ?? []).length)
        await reinjectAutoBarsForActor(actor);
});

Hooks.on('updateItem', async (item, change, _options, _userId) =>
{
    if (!isExecutorGM())
        return;

    const destroyedChanged = foundry.utils.getProperty(change, 'system.destroyed') !== undefined;
    const disabledChanged = foundry.utils.getProperty(change, 'system.disabled') !== undefined;

    if (!destroyedChanged && !disabledChanged)
        return;

    const actor = item.parent;
    if (!actor || actor.documentName !== 'Actor')
        return;
    if (_itemIsActive(item))
        await _applyItemTemplatesFromHook(item, actor.getActiveTokens?.() ?? []);
    else
        await _cleanupItemFromActor(item, actor);
});

Hooks.on('deleteItem', async (item, _options, _userId) =>
{
    if (!isExecutorGM())
        return;

    const actor = item.parent;
    if (!actor || actor.documentName !== 'Actor')
        return;
    await _cleanupItemFromActor(item, actor);
    // Prune templates the deleted item was contributing (autoKey references its uuid).
    if ((getLAFlag(item,'extraBarTemplates') ?? []).length)
        await reinjectAutoBarsForActor(actor);
});

Hooks.on('updateItem', async (item, change, _options, _userId) =>
{
    if (!isExecutorGM())
        return;

    const actor = item.parent;
    if (!actor || actor.documentName !== 'Actor')
        return;
    if (foundry.utils.getProperty(change, 'flags.lancer-automations.extraBarTemplates') !== undefined)
        await reinjectAutoBarsForActor(actor);
});

Hooks.on('updateActor', async (actor, change, _options, _userId) =>
{
    if (!isExecutorGM())
        return;
    if (foundry.utils.getProperty(change, 'flags.lancer-automations.extraBarTemplates') !== undefined)
        await reinjectAutoBarsForActor(actor);
});

// Cascade template deletion (from Manage-tab) to runtime AEs on tokens.
Hooks.on('deleteActiveEffect', async (effect, _options, userId) =>
{
    if (userId !== game.userId)
        return;
    if (!game.user?.isGM)
        return;

    const flags = getLAFlags(effect);
    if (!flags)
        return;

    if (flags.isItemTemplate === true)
    {
        const item = effect.parent;
        if (item?.documentName !== 'Item')
            return;

        const actor = item.parent;
        if (!actor || actor.documentName !== 'Actor')
            return;
        await _cleanupItemTemplateFromActor(item, actor, effect.id);
    }
    else if (flags.isActorTemplate === true)
    {
        const actor = effect.parent;
        if (actor?.documentName !== 'Actor')
            return;
        await _cleanupActorTemplateFromTokens(actor, effect.id);
    }
});


// onInit automations write the same ActorDelta as the purge below; concurrent writes lose updates.
const _tokenTemplateSyncs = new Map();

function waitForTokenTemplateSync(tokenId)
{
    return _tokenTemplateSyncs.get(tokenId) ?? Promise.resolve();
}

// Materialize both item and actor templates when a token spawns from the actor.
Hooks.on('createToken', async (tokenDoc, _options, userId) =>
{
    if (!game.user?.isGM)
        return;
    if (userId !== game.userId)
        return;

    const token = canvas?.tokens?.get?.(tokenDoc.id);
    if (!token?.actor)
        return;

    let syncDone;
    _tokenTemplateSyncs.set(tokenDoc.id, new Promise(resolve =>
    {
        syncDone = resolve;
    }));
    setTimeout(async () =>
    {
        try
        {
            // Duplicated tokens copy runtime state stamped with the source token's uuids; purge it before re-applying.
            const isForeignSource = (uuid) => typeof uuid === 'string' && uuid.includes('.Token.') && !uuid.startsWith(tokenDoc.uuid);
            await _cleanupRuntimesByFilter(token.actor, effect =>
            {
                const flags = getLAFlags(effect);
                const source = flags?.sourceItemUuid ?? flags?.sourceActorUuid;
                return source ? isForeignSource(source) : false;
            });
            await cleanupForeignBonusRuntimes(token.actor, isForeignSource);
            await _applyActorTemplatesFromHook(token.actor, [token]);
            for (const item of token.actor.items)
                await _applyItemTemplatesFromHook(item, [token]);
        }
        catch (err)
        {
            console.warn('lancer-automations | createToken template apply failed:', err);
        }
        finally
        {
            syncDone();
            _tokenTemplateSyncs.delete(tokenDoc.id);
        }
    }, 100);
});

function _laSheetCounts(target)
{
    const bonusCount = (getLAFlag(target,'global_bonuses') || []).length
        + (getLAFlag(target,'constant_bonuses') || []).length
        + (getLAFlag(target,'bonusTemplates') || []).length;

    const statusCount = /** @type {any[]} */ (Array.from(target?.effects ?? []))
        .filter(effect =>
        {
            const laFlags = getLAFlags(effect);
            const isTemplate = laFlags?.isItemTemplate === true || laFlags?.isActorTemplate === true;

            if (!(isTemplate || !effect.disabled))
                return false;
            if (!(effect.icon || effect.img))
                return false;
            if (getLAFlag(effect,'linkedBonusId'))
                return false;
            return true;
        })
        .length;

    const extraActionCount = (getActorActions(target) || []).filter(action => action._addedViaExtrasUI === true).length;

    const extraDepCount = (getLAFlag(target,'extraDeployableActorsViaUI') || []).length
        + (getLAFlag(target,'extraDeployableLidsViaUI') || []).length;

    const extraBarCount = (getLAFlag(target,'extraBarTemplates') || []).length;
    const extraCfg = target?.documentName === 'Item' ? (getLAFlag(target,'extraConfig') ?? {}) : null;

    const extraConfigConfigured = extraCfg && (
        (extraCfg.autoConsumeDisabled?.length ?? 0) > 0
        || Object.values(extraCfg.subAutoConsumeDisabled ?? {}).some(list => list?.length)
        || Object.keys(extraCfg.consumeOn ?? {}).length > 0
        || getLAFlag(target,'hidePrimaryAction')) ? 1 : 0;

    return { bonusCount, statusCount, extraActionCount, extraDepCount, extraBarCount, extraConfigConfigured };
}

function _laSheetTotalCount(target)
{
    const counts = _laSheetCounts(target);
    return counts.bonusCount + counts.statusCount + counts.extraActionCount + counts.extraDepCount + counts.extraBarCount + counts.extraConfigConfigured;
}

function _openLaSheetMenu(app)
{
    const api = /** @type {any} */ (game.modules.get(MODULE_ID))?.api;
    const target = app.document;
    const isItem = target.documentName === 'Item';
    const isPrototype = !isItem && !app.token && !target.token;
    const { bonusCount, statusCount, extraActionCount, extraDepCount, extraBarCount, extraConfigConfigured } = _laSheetCounts(target);

    const row = (count, label) => ({ label, count, on: count > 0 });
    const subtitleSuffix = isItem ? ' (item)' : isPrototype ? ' (prototype)' : '';

    /** @type {Array<{label: string, count?: number, state?: boolean, on: boolean}>} */
    const rows = [
        row(bonusCount, 'Bonuses'),
        row(statusCount, 'Statuses / Effects'),
        row(extraActionCount, 'Extra Actions'),
        row(extraDepCount, 'Extra Deployables'),
        row(extraBarCount, 'Extra Resources'),
    ];

    if (isItem)
        rows.push({ label: 'Extra Config', state: true, on: extraConfigConfigured > 0 });

    const buttons = {
        extras: {
            icon: '<i class="fas fa-plus-circle"></i>',
            label: localize('LA.tokenHud.addExtra'),
            callback: () => openExtrasDialog(target),
        },
        effect: {
            icon: '<i class="fas fa-cog"></i>',
            label: localize('LA.tokenHud.addEffect'),
            callback: () =>
            {
                if (isItem)
                    api?.executeEffectManager?.({ item: target });
                else
                    api?.executeEffectManager?.({ actor: target, forcePrototype: isPrototype });
            },
        },
    };

    if (isItem)
    {
        buttons.extraConfig = {
            icon: '<i class="fas fa-sliders"></i>',
            label: localize('LA.tokenHud.extraConfig'),
            callback: () => openExtraConfigDialog(target),
        };
    }

    buttons.resetSetup = {
        icon: '<i class="fas fa-rotate-left"></i>',
        label: localize('LA.setupReset.button'),
        callback: () => confirmSetupReset(target),
    };

    new LADialog({
        title: localize('LA.dialogTitle.lancerAutomations'),
        content: renderLATemplateSync('main/sheet-menu.html', { name: target.name, suffix: subtitleSuffix, rows }),
        buttons,
    }, { classes: ['lancer-dialog-base', 'lancer-no-title'] }).render(true);
}

function openItemLaMenu(item)
{
    if (item?.documentName === 'Item' && item.isOwner)
        _openLaSheetMenu({ document: item });
}

function _laButtonLabel(target)
{
    const total = _laSheetTotalCount(target);
    return total > 0 ? `L.A (${total})` : 'L.A';
}

Hooks.on('getActorSheetHeaderButtons', (app, buttons) =>
{
    if (!app.document?.isOwner)
        return;
    buttons.unshift({
        label: _laButtonLabel(app.document),
        class: 'la-sheet-menu',
        icon: 'fas fa-bolt',
        onclick: () => _openLaSheetMenu(app),
    });
});

Hooks.on('getItemSheetHeaderButtons', (app, buttons) =>
{
    if (!app.document?.isOwner)
        return;
    buttons.unshift({
        label: _laButtonLabel(app.document),
        class: 'la-sheet-menu',
        icon: 'fas fa-bolt',
        onclick: () => _openLaSheetMenu(app),
    });
});

Hooks.on('getHeaderControlsDocumentSheetV2', (app, buttons) =>
{
    const documentName = app.document?.documentName;
    if ((documentName !== 'Actor' && documentName !== 'Item') || !app.document.isOwner)
        return;
    buttons.unshift({
        action: 'la-sheet-menu',
        label: _laButtonLabel(app.document),
        class: 'la-sheet-menu',
        icon: 'fas fa-bolt',
        onClick: () => _openLaSheetMenu(app),
    });
});

function _isLikelyWhiteIcon(src)
{
    if (!src)
        return false;
    if (/\/assets\/icons\/white\//.test(src))
        return true;
    if (/\/lancer-automations\/icons\/[^/]+\.svg$/i.test(src))
        return true;
    return false;
}

Hooks.on('renderChatMessageHTML', (app, htmlOrEl, data) =>
{
    // v13 passes a raw HTMLElement; wrap so the jQuery handler still works
    const html = htmlOrEl instanceof HTMLElement ? $(htmlOrEl) : htmlOrEl;
    html.find('img').each((_, el) =>
    {
        if (_isLikelyWhiteIcon(el.getAttribute('src')))
            el.classList.add('la-invert-icon');
    });
    bindChatMessageStateInterceptor(app, html);

    if (html.find('.lancer-damage-targets').length)
    {
        html.find('.lancer-damage-target').each((_, targetEl) =>
        {
            const target = $(targetEl);
            const uuid = target.data('uuid');

            if (!uuid)
                return;

            const actor = /** @type {Actor} */ (/** @type {any} */ (fromUuidSync(uuid))?.actor || fromUuidSync(uuid));
            if (!actor)
                return;

            let tagsContainer = target.find('.lancer-damage-tags');
            let tagsContainerCreated = false;

            if (!tagsContainer.length)
            {
                tagsContainer = $(htmlToElement('<div class="lancer-damage-tags"></div>'));
                tagsContainerCreated = true;
            }

            let tagsHtml = '';

            const CONCRETE_DMG_TYPES = ['kinetic', 'energy', 'explosive', 'burn'];
            const OUTSIDE_ALL_TYPES = new Set(['heat', 'infection']);
            const coversAll = (types) => types.has('all') || types.has('variable') || CONCRETE_DMG_TYPES.every(type => types.has(type));
            const capitalize = (type) => type.charAt(0).toUpperCase() + type.slice(1);

            const chip = (tooltip, icon) => tagsContainer.find(`span[data-tooltip="${tooltip}"]`).length
                ? ''
                : `<span class="lancer-damage-tag" data-tooltip="${tooltip}"><i class="${icon} i--xs"></i></span>`;

            // The flow already judged condition and frequency, and the gate is spent by now, so never recompute here.
            const targetResult = app.flags?.lancer?.damageData?.targetDamageResults?.find(entry => entry.target === uuid);
            const asJudged = (bonuses, ids) => Array.isArray(ids) ? bonuses.filter(bonus => ids.includes(bonus.id)) : bonuses;
            const areaHit = targetResult?.laAoe === true;
            const typeLabel = (type) => (type === 'aoe' ? 'AoE' : capitalize(type));

            const judgedTypes = (bonuses, ids) =>
            {
                const types = new Set();
                asJudged(bonuses, ids).forEach(bonus =>
                {
                    bonus.damageTypes?.forEach(damageType =>
                    {
                        const lower = damageType.toLowerCase();
                        if (lower !== 'aoe' || areaHit)
                            types.add(lower);
                    });
                });
                return types;
            };

            const verdict = targetResult?.laVerdict;
            const immuneTypes = Array.isArray(verdict?.immune) ? new Set(verdict.immune) : judgedTypes(getImmunityBonuses(actor, "damage"), targetResult?.laImmunity);

            const immuneAll = coversAll(immuneTypes);
            if (immuneAll)
                tagsHtml += chip('Immune to All', 'mdi mdi-shield');

            immuneTypes.forEach(damageType =>
            {
                if (!immuneAll || OUTSIDE_ALL_TYPES.has(damageType))
                    tagsHtml += chip(`Immune to ${typeLabel(damageType)}`, 'mdi mdi-shield');
            });

            const resistTypes = new Set(Array.isArray(verdict?.resist) ? verdict.resist : []);

            if (!Array.isArray(verdict?.resist))
            {
                for (const type of [...CONCRETE_DMG_TYPES, ...OUTSIDE_ALL_TYPES])
                {
                    if (actor.system?.resistances?.[type])
                        resistTypes.add(type);
                }

                judgedTypes(getResistanceBonuses(actor), targetResult?.laResistance).forEach(damageType => resistTypes.add(damageType));
            }

            const resistAll = coversAll(resistTypes);
            if (resistAll)
                tagsHtml += chip('Resist All Damage', 'mdi mdi-shield-half-full');

            resistTypes.forEach(damageType =>
            {
                const capitalizedType = typeLabel(damageType);
                if ((!resistAll || OUTSIDE_ALL_TYPES.has(damageType)) && !tagsContainer.find(`span[data-tooltip="Resistance to ${capitalizedType}"]`).length)
                    tagsHtml += chip(`Resist ${capitalizedType}`, 'mdi mdi-shield-half-full');
            });

            const vulnerableTypes = Array.isArray(verdict?.vulnerable) ? new Set(verdict.vulnerable) : judgedTypes(getVulnerabilityBonuses(actor), targetResult?.laVulnerability);

            const vulnerableAll = coversAll(vulnerableTypes);
            if (vulnerableAll)
                tagsHtml += chip('Vulnerable to All', 'mdi mdi-shield-alert');

            vulnerableTypes.forEach(damageType =>
            {
                if (!vulnerableAll || OUTSIDE_ALL_TYPES.has(damageType))
                    tagsHtml += chip(`Vulnerable to ${typeLabel(damageType)}`, 'mdi mdi-shield-alert');
            });

            if (tagsHtml)
            {
                if (tagsContainerCreated)
                {
                    tagsContainer.append(tagsHtml);
                    const rollsTags = target.find('.lancer-damage-rolls-tags');
                    if (rollsTags.length)
                        rollsTags.append(tagsContainer);
                    else
                        target.append(tagsContainer);
                }
                else
                    tagsContainer.append(tagsHtml);
            }
        });
    }

    // crit-immune: a "hit" chip on a 20+ roll means a crit was downgraded; recolor it
    html.find('.lancer-hit-target').each((_, targetEl) =>
    {
        const target = $(targetEl);
        const hitChip = target.find('.lancer-hit-chip');

        if (hitChip.length && hitChip.hasClass('hit'))
        {
            const rollTotalStr = target.find('.dice-total').text();
            const rollTotal = Number.parseInt(rollTotalStr, 10);

            if (!Number.isNaN(rollTotal) && rollTotal >= 20)
            {
                hitChip.addClass('la-hit-chip--crit-immune');
                hitChip.attr('data-tooltip', 'Immune to Critical Hits');
            }
        }
    });
});

// HUD re-renders fire twice; dedupe the TMFX button
Hooks.on('renderBasePlaceableHUD', (hud, form) =>
{
    queueMicrotask(() =>
    {
        const buttons = form.querySelectorAll('button[data-action="tmfx-editor"]');
        for (let i = 1; i < buttons.length; i++)
            buttons[i].remove();
    });
});

Hooks.on('renderTokenHUD', (hud, htmlOrEl, data) =>
{
    // v13 hands a raw HTMLElement; wrap so the jQuery below works
    const html = htmlOrEl instanceof HTMLElement ? $(htmlOrEl) : htmlOrEl;
    if (!getModuleSetting('showStatusEffectsHudButton'))
        html.find('[data-palette="effects"]').remove();
    if (!getModuleSetting('showCombatStateHudButton'))
        html.find('.control-icon[data-action="combat"]').remove();
    if (!getModuleSetting('showTargetStateHudButton'))
        html.find('.control-icon[data-action="target"]').remove();

    if (getModuleSetting('showBonusHudButton'))
    {
        const token = hud.object;

        if (token?.actor)
        {
            const button = htmlToElement(`<div class="control-icon" data-action="bonus-menu" data-tooltip="${localize('LA.effectManager.title')}">
                <i class="cci cci-accuracy i--m"></i>
            </div>`);

            button.addEventListener('click', (event) =>
            {
                event.preventDefault();
                executeGenericBonusMenu(token.actor);
            });
            html.find('.col.right').append(button);
        }
    }

    const leftColumn = html.find(".col.left");
    if (leftColumn.length === 0)
        return;
    if (html.find('.lancer-ruler-reset-button').length)
        return;

    if (!game.combat?.started)
        return;

    if (!getModuleSetting('showRevertMovementHudButton'))
        return;

    const resetButtonHtml = `
    <div class="control-icon lancer-ruler-reset-button" title="Movement History">
        <i class="fas fa-shoe-prints fa-fw"></i>
    </div>
  `;

    leftColumn.append(resetButtonHtml);
    const btn = html.find('.lancer-ruler-reset-button');
    btn.on('click', async (event) =>
    {
        event.preventDefault();
        event.stopPropagation();

        const token = hud.object;
        if (!token)
            return;

        await revertMovement(token);
    });

    btn.on('contextmenu', async (event) =>
    {
        event.preventDefault();
        event.stopPropagation();

        const token = hud.object;
        openResetMovementDialog(token);
    });
});

const _otherSceneWarned = new Set();

function _combatTurnToken(combat, combatantId)
{
    const tokenId = combat.combatants.get(combatantId)?.tokenId ?? null;
    const onCanvas = !combat.scene || combat.scene.id === canvas.scene?.id;
    const token = tokenId && onCanvas ? canvas.tokens.get(tokenId) ?? null : null;

    if (tokenId && !onCanvas && !_otherSceneWarned.has(combat.id))
    {
        _otherSceneWarned.add(combat.id);
        ui.notifications.warn(localizeFormat('LA.notify.turnTriggersOtherScene', { scene: combat.scene?.name ?? '' }));
    }

    return { tokenId, token };
}

Hooks.on('combatTurnChange', (combat, prior, current) =>
{
    if (!isExecutorGM())
        return;

    const priorId = prior.combatantId;
    const currentId = current.combatantId;
    onCombatClock(async () =>
    {
        if (priorId)
        {
            const { tokenId, token } = _combatTurnToken(combat, priorId);
            if (token)
                await handleTrigger('onTurnEnd', { triggeringToken: token });
            if (tokenId)
                await processDurationEffects('end', tokenId, combat);
            await expireSlotExtras(/** @type {any} */ (combat.combatants.get(priorId))?.actor);
        }

        if (currentId)
        {
            await resetPerFrequencyAtTurnStart(combat, currentId);

            for (const combatant of combat.combatants)
            {
                await resetPerTurnExtraActionsForActor(/** @type {any} */ (combatant).actor);
                await resetActionExtras(/** @type {any} */ (combatant).actor, ['reaction']);
            }

            await resetPerRoundExtraActionsForActor(/** @type {any} */ (combat.combatants.get(currentId))?.actor);
            await resetActionExtras(/** @type {any} */ (combat.combatants.get(currentId))?.actor, ['slots', 'quickOnly', 'free']);
            const { tokenId, token } = _combatTurnToken(combat, currentId);

            if (token)
            {
                clearMoveData(token.document.id);

                for (const deployable of deployablesOf([token.document.id]).filter(owned => movesOnItsOwn(owned)))
                {
                    clearMoveData(deployable.document.id);
                    await deployable.document.clearMovementHistory();
                }

                await handleTrigger('onTurnStart', { triggeringToken: token });
            }

            if (tokenId)
                await processDurationEffects('start', tokenId, combat);

            if (token)
            {
                if (token.actor)
                    await rechargeExtraActionsForActor(token.actor);
                await refreshActionLimits(token, { turnStart: true });
            }
        }
    });
});

Hooks.on('updateCombat', (combat, changed, options) =>
{
    if (!isExecutorGM() || !('round' in changed) || options?.direction === -1 || !(combat.round > 0))
        return;

    const round = combat.round;
    onCombatClock(async () =>
    {
        if (round === 1)
            await handleTrigger('onCombatStart', { combat });
        await processRoundEntries(combat, round, 'end');
        if (round > 1)
            await handleTrigger('onRoundEnd', { combat, round: round - 1 });
        await processRoundEntries(combat, round, 'start');
        await handleTrigger('onRoundStart', { combat, round });
    });
});

Hooks.on('deleteCombatant', (combatant) =>
{
    if (isExecutorGM() && combatant.parent)
        onCombatClock(() => processOriginDeparture(combatant.parent, /** @type {any} */ (combatant).tokenId));
});

Hooks.on('updateCombatant', (combatant, changed) =>
{
    if (isExecutorGM() && changed.defeated === true && combatant.parent)
        onCombatClock(() => processOriginDeparture(combatant.parent, /** @type {any} */ (combatant).tokenId));
});

Hooks.on('deleteToken', (tokenDoc) =>
{
    if (!isExecutorGM())
        return;

    for (const combat of game.combats ?? [])
    {
        if (combat.scene?.id === tokenDoc.parent?.id)
            onCombatClock(() => processOriginDeparture(combat, tokenDoc.id));
    }
});

Hooks.on('combatStart', async (combat) =>
{
    if (!isExecutorGM())
        return;

    for (const combatant of combat.combatants)
    {
        if (!combatant.actor)
            continue;
        await resetPerRoundExtraActionsForActor(combatant.actor);
        if (combatant.actor.system?.action_tracker?.reaction === false)
            await combatant.actor.update({ 'system.action_tracker.reaction': true });
    }
});

// boost offer + cap detection both read the cap, so seed it for everyone at start
Hooks.on('combatStart', (combat) =>
{
    if (getBoostOfferMode() === 'off')
        return;

    for (const combatant of combat.combatants)
    {
        const token = combatant.token ? canvas.tokens.get(combatant.token.id) : null;
        if (token)
            initMovementCap(token);
    }
});

Hooks.on('createCombatant', async (combatant, options, userId) =>
{
    if (game.user.id !== userId)
        return;

    const token = combatant.token ? canvas.tokens.get(combatant.token.id) : null;
    if (!token)
        return;
    initMovementCap(token);
    await handleTrigger('onEnterCombat', { triggeringToken: token });
});

Hooks.on('deleteCombatant', async (combatant, options, userId) =>
{
    if (game.user.id !== userId)
        return;

    const token = combatant.token ? canvas.tokens.get(combatant.token.id) : null;
    if (!token)
        return;
    await handleTrigger('onExitCombat', { triggeringToken: token });
});

Hooks.on('deleteCombat', (combat) =>
{
    if (!isExecutorGM())
        return;

    onCombatClock(async () =>
    {
        if (combat.started)
            await handleTrigger('onCombatEnd', { combat });
        await processEncounterEnd(combat);
    });
});

Hooks.on('deleteCombat', async (combat, options, userId) =>
{
    if (game.user.id !== userId)
        return;

    for (const combatant of combat.combatants)
    {
        const token = combatant.token ? canvas.tokens.get(combatant.token.id) : null;
        if (!token)
            continue;
        await handleTrigger('onExitCombat', { triggeringToken: token });
    }
});

Hooks.on('preCreateActiveEffect', (effect, _data, options, _userId) =>
{
    if (options?.skipPreStatusHooks)
        return true;

    const actor = effect.parent;
    if (!actor || actor.documentName !== 'Actor')
        return true;

    if (getLAFlags(effect)?.isActorTemplate === true)
        return true;

    const token = actor.token ? canvas.tokens.get(actor.token.id) : actor.getActiveTokens()?.[0];
    const statusId = effect.statuses?.first() || effect.name;

    if (!statusId)
        return true;

    const effectData = effect.toObject();
    const immunityBonuses = getEffectImmunityBonuses(actor, statusId, effect, null, { ownerTokenId: token?.id });
    const immunitySources = immunityBonuses.map(bonus => bonus.source || bonus.name || "Unknown Immunity");

    if (immunitySources.length > 0)
    {
        (async () =>
        {
            await Promise.resolve();
            await startChoiceCard({
                title: localize('LA.dialogTitle.activateImmunity'),
                description: localizeFormat('LA.main.immunityPrompt', { name: actor.name, status: statusId, sources: immunitySources.join(', ') }),
                icon: "mdi mdi-shield",
                mode: "or",
                choices: [
                    {
                        text: localize('LA.main.yesResistEffect'),
                        icon: "fas fa-check",
                        callback: async () =>
                        {
                            ui.notifications.info(localizeFormat('LA.notify.resistedStatus', { name: actor.name, status: statusId }));
                            await consumeImmunityUse(actor, 'effect', null, { bonuses: immunityBonuses });
                        }
                    },
                    {
                        text: localize('LA.main.noAllowEffect'),
                        icon: "fas fa-times",
                        callback: async () =>
                        {
                            await actor.createEmbeddedDocuments("ActiveEffect", [effectData], { skipPreStatusHooks: true });
                        }
                    }
                ]
            });
        })().catch(() =>
        {});
        return false;
    }

    let cancelChange = false;
    const _cancelledBy = options?._cancelledBy || [];

    const cancelChangeFn = _buildCancelFn({
        setFlag: () =>
        {
            cancelChange = true;
        },
        cancelledBy: _cancelledBy,
        getIgnoreCallback: () => async () =>
        {
            await actor.createEmbeddedDocuments("ActiveEffect", [effectData], { _cancelledBy });
        },
        defaultReason: "This status change has been blocked.",
        defaultTitle: "STATUS BLOCKED",
        choice1Text: "Confirm",
        choice2Text: "Ignore (Allow Effect)",
    });

    handleTrigger('onPreStatusApplied', { triggeringToken: token, statusId, effect, cancelChange: cancelChangeFn, _cancelledBy });

    if (cancelChange)
    {
        cancelChangeFn.wait()?.catch(() =>
        {});
        return false;
    }
});

Hooks.on('preDeleteActiveEffect', (effect, options, _userId) =>
{
    if (options?.skipPreStatusHooks)
        return true;

    const actor = effect.parent;
    if (!actor || actor.documentName !== 'Actor')
        return;

    if (getLAFlags(effect)?.isActorTemplate === true)
        return;

    const token = actor.token ? canvas.tokens.get(actor.token.id) : actor.getActiveTokens()?.[0];
    const statusId = effect.statuses?.first() || effect.name;

    if (!statusId)
        return;

    let cancelChange = false;
    const _cancelledBy = options?._cancelledBy || [];

    const cancelChangeFn = _buildCancelFn({
        setFlag: () =>
        {
            cancelChange = true;
        },
        cancelledBy: _cancelledBy,
        getIgnoreCallback: () => async () =>
        {
            effect.delete({ _cancelledBy: _cancelledBy });
        },
        defaultReason: "This status removal has been blocked.",
        defaultTitle: "REMOVAL BLOCKED",
        choice1Text: "Confirm",
        choice2Text: "Ignore (Delete Effect)",
    });

    handleTrigger('onPreStatusRemoved', { triggeringToken: token, statusId, effect, cancelChange: cancelChangeFn, _cancelledBy: _cancelledBy });

    if (cancelChange)
    {
        cancelChangeFn.wait()?.catch(() =>
        {});
        return false;
    }
});

Hooks.on('createActiveEffect', async (effect, _options, userId) =>
{
    if (userId !== game.userId)
        return;

    const actor = effect.parent;
    if (!actor || actor.documentName !== 'Actor')
        return;
    if (getLAFlags(effect)?.isActorTemplate === true)
        return;

    const token = actor.token ? canvas.tokens.get(actor.token.id) : actor.getActiveTokens()?.[0];
    const statusId = effect.statuses?.first() || effect.name;

    await handleTrigger('onStatusApplied', { triggeringToken: token, statusId, effect });
});

Hooks.on('deleteActiveEffect', async (effect, options, userId) =>
{
    if (userId !== game.userId)
        return;

    const actor = effect.parent;
    if (!actor || actor.documentName !== 'Actor')
        return;
    if (getLAFlags(effect)?.isActorTemplate === true)
        return;

    const token = actor.token ? canvas.tokens.get(actor.token.id) : actor.getActiveTokens()?.[0];
    const statusId = effect.statuses?.first() || effect.name;

    await handleTrigger('onStatusRemoved', { triggeringToken: token, statusId, effect });

    // grouped effects share lifetime: removing one removes the rest
    const groupId = getLAFlags(effect)?.consumption?.groupId;

    if (groupId && !options?.skipGroupCleanup)
    {
        const groupEffects = actor.effects.filter(groupMember =>
            groupMember.id !== effect.id && getLAFlags(groupMember)?.consumption?.groupId === groupId
        );

        if (groupEffects.length > 0)
            actor.deleteEmbeddedDocuments("ActiveEffect", groupEffects.map(groupMember => groupMember.id), { skipGroupCleanup: true });
    }
});

Hooks.on('updateActiveEffect', (effect, change, options, userId) =>
{
    if (userId !== game.userId)
        return;
    if (options?.skipGroupSync)
        return;

    const newStack = change?.flags?.statuscounter?.value;
    if (newStack === undefined)
        return;

    const actor = effect.parent;
    if (!actor || actor.documentName !== 'Actor')
        return;

    const groupId = getLAFlags(effect)?.consumption?.groupId;
    if (!groupId)
        return;

    const groupEffects = actor.effects.filter(groupMember =>
        groupMember.id !== effect.id && getLAFlags(groupMember)?.consumption?.groupId === groupId
    );

    if (groupEffects.length === 0)
        return;

    const updates = groupEffects
        .filter(groupMember => (groupMember.flags?.statuscounter?.value ?? 1) !== newStack)
        .map(groupMember => ({
            _id: groupMember.id,
            "flags.statuscounter.value": newStack,
            "flags.statuscounter.visible": newStack > 1
        }));

    if (updates.length > 0)
        actor.updateEmbeddedDocuments("ActiveEffect", updates, { skipGroupSync: true });
});


Hooks.on('preDeleteToken', async (tokenDocument, options, userId) =>
{
    if (userId !== game.userId)
        return;

    const actor = tokenDocument.actor;
    if (!actor)
        return;

    const structure = actor.system?.structure?.value ?? 1;
    const stress = actor.system?.stress?.value ?? 1;
    const cause = /** @type {any} */ (options)?.laCause ?? null;

    if (structure > 0 && stress > 0 && !cause)
        return;

    const token = canvas.tokens.get(tokenDocument.id)
        ?? { document: tokenDocument, id: tokenDocument.id, name: tokenDocument.name, actor };

    await handleTrigger('onDestroyed', { triggeringToken: token, cause });
});

Hooks.on('createToken', (tokenDocument, options, userId) =>
{
    if (userId !== game.userId)
        return;

    const token = canvas.tokens.get(tokenDocument.id);
    if (!token)
        return;
    setTimeout(async () =>
    {
        await waitForTokenTemplateSync(tokenDocument.id);
        await resetChangedSetups(token);
        checkOnInitAutomations(token);
        handleManualDeployLink(tokenDocument);
        handleTrigger('onTokenCreated', { triggeringToken: token });
    }, 100);
});

Hooks.on('preDeleteToken', (tokenDocument, _options, userId) =>
{
    if (userId !== game.userId)
        return;

    const token = canvas.tokens.get(tokenDocument.id);
    if (!token)
        return;
    // fire before the token leaves canvas.tokens so self-reactors can still resolve it
    handleTrigger('onTokenRemoved', { triggeringToken: token });
});

Hooks.on('deleteToken', (tokenDocument) =>
{
    if (game.user?.isGM)
        sweepStaleGrants({ tokenId: tokenDocument.id });
});

Hooks.on('deleteItem', (item) =>
{
    if (game.user?.isGM)
        sweepStaleGrants({ itemId: item.id });
});


Hooks.on('canvasReady', () =>
{
    if (getModuleSetting('enableWrecks'))
        canvasReadyWreck();
});

Hooks.on('canvasReady', async () =>
{
    if (!isExecutorGM() || !automationsRegistered)
        return;
    for (const token of canvas.tokens?.placeables ?? [])
        await resetChangedSetups(token);
});
Hooks.on('createToken', (tokenDoc, options, userId) =>
{
    if (getModuleSetting('enableWrecks'))
        preWreck(tokenDoc, options, userId);
});

const TEMPLATE_NO_PROVOKE_NAMES = new Set([
    'Template Throw',
    'Template Hard Cover',
    'Template Wreck',
]);

Hooks.on('createToken', async (tokenDoc, _options, userId) =>
{
    if (userId !== game.userId)
        return;

    const baseActor = tokenDoc?.baseActor ?? tokenDoc?.actor;
    if (!isTemplateActor(baseActor) && !TEMPLATE_NO_PROVOKE_NAMES.has(baseActor?.name ?? ''))
        return;

    const actor = tokenDoc.actor;
    const api = game.modules.get(MODULE_ID)?.api;

    if (!actor || !api?.addConstantBonus)
        return;

    try
    {
        await api.addConstantBonus(actor, {
            id: 'la-deployable-no-provoke',
            name: 'No Provoke',
            type: 'immunity',
            subtype: 'provoke'
        });
    }
    catch (e)
    {
        console.warn('lancer-automations | could not add provoke immunity to template token:', e);
    }
});
Hooks.on('renderTileHUD', (app, html) =>
{
    if (getModuleSetting('enableWrecks'))
        tileHUDButton(app, html);
});

Hooks.on('renderSettings', (app, html) =>
{
    // v13 hands an HTMLElement; sidebar is split into <section class="settings|documentation|access">
    const root = html instanceof HTMLElement ? html : html[0];
    const settingsSection = root.querySelector('section.settings');

    if (!settingsSection)
        return;
    if (settingsSection.querySelector('#lancer-automations-overview'))
        return; // already added

    const makeBtn = (id, icon, label) =>
    {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = id;
        btn.dataset.action = id;
        btn.innerHTML = `<i class="fa-solid ${icon}" inert></i> ${label}`;
        return btn;
    };

    const divider = document.createElement('h4');
    divider.className = 'divider';
    divider.textContent = localize('LA.moduleTitle');
    const overviewButton = makeBtn('lancer-automations-overview', 'fa-cog', 'Lancer Automations');
    const managerButton = makeBtn('lancer-automations-manager', 'fa-tasks', 'Automation Manager');
    const archiveButton = makeBtn('lancer-automations-archive', 'fa-box-archive', localize('LA.battleArchive.windowTitle'));
    settingsSection.append(divider, overviewButton, managerButton, archiveButton);

    overviewButton.addEventListener('click', (ev) =>
    {
        ev.preventDefault();
        new LancerAutomationsConfig().render(true);
    });
    managerButton.addEventListener('click', (ev) =>
    {
        ev.preventDefault();
        new AutomationConfig().render(true);
    });
    archiveButton.addEventListener('click', (ev) =>
    {
        ev.preventDefault();
        openBattleArchive();
    });
});



