import { _queueCard, _createInfoCard, _removeInfoCard, bindCardEscape, rollHudOpen } from "../cards.js";
import { localize, escapeHtml } from "../../tools/string-utils.js";
import { getTokenOwnerUserId } from "../network.js";
import { htmlToElement } from "../../tools/dom-utils.js";
import { renderLATemplateSync } from "../../tools/template-utils.js";
import {
    pickSingleTargetToggle, isSingleTargetPickerActive, cancelSingleTargetPicker,
    isAreaPickerActive, cancelAreaPicker, getPlacedBlastCenters, getPlacedAreas,
    beginTargetSession, createTokenMark,
    rangePulse, RANGE_PULSE_PRIORITY,
} from "../canvas.js";
import { buildTargetingUI, clearAllAttackShapes, targetInfoAllowed, targetInfoAllowedFor, UNKNOWN_CHANCE, haseSuccessChance } from "../../activations/targeting-ui.js";
import { TG, createTokenTether } from "../canvas-helpers.js";
import { shapeSpecFromRanges } from "../../tools/weapon-bonus-utils.js";
import { deriveSaveDc } from "../../utils/lancer-token.js";
import { hiddenMapLabel, hiddenFromActor, isAreaAttack } from "../../combat/hidden-targets.js";
import { checkLineHtml } from "../../tools/check-result.js";

const PICK_PULSE_OWNER = 'la-forcecheck-pick';
const SAVE_PULSE_OWNER = 'la-forcecheck-save';

function normalizeToken(ref)
{
    if (!ref)
        return null;
    if (ref.getActiveTokens)
        return ref.getActiveTokens()[0] ?? null;
    return ref.object ?? ref;
}

/**
 * Force Check card: pick a HASE skill, targets like an attack roll, optionally a save-vs
 * actor (statroll SAVE picker), then route each target's roll to its owner.
 * @param {object} [options]
 */
export async function openForceCheckCard({ tokenA = null, skill = null, range = null, saveVs = null, targets = null, sendToOwner = true,
    filter = null, accuracy = 0, difficulty = 0, flatModifier = 0, against = [], title = null, description = '', onRun = null, halfDamageOnSave = null } = {})
{
    const origin = tokenA ?? canvas.tokens?.controlled?.[0] ?? null;

    const outcome = await _queueCard(() => new Promise((resolve) =>
    {
        const caster = tokenA ?? canvas.tokens?.controlled?.[0] ?? null;

        const state = {
            skill: skill ? String(skill).toUpperCase() : 'HULL',
            saveVs: normalizeToken(saveVs),
            sendToOwner: sendToOwner !== false,
        };

        const pickState = { actor: caster?.actor ?? null, data: { title: 'Force Check' } };
        if (Array.isArray(range))
            pickState.__laAttackShape = shapeSpecFromRanges(range) ?? { pattern: 'target', size: 1, range: 0 };
        else if (range != null && range !== '')
            pickState.__laAttackShape = { pattern: 'target', size: 1, range: Math.max(0, Number(range) || 0) };

        let saveMark = null;
        let saveTether = null;

        const clearSaveMark = () =>
        {
            saveMark?.destroy();
            saveMark = null;
            saveTether?.setPairs([]);
        };

        const drawSaveMark = () =>
        {
            clearSaveMark();
            if (state.saveVs)
                saveMark = createTokenMark(state.saveVs, TG.reference);
            refreshSaveTether();
        };

        // One tether per roller back to the token they save against.
        const refreshSaveTether = () =>
        {
            if (!state.saveVs)
            {
                saveTether?.setPairs([]);
                return;
            }

            saveTether ??= createTokenTether();
            saveTether.setPairs(rollerTargets().filter(roller => roller.id !== state.saveVs.id).map(roller => [roller, state.saveVs]));
        };

        let cardEl;
        let targetHookId = null;

        const rollerTargets = () => [...(game.user.targets ?? [])]
            .filter(token => !filter || filter(token));

        const perRoller = (value, token) => Number(typeof value === 'function' ? value(token) : value) || 0;

        const rollerChance = (token) => haseSuccessChance(token?.actor, state.skill,
            deriveSaveDc(state.saveVs?.actor) - perRoller(flatModifier, token),
            { netAcc: perRoller(accuracy, token) - perRoller(difficulty, token) });

        const successChanceFor = () => hiddenMapLabel(targetInfoAllowed()
            ? (token) => targetInfoAllowedFor(token?.actor)
                ? rollerChance(token)
                : UNKNOWN_CHANCE
            : null, caster, { state: pickState });

        const chanceText = (token) =>
        {
            if (!targetInfoAllowed())
                return '';
            if (!targetInfoAllowedFor(token.actor))
                return UNKNOWN_CHANCE.label;
            const chance = rollerChance(token);
            return chance ? `${Math.round(chance.hit * 100)}%` : '';
        };

        const rollerName = (token) =>
        {
            const ownerIds = state.sendToOwner ? getTokenOwnerUserId(token) : [game.user.id];
            if (ownerIds.includes(game.user.id))
                return localize('LA.forceCheckCard.you');
            return game.users.get(ownerIds[0])?.name ?? '';
        };

        const teardownCanvas = () =>
        {
            pickState.__laHudClosed = true;
            if (isSingleTargetPickerActive())
                cancelSingleTargetPicker();
            if (isAreaPickerActive())
                cancelAreaPicker();
            rangePulse.clear(PICK_PULSE_OWNER);
            rangePulse.clear(SAVE_PULSE_OWNER);
            clearAllAttackShapes();
            clearSaveMark();
            saveTether?.destroy();
            saveTether = null;

            if (targetHookId)
            {
                Hooks.off('targetToken', targetHookId);
                targetHookId = null;
            }

            if (game.user.targets?.size)
                /** @type {any} */ (canvas.tokens).setTargets([]);
        };

        const cleanup = () =>
        {
            teardownCanvas();
            unbindEscape();
            _removeInfoCard(cardEl);
        };

        let stopLive = null;

        const cancel = () =>
        {
            if (stopLive)
            {
                stopLive();
                return;
            }
            cleanup();
            resolve(null);
        };

        const unbindEscape = bindCardEscape(cancel, () => isSingleTargetPickerActive() || isAreaPickerActive() || rollHudOpen(), () => cardEl);

        cardEl = _createInfoCard("forceCheck", {
            title: title ?? localize('LA.dialogTitle.forceCheckCaps'),
            description,
            onCancel: cancel,
        });

        const updateRun = () =>
        {
            cardEl.find('[data-action="run-forcecheck"]').prop('disabled', !state.skill);
        };

        const renderDc = () =>
        {
            const token = state.saveVs;
            cardEl.find('[data-role="dc-line"]').html(checkLineHtml(state.skill, token ? deriveSaveDc(token.actor) : 10, token, { image: true }));
        };

        const renderSaveVs = () =>
        {
            renderDc();
            const token = state.saveVs;
            const label = cardEl.find('[data-role="savevs-label"]');
            const clearBtn = cardEl.find('[data-role="clear-savevs"]');

            if (token)
            {
                const name = token.name ?? token.document?.name ?? '?';
                label.text(`${name} (save ${deriveSaveDc(token.actor)})`);
                clearBtn.css('display', '');
            }
            else
            {
                label.text('Pick actor (optional)');
                clearBtn.css('display', 'none');
            }
        };

        const renderTargets = () =>
        {
            const listEl = cardEl.find('[data-role="target-list"]');
            listEl.empty();
            const rollers = rollerTargets();
            refreshSaveTether();

            if (!rollers.length)
            {
                listEl.html('<div class="la-empty-state">No targets</div>');
                updateRun();
                return;
            }

            const areaPick = isAreaAttack(pickState);

            for (const token of rollers)
            {
                const name = token.name ?? token.document?.name ?? '?';
                const src = token.document?.texture?.src ?? '';
                const hidden = !areaPick && hiddenFromActor(caster, token);

                const chance = chanceText(token);
                const isSaveToken = token.id === state.saveVs?.id;
                const row = htmlToElement(renderLATemplateSync('interactive/selected-target.html', {
                    tokenId: token.id,
                    src,
                    name,
                    tag: isSaveToken ? localize(token.id === caster?.id ? 'LA.forceCheckCard.self' : 'LA.forceCheckCard.saveToken') : '',
                    sub: `${escapeHtml(rollerName(token))}${chance ? ` · <span class="la-selected-target-chance">${chance}</span>` : ''}`,
                    warnings: hidden ? [localize('LA.hide.cardWarning')] : [],
                }));

                row.querySelector('.la-selected-target-remove').addEventListener('click', () =>
                {
                    token.setTarget?.(false, { releaseOthers: false });
                });
                listEl.append(row);
            }

            updateRun();
        };

        const syncSkill = () =>
        {
            cardEl.find('[data-skill]').each(function ()
            {
                this.classList.toggle('is-on', this.dataset.skill === state.skill);
            });
        };

        cardEl.find('[data-role="skill"]').on('click', '[data-skill]', function ()
        {
            state.skill = this.dataset.skill;
            syncSkill();
            renderSaveVs();
            renderTargets();
            updateRun();
        });

        cardEl.find('[data-role="sendowner"]').prop('checked', state.sendToOwner).on('change', function ()
        {
            state.sendToOwner = /** @type {HTMLInputElement} */ (this).checked;
            renderTargets();
        });

        const $saveBtn = cardEl.find('[data-role="pick-savevs"]');
        $saveBtn.on('click', async (ev) =>
        {
            ev.preventDefault();
            ev.stopPropagation();

            if (isSingleTargetPickerActive())
            {
                cancelSingleTargetPicker();
                return;
            }

            if (isAreaPickerActive())
            {
                cancelAreaPicker();
                return;
            }

            $saveBtn.addClass('la-targeting-active');
            const shapeRange = Number(pickState.__laAttackShape?.range) || 0;
            if (caster && shapeRange > 0)
                rangePulse.setRange(SAVE_PULSE_OWNER, { token: caster, range: shapeRange, includeSelf: true, priority: RANGE_PULSE_PRIORITY.ATTACK_CARD });

            const beforeIds = new Set([...(game.user.targets ?? [])].map(token => token.id));

            try
            {
                const picked = await pickSingleTargetToggle(caster, { single: false, includeSelf: true });

                if (picked)
                {
                    const wanted = new Set([...beforeIds].filter(id => id !== picked.id));
                    const currentIds = new Set([...(game.user.targets ?? [])].map(token => token.id));

                    const changed = [...new Set([...wanted, ...currentIds])].some(id => canvas.tokens.get(id) && wanted.has(id) !== currentIds.has(id));

                    if (changed)
                        /** @type {any} */ (canvas.tokens).setTargets([...wanted]);

                    state.saveVs = picked;
                    drawSaveMark();
                    renderSaveVs();
                    renderTargets();
                }
            }
            finally
            {
                $saveBtn.removeClass('la-targeting-active');
                rangePulse.clear(SAVE_PULSE_OWNER);
            }
        });

        cardEl.find('[data-role="clear-savevs"]').on('click', () =>
        {
            state.saveVs = null;
            clearSaveMark();
            renderSaveVs();
            renderTargets();
        });

        cardEl.find('[data-action="run-forcecheck"]').on('click', async () =>
        {
            const rollers = rollerTargets();
            if (!state.skill || stopLive)
                return;

            // cleanup() drops every user target, so the picked set has to be captured first.
            const picked = [...(game.user.targets ?? [])];
            const blastCenters = getPlacedBlastCenters();
            const shape = pickState.__laAttackShape;
            const area = shape?.pattern && shape.pattern !== 'target' ? { ...shape, placedAreas: getPlacedAreas(), blastCenters } : null;

            stopLive = () =>
            {};

            const runHook = async () =>
            {
                try
                {
                    await onRun?.({ targets: rollers, blastCenters });
                }
                catch (error)
                {
                    console.error('lancer-automations | force check onRun failed:', error);
                }
            };

            if (!rollers.length)
            {
                cleanup();
                await runHook();
                resolve({ completed: false, results: [], targets: picked, area });
                return;
            }

            const runSkill = state.skill;
            const runSaveVs = state.saveVs;
            const runSendToOwner = state.sendToOwner;
            teardownCanvas();
            await runHook();

            const { runForceCheck } = await import("../../tools/misc-tools.js");
            const result = await runForceCheck(runSkill, rollers,
                { saveVs: runSaveVs, sendToOwner: runSendToOwner, accuracy, difficulty, flatModifier, against, cardTitle: title, description },
                { hostCard: cardEl, registerStop: (stop) => (stopLive = stop) });

            unbindEscape();
            _removeInfoCard(cardEl);
            resolve({ ...(result ?? { completed: false, results: [] }), targets: picked, area });
        });

        if (Array.isArray(targets))
        {
            const preTargetIds = targets.map(preTarget => normalizeToken(preTarget)?.id).filter(Boolean);
            if (preTargetIds.length)
                /** @type {any} */ (canvas.tokens).setTargets(preTargetIds, { mode: 'acquire' });
        }

        beginTargetSession(successChanceFor());
        let renderQueued = false;
        targetHookId = Hooks.on('targetToken', (user) =>
        {
            if (user?.id !== game.userId || renderQueued)
                return;
            renderQueued = true;
            requestAnimationFrame(() =>
            {
                renderQueued = false;
                if (targetHookId !== null)
                    renderTargets();
            });
        });
        buildTargetingUI(pickState, cardEl, cardEl.find('[data-role="target-row"]'), {
            weapon: null,
            aoe: [],
            hitChanceForFactory: successChanceFor,
            autoStart: (Array.isArray(targets) && targets.length) ? 'never' : 'force',
            pulseOwner: PICK_PULSE_OWNER,
        });

        syncSkill();
        renderSaveVs();
        if (state.saveVs)
            drawSaveMark();
        renderTargets();
    }), 'Force Check');

    const rolled = (outcome?.results ?? []).filter(entry => entry.completed && entry.token);

    if (halfDamageOnSave && rolled.length)
    {
        const { rollHalfDamageOnSave } = await import("../../tools/misc-tools.js");
        await rollHalfDamageOnSave(origin, rolled, { ...halfDamageOnSave, area: halfDamageOnSave.area ?? outcome?.area ?? null }, title ?? localize('LA.dialogTitle.forceCheckCaps'));
    }

    return outcome;
}
