export const LA_SEQUENCE_MODULE = 'Lancer Automations';
export const LWFX_SEQUENCE_MODULE = 'Lancer Weapon FX';

export function laSequence()
{
    return new Sequence({ moduleName: LA_SEQUENCE_MODULE });
}
