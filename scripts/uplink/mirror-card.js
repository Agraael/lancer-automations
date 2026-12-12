// Uplink mirror card: a miniature of the real roll HUDs. Structure, classes,
// and CSS values are lifted from the system's AccDiffHUD / DamageHUD styles.

import { LANCER_ROW_TAGS, laValueTag, laPills, laDamageChips, laStatesHtml } from '../bonuses/roll-card-rows.js';
import { signedNumber as signed } from '../tools/string-utils.js';
import { renderLATemplateSync } from '../tools/template-utils.js';

const COVER_LABELS = ['No Cover', 'Soft (-1)', 'Hard (-2)'];
const COVER_ICONS = ['mdi mdi-shield-outline', 'mdi mdi-shield-half-full', 'mdi mdi-shield'];
const QUALITY_LABELS = ['Miss', 'Hit', 'Crit'];
const QUALITY_ICONS = ['mdi mdi-call-missed', 'fas fa-crosshairs', 'fas fa-explosion'];
const KIND_LABELS = { attack: 'Attack', tech: 'Tech Attack', damage: 'Damage', hase: 'Check', struct: 'Structure Damage', stress: 'Stress Damage' };

const HEAD_META = {
    attack: { cls: 'lancer-weapon', icon: 'cci cci-weapon' },
    tech: { cls: 'lancer-tech', icon: 'cci cci-tech-quick' },
    damage: { cls: 'lancer-weapon', icon: 'cci cci-large-beam' },
    hase: { cls: 'lancer-weapon', icon: 'fas fa-dice-d20' },
    struct: { cls: 'lancer-primary', icon: 'cci cci-structure' },
    stress: { cls: 'lancer-primary', icon: 'cci cci-reactor' }
};

const DMG_ICONS = { kinetic: 'cci-kinetic', energy: 'cci-energy', explosive: 'cci-explosive', heat: 'cci-heat', burn: 'cci-burn', variable: 'cci-variable', infection: 'cci-infection' };

function checkbox(label, checked, disabled = false)
{
    return { label, checked, disabled };
}

function rowItem({ name, tagHtml = '', parts = [], note = null, on = true, disabled = false, info = false })
{
    const cls = ['la2m-row', on ? 'on' : '', disabled ? 'dis' : '', info ? 'info' : ''].filter(Boolean).join(' ');
    return { row: true, cls, info, name, tagHtml, pills: laPills(parts, note) };
}

function lancerRow(label, checked, disabled = false)
{
    const entry = LANCER_ROW_TAGS[label];
    if (!entry)
        return checkbox(label, checked, disabled);
    return rowItem({ name: entry[0], tagHtml: laValueTag(entry[1], entry[2]), on: checked, disabled });
}

function laRow(row)
{
    let tagHtml = '';
    if (row.damage?.length)
        tagHtml = laDamageChips(row.damage);
    else if (row.tag)
        tagHtml = laValueTag(row.tag.text, row.tag.tone);
    return rowItem({ ...row, tagHtml });
}

function radioRow(labels, activeIdx, icons = null)
{
    return { parts: labels.map((label, idx) => ({ label, icon: icons?.[idx] ?? '', on: idx === Number(activeIdx) })) };
}

function totalBadge(total)
{
    const amount = Number(total) || 0;
    return { amount: Math.abs(amount), icon: amount >= 0 ? 'cci-accuracy' : 'cci-difficulty' };
}

function damageEntries(list)
{
    return (list || []).map(entry =>
    {
        const type = String(entry.type || '').toLowerCase();
        return { icon: DMG_ICONS[type], type, text: `${entry.val} ${entry.type}` };
    });
}

function liveLine(snapshot)
{
    const line = snapshot.liveLine;
    if (!line)
        return null;

    return {
        ranges: line.ranges.map(entry => ({ hover: Number(entry.val) || 0, type: String(entry.type).toLowerCase(), val: entry.val })),
        damage: line.damage.map(entry => ({ type: String(entry.type).toLowerCase(), val: entry.val })),
        sep: line.ranges.length > 0 && line.damage.length > 0,
    };
}

function miniHeader(snapshot, uuid)
{
    const target = snapshot.targets?.find(entry => entry.uuid === uuid);
    return { uuid, img: target?.img ?? '', name: target?.name || 'Unknown' };
}

function accDiffBody(snapshot)
{
    const raw = snapshot.raw;
    const weapon = raw.weapon || {};

    // Same render gates as the system HUD: Thrown only for melee weapons, Engaged
    // hidden on tech attacks, Impaired always shown but disabled (actor status).
    const isHase = snapshot.kind === 'hase';
    const laRows = snapshot.laRows || {};

    const accColumn = [
        lancerRow('Accurate (+1)', weapon.accurate),
        lancerRow('Smart (*)', weapon.smart)
    ];

    if (!isHase)
        accColumn.push(lancerRow('Seeking (*)', weapon.seeking));

    const diffColumn = [
        lancerRow('Inaccurate (-1)', weapon.inaccurate),
        lancerRow('Impaired (-1)', weapon.impaired, true)
    ];

    if (!isHase && weapon.melee && !weapon.tech)
        diffColumn.push(lancerRow('Thrown (*)', weapon.thrown));
    if (!isHase && !weapon.tech)
        diffColumn.push(lancerRow('Engaged (-1)', weapon.engaged));
    for (const row of laRows.global?.acc || [])
        accColumn.push(laRow(row));
    for (const row of laRows.global?.diff || [])
        diffColumn.push(laRow(row));

    const base = raw.base || {};
    const adjust = (Number(base.accuracy) || 0) - (Number(base.difficulty) || 0);
    const grit = Number(isHase ? snapshot.statBonus : base.grit) || 0;
    const flat = Number(isHase ? laRows.flat : base.flatBonus) || 0;
    const targets = raw.targets || [];
    const showsCover = !isHase && !weapon.tech && !(weapon.melee && !weapon.thrown);

    const cards = targets.map(target =>
    {
        const total = snapshot.totals?.targets?.find(entry => entry.uuid === target.targetUuid)?.total;
        const cardRows = isHase ? [] : [lancerRow('Invisible (*)', target.invisible)];
        for (const row of laRows.targets?.[target.targetUuid] || [])
            cardRows.push(laRow(row));

        const modifiers = [];
        if (target.accuracy)
            modifiers.push(`Acc +${target.accuracy}`);
        if (target.difficulty)
            modifiers.push(`Diff +${target.difficulty}`);
        return {
            header: miniHeader(snapshot, target.targetUuid),
            cover: showsCover ? radioRow(COVER_LABELS, target.cover, COVER_ICONS) : null,
            states: isHase ? '' : laStatesHtml(target),
            rows: cardRows,
            mods: modifiers.join(' · '),
            total: totalBadge(total),
        };
    });

    const check = snapshot.check && (snapshot.check.targetName || snapshot.check.targetVal !== null)
        ? { targetName: snapshot.check.targetName, dc: snapshot.check.targetVal ?? 10 }
        : null;

    return renderLATemplateSync('uplink/accdiff.html', {
        acc: accColumn,
        diff: diffColumn,
        baseLabel: isHase ? 'Base' : 'Grit',
        grit: signed(grit),
        flat: signed(flat),
        sum: signed(grit + flat),
        adjust: signed(adjust),
        baseTotal: targets.length === 0 ? totalBadge(snapshot.totals?.base) : null,
        mods: laRows.modifiers?.length ? laRows.modifiers.map(laRow) : [],
        cards,
        contest: snapshot.contest ? { name: snapshot.contest.name || '?', stat: String(snapshot.contest.stat || '').toUpperCase() } : null,
        check,
    });
}

// The damage HUD hides the rows LA syncs in for its enabled bonuses, so the
// mirror drops one matching entry per synced damage part.
function withoutSynced(list, laRows)
{
    const synced = (laRows || []).filter(row => row.on).flatMap(row => row.damage || []);
    return (list || []).filter(entry =>
    {
        const idx = synced.findIndex(part => String(part.type).toLowerCase() === String(entry.type).toLowerCase() && String(part.val) === String(entry.val));
        if (idx < 0)
            return true;
        synced.splice(idx, 1);
        return false;
    });
}

function damageBody(snapshot)
{
    const raw = snapshot.raw;
    const weapon = raw.weapon || {};
    const base = raw.base || {};
    const laRows = snapshot.laRows || {};
    const total = base.total || { damage: weapon.damage, bonusDamage: [...(weapon.bonusDamage || []), ...(base.bonusDamage || [])] };
    const bonusDamage = withoutSynced(total.bonusDamage || [], laRows.global);

    const config = [
        checkbox('Overkill', weapon.overkill),
        checkbox(weapon.reliable ? `Reliable ${weapon.reliableValue}` : 'Reliable', weapon.reliable)
    ];

    const laConfig = snapshot.la || {};
    if (laConfig.knockback)
        config.push(checkbox(laConfig.knockback.enabled ? `Knockback ${laConfig.knockback.value || 1}` : 'Knockback', laConfig.knockback.enabled));
    if (laConfig.noBonusDmg)
        config.push(checkbox('No Bonus Dmg', laConfig.noBonusDmg.enabled));
    if (laConfig.throttled)
        config.push(checkbox('Throttled (Half Dmg)', laConfig.throttled.enabled));

    const globalRows = (laRows.global || []).map(laRow);
    const half = Math.ceil(globalRows.length / 2);

    const cards = (raw.targets || []).map((target, index) =>
    {
        const laTarget = laRows.targets?.[index] || [];
        return {
            header: miniHeader(snapshot, target.targetUuid),
            quality: radioRow(QUALITY_LABELS, target.quality, QUALITY_ICONS),
            chips: [checkbox('AP', target.ap), checkbox('1/2', target.halfDamage), checkbox('No Reduce', target.paracausal)],
            rows: laTarget.map(laRow),
            bonus: damageEntries(withoutSynced(target.bonusDamage, laTarget)),
        };
    });

    return renderLATemplateSync('uplink/damage.html', {
        base: damageEntries(total.damage),
        bonus: damageEntries(bonusDamage),
        config,
        columns: [globalRows.slice(0, half), globalRows.slice(half)].filter(list => list.length),
        cards,
    });
}

function structStressBody(snapshot)
{
    if (!snapshot.track)
        return '';

    const { current, damage } = snapshot.track;

    return renderLATemplateSync('uplink/struct.html', {
        actorName: snapshot.actorName || 'UNKNOWN MECH',
        stat: snapshot.kind === 'stress' ? 'reactor' : 'structure',
        pips: Array.from({ length: current }),
        lost: Array.from({ length: damage }),
        damage,
    });
}

const BODY_OF = { damage: damageBody, struct: structStressBody, stress: structStressBody };

/**
 * Build one read-only mirror card element from a recorded snapshot.
 * @param {any} snapshot
 * @returns {HTMLElement}
 */
export function buildMirrorCard(snapshot)
{
    const title = snapshot.title || snapshot.itemName || (snapshot.kind === 'hase' ? snapshot.checkLabel : '') || KIND_LABELS[snapshot.kind] || 'Roll';
    const head = HEAD_META[snapshot.kind] || HEAD_META.hase;
    const body = (BODY_OF[snapshot.kind] || accDiffBody)(snapshot);

    const card = document.createElement('div');
    card.className = `lau-card lancer-hud lau-${snapshot.kind}`;
    card.innerHTML = renderLATemplateSync('uplink/card.html', {
        headCls: head.cls,
        headIcon: head.icon,
        weaponIcon: snapshot.weaponIcon ? foundry.utils.getRoute(snapshot.weaponIcon) : '',
        title,
        actorImg: snapshot.actorImg,
        panUuid: snapshot.rollerTokenUuid,
        who: snapshot.user || snapshot.actorName,
        live: liveLine(snapshot),
        body,
    });
    return card;
}
