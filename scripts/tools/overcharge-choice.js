import { localize, localizeFormat } from './string-utils.js';
import { renderLATemplateSync } from './template-utils.js';
import { startPickCard } from '../interactive/pick-card.js';
import { shortOverchargeTerm } from '../utils/lancer-token.js';

const CHOICE_CARD_TEMPLATE = 'modules/lancer-automations/templates/chat/overcharge-card.hbs';

export async function chooseOvercharge(actor)
{
    const steps = String(actor?.system?.overcharge_sequence ?? '').split(',').map(term => term.trim()).filter(Boolean);
    const Flow = game.lancer?.flows?.get?.('OverchargeFlow');

    if (!actor?.is_mech?.() || !steps.length || !Flow)
        return false;

    const next = Math.min(actor.system.overcharge ?? 0, steps.length - 1);
    let picked = next;
    let typing = false;
    let typed = '';

    const stepRow = (term, index) => ({
        section: index === 0 ? localize('LA.overchargeChoice.track') : null,
        icon: 'cci cci-heat',
        name: localizeFormat('LA.overchargeChoice.heat', { roll: shortOverchargeTerm(term) }),
        sub: localizeFormat(index === steps.length - 1 && index > 0 ? 'LA.overchargeChoice.stepLast' : 'LA.overchargeChoice.step', { n: index + 1 }),
        tags: index < next ? [{ text: localize('LA.overchargeChoice.done'), tone: 'steel' }] : index === next ? [{ text: localize('LA.overchargeChoice.next') }] : [],
        picked: !typing && picked === index,
        step: index,
    });

    const valueRow = () => ({
        section: localize('LA.overchargeChoice.tableSection'),
        icon: 'fas fa-keyboard',
        name: localize('LA.overchargeChoice.typeHeat'),
        sub: localize('LA.overchargeChoice.typeHeatSub'),
        picked: typing,
        typed: true,
        inside: typing ? renderLATemplateSync('interactive/overcharge-value.html', { value: typed }) : '',
    });

    const confirm = (card) =>
    {
        if (!typing)
        {
            card.finish({
                formula: steps[picked],
                mark: picked === next ? null : localizeFormat('LA.overchargeChoice.chosen', { roll: shortOverchargeTerm(steps[picked]), next: shortOverchargeTerm(steps[next]) }),
            });
            return;
        }

        if (!/^\d+$/.test(typed))
        {
            const input = card.element.find('[data-role="oc-value"]');
            input.addClass('la-card-roll-formula--bad');
            setTimeout(() => input.removeClass('la-card-roll-formula--bad'), 800);
            return;
        }

        card.finish({ formula: typed, mark: localizeFormat('LA.overchargeChoice.entered', { value: typed }) });
    };

    const choice = await startPickCard({
        title: localize('LA.overchargeChoice.title'),
        icon: 'cci cci-overcharge',
        origin: actor.name,
        originToken: actor.getActiveTokens?.()?.[0] ?? null,
        description: localize('LA.overchargeChoice.description'),
        confirmText: localize('LA.overchargeChoice.confirm'),
        confirmIcon: 'cci cci-overcharge',
        getRows: () => [...steps.map(stepRow), valueRow()],
        onPick: (row, card) =>
        {
            typing = !!row.typed;
            if (!typing)
                picked = row.step;
            card.refresh();
            if (row.typed)
                card.element.find('[data-role="oc-value"]').trigger('focus');
        },
        onConfirm: card => confirm(card),
        onReady: (card) =>
        {
            card.element.on('input', '[data-role="oc-value"]', function ()
            {
                typed = String($(this).val() ?? '').trim();
            });
            card.element.on('keydown', '[data-role="oc-value"]', (event) =>
            {
                if (event.key !== 'Enter')
                    return;
                event.preventDefault();
                confirm(card);
            });
        },
    });

    if (!choice)
        return false;

    const flow = new Flow(actor.uuid);
    flow.state.la_extraData = { ...(flow.state.la_extraData ?? {}), overchargeChoice: choice };
    return flow.begin();
}

export function wrapOverchargeChoice(flowSteps)
{
    const init = flowSteps.get('initOverchargeData');

    if (init)
    {
        flowSteps.set('initOverchargeData', async function wrappedInitOverchargeData(state, options)
        {
            const result = await init(state, options);
            const choice = state?.la_extraData?.overchargeChoice;

            if (choice && state.data)
                state.data.roll_str = choice.formula;
            return result;
        });
    }

    const print = flowSteps.get('printOverchargeCard');

    if (print)
    {
        flowSteps.set('printOverchargeCard', function wrappedPrintOverchargeCard(state, options)
        {
            const mark = state?.la_extraData?.overchargeChoice?.mark;
            if (!mark || !state.data)
                return print(state, options);
            state.data.la_overchargeMark = mark;
            return print(state, { ...(options ?? {}), template: CHOICE_CARD_TEMPLATE });
        });
    }
}
