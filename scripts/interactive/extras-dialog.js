/* global $, game, ui, FilePicker, fromUuid, fromUuidSync */

import {
    addExtraActions,
    getActorActions,
    removeExtraActions,
    addExtraDeploymentActor,
    removeExtraDeploymentActor,
    addExtraDeploymentLids,
    reloadExtraAction,
    getExtraDeployableOpts,
    setExtraDeployableOpts,
    openDeployablePicker,
    addDeployableSpec,
    getDeployableSpecs,
    removeDeployableSpec,
    getDeployableInfoSync,
} from './deployables.js';
import { localize, localizeFormat, escapeHtml as escAttr } from '../tools/string-utils.js';
import { getActionOverlays, getActionOverlay, setActionOverlay, removeActionOverlay } from './action-overlays.js';
import { getModuleSetting } from '../tools/settings-utils.js';
import { getLAFlag, setLAFlag } from '../tools/flag-utils.js';
import { addExtraBar, removeExtraBar, getExtraBars } from '../tah/tokenStatBar.js';
import { isWhiteIcon } from '../tah/item-helpers.js';
import { tierGateControl, bindTierGate, tierGateApplies, readTierGate } from './tier-gate.js';
import { ownEconomyControls, bindOwnEconomy, readOwnEconomy } from './deployable-settings.js';
import { LADialog } from '../tools/la-dialog.js';
import { renderLATemplateSync } from '../tools/template-utils.js';

const ACTIVATIONS = ['Quick', 'Full', 'Free', 'Reaction', 'Protocol', 'Quick Tech', 'Full Tech', 'Invade'];

function iconHtml(img, size = 22)
{
    if (!img)
        return '';

    return renderLATemplateSync('extras/icon.html', { src: img, size, white: isWhiteIcon(img) });
}

const DEPLOYABLE_TYPES = ['Deployable', 'Drone', 'Mine'];
const SPEC_STATS = [['hp', 'HP', '5'], ['size', 'Size', '0.5'], ['armor', 'Armor', '0'], ['evasion', 'Evasion', '10'], ['edef', 'E-Def', '10'], ['save', 'Save', '10'], ['heatcap', 'Heat Cap', '0'], ['speed', 'Speed', '0']];
const SPEC_ACTIVATIONS = [['activation', 'Activate'], ['deactivation', 'Deactivate'], ['recall', 'Recall'], ['redeploy', 'Redeploy']];

function specActivationValue(value)
{
    const text = String(value ?? '').trim().toLowerCase().replace(/\s+action$/, '');
    return ACTIVATIONS.find(activation => activation.toLowerCase() === text) ?? '';
}

function specTagsText(tags)
{
    return (tags ?? []).map((/** @type {any} */ tag) =>
    {
        const lid = tag.lid ?? tag.id;
        return tag.val ? `${lid}:${tag.val}` : lid;
    }).filter(Boolean).join(', ');
}

function specTagsFromText(text)
{
    return String(text ?? '').split(',').map(part => part.trim()).filter(Boolean).map(part =>
    {
        const [id, val] = part.split(':').map(piece => piece.trim());
        return val ? { id, val } : { id };
    });
}

const DAMAGE_TYPES = ['Kinetic', 'Energy', 'Explosive', 'Heat', 'Burn', 'Infection'];
const RANGE_TYPES = ['Range', 'Threat', 'Line', 'Cone', 'Blast', 'Burst', 'Thrown'];
const COMBAT_MODES = [['', 'None'], ['attack', 'Attack'], ['damage', 'Damage']];

// Third entry lists the modes the tag actually reaches, the rest are hidden and cleared.
const COMBAT_TAGS = [
    ['tg_smart', 'Smart', 'attack'],
    ['tg_seeking', 'Seeking', 'attack'],
    ['tg_ap', 'AP', 'attack damage'],
    ['tg_reliable', 'Reliable', 'attack damage'],
    ['tg_overkill', 'Overkill', 'attack damage'],
    ['tg_accurate', 'Accurate', 'attack'],
    ['tg_inaccurate', 'Inaccurate', 'attack'],
];

const combatRowHtml = (kind, value, type, types, extra) => renderLATemplateSync('extras/combat-row.html', {
    kind,
    value,
    options: types.map(name => ({ name, selected: name === type })),
    ...extra,
});

function dmgRowHtml(dmgAmount = '', type = 'Kinetic')
{
    return combatRowHtml('dmg', dmgAmount, type, DAMAGE_TYPES, { inputType: 'text', placeholder: '1d6', wide: true });
}

function rangeRowHtml(rangeValue = '', type = 'Range')
{
    return combatRowHtml('range', rangeValue, type, RANGE_TYPES, { inputType: 'number', placeholder: '&mdash;', wide: false });
}

function renderExtraBarsSection(target)
{
    const rows = (getExtraBars(target) || []).map((record) =>
    {
        const entry = record.entry ?? {};
        const valueSource = entry.valueSource ?? {};
        const maxSource = entry.maxSource ?? {};
        return {
            id: record.id,
            label: entry.label || '(unnamed)',
            swatch: entry.color?.stops?.[0] || '#888888',
            summary: `${valueSource.kind === 'path' ? (valueSource.path || '?') : (valueSource.value ?? 0)} / ${maxSource.kind === 'path' ? (maxSource.path || '?') : (maxSource.value ?? 1)}`,
            tierGate: tierGateApplies(target) ? tierGateControl(entry.tier, `data-bar-id="${escAttr(record.id)}"`) : '',
        };
    });

    return renderLATemplateSync('extras/bars.html', { rows, settingOn: !!getModuleSetting('tokenStatBar') });
}

/** @returns {void} */
export function openExtrasDialog(target)
{
    if (!target)
    {
        ui.notifications.warn(localize('LA.notify.extrasDialogNoTarget'));
        return;
    }

    const isItem = target.documentName === 'Item';
    let actIcon = 'icons/svg/dice-target.svg';
    let editingName = null;
    // Set while the action editor is in combat-only mode for a native action.
    let overlayEditing = null;
    let specIcon = null;
    let specEditingLid = null;
    let specBase = {};
    let specActions = [];
    let specExtraActions = [];
    let depActionIndex = null;
    let specExtraIndex = null;

    const renderContent = () =>
    {
        const allActions = getActorActions(target) || [];
        const uiActions = allActions.filter((/** @type {any} */ action) => action._addedViaExtrasUI === true);
        const allDepUuids = new Set(getLAFlag(target,'extraDeployableActors') || []);

        const uiMarkerUuids = (getLAFlag(target,'extraDeployableActorsViaUI') || [])
            .filter((/** @type {string} */ uuid) => allDepUuids.has(uuid));

        const allDepLids = new Set(getLAFlag(target,'extraDeployables') || []);

        const uiMarkerLids = (getLAFlag(target,'extraDeployableLidsViaUI') || [])
            .map((/** @type {any} */ entry) => (typeof entry === 'string' ? { lid: entry, name: entry, img: null } : entry))
            .filter((/** @type {any} */ lidEntry) => lidEntry?.lid && allDepLids.has(lidEntry.lid));

        const stateBadge = (/** @type {any} */ action) =>
        {
            const tags = action.tags ?? [];
            const parts = [];

            if (tags.some((/** @type {any} */ tag) => tag.lid === 'tg_loading'))
                parts.push(action.loaded === false ? { ok: false, text: '⬡' } : { ok: true, text: '⬢' });

            if (tags.some((/** @type {any} */ tag) => tag.lid === 'tg_recharge'))
                parts.push({ ok: action.charged !== false, text: `⟳${action.recharge ?? ''}` });

            if (tags.some((/** @type {any} */ tag) => tag.lid === 'tg_limited'))
            {
                const usesValue = action.uses?.value ?? 0;
                const usesMax = action.uses?.max ?? 0;
                parts.push({ ok: usesValue > 0, text: `${usesValue}/${usesMax}` });
            }

            if (tags.some((/** @type {any} */ tag) => tag.lid === 'tg_turn'))
            {
                const perTurnValue = action.usesPerTurn?.value ?? 0;
                const perTurnMax = action.usesPerTurn?.max ?? 0;
                parts.push({ ok: perTurnValue > 0, text: `↻${perTurnValue}/${perTurnMax}T`, title: 'Per turn' });
            }

            if (tags.some((/** @type {any} */ tag) => tag.lid === 'tg_round'))
            {
                const perRoundValue = action.usesPerRound?.value ?? 0;
                const perRoundMax = action.usesPerRound?.max ?? 0;
                parts.push({ ok: perRoundValue > 0, text: `↻${perRoundValue}/${perRoundMax}R`, title: 'Per round' });
            }

            return parts.length ? renderLATemplateSync('extras/state.html', { parts }) : '';
        };

        const hasResetable = (/** @type {any} */ action) =>
        {
            const tags = action.tags ?? [];
            return tags.some((/** @type {any} */ tag) => ['tg_loading', 'tg_recharge', 'tg_limited', 'tg_turn', 'tg_round'].includes(tag.lid));
        };

        const showTier = tierGateApplies(target);

        const actions = uiActions.map((/** @type {any} */ action) => ({
            icon: iconHtml(action.icon || 'icons/svg/dice-target.svg', 22),
            name: action.name,
            key: action.name,
            activation: action.activation || '',
            state: stateBadge(action),
            tierGate: showTier ? tierGateControl(action.tier, `data-action-name="${escAttr(action.name)}"`) : '',
            resetable: hasResetable(action),
        }));

        const depActors = uiMarkerUuids.map((/** @type {string} */ uuid) =>
        {
            const actor = /** @type {any} */ (fromUuidSync(uuid));
            const opts = getExtraDeployableOpts(target, uuid) || {};
            return {
                key: uuid,
                icon: iconHtml(actor?.img ?? 'icons/svg/hazard.svg', 22),
                name: actor?.name ?? '(missing)',
                range: opts.range ?? '',
                count: opts.count ?? '',
                tierGate: showTier ? tierGateControl(opts.tier, `data-uuid="${escAttr(uuid)}"`) : '',
                ownEconomy: ownEconomyControls(opts, `data-key="${escAttr(uuid)}"`, 38, (actor?.system?.actions ?? []).map((/** @type {any} */ action) => action?.name).filter(Boolean)),
            };
        });

        const specsByLid = new Map(getDeployableSpecs(target).map((/** @type {any} */ spec) => [spec.lid, spec]));

        const depLids = uiMarkerLids.map((/** @type {any} */ lidEntry) =>
        {
            const opts = getExtraDeployableOpts(target, lidEntry.lid) || {};
            const spec = specsByLid.get(lidEntry.lid);

            const ownActions = spec
                ? (spec.actions ?? []).map((/** @type {any} */ action) => action?.name).filter(Boolean)
                : (getDeployableInfoSync(lidEntry.lid, isItem ? target.actor : target)?.actions ?? []);

            return {
                key: lidEntry.lid,
                icon: iconHtml(spec?.img || lidEntry.img || 'icons/svg/hazard.svg', 22),
                name: spec ? escAttr(spec.name ?? lidEntry.name) : lidEntry.name,
                custom: !!spec,
                range: opts.range ?? '',
                count: opts.count ?? '',
                tierGate: showTier ? tierGateControl(opts.tier, `data-lid="${escAttr(lidEntry.lid)}"`) : '',
                ownEconomy: ownEconomyControls(opts, `data-key="${escAttr(lidEntry.lid)}"`, 38, ownActions),
            };
        });

        const overlayHosts = isItem
            ? [target]
            : [
                ...((target.system?.actions ?? []).length ? [target] : []),
                ...[...(target.items ?? [])].filter((/** @type {any} */ ownedItem) => (ownedItem.system?.actions ?? []).length),
            ];

        const combat = overlayHosts.flatMap((/** @type {any} */ hostItem) =>
        {
            const overlays = getActionOverlays(hostItem);

            // A deployable's own activation behaves like an action and is named after the actor.
            const ownActivation = (!isItem && hostItem === target && target.system?.activation)
                ? [{ name: target.name, activation: target.system.activation }]
                : [];

            return [...ownActivation, ...(hostItem.system?.actions ?? [])].map((/** @type {any} */ action) => ({
                name: action.name,
                key: action.name,
                host: isItem ? '' : hostItem.name,
                itemId: hostItem.id,
                hasOverlay: !!overlays[action.name],
                overlay: overlays[action.name]?.laCombat,
            }));
        });

        const depPickActors = (game.actors?.contents ?? [])
            .slice()
            .sort((/** @type {any} */ actorA, /** @type {any} */ actorB) => actorA.name.localeCompare(actorB.name));

        const drawerLabels = Object.fromEntries([
            ['back', 'LA.extras.back'], ['close', 'LA.common.close'], ['name', 'LA.common.name'], ['detail', 'LA.extras.detailOptional'],
            ['searchActors', 'LA.common.searchActors'], ['newDeployable', 'LA.extras.newDeployable'], ['specLid', 'LA.extras.specLidPlaceholder'],
            ['specStats', 'LA.extras.specStats'], ['specActivation', 'LA.extras.specActivation'], ['specTags', 'LA.extras.specTags'],
            ['specActions', 'LA.extras.specActions'], ['addAction', 'LA.extras.addAction'], ['specTier', 'LA.extras.specTier'],
            ['paste', 'LA.extras.pastePlaceholder'], ['fillForm', 'LA.extras.fillForm'], ['pasteJson', 'LA.extras.pasteJson'],
            ['copyJson', 'LA.extras.copyJson'], ['addDeployable', 'LA.extras.addDeployable'], ['label', 'LA.common.label'], ['value', 'LA.common.value'],
        ].map(([key, id]) => [key, localize(id)]));

        const lists = renderLATemplateSync('extras/lists.html', {
            targetName: target.name,
            isItem,
            actions,
            combat,
            depActors,
            depLids,
            hasDeps: depActors.length + depLids.length > 0,
            customLabel: localize('LA.extras.custom'),
            bars: renderExtraBarsSection(target),
        });

        return lists + renderLATemplateSync('extras/drawer.html', {
            labels: drawerLabels,
            actIcon: iconHtml(actIcon, 22),
            specIcon: iconHtml('icons/svg/dice-target.svg', 22),
            activations: ACTIVATIONS,
            showTier,
            tierAct: showTier ? tierGateControl(null, 'data-role="act-add"') : '',
            tierSpec: showTier ? tierGateControl(null, 'data-role="spec-add"') : '',
            combatModes: COMBAT_MODES.map(([value, label]) => ({ value, label })),
            combatTags: COMBAT_TAGS.map(([lid, label, modes]) => ({ lid, label, modes })),
            dmgRow: dmgRowHtml(),
            rangeRow: rangeRowHtml(),
            depActors: depPickActors.map((/** @type {any} */ actor) => ({ uuid: actor.uuid, name: actor.name, type: actor.type, icon: iconHtml(actor.img, 20) })),
            deployableTypes: DEPLOYABLE_TYPES,
            specStats: SPEC_STATS.map(([key, label, placeholder]) => ({ key, label, placeholder, wide: key === 'hp' })),
            specActivations: SPEC_ACTIVATIONS.map(([key, label]) => ({ key, label, first: key === 'activation' })),
        });
    };

    const encodeKey = (key) => String(key).replace(/\./g, '$DOT$');

    const commitAllInputs = async (html) =>
    {
        const map = { ...(getLAFlag(target,'extraDeployableOpts') || {}) };

        const readOne = (sel, prop, dataKey) =>
        {
            html.find(sel).each((_i, el) =>
            {
                const raw = $(el).data(dataKey);
                if (!raw)
                    return;

                const encodedKey = encodeKey(raw);
                const rawVal = String($(el).val() ?? '').trim();
                const parsedNum = rawVal === '' ? null : Number(rawVal);
                const cur = { ...map[encodedKey] };

                if (parsedNum == null || Number.isNaN(parsedNum))
                    delete cur[prop];
                else
                    cur[prop] = parsedNum;
                if (Object.keys(cur).length === 0)
                    delete map[encodedKey];
                else
                    map[encodedKey] = cur;
            });
        };

        readOne('.la-extras-dep-range', 'range', 'uuid');
        readOne('.la-extras-dep-count', 'count', 'uuid');
        readOne('.la-extras-dep-lid-range', 'range', 'lid');
        readOne('.la-extras-dep-lid-count', 'count', 'lid');
        await setLAFlag(target,'extraDeployableOpts', map);
    };

    let floatingDrawer = null;
    let drawerFollow = null;
    /** @type {any} */
    const dialogOpts = { width: 480, height: 'auto', top: 450, left: 150, classes: ['lancer-dialog-base', 'lancer-no-title'] };

    const dlg = new LADialog({
        title: localize('LA.dialogTitle.extras'),
        content: `<div class="la-extras-body">${renderContent()}</div>`,
        buttons: {
            save: {
                label: localize('LA.common.save'),
                callback: (html) => commitAllInputs(html),
            },
        },
        default: 'save',
        render: (html) =>
        {
            const wire = () =>
            {
                const drawer = html.find('.la-extras-drawer');
                const drawerFind = (/** @type {string} */ sel) => drawer.find(sel);
                drawerFind('.la-extras-act-icon').on('click', () =>
                {
                    new FilePicker({
                        type: 'image',
                        current: actIcon,
                        callback: (path) =>
                        {
                            actIcon = path;
                            drawerFind('.la-extras-act-icon').html(iconHtml(path, 22));
                        },
                    }).render(true);
                });

                const applyCombatMode = () =>
                {
                    const mode = String(drawerFind('input[name="la-extras-combat-mode"]:checked').val() ?? '');
                    drawerFind('.la-extras-combat-seg label').each((/** @type {number} */ _i, /** @type {any} */ el) =>
                    {
                        el.classList.toggle('la-extras-seg-on', !!el.querySelector('input')?.checked);
                    });
                    // Restore the real display value, not '': these rows carry an inline display:flex.
                    drawerFind('.la-extras-combat-fields').css('display', mode ? 'block' : 'none');
                    drawerFind('.la-extras-combat-attack').css('display', mode === 'attack' ? 'flex' : 'none');
                    drawerFind('.la-extras-wtag').each((/** @type {number} */ _i, /** @type {any} */ el) =>
                    {
                        const label = el.closest('label');
                        const on = String(label?.dataset.modes ?? '').split(' ').includes(mode);

                        if (label)
                            label.style.display = on ? 'flex' : 'none';
                        if (!on)
                            el.checked = false;
                    });
                };

                drawerFind('input[name="la-extras-combat-mode"]').on('change', applyCombatMode);

                const fillActionForm = (/** @type {any} */ src) =>
                {
                    drawerFind('.la-extras-act-name').val(src.name ?? '');
                    drawerFind('.la-extras-act-act').val(src.activation ?? 'Quick');
                    drawerFind('.la-extras-act-detail').val(src.detail ?? '');
                    actIcon = src.icon || 'icons/svg/dice-target.svg';
                    drawerFind('.la-extras-act-icon').html(iconHtml(actIcon, 22));
                    const tags = src.tags ?? [];
                    const hasLid = (/** @type {string} */ lid) => tags.some((/** @type {any} */ tag) => tag.lid === lid);
                    /** @type {any} */ (drawerFind('.la-extras-act-loading')[0]).checked = hasLid('tg_loading');
                    drawerFind('.la-extras-act-uses').val(src.uses?.max ?? '');
                    drawerFind('.la-extras-act-recharge').val(src.recharge ?? '');
                    drawerFind('.la-extras-act-perturn').val(src.usesPerTurn?.max ?? '');
                    drawerFind('.la-extras-act-perround').val(src.usesPerRound?.max ?? '');
                    drawerFind(`input[name="la-extras-combat-mode"][value="${src.laCombat ?? ''}"]`).prop('checked', true);
                    /** @type {any} */ (drawerFind('.la-extras-act-melee')[0]).checked = src.attack_type === 'Melee';
                    drawerFind('.la-extras-act-acc').val(src.accuracy ?? 0);
                    drawerFind('.la-extras-act-diff').val(src.difficulty ?? 0);
                    drawerFind('.la-extras-act-atkbonus').val(src.attack_bonus ?? 0);
                    drawerFind('.la-extras-wtag').each((/** @type {number} */ _i, /** @type {any} */ el) =>
                    {
                        el.checked = tags.some((/** @type {any} */ tag) => tag.lid === el.value);
                    });

                    const dmgList = src.damage ?? [];
                    drawerFind('.la-extras-dmg-rows').html(dmgList.length
                        ? dmgList.map((/** @type {any} */ dmgEntry) => dmgRowHtml(dmgEntry.val, dmgEntry.type)).join('')
                        : dmgRowHtml());

                    const rangeList = src.range ?? [];
                    drawerFind('.la-extras-range-rows').html(rangeList.length
                        ? rangeList.map((/** @type {any} */ rangeEntry) => rangeRowHtml(rangeEntry.val, rangeEntry.type)).join('')
                        : rangeRowHtml());
                    editingName = src.name;
                    drawerFind('.la-extras-act-add').text(localize('LA.extras.saveChanges'));
                    applyCombatMode();
                };

                const clearActionForm = () =>
                {
                    editingName = null;
                    drawerFind('.la-extras-act-name').val('');
                    drawerFind('.la-extras-act-act').val('Quick');
                    drawerFind('.la-extras-act-detail').val('');
                    actIcon = 'icons/svg/dice-target.svg';
                    drawerFind('.la-extras-act-icon').html(iconHtml(actIcon, 22));
                    /** @type {any} */ (drawerFind('.la-extras-act-loading')[0]).checked = false;
                    drawerFind('.la-extras-act-uses, .la-extras-act-recharge, .la-extras-act-perturn, .la-extras-act-perround').val('');
                    drawerFind('input[name="la-extras-combat-mode"][value=""]').prop('checked', true);
                    /** @type {any} */ (drawerFind('.la-extras-act-melee')[0]).checked = false;
                    drawerFind('.la-extras-act-acc, .la-extras-act-diff, .la-extras-act-atkbonus').val(0);
                    drawerFind('.la-extras-wtag').each((/** @type {number} */ _i, /** @type {any} */ el) =>
                    {
                        el.checked = false;
                    });
                    drawerFind('.la-extras-dmg-rows').html(dmgRowHtml());
                    drawerFind('.la-extras-range-rows').html(rangeRowHtml());
                    drawerFind('.la-extras-act-add').text('Add Action');
                    applyCombatMode();
                };

                const openDrawer = (/** @type {string} */ type, /** @type {string} */ title, /** @type {string|null} */ specMode = null) =>
                {
                    if (drawer[0] && drawer[0].parentElement !== document.body)
                        document.body.appendChild(/** @type {any} */ (drawer[0]));
                    floatingDrawer = drawer[0];
                    setDepActionMode(type === 'action' ? specMode : null);
                    drawerFind('.la-extras-drawer-title').text(title);
                    drawerFind('.la-extras-editor-action, .la-extras-editor-dep, .la-extras-editor-bar, .la-extras-editor-depspec').css('display', 'none');
                    drawerFind('.la-extras-editor-' + type).css('display', type === 'bar' ? 'block' : 'flex');
                    const appEl = html.find('.la-extras-body')[0]?.closest('.app, .window-app, .application, dialog');
                    const drawerWidth = 300;

                    const place = () =>
                    {
                        const rect = appEl ? appEl.getBoundingClientRect() : null;
                        const viewportWidth = globalThis.innerWidth || 1920;
                        const openLeft = !!rect && (rect.right + drawerWidth + 12 > viewportWidth) && (rect.left - drawerWidth - 12 >= 0);
                        drawer.css({
                            top: rect ? (rect.top + 14) + 'px' : '',
                            left: rect ? (openLeft ? (rect.left - drawerWidth + 6) : (rect.right - 6)) + 'px' : '',
                            height: rect ? (rect.height - 28) + 'px' : '',
                            'box-shadow': (openLeft ? '6px' : '-6px') + ' 0 16px rgba(0,0,0,0.45)',
                        });
                        return openLeft;
                    };

                    const appZ = appEl ? Number.parseInt(globalThis.getComputedStyle(appEl).zIndex, 10) : Number.NaN;
                    const behindZ = Number.isFinite(appZ) ? appZ - 1 : 90;
                    drawer.css({
                        position: 'fixed',
                        width: drawerWidth + 'px',
                        'margin-left': '0',
                        'z-index': String(behindZ),
                        opacity: '0',
                        'pointer-events': 'none',
                    });

                    const openLeft = place();
                    drawer.css({ transform: 'translateX(' + (openLeft ? '100%' : '-100%') + ')' });
                    /** @type {any} */ (drawer[0]).getBoundingClientRect();
                    drawer.css({ transform: 'translateX(0)', opacity: '1', 'pointer-events': 'auto' });
                    // Foundry drags the window by rewriting its inline style; track it so the drawer follows.
                    drawerFollow?.disconnect();

                    if (appEl)
                    {
                        drawerFollow = new MutationObserver(() => place());
                        drawerFollow.observe(appEl, { attributes: true, attributeFilter: ['style'] });
                    }
                };

                const closeDrawer = () =>
                {
                    editingName = null;
                    overlayEditing = null;
                    drawerFollow?.disconnect();
                    drawerFollow = null;
                    drawer.css({ transform: 'translateX(-100%)', opacity: '0', 'pointer-events': 'none' });
                };

                const setOverlayMode = (/** @type {boolean} */ on) =>
                {
                    drawerFind('.la-extras-act-basics').css('display', on ? 'none' : '');
                    drawerFind('.la-extras-overlay-note').css('display', on ? 'block' : 'none');
                    drawerFind('input[name="la-extras-combat-mode"][value=""]').closest('label').css('display', on ? 'none' : 'flex');
                    drawerFind('.la-extras-act-add').text(localize(on ? 'LA.extras.saveCombat' : 'LA.extras.addAction'));
                    applyCombatMode();
                };

                const setDepActionMode = (/** @type {string|null} */ mode) =>
                {
                    const native = mode === 'native';

                    if (!mode)
                    {
                        depActionIndex = null;
                        specExtraIndex = null;
                    }

                    drawerFind('.la-extras-act-icon').css('display', native ? 'none' : 'inline-flex');
                    drawerFind('.la-extras-act-limits').css('display', native ? 'none' : 'flex');
                    drawerFind('.la-extras-combat').css('display', native ? 'none' : '');
                    drawerFind('.la-extras-act-grid').css('grid-template-columns', native ? '1fr 1fr' : '34px 1fr 1fr');
                    drawerFind('.la-extras-drawer-back').css('display', mode ? 'inline' : 'none');
                };

                const specTitle = () => localize(specEditingLid ? 'LA.extras.editDeployableTitle' : 'LA.extras.newDeployableTitle');

                const specActionRow = (/** @type {any} */ action, /** @type {number} */ index, /** @type {string} */ kind, /** @type {string} */ mark) => ({
                    icon: kind === 'extra' ? iconHtml(action.icon || 'icons/svg/dice-target.svg', 16) : '',
                    name: action.name ?? '',
                    activation: action.activation ?? '',
                    mark,
                    kind,
                    index,
                });

                const renderSpecActions = () =>
                {
                    const rows = [
                        ...specActions.map((/** @type {any} */ action, index) => specActionRow(action, index, 'native', 'lcp')),
                        ...specExtraActions.map((/** @type {any} */ action, index) => specActionRow(action, index, 'extra', action.laCombat ?? '')),
                    ];

                    drawerFind('.la-extras-spec-actions').html(renderLATemplateSync('extras/spec-actions.html', { rows, empty: localize('LA.extras.specNoActions') }));
                };

                const fillSpecForm = (/** @type {any} */ spec, /** @type {string|null} */ editLid) =>
                {
                    specBase = foundry.utils.deepClone(spec ?? {});
                    specEditingLid = editLid;
                    specIcon = spec?.img || null;
                    drawerFind('.la-extras-spec-icon').html(iconHtml(specIcon || 'icons/svg/dice-target.svg', 22));
                    drawerFind('.la-extras-spec-name').val(spec?.name ?? '');
                    drawerFind('.la-extras-spec-type').val(DEPLOYABLE_TYPES.find(type => type.toLowerCase() === String(spec?.type ?? '').toLowerCase()) ?? 'Deployable');
                    drawerFind('.la-extras-spec-lid').val(spec?.lid ?? '');
                    for (const [key] of SPEC_STATS)
                        drawerFind(`.la-extras-spec-stat[data-key="${key}"]`).val(spec?.[key] ?? '');
                    for (const [key] of SPEC_ACTIVATIONS)
                        drawerFind(`.la-extras-spec-act[data-key="${key}"]`).val(specActivationValue(spec?.[key]) || (key === 'activation' ? 'Quick' : ''));
                    drawerFind('.la-extras-spec-detail').val(spec?.detail ?? '');
                    drawerFind('.la-extras-spec-tags').val(specTagsText(spec?.tags));
                    specActions = foundry.utils.deepClone(spec?.actions ?? []);
                    specExtraActions = foundry.utils.deepClone(spec?.extraActions ?? []);
                    renderSpecActions();
                    const ownHost = drawerFind('.la-extras-spec-own');
                    ownHost.html(ownEconomyControls(editLid ? (getExtraDeployableOpts(target, editLid) ?? {}) : {}, '', 0));
                    bindOwnEconomy(ownHost, null);
                    const tierHost = drawerFind('.la-extras-spec-tier');

                    if (tierHost.length)
                    {
                        tierHost.html(tierGateControl(editLid ? getExtraDeployableOpts(target, editLid)?.tier : null, 'data-role="spec-add"'));
                        bindTierGate(tierHost, null);
                    }

                    drawerFind('.la-extras-spec-paste-box').css('display', 'none');
                    drawerFind('.la-extras-spec-paste-warn').css('display', 'none');
                    drawerFind('.la-extras-spec-save').text(localize(editLid ? 'LA.extras.saveChanges' : 'LA.extras.addDeployable'));
                };

                const readSpecForm = () =>
                {
                    const spec = foundry.utils.deepClone(specBase ?? {});
                    spec.name = String(drawerFind('.la-extras-spec-name').val() ?? '').trim();
                    spec.type = String(drawerFind('.la-extras-spec-type').val() ?? 'Deployable');
                    const lid = String(drawerFind('.la-extras-spec-lid').val() ?? '').trim();
                    if (lid)
                        spec.lid = lid;
                    else
                        delete spec.lid;
                    if (specIcon)
                        spec.img = specIcon;
                    else
                        delete spec.img;

                    for (const [key] of SPEC_STATS)
                    {
                        const raw = String(drawerFind(`.la-extras-spec-stat[data-key="${key}"]`).val() ?? '').trim();
                        if (raw === '')
                            delete spec[key];
                        else
                            spec[key] = Number.isFinite(Number(raw)) ? Number(raw) : raw;
                    }

                    for (const [key] of SPEC_ACTIVATIONS)
                    {
                        const value = String(drawerFind(`.la-extras-spec-act[data-key="${key}"]`).val() ?? '');
                        if (value)
                            spec[key] = value;
                        else
                            delete spec[key];
                    }

                    const detail = String(drawerFind('.la-extras-spec-detail').val() ?? '');
                    if (detail)
                        spec.detail = detail;
                    else
                        delete spec.detail;

                    const tags = specTagsFromText(drawerFind('.la-extras-spec-tags').val());
                    if (tags.length)
                        spec.tags = tags;
                    else
                        delete spec.tags;
                    if (specActions.length)
                        spec.actions = foundry.utils.deepClone(specActions);
                    else
                        delete spec.actions;
                    if (specExtraActions.length)
                        spec.extraActions = foundry.utils.deepClone(specExtraActions);
                    else
                        delete spec.extraActions;
                    return spec;
                };

                const editDepAction = (/** @type {number} */ index) =>
                {
                    clearActionForm();
                    overlayEditing = null;
                    setOverlayMode(false);
                    const action = specActions[index];

                    if (action)
                    {
                        drawerFind('.la-extras-act-name').val(action.name ?? '');
                        drawerFind('.la-extras-act-act').val(specActivationValue(action.activation) || 'Quick');
                        drawerFind('.la-extras-act-detail').val(action.detail ?? '');
                        drawerFind('.la-extras-act-add').text(localize('LA.extras.saveChanges'));
                    }

                    openDrawer('action', action?.name || localize('LA.extras.addAction'), 'native');
                    depActionIndex = action ? index : -1;
                };

                const editSpecExtra = (/** @type {number} */ index) =>
                {
                    clearActionForm();
                    overlayEditing = null;
                    setOverlayMode(false);
                    const action = specExtraActions[index];
                    if (action)
                        fillActionForm(action);
                    openDrawer('action', action?.name || localize('LA.extras.addAction'), 'extra');
                    specExtraIndex = action ? index : -1;
                };

                drawerFind('.la-extras-drawer-back').on('click', () => openDrawer('depspec', specTitle()));
                drawerFind('.la-extras-dep-new-spec').on('click', () =>
                {
                    fillSpecForm({}, null);
                    openDrawer('depspec', specTitle());
                });
                html.find('.la-extras-modify-dep-spec').on('click', (/** @type {any} */ ev) =>
                {
                    const lid = String($(ev.currentTarget).data('lid') ?? '');
                    const spec = getDeployableSpecs(target).find((/** @type {any} */ candidate) => candidate.lid === lid);

                    if (!spec)
                        return;
                    fillSpecForm(spec, lid);
                    openDrawer('depspec', specTitle());
                });
                drawerFind('.la-extras-spec-icon').on('click', () =>
                {
                    new FilePicker({
                        type: 'image',
                        current: specIcon ?? '',
                        callback: (path) =>
                        {
                            specIcon = path;
                            drawerFind('.la-extras-spec-icon').html(iconHtml(path, 22));
                        },
                    }).render(true);
                });
                drawerFind('.la-extras-spec-action-add').on('click', () => editSpecExtra(-1));
                drawerFind('.la-extras-spec-actions').on('click', '.la-extras-spec-action-edit', (/** @type {any} */ ev) =>
                {
                    const index = Number($(ev.currentTarget).data('index'));
                    if ($(ev.currentTarget).data('kind') === 'extra')
                        editSpecExtra(index);
                    else
                        editDepAction(index);
                });
                drawerFind('.la-extras-spec-actions').on('click', '.la-extras-spec-action-del', (/** @type {any} */ ev) =>
                {
                    const index = Number($(ev.currentTarget).data('index'));
                    if ($(ev.currentTarget).data('kind') === 'extra')
                        specExtraActions.splice(index, 1);
                    else
                        specActions.splice(index, 1);
                    renderSpecActions();
                });
                drawerFind('.la-extras-spec-paste-open').on('click', () =>
                {
                    const box = drawerFind('.la-extras-spec-paste-box');
                    box.css('display', box.css('display') === 'none' ? 'block' : 'none');
                });
                drawerFind('.la-extras-spec-fill').on('click', () =>
                {
                    const warn = drawerFind('.la-extras-spec-paste-warn');
                    let parsed;

                    try
                    {
                        parsed = JSON.parse(String(drawerFind('.la-extras-spec-paste').val() ?? ''));
                    }
                    catch (error)
                    {
                        warn.text(localizeFormat('LA.extras.specJsonInvalid', { error: error.message })).css('display', 'block');
                        return;
                    }

                    if (Array.isArray(parsed))
                        parsed = parsed[0];

                    if (!parsed || typeof parsed !== 'object' || !parsed.name)
                    {
                        warn.text(localize('LA.extras.specJsonNoName')).css('display', 'block');
                        return;
                    }

                    fillSpecForm(parsed, specEditingLid);
                });
                drawerFind('.la-extras-spec-copy').on('click', async () =>
                {
                    try
                    {
                        await navigator.clipboard.writeText(JSON.stringify(readSpecForm(), null, 2));
                        ui.notifications.info(localize('LA.notify.copiedToClipboard'));
                    }
                    catch
                    {
                        ui.notifications.warn(localize('LA.notify.failedToCopyToClipboard'));
                    }
                });
                drawerFind('.la-extras-spec-save').on('click', async () =>
                {
                    const spec = readSpecForm();

                    if (!spec.name)
                    {
                        ui.notifications.warn(localize('LA.notify.deployableNeedsAName'));
                        return;
                    }

                    if (specEditingLid && !spec.lid)
                        spec.lid = specEditingLid;
                    if (specEditingLid && spec.lid !== specEditingLid)
                        await removeDeployableSpec(target, specEditingLid);

                    const lid = await addDeployableSpec(target, spec);
                    const gate = drawerFind('.la-tier-gate[data-role="spec-add"]')[0];
                    const own = readOwnEconomy(drawerFind('.la-extras-spec-own .la-own-economy')[0]);

                    if (lid)
                        await setExtraDeployableOpts(target, lid, { ...own, ...(gate ? { tier: readTierGate(gate) } : {}) });
                    rerender();
                });
                drawerFind('.la-extras-drawer-close').on('click', () => closeDrawer());
                html.find('.la-extras-act-new').on('click', () =>
                {
                    clearActionForm();
                    overlayEditing = null;
                    setOverlayMode(false);
                    openDrawer('action', 'New Action');
                });
                html.find('.la-extras-edit-overlay').on('click', (ev) =>
                {
                    const itemId = $(ev.currentTarget).data('item-id');
                    const name = String($(ev.currentTarget).data('name') ?? '');
                    const hostItem = (isItem || itemId === target.id) ? target : target.items?.get(itemId);

                    if (!hostItem || !name)
                        return;
                    clearActionForm();
                    const overlay = getActionOverlay(hostItem, name);
                    if (overlay)
                        fillActionForm({ ...overlay, name });
                    drawerFind('input[name="la-extras-combat-mode"][value="' + (overlay?.laCombat ?? 'attack') + '"]').prop('checked', true);
                    overlayEditing = { item: hostItem, name };
                    setOverlayMode(true);
                    openDrawer('action', name);
                });
                html.find('.la-extras-remove-overlay').on('click', async (ev) =>
                {
                    const itemId = $(ev.currentTarget).data('item-id');
                    const name = String($(ev.currentTarget).data('name') ?? '');
                    const hostItem = (isItem || itemId === target.id) ? target : target.items?.get(itemId);

                    if (!hostItem || !name)
                        return;
                    await removeActionOverlay(hostItem, name);
                    rerender();
                });
                html.find('.la-extras-dep-new').on('click', () => openDrawer('dep', 'Add Deployable'));
                html.find('.la-extras-bar-new').on('click', () => openDrawer('bar', 'Add Resource'));
                drawerFind('.la-extras-dep-search').on('input', (/** @type {any} */ ev) =>
                {
                    const query = String($(ev.currentTarget).val() ?? '').toLowerCase().trim();
                    drawerFind('.la-extras-dep-pick-row').each((/** @type {any} */ _i, /** @type {any} */ el) =>
                    {
                        const name = String($(el).data('name') ?? '').toLowerCase();
                        $(el).toggle(!query || name.includes(query));
                    });
                });
                drawerFind('.la-extras-dep-pick-row').on('click', async (/** @type {any} */ ev) =>
                {
                    const uuid = $(ev.currentTarget).data('uuid');
                    const doc = /** @type {any} */ (await fromUuid(uuid));

                    if (doc?.documentName !== 'Actor')
                        return;
                    await addExtraDeploymentActor(target, doc);
                    const cur = getLAFlag(target,'extraDeployableActorsViaUI') || [];
                    if (!cur.includes(doc.uuid))
                        await setLAFlag(target,'extraDeployableActorsViaUI', [...cur, doc.uuid]);
                    rerender();
                });
                drawerFind('.la-extras-dmg-add').on('click', () => drawerFind('.la-extras-dmg-rows').append(dmgRowHtml()));
                drawerFind('.la-extras-range-add').on('click', () => drawerFind('.la-extras-range-rows').append(rangeRowHtml()));
                drawerFind('.la-extras-dmg-rows').on('click', '.la-extras-dmg-del', (/** @type {any} */ ev) =>
                {
                    const rows = drawerFind('.la-extras-dmg-row');
                    if (rows.length > 1)
                        $(ev.currentTarget).closest('.la-extras-dmg-row').remove();
                    else
                        rows.find('.la-extras-act-dmgval').val('');
                });
                drawerFind('.la-extras-range-rows').on('click', '.la-extras-range-del', (/** @type {any} */ ev) =>
                {
                    const rows = drawerFind('.la-extras-range-row');
                    if (rows.length > 1)
                        $(ev.currentTarget).closest('.la-extras-range-row').remove();
                    else
                        rows.find('.la-extras-act-rangeval').val('');
                });
                html.find('.la-extras-modify-action').on('click', (/** @type {any} */ ev) =>
                {
                    const name = $(ev.currentTarget).data('name');
                    const src = (getActorActions(target) || []).find((/** @type {any} */ action) => action.name === name && action._addedViaExtrasUI === true);

                    if (src)
                    {
                        fillActionForm(src);
                        openDrawer('action', 'Edit Action');
                    }
                });
                html.find('.la-extras-act-add').on('click', async () =>
                {
                    if (depActionIndex !== null)
                    {
                        const actionName = String(drawerFind('.la-extras-act-name').val() ?? '').trim();

                        if (!actionName)
                        {
                            ui.notifications.warn(localize('LA.notify.actionNeedsAName'));
                            return;
                        }

                        const action = {
                            ...(specActions[depActionIndex] ?? {}),
                            name: actionName,
                            activation: String(drawerFind('.la-extras-act-act').val() ?? 'Quick'),
                            detail: String(drawerFind('.la-extras-act-detail').val() ?? '')
                        };

                        if (depActionIndex >= 0)
                            specActions[depActionIndex] = action;
                        else
                            specActions.push(action);
                        renderSpecActions();
                        openDrawer('depspec', specTitle());
                        return;
                    }

                    const name = overlayEditing ? overlayEditing.name : String(drawerFind('.la-extras-act-name').val() ?? '').trim();

                    if (!name)
                    {
                        ui.notifications.warn(localize('LA.notify.actionNeedsAName'));
                        return;
                    }

                    const activation = String(drawerFind('.la-extras-act-act').val() ?? 'Quick');
                    const detail = String(drawerFind('.la-extras-act-detail').val() ?? '');
                    const loading = /** @type {HTMLInputElement} */ (drawerFind('.la-extras-act-loading')[0])?.checked === true;
                    const usesRaw = drawerFind('.la-extras-act-uses').val();
                    const usesMax = usesRaw ? Math.max(1, Number(usesRaw)) : 0;
                    const rechargeRaw = drawerFind('.la-extras-act-recharge').val();
                    const recharge = rechargeRaw ? Math.min(6, Math.max(2, Number(rechargeRaw))) : 0;
                    const perTurnRaw = drawerFind('.la-extras-act-perturn').val();
                    const perTurn = perTurnRaw ? Math.max(1, Number(perTurnRaw)) : 0;
                    const perRoundRaw = drawerFind('.la-extras-act-perround').val();
                    const perRound = perRoundRaw ? Math.max(1, Number(perRoundRaw)) : 0;
                    /** @type {any} */
                    const entry = { name, activation, detail, icon: actIcon, _addedViaExtrasUI: true };
                    const addGate = drawerFind('.la-tier-gate[data-role="act-add"]')[0];
                    const addTier = addGate ? readTierGate(addGate) : null;

                    if (addTier)
                        entry.tier = addTier;

                    const tags = [];

                    if (loading)
                    {
                        tags.push({ lid: 'tg_loading', name: 'Loading', val: '' });
                        entry.loaded = true;
                    }

                    if (usesMax > 0)
                    {
                        tags.push({ lid: 'tg_limited', name: 'Limited {VAL}', val: String(usesMax) });
                        entry.uses = { value: usesMax, max: usesMax };
                    }

                    if (recharge > 0)
                    {
                        tags.push({ lid: 'tg_recharge', name: 'Recharge {VAL}+', val: String(recharge) });
                        entry.charged = true;
                        entry.recharge = recharge;
                    }

                    if (perTurn > 0)
                    {
                        tags.push({ lid: 'tg_turn', name: '{VAL}/turn', val: String(perTurn) });
                        entry.usesPerTurn = { value: perTurn, max: perTurn };
                    }

                    if (perRound > 0)
                    {
                        tags.push({ lid: 'tg_round', name: '{VAL}/round', val: String(perRound) });
                        entry.usesPerRound = { value: perRound, max: perRound };
                    }

                    const combatMode = String(drawerFind('input[name="la-extras-combat-mode"]:checked').val() ?? '');

                    if (combatMode === 'attack' || combatMode === 'damage')
                    {
                        entry.laCombat = combatMode;
                        drawerFind('.la-extras-wtag').each((/** @type {number} */ _i, /** @type {any} */ el) =>
                        {
                            if (el.checked)
                                tags.push({ lid: String($(el).val()), val: '' });
                        });

                        // A damage roll reads none of these, so don't carry them onto the entry.
                        if (combatMode === 'attack')
                        {
                            const acc = Number(drawerFind('.la-extras-act-acc').val() ?? 0);
                            const diff = Number(drawerFind('.la-extras-act-diff').val() ?? 0);
                            const atkBonus = Number(drawerFind('.la-extras-act-atkbonus').val() ?? 0);

                            if (acc)
                                entry.accuracy = acc;
                            if (diff)
                                entry.difficulty = diff;
                            if (atkBonus)
                                entry.attack_bonus = atkBonus;
                            entry.attack_type = /** @type {HTMLInputElement} */ (drawerFind('.la-extras-act-melee')[0])?.checked ? 'Melee' : 'Ranged';
                        }

                        const damage = [];
                        drawerFind('.la-extras-dmg-row').each((/** @type {number} */ _i, /** @type {any} */ rowEl) =>
                        {
                            const dmgVal = String($(rowEl).find('.la-extras-act-dmgval').val() ?? '').trim();
                            if (dmgVal)
                                damage.push({ val: dmgVal, type: String($(rowEl).find('.la-extras-act-dmgtype').val() ?? 'Kinetic') });
                        });
                        if (damage.length)
                            entry.damage = damage;

                        const range = [];
                        drawerFind('.la-extras-range-row').each((/** @type {number} */ _i, /** @type {any} */ rowEl) =>
                        {
                            const rangeVal = String($(rowEl).find('.la-extras-act-rangeval').val() ?? '').trim();
                            if (rangeVal)
                                range.push({ type: String($(rowEl).find('.la-extras-act-rangetype').val() ?? 'Range'), val: rangeVal });
                        });
                        if (range.length)
                            entry.range = range;
                    }

                    if (tags.length)
                        entry.tags = tags;

                    if (specExtraIndex !== null)
                    {
                        if (specExtraIndex >= 0)
                            specExtraActions[specExtraIndex] = entry;
                        else
                            specExtraActions.push(entry);
                        editingName = null;
                        renderSpecActions();
                        openDrawer('depspec', specTitle());
                        return;
                    }

                    if (overlayEditing)
                    {
                        const { laCombat, accuracy, difficulty, attack_bonus, attack_type, damage, range } = entry;
                        await setActionOverlay(overlayEditing.item, overlayEditing.name, {
                            laCombat: laCombat ?? 'attack',
                            accuracy: accuracy ?? null,
                            difficulty: difficulty ?? null,
                            attack_bonus: attack_bonus ?? null,
                            attack_type: attack_type ?? null,
                            damage: damage ?? null,
                            range: range ?? null,
                            tags: tags.filter((/** @type {any} */ tag) => !['tg_loading', 'tg_limited', 'tg_recharge', 'tg_turn', 'tg_round'].includes(tag.lid)),
                        });
                        overlayEditing = null;
                        rerender();
                        return;
                    }

                    if (editingName)
                    {
                        await removeExtraActions(target, (/** @type {any} */ old) => old.name === editingName && old._addedViaExtrasUI === true);
                        editingName = null;
                    }

                    await addExtraActions(target, entry);
                    rerender();
                });
                html.find('.la-extras-remove-action').on('click', async (ev) =>
                {
                    const name = $(ev.currentTarget).data('name');
                    if (!name)
                        return;
                    await removeExtraActions(target, (/** @type {any} */ action) => action.name === name && action._addedViaExtrasUI === true);
                    rerender();
                });
                html.find('.la-extras-reset-action').on('click', async (ev) =>
                {
                    const name = $(ev.currentTarget).data('name');
                    if (!name)
                        return;
                    await reloadExtraAction(target, name);
                    rerender();
                });
                drawerFind('.la-extras-dep-find-lid').on('click', () =>
                {
                    openDeployablePicker({
                        onPick: async (entry) =>
                        {
                            await addExtraDeploymentLids(target, entry.lid);
                            const cur = getLAFlag(target,'extraDeployableLidsViaUI') || [];
                            if (!cur.some((/** @type {any} */ lidItem) => (typeof lidItem === 'string' ? lidItem : lidItem?.lid) === entry.lid))
                                await setLAFlag(target,'extraDeployableLidsViaUI', [...cur, { lid: entry.lid, name: entry.name, img: entry.img }]);
                            rerender();
                        },
                    });
                });
                html.find('.la-extras-remove-dep').on('click', async (ev) =>
                {
                    const uuid = $(ev.currentTarget).data('uuid');
                    if (!uuid)
                        return;
                    await removeExtraDeploymentActor(target, uuid);
                    rerender();
                });
                html.find('.la-extras-remove-dep-lid').on('click', async (ev) =>
                {
                    const lid = String($(ev.currentTarget).data('lid') ?? '');
                    if (!lid)
                        return;

                    if (getDeployableSpecs(target).some((/** @type {any} */ spec) => spec.lid === lid))
                    {
                        await removeDeployableSpec(target, lid);
                        rerender();
                        return;
                    }

                    const cur = getLAFlag(target,'extraDeployables') || [];
                    await setLAFlag(target,'extraDeployables', cur.filter((/** @type {string} */ existingLid) => existingLid !== lid));
                    const marker = getLAFlag(target,'extraDeployableLidsViaUI') || [];
                    await setLAFlag(target,'extraDeployableLidsViaUI', marker.filter((/** @type {any} */ lidItem) => (typeof lidItem === 'string' ? lidItem : lidItem?.lid) !== lid));
                    rerender();
                });
                html.find('.la-extras-dep-range').on('change', async (ev) =>
                {
                    const uuid = $(ev.currentTarget).data('uuid');
                    if (!uuid)
                        return;

                    const raw = String($(ev.currentTarget).val() ?? '').trim();
                    const range = raw === '' ? null : Number(raw);
                    await setExtraDeployableOpts(target, uuid, { range });
                });
                html.find('.la-extras-dep-count').on('change', async (ev) =>
                {
                    const uuid = $(ev.currentTarget).data('uuid');
                    if (!uuid)
                        return;

                    const raw = String($(ev.currentTarget).val() ?? '').trim();
                    const count = raw === '' ? null : Number(raw);
                    await setExtraDeployableOpts(target, uuid, { count });
                });
                html.find('.la-extras-dep-lid-range').on('change', async (ev) =>
                {
                    const lid = String($(ev.currentTarget).data('lid') ?? '');
                    if (!lid)
                        return;

                    const raw = String($(ev.currentTarget).val() ?? '').trim();
                    const range = raw === '' ? null : Number(raw);
                    await setExtraDeployableOpts(target, lid, { range });
                });
                html.find('.la-extras-dep-lid-count').on('change', async (ev) =>
                {
                    const lid = String($(ev.currentTarget).data('lid') ?? '');
                    if (!lid)
                        return;

                    const raw = String($(ev.currentTarget).val() ?? '').trim();
                    const count = raw === '' ? null : Number(raw);
                    await setExtraDeployableOpts(target, lid, { count });
                });
                bindTierGate(html, async (tier, gate) =>
                {
                    if (gate.getAttribute('data-role') === 'act-add')
                        return;

                    const actionName = gate.getAttribute('data-action-name');

                    if (actionName)
                    {
                        const list = foundry.utils.deepClone(getLAFlag(target,'extraActions') || []);
                        const entry = list.find((/** @type {any} */ action) => action.name === actionName && action._addedViaExtrasUI === true);

                        if (entry)
                        {
                            if (tier)
                                entry.tier = tier;
                            else
                                delete entry.tier;
                            await setLAFlag(target,'extraActions', list);
                        }

                        return;
                    }

                    const barId = gate.getAttribute('data-bar-id');

                    if (barId)
                    {
                        const records = foundry.utils.deepClone(getLAFlag(target,'extraBarTemplates') || []);
                        const record = records.find((/** @type {any} */ candidate) => candidate.id === barId);

                        if (record)
                        {
                            record.entry = record.entry ?? {};
                            if (tier)
                                record.entry.tier = tier;
                            else
                                delete record.entry.tier;
                            await setLAFlag(target,'extraBarTemplates', records);
                        }

                        return;
                    }

                    const key = gate.getAttribute('data-uuid') || gate.getAttribute('data-lid');
                    if (key)
                        await setExtraDeployableOpts(target, key, { tier });
                });
                bindOwnEconomy(html, async (opts, row) =>
                {
                    const key = row.dataset.key;
                    if (key)
                        await setExtraDeployableOpts(target, key, opts);
                });

                const drop = html.find('.la-extras-dep-drop');
                drop.on('dragover', (ev) =>
                {
                    ev.preventDefault(); drop.addClass('la-extras-drop-over');
                });
                drop.on('dragleave', () => drop.removeClass('la-extras-drop-over'));
                drop.on('drop', async (ev) =>
                {
                    ev.preventDefault();
                    drop.removeClass('la-extras-drop-over');

                    try
                    {
                        const dropPayload = JSON.parse(ev.originalEvent.dataTransfer.getData('text/plain'));
                        const doc = /** @type {any} */ (await fromUuid(dropPayload?.uuid));

                        if (doc?.documentName === 'Actor')
                        {
                            await addExtraDeploymentActor(target, doc);
                            const cur = getLAFlag(target,'extraDeployableActorsViaUI') || [];
                            if (!cur.includes(doc.uuid))
                                await setLAFlag(target,'extraDeployableActorsViaUI', [...cur, doc.uuid]);
                            rerender();
                        }
                    }
                    catch
                    { /* ignore */ }
                });
                html.find('.la-extras-bar-add').on('click', async () =>
                {
                    const label = String(drawerFind('.la-extras-bar-label').val() ?? '').trim() || 'Extra';
                    const initialValue = Number(drawerFind('.la-extras-bar-val').val()) || 0;
                    const max = Math.max(1, Number(drawerFind('.la-extras-bar-max').val()) || 1);
                    const color = String(drawerFind('.la-extras-bar-color').val() ?? '#66cc66');

                    const created = await addExtraBar(target, {
                        label,
                        valueSource: { kind: 'manual', value: initialValue },
                        maxSource: { kind: 'manual', value: max },
                        color: { kind: 'solid', stops: [color] },
                    });

                    if (!created)
                        ui.notifications?.warn(localize('LA.notify.couldNotAddExtraBar'));
                    rerender();
                });
                html.find('.la-extras-remove-bar').on('click', async (ev) =>
                {
                    const id = $(ev.currentTarget).data('id');
                    if (!id)
                        return;
                    await removeExtraBar(target, id);
                    rerender();
                });
            };

            const rerender = () =>
            {
                drawerFollow?.disconnect();
                drawerFollow = null;

                if (floatingDrawer)
                {
                    /** @type {any} */ (floatingDrawer).remove();
                    floatingDrawer = null;
                }

                html.find('.la-extras-body').html(renderContent());
                wire();
            };

            wire();
        },
        close: () =>
        {
            drawerFollow?.disconnect();
            drawerFollow = null;

            if (floatingDrawer)
            {
                /** @type {any} */ (floatingDrawer).remove();
                floatingDrawer = null;
            }
        },
    }, dialogOpts);

    dlg.render(true);
    globalThis.setTimeout(() =>
    {
        try
        {
            dlg.setPosition({ height: 'auto' });
        }
        catch
        { /* ignore */ }
    }, 40);
}
