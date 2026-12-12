import { MODULE_ID } from '../tools/constants.js';
import { localize, localizeFormat } from '../tools/string-utils.js';
import { renderLATemplateSync } from '../tools/template-utils.js';
import { LADialog } from '../tools/la-dialog.js';
import { playUiSound } from '../tah/sound.js';
import { archiveRows, archiveSummaryView, openArchivedBattle, exportArchivedBattle, importArchivedBattle, renameArchivedBattle, deleteArchivedBattle } from './archive.js';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const TEMPLATE = `modules/${MODULE_ID}/templates/battelog/archive-window.html`;
const WINDOW_ID = 'la-battle-archive';
const PREVIEW_ID = 'la-battle-archive-preview';
const HOVER_SELECTOR = 'button';
const CLICK_SELECTOR = 'button:not([data-la-row-menu]):not([data-action="close"])';
const SOUND_GAP_MS = 90;

const FILTERS = [
    { key: 'all', label: 'ALL', icon: 'fa-layer-group', color: '#444' },
    { key: 'win', label: 'SUCCESS', icon: 'fa-trophy', color: '#2e7d32' },
    { key: 'partial', label: 'PARTIAL', icon: 'fa-scale-balanced', color: '#9c6c1b' },
    { key: 'lose', label: 'FAILURE', icon: 'fa-skull', color: '#c62828' },
];

export class BattleArchiveApp extends HandlebarsApplicationMixin(ApplicationV2)
{
    static DEFAULT_OPTIONS = {
        id: WINDOW_ID,
        classes: ['lancer-dialog-base', 'lancer-no-title', 'battelog-recap-dialog', 'la-bla-dialog'],
        window: { title: 'LA.battleArchive.windowTitle', resizable: true },
        position: { width: 1080, height: /** @type {'auto'} */ ('auto') },
        actions: {
            openBattle: BattleArchiveApp.#onOpenBattle,
            importBattle: BattleArchiveApp.#onImportBattle,
            help: BattleArchiveApp.#onHelp,
            close: BattleArchiveApp.#onClose,
        },
    };

    static PARTS = { body: { template: TEMPLATE } };

    constructor(options = {})
    {
        super(options);
        this._preview = options.preview ?? null;
        this._filter = 'all';
    }

    /** @returns {Promise<object>} */
    async _prepareContext()
    {
        const rows = (this._preview ?? await archiveRows()).map(row => ({ uuid: row.uuid, ...archiveSummaryView(row.summary) }));
        const counts = { win: 0, partial: 0, lose: 0 };

        for (const row of rows)
            counts[row.tone] = (counts[row.tone] ?? 0) + 1;

        return {
            rows,
            single: rows.length === 1,
            counts,
            isGM: game.user.isGM && !this._preview,
            gm: game.user.isGM,
            filters: FILTERS.map(filter => ({ ...filter, active: filter.key === this._filter, count: filter.key === 'all' ? rows.length : counts[filter.key] ?? 0 })),
        };
    }

    async _onFirstRender(context, options)
    {
        await super._onFirstRender(context, options);
        this._bindSounds();
        if (this._preview)
            return;

        const ContextMenu = foundry.applications.ux.ContextMenu.implementation ?? foundry.applications.ux.ContextMenu;
        const uuidOf = target => target.closest('.la-bla-row')?.dataset.uuid ?? null;
        new ContextMenu(this.element, '[data-la-row-menu]', [
            { name: 'LA.battleArchive.menu.replay', icon: '<i class="fas fa-terminal"></i>', callback: target => openArchivedBattle(uuidOf(target), { replay: true }) },
            { name: 'LA.battleArchive.menu.export', icon: '<i class="fas fa-file-export"></i>', condition: () => game.user.isGM, callback: target => exportArchivedBattle(uuidOf(target)) },
            { name: 'LA.battleArchive.menu.rename', icon: '<i class="fas fa-pen"></i>', condition: () => game.user.isGM, callback: target => this._rename(uuidOf(target), target) },
            { name: 'LA.battleArchive.menu.delete', icon: '<i class="fas fa-trash"></i>', condition: () => game.user.isGM, callback: target => this._delete(uuidOf(target), target) },
        ], { jQuery: false, eventName: 'click', fixed: true });
    }

    async _onRender(context, options)
    {
        await super._onRender(context, options);
        const root = this.element;

        for (const button of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('[data-la-filter]')))
        {
            button.addEventListener('click', () =>
            {
                this._filter = button.dataset.laFilter;
                this._applyFilter();
            });
        }

        root.querySelector('.la-bla-search')?.addEventListener('input', () => this._applyFilter());
        this._applyFilter();
    }

    _bindSounds()
    {
        const root = this.element;
        let lastHoverAt = 0;
        let lastClickAt = 0;

        root.addEventListener('pointerover', (event) =>
        {
            const target = /** @type {HTMLElement} */ (event.target).closest?.(HOVER_SELECTOR);
            const now = Date.now();

            if (!target || !root.contains(target) || target.contains(/** @type {Node} */ (event.relatedTarget)) || now - lastHoverAt < SOUND_GAP_MS)
                return;

            lastHoverAt = now;
            playUiSound('battleLogHover');
        });

        root.addEventListener('click', (event) =>
        {
            const target = /** @type {HTMLElement} */ (event.target).closest?.(CLICK_SELECTOR);
            const now = Date.now();

            if (!target || !root.contains(target) || now - lastClickAt < SOUND_GAP_MS)
                return;

            lastClickAt = now;
            playUiSound('battleLogClick');
        });
    }

    _applyFilter()
    {
        const root = this.element;
        const term = String(/** @type {HTMLInputElement} */ (root.querySelector('.la-bla-search'))?.value ?? '').trim().toLowerCase();
        let shown = 0;

        for (const row of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('.la-bla-row')))
        {
            const visible = (this._filter === 'all' || row.dataset.tone === this._filter) && (!term || row.dataset.search.includes(term));
            row.classList.toggle('is-filtered', !visible);
            if (visible)
                shown++;
        }

        for (const button of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('[data-la-filter]')))
            button.classList.toggle('is-active', button.dataset.laFilter === this._filter);

        const noMatch = /** @type {HTMLElement} */ (root.querySelector('.la-bla-no-match'));
        if (noMatch)
            noMatch.hidden = shown > 0;
    }

    _rowName(target)
    {
        return target.closest('.la-bla-row')?.querySelector('.la-bla-name')?.textContent ?? '';
    }

    async _rename(uuid, target)
    {
        if (!uuid)
            return;

        const name = await LADialog.prompt({
            title: localize('LA.battleArchive.renameTitle'),
            content: renderLATemplateSync('battelog/archive-dialog.html', { title: localize('LA.battleArchive.renameTitle'), input: this._rowName(target) }),
            label: localize('LA.battleArchive.menu.rename'),
            callback: html => String(html.find('input[name="laArchiveName"]').val() ?? ''),
            rejectClose: false,
            options: { classes: ['lancer-dialog-base', 'lancer-no-title'] },
        });

        if (!name?.trim())
            return;
        await renameArchivedBattle(uuid, name);
        this.render();
    }

    async _delete(uuid, target)
    {
        if (!uuid)
            return;

        const confirmed = await LADialog.confirm({
            title: localize('LA.battleArchive.deleteTitle'),
            content: renderLATemplateSync('battelog/archive-dialog.html', { title: localize('LA.battleArchive.deleteTitle'), message: localizeFormat('LA.battleArchive.deleteConfirm', { name: this._rowName(target) }) }),
            defaultYes: false,
            options: { classes: ['lancer-dialog-base', 'lancer-no-title'] },
        });

        if (!confirmed)
            return;
        await deleteArchivedBattle(uuid);
        this.render();
    }

    /** @this {BattleArchiveApp} */
    static #onOpenBattle(_event, target)
    {
        const uuid = target.closest('.la-bla-row')?.dataset.uuid;
        if (uuid && !this._preview)
            openArchivedBattle(uuid);
    }

    /** @this {BattleArchiveApp} */
    static #onImportBattle()
    {
        if (this._preview)
            return;

        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,application/json';
        input.addEventListener('change', async () =>
        {
            if (await importArchivedBattle(input.files?.[0]))
                this.render();
        });
        input.click();
    }

    /** @this {BattleArchiveApp} */
    static async #onHelp()
    {
        if (this._preview)
            return;

        const { startTourAt } = await import('../setup/tour.js');
        startTourAt('battle-log-tour', 'battlelog-archive');
    }

    /** @this {BattleArchiveApp} */
    static #onClose()
    {
        this.close();
    }
}

export function openBattleArchive()
{
    const existing = foundry.applications.instances.get(WINDOW_ID);

    if (existing)
    {
        existing.render({ force: true });
        existing.bringToFront?.();
        return existing;
    }

    const app = new BattleArchiveApp();
    app.render({ force: true });
    return app;
}

export function openBattleArchivePreview(rows)
{
    const app = new BattleArchiveApp({ id: PREVIEW_ID, preview: rows });
    app.render({ force: true });
    return app;
}
