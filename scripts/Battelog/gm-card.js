/* global ui, game */

import { playTerminalIntro } from './intro-terminal.js';
import { getModuleSetting } from '../tools/settings-utils.js';
import { openBattleLogRecap } from './recap.js';
import { localize } from '../tools/string-utils.js';
import { htmlToElement } from '../tools/dom-utils.js';
import { renderLATemplateSync } from '../tools/template-utils.js';
import { LADialog } from '../tools/la-dialog.js';
import { saveBattleToArchive } from './archive.js';

/**
 * Open the GM card for a battle.
 * @param {any} battle
 * @param {{telemetry?: any, sceneName?: string, saveDefault?: boolean}} [options]
 */
export function openBattleLogGMCard(battle, { telemetry = null, sceneName = '', saveDefault = true } = {})
{
    const players = battle?.players ?? [];
    const mission = battle?.mission ?? {};
    const awardsDisabled = !!getModuleSetting('tah.disableAwards');

    const state = {
        outcome: mission.outcome ?? 'VICTORY',
        mvpId: null,
        extraLines: [],
        save: saveDefault,
        name: sceneName || localize('LA.battleArchive.defaultName'),
    };

    const outcomes = [
        { value: 'VICTORY', label: 'SUCCESS', icon: 'fa-trophy', tone: 'win' },
        { value: 'PARTIAL', label: 'PARTIAL', icon: 'fa-scale-balanced', tone: 'partial' },
        { value: 'DEFEAT', label: 'FAILURE', icon: 'fa-skull', tone: 'lose' },
    ].map(outcome => ({ ...outcome, selected: state.outcome === outcome.value }));

    const content = renderLATemplateSync('battelog/gm-dialog.html', {
        squadStatus: mission.squadStatus ?? '',
        rounds: mission.rounds ?? 0,
        outcomes,
        awardsDisabled,
        players: players.map(player => ({ id: player.id, callsign: player.callsign, points: player.awardPoints ?? 0, selected: player.id === state.mvpId })),
        save: state.save,
        battleName: state.name,
    });

    const dlg = new LADialog({
        title: localize('LA.dialogTitle.battleLogGm'),
        content,
        buttons: {
            // Hidden via CSS; real buttons live in the card body. Dialog requires at least one entry.
            _hidden: { label: '',
                callback: () =>
                {} },
        },
        default: '_hidden',
        render: (html) =>
        {
            const $root = html instanceof $ ? html : $(html);

            const $list = $root.find('.battelog-extra-list');

            const renderExtraRows = () =>
            {
                $list.empty();
                state.extraLines.forEach((row, idx) =>
                {
                    const rowEl = htmlToElement(renderLATemplateSync('battelog/gm-extra-row.html', { idx, label: row.label, result: row.result }));

                    $list.append(rowEl);
                });
                // Foundry Dialogs pin height at render; nudge the popup to reflow.
                dlg.setPosition({ height: 'auto' });
            };

            renderExtraRows();

            $root.on('click', '.battelog-extra-add', () =>
            {
                state.extraLines.push({ label: '', result: '' });
                renderExtraRows();
            });
            $root.on('click', '.battelog-extra-remove', function ()
            {
                const idx = Number($(this).closest('.battelog-extra-row').data('idx'));
                state.extraLines.splice(idx, 1);
                renderExtraRows();
            });
            // `input` (not re-render) so the field keeps focus on every keystroke.
            $root.on('input', '.battelog-extra-label', function ()
            {
                const idx = Number($(this).closest('.battelog-extra-row').data('idx'));
                if (state.extraLines[idx])
                    state.extraLines[idx].label = String($(this).val() ?? '');
            });
            $root.on('input', '.battelog-extra-result', function ()
            {
                const idx = Number($(this).closest('.battelog-extra-row').data('idx'));
                if (state.extraLines[idx])
                    state.extraLines[idx].result = String($(this).val() ?? '');
            });

            $root.on('click', '[data-outcome]', function ()
            {
                state.outcome = String($(this).data('outcome'));
                $root.find('[data-outcome]').removeClass('selected');
                $(this).addClass('selected');
            });
            $root.on('click', '[data-mvp]', function ()
            {
                const clicked = String($(this).data('mvp'));

                if (state.mvpId === clicked)
                {
                    state.mvpId = null;
                    $(this).removeClass('selected');
                }
                else
                {
                    state.mvpId = clicked;
                    $root.find('[data-mvp]').removeClass('selected');
                    $(this).addClass('selected');
                }
            });
            $root.on('change', 'input[name="laSaveBattle"]', function ()
            {
                state.save = !!this.checked;
            });
            $root.on('input', 'input[name="laBattleName"]', function ()
            {
                state.name = String(this.value ?? '');
            });
            $root.on('click', '[data-action="dismiss"]', () => dlg.close());
            $root.on('click', '[data-action="broadcast"]', async () =>
            {
                const mvp = players.find(player => player.id === state.mvpId);

                const extraLines = state.extraLines
                    .map(line => ({ label: line.label.trim(), result: line.result.trim() }))
                    .filter(line => line.label || line.result);

                console.log('lancer-automations | Battle Log broadcast', { outcome: state.outcome, mvp, extraLines, battle });
                dlg.close();
                // Foundry sockets don't echo to sender; GM plays locally after emitting.
                const finalMvpId = state.mvpId ?? battle.mvpId ?? null;
                if (state.save)
                    saveBattleToArchive({ battle, telemetry, outcome: state.outcome, mvpId: finalMvpId, extraLines, name: state.name, sceneName });
                game.socket.emit('module.lancer-automations', {
                    action: 'battleLogPlayIntro',
                    payload: { outcome: state.outcome, battle, mvpId: finalMvpId, extraLines },
                });
                await playTerminalIntro({ outcome: state.outcome, battle, mvpId: finalMvpId, extraLines });
                openBattleLogRecap(battle, { outcome: state.outcome, mvpId: finalMvpId });
            });
        },
    }, {
        classes: ['lancer-dialog-base', 'lancer-no-title', 'battelog-dialog'],
        width: 560,
    });

    dlg.render(true);
    return dlg;
}
