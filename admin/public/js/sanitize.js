/* Чистка HTML при вставке из Word, Google Docs, сайтов, Telegram и т.п.
   Сохраняем смысловое оформление: жирный, курсив, подчёркнутое, заголовки, списки, ссылки,
   цвета, выделение фоном, нестандартные размеры шрифта, выравнивание, смайлики.
   Выбрасываем: шрифты, отступы, служебные теги, скрипты, классы, чужие стили.

   Приём: оформление считается для каждого куска текста отдельно (flatten),
   затем соседние куски с одинаковым оформлением склеиваются. Это даёт чистую
   разметку независимо от того, как глубоко были вложены теги в источнике. */
(function () {
    'use strict';
    const S = (FF.Sanitize = {});

    const SKIP = new Set(['SCRIPT', 'STYLE', 'HEAD', 'TITLE', 'META', 'LINK', 'NOSCRIPT', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'CANVAS',
        'FORM', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA', 'TEMPLATE', 'AUDIO', 'VIDEO', 'MAP', 'AREA', 'PICTURE', 'BASE', 'CAPTION']);
    /* блочные контейнеры, которые превращаем в абзац (или раскрываем, если внутри есть блоки) */
    const CONTAINERS = new Set(['DIV', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'ASIDE', 'NAV', 'FIGURE', 'FIGCAPTION',
        'DD', 'DT', 'DL', 'ADDRESS', 'DETAILS', 'SUMMARY', 'CENTER', 'FIELDSET', 'LEGEND', 'PRE', 'BODY', 'HTML']);
    const BLOCKISH = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'UL', 'OL', 'LI', 'TABLE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
        'BLOCKQUOTE', 'PRE', 'HR', 'HEADER', 'FOOTER', 'MAIN', 'ASIDE', 'NAV', 'FIGURE', 'DL', 'DD', 'DT', 'CENTER', 'FIELDSET']);
    const TABLE_TAGS = new Set(['TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR']);
    const MERGEABLE = new Set(['A', 'STRONG', 'EM', 'U', 'S', 'SUB', 'SUP', 'SPAN']);
    const KEEP_EMPTY = new Set(['BR', 'HR', 'TD', 'TH', 'TR', 'TABLE', 'THEAD', 'TBODY', 'TFOOT']);
    const LINK_COLORS = new Set(['#0000ee', '#0000ff', '#551a8b', '#0645ad', '#1155cc']);
    const FONT_ATTR = { 1: 10, 2: 13, 3: 16, 4: 18, 5: 24, 6: 32, 7: 48 };
    const KEYWORD_PX = { 'xx-small': 9, 'x-small': 10, small: 13, medium: 16, large: 18, 'x-large': 24, 'xx-large': 32, 'xxx-large': 48 };

    /* ---------- Цвета ---------- */
    const cx = document.createElement('canvas').getContext('2d');

    function toHex(str) {
        if (!str) return null;
        str = String(str).trim();
        if (!str || /^(inherit|initial|unset|currentcolor|transparent|windowtext|window|none|auto)$/i.test(str)) return null;
        cx.fillStyle = '#123456'; cx.fillStyle = str; const a = cx.fillStyle;
        cx.fillStyle = '#654321'; cx.fillStyle = str; const b = cx.fillStyle;
        if (a !== b) return null;                               // браузер не понял значение
        if (a[0] === '#') return a.toLowerCase();
        const m = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(a);
        if (!m || parseFloat(m[4]) < 0.5) return null;          // полупрозрачное — как нет цвета
        const hex = (n) => (+n).toString(16).padStart(2, '0');
        return '#' + hex(m[1]) + hex(m[2]) + hex(m[3]);
    }

    function rgb(hex) { return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]; }

    /* чёрный/почти чёрный/белый — это «цвет по умолчанию», сохранять его не нужно */
    function neutralText(hex) {
        const [r, g, b] = rgb(hex);
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const sat = Math.max(r, g, b) - Math.min(r, g, b);
        return sat < 30 && (lum < 70 || lum > 235);
    }

    function neutralBg(hex) {
        const [r, g, b] = rgb(hex);
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const sat = Math.max(r, g, b) - Math.min(r, g, b);
        return sat < 20 && lum > 232;
    }

    /* ---------- Размеры шрифта ---------- */
    function sizePx(value, parentPx) {
        if (!value) return null;
        value = String(value).trim().toLowerCase();
        if (KEYWORD_PX[value]) return KEYWORD_PX[value];
        const m = /^([\d.]+)\s*(px|pt|em|rem|%)?$/.exec(value);
        if (!m) return null;
        const n = parseFloat(m[1]);
        const unit = m[2] || 'px';
        let px = null;
        if (unit === 'px') px = n;
        else if (unit === 'pt') px = n * 4 / 3;
        else if (unit === 'em') px = n * (parentPx || 16);
        else if (unit === 'rem') px = n * 16;
        else if (unit === '%') px = n / 100 * (parentPx || 16);
        return px && px >= 5 && px <= 400 ? px : null;
    }

    /* Базовый размер вставленного фрагмента — самый частый (по длине текста).
       Текст без явного размера считается набранным «размером документа по умолчанию»:
       у Word и Google Docs это 11 pt, у обычных сайтов 16 px. */
    function detectBase(root, defaultPx) {
        const hist = {};
        (function rec(node, parentPx, inHeading) {
            if (node.nodeType === 3) {
                const len = node.nodeValue.replace(/\s+/g, '').length;
                if (len && !inHeading) { const k = Math.round((parentPx || defaultPx) * 10) / 10; hist[k] = (hist[k] || 0) + len; }
                return;
            }
            if (node.nodeType !== 1 || SKIP.has(node.tagName)) return;
            let px = parentPx;
            const own = sizePx(node.style && node.style.fontSize, parentPx || defaultPx);
            if (own) px = own;
            const head = inHeading || /^H[1-6]$/.test(node.tagName);
            for (const c of node.childNodes) rec(c, px, head);
        })(root, null, false);
        let best = defaultPx, bestLen = 0;
        for (const k of Object.keys(hist)) if (hist[k] > bestLen) { best = +k; bestLen = hist[k]; }
        return best;
    }

    /* ---------- Списки Word (mso-list) ---------- */
    function convertMsoLists(root) {
        const paras = Array.from(root.querySelectorAll('p')).filter((p) => /mso-list\s*:\s*(?!none)/i.test(p.getAttribute('style') || ''));
        let prev = null, list = null;
        for (const p of paras) {
            const marker = p.querySelector('span[style*="mso-list"]');
            const mtext = marker ? marker.textContent.trim() : '';
            const ordered = /^\(?[0-9a-zA-Zа-яА-Я]{1,3}[.)]$/.test(mtext) && !/^[·•o§-]$/.test(mtext);
            if (marker) marker.remove();
            const li = root.ownerDocument.createElement('li');
            while (p.firstChild) li.appendChild(p.firstChild);
            const adjacent = prev && prev.nextElementSibling === p;
            if (!list || !adjacent || list.tagName !== (ordered ? 'OL' : 'UL')) {
                list = root.ownerDocument.createElement(ordered ? 'ol' : 'ul');
                p.parentNode.insertBefore(list, p);
            }
            list.appendChild(li);
            const next = p.nextSibling;
            prev = list;
            p.remove();
            void next;
        }
    }

    /* ---------- Обход ---------- */
    function hasBlockChild(el) {
        for (const c of el.children) if (BLOCKISH.has(c.tagName)) return true;
        return false;
    }

    function alignOf(el) {
        const a = ((el.style && el.style.textAlign) || el.getAttribute('align') || '').toLowerCase();
        return a === 'center' || a === 'right' || a === 'justify' ? a : '';
    }

    function el(tag) { return document.createElement(tag); }

    function inlineCtx(node, ctx, opts) {
        const st = node.style || {};
        const tag = node.tagName;
        const c = Object.assign({}, ctx);

        if (tag === 'B' || tag === 'STRONG') c.bold = true;
        if (tag === 'I' || tag === 'EM' || tag === 'CITE' || tag === 'DFN' || tag === 'VAR') c.italic = true;
        if (tag === 'U' || tag === 'INS') c.underline = true;
        if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') c.strike = true;
        if (tag === 'SUB') c.script = 'sub';
        if (tag === 'SUP') c.script = 'sup';
        if (tag === 'MARK') c.bg = '#fff3a3';

        const fw = (st.fontWeight || '').toLowerCase();
        if (fw) {
            if (fw === 'bold' || fw === 'bolder' || +fw >= 600) c.bold = true;
            else if (fw === 'normal' || fw === 'lighter' || (+fw && +fw <= 500)) c.bold = false;
        }
        const fst = (st.fontStyle || '').toLowerCase();
        if (fst === 'italic' || fst === 'oblique') c.italic = true; else if (fst === 'normal') c.italic = false;

        const td = ((st.textDecorationLine || st.textDecoration) || '').toLowerCase();
        if (tag !== 'A') {
            if (td.includes('underline')) c.underline = true;
            else if (td.includes('none')) c.underline = false;
        }
        if (td.includes('line-through')) c.strike = true;

        const va = (st.verticalAlign || '').toLowerCase();
        if (va === 'super') c.script = 'sup'; else if (va === 'sub') c.script = 'sub';

        let colorStr = st.color;
        if (tag === 'FONT' && node.getAttribute('color')) colorStr = node.getAttribute('color');
        if (colorStr && tag !== 'A') {                    // цвет ссылки задаёт сайт, не переносим браузерный синий
            const hex = toHex(colorStr);
            if (hex && LINK_COLORS.has(hex)) { /* стандартный цвет ссылки браузера */ }
            else if (hex && !neutralText(hex)) c.color = hex;
            else if (ctx.color) c.color = null;          // явный чёрный внутри цветного — сбрасываем цвет
        }
        const bgStr = st.backgroundColor || (st.background && toHex(st.background) ? st.background : '');
        if (bgStr) {
            const hex = toHex(bgStr);
            if (hex && !neutralBg(hex)) c.bg = hex;
            else if (ctx.bg) c.bg = null;
        }

        let px = sizePx(st.fontSize, ctx.px || (opts && opts.base) || 16);
        if (!px && tag === 'FONT' && FONT_ATTR[node.getAttribute('size')]) px = FONT_ATTR[node.getAttribute('size')];
        if (px) c.px = px;

        if (tag === 'A') {
            const href = (node.getAttribute('href') || '').trim();
            if (/^(https?:|mailto:|tel:)/i.test(href) || /^\/(?!\/)/.test(href)) c.href = href;
        }
        return c;
    }

    /* Целевой размер текста в px сайта: относительно базы вставленного фрагмента */
    function targetSize(c, opts) {
        if (!c.px || c.heading) return null;
        const t = opts.mode === 'editor' ? Math.round(c.px) : Math.round(16 * c.px / (opts.base || 16));
        const v = Math.max(10, Math.min(72, t));
        return v === 16 ? null : v;
    }

    function wrapText(text, c, opts) {
        let node = document.createTextNode(text);
        const wrap = (tag, attrs) => { const e = el(tag); if (attrs) Object.keys(attrs).forEach((k) => e.setAttribute(k, attrs[k])); e.appendChild(node); node = e; };
        const size = targetSize(c, opts);
        const style = [];
        if (c.color) style.push('color:' + c.color);
        if (c.bg) style.push('background-color:' + c.bg);
        if (size) style.push('font-size:' + size + 'px');
        if (style.length) wrap('span', { style: style.join(';') });
        if (c.script) wrap(c.script);
        if (c.strike) wrap('s');
        if (c.underline) wrap('u');
        if (c.italic) wrap('em');
        if (c.bold && !c.heading) wrap('strong');
        if (c.href) wrap('a', { href: c.href, target: '_blank', rel: 'noopener' });
        return node;
    }

    const EMOJI_RE = /\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]/u;

    function walk(node, out, ctx, opts) {
        if (node.nodeType === 3) {
            let s = ctx.pre ? node.nodeValue : node.nodeValue.replace(/[ \t\r\n\f]+/g, ' ');
            s = s.replace(/[​﻿]/g, '');
            if (!s) return;
            if (!/\S/.test(s) && !ctx.pre) {
                if (TABLE_TAGS.has(out.tagName) || out.tagName === 'UL' || out.tagName === 'OL') return;
                const last = out.lastChild;
                if (!last || (last.nodeType === 1 && BLOCKISH.has(last.tagName.toUpperCase()))) return;
            }
            if (ctx.pre) {
                s.split('\n').forEach((line, i) => {
                    if (i) out.appendChild(el('br'));
                    if (line) out.appendChild(wrapText(line, ctx, opts));
                });
            } else {
                out.appendChild(wrapText(s, ctx, opts));
            }
            return;
        }
        if (node.nodeType !== 1) return;
        const tag = node.tagName.toUpperCase();
        if (SKIP.has(tag)) return;

        if (tag === 'IMG') {
            const alt = node.getAttribute('alt') || '';
            if (alt && EMOJI_RE.test(alt) && alt.length <= 12) out.appendChild(wrapText(alt, ctx, opts));
            return;
        }
        if (tag === 'BR') { out.appendChild(el('br')); return; }
        if (tag === 'HR') { out.appendChild(el('hr')); return; }
        if (/^[A-Z]+:[A-Z]+$/.test(tag)) { Array.from(node.childNodes).forEach((c) => walk(c, out, ctx, opts)); return; }   // o:p и т.п.

        /* заголовки */
        if (/^H[1-6]$/.test(tag)) {
            const h = el(tag === 'H1' || tag === 'H2' ? 'h2' : 'h3');
            const a = alignOf(node); if (a) h.style.textAlign = a;
            const c = Object.assign(inlineCtx(node, ctx, opts), { heading: true });
            Array.from(node.childNodes).forEach((ch) => walk(ch, h, c, opts));
            out.appendChild(h);
            return;
        }

        if (tag === 'UL' || tag === 'OL') {
            const l = el(tag.toLowerCase());
            Array.from(node.childNodes).forEach((ch) => walk(ch, l, inlineCtx(node, ctx, opts), opts));
            out.appendChild(l);
            return;
        }
        if (tag === 'LI') {
            const li = el('li');
            const c = Object.assign(inlineCtx(node, ctx, opts), { inLi: true });
            Array.from(node.childNodes).forEach((ch) => walk(ch, li, c, opts));
            out.appendChild(li);
            return;
        }
        if (tag === 'BLOCKQUOTE') {
            const b = el('blockquote');
            Array.from(node.childNodes).forEach((ch) => walk(ch, b, inlineCtx(node, ctx, opts), opts));
            out.appendChild(b);
            return;
        }
        if (TABLE_TAGS.has(tag) || tag === 'TD' || tag === 'TH') {
            const t = el(tag.toLowerCase());
            if (tag === 'TD' || tag === 'TH') {
                ['colspan', 'rowspan'].forEach((k) => { const v = parseInt(node.getAttribute(k), 10); if (v > 1 && v < 50) t.setAttribute(k, v); });
                const a = alignOf(node); if (a) t.style.textAlign = a;
            }
            Array.from(node.childNodes).forEach((ch) => walk(ch, t, inlineCtx(node, ctx, opts), opts));
            out.appendChild(t);
            return;
        }
        if (tag === 'COLGROUP' || tag === 'COL') return;

        /* абзацы и контейнеры */
        if (tag === 'P' || CONTAINERS.has(tag)) {
            const c = inlineCtx(node, ctx, opts);
            if (tag === 'PRE') c.pre = true;
            const unwrap = ctx.inLi || tag === 'BODY' || tag === 'HTML' || (tag !== 'P' && hasBlockChild(node));
            if (unwrap) {
                const a = alignOf(node);
                const holder = a && tag !== 'BODY' ? el('div') : null;
                if (holder) {
                    Array.from(node.childNodes).forEach((ch) => walk(ch, holder, c, opts));
                    // выравнивание контейнера переносим на его абзацы
                    holder.querySelectorAll('p,h2,h3,li').forEach((p) => { if (!p.style.textAlign) p.style.textAlign = a; });
                    while (holder.firstChild) out.appendChild(holder.firstChild);
                } else {
                    Array.from(node.childNodes).forEach((ch) => walk(ch, out, c, opts));
                    if (ctx.inLi && tag === 'P' && node.nextElementSibling) out.appendChild(el('br'));
                }
                return;
            }
            const p = el('p');
            const a = alignOf(node); if (a) p.style.textAlign = a;
            Array.from(node.childNodes).forEach((ch) => walk(ch, p, c, opts));
            out.appendChild(p);
            return;
        }

        /* всё остальное — строчные элементы: только обновляем оформление */
        const c = inlineCtx(node, ctx, opts);
        Array.from(node.childNodes).forEach((ch) => walk(ch, out, c, opts));
    }

    /* ---------- Приведение результата в порядок ---------- */
    function sameOpenTag(a, b) {
        if (a.tagName !== b.tagName) return false;
        const at = a.attributes, bt = b.attributes;
        if (at.length !== bt.length) return false;
        for (const x of at) if (b.getAttribute(x.name) !== x.value) return false;
        return true;
    }

    function mergeSiblings(parent) {
        let child = parent.firstChild;
        while (child) {
            const next = child.nextSibling;
            if (child.nodeType === 1 && MERGEABLE.has(child.tagName) && next && next.nodeType === 1 && sameOpenTag(child, next)) {
                while (next.firstChild) child.appendChild(next.firstChild);
                next.remove();
                continue;                          // пробуем склеить с новым соседом
            }
            child = child.nextSibling;
        }
        for (const c of Array.from(parent.childNodes)) if (c.nodeType === 1) mergeSiblings(c);
    }

    function isBlank(node) {
        return !node.textContent.replace(/[\s ​]/g, '') && !node.querySelector('br,hr,table,img');
    }

    function tidy(root, opts) {
        // 1. пустые элементы
        let changed = true;
        while (changed) {
            changed = false;
            for (const e of Array.from(root.querySelectorAll('*'))) {
                if (!e.parentNode || KEEP_EMPTY.has(e.tagName)) continue;
                if (MERGEABLE.has(e.tagName)) {
                    // строчные куски убираем только если в них совсем пусто: одиночный пробел между словами нужен
                    if (!e.textContent && !e.querySelector('br')) { e.remove(); changed = true; }
                    continue;
                }
                if (e.tagName === 'P' && isBlank(e) && !(e.parentNode.tagName === 'TD' || e.parentNode.tagName === 'TH')) { e.remove(); changed = true; continue; }
                if (isBlank(e) && !e.querySelector('br')) { e.remove(); changed = true; }
            }
        }
        // 2. склеить одинаково оформленные куски
        mergeSiblings(root);
        // 3. пробелы на краях блоков, двойные пробелы
        root.querySelectorAll('p,h2,h3,li,td,th,blockquote').forEach((b) => {
            const first = b.firstChild, last = b.lastChild;
            const trimNode = (n, left) => {
                while (n && n.nodeType === 1 && n.firstChild && !['BR', 'HR'].includes(n.tagName)) n = left ? n.firstChild : n.lastChild;
                if (n && n.nodeType === 3) n.nodeValue = left ? n.nodeValue.replace(/^[ \t\r\n]+/, '') : n.nodeValue.replace(/[ \t\r\n]+$/, '');
            };
            trimNode(first, true);
            trimNode(last, false);
            // ведущие/замыкающие <br>
            while (b.firstChild && b.firstChild.tagName === 'BR') b.firstChild.remove();
            while (b.lastChild && b.lastChild.tagName === 'BR' && b.childNodes.length > 1) b.lastChild.remove();
        });
        // 4. пустые текстовые узлы
        const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const empties = [];
        while (tw.nextNode()) if (!tw.currentNode.nodeValue) empties.push(tw.currentNode);
        empties.forEach((n) => n.remove());
        // 5. span без оформления — раскрыть
        root.querySelectorAll('span').forEach((s) => {
            if (!s.getAttribute('style')) { while (s.firstChild) s.parentNode.insertBefore(s.firstChild, s); s.remove(); }
        });
        mergeSiblings(root);
        void opts;
    }

    /* Оборачивает «голые» строчные куски на верхнем уровне в абзацы */
    function wrapLoose(root) {
        const kids = Array.from(root.childNodes);
        let p = null;
        for (const k of kids) {
            const block = k.nodeType === 1 && BLOCKISH.has(k.tagName);
            if (block) { p = null; continue; }
            if (k.nodeType === 3 && !k.nodeValue.trim() && !p) { k.remove(); continue; }
            if (!p) { p = el('p'); root.insertBefore(p, k); }
            p.appendChild(k);
        }
        // <br><br> внутри абзаца — разделитель абзацев не делаем, оставляем как есть
    }

    /* ---------- Публичные функции ---------- */
    /* opts.mode: 'paste' (вставка из внешнего источника) | 'editor' (нормализация того, что наделал редактор)
       opts.wrap: оборачивать ли строчное содержимое в абзацы */
    S.clean = function clean(html, opts) {
        opts = Object.assign({ mode: 'paste', wrap: false }, opts || {});
        html = String(html || '');
        const sf = html.indexOf('<!--StartFragment-->');
        const ef = html.indexOf('<!--EndFragment-->');
        if (sf >= 0 && ef > sf) html = html.slice(sf + 20, ef);
        const doc = new DOMParser().parseFromString('<!doctype html><body>' + html, 'text/html');
        const body = doc.body;
        convertMsoLists(body);
        const office = /urn:schemas-microsoft-com|MsoNormal|mso-|docs-internal-guid/i.test(html);
        opts.base = opts.mode === 'editor' ? 16 : detectBase(body, office ? 44 / 3 : 16);
        const out = el('div');
        walk(body, out, { px: null }, opts);
        tidy(out, opts);
        if (opts.wrap) wrapLoose(out);
        tidy(out, opts);
        return out.innerHTML;
    };

    /* Текст из мессенджеров: *жирный*, _курсив_, ~зачёркнутый~, списки с «- », ссылки */
    const ESC = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    function inlineFormat(escaped, messenger) {
        let s = escaped;
        s = s.replace(/(^|[\s(])(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
        if (messenger) {
            const edge = '(?=$|[\\s.,!?:;)\\]])';
            s = s.replace(new RegExp('(^|[\\s(])\\*\\*([^*\\n]+?)\\*\\*' + edge, 'g'), '$1<strong>$2</strong>');
            s = s.replace(new RegExp('(^|[\\s(])\\*([^*\\s](?:[^*\\n]*?[^*\\s])?)\\*' + edge, 'g'), '$1<strong>$2</strong>');
            s = s.replace(new RegExp('(^|[\\s(])_([^_\\s](?:[^_\\n]*?[^_\\s])?)_' + edge, 'g'), '$1<em>$2</em>');
            s = s.replace(new RegExp('(^|[\\s(])~([^~\\s](?:[^~\\n]*?[^~\\s])?)~' + edge, 'g'), '$1<s>$2</s>');
        }
        return s;
    }

    S.fromPlain = function fromPlain(text, opts) {
        opts = opts || {};
        const t = String(text || '').replace(/\r\n?/g, '\n').replace(/ /g, ' ').trim();
        if (!t) return '';
        const paras = t.split(/\n{2,}/);
        const out = paras.map((para) => {
            const lines = para.split('\n').map((l) => l.replace(/[ \t]+$/g, ''));
            const bullet = /^\s*(?:[-–—•·▪●*]\s+)/;
            const numbered = /^\s*\d{1,2}[.)]\s+/;
            if (lines.length > 1 && lines.every((l) => bullet.test(l))) {
                return '<ul>' + lines.map((l) => '<li>' + inlineFormat(ESC(l.replace(bullet, '')), opts.messenger) + '</li>').join('') + '</ul>';
            }
            if (lines.length > 1 && lines.every((l) => numbered.test(l))) {
                return '<ol>' + lines.map((l) => '<li>' + inlineFormat(ESC(l.replace(numbered, '')), opts.messenger) + '</li>').join('') + '</ol>';
            }
            return '<p>' + lines.map((l) => inlineFormat(ESC(l), opts.messenger)).join('<br>') + '</p>';
        });
        return out.join('');
    };

    /* В тексте есть признаки разметки мессенджера */
    S.looksLikeMessenger = (text) => /(^|[\s(])(\*[^*\s][^*\n]*[^*\s]\*|_[^_\s][^_\n]*[^_\s]_|~[^~\s][^~\n]*[^~\s]~)(?=$|[\s.,!?:;)])/m.test(text || '');

    /* Результат пригоден для вставки внутрь строки (нет блочных элементов) */
    S.isInline = (html) => !/<(p|h2|h3|ul|ol|li|table|blockquote|hr)\b/i.test(html || '');
})();
