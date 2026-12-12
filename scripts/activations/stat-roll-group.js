import { SHOWN_FLAG } from './dice-first.js';
import { askRowDropped } from '../interactive/tools/checkAsk.js';

export function initGroupedStatRolls()
{
    const flowSteps = game.lancer?.flowSteps;
    const original = flowSteps?.get('printStatRollCard');

    if (!original)
        return;

    flowSteps.set('printStatRollCard', async function (state, options)
    {
        if (!state?.la_extraData?.groupCard || askRowDropped(state.la_extraData.askRow))
            return original(state, options);

        const roll = state.data?.result?.roll;
        const dice3d = /** @type {any} */ (game).dice3d;

        if (roll && dice3d && !roll.options?.[SHOWN_FLAG])
        {
            roll.options[SHOWN_FLAG] = true;

            try
            {
                await dice3d.showForRoll(roll, game.user, true);
            }
            catch (error)
            {
                console.warn('lancer-automations | grouped roll dice failed:', error);
            }
        }

        return true;
    });
}
