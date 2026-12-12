import { mockCombatTelemetry } from '../Battelog/combat-telemetry-mock.js';
import { deriveDisplayBattle } from '../Battelog/combat-telemetry-derive.js';
import { openBattleLogGMCard } from '../Battelog/gm-card.js';
import { openBattleLogRecap } from '../Battelog/recap.js';
import { summarizeBattle } from '../Battelog/archive.js';
import { openBattleArchivePreview } from '../Battelog/archive-window.js';
import { wait } from './tour-samples.js';

const RENDER_WAIT_MS = 2500;
const DAY_MS = 24 * 60 * 60 * 1000;
const POLL_MS = 50;
const TAB_SETTLE_MS = 350;
const LAYOUT_WAIT_MS = 1500;
const LAYOUT_POLL_MS = 100;

let battle = null;
let shown = null;
let generation = 0;

function sampleBattle()
{
    battle ??= deriveDisplayBattle(mockCombatTelemetry());
    return battle;
}

async function rendered(dialog)
{
    for (let waited = 0; waited < RENDER_WAIT_MS && !dialog.rendered; waited += POLL_MS)
        await wait(POLL_MS);
    return dialog.rendered;
}

async function settled(dialog)
{
    let last = null;

    for (let waited = 0; waited < LAYOUT_WAIT_MS; waited += LAYOUT_POLL_MS)
    {
        const box = dialog.element?.getBoundingClientRect();
        if (!box)
            return;

        const key = `${box.left}|${box.top}|${box.width}|${box.height}`;
        if (key === last)
            return;

        last = key;
        await wait(LAYOUT_POLL_MS);
    }
}

function rehome(entry)
{
    const { dialog, home } = entry;
    if (home && (dialog.position.left !== home.left || dialog.position.top !== home.top))
        dialog.setPosition({ left: home.left, top: home.top });

    for (const box of dialog.element?.querySelectorAll('.window-content, .dialog-content, form') ?? [])
        box.scrollTop = 0;
}

function closeShown()
{
    shown?.dialog?.close();
    shown = null;
}

function sampleDate(daysAgo)
{
    return new Date(Date.now() - (daysAgo * DAY_MS)).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase();
}

function sampleArchiveRows(data)
{
    const latest = summarizeBattle(data, { outcome: data.mission?.outcome ?? 'VICTORY', mvpId: data.mvpId ?? null, name: 'Ridge & Pass', sceneName: '' });
    const squad = latest.squad.map(member => ({ ...member, kia: false, mvp: false }));

    return [
        { uuid: 'sample-1', summary: latest },
        { uuid: 'sample-2', summary: { ...latest, name: 'Convoy Ambush', date: sampleDate(7), savedAt: latest.savedAt - (7 * DAY_MS), outcome: 'PARTIAL', rounds: 6, turns: 71, realtime: '58m', kills: 6, hostiles: 9, squad } },
        { uuid: 'sample-3', summary: { ...latest, name: 'Relay Station 4', date: sampleDate(14), savedAt: latest.savedAt - (14 * DAY_MS), outcome: 'DEFEAT', rounds: 8, turns: 96, realtime: '1h 40m', kills: 4, hostiles: 12, squad: squad.map((member, index) => ({ ...member, kia: index > 0 })) } },
    ];
}

function openDialog(kind)
{
    const data = sampleBattle();
    if (kind === 'gm')
        return openBattleLogGMCard(data, { saveDefault: false });
    if (kind === 'archive')
        return openBattleArchivePreview(sampleArchiveRows(data));
    return openBattleLogRecap(data, { outcome: data.mission?.outcome ?? 'VICTORY', mvpId: data.mvpId ?? null });
}

export async function showBattleLogDemo(kind, tab = null)
{
    const current = ++generation;
    if (shown?.home && !shown.dialog.rendered)
        shown = null;

    if (shown?.kind !== kind)
    {
        closeShown();
        const dialog = openDialog(kind);
        const entry = { kind, dialog, home: null };
        shown = entry;
        await rendered(dialog);
        await settled(dialog);

        if (current !== generation)
        {
            if (shown !== entry)
                dialog.close();
            return;
        }

        entry.home = { left: dialog.position.left, top: dialog.position.top };
    }

    if (!shown)
        return;

    rehome(shown);
    const root = shown.dialog.element;
    const button = tab ? root?.querySelector(`.battelog-recap-tab[data-tab="${tab}"]`) : null;
    if (button && !button.classList.contains('on'))
    {
        button.click();
        await wait(TAB_SETTLE_MS);
    }

    if (current === generation && shown)
        await settled(shown.dialog);
}

export function hideBattleLogDemos()
{
    generation++;
    closeShown();
    battle = null;
}
