import { bindApi } from './api.js';

const FOLDER_NAMES = {
    'apc': 'APC',
    'castor-pollux': 'Castor & Pollux',
    'gms': 'GMS',
    'ha': 'HA',
    'horus': 'HORUS',
    'ips-n': 'IPS-N',
    'iphigenia-at-midnight': 'Iphigenia at Midnight',
    'npc': 'NPC',
    'npc-rebake': 'NPC Rebake',
    'ssc': 'SSC',
    'ubrg': 'UBRG',
};

const folderName = folder => FOLDER_NAMES[folder] ?? folder.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');

export async function loadAutomationTree(api, tree, label, files)
{
    bindApi(api);
    const loaded = await Promise.allSettled(files.map(file => import(`./${tree}/${file}`)));
    const items = {};
    const generals = {};
    loaded.forEach((result, index) =>
    {
        if (result.status === 'rejected')
        {
            console.error(`lancer-automations | Failed to load automation file ${tree}/${files[index]}:`, result.reason);
            return;
        }
        const category = [label, ...files[index].split('/').slice(0, -1).map(folderName)].join('/');
        for (const [lid, value] of Object.entries(result.value.items ?? {}))
            items[lid] = { ...value, category };
        for (const [name, value] of Object.entries(result.value.generals ?? {}))
            generals[name] = { ...value, category };
    });
    api.registerDefaultItemAutomations(items);
    if (Object.keys(generals).length)
        api.registerDefaultGeneralAutomations(generals);
}
