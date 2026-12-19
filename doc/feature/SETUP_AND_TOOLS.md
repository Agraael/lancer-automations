# Setup & Tools

[← Back to Home](../index.md)

Setup and housekeeping: optional content, actor and data cleanup, news, guided tours, and scene helpers.

---

## Settings

The **Tools** tab, with the tours in the **Tutorials** tab.

<img src="../img/st-settings.png" width="70%"/>

---

## Optional content packs

Toggling any of these needs a reload.

- **Item Automations** (**`enableLaSossisDefault`**, on by default): the built-in item automations, Custom Paint Job, Limitless, the GMS systems and the rest.
- **Extra Item Automations** (**`enableLaSossisItems`**): my larger set of item automations. It's greyed out unless **Extra Lancer Statuses** (**`additionalStatuses`**, Statuses & FX tab) is on, since the automations use those statuses.
- **LaSossis's Personal Stuff** (**`enablePersonalStuff`**): my personal tweaks, probably not useful to anyone else.

---

## Actor ↔ token sync

- **`syncActorImgToToken`** and **`syncActorNameToToken`** copy a prototype token's image and name onto the actor whenever they change. Video token images are skipped, since an actor portrait only takes stills.
- **Sync All Actors Now** does the same pass over every world actor at once, after a confirmation. It ignores both toggles, writes image and name together, and does not skip videos.

---

## Maintenance & data repair

- **Apply Fixes (LCP Data)** rebuilds compendium and actor item data with the module's patches: ammo metadata, merged multi-profile weapon text, and blank action names.
- **Reset to Defaults** clears all module settings and automations.
- **Export to JSON** and **Import from JSON** sit next to it in the same Maintenance section, see the [Automation Engine](./AUTOMATION_ENGINE.md) guide.

---

## News & releases

<img align="right" src="../img/st-news.png" width="45%"/>

On load, the GM gets a popup for new module news and pending updates. The **News & Releases** button reopens it any time, with the news log and the GitHub release notes.

<br clear="right"/>

---

## Guided tours

There are guided tours for the main systems. On first install, a welcome dialog offers them, along with a **Setup Wizard** for the main settings.

<img src="../img/st-tour.png" width="70%"/>

---

## Scene dimensions

In a scene's configuration:

- **Match background image** sets the scene's width and height to the background's pixel size.
- **Scale W/H %** scales the current dimensions by a percentage, linked or separate.

<img src="../img/st-scene.png" width="70%"/>

