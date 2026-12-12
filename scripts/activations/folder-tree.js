export const folderPath = name => String(name ?? '').split('/').map(part => part.trim()).filter(Boolean).join('/');
export const isInFolder = (path, folder) => path === folder || path.startsWith(`${folder}/`);

export function withAncestors(folders, path)
{
    const segments = path.split('/');
    segments.forEach((_segment, index) =>
    {
        const sub = segments.slice(0, index + 1).join('/');
        if (!folders.some(folder => folder.name === sub))
            folders.push({ name: sub, items: [] });
    });
    return folders;
}

export function renamedFolders(folders, oldName, newName)
{
    const target = folderPath(newName);
    if (!target || target === oldName || isInFolder(target, oldName))
        return null;

    const merged = [];
    for (const folder of folders)
    {
        const name = isInFolder(folder.name, oldName) ? target + folder.name.slice(oldName.length) : folder.name;
        const same = merged.find(entry => entry.name === name);
        if (same)
            same.items = [...new Set([...(same.items ?? []), ...(folder.items ?? [])])];
        else
            merged.push({ ...folder, name });
    }
    return withAncestors(merged, target);
}

export function folderTree(folders, automations, keyOf)
{
    const byPath = new Map();
    for (const folder of folders)
    {
        const segments = folderPath(folder.name).split('/');
        if (!segments[0])
            continue;
        segments.forEach((_segment, index) =>
        {
            const path = segments.slice(0, index + 1).join('/');
            if (!byPath.has(path))
                byPath.set(path, { path, items: [], disabled: false });
        });
        const node = byPath.get(segments.join('/'));
        node.items.push(...(folder.items ?? []));
        node.disabled ||= !!folder.disabled;
    }

    const nodes = [...byPath.values()];
    const parentOf = path => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
    const assigned = new Set();
    const tree = [];

    const walk = (parent, depth) =>
    {
        for (const node of nodes.filter(entry => parentOf(entry.path) === parent))
        {
            const keys = new Set(node.items);
            const items = automations.filter(automation => keys.has(keyOf(automation)));
            items.forEach(automation => assigned.add(keyOf(automation)));
            const offBy = nodes.find(entry => entry.disabled && entry.path !== node.path && isInFolder(node.path, entry.path)) ?? null;
            const inside = new Set(nodes.filter(entry => isInFolder(entry.path, node.path)).flatMap(entry => entry.items));
            tree.push({
                path: node.path,
                folderName: node.path.split('/').at(-1),
                depth,
                items,
                count: automations.filter(automation => inside.has(keyOf(automation))).length,
                on: !node.disabled,
                parentOff: !!offBy,
                off: node.disabled || !!offBy,
                offBy: offBy?.path.split('/').at(-1) ?? null,
            });
            walk(node.path, depth + 1);
        }
    };

    walk('', 0);
    return { tree, unfiled: automations.filter(automation => !assigned.has(keyOf(automation))) };
}
