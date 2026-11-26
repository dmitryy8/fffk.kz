/* Редактор текста: полноценная панель форматирования и вставка с сохранением оформления.
   Один общий тулбар работает с тем редактором, где сейчас курсор. */
(function () {
    'use strict';
    const h = FF.h;
    const RT = (FF.RichText = {});

    const editors = new Set();
    let active = null;                 // редактор, с которым работает тулбар
    let saved = null;                  // последнее выделение внутри редактора
    let plainNext = false;             // Ctrl+Shift+V — вставить как простой текст
    let toolbarEl = null;
    let ui = {};
    let openPop = null;

    const SIZES = [12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 56, 64];
    const TEXT_COLORS = [['#0b2340', 'Тёмный (обычный)'], ['#0b63b7', 'Синий сайта'], ['#4facfe', 'Голубой'], ['#d9363e', 'Красный'], ['#f08a24', 'Оранжевый'],
        ['#d4af37', 'Золотой'], ['#1f8a4c', 'Зелёный'], ['#7b3fe4', 'Фиолетовый'], ['#666666', 'Серый'], ['#ffffff', 'Белый']];
    const BG_COLORS = [['#ffffff', 'Без выделения'], ['#fff3a3', 'Жёлтый'], ['#cfe6ff', 'Голубой'], ['#cdeedb', 'Зелёный'], ['#ffd6e0', 'Розовый'], ['#ffe1c2', 'Оранжевый'], ['#e6dcff', 'Сиреневый'], ['#e5e7eb', 'Серый']];
    const EMOJI = {
        'Спорт': ['🏆', '🥇', '🥈', '🥉', '🏅', '🎖️', '💪', '🔥', '⚡', '🏋️', '🏃', '🚴', '🏊', '🤸', '🧗', '⏱️', '🎯', '🏁', '🚩', '🥊', '⚽', '🏀', '🎽', '🧘', '🤼', '🏟️', '🥳', '🎉'],
        'Лица': ['😀', '😁', '😂', '🤣', '😊', '😍', '🥰', '😎', '🤩', '😅', '😉', '🙂', '😇', '🤔', '😮', '😢', '😭', '😡', '🙏', '👏', '🙌', '👍', '👎', '🤝', '💯', '✌️', '🤞', '👌'],
        'Символы': ['✅', '❌', '⭐', '✨', '📌', '📍', '📅', '🗓️', '📢', '📣', '🔔', '❗', '❓', '➡️', '⬇️', '➕', '💥', '🎊', '❤️', '💙', '💛', '🤍', '📷', '🎥', '🎬', '📎', '📄', '🔗'],
        'Флаги': ['🇰🇿', '🇷🇺', '🇬🇧', '🇺🇸', '🇩🇪', '🇫🇷', '🇮🇹', '🇪🇸', '🇹🇷', '🇨🇳', '🇯🇵', '🇰🇷', '🇮🇷', '🇯🇴', '🇦🇪', '🇸🇦', '🇺🇿', '🇰🇬', '🇹🇯', '🇦🇿', '🇬🇪', '🇦🇲', '🇧🇾', '🇺🇦', '🇵🇱', '🇫🇮', '🇦🇺', '🇨🇦', '🇧🇷', '🇮🇳', '🇦🇼'],
    };

    try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (e) { /* не критично */ }

    /* ---------- Выделение ---------- */
    function editorOf(node) {
        while (node && node !== document.body) {
            if (node.nodeType === 1 && node.classList.contains('rt')) return node;
            node = node.parentNode;
        }
        return null;
    }

    document.addEventListener('selectionchange', () => {
        const sel = window.getSelection();
        if (!sel.rangeCount) return;
        const ed = editorOf(sel.anchorNode);
        if (ed && editors.has(ed)) {
            active = ed;
            saved = { ed, range: sel.getRangeAt(0).cloneRange() };
            refreshState();
        }
    });

    function restore() {
        if (!active || !active.isConnected) { active = null; return false; }
        active.focus({ preventScroll: true });
        if (saved && saved.ed === active) {
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(saved.range);
        }
        return true;
    }

    document.addEventListener('mousedown', (e) => {
        if (openPop && !openPop.el.contains(e.target) && !openPop.btn.contains(e.target)) closePop();
        if (!e.target.closest('.rt') && !e.target.closest('.rt-toolbar') && !e.target.closest('.rt-pop')) {
            active = null;
            refreshState();
        }
    }, true);

    /* ---------- Команды ---------- */
    /* execCommand('fontSize') вставляет устаревшие <font size=1..7>; заменяем их на <span style="font-size:…px">.
       Когда размер выбран на панели, size=7 — это «наш» размер (pendingPx), а не настоящие 48 px. */
    let pendingPx = null;

    function fixFonts(ed) {
        ed.querySelectorAll('font').forEach((f) => {
            const s = document.createElement('span');
            const size = f.getAttribute('size');
            let px = { 1: 10, 2: 13, 3: 16, 4: 18, 5: 24, 6: 32, 7: 48 }[size];
            if (pendingPx !== null && size === '7') { px = pendingPx; s.setAttribute('data-new-size', '1'); }
            if (px && px !== 16) s.style.fontSize = px + 'px';
            if (f.getAttribute('color')) s.style.color = f.getAttribute('color');
            while (f.firstChild) s.appendChild(f.firstChild);
            f.replaceWith(s);
        });
    }

    function changed(ed) {
        fixFonts(ed);
        ed.dispatchEvent(new Event('input', { bubbles: true }));
        refreshState();
    }

    function run(fn) {
        if (!restore()) { FF.toast('Сначала поставьте курсор в текст', { type: 'info' }); return; }
        const ed = active;
        fn(ed);
        changed(ed);
    }

    function cmd(name, val, css) {
        document.execCommand('styleWithCSS', false, !!css);
        return document.execCommand(name, false, val === undefined ? null : val);
    }

    function setFontSize(px) {
        run((ed) => {
            const sel = window.getSelection();
            if (sel.isCollapsed) { FF.toast('Выделите текст, у которого нужно изменить размер', { type: 'info' }); return; }
            pendingPx = px;
            try { cmd('fontSize', '7', false); } finally { pendingPx = null; }
            // внутри нового размера старые размеры не нужны
            ed.querySelectorAll('span[data-new-size]').forEach((s) => {
                s.removeAttribute('data-new-size');
                s.querySelectorAll('[style*="font-size"]').forEach((i) => { i.style.fontSize = ''; if (!i.getAttribute('style')) i.removeAttribute('style'); });
            });
        });
    }

    function setColor(kind, hex) {
        run(() => {
            if (kind === 'fore') cmd('foreColor', hex, true);
            else { cmd('hiliteColor', hex, true); }
        });
    }

    function setBlock(tag) {
        run(() => {
            if (tag === 'p') {
                cmd('formatBlock', '<p>');
                const n = window.getSelection().anchorNode;
                const node = n && (n.nodeType === 1 ? n : n.parentNode);
                if (node && node.closest && node.closest('blockquote')) cmd('outdent');
            } else cmd('formatBlock', '<' + tag + '>');
        });
    }

    function clearFormat() {
        run(() => {
            cmd('removeFormat');
            cmd('unlink');
            cmd('formatBlock', '<p>');
        });
    }

    /* ---------- Состояние тулбара ---------- */
    function refreshState() {
        if (!toolbarEl) return;
        const on = !!(active && active.isConnected);
        toolbarEl.classList.toggle('is-idle', !on);
        toolbarEl.querySelectorAll('button[data-cmd], select').forEach((b) => { b.disabled = !on; });
        if (!on) return;
        const q = (c) => { try { return document.queryCommandState(c); } catch (e) { return false; } };
        [['bold', 'bold'], ['italic', 'italic'], ['underline', 'underline'], ['strike', 'strikeThrough'], ['ul', 'insertUnorderedList'], ['ol', 'insertOrderedList'],
            ['alignL', 'justifyLeft'], ['alignC', 'justifyCenter'], ['alignR', 'justifyRight'], ['alignJ', 'justifyFull']].forEach(([k, c]) => {
            const b = ui[k]; if (b) b.classList.toggle('on', q(c));
        });
        let block = '';
        try { block = String(document.queryCommandValue('formatBlock') || '').toLowerCase().replace(/[<>]/g, ''); } catch (e) { /* нет значения */ }
        ui.block.value = ['h2', 'h3', 'blockquote'].includes(block) ? block : 'p';
        // размер: берём из вычисленного стиля узла под курсором
        const sel = window.getSelection();
        let n = sel.anchorNode;
        if (n && n.nodeType === 3) n = n.parentNode;
        if (n && n.nodeType === 1 && active.contains(n)) {
            const px = Math.round(parseFloat(getComputedStyle(n).fontSize));
            ui.size.value = SIZES.includes(px) ? String(px) : '';
            if (!SIZES.includes(px)) ui.size.options[0].textContent = px ? px + ' px' : 'Размер';
            else ui.size.options[0].textContent = 'Размер';
        }
    }

    /* ---------- Всплывающие панели ---------- */
    function closePop() { if (openPop) { openPop.el.remove(); openPop = null; } }

    function popover(btn, content, cls) {
        closePop();
        const el = h('div.rt-pop' + (cls ? '.' + cls : ''), content);
        el.addEventListener('mousedown', (e) => { if (!/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) e.preventDefault(); });
        const r = btn.getBoundingClientRect();
        document.body.appendChild(el);
        const w = el.offsetWidth;
        el.style.top = (r.bottom + 6 + window.scrollY) + 'px';
        el.style.left = Math.max(8, Math.min(r.left + window.scrollX, window.innerWidth - w - 12)) + 'px';
        openPop = { el, btn };
        return el;
    }

    function swatchPop(btn, colors, kind) {
        const grid = h('div.swatches');
        colors.forEach(([hex, title]) => {
            grid.appendChild(h('button.swatch', { type: 'button', title, style: { background: hex }, 'aria-label': title, onclick: () => { closePop(); setColor(kind, hex); } },
                hex === '#ffffff' ? h('i.swatch-none') : null));
        });
        const custom = h('input', { type: 'color', value: kind === 'fore' ? '#d9363e' : '#fff3a3', title: 'Свой цвет' });
        custom.addEventListener('change', () => { closePop(); setColor(kind, custom.value); });
        popover(btn, [h('div.pop-title', kind === 'fore' ? 'Цвет текста' : 'Выделение фоном'), grid, h('label.pop-row', h('span', 'Другой цвет'), custom)]);
    }

    function emojiPop(btn) {
        const tabs = h('div.emoji-tabs');
        const body = h('div.emoji-grid');
        const show = (name) => {
            tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.n === name));
            FF.clear(body);
            EMOJI[name].forEach((e) => body.appendChild(h('button', { type: 'button', onclick: () => run(() => cmd('insertText', e)) }, e)));
        };
        Object.keys(EMOJI).forEach((n) => tabs.appendChild(h('button', { type: 'button', dataset: { n }, onclick: () => show(n) }, n)));
        popover(btn, [tabs, body], 'emoji-pop');
        show('Спорт');
    }

    function linkPop(btn) {
        const sel = window.getSelection();
        let cur = '';
        const a = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentNode).closest('a');
        if (a) cur = a.getAttribute('href') || '';
        const input = h('input.pop-input', { type: 'url', placeholder: 'https://…', value: cur });
        const apply = () => {
            let v = input.value.trim();
            if (!v) return;
            if (!/^(https?:|mailto:|tel:|\/)/i.test(v)) v = 'https://' + v;
            closePop();
            run((ed) => {
                const s = window.getSelection();
                if (s.isCollapsed) cmd('insertHTML', `<a href="${FF.esc(v)}" target="_blank" rel="noopener">${FF.esc(v)}</a>`);
                else cmd('createLink', v);
                ed.querySelectorAll('a[href]').forEach((x) => { x.target = '_blank'; x.rel = 'noopener'; });
            });
        };
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
        popover(btn, [h('div.pop-title', 'Ссылка'), input,
            h('div.pop-actions',
                h('button.btn.small.primary', { type: 'button', onclick: apply }, 'Применить'),
                h('button.btn.small', { type: 'button', onclick: () => { closePop(); run(() => cmd('unlink')); } }, 'Убрать ссылку'))]);
        setTimeout(() => input.focus(), 0);
    }

    /* ---------- Панель ---------- */
    RT.toolbar = function toolbar() {
        if (toolbarEl) return toolbarEl;
        const btn = (key, icon, title, onclick, label) => {
            const b = h('button.tb', { type: 'button', title, 'aria-label': title, dataset: { cmd: key }, onclick },
                label ? h('span.tb-letter', label) : FF.icon(icon, 17));
            b.addEventListener('mousedown', (e) => e.preventDefault());
            ui[key] = b;
            return b;
        };
        const sep = () => h('span.tb-sep');

        ui.block = h('select.tb-select', { title: 'Стиль абзаца', 'aria-label': 'Стиль абзаца' },
            h('option', { value: 'p' }, 'Обычный текст'), h('option', { value: 'h2' }, 'Заголовок 1'),
            h('option', { value: 'h3' }, 'Заголовок 2'), h('option', { value: 'blockquote' }, 'Цитата'));
        ui.block.addEventListener('change', () => setBlock(ui.block.value));

        ui.size = h('select.tb-select.tb-size', { title: 'Размер текста (выделите текст)', 'aria-label': 'Размер текста' },
            h('option', { value: '' }, 'Размер'), SIZES.map((s) => h('option', { value: String(s) }, s + ' px' + (s === 16 ? ' · обычный' : ''))));
        ui.size.addEventListener('change', () => { if (ui.size.value) setFontSize(+ui.size.value); });

        const colorBtn = btn('color', 'type', 'Цвет текста', () => swatchPop(colorBtn, TEXT_COLORS, 'fore'), 'A');
        colorBtn.classList.add('tb-color');
        const hiBtn = btn('hilite', 'type', 'Выделение фоном', () => swatchPop(hiBtn, BG_COLORS, 'back'), 'A');
        hiBtn.classList.add('tb-hilite');

        toolbarEl = h('div.rt-toolbar.is-idle',
            h('div.tb-group', btn('undo', 'undo', 'Отменить (Ctrl+Z)', () => run(() => cmd('undo'))), btn('redo', 'redo', 'Вернуть (Ctrl+Y)', () => run(() => cmd('redo')))),
            sep(),
            h('div.tb-group', ui.block, ui.size),
            sep(),
            h('div.tb-group',
                btn('bold', 'x', 'Жирный (Ctrl+B)', () => run(() => cmd('bold')), 'Ж'),
                btn('italic', 'x', 'Курсив (Ctrl+I)', () => run(() => cmd('italic')), 'К'),
                btn('underline', 'x', 'Подчёркнутый (Ctrl+U)', () => run(() => cmd('underline')), 'Ч'),
                btn('strike', 'x', 'Зачёркнутый', () => run(() => cmd('strikeThrough')), 'З')),
            sep(),
            h('div.tb-group', colorBtn, hiBtn),
            sep(),
            h('div.tb-group',
                btn('alignL', 'alignL', 'По левому краю', () => run(() => cmd('justifyLeft', null, true))),
                btn('alignC', 'alignC', 'По центру', () => run(() => cmd('justifyCenter', null, true))),
                btn('alignR', 'alignR', 'По правому краю', () => run(() => cmd('justifyRight', null, true))),
                btn('alignJ', 'alignJ', 'По ширине', () => run(() => cmd('justifyFull', null, true)))),
            sep(),
            h('div.tb-group',
                btn('ul', 'ul', 'Маркированный список', () => run(() => cmd('insertUnorderedList'))),
                btn('ol', 'ol', 'Нумерованный список', () => run(() => cmd('insertOrderedList')))),
            sep(),
            h('div.tb-group',
                btn('link', 'link', 'Ссылка', () => { if (restore()) linkPop(ui.link); }),
                btn('emoji', 'smile', 'Смайлики', () => { if (restore()) emojiPop(ui.emoji); }),
                btn('clear', 'clearfmt', 'Убрать оформление', clearFormat)),
            h('span.tb-hint', 'Вставляйте текст из Word, Google Docs, Telegram и сайтов — оформление сохранится'));
        refreshState();
        return toolbarEl;
    };

    /* ---------- Вставка ---------- */
    function insertHTML(ed, html) {
        if (!html) return;
        document.execCommand('styleWithCSS', false, false);
        document.execCommand('insertHTML', false, html);
        changed(ed);
    }

    function handlePaste(e, ed, opts) {
        const cd = e.clipboardData;
        if (!cd) return;
        const files = Array.from(cd.files || []).filter((f) => /^image\//.test(f.type));
        const html = cd.getData('text/html');
        const text = cd.getData('text/plain');
        if (files.length && !html && opts.onImages) { e.preventDefault(); opts.onImages(files); return; }
        e.preventDefault();
        let out;
        if (plainNext) {
            out = FF.Sanitize.fromPlain(text, { messenger: false });
        } else if (html && html.trim()) {
            out = FF.Sanitize.clean(html, { mode: 'paste' });
            if (!FF.plain(out) && text) out = FF.Sanitize.fromPlain(text, { messenger: true });
        } else {
            out = FF.Sanitize.fromPlain(text, { messenger: FF.Sanitize.looksLikeMessenger(text) });
        }
        plainNext = false;
        if (FF.Sanitize.isInline(out)) out = out.replace(/^<p>|<\/p>$/g, '');
        insertHTML(ed, out);
    }

    /* ---------- Редактор ---------- */
    RT.create = function create(opts) {
        opts = opts || {};
        const ed = h('div.rt' + (opts.compact ? '.compact' : ''), {
            contenteditable: 'true', spellcheck: 'true', role: 'textbox', 'aria-multiline': 'true',
            'data-ph': opts.placeholder || 'Введите текст или вставьте его из другого источника…',
            style: opts.minHeight ? { minHeight: opts.minHeight + 'px' } : null,
        });
        ed.innerHTML = opts.html || '';
        editors.add(ed);

        const paintEmpty = () => ed.classList.toggle('is-empty', !FF.plain(ed.innerHTML) && !ed.querySelector('img,hr,table'));
        paintEmpty();

        ed.addEventListener('input', () => { fixFonts(ed); paintEmpty(); if (opts.onChange) opts.onChange(ed.innerHTML); });
        ed.addEventListener('paste', (e) => handlePaste(e, ed, opts));
        ed.addEventListener('rt-normalize', () => normalize(ed, opts));
        ed.addEventListener('keydown', (e) => { plainNext = (e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'V' || e.key === 'v'); });
        ed.addEventListener('focus', () => { active = ed; refreshState(); });
        ed.addEventListener('blur', (e) => {
            const to = e.relatedTarget;
            if (to && to.closest && (to.closest('.rt-toolbar') || to.closest('.rt-pop'))) return;
            if (openPop) return;
            normalize(ed, opts);
        });
        ed.addEventListener('drop', (e) => {
            const dt = e.dataTransfer;
            if (!dt) return;
            const files = Array.from(dt.files || []).filter((f) => /^image\//.test(f.type));
            if (files.length && opts.onImages) { e.preventDefault(); opts.onImages(files); return; }
            const html = dt.getData('text/html'), text = dt.getData('text/plain');
            if (html || text) {
                e.preventDefault();
                const out = html ? FF.Sanitize.clean(html, { mode: 'paste' }) : FF.Sanitize.fromPlain(text, {});
                insertHTML(ed, FF.Sanitize.isInline(out) ? out.replace(/^<p>|<\/p>$/g, '') : out);
            }
        });

        return {
            el: ed,
            getHTML() { return ed.innerHTML; },
            normalize() { return normalize(ed, opts); },
            focus() { ed.focus(); },
        };
    };

    function normalize(ed, opts) {
        if (!ed.isConnected) return ed.innerHTML;
        const clean = FF.Sanitize.clean(ed.innerHTML, { mode: 'editor', wrap: true });
        if (clean !== ed.innerHTML) {
            ed.innerHTML = clean;
            ed.classList.toggle('is-empty', !FF.plain(clean) && !ed.querySelector('img,hr,table'));
        }
        if (opts && opts.onChange) opts.onChange(clean);
        return clean;
    }

    /* Привести в порядок все открытые редакторы (перед сохранением и предпросмотром) */
    RT.flushAll = function flushAll() {
        editors.forEach((ed) => { if (!ed.isConnected) editors.delete(ed); });
        editors.forEach((ed) => { ed.dispatchEvent(new Event('rt-normalize')); });
    };

    RT.release = function release(ed) { editors.delete(ed); if (active === ed) active = null; };
    RT.refresh = refreshState;
})();
