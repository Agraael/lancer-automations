const EPS = 1e-9;
const SPEEDOMETER = 'modules/lancer-automations/icons/speedometer.svg';
const OVERCHARGE = 'systems/lancer/assets/icons/macro-icons/overcharge.svg';

const total = legs => legs.reduce((sum, leg) => sum + leg.size, 0);

function actionsFor(legs, start, freeLeft)
{
    const actions = [];
    let at = start;
    let free = freeLeft;
    let lastAt = null;

    for (const leg of legs)
    {
        if (leg.name === 'boost')
        {
            actions.push({ at, kind: 'boost', free: free > 0 });
            free--;
            lastAt = at;
        }
        else if (leg.name === 'over-boost')
        {
            actions.push({ at, kind: 'overcharge' });
            lastAt = at;
        }
        else if (actions.at(-1)?.kind === 'items')
            actions.at(-1).extras.push(leg);
        else
            actions.push({ at: lastAt ?? 0, kind: 'items', extras: [leg] });
        at += leg.size;
    }

    return actions;
}

export function planCapCard({ cap, spent, need, previews, freeLeft = 0 })
{
    const legs = previews.filter(leg => leg.size > 0);
    let reach = cap;
    let end = -1;

    for (let index = 0; index < legs.length; index++)
    {
        reach += legs[index].size;
        if (need <= reach + EPS)
        {
            end = index;
            break;
        }
    }

    if (end < 0)
        return null;

    const used = legs.slice(0, end + 1);
    const start = cap - spent;
    const boosts = used.filter(leg => leg.name === 'boost');
    const extras = used.filter(leg => leg.name === 'boost-extra');
    const boostText = boosts.length > 1 ? `Boost ×${boosts.length}` : 'Boost';
    const names = extras.map(leg => leg.label).join(' + ');
    const priced = extras.some(leg => leg.priced);
    const full = { actions: actionsFor(used, start, freeLeft), stopAt: null };
    const kind = used.at(-1).name;

    if (kind === 'boost')
    {
        return {
            kind: 'boost',
            desc: { key: 'LA.movement.exceedsCapBoost', data: { need, cap, boost: total(boosts) } },
            askAnyway: false,
            choices: [{ text: `${boostText} & Move`, icon: SPEEDOMETER, plan: full }]
        };
    }

    const plainLegs = used.filter(leg => leg.name !== 'boost-extra');

    if (kind === 'boost-extra')
    {
        const overcharged = plainLegs.some(leg => leg.name === 'over-boost');
        const lead = [boosts.length ? boostText : '', overcharged ? 'Overcharge & Boost' : ''].filter(Boolean).join(', ');
        return {
            kind: 'extra',
            desc: lead
                ? { key: 'LA.movement.exceedsCapBoostExtra', data: { need, cap, boost: total(plainLegs), names, extra: total(extras) } }
                : { key: 'LA.movement.exceedsCapExtra', data: { need, cap, names, extra: total(extras) } },
            askAnyway: priced,
            choices: [
                { text: lead ? `${lead} + ${names} & Move` : `${names} & Move`, icon: overcharged ? OVERCHARGE : SPEEDOMETER, plan: full },
                { text: lead ? `${lead} & Move, stop at its end` : 'Move, stop at Boost end', icon: 'fas fa-hand', plan: { actions: actionsFor(plainLegs, start, freeLeft), stopAt: start + total(plainLegs) } }
            ]
        };
    }

    const choices = [];

    if (need <= cap + total(plainLegs) + EPS)
        choices.push({ text: boosts.length > 1 ? `${boostText}, Overcharge & Boost & Move` : 'Overcharge & Boost & Move', icon: OVERCHARGE, plan: { actions: actionsFor(plainLegs, start, freeLeft), stopAt: null } });
    if (extras.length)
        choices.push({ text: `${boosts.length ? `${boostText} + ` : ''}${names}, Overcharge & Boost & Move`, icon: OVERCHARGE, plan: full });

    return {
        kind: 'overcharge',
        desc: { key: 'LA.movement.exceedsCapOvercharge', data: { need, reach: cap + total(boosts), boost: used.at(-1).size } },
        askAnyway: choices[0].plan === full && priced,
        choices
    };
}

export function planSteps(plan, legsFor, act)
{
    const groups = [];
    for (const action of plan.actions)
    {
        if (groups.length && Math.abs(groups.at(-1).at - action.at) < EPS)
            groups.at(-1).actions.push(action);
        else
            groups.push({ at: action.at, actions: [action] });
    }

    const stop = plan.stopAt !== null;
    const legs = legsFor([...groups.map(group => group.at), ...(stop ? [plan.stopAt] : [])]);
    if (stop)
        legs.pop();

    const events = /** @type {any[]} */ ([]);
    if (legs[0])
        events.push({ start: () => act.move(legs[0], false), frame: { kind: 'awaitMove' } });

    groups.forEach((group, index) =>
    {
        for (const action of group.actions)
        {
            if (action.kind === 'items')
            {
                events.push({ items: action.extras });
                continue;
            }
            if (action.kind === 'overcharge')
                events.push({ start: act.overcharge, frame: { kind: 'awaitActivation', matchActionName: act.overchargeName } });
            events.push({ start: () => act.boost(!!action.free), frame: { kind: 'awaitActivation', matchActionName: 'Boost' } });
        }

        const leg = legs[index + 1];
        if (leg)
            events.push({ start: () => act.move(leg, index === groups.length - 1 && !stop), frame: { kind: 'awaitMove' } });
    });

    const steps = [];
    let pending = null;

    for (const event of events)
    {
        if (event.items)
        {
            pending = [...(pending ?? []), ...event.items];
            continue;
        }

        const items = pending;
        pending = null;
        steps.push(items ? { ...event, start: async () => ((await act.items(items)) ? event.start() : act.abort()) } : event);
    }

    return {
        frames: steps.map((step, index) => (steps[index + 1] ? { ...step.frame, onSatisfy: steps[index + 1].start } : step.frame)),
        start: steps[0]?.start ?? null
    };
}
