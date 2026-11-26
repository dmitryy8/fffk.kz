/* Блоки конструктора: создание и редакторы. Каждый блок — объект в item.blocks.
   Тексты хранятся сразу на трёх языках: { ru, kz, en }. */
(function () {
    'use strict';
    const h = FF.h;
    const B = (FF.Blocks = {});

    /* ---------- Прогресс загрузки (плашка внизу) ---------- */
    B.progress = function progress(text) {
        let box = document.getElementById('progress');
        if (!box) { box = h('div#progress'); document.body.appendChild(box); }
        const row = h('div.progress-row', h('span.spin'), h('span.progress-text', text));
        box.appendChild(row);
        return {
            set(t) { row.querySelector('.progress-text').textContent = t; },
            done() { row.remove(); },
        };
    };

    const fail = (e) => FF.toast(e && e.message ? e.message : String(e), { type: 'error' });
    const empty = (v) => !FF.plain(v);

    /* ---------- Общие элементы ---------- */
    function dropzone(o) {
        const input = h('input', { type: 'file', accept: o.accept || '', multiple: !!o.multiple, class: 'hidden' });
        input.addEventListener('change', () => { if (input.files.length) o.onFiles(Array.from(input.files)); input.value = ''; });
        const dz = h('div.dropzone' + (o.compact ? '.compact' : ''), { tabindex: '0', role: 'button' },
            FF.icon(o.icon || 'upload', o.compact ? 20 : 28),
            h('b', o.title || 'Перетащите файл сюда'),
            o.sub ? h('span', o.sub) : null, input);
        dz.addEventListener('click', (e) => { if (e.target !== input) input.click(); });
        dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
        dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('over'); });
        dz.addEventListener('dragleave', () => dz.classList.remove('over'));
        dz.addEventListener('drop', (e) => {
            e.preventDefault(); dz.classList.remove('over');
            const files = Array.from(e.dataTransfer.files || []);
            if (files.length) o.onFiles(o.multiple ? files : files.slice(0, 1));
        });
        return dz;
    }
    B.dropzone = dropzone;

    /* Однострочное/многострочное поле на текущем языке */
    function triInput(obj, ctx, o) {
        o = o || {};
        const el = h(o.multiline ? 'textarea.input' : 'input.input', { type: o.multiline ? null : 'text', rows: o.multiline ? (o.rows || 3) : null, spellcheck: 'true' });
        const lang = ctx.lang();
        el.value = obj[lang] || '';
        el.placeholder = lang !== 'ru' && obj.ru ? obj.ru : (o.placeholder || '');
        el.classList.toggle('ph-source', lang !== 'ru' && !!obj.ru);
        el.addEventListener('input', () => { obj[lang] = el.value; ctx.changed(); });
        return el;
    }
    B.triInput = triInput;

    function srcBox(html) {
        if (empty(html)) return null;
        const body = h('div.rt-src');
        body.innerHTML = html;
        return h('details.src-box', { open: true }, h('summary', 'Оригинал на русском'), body);
    }

    function richField(obj, ctx, o) {
        o = o || {};
        const lang = ctx.lang();
        const wrap = h('div.rt-field');
        const src = lang !== 'ru' ? srcBox(obj.ru) : null;
        if (src) wrap.appendChild(src);
        const rt = FF.RichText.create({
            html: obj[lang] || '',
            placeholder: lang !== 'ru' ? 'Перевод. Если оставить пустым, на сайте покажется русский текст.' : (o.placeholder || 'Введите текст или вставьте его из другого источника…'),
            compact: o.compact,
            minHeight: o.minHeight,
            onChange: (html) => { obj[lang] = html; ctx.changed(); },
            onImages: (files) => ctx.addImages(files, o.block),
        });
        wrap.appendChild(rt.el);
        return wrap;
    }

    function optRow(label, control) { return h('div.opt', h('span.opt-label', label), control); }

    function swatchRow(colors, value, onPick, none) {
        const wrap = h('div.swatch-row');
        const paint = (v) => wrap.querySelectorAll('button').forEach((b) => b.classList.toggle('on', (b.dataset.v || '') === (v || '')));
        colors.forEach(([hex, title]) => {
            wrap.appendChild(h('button.swatch', { type: 'button', title, dataset: { v: hex }, style: { background: hex || '#0b63b7' }, onclick: () => { paint(hex); onPick(hex); } },
                hex === '' && none ? h('i.swatch-none') : null));
        });
        paint(value);
        return wrap;
    }

    async function runImages(files, ctx, label, fn) {
        const imgs = files.filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|svg|heic|heif)$/i.test(f.name));
        if (!imgs.length) { FF.toast('Это не изображения', { type: 'error' }); return; }
        const pr = B.progress(`${label} 0/${imgs.length}`);
        let n = 0;
        try {
            for (const f of imgs) {
                try { await fn(f); } catch (e) { fail(e); }
                n++;
                pr.set(`${label} ${n}/${imgs.length}`);
            }
        } finally { pr.done(); }
        ctx.changed();
    }
    B.runImages = runImages;

    const tri = FF.tri;
    const id = () => FF.uid('b');

    /* ---------- Описание блоков ---------- */
    const T = (B.types = {});

    T.text = {
        label: 'Текст', icon: 'text', hint: 'Абзацы, заголовки, списки, цвет и размер шрифта',
        create: () => ({ id: id(), type: 'text', html: tri() }),
        editor(b, ctx) { return richField(b.html, ctx, { block: b, minHeight: 110 }); },
    };

    T.heading = {
        label: 'Заголовок', icon: 'heading', hint: 'Крупный подзаголовок раздела',
        create: () => ({ id: id(), type: 'heading', level: 2, align: 'left', color: '', text: tri() }),
        editor(b, ctx) {
            const colors = [['', 'Синий сайта'], ['#0b2340', 'Тёмный'], ['#d9363e', 'Красный'], ['#a4831f', 'Золотой'], ['#1f8a4c', 'Зелёный'], ['#7b3fe4', 'Фиолетовый']];
            return h('div.b-stack',
                triInput(b.text, ctx, { placeholder: 'Заголовок раздела' }),
                h('div.opts',
                    optRow('Размер', FF.segmented([[2, 'Крупный'], [3, 'Средний']], b.level, (v) => { b.level = +v; ctx.changed(); })),
                    optRow('Выравнивание', FF.segmented([['left', FF.icon('alignL', 15)], ['center', FF.icon('alignC', 15)], ['right', FF.icon('alignR', 15)]], b.align, (v) => { b.align = v; ctx.changed(); })),
                    optRow('Цвет', swatchRow(colors, b.color, (v) => { b.color = v; ctx.changed(); }))));
        },
    };

    /* --- Фото --- */
    function imageOptions(b, ctx, sizes) {
        return h('div.opts',
            optRow('Размер', FF.segmented(sizes.map((s) => [s, s + '%']), b.size || sizes[sizes.length - 1], (v) => { b.size = +v; ctx.changed(); })),
            optRow('Положение', FF.segmented([['left', FF.icon('alignL', 15)], ['center', FF.icon('alignC', 15)], ['right', FF.icon('alignR', 15)]], b.align || 'center', (v) => { b.align = v; ctx.changed(); })));
    }

    T.image = {
        label: 'Фото', icon: 'image', hint: 'Одно фото с подписью',
        create: () => ({ id: id(), type: 'image', src: '', th: '', w: 0, h: 0, size: 100, align: 'center', round: true, link: '', caption: tri() }),
        editor(b, ctx) {
            if (!b.src) {
                return dropzone({
                    icon: 'image', title: 'Перетащите фото или нажмите, чтобы выбрать', sub: 'Фото сожмётся автоматически. Можно вставить из буфера (Ctrl+V).',
                    accept: 'image/*', multiple: false,
                    onFiles: (files) => runImages(files, ctx, 'Загрузка фото', async (f) => { Object.assign(b, await FF.Media.image(f, ctx.item.id)); ctx.refresh(); }),
                });
            }
            const replace = dropzone({
                compact: true, icon: 'upload', title: 'Заменить фото', accept: 'image/*',
                onFiles: (files) => runImages(files, ctx, 'Загрузка фото', async (f) => { Object.assign(b, await FF.Media.image(f, ctx.item.id)); ctx.refresh(); }),
            });
            return h('div.b-stack',
                h('div.img-preview', h('img', { src: b.th || b.src, alt: '' }), h('div.img-tools', replace,
                    h('button.btn.small.ghost', { type: 'button', onclick: () => { b.src = ''; b.th = ''; ctx.refresh(); ctx.changed(); } }, FF.icon('trash', 15), 'Убрать'))),
                triInput(b.caption, ctx, { placeholder: 'Подпись под фото (необязательно)' }),
                imageOptions(b, ctx, [25, 33, 50, 66, 75, 100]),
                optRow('Скругление и тень', h('label.switch', h('input', { type: 'checkbox', checked: b.round !== false, onchange: (e) => { b.round = e.target.checked; ctx.changed(); } }), h('span'))),
                optRow('Ссылка с фото', h('input.input.slim', { type: 'url', placeholder: 'https://… (необязательно)', value: b.link || '', oninput: (e) => { b.link = e.target.value.trim(); ctx.changed(); } })));
        },
    };

    T.split = {
        label: 'Фото + текст', icon: 'split', hint: 'Фото сбоку, рядом текст',
        create: () => ({ id: id(), type: 'split', src: '', th: '', w: 0, h: 0, imgSide: 'left', imgSize: 40, caption: tri(), html: tri() }),
        editor(b, ctx) {
            const media = !b.src
                ? dropzone({
                    compact: true, icon: 'image', title: 'Добавить фото', accept: 'image/*',
                    onFiles: (files) => runImages(files, ctx, 'Загрузка фото', async (f) => { Object.assign(b, await FF.Media.image(f, ctx.item.id)); ctx.refresh(); }),
                })
                : h('div.img-preview.small', h('img', { src: b.th || b.src, alt: '' }),
                    h('div.img-tools', dropzone({
                        compact: true, icon: 'upload', title: 'Заменить', accept: 'image/*',
                        onFiles: (files) => runImages(files, ctx, 'Загрузка фото', async (f) => { Object.assign(b, await FF.Media.image(f, ctx.item.id)); ctx.refresh(); }),
                    }), h('button.btn.small.ghost', { type: 'button', onclick: () => { b.src = ''; b.th = ''; ctx.refresh(); ctx.changed(); } }, FF.icon('trash', 15), 'Убрать')));
            return h('div.b-stack',
                h('div.opts',
                    optRow('Фото', FF.segmented([['left', 'Слева'], ['right', 'Справа']], b.imgSide, (v) => { b.imgSide = v; ctx.changed(); })),
                    optRow('Ширина фото', FF.segmented([[25, '25%'], [33, '33%'], [40, '40%'], [50, '50%']], b.imgSize, (v) => { b.imgSize = +v; ctx.changed(); }))),
                media,
                b.src ? triInput(b.caption, ctx, { placeholder: 'Подпись под фото (необязательно)' }) : null,
                richField(b.html, ctx, { block: b, minHeight: 90 }));
        },
    };

    /* --- Галерея --- */
    T.gallery = {
        label: 'Галерея', icon: 'grid', hint: 'Несколько фото: мозаика, сетка или слайдер',
        create: () => ({ id: id(), type: 'gallery', layout: 'masonry', cols: 3, items: [] }),
        editor(b, ctx) {
            const add = (files) => runImages(files, ctx, 'Загрузка фото', async (f) => {
                const r = await FF.Media.image(f, ctx.item.id);
                b.items.push({ src: r.src, th: r.th, w: r.w, h: r.h, caption: tri() });
                ctx.refresh();
            });
            const grid = h('div.thumbs');
            let dragFrom = -1;
            b.items.forEach((it, i) => {
                const cap = triInput(it.caption, ctx, { placeholder: 'Подпись' });
                cap.classList.add('slim');
                const cell = h('div.thumb', { draggable: true },
                    h('img', { src: it.th || it.src, alt: '', draggable: false }),
                    h('span.thumb-n', String(i + 1)),
                    h('button.thumb-x', { type: 'button', title: 'Убрать фото', onclick: () => { b.items.splice(i, 1); ctx.refresh(); ctx.changed(); } }, FF.icon('x', 14)),
                    cap);
                cell.addEventListener('dragstart', (e) => { dragFrom = i; cell.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', 'thumb'); } catch (x) { /* не критично */ } });
                cell.addEventListener('dragend', () => { cell.classList.remove('dragging'); grid.querySelectorAll('.drop-here').forEach((x) => x.classList.remove('drop-here')); });
                cell.addEventListener('dragover', (e) => { if (dragFrom >= 0) { e.preventDefault(); cell.classList.add('drop-here'); } });
                cell.addEventListener('dragleave', () => cell.classList.remove('drop-here'));
                cell.addEventListener('drop', (e) => {
                    if (dragFrom < 0) return;
                    e.preventDefault();
                    const [m] = b.items.splice(dragFrom, 1);
                    b.items.splice(i, 0, m);
                    dragFrom = -1;
                    ctx.refresh(); ctx.changed();
                });
                grid.appendChild(cell);
            });
            grid.appendChild(dropzone({ compact: false, icon: 'plus', title: b.items.length ? 'Добавить ещё фото' : 'Перетащите фото или нажмите, чтобы выбрать', sub: 'Можно сразу много файлов. Порядок меняется перетаскиванием.', accept: 'image/*', multiple: true, onFiles: add }));
            return h('div.b-stack',
                grid,
                h('div.opts',
                    optRow('Вид', FF.segmented([['masonry', 'Мозаика без обрезки'], ['grid', 'Ровная сетка'], ['slider', 'Слайдер']], b.layout, (v) => { b.layout = v; ctx.changed(); })),
                    optRow('Колонок', FF.segmented([[2, '2'], [3, '3'], [4, '4'], [5, '5']], b.cols, (v) => { b.cols = +v; ctx.changed(); }))));
        },
    };

    /* --- Видео --- */
    T.video = {
        label: 'Видео', icon: 'video', hint: 'Ссылка на YouTube/Vimeo/VK/RuTube или файл',
        create: () => ({ id: id(), type: 'video', mode: 'link', kind: '', url: '', src: '', poster: '', w: 0, h: 0, caption: tri() }),
        editor(b, ctx) {
            const mode = b.mode || (b.kind === 'file' ? 'file' : 'link');
            const tabs = FF.segmented([['link', 'Ссылка'], ['file', 'Файл с компьютера']], mode, (v) => { b.mode = v; ctx.refresh(); ctx.changed(); });
            let body;
            if (mode === 'link') {
                const info = h('div.video-info');
                const paint = () => {
                    FF.clear(info);
                    const p = FF.Media.parseVideo(b.url);
                    if (!b.url) return;
                    if (!p) { info.appendChild(h('span.bad', 'Ссылка не распознана. Подходят YouTube, Vimeo, VK Видео и RuTube.')); return; }
                    if (p.thumb) info.appendChild(h('img', { src: p.thumb, alt: '', width: 120, height: 68 }));
                    info.appendChild(h('span.good', FF.icon('check', 15), p.label + ' — видео распознано. Плеер загрузится только по клику.'));
                };
                const inp = h('input.input', { type: 'url', placeholder: 'https://www.youtube.com/watch?v=…', value: b.url || '' });
                inp.addEventListener('input', () => { b.url = inp.value.trim(); const p = FF.Media.parseVideo(b.url); b.kind = p ? p.kind : ''; paint(); ctx.changed(); });
                paint();
                body = h('div.b-stack', inp, info);
            } else if (b.src) {
                const v = h('video', { src: b.src, controls: true, preload: 'metadata', poster: b.poster || null });
                body = h('div.b-stack',
                    h('div.video-preview', v),
                    h('div.video-meta', b.note || ''),
                    h('button.btn.small.ghost', { type: 'button', onclick: () => { b.src = ''; b.poster = ''; b.note = ''; ctx.refresh(); ctx.changed(); } }, FF.icon('trash', 15), 'Убрать видео'));
            } else {
                body = dropzone({
                    icon: 'video', title: 'Перетащите видео или нажмите, чтобы выбрать',
                    sub: ctx.state.ffmpeg ? 'Видео автоматически сожмётся до 720p — загрузка на сайт будет быстрой.' : 'ffmpeg не найден: принимается только MP4 до 95 МБ.',
                    accept: 'video/*,.mov,.mkv,.avi', multiple: false,
                    onFiles: async (files) => {
                        const f = files[0];
                        const pr = B.progress(`Загрузка видео 0%`);
                        try {
                            const r = await FF.Media.video(f, ctx.item.id, {
                                onProgress: (p) => pr.set(`Загрузка видео ${Math.round(p * 100)}%`),
                                onPhase: () => pr.set('Сжимаю видео… (до нескольких минут для длинных роликов)'),
                            });
                            b.kind = 'file'; b.src = r.path; b.url = '';
                            b.note = `${r.w && r.h ? r.w + '×' + r.h + ' · ' : ''}${FF.fmtBytes(r.size)}${r.compressed ? ' (было ' + FF.fmtBytes(r.originalSize) + ')' : ''}`;
                            pr.set('Делаю обложку видео…');
                            try {
                                const p = await FF.Media.poster(r.path, ctx.item.id);
                                b.poster = p.poster; b.w = p.w; b.h = p.h;
                            } catch (e) { b.w = r.w || 0; b.h = r.h || 0; }
                            ctx.refresh(); ctx.changed();
                        } catch (e) { fail(e); } finally { pr.done(); }
                    },
                });
            }
            return h('div.b-stack', tabs, body, triInput(b.caption, ctx, { placeholder: 'Подпись под видео (необязательно)' }));
        },
    };

    /* --- Документы --- */
    T.file = {
        label: 'Документ', icon: 'file', hint: 'PDF, Word, Excel и другие файлы для скачивания',
        create: () => ({ id: id(), type: 'file', files: [] }),
        editor(b, ctx) {
            const add = async (files) => {
                const pr = B.progress('Загрузка документа…');
                try {
                    for (const f of files) {
                        try {
                            const r = await FF.Media.file(f, ctx.item.id, (p) => pr.set(`Загрузка «${f.name}» ${Math.round(p * 100)}%`));
                            const title = tri();
                            title.ru = f.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ');
                            b.files.push({ src: r.src, name: r.name, ext: r.ext, size: r.size, title, lang: '', embed: false });
                            if (r.ext === 'pdf' && ctx.onPdf) ctx.onPdf(f);
                        } catch (e) { fail(e); }
                    }
                } finally { pr.done(); }
                ctx.refresh(); ctx.changed();
            };
            const list = h('div.files');
            b.files.forEach((f, i) => {
                const move = (d) => { const j = i + d; if (j < 0 || j >= b.files.length) return; [b.files[i], b.files[j]] = [b.files[j], b.files[i]]; ctx.refresh(); ctx.changed(); };
                const title = triInput(f.title, ctx, { placeholder: 'Название документа' });
                const langSel = h('select.input.slim', { onchange: (e) => { f.lang = e.target.value; ctx.changed(); } },
                    [['', 'без метки языка'], ['ru', 'Русский'], ['kz', 'Қазақша'], ['en', 'English']].map(([v, l]) => h('option', { value: v, selected: (f.lang || '') === v }, l)));
                list.appendChild(h('div.file-row',
                    h('div.file-ic.' + (f.ext || ''), (f.ext || 'file').toUpperCase().slice(0, 4)),
                    h('div.file-main',
                        title,
                        h('div.file-line', h('span.muted', `${f.name || ''} · ${f.size ? FF.fmtBytes(f.size) : ''}`), langSel,
                            f.ext === 'pdf' ? h('label.check', h('input', { type: 'checkbox', checked: !!f.embed, onchange: (e) => { f.embed = e.target.checked; ctx.changed(); } }), 'Показать PDF на странице') : null)),
                    h('div.row-btns',
                        h('button.icon-btn', { type: 'button', title: 'Выше', onclick: () => move(-1) }, FF.icon('up', 16)),
                        h('button.icon-btn', { type: 'button', title: 'Ниже', onclick: () => move(1) }, FF.icon('down', 16)),
                        h('button.icon-btn.danger', { type: 'button', title: 'Убрать', onclick: () => { b.files.splice(i, 1); ctx.refresh(); ctx.changed(); } }, FF.icon('trash', 16)))));
            });
            return h('div.b-stack', list.children.length ? list : null,
                dropzone({ compact: !!b.files.length, icon: 'file', title: b.files.length ? 'Добавить ещё файл' : 'Перетащите документ или нажмите, чтобы выбрать', sub: 'PDF, Word, Excel, PowerPoint, ZIP — до 95 МБ', accept: FF.Media.FILE_ACCEPT, multiple: true, onFiles: add }));
        },
    };

    /* --- Цитата --- */
    T.quote = {
        label: 'Цитата', icon: 'quote', hint: 'Выделенная цитата с автором',
        create: () => ({ id: id(), type: 'quote', text: tri(), author: tri() }),
        editor(b, ctx) {
            return h('div.b-stack', triInput(b.text, ctx, { multiline: true, rows: 3, placeholder: 'Текст цитаты' }), triInput(b.author, ctx, { placeholder: 'Автор (необязательно)' }));
        },
    };

    /* --- Выноска --- */
    T.callout = {
        label: 'Выноска', icon: 'callout', hint: 'Цветной блок для важного',
        create: () => ({ id: id(), type: 'callout', style: 'blue', align: 'center', html: tri() }),
        editor(b, ctx) {
            const styles = [['blue', 'Синяя'], ['gold', 'Золотая'], ['light', 'Светлая'], ['dark', 'Тёмная']];
            return h('div.b-stack',
                h('div.opts',
                    optRow('Цвет', FF.segmented(styles, b.style, (v) => { b.style = v; ctx.changed(); })),
                    optRow('Выравнивание', FF.segmented([['center', 'По центру'], ['left', 'По левому краю']], b.align || 'center', (v) => { b.align = v; ctx.changed(); }))),
                richField(b.html, ctx, { block: b, compact: true, minHeight: 70, placeholder: 'Текст выноски' }));
        },
    };

    /* --- Кнопки --- */
    T.buttons = {
        label: 'Кнопки', icon: 'button', hint: 'Кнопки-ссылки: регистрация, результаты…',
        create: () => ({ id: id(), type: 'buttons', align: 'center', items: [{ label: tri(), url: '', style: 'primary' }] }),
        editor(b, ctx) {
            const list = h('div.btn-rows');
            b.items.forEach((it, i) => {
                const url = h('input.input.slim', { type: 'text', placeholder: '/news или https://…', value: it.url || '', list: 'site-pages', oninput: (e) => { it.url = e.target.value.trim(); ctx.changed(); } });
                list.appendChild(h('div.btn-row',
                    h('div.btn-row-fields', triInput(it.label, ctx, { placeholder: 'Текст кнопки' }), url),
                    FF.segmented([['primary', 'Основная'], ['secondary', 'Светлая']], it.style || 'primary', (v) => { it.style = v; ctx.changed(); }),
                    h('button.icon-btn.danger', { type: 'button', title: 'Убрать кнопку', onclick: () => { b.items.splice(i, 1); ctx.refresh(); ctx.changed(); } }, FF.icon('trash', 16))));
            });
            return h('div.b-stack', list,
                h('div.opts',
                    h('button.btn.small', { type: 'button', onclick: () => { b.items.push({ label: tri(), url: '', style: 'secondary' }); ctx.refresh(); ctx.changed(); } }, FF.icon('plus', 15), 'Ещё кнопка'),
                    optRow('Положение', FF.segmented([['left', FF.icon('alignL', 15)], ['center', FF.icon('alignC', 15)], ['right', FF.icon('alignR', 15)]], b.align || 'center', (v) => { b.align = v; ctx.changed(); }))));
        },
    };

    /* --- Таблица --- */
    function parseTSV(text) {
        return String(text || '').replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map((r) => r.split('\t'));
    }

    T.table = {
        label: 'Таблица', icon: 'table', hint: 'Результаты, расписание. Можно вставить из Excel',
        create: () => ({ id: id(), type: 'table', header: true, medals: false, rows: [[tri(), tri(), tri()], [tri(), tri(), tri()], [tri(), tri(), tri()]] }),
        editor(b, ctx) {
            const lang = ctx.lang();
            const cols = () => Math.max(...b.rows.map((r) => r.length), 1);
            const cell = (r, c) => { while (b.rows.length <= r) b.rows.push([]); while (b.rows[r].length <= c) b.rows[r].push(tri()); return b.rows[r][c]; };
            const table = h('table.tbl-edit');
            const head = h('tr', h('th.corner'));
            for (let c = 0; c < cols(); c++) {
                head.appendChild(h('th.col-x', h('button.icon-btn.tiny', { type: 'button', title: 'Убрать столбец', onclick: () => { b.rows.forEach((r) => r.splice(c, 1)); if (!cols() || !b.rows[0] || !b.rows[0].length) b.rows = [[tri()]]; ctx.refresh(); ctx.changed(); } }, FF.icon('x', 12))));
            }
            table.appendChild(h('thead', head));
            const tb = h('tbody');
            b.rows.forEach((row, r) => {
                const tr = h('tr', h('th.row-x', h('button.icon-btn.tiny', { type: 'button', title: 'Убрать строку', onclick: () => { b.rows.splice(r, 1); if (!b.rows.length) b.rows = [[tri()]]; ctx.refresh(); ctx.changed(); } }, FF.icon('x', 12))));
                for (let c = 0; c < cols(); c++) {
                    const cl = cell(r, c);
                    const inp = h('input.cell' + (b.header !== false && r === 0 ? '.head' : ''), { type: 'text', value: cl[lang] || '', placeholder: lang !== 'ru' ? (cl.ru || '') : '' });
                    inp.addEventListener('input', () => { cl[lang] = inp.value; ctx.changed(); });
                    inp.addEventListener('paste', (e) => {
                        const text = e.clipboardData && e.clipboardData.getData('text/plain');
                        if (!text || !/[\t\n]/.test(text.trim())) return;
                        e.preventDefault();
                        parseTSV(text).forEach((rr, ri) => rr.forEach((v, ci) => { cell(r + ri, c + ci)[lang] = v.trim(); }));
                        ctx.refresh(); ctx.changed();
                        FF.toast('Таблица вставлена', { type: 'ok' });
                    });
                    tr.appendChild(h('td', inp));
                }
                tb.appendChild(tr);
            });
            table.appendChild(tb);
            return h('div.b-stack',
                h('div.tbl-wrap', table),
                h('div.opts',
                    h('button.btn.small', { type: 'button', onclick: () => { b.rows.push(Array.from({ length: cols() }, () => tri())); ctx.refresh(); ctx.changed(); } }, FF.icon('plus', 15), 'Строка'),
                    h('button.btn.small', { type: 'button', onclick: () => { b.rows.forEach((r) => r.push(tri())); ctx.refresh(); ctx.changed(); } }, FF.icon('plus', 15), 'Столбец'),
                    optRow('Первая строка — заголовок', h('label.switch', h('input', { type: 'checkbox', checked: b.header !== false, onchange: (e) => { b.header = e.target.checked; ctx.refresh(); ctx.changed(); } }), h('span'))),
                    optRow('Выделить 1–3 место цветом', h('label.switch', h('input', { type: 'checkbox', checked: !!b.medals, onchange: (e) => { b.medals = e.target.checked; ctx.changed(); } }), h('span')))),
                h('p.hint', 'Скопируйте диапазон ячеек в Excel или Google Таблицах и вставьте (Ctrl+V) в любую ячейку — таблица заполнится сама.'));
        },
    };

    /* --- Разделитель --- */
    T.divider = {
        label: 'Разделитель', icon: 'divider', hint: 'Линия или пустой отступ',
        create: () => ({ id: id(), type: 'divider', style: 'line', size: 'm' }),
        editor(b, ctx) {
            const size = h('div', { class: 'opt' });
            const paint = () => { FF.clear(size); if (b.style === 'space') size.appendChild(optRow('Высота', FF.segmented([['s', 'Маленький'], ['m', 'Средний'], ['l', 'Большой']], b.size || 'm', (v) => { b.size = v; ctx.changed(); }))); };
            paint();
            return h('div.opts', optRow('Вид', FF.segmented([['line', 'Линия'], ['space', 'Пустой отступ']], b.style, (v) => { b.style = v; paint(); ctx.changed(); })), size);
        },
    };

    /* --- Свой HTML --- */
    T.html = {
        label: 'Свой HTML', icon: 'code', hint: 'Для карт, виджетов и встроенных страниц',
        create: () => ({ id: id(), type: 'html', code: '' }),
        editor(b, ctx) {
            const ta = h('textarea.input.code', { rows: 6, spellcheck: 'false', placeholder: '<iframe src="https://…"></iframe>', value: b.code || '' });
            ta.addEventListener('input', () => { b.code = ta.value; ctx.changed(); });
            return h('div.b-stack', ta, h('p.hint', 'Скрипты и небезопасные ссылки при публикации удаляются. Встраиваемые окна (iframe) работают только по https.'));
        },
    };

    /* Порядок блоков в палитре: от частых к редким */
    B.order = ['text', 'heading', 'image', 'split', 'gallery', 'video', 'file', 'quote', 'callout', 'buttons', 'table', 'divider', 'html'];

    /* Какие блоки уместны в каком типе материала */
    B.paletteFor = (type) => {
        if (type === 'gallery') return ['gallery', 'image', 'video', 'text'];
        if (type === 'doc') return ['file', 'text', 'heading', 'image', 'split', 'gallery', 'video', 'quote', 'callout', 'buttons', 'table', 'divider', 'html'];
        return B.order;
    };

    B.create = (type) => T[type].create();

    /* ---------- Переводимые поля: для индикаторов и «скопировать русский» ---------- */
    B.triFields = function triFields(item) {
        const out = [];
        const push = (o) => { if (o && typeof o === 'object') out.push(o); };
        push(item.title); if (item.type !== 'gallery') push(item.summary);
        if (item.type === 'competition') push(item.event && item.event.place);
        (item.blocks || []).forEach((b) => {
            if (b.type === 'text' || b.type === 'callout' || b.type === 'split') push(b.html);
            if (b.type === 'heading') push(b.text);
            if (b.type === 'quote') { push(b.text); }
            if (b.type === 'buttons') (b.items || []).forEach((x) => push(x.label));
            if (b.type === 'file') (b.files || []).forEach((f) => push(f.title));
            if (b.type === 'image' || b.type === 'video') push(b.caption);
        });
        return out;
    };

    B.completeness = function completeness(item, lang) {
        const fields = B.triFields(item).filter((o) => !empty(o.ru));
        if (!fields.length) return 0;
        if (lang === 'ru') return 1;
        return fields.filter((o) => !empty(o[lang])).length / fields.length;
    };

    B.copyRuToEmpty = function copyRuToEmpty(item, lang) {
        let n = 0;
        B.triFields(item).forEach((o) => { if (!empty(o.ru) && empty(o[lang])) { o[lang] = o.ru; n++; } });
        return n;
    };
})();
