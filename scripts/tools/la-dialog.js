import { MODULE_ID } from './constants.js';
import { addResizeIcon } from './dom-utils.js';

const { ApplicationV2 } = foundry.applications.api;
let _styleReady = null;

/**
 * @typedef {Object} LADialogButton
 * @property {string} [icon]
 * @property {string} [label]
 * @property {boolean} [condition]
 * @property {string} [cssClass]
 * @property {(html: JQuery, event?: Event) => any} [callback]
 */

/**
 * @typedef {Object} LADialogData
 * @property {string} [title]
 * @property {string} [content]
 * @property {Record<string, LADialogButton>} [buttons]
 * @property {string} [default]
 * @property {boolean} [focus]
 * @property {(html: JQuery) => void} [render]
 * @property {(html?: JQuery) => any} [close]
 */

/**
 * @typedef {Object} LADialogOptions
 * @property {string[]} [classes]
 * @property {number} [width]
 * @property {number|'auto'} [height]
 * @property {number} [top]
 * @property {number} [left]
 * @property {boolean} [resizable]
 * @property {string} [id]
 * @property {boolean} [focus]
 */

function _loadStyle()
{
    if (_styleReady)
        return _styleReady;

    const link = document.createElement('link');
    link.id = 'la-dialog-style';
    link.rel = 'stylesheet';
    link.href = `modules/${MODULE_ID}/styles/la-dialog.css`;
    _styleReady = new Promise(resolve =>
    {
        link.addEventListener('load', resolve, { once: true });
        link.addEventListener('error', resolve, { once: true });
    });
    document.head.append(link);
    return _styleReady;
}

export class LADialog extends ApplicationV2
{
    static DEFAULT_OPTIONS = {
        window: { resizable: false },
        position: { width: 400 },
    };

    #onKeyDown;

    /**
     * @param {LADialogData} data
     * @param {LADialogOptions} [options]
     */
    constructor(data, options = {})
    {
        const { classes, width, height, top, left, resizable, id, focus = true } = options;
        const plain = !classes;
        const list = [...(classes ?? ['dialog'])];

        if (!plain && !list.includes('theme-dark'))
            list.push('themed', 'theme-light');

        const position =Object.fromEntries(Object.entries({ width, height, top, left }).filter(([, value]) => value !== undefined && value !== null));
        super({ ...(id ? { id } : {}), classes: ['la-dialog', ...(plain ? ['la-dialog-plain'] : []), ...list], window: { resizable: !!resizable }, position });
        this.data = data;
        this._focus = focus;
    }

    get title()
    {
        return this.data.title || 'Dialog';
    }

    async _preFirstRender(context, options)
    {
        await super._preFirstRender(context, options);
        await _loadStyle();
    }

    async _renderFrame(options)
    {
        const frame = await super._renderFrame(options);
        frame.setAttribute('role', 'dialog');
        frame.setAttribute('aria-modal', 'true');
        addResizeIcon(frame);
        return frame;
    }

    async _renderHTML()
    {
        const buttons = Object.keys(this.data.buttons).reduce((obj, key) =>
        {
            const button = this.data.buttons[key];
            button.cssClass = (this.data.default === key ? [key, 'default', 'bright'] : [key]).join(' ');
            if (button.condition !== false)
                obj[key] = button;
            return obj;
        }, {});

        return foundry.applications.handlebars.renderTemplate('templates/hud/dialog.html', { content: this.data.content, buttons });
    }

    _replaceHTML(result, content)
    {
        content.innerHTML = result;
    }

    async _onRender()
    {
        const content = this.element.querySelector('.window-content');

        for (const script of content.querySelectorAll('script'))
        {
            const live = document.createElement('script');
            live.textContent = script.textContent;
            script.replaceWith(live);
        }

        const html = /** @type {JQuery} */ ($(content.children));
        html.find('.dialog-button').on('click', event => this.#onClickButton(event));
        html.find('form').each((_i, el) =>
        {
            el.onsubmit = evt => evt.preventDefault();
        });

        if (!this.#onKeyDown)
        {
            this.#onKeyDown = this._onKeyDown.bind(this);
            document.addEventListener('keydown', this.#onKeyDown);
        }

        if (this.data.render instanceof Function)
            this.data.render(html);
        if (this._focus)
            html.find('.default').trigger('focus');
        html.find('[autofocus]')[0]?.focus();
    }

    #onClickButton(event)
    {
        const button = this.data.buttons[event.currentTarget.dataset.button];
        this.submit(button, event);
    }

    _onKeyDown(event)
    {
        if (event.key === 'Tab')
        {
            if (this.element.contains(document.activeElement))
                return;
            event.preventDefault();
            event.stopPropagation();
            const dialogButtons = /** @type {HTMLElement[]} */ (Array.from(document.querySelectorAll('.dialog-button')));
            const targetButton = event.shiftKey ? dialogButtons.pop() : dialogButtons.shift();
            targetButton.focus();
        }

        if (event.key === 'Escape')
        {
            event.preventDefault();
            event.stopPropagation();
            return this.close();
        }

        if (event.key === 'Enter')
        {
            if (!this.element.contains(document.activeElement) || (document.activeElement instanceof HTMLTextAreaElement))
                return;
            event.preventDefault();
            event.stopPropagation();
            const button = /** @type {HTMLElement} */ (document.activeElement).dataset.button || this.data.default;
            return this.submit(this.data.buttons[button]);
        }
    }

    async submit(button, event)
    {
        const target = $(this.element);

        try
        {
            if (button.callback)
                button.callback.call(this, target, event);
            this.close();
        }
        catch (err)
        {
            ui.notifications.error(err.message);
            throw new Error(err);
        }
    }

    async close(options = {})
    {
        if (this.data.close)
            this.data.close($(this.element));

        if (this.#onKeyDown)
        {
            document.removeEventListener('keydown', this.#onKeyDown);
            this.#onKeyDown = undefined;
        }

        return super.close(options);
    }

    /**
     * @param {{ title?: string, content?: string, yes?: (html: JQuery) => any, no?: (html: JQuery) => any, render?: (html: JQuery) => void, defaultYes?: boolean, rejectClose?: boolean, options?: LADialogOptions }} [config]
     * @returns {Promise<any>}
     */
    static async confirm({ title, content, yes, no, render, defaultYes = true, rejectClose = false, options = {} } = {})
    {
        return this.wait({
            title,
            content,
            render,
            focus: true,
            default: defaultYes ? 'yes' : 'no',
            close: () =>
            {
                if (rejectClose)
                    return;
                return null;
            },
            buttons: {
                yes: {
                    icon: '<i class="fa-solid fa-check"></i>',
                    label: game.i18n.localize('Yes'),
                    callback: html => (yes ? yes(html) : true),
                },
                no: {
                    icon: '<i class="fa-solid fa-xmark"></i>',
                    label: game.i18n.localize('No'),
                    callback: html => (no ? no(html) : false),
                },
            },
        }, options);
    }

    /**
     * @param {{ title?: string, content?: string, label?: string, callback?: (html: JQuery, event?: Event) => any, render?: (html: JQuery) => void, rejectClose?: boolean, options?: LADialogOptions }} [config]
     * @returns {Promise<any>}
     */
    static async prompt({ title, content, label, callback, render, rejectClose = true, options = {} } = {})
    {
        return this.wait({
            title,
            content,
            render,
            default: 'ok',
            close: () =>
            {
                if (rejectClose)
                    return;
                return null;
            },
            buttons: {
                ok: { icon: '<i class="fa-solid fa-check"></i>', label, callback },
            },
        }, options);
    }

    /**
     * @param {LADialogData} [data]
     * @param {LADialogOptions} [options]
     * @param {object} [renderOptions]
     * @returns {Promise<any>}
     */
    static async wait(data = {}, options = {}, renderOptions = {})
    {
        return new Promise((resolve, reject) =>
        {
            const buttons = foundry.utils.deepClone(data.buttons);

            for (const [id, button] of Object.entries(buttons))
            {
                const cb = button.callback;

                button.callback = function (html, event)
                {
                    const result = cb instanceof Function ? cb.call(this, html, event) : undefined;
                    resolve(result === undefined ? id : result);
                };
            }

            const originalClose = data.close;

            const close = () =>
            {
                const result = originalClose instanceof Function ? originalClose() : undefined;
                if (result !== undefined)
                    resolve(result);
                else
                    reject(new Error('The Dialog was closed without a choice being made.'));
            };

            const dialog = new this({ ...data, buttons, close }, options);
            dialog.render(true, renderOptions);
        });
    }
}
