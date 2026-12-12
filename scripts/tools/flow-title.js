export const FLOW_ACTION_NAMES = { StabilizeFlow: 'Stabilize', OverchargeFlow: 'Overcharge' };

export const stripFlowTag = (name) => String(name ?? '').replace(/^[A-Z][A-Z ]+ :: /, '');

export function flowActionTitle(state)
{
    if (state?.name === 'TalentFlow' && state.data?.rank?.name)
        return state.data.rank.name;
    return state?.data?.title || null;
}
