
/*global console, window */

import { AutomationManager } from "./automation-manager.js";
import { localize } from "../tools/string-utils.js";
import { cancelButton } from "../tools/dialog-utils.js";
import { LADialog } from "../tools/la-dialog.js";
import { renderLATemplate } from "../tools/template-utils.js";

const { ApplicationV2 } = foundry.applications.api;

export class AutomationReset extends ApplicationV2
{
    async render()
    {
        new LADialog({
            title: localize('LA.dialogTitle.resetModuleDefaults'),
            content: await renderLATemplate('manager/reset.html'),
            buttons: {
                yes: {
                    icon: '<i class="fas fa-trash"></i>',
                    label: localize("LA.activationManager.resetEverything"),
                    callback: async () =>
                    {
                        try
                        {
                            for (const [key, setting] of game.settings.settings.entries())
                            {
                                if (setting.namespace === AutomationManager.ID)
                                {
                                    await game.settings.set(AutomationManager.ID, setting.key, setting.default);
                                    console.log(`lancer-automations | Resetting ${setting.key}`);
                                }
                            }

                            await game.settings.set(AutomationManager.ID, AutomationManager.SETTING_AUTOMATIONS, {});
                            await game.settings.set(AutomationManager.ID, AutomationManager.SETTING_GENERAL_AUTOMATIONS, {});

                            ui.notifications.info(localize('LA.notify.lancerReactionCheckerModuleResetToDefaults'));

                            globalThis.location.reload();
                        }
                        catch (err)
                        {
                            ui.notifications.error(localize('LA.notify.errorResettingModule') + err.message);
                            console.error(err);
                        }
                    }
                },
                no: cancelButton()
            },
            default: "no"
        }, { classes: ['lancer-dialog-base'] }).render(true);
        return this;
    }
}
