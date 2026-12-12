import { api } from '../../../../api.js';
import { zoneGraphics } from '../../../../shared/shared.js';

const SLURRY_ZONE_GRAPHICS = zoneGraphics({
    lineColor: "#ffa052",
    fillColor: "#ff9f80",
    fillOpacity: 0.85,
    fillTexture: "modules/jb2a_patreon/Library/Generic/Template/Circle/Aura/Aura003/Aura003Part01_Inward_Complete_005_White_1400x1400.webm",
    fillTextureScale: { x: 30, y: 30 }
});

export const items = {
    "cap_npc_architect_slurry_cannon": {
        itemType: "npc_feature",
        reactions: [{
            ...api.presets.selfTrigger(["onAttack"]),
            onlyOnSourceMatch: true,
            activationCode: async function (triggerType, triggerData, reactorToken, item, activationName, api)
            {
                const coneCells = (triggerData.flowState?.__laAttackShape?.placedAreas ?? [])
                    .filter(area => area.pattern === 'cone')
                    .flatMap(area => area.cells);

                const hardCovers = await api.spawnHardCover(reactorToken, {
                    range: 5,
                    cells: coneCells.length ? coneCells : null,
                    count: 1,
                    name: "Slurry Hard Cover",
                    title: "SLURRY CANNON",
                    description: "Place Hard Cover in a free space in the Cone."
                });

                if (hardCovers?.length)
                {
                    const hcToken = hardCovers[0];

                    const hcW = (hcToken.width ?? 1) * canvas.grid.sizeX;
                    const hcH = (hcToken.height ?? 1) * canvas.grid.sizeY;
                    await api.placeZone(reactorToken, {
                        x: hcToken.x + hcW / 2,
                        y: hcToken.y + hcH / 2,
                        size: 1,
                        type: "Burst",
                        fillColor: "#e83bd1",
                        borderColor: "#000000",
                        difficultTerrain: { movementPenalty: 1, isFlatPenalty: true },
                        tmacGraphics: SLURRY_ZONE_GRAPHICS,
                        title: "SLURRY CANNON",
                        centerLabel: "Slurry",
                        expires: { on: 'ownerTurnStart' }
                    });
                }
            }
        }]
    },
};
