import { api } from '../../../../api.js';
import { restockDroneSpec, restockDroneSupportAutomation } from '../../../../shared/shared.js';

api.registerDeployables(Object.fromEntries([1, 2, 3]
    .map(tier => restockDroneSpec(tier, false))
    .map(spec => [spec.lid, spec])));

export const items = {
    "npcf_restock_drone_support": restockDroneSupportAutomation,
};
