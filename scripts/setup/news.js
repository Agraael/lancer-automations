import { getPendingUpdate } from "./version-check.js";
import { getModuleSetting } from "../tools/settings-utils.js";
import { localize } from "../tools/string-utils.js";
import { getSupabase } from "./supabase-client.js";
import { getOrCreateInstallId } from "./telemetry.js";
import { afterFirstRun } from "./first-run-queue.js";
import { LADialog } from "../tools/la-dialog.js";
import { renderLATemplateSync } from "../tools/template-utils.js";

import { MODULE_ID } from "../tools/constants.js";
const NEWS_REPO = "Agraael/lancer-automations";
const NEWS_BRANCH = "main";
const NEWS_URL = `https://raw.githubusercontent.com/${NEWS_REPO}/${NEWS_BRANCH}/news.json`;
const NEWS_URL_LOCAL = `modules/lancer-automations/news.json`;
const RELEASES_URL = `https://api.github.com/repos/${NEWS_REPO}/releases`;
const SEEN_SETTING = "seenNewsIds";
const NEWS_CONSENT_KEY = "dataConsent";
const NEWS_PENDING = "pending";
const POLL_RESPONDED_SETTING = "respondedPollIds";

function _getRole()
{
    try
    {
        const consent = getModuleSetting(NEWS_CONSENT_KEY);
        if (consent === "gm" || consent === "player")
            return consent;
    }
    catch
    { /* not registered yet */ }

    return null;
}

async function _fetchNews()
{
    // Remote first (live, decoupled from module version); local bundled copy as offline fallback.
    for (const url of [NEWS_URL, NEWS_URL_LOCAL])
    {
        try
        {
            const response = await fetch(url, { cache: "no-store" });
            if (response.ok)
                return await response.json();
        }
        catch (err)
        {
            console.warn(`lancer-automations | News fetch failed (${url}):`, err);
        }
    }

    return null;
}

async function _fetchReleases()
{
    try
    {
        const response = await fetch(RELEASES_URL);
        if (!response.ok)
            return [];
        return await response.json();
    }
    catch (err)
    {
        console.warn("lancer-automations | Releases fetch failed:", err);
        return [];
    }
}

function _sortByDateDesc(entries)
{
    return [...entries].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
}

function _filterEntries(entries, { seen, role, version, isGM })
{
    return entries.filter(entry =>
    {
        if (!entry?.id || seen.has(entry.id))
            return false;
        if (entry.minVersion && foundry.utils.isNewerVersion(entry.minVersion, version))
            return false;
        if (entry.maxVersion && foundry.utils.isNewerVersion(version, entry.maxVersion))
            return false;
        if (entry.gmOnly && !isGM)
            return false;

        if (Array.isArray(entry.roles) && entry.roles.length)
        {
            if (!role || !entry.roles.includes(role))
                return false;
        }

        return true;
    });
}

// Optional `link` / `image` / `linkLabel` / `linkNote` on an entry render a preview card.
// A missing or expired image hides itself rather than leaving a broken thumbnail.
function _linkCard(entry)
{
    if (!entry?.link)
        return null;

    let host = "";

    try
    {
        host = new URL(entry.link).hostname.replace(/^www\./, "");
    }
    catch
    { /* keep it blank on a malformed url */ }

    return { href: entry.link, label: entry.linkLabel || entry.title || entry.link, note: entry.linkNote, host, image: entry.image };
}

function _renderEntry(entry)
{
    const body = Array.isArray(entry.body) ? entry.body.join("") : (entry.body ?? "");
    return renderLATemplateSync("news/entry.html", { title: entry.title ?? "", date: entry.date, showDate: !!entry.date, body, link: _linkCard(entry), poll: _poll(entry) });
}

function _pollState(entry)
{
    const poll = entry?.poll;
    if (!poll?.tableName || !Array.isArray(poll.fields) || poll.fields.length === 0)
        return null;

    const now = new Date();
    const expired = poll.expiresAt ? (new Date(poll.expiresAt) < now) : false;
    let responded = false;

    try
    {
        const list = getModuleSetting(POLL_RESPONDED_SETTING) || [];
        responded = list.includes(entry.id);
    }
    catch
    { /* not registered yet */ }

    return { poll, expired, responded };
}

function _field(field)
{
    const name = String(field?.name ?? "").trim();
    if (!name)
        return null;

    const isSelect = field?.type === "select" && Array.isArray(field.options);

    const options = isSelect
        ? field.options.map(opt => ({
            value: typeof opt === "object" ? String(opt.value ?? "") : String(opt),
            label: typeof opt === "object" ? String(opt.label ?? opt.value ?? "") : String(opt),
        }))
        : [];

    return {
        name,
        label: String(field?.label ?? name),
        required: !!field?.required,
        placeholder: field?.placeholder,
        isSelect,
        isTextarea: !isSelect && field?.type === "textarea",
        options,
        type: field?.type === "number" ? "number" : "text",
        hasMin: field?.min != null,
        min: field?.min,
        hasMax: field?.max != null,
        max: field?.max,
    };
}

function _poll(entry)
{
    const pollInfo = _pollState(entry);
    if (!pollInfo)
        return null;

    const { poll, expired, responded } = pollInfo;
    return {
        id: entry.id,
        table: poll.tableName,
        title: poll.title,
        intro: poll.intro,
        expired,
        responded,
        expiresAt: poll.expiresAt,
        fields: poll.fields.map(_field).filter(Boolean),
    };
}

function _collectInstallContext()
{
    const ctx = {};

    try
    {
        const consent = getModuleSetting(NEWS_CONSENT_KEY);
        if (consent === "gm" || consent === "player")
            ctx.role = consent;
    }
    catch
    { /* ignore */ }

    try
    {
        ctx.language = game.i18n?.lang ?? null;
    }
    catch
    { /* ignore */ }

    for (const k of Object.keys(ctx))
    {
        if (ctx[k] == null)
            delete ctx[k];
    }

    return ctx;
}

async function _submitPoll(pollEl)
{
    const pollId = pollEl.dataset.pollId;
    const table = pollEl.dataset.pollTable;
    const form = pollEl.querySelector("form.poll-form");
    const status = pollEl.querySelector(".poll-status");

    if (!form || !table || !pollId)
        return;

    const data = {};

    for (const el of form.querySelectorAll("[name]"))
    {
        const fieldValue = (el.value ?? "").trim();
        if (fieldValue !== "")
            data[el.name] = fieldValue;
    }

    const installId = await getOrCreateInstallId();
    const context = _collectInstallContext();
    const payload = { install_id: installId, ...context, ...data };
    status.textContent = "Sending...";
    form.querySelectorAll("button, input, textarea").forEach(el => el.disabled = true);

    try
    {
        const { error } = await getSupabase().from(table).upsert(payload, { onConflict: "install_id" });
        if (error)
            throw error;

        const list = new Set(getModuleSetting(POLL_RESPONDED_SETTING) || []);
        list.add(pollId);
        await game.settings.set(MODULE_ID, POLL_RESPONDED_SETTING, [...list]);
        form.remove();
        status.innerHTML = `<i class="fas fa-check"></i> Thanks, your response was recorded.`;
    }
    catch (err)
    {
        console.warn("lancer-automations | Poll submit failed:", err);
        status.textContent = localize("LA.news.submitFailed");
        form.querySelectorAll("button, input, textarea").forEach(el => el.disabled = false);
    }
}

function _attachPollHandlers(rootEl)
{
    if (!rootEl)
        return;

    for (const pollEl of rootEl.querySelectorAll(".lancer-poll"))
    {
        const form = pollEl.querySelector("form.poll-form");
        if (!form || form.dataset.bound === "1")
            continue;
        form.dataset.bound = "1";
        form.addEventListener("submit", (ev) =>
        {
            ev.preventDefault();
            _submitPoll(pollEl);
        });
    }
}

function _renderRelease(release)
{
    const date = release.published_at ? release.published_at.split("T")[0] : "";
    let bodyHtml = "";

    if (release.body)
    {
        try
        {
            bodyHtml = new window.showdown.Converter().makeHtml(release.body);
        }
        catch
        {
            bodyHtml = `<pre>${release.body}</pre>`;
        }
    }

    return renderLATemplateSync("news/entry.html", { title: release.tag_name ?? "", date, showDate: true, body: bodyHtml });
}

async function _markSeen(entries)
{
    const current = new Set(getModuleSetting(SEEN_SETTING) || []);
    for (const entry of entries)
        current.add(entry.id);
    await game.settings.set(MODULE_ID, SEEN_SETTING, [...current]);
}

function _renderUpdate(update)
{
    const { module, newVersion, releaseNotes } = update;
    let notesHtml = "";

    if (releaseNotes)
    {
        try
        {
            notesHtml = new globalThis.showdown.Converter().makeHtml(releaseNotes);
        }
        catch
        {
            notesHtml = `<pre>${releaseNotes}</pre>`;
        }
    }

    return renderLATemplateSync("news/update.html", { title: module.title, newVersion, version: module.version, notes: notesHtml });
}

function _showCombinedDialog({ news, update, firstRun })
{
    const hasNews = news.length > 0;
    const hasUpdate = !!update;

    if (!hasNews && !hasUpdate)
        return;

    const newsBody = hasNews
        ? news.map(_renderEntry).join("") + (firstRun ? renderLATemplateSync("news/hint.html") : "")
        : "";

    const updateBody = hasUpdate ? _renderUpdate(update) : "";

    let title = "Lancer Automations";
    if (hasNews && hasUpdate)
        title += " - Update & News";
    else if (hasUpdate)
        title += " - Update Available";
    else
        title += " - News";

    let content;
    let bindTabs = false;

    if (hasNews && hasUpdate)
    {
        bindTabs = true;
        content = renderLATemplateSync("news/popup.html", { tabs: true, news: newsBody, update: updateBody });
    }
    else if (hasNews)
        content = renderLATemplateSync("news/popup.html", { heading: firstRun ? "LATEST NEWS" : "WHAT'S NEW", body: newsBody });
    else
        content = renderLATemplateSync("news/popup.html", { heading: "UPDATE AVAILABLE", body: updateBody });

    const ackUpdate = () =>
    {
        if (hasUpdate)
            game.settings.set(update.module.id, "lastNotifiedVersion", update.newVersion);
    };

    const ackNews = () =>
    {
        if (hasNews && !firstRun)
            _markSeen(news);
    };

    const dialog = new LADialog({
        title,
        content,
        buttons: {
            ok: {
                icon: '<i class="fas fa-check"></i>',
                label: localize("LA.common.gotIt"),
                callback: () =>
                {
                    ackNews(); ackUpdate();
                },
            },
        },
        default: "ok",
        close: () =>
        {
            ackNews(); /* don't auto-ack update on X, let it remind next time */
        },
        render: (html) =>
        {
            const root = /** @type {HTMLElement} */ (html instanceof jQuery ? html[0] : html);
            _attachPollHandlers(root);
            if (!bindTabs)
                return;
            root.querySelectorAll(".tabs .item").forEach(/** @param {HTMLElement} item */ (item) =>
            {
                item.addEventListener("click", () =>
                {
                    const tab = item.dataset.tab;
                    root.querySelectorAll(".tabs .item").forEach(/** @param {HTMLElement} tabItem */ (tabItem) => tabItem.classList.toggle("active", tabItem.dataset.tab === tab));
                    root.querySelectorAll("section.tab").forEach(/** @param {HTMLElement} sectionEl */ (sectionEl) =>
                    {
                        const match = sectionEl.dataset.tab === tab;
                        sectionEl.classList.toggle("active", match);
                        sectionEl.style.display = match ? "" : "none";
                    });
                    if (dialog.position)
                        dialog.setPosition({ height: "auto", left: dialog.position.left, top: dialog.position.top });
                });
            });
        },
    }, { width: hasNews && hasUpdate ? 720 : 600, height: "auto", classes: ["lancer-dialog-base", "lancer-no-title"] });

    dialog.render(true);
}

async function _runNews()
{
    if (!game.user?.isGM)
        return;

    const consent = getModuleSetting(NEWS_CONSENT_KEY) || NEWS_PENDING;
    if (consent === NEWS_PENDING)
        return;

    const [payload, update] = await Promise.all([_fetchNews(), getPendingUpdate(MODULE_ID)]);
    const entries = _sortByDateDesc(Array.isArray(payload?.entries) ? payload.entries : []);

    const seenRaw = getModuleSetting(SEEN_SETTING) || [];
    const role = _getRole();
    const version = game.modules.get(MODULE_ID)?.version || "0.0.0";
    const isGM = !!game.user?.isGM;

    let news = [];
    let firstRun = false;

    if (!seenRaw.length)
    {
        firstRun = true;
        const allIds = entries.map(entry => entry.id).filter(Boolean);
        const visible = _filterEntries(entries, { seen: new Set(), role, version, isGM });
        const sorted = _sortByDateDesc(visible);

        if (sorted[0])
            news = [sorted[0]];
        if (allIds.length)
            await game.settings.set(MODULE_ID, SEEN_SETTING, allIds);
    }
    else
        news = _filterEntries(entries, { seen: new Set(seenRaw), role, version, isGM });

    await afterFirstRun();
    _showCombinedDialog({ news, update, firstRun });
}

export async function openNewsHistory()
{
    const [newsPayload, releases] = await Promise.all([_fetchNews(), _fetchReleases()]);

    const newsEntries = _sortByDateDesc(Array.isArray(newsPayload?.entries) ? newsPayload.entries : []);

    const content = renderLATemplateSync("news/history.html", {
        news: newsEntries.map(_renderEntry).join(""),
        releases: releases.map(_renderRelease).join(""),
    });

    new LADialog({
        title: localize('LA.dialogTitle.lancerAutomationsNewsReleases'),
        content,
        buttons: {
            close: { icon: '<i class="fas fa-times"></i>', label: localize("LA.common.close") }
        },
        default: "close",
        render: (html) =>
        {
            const root = /** @type {HTMLElement} */ (html instanceof jQuery ? html[0] : html);
            _attachPollHandlers(root);
            root.querySelectorAll(".tabs .item").forEach(/** @param {HTMLElement} item */ (item) =>
            {
                item.addEventListener("click", () =>
                {
                    const tab = item.dataset.tab;
                    root.querySelectorAll(".tabs .item").forEach(/** @param {HTMLElement} tabItem */ (tabItem) => tabItem.classList.toggle("active", tabItem.dataset.tab === tab));
                    root.querySelectorAll("section.tab").forEach(/** @param {HTMLElement} sectionEl */ (sectionEl) =>
                    {
                        const match = sectionEl.dataset.tab === tab;
                        sectionEl.classList.toggle("active", match);
                        sectionEl.style.display = match ? "" : "none";
                    });
                });
            });
        }
    }, { width: 900, height: 720, resizable: true, classes: ["lancer-dialog-base", "lancer-no-title"] }).render(true);
}

Hooks.once("setup", () =>
{
    game.settings.register(MODULE_ID, SEEN_SETTING, {
        scope: "client",
        config: false,
        type: Array,
        default: [],
    });
    game.settings.register(MODULE_ID, POLL_RESPONDED_SETTING, {
        scope: "client",
        config: false,
        type: Array,
        default: [],
    });
});

Hooks.on("ready", async () =>
{
    if (!game.user?.id)
        return;
    await _runNews();
});
