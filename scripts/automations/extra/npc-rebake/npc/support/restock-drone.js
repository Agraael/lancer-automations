import { api } from '../../../../api.js';
import { restockDroneSpec, restockDroneSupportAutomation } from '../../../../shared/shared.js';

api.registerDeployables(Object.fromEntries([1, 2, 3]
    .map(tier => restockDroneSpec(tier, true))
    .map(spec => [spec.lid, spec])));

export const items = {
    "npc-rebake_npcf_restock_drone_support": restockDroneSupportAutomation,
};
