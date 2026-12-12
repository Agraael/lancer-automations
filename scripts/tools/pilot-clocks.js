import { localize, localizeFormat, escapeHtml } from './string-utils.js';
import { resolvePilot } from '../utils/lancer-token.js';
import { isClockPinned, toggleClockPin } from './clock-pins.js';
import { LADialog } from './la-dialog.js';
import { renderLATemplateSync } from './template-utils.js';

const PATHS = { clocks: 'system.bond_state.clocks', burdens: 'system.bond_state.burdens' };
const DEFAULT_SEGMENTS = 6;
const MIN_SEGMENTS = 2;
const MAX_SEGMENTS = 12;

export function clampSegments(segments)
{
    return Math.min(MAX_SEGMENTS, Math.max(MIN_SEGMENTS, Math.round(Number(segments) || DEFAULT_SEGMENTS)));
}

export function pilotHasBond(pilot)
{
    if (!pilot)
        return false;
    if (pilot.system?.bond)
        return true;
    return !!pilot.items?.find((/** @type {any} */ owned) => owned.type === 'bond');
}

export function getCounters(pilot, kind)
{
    return pilot?.system?.bond_state?.[kind] ?? [];
}

function _plain(counter)
{
    return {
        lid: counter?.lid ?? '',
        name: counter?.name ?? '',
        min: counter?.min ?? 0,
        max: counter?.max ?? DEFAULT_SEGMENTS,
        default_value: counter?.default_value ?? 0,
        value: counter?.value ?? 0
    };
}

function _snapshot(pilot, kind)
{
    return getCounters(pilot, kind).map(_plain);
}

async function _write(pilot, kind, next)
{
    await pilot.update({ [PATHS[kind]]: next });
}

export async function addCounter(pilot, kind, name, segments = DEFAULT_SEGMENTS)
{
    const max = clampSegments(segments);
    const next = _snapshot(pilot, kind);
    next.push({
        lid: `la_${kind}_${foundry.utils.randomID(8)}`,
        name: String(name ?? '').trim(),
        min: 0,
        max,
        default_value: 0,
        value: 0
    });
    await _write(pilot, kind, next);
}

export async function setCounterValue(pilot, kind, index, value)
{
    const next = _snapshot(pilot, kind);
    const entry = next[index];

    if (!entry)
        return;

    const max = entry.max ?? DEFAULT_SEGMENTS;
    entry.value = Math.min(max, Math.max(entry.min ?? 0, Math.round(Number(value) || 0)));
    await _write(pilot, kind, next);
}

export async function setCounterLid(pilot, kind, index)
{
    const next = _snapshot(pilot, kind);
    if (!next[index])
        return null;
    next[index].lid = `la_${kind}_${foundry.utils.randomID(8)}`;
    await _write(pilot, kind, next);
    return next[index].lid;
}

export async function renameCounter(pilot, kind, index, name)
{
    const next = _snapshot(pilot, kind);
    if (!next[index])
        return;
    next[index].name = String(name ?? '').trim();
    await _write(pilot, kind, next);
}

export async function deleteCounter(pilot, kind, index)
{
    const next = _snapshot(pilot, kind);
    if (!next[index])
        return;
    next.splice(index, 1);
    await _write(pilot, kind, next);
}

function _pips(counter, fill)
{
    const max = counter.max ?? DEFAULT_SEGMENTS;
    const value = counter.value ?? 0;
    const pips = [];

    for (let segment = 1; segment <= max; segment++)
    {
        const on = segment <= value;
        pips.push({ segment, border: on ? fill : 'var(--la-edge, #666)', fill: on ? fill : 'transparent' });
    }

    return pips;
}

function _listHtml(store, kind)
{
    const rows = store.list(kind).map((counter, index) =>
    {
        const pinned = store.pin?.isOn(kind, index);
        return {
            name: escapeHtml(counter.name || localize('LA.clocks.unnamed')),
            hasPin: !!store.pin,
            pinned,
            pinTooltip: localize(pinned ? 'LA.clocks.unpin' : 'LA.clocks.pinHint'),
            pips: _pips(counter, store.fill(kind, counter)),
            value: counter.value ?? 0,
            max: counter.max ?? DEFAULT_SEGMENTS,
            fields: store.rowFieldsHtml?.(counter) ?? '',
        };
    });

    return renderLATemplateSync('tools/clock-list.html', { rows, emptyText: localize('LA.clocks.none') });
}

function _pilotStore(pilot)
{
    const hasBond = pilotHasBond(pilot);
    return {
        windowTitle: localizeFormat('LA.dialogTitle.clocksFor', { name: pilot.name }),
        heading: localize('LA.clocks.title'),
        subtitle: pilot.name,
        tabs: [
            { kind: 'clocks', label: localize('LA.clocks.tab.clocks'), enabled: true },
            { kind: 'burdens', label: localize('LA.clocks.tab.burdens'), enabled: hasBond },
        ],
        note: hasBond ? '' : localize('LA.clocks.noBond'),
        addFieldsHtml: '',
        list: kind => getCounters(pilot, kind),
        fill: kind => (kind === 'burdens' ? '#a52834' : '#3a9e6e'),
        setValue: (kind, index, value) => setCounterValue(pilot, kind, index, value),
        rename: (kind, index, name) => renameCounter(pilot, kind, index, name),
        remove: (kind, index) => deleteCounter(pilot, kind, index),
        add: (kind, name, segments) => addCounter(pilot, kind, name, segments),
        pin: {
            isOn: (kind, index) => isClockPinned(pilot, kind, index),
            toggle: (kind, index) => toggleClockPin(pilot, kind, index),
        },
    };
}

/** @returns {Promise<void>} */
export async function openClocksDialog(tokenOrActor)
{
    const pilot = resolvePilot(tokenOrActor);

    if (!pilot)
    {
        ui.notifications.warn(localize('LA.notify.selectAPilotOrMechToken'));
        return;
    }

    openCounterDialog(_pilotStore(pilot));
}

export function openCounterDialog(store)
{
    const BODY = renderLATemplateSync('tools/clocks.html', {
        heading: store.heading,
        subtitle: store.subtitle,
        tabs: store.tabs.length > 1 ? store.tabs.map(tab => ({ ...tab, active: tab.kind === 'clocks' })) : null,
        list: _listHtml(store, 'clocks'),
        namePlaceholder: localize('LA.common.name'),
        segments: DEFAULT_SEGMENTS,
        minSegments: MIN_SEGMENTS,
        maxSegments: MAX_SEGMENTS,
        addFields: store.addFieldsHtml,
        addLabel: localize('LA.common.add'),
        note: store.note,
    });

    const dialog = new LADialog({
        title: store.windowTitle,
        content: BODY,
        buttons: { close: { label: localize('LA.common.close') } },
        render: (html) =>
        {
            let kind = 'clocks';
            const resize = () => dialog.setPosition({ height: 'auto' });

            const repaint = () =>
            {
                html.find('#la-clock-list').html(_listHtml(store, kind));
                resize();
            };

            html.find('.la-ctab').on('click', function ()
            {
                kind = String($(this).data('kind'));
                html.find('.la-ctab').removeClass('active');
                $(this).addClass('active');
                repaint();
            });

            html.on('click', '.la-clock-pip', async (ev) =>
            {
                ev.preventDefault();
                ev.stopPropagation();
                const pip = $(ev.currentTarget);
                const index = Number(pip.closest('.la-clock-row').data('index'));
                const segment = Number(pip.data('segment'));
                const current = store.list(kind)[index]?.value ?? 0;
                const next = current === segment ? segment - 1 : segment;
                await store.setValue(kind, index, next);
                const fill = store.fill(kind, store.list(kind)[index]);
                pip.closest('.la-clock-row').find('.la-clock-pip').each((idx, node) =>
                {
                    const on = (idx + 1) <= next;
                    node.style.borderColor = on ? fill : 'var(--la-edge, #666)';
                    node.style.background = on ? fill : 'transparent';
                });
                pip.closest('.la-clock-row').find('[data-count]').text(`${next}/${store.list(kind)[index]?.max ?? DEFAULT_SEGMENTS}`);
            });

            html.on('change', '.la-clock-row-field', async (ev) =>
            {
                const field = $(ev.currentTarget);
                await store.setRowField(Number(field.closest('.la-clock-row').data('index')), String(field.data('field')), String(field.val()));
                repaint();
            });

            html.on('click', '.la-clock-pin', async (ev) =>
            {
                ev.preventDefault();
                ev.stopPropagation();
                await store.pin?.toggle(kind, Number($(ev.currentTarget).closest('.la-clock-row').data('index')));
                repaint();
            });

            html.on('click', '.la-clock-del', async (ev) =>
            {
                ev.preventDefault();
                ev.stopPropagation();
                const index = Number($(ev.currentTarget).closest('.la-clock-row').data('index'));
                await store.remove(kind, index);
                repaint();
            });

            html.on('click', '.la-clock-name', (ev) =>
            {
                const span = $(ev.currentTarget);
                const index = Number(span.closest('.la-clock-row').data('index'));
                const currentName = store.list(kind)[index]?.name ?? '';
                const inputEl = document.createElement('input');
                inputEl.type = 'text';
                inputEl.style.cssText = 'flex:1;min-width:0;font-size:0.88em;';
                inputEl.value = currentName;
                const input = $(inputEl);
                span.replaceWith(input);
                input.trigger('focus').trigger('select');

                const commit = async () =>
                {
                    await store.rename(kind, index, String(input.val()));
                    repaint();
                };

                input.on('blur', commit);
                input.on('keydown', (keyEv) =>
                {
                    if (keyEv.key === 'Enter')
                        input.trigger('blur');
                });
            });

            html.find('#la-clock-add').on('click', async () =>
            {
                const name = String(html.find('#la-clock-new').val()).trim();

                if (!name)
                {
                    ui.notifications.warn(localize('LA.notify.enterAName'));
                    return;
                }

                await store.add(kind, name, Number(html.find('#la-clock-seg').val()), html.find('#la-clock-tone').val(), html.find('#la-clock-audience').val());
                html.find('#la-clock-new').val('');
                repaint();
            });
        }
    }, { classes: ['lancer-dialog-base', 'lancer-no-title'], width: store.width ?? 420, height: 'auto', resizable: false });

    dialog.render(true);
}
