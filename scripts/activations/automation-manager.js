/*global game, console, URL, Blob */

import { getDefaultItemAutomationRegistry, getDefaultGeneralAutomationRegistry } from "./automation-registry.js";
import { MODULE_ID } from "../tools/constants.js";
import { getModuleSetting } from "../tools/settings-utils.js";
import { localize, localizeFormat } from "../tools/string-utils.js";
import { sameTriggerSet } from "./trigger-catalog.js";
import { folderPath, isInFolder, withAncestors, renamedFolders } from "./folder-tree.js";
import { AutomationConfig } from "./automation-config.js";
export { TARGET_CAPABLE_TRIGGERS, SOURCE_MATCH_TRIGGERS, TRIGGER_GROUPS, BUILT_IN_TRIGGERS, ACTIVATION_TRIGGERS } from "./trigger-catalog.js";
export { AutomationEditor } from "./automation-editor.js";
export { StartupScriptEditor } from "./startup-script-editor.js";
export { AutomationConfig };

const scriptCache = new Map();

const WORLD_STATE_SETTINGS = new Set([
    'worldClocks', 'clocks.hiddenForMe', 'deployableArtPools', 'carouselEvents',
    'tah.narrativeLinkedActorUuid', 'tah.narrativeRosterUuids', 'tah.macroList',
    'dataInstallId', 'dataConsent', 'dataLastPing',
    'seenNewsIds', 'respondedPollIds', 'lastNotifiedVersion', 'qolAdvisoryShown', 'compatWarningsShown',
    'tourCompleted', 'tourResumeAfterReload', 'seenSettingKeys', 'newSettingKeys', 'fcsSoftSeeded',
    'reviewedDefaultKeys', 'systemHotbarHidden', 'birthdayWishYear', 'birthdayDeclinedYear', 'birthdayBalloonState',
]);

async function getWorldStateSettings()
{
    const { MIGRATION_SETTING_KEYS } = await import('../setup/migrations.js');
    return new Set([...WORLD_STATE_SETTINGS, ...MIGRATION_SETTING_KEYS]);
}

export function clearScriptCache()
{
    console.log("lancer-automations | Clearing script compilation cache.");
    scriptCache.clear();
    Hooks.callAll('lancer-automations.clearCaches');
}

// Path-preserving: each '/' segment sanitized on its own, so devtools shows a folder tree.
function _sanitizeSourcePath(name)
{
    return String(name).split('/')
        .map(segment => segment.toLowerCase().replaceAll(/[^a-z0-9]/g, '-'))
        .filter(Boolean)
        .join('/');
}

export function stringToFunction(str, args = [], automation = null, sourceName = null)
{
    const trimmed = str.trim();
    const cacheKey = `${trimmed}|${args.join(',')}|${sourceName ?? ''}`;

    if (scriptCache.has(cacheKey))
        return scriptCache.get(cacheKey);

    let resolvedName = sourceName;

    if (!resolvedName)
    {
        let contentHash = 0;
        for (let charIndex = 0; charIndex < trimmed.length; charIndex++)
            contentHash = (contentHash * 31 + trimmed.charCodeAt(charIndex)) | 0;
        resolvedName = `misc/fn-${(contentHash >>> 0).toString(16)}`;
    }

    const sourcePath = `modules/lancer-automations/dynamic/${_sanitizeSourcePath(resolvedName)}.js`;
    const codeWithSourceURL = trimmed + `\n\n//# sourceURL=${sourcePath}`;

    let fn;
    if (trimmed.startsWith('function') || trimmed.startsWith('async function') || trimmed.startsWith('async (') || trimmed.startsWith('('))
    {
        // Closing `)` MUST be on its own line, otherwise the trailing //# sourceURL comment eats it.
        fn = eval(`(${codeWithSourceURL}\n)`);
    }
    else
        fn = new Function(...args, codeWithSourceURL);

    if (fn.constructor.name === 'AsyncFunction')
    {
        const blockingKeywords = ['injectBonusToNextRoll', 'changeTriggeredMove', 'cancelTriggeredMove', 'cancelChange', 'cancelAction', 'cancelAttack', 'cancelTechAttack', 'cancelCheck', 'cancelStructure', 'cancelStress', 'cancelStructureOutcome', 'cancelStressOutcome', 'cancelHpChange', 'cancelHeatChange', 'modifyRoll', 'modifyHpChange', 'modifyHeatChange'];
        const foundKeywords = blockingKeywords.filter(keyword => trimmed.includes(keyword));

        const sensitiveTriggers = new Set(['onPreMove', 'onPreInvoluntaryMove', 'onInitAttack', 'onInitCheck', 'onInitActivation', 'onInitEndActivation', 'onPreStatusApplied', 'onPreStatusRemoved']);
        const foundTriggers = automation?.triggers?.filter(trigger => sensitiveTriggers.has(trigger)) || [];

        const isForceSync = automation?.awaitActivationCompletion;

        if ((foundKeywords.length > 0 || foundTriggers.length > 0) && !isForceSync)
        {
            let reason = "";
            if (foundKeywords.length > 0)
                reason += `uses blocking logic (${foundKeywords.join(', ')})`;
            if (foundTriggers.length > 0)
                reason += (reason ? " and " : "") + `is associated with sensitive triggers (${foundTriggers.join(', ')})`;

            ui.notifications.warn(localizeFormat('LA.notify.asyncEvaluationWarning', { name: automation?.name || 'Activation', reason }), {permanent: true});
        }
    }

    scriptCache.set(cacheKey, fn);
    return fn;
}

export function stringToAsyncFunction(str, args = [], name = "lancer-automations-dynamic-script")
{
    const trimmed = str.trim();
    const cacheKey = `async|${trimmed}|${args.join(',')}|${name}`;

    if (scriptCache.has(cacheKey))
        return scriptCache.get(cacheKey);

    const sourcePath = `modules/lancer-automations/dynamic/${_sanitizeSourcePath(name)}.js`;
    const codeWithSourceURL = trimmed + `\n\n//# sourceURL=${sourcePath}`;

    let fn;

    if (trimmed.startsWith('function') || trimmed.startsWith('async function') || trimmed.startsWith('async (') || trimmed.startsWith('('))
    {
        // Closing `)` MUST be on its own line, otherwise the trailing //# sourceURL comment eats it.
        fn = eval(`(${codeWithSourceURL}\n)`);
    }
    else
    {
        const AsyncFunction = Object.getPrototypeOf(async function ()
        { }).constructor;

        fn = new AsyncFunction(...args, codeWithSourceURL);
    }

    scriptCache.set(cacheKey, fn);
    return fn;
}

/** @returns {string} The automation's declared activation: `actionType`, else "Reaction" only for `isReaction: true`, else "Automation". */
export function declaredActionType(automation)
{
    return automation?.actionType || (automation?.isReaction === true ? 'Reaction' : 'Automation');
}

/**
 * LEGACY NAMES. This engine began as a reaction reminder, so some names still say "reaction"
 * where they mean "automation". They are frozen because worlds, published workshop files and
 * user scripts store them. Do not rename them, and do not read them as the Lancer Reaction action.
 *
 * - Settings: `customReactions` (item automations), `generalReactions`, `reactionNotificationMode`,
 *   menu `reactionConfig`.
 * - Entry keys: `reactions` (the automations of one entry), `reactionPath`.
 * - Export file keys: `itemReactions`, `generalReactions`.
 * - Names seen by automation code: `reactorToken` (the token the automation runs for),
 *   `triggerData.startRelatedFlowToReactor`, `triggerData.sendMessageToReactor`,
 *   `reactionName` in cancel entries and socket payloads.
 * - Lang keys: `LA.reactionEditor.*`, `LA.reactionConfig.*`, `LA.reactionImport.*`, `LA.reactionExport.*`.
 * - API aliases: `registerDefaultItemReactions`, `registerDefaultGeneralReactions`, `checkOnInitReactions`.
 * - CSS ids: `#reaction-manager-config`, `#reaction-editor`, `#la-reaction-lane`.
 * - The key `reaction` in popup payloads and editor options (`{ reaction: automation }`).
 *
 * The Lancer Reaction action is a different thing: `actionType: "Reaction"`, `isReaction`,
 * `checkReaction`, `consumeReaction`, `hasReactionAvailable`, `action_tracker.reaction`.
 * An automation with no `actionType` is "Automation", never "Reaction".
 * A local variable named `reaction` means the Lancer Reaction action. One exception:
 * in `flow-queue.js` it marks a flow begun inside another flow, which goes first in line.
 */
export class AutomationManager
{
    /** @returns {typeof MODULE_ID} */
    static get ID()
    {
        return MODULE_ID;
    }

    static get SETTING_AUTOMATIONS()
    {
        return "customReactions";
    }

    static get SETTING_GENERAL_AUTOMATIONS()
    {
        return "generalReactions";
    }

    static get SETTING_FOLDERS()
    {
        return "activationFolders";
    }

    static get SETTING_STARTUP_SCRIPTS()
    {
        return "startupScripts";
    }

    static builtinStartups = [];
    static _mergedItemAutomations = null;
    static _mergedGeneralAutomations = null;
    static _offFolderKeys = null;

    static initialize()
    {
        Hooks.on('lancer-automations.clearCaches', () =>
        {
            AutomationManager._mergedItemAutomations = null;
            AutomationManager._mergedGeneralAutomations = null;
            AutomationManager._offFolderKeys = null;
        });

        game.settings.register(AutomationManager.ID, AutomationManager.SETTING_AUTOMATIONS, {
            name: "LA.settings.customReactions.name",
            hint: "LA.settings.customReactions.hint",
            scope: "world",
            config: false,
            type: Object,
            default: {},
            onChange: () => Hooks.callAll('lancer-automations.clearCaches')
        });

        game.settings.register(AutomationManager.ID, AutomationManager.SETTING_GENERAL_AUTOMATIONS, {
            name: "LA.settings.generalReactions.name",
            hint: "LA.settings.generalReactions.hint",
            scope: "world",
            config: false,
            type: Object,
            default: {},
            onChange: () => Hooks.callAll('lancer-automations.clearCaches')
        });

        game.settings.registerMenu(AutomationManager.ID, "reactionConfig", {
            name: "LA.settings.reactionConfig.name",
            label: "LA.settings.reactionConfig.label",
            hint: "LA.settings.reactionConfig.hint",
            icon: "fas fa-bolt",
            type: AutomationConfig,
            restricted: true
        });

        game.settings.register(AutomationManager.ID, AutomationManager.SETTING_FOLDERS, {
            name: "LA.settings.activationFolders.name",
            hint: "LA.settings.activationFolders.hint",
            scope: "world",
            config: false,
            type: Array,
            default: [],
            onChange: () => Hooks.callAll('lancer-automations.clearCaches')
        });

        game.settings.register(AutomationManager.ID, AutomationManager.SETTING_STARTUP_SCRIPTS, {
            name: "LA.settings.startupScripts.name",
            hint: "LA.settings.startupScripts.hint",
            scope: "world",
            config: false,
            type: Array,
            default: []
        });

        game.settings.register(AutomationManager.ID, "enableLaSossisDefault", {
            name: "LA.settings.enableLaSossisDefault.name",
            hint: "LA.settings.enableLaSossisDefault.hint",
            scope: "world",
            config: false,
            type: Boolean,
            default: true,
            requiresReload: true,
            onChange: () => Hooks.callAll('lancer-automations.clearCaches')
        });

        game.settings.register(AutomationManager.ID, "defaultFolderOff", {
            scope: "world",
            config: false,
            type: Array,
            default: [],
            onChange: () => Hooks.callAll('lancer-automations.clearCaches')
        });

        game.settings.register(AutomationManager.ID, "enableLaSossisItems", {
            name: "LA.settings.enableLaSossisItems.name",
            hint: "LA.settings.enableLaSossisItems.hint",
            scope: "world",
            config: false,
            type: Boolean,
            default: false,
            requiresReload: true
        });

        game.settings.register(AutomationManager.ID, "enablePersonalStuff", {
            name: "LA.settings.enablePersonalStuff.name",
            hint: "LA.settings.enablePersonalStuff.hint",
            scope: "world",
            config: false,
            type: Boolean,
            default: false,
            requiresReload: true
        });
    }

    static getFolders()
    {
        return getModuleSetting(AutomationManager.SETTING_FOLDERS) || [];
    }

    static async saveFolders(folders)
    {
        await game.settings.set(AutomationManager.ID, AutomationManager.SETTING_FOLDERS, folders);
    }

    static getStartupScripts()
    {
        return getModuleSetting(AutomationManager.SETTING_STARTUP_SCRIPTS) || [];
    }

    static async saveStartupScripts(scripts)
    {
        await game.settings.set(AutomationManager.ID, AutomationManager.SETTING_STARTUP_SCRIPTS, scripts);
    }

    static async createFolder(name)
    {
        const path = folderPath(name);
        const folders = AutomationManager.getFolders();
        if (!path || folders.some(folder => folder.name === path))
            return;
        await AutomationManager.saveFolders(withAncestors(folders, path));
    }

    static async renameFolder(oldName, newName)
    {
        const folders = renamedFolders(AutomationManager.getFolders(), oldName, newName);
        if (folders)
            await AutomationManager.saveFolders(folders);
    }

    static async moveFolder(name, parent)
    {
        const leaf = name.split('/').at(-1);
        if (parent && isInFolder(parent, name))
            return;
        await AutomationManager.renameFolder(name, parent ? `${parent}/${leaf}` : leaf);
    }

    static async deleteFolder(name)
    {
        await AutomationManager.saveFolders(AutomationManager.getFolders().filter(folder => !isInFolder(folder.name, name)));
    }

    static folderItems(name)
    {
        return AutomationManager.getFolders().filter(folder => isInFolder(folder.name, name)).flatMap(folder => folder.items ?? []);
    }

    static async setFolderEnabled(name, enabled)
    {
        const folders = withAncestors(AutomationManager.getFolders(), name);
        const folder = folders.find(entry => entry.name === name);
        if (enabled)
            delete folder.disabled;
        else
            folder.disabled = true;
        await AutomationManager.saveFolders(folders);
    }

    static async setDefaultFolderEnabled(path, enabled)
    {
        const off = new Set(getModuleSetting('defaultFolderOff') ?? []);
        if (enabled)
            off.delete(path);
        else
            off.add(path);
        await game.settings.set(AutomationManager.ID, 'defaultFolderOff', [...off]);
    }

    static folderOff(path, folders = AutomationManager.getFolders())
    {
        return folders.find(folder => folder.disabled && isInFolder(path, folder.name)) ?? null;
    }

    static _withFolderOff(entry, key)
    {
        if (!entry)
            return entry;

        if (!AutomationManager._offFolderKeys)
        {
            const folders = AutomationManager.getFolders();
            const keys = new Set(folders.filter(folder => AutomationManager.folderOff(folder.name, folders)).flatMap(folder => folder.items ?? []));
            const defaultOff = getModuleSetting('defaultFolderOff') ?? [];

            if (defaultOff.length)
            {
                const offPath = category => defaultOff.some(path => isInFolder(folderPath(category) || 'Other', path));
                for (const [lid, defaultEntry] of Object.entries(getDefaultItemAutomationRegistry()))
                {
                    if (offPath(defaultEntry?.category))
                        keys.add(`item::${lid}`);
                }
                for (const [name, defaultEntry] of Object.entries(getDefaultGeneralAutomationRegistry()))
                {
                    if (offPath(defaultEntry?.category))
                        keys.add(`general::${name}`);
                }
            }
            AutomationManager._offFolderKeys = keys;
        }

        if (!AutomationManager._offFolderKeys.has(key))
            return entry;
        return Array.isArray(entry.reactions)
            ? { ...entry, enabled: false, reactions: entry.reactions.map(sub => ({ ...sub, enabled: false })) }
            : { ...entry, enabled: false };
    }

    static async assignToFolder(folderName, activationKey)
    {
        const folders = AutomationManager.getFolders();
        for (const folder of folders)
            folder.items = folder.items.filter(itemKey => itemKey !== activationKey);

        const target = folders.find(folder => folder.name === folderName);
        if (target)
            target.items.push(activationKey);
        await AutomationManager.saveFolders(folders);
    }

    static async unassignFromFolder(activationKey)
    {
        const folders = AutomationManager.getFolders();
        for (const folder of folders)
            folder.items = folder.items.filter(itemKey => itemKey !== activationKey);
        await AutomationManager.saveFolders(folders);
    }

    static getAllAutomations()
    {
        const defaults = getDefaultItemAutomationRegistry();
        const userSaved = getModuleSetting(AutomationManager.SETTING_AUTOMATIONS) || {};
        const merged = { ...defaults };

        for (const [lid, userEntry] of Object.entries(userSaved))
        {
            const def = defaults[lid];

            if (!def)
            {
                merged[lid] = userEntry;
                continue;
            }

            // Layer user saved over its default so stubs like { enabled: false } inherit triggers/evaluate/etc.
            merged[lid] = {
                ...def,
                ...userEntry,
                reactions: Array.isArray(userEntry.reactions)
                    ? userEntry.reactions.map((userAutomation, index) => ({ ...(def.reactions?.[index] ?? {}), ...(userAutomation ?? {}) }))
                    : (def.reactions ?? []),
            };
        }

        return merged;
    }

    static getAutomations(lid)
    {
        AutomationManager._mergedItemAutomations ??= AutomationManager.getAllAutomations();
        return AutomationManager._withFolderOff(AutomationManager._mergedItemAutomations[lid], `item::${lid}`);
    }

    static newSavedItemEntry(lid, itemType = "any")
    {
        const defaultAutomations = getDefaultItemAutomationRegistry()[lid]?.reactions ?? [];
        return { itemType, reactions: defaultAutomations.map(defaultAutomation => ({ enabled: defaultAutomation.enabled !== false })) };
    }

    static getGeneralAutomations()
    {
        const defaults = getDefaultGeneralAutomationRegistry();
        const userSaved = getModuleSetting(AutomationManager.SETTING_GENERAL_AUTOMATIONS) || {};

        const result = {};

        for (const [name, def] of Object.entries(defaults))
        {
            const saved = userSaved[name];
            if (!saved)
                result[name] = def;
            else if (Array.isArray(def.reactions))
            {
                // Group: a full saved sub replaces its default sub, enabled-only saves just toggle.
                // A legacy flat save applies to the one sub sharing its trigger set, a flat on/off to every sub.
                const savedSubs = Array.isArray(saved.reactions) ? saved.reactions : null;
                const legacyToggle = !savedSubs && saved.triggers === undefined;

                const legacyIdx = (!savedSubs && saved.triggers !== undefined)
                    ? def.reactions.findIndex(sub => sameTriggerSet(sub.triggers, saved.triggers))
                    : -1;

                result[name] = {
                    ...def,
                    reactions: def.reactions.map((subAutomation, index) =>
                    {
                        const savedSub = savedSubs ? savedSubs[index] : (legacyToggle || index === legacyIdx ? saved : undefined);
                        if (!savedSub)
                            return subAutomation;
                        if (savedSub.triggers !== undefined)
                            return savedSub;
                        return savedSub.enabled === undefined ? subAutomation : { ...subAutomation, enabled: savedSub.enabled };
                    })
                };
            }
            else if (saved.triggers !== undefined)
                result[name] = saved; // full save shadows a flat default
            else
                result[name] = { ...def, ...saved };
        }

        for (const [name, saved] of Object.entries(userSaved))
        {
            if (!(name in defaults))
                result[name] = saved;
        }

        return result;
    }

    static getGeneralAutomation(name)
    {
        AutomationManager._mergedGeneralAutomations ??= AutomationManager.getGeneralAutomations();
        return AutomationManager._withFolderOff(AutomationManager._mergedGeneralAutomations[name], `general::${name}`);
    }

    static getRunnableGeneralAutomations()
    {
        return Object.fromEntries(Object.entries(AutomationManager.getGeneralAutomations()).map(([name, entry]) => [name, AutomationManager._withFolderOff(entry, `general::${name}`)]));
    }

    /**
     * @param {{ name?: string, lid?: string, index?: number }} target `{ name }` for a general automation, `{ lid }` for an item one. `index` picks one sub-automation.
     * @returns {boolean|null} Whether it runs, null when nothing matches
     */
    static isAutomationEnabled(target)
    {
        const entry = target?.lid ? AutomationManager.getAutomations(target.lid) : AutomationManager.getGeneralAutomation(target?.name);
        if (!entry)
            return null;
        if (!Array.isArray(entry.reactions))
            return entry.enabled !== false;

        const hasIndex = target.index !== undefined && target.index !== null;
        const subs = (target.lid || hasIndex) ? [entry.reactions[hasIndex ? target.index : 0]] : entry.reactions;

        if (!subs.length || subs.some(sub => !sub))
            return null;
        return subs.every(sub => sub.enabled !== false);
    }

    /**
     * Turn an automation on or off, like its toggle in the Automation Manager. Players go through the GM.
     * @param {{ name?: string, lid?: string, index?: number }} target See isAutomationEnabled
     * @param {boolean} enabled
     * @returns {Promise<boolean|null>} The new state, null when nothing matches
     */
    static async setAutomationEnabled(target, enabled)
    {
        if (AutomationManager.isAutomationEnabled(target) === null)
            return null;

        const state = !!enabled;

        if (!game.user.isGM)
        {
            const { socketRequestWithAck } = await import('../socket.js');
            return (await socketRequestWithAck('setAutomationEnabled', { target, enabled: state })) ?? null;
        }

        if (target.lid)
        {
            const index = target.index ?? 0;
            const userItemSettings = getModuleSetting(AutomationManager.SETTING_AUTOMATIONS) || {};
            userItemSettings[target.lid] ??= AutomationManager.newSavedItemEntry(target.lid, getDefaultItemAutomationRegistry()[target.lid]?.itemType);
            const entry = userItemSettings[target.lid];
            if (!Array.isArray(entry.reactions))
                entry.reactions = [];
            entry.reactions[index] = { ...(entry.reactions[index] ?? {}), enabled: state };
            await game.settings.set(AutomationManager.ID, AutomationManager.SETTING_AUTOMATIONS, userItemSettings);
        }
        else
        {
            const userSaved = getModuleSetting(AutomationManager.SETTING_GENERAL_AUTOMATIONS) || {};
            const merged = AutomationManager.getGeneralAutomation(target.name);
            userSaved[target.name] ??= {};
            const saved = userSaved[target.name];

            if (Array.isArray(merged.reactions))
            {
                if (!Array.isArray(saved.reactions))
                    saved.reactions = [];

                const hasIndex = target.index !== undefined && target.index !== null;
                const indexes = hasIndex ? [target.index] : merged.reactions.map((_, index) => index);
                for (const index of indexes)
                    saved.reactions[index] = { ...(saved.reactions[index] ?? {}), enabled: state };
            }
            else
                saved.enabled = state;
            await game.settings.set(AutomationManager.ID, AutomationManager.SETTING_GENERAL_AUTOMATIONS, userSaved);
        }

        clearScriptCache();
        return AutomationManager.isAutomationEnabled(target);
    }

    /**
     * @param {{ name?: string, lid?: string, index?: number }} target See isAutomationEnabled
     * @returns {Promise<boolean|null>} The new state, null when nothing matches
     */
    static async toggleAutomation(target)
    {
        const current = AutomationManager.isAutomationEnabled(target);
        return current === null ? null : AutomationManager.setAutomationEnabled(target, !current);
    }

    static async saveGeneralAutomation(name, automation)
    {
        const userSaved = getModuleSetting(AutomationManager.SETTING_GENERAL_AUTOMATIONS) || {};
        userSaved[name] = automation;
        clearScriptCache();
        await game.settings.set(AutomationManager.ID, AutomationManager.SETTING_GENERAL_AUTOMATIONS, userSaved);
    }

    static async deleteGeneralAutomation(name, index = null)
    {
        const userSaved = getModuleSetting(AutomationManager.SETTING_GENERAL_AUTOMATIONS) || {};
        if (!userSaved[name])
            return;

        const idx = (index === null || index === undefined || index === '') ? null : Number.parseInt(index);
        const automations = userSaved[name].reactions;
        const isDefaultGroup = Array.isArray(getDefaultGeneralAutomationRegistry()[name]?.reactions);

        if (isDefaultGroup && Number.isFinite(idx) && Array.isArray(automations) && idx >= 0 && idx < automations.length)
        {
            // Slots are aligned to the default group's indices, so clear instead of splicing
            automations[idx] = null;
            if (automations.every(sub => !sub || Object.keys(sub).length === 0))
                delete userSaved[name];
        }
        else if (Number.isFinite(idx) && Array.isArray(automations) && automations.length > 1 && idx >= 0 && idx < automations.length)
            automations.splice(idx, 1);
        else
            delete userSaved[name];
        clearScriptCache();
        await game.settings.set(AutomationManager.ID, AutomationManager.SETTING_GENERAL_AUTOMATIONS, userSaved);
    }

    // Legacy export/import stays workshop-agnostic
    static stripWorkshopIds(value)
    {
        if (Array.isArray(value))
            return value.map(entry => AutomationManager.stripWorkshopIds(entry));

        if (value && typeof value === 'object')
        {
            const result = {};

            for (const [key, sub] of Object.entries(value))
            {
                if (key === 'workshopId')
                    continue;
                result[key] = AutomationManager.stripWorkshopIds(sub);
            }

            return result;
        }

        return value;
    }

    static async dropWorldStateSettings(data)
    {
        const worldState = await getWorldStateSettings();
        for (const key of Object.keys(data?.settings ?? {}))
        {
            if (worldState.has(key))
                delete data.settings[key];
        }
    }

    static async exportAutomations()
    {
        const itemReactions = AutomationManager.stripWorkshopIds(getModuleSetting(AutomationManager.SETTING_AUTOMATIONS) || {});
        const generalReactions = AutomationManager.stripWorkshopIds(getModuleSetting(AutomationManager.SETTING_GENERAL_AUTOMATIONS) || {});

        const startupScripts = AutomationManager.stripWorkshopIds((getModuleSetting(AutomationManager.SETTING_STARTUP_SCRIPTS) || [])
            .filter(script => !script.builtin));

        const skip = new Set([
            AutomationManager.SETTING_AUTOMATIONS,
            AutomationManager.SETTING_GENERAL_AUTOMATIONS,
            AutomationManager.SETTING_STARTUP_SCRIPTS,
            AutomationManager.SETTING_FOLDERS,
            ...await getWorldStateSettings(),
        ]);

        const settings = {};

        for (const setting of game.settings.settings.values())
        {
            if (setting.namespace !== AutomationManager.ID)
                continue;
            if (skip.has(setting.key))
                continue;

            const value = getModuleSetting(setting.key);
            if (value !== undefined)
                settings[setting.key] = value;
        }

        const externalSettings = {};
        const keybindings = {};

        try
        {
            const mod = await import('../setup/settingsMenus.js');

            for (const { module, key } of (mod.getExportableModuleBooleanFields?.() ?? []))
            {
                if (!game.modules.get(module)?.active)
                    continue;

                try
                {
                    externalSettings[`${module}.${key}`] = game.settings.get(module, key);
                }
                catch
                { /* skip */ }
            }

            for (const { module, key } of (mod.getExportableKeybindingFields?.() ?? []))
            {
                if (module !== AutomationManager.ID && !game.modules.get(module)?.active)
                    continue;

                const bindings = game.keybindings.bindings.get(`${module}.${key}`);
                if (Array.isArray(bindings))
                    keybindings[`${module}.${key}`] = bindings.map(binding => ({ key: binding.key, modifiers: [...(binding.modifiers ?? [])] }));
            }
        }
        catch
        { /* settingsMenus unavailable */ }

        const exportData = {
            version: 2,
            exportDate: new Date().toISOString(),
            // LEGACY KEYS of the export file. See the note on AutomationManager.
            itemReactions,
            generalReactions,
            startupScripts,
            settings,
            externalSettings,
            keybindings,
        };

        const jsonStr = JSON.stringify(exportData, null, 2);
        globalThis.saveDataToFile(jsonStr, "application/json", `lancer-automations-${new Date().toISOString().slice(0, 10)}.json`);

        ui.notifications.info(localize('LA.notify.configurationExportedSuccessfully'));
    }

    static async applyImportSelection(data, selection)
    {
        try
        {
            const pickedItem = selection?.itemReactions ?? new Set();
            const pickedGeneral = selection?.generalReactions ?? new Set();
            const pickedStartup = selection?.startupScripts ?? new Set();
            const pickedSettings = selection?.settings ?? new Set();
            const pickedExternal = selection?.externalSettings ?? new Set();

            if (pickedItem.size && data.itemReactions)
            {
                const existing = getModuleSetting(AutomationManager.SETTING_AUTOMATIONS) || {};
                const merged = { ...existing };

                for (const lid of pickedItem)
                {
                    if (data.itemReactions[lid] !== undefined)
                        merged[lid] = data.itemReactions[lid];
                }

                await game.settings.set(AutomationManager.ID, AutomationManager.SETTING_AUTOMATIONS, merged);
            }

            if (pickedGeneral.size && data.generalReactions)
            {
                const existing = getModuleSetting(AutomationManager.SETTING_GENERAL_AUTOMATIONS) || {};
                const merged = { ...existing };

                for (const name of pickedGeneral)
                {
                    if (data.generalReactions[name] !== undefined)
                        merged[name] = data.generalReactions[name];
                }

                await game.settings.set(AutomationManager.ID, AutomationManager.SETTING_GENERAL_AUTOMATIONS, merged);
            }

            if (pickedStartup.size && Array.isArray(data.startupScripts))
            {
                const existing = getModuleSetting(AutomationManager.SETTING_STARTUP_SCRIPTS) || [];
                const existingKeys = new Set(existing.map(script => script.id ?? script.name));
                const merged = [...existing];

                for (let i = 0; i < data.startupScripts.length; i++)
                {
                    const script = data.startupScripts[i];
                    const key = script?.id ?? script?.name ?? String(i);

                    if (!pickedStartup.has(String(key)))
                        continue;
                    if (existingKeys.has(key))
                        continue;
                    merged.push(script);
                    existingKeys.add(key);
                }

                await game.settings.set(AutomationManager.ID, AutomationManager.SETTING_STARTUP_SCRIPTS, merged);
            }

            if (pickedSettings.size && data.settings)
            {
                for (const settingKey of pickedSettings)
                {
                    if (!(settingKey in data.settings))
                        continue;
                    if (!game.settings.settings.get(`${AutomationManager.ID}.${settingKey}`))
                        continue;

                    try
                    {
                        await game.settings.set(AutomationManager.ID, settingKey, data.settings[settingKey]);
                    }
                    catch (error)
                    {
                        console.warn(`lancer-automations | failed to restore setting ${settingKey}:`, error);
                    }
                }
            }

            if (pickedExternal.size && data.externalSettings)
            {
                for (const composite of pickedExternal)
                {
                    if (!(composite in data.externalSettings))
                        continue;

                    const dot = composite.indexOf('.');
                    if (dot < 0)
                        continue;

                    const moduleId = composite.slice(0, dot);
                    const settingKey = composite.slice(dot + 1);

                    if (!game.modules.get(moduleId)?.active)
                        continue;
                    if (!game.settings.settings.get(`${moduleId}.${settingKey}`))
                        continue;

                    try
                    {
                        await game.settings.set(moduleId, settingKey, data.externalSettings[composite]);
                    }
                    catch (error)
                    {
                        console.warn(`lancer-automations | failed to restore ${moduleId}.${settingKey}:`, error);
                    }
                }
            }

            const pickedKeybindings = selection?.keybindings ?? new Set();

            if (pickedKeybindings.size && data.keybindings)
            {
                for (const composite of pickedKeybindings)
                {
                    if (!(composite in data.keybindings))
                        continue;

                    const dot = composite.indexOf('.');
                    if (dot < 0)
                        continue;

                    const moduleId = composite.slice(0, dot);
                    const settingKey = composite.slice(dot + 1);

                    if (moduleId !== AutomationManager.ID && !game.modules.get(moduleId)?.active)
                        continue;
                    if (!game.keybindings.actions.get(`${moduleId}.${settingKey}`))
                        continue;

                    try
                    {
                        await game.keybindings.set(moduleId, settingKey, data.keybindings[composite]);
                    }
                    catch (error)
                    {
                        console.warn(`lancer-automations | failed to restore keybinding ${moduleId}.${settingKey}:`, error);
                    }
                }
            }

            clearScriptCache();
            ui.notifications.info(localize('LA.notify.importApplied'));
            return true;
        }
        catch (error)
        {
            ui.notifications.error(localizeFormat('LA.notify.importApplyFailed', { error: error.message }));
            return false;
        }
    }
}
