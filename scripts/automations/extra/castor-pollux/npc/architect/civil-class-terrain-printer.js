import { api } from '../../../../api.js';
import { zoneGraphics } from '../../../../shared/shared.js';

const WAYPOINT_ZONE_GRAPHICS = zoneGraphics({
    lineType: 1,
    lineColor: "#ffb514",
    fillColor: "#998333",
    fillTexture: "modules/jb2a_patreon/Library/Generic/Portals/Portal_Vortex_Orange_H_400x400.webm",
    fillTextureScale: { x: 50, y: 50 }
});

const _terrainPrinterArrivals = new Map();

// Last space before a wall or raised terrain on the straight line to the twin waypoint. Characters don't stop it.
function _terrainPrinterTravelEnd(token, destination)
{
    const ray = new Ray(token.center, destination);
    const steps = Math.max(Math.ceil(ray.distance / canvas.grid.size), 1);
    const startOffset = api.pixelToOffset(token.center.x, token.center.y);
    let lastKey = `${startOffset.col},${startOffset.row}`;
    let lastFree = null;
    let lastPoint = token.center;

    for (let step = 1; step <= steps; step++)
    {
        const sample = ray.project(step / steps);
        const offset = api.pixelToOffset(sample.x, sample.y);
        const key = `${offset.col},${offset.row}`;

        if (key === lastKey)
            continue;

        const center = api.getHexCenter(offset.col, offset.row);
        const walled = CONFIG.Canvas.polygonBackends.move.testCollision(lastPoint, center, { type: 'move', mode: 'any' });
        const raised = api.getHexGroundElevation(offset.col, offset.row, undefined, { excludeTokenId: token.id }) > token.document.elevation;

        if (walled || raised)
            break;
        lastKey = key;
        lastPoint = center;
        lastFree = center;
    }

    return lastFree;
}

// Terrain Printer waypoint hook: friendly token in the zone may spend 1 movement to travel to the twin waypoint.
async function _terrainPrinterHookFn(template, scene, token)
{
    if (!api || !token)
        return;

    const data = api.getLAFlag(template,'terrainPrinterData');
    if (!data)
        return;

    const arrivalKey = `${token.id}:${template.id}`;
    const arrivedAt = _terrainPrinterArrivals.get(arrivalKey);

    if (arrivedAt)
    {
        _terrainPrinterArrivals.delete(arrivalKey);
        if (Date.now() - arrivedAt < 10000)
            return;
    }

    const architect = canvas.tokens.get(data.architectTokenId);
    if (!architect || !api.isFriendly(architect, token))
        return;

    const otherTemplate = canvas.scene.templates.get(data.otherTemplateId);
    if (!otherTemplate)
        return;

    const ask = await api.askCard({
        title: "TERRAIN PRINTER",
        description: '<b>' + token.name + '</b> can spend 1 movement to travel to the other waypoint.',
        originToken: architect,
        relatedToken: token,
        owner: token,
        yesText: "Travel",
        yesIcon: "fas fa-route",
        noText: "Stay"
    });

    if (!ask.confirmed)
        return;

    const travelEnd = _terrainPrinterTravelEnd(token, { x: otherTemplate.x, y: otherTemplate.y });
    if (!travelEnd)
        return;
    _terrainPrinterArrivals.set(`${token.id}:${otherTemplate.id}`, Date.now());
    await api.moveToken(token, { destination: travelEnd, cost: 1, disengage: true });
}

export const items = {
    "cap_npc_architect_civil_class_terrain_printer": {
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.setup(),
            onInit: async function (token, item, api)
            {
                await api.addItemFlags(item, { hudRange: 3 });
            }
        }, {
            ...api.presets.ownActivation(),
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                // Delete previous waypoints
                const prev = api.getActorFlags(reactorToken.actor, 'terrainPrinterWaypoints') || [];

                for (const wp of prev)
                {
                    const t = canvas.scene.templates.get(wp.templateId);
                    if (t)
                        await t.delete();
                }

                await api.removeActorFlags(reactorToken.actor, { terrainPrinterWaypoints: true });

                const hookObj = {
                    entered: { function: _terrainPrinterHookFn, asGM: true },
                    turnStart: { function: _terrainPrinterHookFn, asGM: true }
                };

                // Waypoint 1: within Range 3 of Architect
                const wp1Result = await api.placeZone(reactorToken, {
                    range: 3,
                    size: 0.33,
                    type: "Blast",
                    count: 1,
                    fillColor: "#00cc66",
                    borderColor: "#009944",
                    tmacGraphics: WAYPOINT_ZONE_GRAPHICS,
                    title: "TERRAIN PRINTER - WAYPOINT 1",
                    description: "Place first waypoint within Range 3.",
                    centerLabel: "TP",
                    hooks: hookObj
                });

                if (!wp1Result?.[0]?.template)
                    return;

                const wp1 = wp1Result[0];

                // Waypoint 2: range 5 from waypoint 1's position
                const wp1Center = canvas.grid.getCenterPoint({ x: wp1.template.x, y: wp1.template.y });

                const wp2Result = await api.placeZone(reactorToken, {
                    range: 5,
                    rangeOrigin: wp1Center,
                    size: 0.33,
                    type: "Blast",
                    count: 1,
                    fillColor: "#00cc66",
                    borderColor: "#009944",
                    tmacGraphics: WAYPOINT_ZONE_GRAPHICS,
                    title: "TERRAIN PRINTER - WAYPOINT 2",
                    description: "Place second waypoint within Range 5 of the first.",
                    centerLabel: "TP",
                    hooks: hookObj
                });

                if (!wp2Result?.[0]?.template)
                {
                    await wp1.template.delete();
                    return;
                }

                const wp2 = wp2Result[0];
                const wp2Center = canvas.grid.getCenterPoint({ x: wp2.template.x, y: wp2.template.y });

                if (CONFIG.Canvas.polygonBackends.sight.testCollision(wp1Center, wp2Center, { type: 'sight', mode: 'any' }))
                    ui.notifications.warn(game.i18n.localize('LA.notify.targetIsOutOfSight'));

                // Cross-reference each waypoint with the other
                await api.setLAFlag(wp1.template,'terrainPrinterData', {
                    otherTemplateId: wp2.template.id,
                    architectTokenId: reactorToken.id
                });
                await api.setLAFlag(wp2.template,'terrainPrinterData', {
                    otherTemplateId: wp1.template.id,
                    architectTokenId: reactorToken.id
                });
                await api.addActorFlags(reactorToken.actor, {
                    terrainPrinterWaypoints: [
                        { templateId: wp1.template.id },
                        { templateId: wp2.template.id }
                    ]
                });
            }
        }]
    },
};
