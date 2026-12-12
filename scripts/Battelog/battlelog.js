/* global Hooks, game, console */

import { battleLogEnabled } from './battelog-utils.js';
import { mockCombatTelemetry } from './combat-telemetry-mock.js';
import { deriveDisplayBattle } from './combat-telemetry-derive.js';
import { openBattleLogGMCard } from './gm-card.js';
import { openBattleLogRecap } from './recap.js';
import { registerCombatRecorder, consumeCombatTelemetry } from './combat-recorder.js';
import { registerDamageCapture } from './damage-capture.js';
import { registerAttackCapture } from './attack-capture.js';
import { registerStateCapture } from './state-capture.js';
import { registerActionCapture } from './action-capture.js';
import { registerMoveCapture } from './move-capture.js';
import { isExecutorGM } from '../tools/misc-tools.js';

registerCombatRecorder();
registerDamageCapture();
registerAttackCapture();
registerStateCapture();
registerActionCapture();
registerMoveCapture();

function _mockAndLog()
{
    const telemetry = mockCombatTelemetry();
    console.log('lancer-automations | Battle Log |CombatTelemetry:', telemetry);
    const battle = deriveDisplayBattle(telemetry);
    console.log('lancer-automations | Battle Log |Derived display battle:', battle);
    return { battle, telemetry };
}

export function openBattleLogGMCardTest()
{
    const { battle, telemetry } = _mockAndLog();
    openBattleLogGMCard(battle, { telemetry, saveDefault: false });
}

export function openBattleLogRecapTest()
{
    const { battle } = _mockAndLog();
    openBattleLogRecap(battle, { outcome: battle.mission.outcome, mvpId: battle.mvpId ?? null });
}

Hooks.on('deleteCombat', (combat) =>
{
    if (!isExecutorGM())
        return;
    if (!battleLogEnabled())
        return;

    const telemetry = consumeCombatTelemetry(combat.id);
    if (!telemetry)
        return;
    if ((telemetry.players?.length ?? 0) === 0 && (telemetry.hostiles?.length ?? 0) === 0)
        return;
    console.log('lancer-automations | Battle Log |Real combat telemetry:', telemetry);
    const battle = deriveDisplayBattle(telemetry);
    console.log('lancer-automations | Battle Log |Derived battle:', battle);
    openBattleLogGMCard(battle, { telemetry, sceneName: combat.scene?.name ?? '' });
});
