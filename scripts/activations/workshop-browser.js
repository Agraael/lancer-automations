import { AutomationManager, AutomationEditor, StartupScriptEditor, clearScriptCache } from "./automation-manager.js";
import { getModuleSetting } from "../tools/settings-utils.js";
import { escapeHtml as esc, localize, localizeFormat } from "../tools/string-utils.js";
import { getSupabase } from "../setup/supabase-client.js";
import { getOrCreateInstallId } from "../setup/telemetry.js";
import { LADialog } from "../tools/la-dialog.js";
import { renderLATemplateSync } from "../tools/template-utils.js";

const REPO_OWNER = 'Agraael';
const REPO_NAME = 'Lancer-automations-workshop';
const REPO_BRANCH = 'main';
const REPO_URL = `https://github.com/${REPO_OWNER}/${REPO_NAME}`;
const CONTRIBUTE_URL = `${REPO_URL}#putting-something-in`;
const TREE_URL = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/git/trees/${REPO_BRANCH}?recursive=1`;
const RAW_BASE = `https://raw.githubusercontent.com/${REPO_OWNER}/${REPO_NAME}/${REPO_BRANCH}/`;
const PACK_TYPE = 'lancer-automations-pack';

const AUTOMATION_FIELDS = [
    'reactionPath', 'triggers', 'evaluate', 'comments', 'triggerDescription', 'effectDescription',
    'isReaction', 'actionType', 'frequency', 'checkReaction', 'requireCanProvoke', 'checkUsage',
    'autoActivate', 'awaitActivationCompletion', 'onlyOnSourceMatch', 'activationType', 'activationMode',
    'activationMacro', 'activationCode', 'onInit', 'onMessage', 'triggerSelf', 'triggerOther',
    'outOfCombat', 'dispositionFilter', 'triggerTarget', 'triggerEnvironment', 'sceneReactor', 'sceneId', 'runsOn'
];

const STATS_VIEW = 'workshop_stats';

const state = {
    tree: null,
    treeFetchedAt: 0,
    files: new Map(),
    terms: new Map(),
    stats: new Map(),
    liked: new Set(),
    statsFetchedAt: 0,
    search: '',
    view: { mode: 'list', author: null },
    checked: new Set(),
    manager: null,
    root: null
};

// Remote access

async function fetchTree(force = false)
{
    if (state.tree && !force)
        return state.tree;

    const response = await fetch(TREE_URL, { cache: 'no-store' });
    if (!response.ok)
        throw new Error(`GitHub tree request failed (${response.status})`);

    const data = await response.json();
    state.tree = (data.tree || []).filter(entry => entry.type === 'blob');
    state.treeFetchedAt = Date.now();
    return state.tree;
}

async function fetchFile(path, force = false)
{
    if (!force && state.files.has(path))
        return state.files.get(path);

    const url = RAW_BASE + path.split('/').map(encodeURIComponent).join('/');
    const response = await fetch(url, { cache: 'no-store' });

    if (!response.ok)
        throw new Error(`Fetch failed for ${path} (${response.status})`);

    const text = await response.text();
    state.files.set(path, text);
    state.terms.delete(path);
    return text;
}

// Likes and downloads (Supabase, keyed by workshopId)

async function fetchStats(force = false)
{
    if (state.statsFetchedAt && !force)
        return;

    try
    {
        const client = getSupabase();
        const installId = await getOrCreateInstallId();

        const [statsRes, likedRes] = await Promise.all([
            client.from(STATS_VIEW).select('workshop_id, likes, installs, downloads'),
            client.rpc('workshop_liked_ids', { p_install: installId })
        ]);

        if (statsRes.error)
            throw statsRes.error;
        if (likedRes.error)
            throw likedRes.error;
        state.stats = new Map((statsRes.data || []).map(row => [row.workshop_id, row]));
        state.liked = new Set(likedRes.data || []);
        state.statsFetchedAt = Date.now();
    }
    catch (err)
    {
        console.warn('lancer-automations | Workshop stats unavailable:', err);
    }
}

async function setLike(workshopId, liked)
{
    const { error } = await getSupabase().rpc('workshop_set_like', {
        p_id: workshopId,
        p_install: await getOrCreateInstallId(),
        p_liked: liked
    });

    if (error)
        throw error;
}

async function recordDownload(workshopId)
{
    try
    {
        const { error } = await getSupabase().rpc('workshop_record_download', {
            p_id: workshopId,
            p_install: await getOrCreateInstallId()
        });

        if (error)
            throw error;
    }
    catch (err)
    {
        console.warn('lancer-automations | Workshop download not recorded:', err);
    }
}

// Tree parsing and identity

function getContributors()
{
    const contributors = new Map();

    for (const entry of (state.tree || []))
    {
        const match = entry.path.match(/^contributors\/([^/]+)\/(.+)$/);
        if (!match || match[1] === '_template')
            continue;

        const [, author, rel] = match;
        if (!contributors.has(author))
            contributors.set(author, { author, listMd: null, automations: [], packs: [], startups: [] });

        const contributor = contributors.get(author);
        if (/^list\.md$/i.test(rel))
            contributor.listMd = entry.path;
        else if (/^Automations\/[^/]+\.json$/i.test(rel))
            contributor.automations.push(entry.path);
        else if (/^Packs\/[^/]+\.json$/i.test(rel))
            contributor.packs.push(entry.path);
        else if (/^Startups\/[^/]+\.json$/i.test(rel))
            contributor.startups.push(entry.path);
    }

    return [...contributors.values()].sort((first, second) => first.author.localeCompare(second.author));
}

function pathWorkshopId(path)
{
    return path.replace(/^contributors\//, '');
}

function authorOfId(workshopId)
{
    return String(workshopId).split('/')[0];
}

function fileNameOf(path)
{
    return path.split('/').pop();
}

function classifyPayload(json)
{
    if (json?.type === PACK_TYPE)
        return 'pack';
    if (json?.reaction && typeof json.reaction === 'object')
        return 'automation';
    if (typeof json?.code === 'string')
        return 'startup';
    return 'unknown';
}

// Local lookup and comparison

function findLocalByWorkshopId(workshopId)
{
    const items = getModuleSetting(AutomationManager.SETTING_AUTOMATIONS) || {};

    for (const [lid, group] of Object.entries(items))
    {
        const automations = group?.reactions || [];

        for (let index = 0; index < automations.length; index++)
        {
            if (automations[index]?.workshopId === workshopId)
                return { kind: 'item', lid, index, entry: automations[index] };
        }
    }

    const generals = getModuleSetting(AutomationManager.SETTING_GENERAL_AUTOMATIONS) || {};

    for (const [name, entry] of Object.entries(generals))
    {
        if (entry?.workshopId === workshopId)
            return { kind: 'general', name, entry };
    }

    const startups = getModuleSetting(AutomationManager.SETTING_STARTUP_SCRIPTS) || [];

    for (const script of startups)
    {
        if (script?.workshopId === workshopId)
            return { kind: 'startup', id: script.id, entry: script };
    }

    return null;
}

function comparableAutomation(automation)
{
    const result = {};

    for (const field of AUTOMATION_FIELDS)
    {
        let value = automation?.[field];
        if (typeof value === 'function')
            value = value.toString();
        result[field] = value ?? null;
    }

    if (!Array.isArray(result.dispositionFilter) || result.dispositionFilter.length === 0)
        result.dispositionFilter = null;
    return result;
}

function automationsEqual(remote, local)
{
    return foundry.utils.objectsEqual(comparableAutomation(remote), comparableAutomation(local));
}

/** @returns {'new'|'update'|'ok'|'broken'|null} null = content not fetched yet */
function fileStatus(path)
{
    const text = state.files.get(path);
    if (text === undefined)
        return null;

    let json;

    try
    {
        json = JSON.parse(text);
    }
    catch
    {
        return 'broken';
    }

    const kind = classifyPayload(json);
    const workshopId = pathWorkshopId(path);

    if (kind === 'automation')
    {
        const local = findLocalByWorkshopId(workshopId);
        if (!local)
            return 'new';
        if (json.isGeneral && local.kind === 'general' && (json.name || json.lid) !== local.name)
            return 'update';
        return automationsEqual(json.reaction, local.entry) ? 'ok' : 'update';
    }

    if (kind === 'startup')
    {
        const local = findLocalByWorkshopId(workshopId);
        if (!local)
            return 'new';

        const sameCode = (local.entry.code || '') === (json.code || '');
        const sameDescription = (local.entry.description || '') === (json.description || '');
        return sameCode && sameDescription ? 'ok' : 'update';
    }

    if (kind === 'pack')
    {
        const statuses = packEntries(json, workshopId).map(entry => entry.status);
        if (!statuses.length)
            return 'broken';
        if (statuses.every(status => status === 'ok'))
            return 'ok';
        if (statuses.every(status => status === 'new'))
            return 'new';
        return 'update';
    }

    return 'broken';
}

// Pack contents

function packEntries(json, packWorkshopId)
{
    const entries = [];

    for (const [lid, group] of Object.entries(json.itemReactions || {}))
    {
        const workshopId = `${packWorkshopId}::item::${lid}`;
        entries.push({ section: 'item', key: lid, label: lid, workshopId, group, status: packItemStatus(workshopId, group) });
    }

    for (const [name, automation] of Object.entries(json.generalReactions || {}))
    {
        const workshopId = `${packWorkshopId}::general::${name}`;
        const local = findLocalByWorkshopId(workshopId);
        let status = 'new';

        if (local)
            status = (local.name === name && automationsEqual(automation, local.entry)) ? 'ok' : 'update';
        entries.push({ section: 'general', key: name, label: name, workshopId, reaction: automation, status });
    }

    for (const script of (json.startupScripts || []))
    {
        const key = script.id ?? script.name ?? '';
        const workshopId = `${packWorkshopId}::startup::${key}`;
        const local = findLocalByWorkshopId(workshopId);
        let status = 'new';

        if (local)
            status = ((local.entry.code || '') === (script.code || '')) ? 'ok' : 'update';
        entries.push({ section: 'startup', key, label: script.name || key, workshopId, script, status });
    }

    return entries;
}

function packItemStatus(workshopId, group)
{
    const items = getModuleSetting(AutomationManager.SETTING_AUTOMATIONS) || {};
    const localAutomations = [];

    for (const localGroup of Object.values(items))
    {
        for (const automation of (localGroup?.reactions || []))
        {
            if (automation?.workshopId === workshopId)
                localAutomations.push(automation);
        }
    }

    const remote = group?.reactions || [];
    if (!localAutomations.length)
        return 'new';
    if (localAutomations.length !== remote.length)
        return 'update';
    return remote.every((automation, index) => automationsEqual(automation, localAutomations[index])) ? 'ok' : 'update';
}

// Import engine

async function importAutomationPayload(json, workshopId)
{
    const author = authorOfId(workshopId);

    if (json.isGeneral)
    {
        const name = json.name || json.lid;
        if (!name)
            throw new Error('General activation without a name.');

        const generals = getModuleSetting(AutomationManager.SETTING_GENERAL_AUTOMATIONS) || {};

        for (const [otherName, other] of Object.entries(generals))
        {
            if (other?.workshopId === workshopId && otherName !== name)
                delete generals[otherName];
        }

        generals[name] = { ...json.reaction, workshopId };
        await game.settings.set(AutomationManager.ID, AutomationManager.SETTING_GENERAL_AUTOMATIONS, generals);
        await AutomationManager.createFolder(author);
        await AutomationManager.assignToFolder(author, `general::${name}`);
    }
    else
    {
        const lid = json.lid;
        if (!lid)
            throw new Error('Item activation without a LID.');

        const items = getModuleSetting(AutomationManager.SETTING_AUTOMATIONS) || {};
        const newAutomation = { ...json.reaction, workshopId };
        let placed = false;

        for (const [otherLid, group] of Object.entries(items))
        {
            const automations = group?.reactions || [];
            const index = automations.findIndex(automation => automation?.workshopId === workshopId);

            if (index < 0)
                continue;
            if (otherLid === lid)
            {
                automations[index] = newAutomation;
                placed = true;
            }
            else
                automations.splice(index, 1);
        }

        if (!placed)
        {
            if (!items[lid])
                items[lid] = AutomationManager.newSavedItemEntry(lid);
            items[lid].reactions.push(newAutomation);
        }

        await game.settings.set(AutomationManager.ID, AutomationManager.SETTING_AUTOMATIONS, items);
        await AutomationManager.createFolder(author);
        await AutomationManager.assignToFolder(author, `item::${lid}`);
    }
}

async function importStartupPayload(json, workshopId, fileName)
{
    const author = authorOfId(workshopId);
    const scripts = getModuleSetting(AutomationManager.SETTING_STARTUP_SCRIPTS) || [];
    const name = `${author} - ${String(fileName).replace(/\.json$/i, '')}`;
    const index = scripts.findIndex(script => script?.workshopId === workshopId);

    const entry = {
        id: index >= 0 ? scripts[index].id : foundry.utils.randomID(),
        name,
        description: json.description || '',
        enabled: index >= 0 ? scripts[index].enabled !== false : json.enabled !== false,
        code: json.code || '',
        workshopId
    };

    if (index >= 0)
        scripts[index] = entry;
    else
        scripts.push(entry);
    await game.settings.set(AutomationManager.ID, AutomationManager.SETTING_STARTUP_SCRIPTS, scripts);
}

async function importPackEntry(entry)
{
    const author = authorOfId(entry.workshopId);
    if (entry.section === 'item')
    {
        const items = getModuleSetting(AutomationManager.SETTING_AUTOMATIONS) || {};

        for (const group of Object.values(items))
        {
            const automations = group?.reactions || [];

            for (let index = automations.length - 1; index >= 0; index--)
            {
                if (automations[index]?.workshopId === entry.workshopId)
                    automations.splice(index, 1);
            }
        }

        if (!items[entry.key])
            items[entry.key] = AutomationManager.newSavedItemEntry(entry.key, entry.group?.itemType || 'any');
        for (const automation of (entry.group?.reactions || []))
            items[entry.key].reactions.push({ ...automation, workshopId: entry.workshopId });
        await game.settings.set(AutomationManager.ID, AutomationManager.SETTING_AUTOMATIONS, items);
        await AutomationManager.createFolder(author);
        await AutomationManager.assignToFolder(author, `item::${entry.key}`);
    }
    else if (entry.section === 'general')
        await importAutomationPayload({ isGeneral: true, name: entry.key, reaction: entry.reaction }, entry.workshopId);
    else if (entry.section === 'startup')
        await importStartupPayload(entry.script, entry.workshopId, entry.script.name || entry.key);
}

/** @returns {Promise<number>} imported entry count */
async function importPath(path)
{
    const text = await fetchFile(path);
    const json = JSON.parse(text);
    const kind = classifyPayload(json);
    const workshopId = pathWorkshopId(path);
    let count = 0;

    if (kind === 'automation')
    {
        await importAutomationPayload(json, workshopId);
        count = 1;
    }
    else if (kind === 'startup')
    {
        await importStartupPayload(json, workshopId, fileNameOf(path));
        count = 1;
    }
    else if (kind === 'pack')
    {
        const entries = packEntries(json, workshopId);
        for (const entry of entries)
            await importPackEntry(entry);
        count = entries.length;
    }
    else
        throw new Error(`Unrecognized file content: ${path}`);
    await recordDownload(workshopId);
    return count;
}

async function afterImport()
{
    clearScriptCache();
    await fetchStats(true);
    state.manager?.render();
}

// Editors

async function openWorkshopFile(path)
{
    let json;

    try
    {
        json = JSON.parse(await fetchFile(path));
    }
    catch (err)
    {
        ui.notifications.error(localizeFormat('LA.notify.couldNotOpenFile', { file: fileNameOf(path), error: err.message }));
        renderCurrentView();
        return;
    }

    renderCurrentView();

    const kind = classifyPayload(json);
    const workshopId = pathWorkshopId(path);

    if (kind === 'automation')
    {
        new AutomationEditor({
            isGeneral: json.isGeneral === true,
            lid: json.lid || '',
            name: json.name || (json.isGeneral ? json.lid : ''),
            reaction: { ...json.reaction, workshopId },
            automationIndex: undefined,
            workshopPreview: true
        }).render(true);
    }
    else if (kind === 'startup')
    {
        const author = authorOfId(workshopId);
        const local = findLocalByWorkshopId(workshopId);
        new StartupScriptEditor({
            script: {
                id: local?.entry?.id || foundry.utils.randomID(),
                name: `${author} - ${fileNameOf(path).replace(/\.json$/i, '')}`,
                description: json.description || '',
                enabled: json.enabled !== false,
                code: json.code || '',
                workshopId
            },
            manager: state.manager,
            workshopPreview: true
        }).render(true);
    }
    else if (kind === 'pack')
        openWorkshopPackDialog(path, json);
    else
        ui.notifications.warn(localizeFormat('LA.notify.unrecognizedFile', { file: fileNameOf(path) }));
}

function openInnerPackEntryEditor(entry)
{
    if (entry.section === 'item')
    {
        const automation = entry.group?.reactions?.[0];
        if (!automation)
            return;
        new AutomationEditor({
            isGeneral: false,
            lid: entry.key,
            name: '',
            reaction: { ...automation, workshopId: entry.workshopId },
            automationIndex: undefined,
            workshopPreview: true
        }).render(true);
    }
    else if (entry.section === 'general')
    {
        new AutomationEditor({
            isGeneral: true,
            lid: entry.key,
            name: entry.key,
            reaction: { ...entry.reaction, workshopId: entry.workshopId },
            automationIndex: undefined,
            workshopPreview: true
        }).render(true);
    }
    else if (entry.section === 'startup')
    {
        new StartupScriptEditor({
            script: { ...entry.script, id: findLocalByWorkshopId(entry.workshopId)?.entry?.id || foundry.utils.randomID(), workshopId: entry.workshopId },
            manager: state.manager,
            workshopPreview: true
        }).render(true);
    }
}

// Search

function allWorkshopPaths()
{
    return getContributors().flatMap(contributor => [...contributor.automations, ...contributor.packs, ...contributor.startups]);
}

async function ensureAllFilesFetched()
{
    const missing = allWorkshopPaths().filter(path => !state.files.has(path));
    if (missing.length)
        await Promise.allSettled(missing.map(path => fetchFile(path)));
}

/** Lowercased strings a file can be found by: path, name, LIDs, pack entry keys. */
function searchTerms(path)
{
    if (state.terms.has(path))
        return state.terms.get(path);

    const terms = [pathWorkshopId(path)];
    const text = state.files.get(path);
    let json = null;

    try
    {
        json = text === undefined ? null : JSON.parse(text);
    }
    catch
    {
        json = null;
    }

    const kind = classifyPayload(json);
    if (kind === 'automation')
        terms.push(json.name, json.lid);
    else if (kind === 'pack')
    {
        terms.push(json.name, ...Object.keys(json.itemReactions || {}), ...Object.keys(json.generalReactions || {}),
            ...(json.startupScripts || []).map(script => script?.name));
    }
    else if (kind === 'startup')
        terms.push(json.name);

    const lowered = terms.filter(term => typeof term === 'string' && term).map(term => term.toLowerCase());
    state.terms.set(path, lowered);
    return lowered;
}

function matchesSearch(path, query)
{
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const terms = searchTerms(path);
    return words.every(word => terms.some(term => term.includes(word)));
}

// Rendering helpers

function statsView(workshopId)
{
    if (!state.statsFetchedAt)
        return null;

    const row = state.stats.get(workshopId);
    const installs = row?.installs || 0;
    return {
        id: workshopId,
        likes: row?.likes || 0,
        installs,
        liked: state.liked.has(workshopId),
        installTitle: `Imported by ${installs} install${installs === 1 ? '' : 's'}`,
    };
}

function statsHtml(workshopId)
{
    const view = statsView(workshopId);
    return view ? renderLATemplateSync('workshop/stats.html', view) : '';
}

function bindLike(statsEl)
{
    statsEl.querySelector('.la-ws-like')?.addEventListener('click', (event) =>
    {
        event.preventDefault();
        event.stopPropagation();
        toggleLike(statsEl.dataset.id);
    });
}

function refreshStats(workshopId)
{
    const selector = `.la-ws-stats[data-id="${CSS.escape(workshopId)}"]`;
    for (const statsEl of Array.from(document.querySelectorAll(selector)))
        statsEl.outerHTML = statsHtml(workshopId);
    for (const statsEl of Array.from(document.querySelectorAll(selector)))
        bindLike(statsEl);
}

async function toggleLike(workshopId)
{
    const liked = !state.liked.has(workshopId);
    const row = state.stats.get(workshopId) || { workshop_id: workshopId, likes: 0, installs: 0, downloads: 0 };

    const apply = (on) =>
    {
        if (on)
            state.liked.add(workshopId);
        else
            state.liked.delete(workshopId);
        row.likes = Math.max(0, row.likes + (on ? 1 : -1));
        state.stats.set(workshopId, row);
        refreshStats(workshopId);
    };

    apply(liked);

    try
    {
        await setLike(workshopId, liked);
    }
    catch (err)
    {
        apply(!liked);
        ui.notifications.warn(localizeFormat('LA.notify.workshopLikeFailed', { error: err.message }));
    }
}

function badgeView(status)
{
    const labels = {
        new: 'NEW',
        update: 'UPDATE',
        ok: 'OK',
        broken: 'BROKEN'
    };

    if (!status || !labels[status])
        return null;
    return { status, label: labels[status] };
}

function renderMarkdown(markdown)
{
    const showdownLib = globalThis.showdown;
    if (!showdownLib)
        return `<pre class="la-ws-raw">${esc(markdown)}</pre>`;

    let html;

    try
    {
        const converter = new showdownLib.Converter({ tables: true, strikethrough: true, ghCodeBlocks: true, simplifiedAutoLink: true });
        html = converter.makeHtml(markdown);
    }
    catch
    {
        return `<pre class="la-ws-raw">${esc(markdown)}</pre>`;
    }

    if (globalThis.DOMPurify)
        html = globalThis.DOMPurify.sanitize(html);
    return html;
}

function lastSyncLabel()
{
    if (!state.treeFetchedAt)
        return '';

    const minutes = Math.round((Date.now() - state.treeFetchedAt) / 60000);
    return minutes < 1 ? 'just now' : `${minutes} min ago`;
}

function renderCurrentView()
{
    if (!state.root)
        return;
    if (state.view.mode === 'contributor')
        renderContributorView(state.view.author);
    else
        renderListView();
}

// Main list view

function contributorSummary(contributor)
{
    const parts = [];
    if (contributor.automations.length)
        parts.push(`${contributor.automations.length} automation${contributor.automations.length === 1 ? '' : 's'}`);
    if (contributor.packs.length)
        parts.push(`${contributor.packs.length} pack${contributor.packs.length === 1 ? '' : 's'}`);
    if (contributor.startups.length)
        parts.push(`${contributor.startups.length} startup${contributor.startups.length === 1 ? '' : 's'}`);
    return parts.join(', ') || 'empty';
}

function contributorProgress(contributor)
{
    const paths = [...contributor.automations, ...contributor.packs, ...contributor.startups];
    if (!paths.length || !paths.every(path => state.files.has(path)))
        return null;

    const statuses = paths.map(path => fileStatus(path));
    const news = statuses.filter(status => status === 'new').length;
    const updates = statuses.filter(status => status === 'update').length;

    if (!news && !updates)
        return { done: true };
    return {
        news: news ? `${news} new` : '',
        both: !!(news && updates),
        updates: updates ? `${updates} update${updates === 1 ? '' : 's'}` : '',
    };
}

function contributorStatsView(contributor)
{
    if (!state.statsFetchedAt)
        return null;

    const paths = [...contributor.automations, ...contributor.packs, ...contributor.startups];
    let likes = 0;
    let installs = 0;

    for (const path of paths)
    {
        const row = state.stats.get(pathWorkshopId(path));
        likes += row?.likes || 0;
        installs += row?.installs || 0;
    }

    return {
        likes,
        installs,
        likeTitle: `${likes} like${likes === 1 ? '' : 's'}`,
        installTitle: `${installs} import${installs === 1 ? '' : 's'}`,
    };
}

function contributorRowViews()
{
    return getContributors().map(contributor => ({
        author: contributor.author,
        summary: contributorSummary(contributor),
        stats: contributorStatsView(contributor),
        progress: contributorProgress(contributor),
    }));
}

function searchRowViews()
{
    const hits = allWorkshopPaths().filter(path => matchesSearch(path, state.search));
    return hits.map(path => ({ path, control: fileControlView(path), author: authorOfId(pathWorkshopId(path)) }));
}

/** Fills the list shell: contributor folders, or flat file hits while a search is typed. */
function renderListBody(root)
{
    const searching = state.search.trim() !== '';

    root.querySelector('.la-ws-body').innerHTML = renderLATemplateSync('workshop/list-body.html', {
        searching,
        rows: searching ? searchRowViews() : contributorRowViews(),
        empty: searching ? 'No match.' : 'No contributors found.',
    });

    const importBar = root.querySelector('.la-ws-import-bar');
    importBar.style.display = searching ? '' : 'none';

    if (searching)
        wireFileControls(root);
    else
    {
        for (const row of root.querySelectorAll('.la-ws-contrib'))
            row.addEventListener('click', () => openContributor(row.dataset.author));
    }
}

async function importSelected()
{
    const paths = [...state.checked];
    if (!paths.length)
        return ui.notifications.warn(localize('LA.notify.nothingSelected'));

    let imported = 0;
    const failed = [];

    for (const path of paths)
    {
        try
        {
            imported += await importPath(path);
            state.checked.delete(path);
        }
        catch (err)
        {
            failed.push(`${fileNameOf(path)}: ${err.message}`);
        }
    }

    await afterImport();
    if (imported)
        ui.notifications.info(localizeFormat('LA.notify.importedWorkshopEntries', { count: imported, suffix: imported === 1 ? 'y' : 'ies' }));
    for (const message of failed)
        ui.notifications.error(localizeFormat('LA.notify.importFailed', { error: message }));
}

function renderListView()
{
    const root = state.root;
    root.innerHTML = renderLATemplateSync('workshop/list-view.html', { search: state.search, lastSync: lastSyncLabel(), count: state.checked.size });

    root.querySelector('.la-ws-refresh')?.addEventListener('click', async () =>
    {
        try
        {
            state.files.clear();
            state.terms.clear();
            await Promise.all([fetchTree(true), fetchStats(true)]);
        }
        catch (err)
        {
            ui.notifications.error(localizeFormat('LA.notify.workshopRefreshFailed', { error: err.message }));
        }

        renderCurrentView();
    });
    root.querySelector('.la-ws-contribute')?.addEventListener('click', () => window.open(CONTRIBUTE_URL, '_blank'));
    root.querySelector('.la-ws-import-selected')?.addEventListener('click', importSelected);

    const input = root.querySelector('.la-ws-search');
    let timer = null;
    let searchToken = 0;
    input?.addEventListener('input', () =>
    {
        clearTimeout(timer);
        timer = setTimeout(async () =>
        {
            const token = ++searchToken;
            state.search = input.value;
            if (state.search.trim() === '')
                state.checked.clear();
            else
                await ensureAllFilesFetched();
            if (token === searchToken && root.isConnected)
                renderListBody(root);
        }, 150);
    });

    if (state.search.trim() !== '')
    {
        ensureAllFilesFetched().then(() =>
        {
            if (root.isConnected)
                renderListBody(root);
        });
    }

    renderListBody(root);
}

// Contributor view

async function openContributor(author)
{
    state.view = { mode: 'contributor', author };
    state.checked.clear();
    const contributor = getContributors().find(candidate => candidate.author === author);
    if (!contributor)
        return renderListView();

    state.root.innerHTML = renderLATemplateSync('workshop/notice.html', { loading: true, text: 'Loading files...' });
    const paths = [...contributor.automations, ...contributor.packs, ...contributor.startups];
    if (contributor.listMd)
        paths.push(contributor.listMd);
    await Promise.allSettled(paths.map(path => fetchFile(path)));
    renderContributorView(author);
}

function fileControlView(path)
{
    return {
        checked: state.checked.has(path),
        name: fileNameOf(path),
        badge: badgeView(fileStatus(path)),
        stats: statsView(pathWorkshopId(path)),
    };
}

/** Replaces file references inside the rendered List.md with the interactive controls. */
function buildEnhancedList(contributor, allPaths)
{
    const listText = contributor.listMd ? state.files.get(contributor.listMd) : null;
    const container = document.createElement('div');
    container.className = 'la-ws-listmd';
    container.innerHTML = listText ? renderMarkdown(listText) : '';

    const lookup = new Map();

    for (const path of allPaths)
    {
        const rel = path.replace(/^contributors\/[^/]+\//, '');
        lookup.set(rel.toLowerCase(), path);
        lookup.set(fileNameOf(path).toLowerCase(), path);
    }

    const matched = new Set();

    for (const codeEl of [...container.querySelectorAll('code')])
    {
        const key = codeEl.textContent.trim().toLowerCase();
        const path = lookup.get(key);

        if (!path)
            continue;
        matched.add(path);
        const control = document.createElement('span');
        control.className = 'la-ws-file';
        control.dataset.path = path;
        control.innerHTML = renderLATemplateSync('workshop/file-control.html', fileControlView(path));
        codeEl.replaceWith(control);
    }

    return { container, matched };
}

function wireFileControls(root)
{
    for (const control of root.querySelectorAll('.la-ws-file[data-path]'))
    {
        const path = control.dataset.path;
        control.querySelector('.la-ws-open')?.addEventListener('click', () => openWorkshopFile(path));
        const statsEl = control.querySelector('.la-ws-stats');
        if (statsEl)
            bindLike(statsEl);
        control.querySelector('.la-ws-check')?.addEventListener('change', (event) =>
        {
            const checked = event.currentTarget.checked;
            if (checked)
                state.checked.add(path);
            else
                state.checked.delete(path);
            for (const twin of root.querySelectorAll(`.la-ws-file[data-path="${CSS.escape(path)}"] .la-ws-check`))
                twin.checked = checked;

            const counter = root.querySelector('.la-ws-count');
            if (counter)
                counter.textContent = String(state.checked.size);
        });
    }
}

function renderContributorView(author)
{
    const contributor = getContributors().find(candidate => candidate.author === author);
    if (!contributor)
        return renderListView();

    const allPaths = [...contributor.automations, ...contributor.packs, ...contributor.startups];
    const { container, matched } = buildEnhancedList(contributor, allPaths);
    const unlisted = allPaths.filter(path => !matched.has(path));
    const hasList = container.innerHTML.trim() !== '';

    state.root.innerHTML = renderLATemplateSync('workshop/contributor-view.html', {
        author,
        hasList,
        unlisted: unlisted.map(path => ({ path, control: fileControlView(path) })),
        count: state.checked.size,
    });

    const root = state.root;

    if (hasList)
        root.querySelector('.scrollable').prepend(container);

    root.querySelector('.la-ws-back')?.addEventListener('click', () =>
    {
        state.view = { mode: 'list', author: null };
        renderListView();
    });
    root.querySelector('.la-ws-github')?.addEventListener('click', () =>
    {
        const url = contributor.listMd
            ? `${REPO_URL}/blob/${REPO_BRANCH}/${contributor.listMd.split('/').map(encodeURIComponent).join('/')}`
            : `${REPO_URL}/tree/${REPO_BRANCH}/contributors/${encodeURIComponent(author)}`;

        window.open(url, '_blank');
    });
    for (const anchor of root.querySelectorAll('.la-ws-listmd a'))
        anchor.setAttribute('target', '_blank');

    wireFileControls(root);

    root.querySelector('.la-ws-import-selected')?.addEventListener('click', importSelected);
}

// Pack dialog

function openWorkshopPackDialog(path, json)
{
    const workshopId = pathWorkshopId(path);
    const author = authorOfId(workshopId);
    const entries = packEntries(json, workshopId);

    const sections = [
        ['item', 'Item activations'],
        ['general', 'General activations'],
        ['startup', 'Startup scripts']
    ];

    const view = {
        stats: statsView(workshopId),
        sections: sections.map(([section, label]) => ({
            label,
            rows: entries.filter(entry => entry.section === section).map(entry => ({
                id: entry.workshopId,
                label: entry.label,
                checked: entry.status !== 'ok',
                badge: badgeView(entry.status),
            })),
        })).filter(section => section.rows.length),
    };

    new LADialog({
        title: localizeFormat('LA.dialogTitle.packTitle', { name: json.name || fileNameOf(path), author }),
        content: renderLATemplateSync('workshop/pack-dialog.html', view),
        buttons: {
            import: {
                icon: '<i class="fas fa-file-import"></i>',
                label: localize('LA.reactionImport.importSelected'),
                callback: async (html) =>
                {
                    const chosen = new Set();
                    html.find('.la-wsp-check:checked').each((_index, element) => chosen.add(element.dataset.id));
                    const picked = entries.filter(entry => chosen.has(entry.workshopId));
                    if (!picked.length)
                        return ui.notifications.warn(localize('LA.notify.nothingSelected'));
                    for (const entry of picked)
                        await importPackEntry(entry);
                    await recordDownload(workshopId);
                    await afterImport();
                    ui.notifications.info(localizeFormat('LA.notify.importedEntriesFrom', { count: picked.length, suffix: picked.length === 1 ? 'y' : 'ies', source: json.name || fileNameOf(path) }));
                }
            },
            cancel: { icon: '<i class="fas fa-times"></i>', label: localize('LA.common.close') }
        },
        default: 'import',
        render: (html) =>
        {
            html.find('.la-wsp-open').on('click', (event) =>
            {
                const id = event.currentTarget.dataset.id;
                const entry = entries.find(candidate => candidate.workshopId === id);

                if (entry)
                    openInnerPackEntryEditor(entry);
            });

            const statsEl = html[0].querySelector('.la-ws-stats');
            if (statsEl)
                bindLike(statsEl);
        }
    }, { width: 520, classes: ['lancer-automations-dialog', 'lancer-dialog-base'] }).render(true);
}

// Entry point

export async function renderWorkshopTab(manager, root)
{
    state.manager = manager;
    state.root = root;

    if (!state.tree)
    {
        root.innerHTML = renderLATemplateSync('workshop/notice.html', { loading: true, text: 'Loading the workshop...' });

        try
        {
            await Promise.all([fetchTree(), fetchStats()]);
        }
        catch (err)
        {
            root.innerHTML = renderLATemplateSync('workshop/notice.html', { error: true, retry: true, text: `Could not reach the workshop: ${err.message}` });
            root.querySelector('.la-ws-retry')?.addEventListener('click', () => renderWorkshopTab(manager, root));
            return;
        }
    }

    renderCurrentView();
}
