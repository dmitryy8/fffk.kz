/* Общие утилиты админки: DOM, запросы, уведомления, диалоги, иконки. */
(function () {
    'use strict';
    const FF = (window.FF = {});
    const meta = document.querySelector('meta[name="admin-token"]');
    FF.TOKEN = meta ? meta.content : '';

    /* ---------- Построение DOM ---------- */
    /* h('div.card#id', { onclick, style: {…}, dataset: {…} }, 'текст', [дети]) */
    FF.h = function h(tag, attrs) {
        const m = /^([a-z0-9]+)?((?:[.#][\w-]+)*)$/i.exec(tag);
        const el = document.createElement((m && m[1]) || 'div');
        if (m && m[2]) {
            m[2].replace(/([.#])([\w-]+)/g, (all, t, n) => { if (t === '.') el.classList.add(n); else el.id = n; });
        }
        let start = 1;
        if (attrs && typeof attrs === 'object' && !(attrs instanceof Node) && !Array.isArray(attrs)) {
            start = 2;
            for (const k of Object.keys(attrs)) {
                const v = attrs[k];
                if (v === null || v === undefined || v === false) continue;
                if (k === 'class') v.split(/\s+/).filter(Boolean).forEach((c) => el.classList.add(c));
                else if (k === 'style') { if (typeof v === 'string') el.style.cssText = v; else Object.assign(el.style, v); }
                else if (k === 'dataset') Object.assign(el.dataset, v);
                else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
                else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected' || k === 'multiple' || k === 'draggable') el[k] = v;
                else if (v === true) el.setAttribute(k, '');
                else el.setAttribute(k, v);
            }
        }
        const add = (c) => {
            if (c === null || c === undefined || c === false) return;
            if (Array.isArray(c)) c.forEach(add);
            else if (c instanceof Node) el.appendChild(c);
            else el.appendChild(document.createTextNode(String(c)));
        };
        for (let i = start; i < arguments.length; i++) add(arguments[i]);
        return el;
    };
    const h = FF.h;

    FF.clear = function (el) { while (el.firstChild) el.removeChild(el.firstChild); return el; };

    /* ---------- Иконки (линейные, 24×24) ---------- */
    const ICONS = {
        plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
        trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
        up: '<line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/>',
        down: '<line x1="12" y1="5" x2="12" y2="19"/><polyline points="19 12 12 19 5 12"/>',
        copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
        image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
        video: '<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/>',
        file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
        text: '<polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/>',
        heading: '<path d="M6 4v16"/><path d="M18 4v16"/><path d="M6 12h12"/>',
        link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
        eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
        check: '<polyline points="20 6 9 17 4 12"/>',
        x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
        left: '<polyline points="15 18 9 12 15 6"/>',
        right: '<polyline points="9 18 15 12 9 6"/>',
        upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
        grid: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>',
        table: '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="9" y1="3" x2="9" y2="21"/>',
        divider: '<line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="6" x2="8" y2="6"/><line x1="4" y1="18" x2="8" y2="18"/>',
        code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
        quote: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
        callout: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
        button: '<rect x="3" y="8" width="18" height="8" rx="4"/>',
        split: '<path d="M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7m0-18H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h7m0-18v18"/>',
        home: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
        trophy: '<path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3"/><path d="M7 5H4v2a3 3 0 0 0 3 3"/>',
        news: '<path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8"/><path d="M15 18h-5"/><path d="M10 6h8v4h-8V6z"/>',
        camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
        send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
        ul: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
        ol: '<line x1="10" y1="6" x2="21" y2="6"/><line x1="10" y1="12" x2="21" y2="12"/><line x1="10" y1="18" x2="21" y2="18"/><path d="M4 6h1v4"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
        alignL: '<line x1="17" y1="10" x2="3" y2="10"/><line x1="21" y1="6" x2="3" y2="6"/><line x1="21" y1="14" x2="3" y2="14"/><line x1="17" y1="18" x2="3" y2="18"/>',
        alignC: '<line x1="18" y1="10" x2="6" y2="10"/><line x1="21" y1="6" x2="3" y2="6"/><line x1="21" y1="14" x2="3" y2="14"/><line x1="18" y1="18" x2="6" y2="18"/>',
        alignR: '<line x1="21" y1="10" x2="7" y2="10"/><line x1="21" y1="6" x2="3" y2="6"/><line x1="21" y1="14" x2="3" y2="14"/><line x1="21" y1="18" x2="7" y2="18"/>',
        alignJ: '<line x1="21" y1="10" x2="3" y2="10"/><line x1="21" y1="6" x2="3" y2="6"/><line x1="21" y1="14" x2="3" y2="14"/><line x1="21" y1="18" x2="3" y2="18"/>',
        undo: '<polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>',
        redo: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.13-9.36L23 10"/>',
        smile: '<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/>',
        clearfmt: '<path d="M4 7V4h16v3"/><path d="M5 20h6"/><path d="M13 4L8 20"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="21" y1="15" x2="15" y2="21"/>',
        cloud: '<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/>',
        ext: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
        edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>',
        drag: '<circle cx="9" cy="6" r="1.4"/><circle cx="15" cy="6" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="18" r="1.4"/><circle cx="15" cy="18" r="1.4"/>',
        globe: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
        warn: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
        crop: '<path d="M6.13 1L6 16a2 2 0 0 0 2 2h15"/><path d="M1 6.13L16 6a2 2 0 0 1 2 2v15"/>',
    };

    FF.icon = function icon(name, size) {
        const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        s.setAttribute('viewBox', '0 0 24 24');
        s.setAttribute('width', size || 18);
        s.setAttribute('height', size || 18);
        s.setAttribute('fill', name === 'drag' ? 'currentColor' : 'none');
        s.setAttribute('stroke', 'currentColor');
        s.setAttribute('stroke-width', '2');
        s.setAttribute('stroke-linecap', 'round');
        s.setAttribute('stroke-linejoin', 'round');
        s.setAttribute('aria-hidden', 'true');
        s.innerHTML = ICONS[name] || '';
        return s;
    };

    /* ---------- Запросы ---------- */
    FF.api = async function api(method, url, body) {
        const opts = { method, headers: { 'x-admin-token': FF.TOKEN } };
        if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
        let res;
        try { res = await fetch(url, opts); } catch (e) {
            throw Object.assign(new Error('Нет связи с админкой. Не закрыта ли чёрная консоль с сервером?'), { network: true });
        }
        let data = null;
        try { data = await res.json(); } catch (e) { /* пустой ответ */ }
        if (!res.ok) throw Object.assign(new Error((data && data.error) || `Ошибка ${res.status}`), { status: res.status, data });
        return data;
    };

    /* Загрузка с прогрессом: тело — Blob/File, onProgress(0..1) */
    FF.upload = function upload(url, blob, onProgress) {
        return new Promise((resolve, reject) => {
            const x = new XMLHttpRequest();
            x.open('POST', url);
            x.setRequestHeader('x-admin-token', FF.TOKEN);
            if (onProgress) x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
            x.onload = () => {
                let d = null; try { d = JSON.parse(x.responseText); } catch (e) { /* не json */ }
                if (x.status >= 200 && x.status < 300) resolve(d);
                else reject(new Error((d && d.error) || `Ошибка загрузки ${x.status}`));
            };
            x.onerror = () => reject(new Error('Нет связи с админкой'));
            x.send(blob);
        });
    };

    /* ---------- Мелочи ---------- */
    FF.uid = (p) => (p || 'b') + Math.random().toString(36).slice(2, 8);
    FF.esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    FF.plain = (html) => {
        const d = document.createElement('div');
        d.innerHTML = String(html || '');
        return (d.textContent || '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
    };
    FF.debounce = (fn, ms) => { let t; const f = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; f.flush = () => { clearTimeout(t); fn(); }; f.cancel = () => clearTimeout(t); return f; };
    FF.fmtBytes = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' МБ' : Math.max(1, Math.round(n / 1024)) + ' КБ');
    FF.tri = () => ({ ru: '', kz: '', en: '' });
    FF.LANGS = [['ru', 'RU', 'Русский'], ['kz', 'ҚАЗ', 'Қазақша'], ['en', 'ENG', 'English']];
    FF.fmtDate = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ''); return m ? `${m[3]}.${m[2]}.${m[1]}` : ''; };
    FF.rand4 = () => Math.random().toString(36).slice(2, 6).padEnd(4, '0');

    const TR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', ә: 'a', ғ: 'g', қ: 'k', ң: 'n', ө: 'o', ұ: 'u', ү: 'u', һ: 'h', і: 'i' };
    FF.slugify = (s) => {
        let o = '';
        for (const ch of String(s || '').toLowerCase()) o += TR[ch] !== undefined ? TR[ch] : /[a-z0-9]/.test(ch) ? ch : '-';
        return o.replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 60).replace(/-$/, '');
    };

    /* ---------- Уведомления ---------- */
    FF.toast = function toast(msg, opts) {
        opts = opts || {};
        const box = document.getElementById('toasts');
        const el = h('div.toast' + (opts.type ? '.' + opts.type : ''), h('span.toast-msg', msg));
        if (opts.action) {
            el.appendChild(h('button.toast-act', { type: 'button', onclick: () => { opts.action.fn(); el.remove(); } }, opts.action.label));
        }
        box.appendChild(el);
        requestAnimationFrame(() => el.classList.add('in'));
        const ms = opts.ms || (opts.type === 'error' ? 7000 : 3200);
        setTimeout(() => { el.classList.remove('in'); setTimeout(() => el.remove(), 250); }, ms);
        return el;
    };

    /* ---------- Диалоги ---------- */
    FF.modal = function modal(opts) {
        const back = h('div.modal-back');
        const box = h('div.modal' + (opts.wide ? '.wide' : ''), { role: 'dialog', 'aria-modal': 'true' });
        const close = (val) => { back.remove(); document.removeEventListener('keydown', onKey); if (opts.onClose) opts.onClose(val); };
        const onKey = (e) => { if (e.key === 'Escape' && opts.dismissible !== false) close(null); };
        if (opts.title) box.appendChild(h('div.modal-head', h('h3', opts.title), opts.dismissible === false ? null : h('button.icon-btn', { type: 'button', 'aria-label': 'Закрыть', onclick: () => close(null) }, FF.icon('x'))));
        const body = h('div.modal-body');
        box.appendChild(body);
        const foot = h('div.modal-foot');
        box.appendChild(foot);
        back.appendChild(box);
        if (opts.dismissible !== false) back.addEventListener('mousedown', (e) => { if (e.target === back) close(null); });
        document.body.appendChild(back);
        document.addEventListener('keydown', onKey);
        return { el: box, body, foot, close };
    };

    FF.confirm = function confirm(opts) {
        return new Promise((resolve) => {
            let done = false;
            const m = FF.modal({ title: opts.title || 'Подтвердите', onClose: (v) => { if (!done) resolve(false); done = true; void v; } });
            m.body.appendChild(h('p.modal-text', opts.text || ''));
            m.foot.appendChild(h('button.btn', { type: 'button', onclick: () => { done = true; m.close(); resolve(false); } }, opts.cancel || 'Отмена'));
            m.foot.appendChild(h('button.btn.' + (opts.danger ? 'danger' : 'primary'), { type: 'button', onclick: () => { done = true; m.close(); resolve(true); } }, opts.ok || 'Да'));
        });
    };

    /* ---------- Небольшие компоненты форм ---------- */
    FF.field = function field(label, control, hint) {
        return h('label.field', h('span.field-label', label), control, hint ? h('span.field-hint', hint) : null);
    };

    FF.segmented = function segmented(options, value, onChange) {
        const wrap = h('div.seg', { role: 'group' });
        const paint = (v) => wrap.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === String(v)));
        options.forEach(([v, label, title]) => {
            wrap.appendChild(h('button', { type: 'button', dataset: { v: String(v) }, title: title || '', onclick: () => { paint(v); onChange(v); } }, label));
        });
        paint(value);
        return wrap;
    };

    FF.copyText = async (t) => { try { await navigator.clipboard.writeText(t); return true; } catch (e) { return false; } };
})();
