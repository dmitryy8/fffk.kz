/* Админка: экраны и управление. Шаги: 1 Тип → 2 Содержание → 3 Куда → 4 Публикация. */
(function () {
    'use strict';
    const h = FF.h;
    const B = FF.Blocks;

    const TYPES = {
        news: { label: 'Новость', icon: 'news', desc: 'Текст, фото и видео. Появится в ленте новостей и получит свою страницу.', tag: 'Новости · Главная' },
        doc: { label: 'Документ', icon: 'file', desc: 'Регламент, положение, отчёт: файл для скачивания и карточка в разделе «Документы».', tag: 'Документы · Главная' },
        gallery: { label: 'Фото и видео', icon: 'camera', desc: 'Альбом для галереи: много фото, видео, подписи. Живёт на странице «Медиа».', tag: 'Медиа' },
        competition: { label: 'Соревнование', icon: 'trophy', desc: 'Анонс или итоги: даты, место, статус, регистрация и результаты.', tag: 'Соревнования · Главная' },
    };

    const DEST = {
        home: { icon: 'home', title: 'Главная страница', host: 'home', sub: (t) => (t === 'doc' ? 'Карточка в ленте «Документы» на главной' : 'Карточка-обложка в ленте «Последние новости» на главной') },
        news: { icon: 'news', title: 'Страница «Новости»', host: 'news', sub: (t) => (t === 'gallery' ? 'Анонс альбома в разделе новостей' : 'Карточка в разделе новостей') },
        competitions: { icon: 'trophy', title: 'Страница «Соревнования»', host: 'competitions', sub: () => 'Карточка в разделе соревнований' },
        docs: { icon: 'file', title: 'Страница «Документы»', host: 'docs', sub: () => 'Карточка в разделе документов' },
        media: { icon: 'camera', title: 'Страница «Медиа» (галерея)', host: 'media', sub: (t) => (t === 'gallery' ? 'Альбом с фото и видео' : 'Фото и видео материала добавятся в галерею отдельным альбомом') },
    };
    const DEST_SHORT = { home: 'Главная', news: 'Новости', competitions: 'Соревнования', docs: 'Документы', media: 'Медиа' };
    const STATUS = [['none', 'Не указывать'], ['upcoming', 'Скоро'], ['live', 'Идёт сейчас'], ['finished', 'Завершено']];

    const S = {
        state: null,        // ответ /api/state
        item: null,         // открытый материал
        lang: 'ru',
        route: { name: 'home' },
        dirtyVer: 0,        // номер правки
        savedVer: 0,        // номер последнего сохранённого состояния
        save: 'saved',      // saved | dirty | saving | error
        busy: false,
        filter: 'all',
        query: '',
    };

    const app = document.getElementById('app');

    /* ======================================================================
       Состояние и сохранение
       ====================================================================== */
    async function refreshState() {
        S.state = await FF.api('GET', '/api/state');
        return S.state;
    }

    const ctx = {
        get item() { return S.item; },
        get state() { return S.state; },
        lang: () => S.lang,
        changed: () => markDirty(),
        addImages: (files, after) => addImages(files, after),
        onPdf: (file) => autoPdfCover(file),
    };

    function paintSave() {
        const el = document.getElementById('saveState');
        if (!el) return;
        const map = { saved: ['Сохранено', 'ok'], dirty: ['Есть несохранённые изменения', 'warn'], saving: ['Сохраняю…', 'warn'], error: ['Не удалось сохранить', 'bad'] };
        const [t, c] = map[S.save];
        el.className = 'save-state ' + c;
        el.textContent = t;
    }

    function markDirty() {
        S.dirtyVer++;
        S.save = 'dirty';
        paintSave();
        saveSoon();
    }

    /* Сохранения идут строго по очереди: новый запрос не уходит, пока не завершён предыдущий,
       иначе старая версия могла бы прийти на сервер позже новой и затереть её. */
    let inflight = null;

    async function save() {
        while (inflight) { try { await inflight; } catch (e) { /* итог разберёт тот, кто запустил запрос */ } }
        if (!S.item) return true;
        FF.RichText.flushAll();
        const ver = S.dirtyVer;
        if (ver === S.savedVer && S.save !== 'error') return true;
        S.save = 'saving'; paintSave();
        const run = FF.api('PUT', '/api/items/' + S.item.id, S.item);
        inflight = run;
        try {
            await run;
            S.savedVer = ver;
            S.save = S.dirtyVer === ver ? 'saved' : 'dirty';
            paintSave();
            if (S.dirtyVer !== ver) saveSoon();
            return true;
        } catch (e) {
            S.save = 'error'; paintSave();
            FF.toast('Не удалось сохранить: ' + e.message, { type: 'error' });
            return false;
        } finally {
            if (inflight === run) inflight = null;
        }
    }
    const saveSoon = FF.debounce(save, 1200);

    async function flushSave() {
        saveSoon.cancel();
        return save();
    }

    window.addEventListener('beforeunload', (e) => {
        if (S.save === 'dirty' || S.save === 'saving' || S.save === 'error') { e.preventDefault(); e.returnValue = ''; }
    });

    document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S') && S.item) { e.preventDefault(); flushSave().then((ok) => ok && FF.toast('Сохранено', { type: 'ok', ms: 1500 })); }
    });

    /* ======================================================================
       Маршрутизация
       ====================================================================== */
    function go(hash) {
        if (location.hash === hash) route(); else location.hash = hash;
    }

    async function route() {
        const m = /^#\/(edit|dest|publish)\/([^/]+)$/.exec(location.hash);
        try {
            if (!S.state) await refreshState();
            if (!m) {
                if (S.item) { await flushSave(); }
                S.item = null;
                S.route = { name: 'home' };
                await refreshState();
                return renderHome();
            }
            const [, name, id] = m;
            if (!S.item || S.item.id !== id) {
                if (S.item) await flushSave();
                S.item = await FF.api('GET', '/api/items/' + id);
                S.lang = 'ru';
                S.savedVer = S.dirtyVer = 0; S.save = 'saved';
            } else if (name !== 'edit') {
                await flushSave();
            }
            S.route = { name, id };
            if (name === 'edit') renderEditor();
            else if (name === 'dest') renderDest();
            else renderPublish();
        } catch (e) {
            FF.toast(e.message, { type: 'error' });
            if (m) { S.item = null; go('#/'); }
        }
        window.scrollTo(0, 0);
    }
    window.addEventListener('hashchange', route);

    /* ======================================================================
       Верхняя панель
       ====================================================================== */
    function topbar(step) {
        const steps = [['type', 'Тип'], ['edit', 'Содержание'], ['dest', 'Куда'], ['publish', 'Публикация']];
        const idx = steps.findIndex((s) => s[0] === step);
        const stepper = step ? h('ol.stepper', steps.map(([k, label], i) => {
            const cls = i < idx ? 'done' : i === idx ? 'now' : '';
            // назад по шагам можно кликом; вперёд — только кнопками «Далее», там есть проверки
            const clickable = i === 0 || (S.item && i < idx);
            const nav = () => { if (i === 0) go('#/'); else go(`#/${k}/${S.item.id}`); };
            return h('li' + (cls ? '.' + cls : '') + (clickable ? '.click' : ''), { onclick: clickable ? nav : null },
                h('span.step-n', i < idx ? FF.icon('check', 14) : String(i + 1)), h('span.step-l', label));
        })) : null;
        return h('header.topbar',
            h('a.brand', { href: '#/' }, h('img', { src: '/images/logos/logoinsite.png', alt: '', height: 30 }), h('span', 'Админка сайта')),
            stepper,
            h('div.topbar-right', step ? h('span#saveState.save-state.ok', 'Сохранено') : null,
                h('a.btn.small.ghost', { href: '#/' }, FF.icon('left', 15), 'Все материалы')));
    }

    function mount(...nodes) {
        FF.clear(app);
        nodes.forEach((n) => n && app.appendChild(n));
        paintSave();
    }

    /* ======================================================================
       Главная админки: выбор типа + список материалов
       ====================================================================== */
    async function createItem(type) {
        try {
            const it = await FF.api('POST', '/api/items', { type });
            const starter = { news: ['text'], competition: ['text'], doc: ['file'], gallery: ['gallery'] }[type];
            it.blocks = starter.map((t) => B.create(t));
            S.item = it;
            S.lang = 'ru';
            S.dirtyVer = 1; S.savedVer = 0; S.save = 'dirty';
            saveSoon();
            go('#/edit/' + it.id);
        } catch (e) { FF.toast(e.message, { type: 'error' }); }
    }

    function statusBadge(it) {
        if (it.status !== 'published') return h('span.badge.draft', 'Черновик');
        return it.dirty ? h('span.badge.dirty', 'Есть неопубликованные изменения') : h('span.badge.live', 'Опубликовано');
    }

    function destChips(it) {
        const keys = Object.keys(it.dest || {}).filter((k) => it.dest[k]);
        return keys.map((k) => h('span.chip', DEST_SHORT[k] || k));
    }

    function itemRow(it) {
        const t = TYPES[it.type];
        const thumb = it.cover ? h('img', { src: it.cover, alt: '' }) : FF.icon(t.icon, 22);
        const actions = h('div.row-actions',
            h('a.btn.small', { href: '#/edit/' + it.id }, FF.icon('edit', 15), 'Править'),
            h('a.btn.small.ghost', { href: '/preview/' + it.id, target: '_blank', rel: 'noopener', title: 'Предпросмотр' }, FF.icon('eye', 15)),
            h('button.btn.small.ghost', { type: 'button', title: 'Дублировать', onclick: async () => { try { const c = await FF.api('POST', `/api/items/${it.id}/duplicate`); FF.toast('Копия создана', { type: 'ok' }); go('#/edit/' + c.id); } catch (e) { FF.toast(e.message, { type: 'error' }); } } }, FF.icon('copy', 15)),
            it.status === 'published'
                ? h('button.btn.small.ghost', { type: 'button', title: 'Снять с публикации', onclick: () => unpublish(it) }, FF.icon('x', 15), 'Снять')
                : h('a.btn.small.primary', { href: '#/publish/' + it.id }, FF.icon('send', 15), 'Опубликовать'),
            h('button.btn.small.ghost.danger', { type: 'button', title: 'Удалить', onclick: () => removeItem(it) }, FF.icon('trash', 15)));
        return h('div.item-row',
            h('div.item-thumb', thumb),
            h('div.item-main',
                h('a.item-title', { href: '#/edit/' + it.id }, it.title || 'Без названия'),
                h('div.item-meta', h('span.type-chip.t-' + it.type, t.label), FF.fmtDate(it.date), statusBadge(it)),
                h('div.item-dest', destChips(it)),
                it.status === 'published' ? h('div.item-links',
                    it.url ? h('a', { href: it.url, target: '_blank', rel: 'noopener' }, FF.icon('ext', 13), it.url) : null,
                    it.album ? h('a', { href: it.album, target: '_blank', rel: 'noopener' }, FF.icon('ext', 13), it.album) : null) : null),
            actions);
    }

    async function unpublish(it) {
        if (!(await FF.confirm({ title: 'Снять с публикации?', text: `«${it.title || 'Без названия'}» исчезнет со страниц сайта. Черновик останется в админке. Чтобы убрать материал с живого сайта, потом нужно отправить изменения.`, ok: 'Снять' }))) return;
        try { await FF.api('POST', `/api/items/${it.id}/unpublish`); FF.toast('Снято с публикации', { type: 'ok' }); route(); } catch (e) { FF.toast(e.message, { type: 'error' }); }
    }

    async function removeItem(it) {
        if (!(await FF.confirm({ title: 'Удалить навсегда?', text: `«${it.title || 'Без названия'}» и все его загруженные файлы будут удалены. Это нельзя отменить.`, ok: 'Удалить', danger: true }))) return;
        try { await FF.api('DELETE', '/api/items/' + it.id); FF.toast('Удалено', { type: 'ok' }); route(); } catch (e) { FF.toast(e.message, { type: 'error' }); }
    }

    function renderHome() {
        const st = S.state;
        const tiles = h('div.tiles', Object.keys(TYPES).map((k) => {
            const t = TYPES[k];
            return h('button.tile.t-' + k, { type: 'button', onclick: () => createItem(k) },
                h('span.tile-ic', FF.icon(t.icon, 26)),
                h('span.tile-t', t.label),
                h('span.tile-d', t.desc),
                h('span.tile-tag', FF.icon('send', 13), t.tag));
        }));

        const gitBox = h('div#gitBox.git-box');
        const list = h('div.items');
        const paintList = () => {
            FF.clear(list);
            const q = S.query.trim().toLowerCase();
            const items = st.items.filter((it) => (S.filter === 'all' || (S.filter === 'draft' && it.status !== 'published') || (S.filter === 'published' && it.status === 'published') || S.filter === it.type)
                && (!q || (it.title || '').toLowerCase().includes(q)));
            if (!items.length) {
                list.appendChild(h('div.empty', st.items.length ? 'Ничего не найдено' : 'Пока ничего нет. Выберите тип материала выше — и начнём.'));
                return;
            }
            items.forEach((it) => list.appendChild(itemRow(it)));
        };
        const filters = h('div.filters', [['all', 'Все'], ['published', 'Опубликованные'], ['draft', 'Черновики'], ['news', 'Новости'], ['doc', 'Документы'], ['gallery', 'Фото'], ['competition', 'Соревнования']].map(([k, l]) =>
            h('button.filter' + (S.filter === k ? '.on' : ''), { type: 'button', onclick: (e) => { S.filter = k; filters.querySelectorAll('.filter').forEach((b) => b.classList.remove('on')); e.currentTarget.classList.add('on'); paintList(); } }, l)));
        const search = h('input.input.search', { type: 'search', placeholder: 'Найти по названию', value: S.query, oninput: (e) => { S.query = e.target.value; paintList(); } });
        paintList();

        const notice = !st.installed ? h('div.banner.warn', FF.icon('warn', 18), h('div', h('b', 'Страницы сайта ещё не подготовлены. '), 'Запустите в папке сайта команду ', h('code', 'node admin/tools/install.js'), ' — она один раз добавит места для карточек.')) : null;
        mount(topbar(null),
            h('main.home',
                h('section.hero',
                    h('div', h('h1', 'Что хотите опубликовать?'), h('p', 'Выберите тип материала. Дальше — конструктор, а затем вы отметите, на какие страницы сайта он попадёт.')),
                    gitBox),
                notice, tiles,
                h('section.library',
                    h('div.library-head', h('h2', 'Мои материалы'), search),
                    filters, list)));
        loadGitBox(gitBox);
    }

    async function loadGitBox(box) {
        FF.clear(box);
        box.appendChild(h('span.muted', 'Проверяю, что не отправлено на сайт…'));
        try {
            const g = await FF.api('GET', '/api/git/status');
            if (!box.isConnected) return;
            FF.clear(box);
            if (g.error) { box.appendChild(h('span.muted', 'git: ' + g.error)); return; }
            const mine = g.files.filter((f) => f.mine);
            if (!mine.length) {
                box.appendChild(h('span.git-ok', FF.icon('check', 16), 'Всё отправлено на сайт'));
            } else {
                box.appendChild(h('div.git-pending', FF.icon('cloud', 18), h('div', h('b', `Не отправлено на сайт: ${mine.length} ${plural(mine.length, 'файл', 'файла', 'файлов')}`), h('span.muted', `ветка ${g.branch}`)),
                    h('button.btn.small.primary', { type: 'button', onclick: () => pushDialog('') }, 'Отправить на сайт…')));
            }
        } catch (e) { FF.clear(box); box.appendChild(h('span.muted', 'git недоступен')); }
    }

    function plural(n, a, b, c) { const m = n % 10, k = n % 100; return m === 1 && k !== 11 ? a : (m >= 2 && m <= 4 && (k < 10 || k >= 20) ? b : c); }

    /* ======================================================================
       Шаг 2. Конструктор
       ====================================================================== */
    function langBar() {
        const it = S.item;
        const wrap = h('div.lang-bar',
            h('div.lang-tabs', FF.LANGS.map(([k, short, full]) => {
                const c = B.completeness(it, k);
                const state = k === 'ru' ? 'full' : c >= 0.999 ? 'full' : c > 0 ? 'part' : 'none';
                return h('button.lang-tab' + (S.lang === k ? '.on' : ''), { type: 'button', title: full, onclick: () => switchLang(k) },
                    h('b', short), h('i.dot.' + state));
            })),
            S.lang === 'ru'
                ? h('span.lang-hint', 'Пишите на русском. Казахский и английский — по желанию, пустое покажется на русском.')
                : h('div.lang-tools', h('span.lang-hint', 'Перевод: ' + FF.LANGS.find((l) => l[0] === S.lang)[2] + '. Пустые поля покажутся на русском.'),
                    h('button.btn.small', { type: 'button', onclick: () => { const n = B.copyRuToEmpty(it, S.lang); FF.toast(n ? `Скопировано полей: ${n}` : 'Пустых полей нет', { type: 'ok' }); if (n) { markDirty(); renderEditorBody(); } } }, FF.icon('copy', 14), 'Скопировать русский в пустые')));
        return wrap;
    }

    async function switchLang(k) {
        if (S.lang === k) return;
        FF.RichText.flushAll();
        S.lang = k;
        renderEditor();
    }

    function renderEditor() {
        const it = S.item;
        const t = TYPES[it.type];
        const body = h('div#editorBody');
        const nextBtn = h('button.btn.primary', { type: 'button', onclick: toDest }, 'Далее — куда опубликовать', FF.icon('right', 16));
        mount(
            topbar('edit'),
            h('div.editor-sticky',
                h('div.editor-head',
                    h('div.editor-title', h('span.type-chip.t-' + it.type, FF.icon(t.icon, 14), t.label), h('span.muted', it.status === 'published' ? 'опубликовано' : 'черновик')),
                    langBar(),
                    h('div.editor-actions',
                        h('button.btn', { type: 'button', onclick: openPreview }, FF.icon('eye', 16), 'Предпросмотр'),
                        nextBtn)),
                FF.RichText.toolbar()),
            h('main.editor', body));
        renderEditorBody();
        FF.RichText.refresh();
    }

    async function toDest() {
        FF.RichText.flushAll();
        if (!FF.plain(S.item.title.ru)) { FF.toast('Сначала напишите заголовок на русском', { type: 'error' }); const el = document.querySelector('.title-input'); if (el) { S.lang = 'ru'; el.focus(); } return; }
        if (!(await flushSave())) return;
        go('#/dest/' + S.item.id);
    }

    function renderEditorBody() {
        const it = S.item;
        const body = document.getElementById('editorBody');
        FF.clear(body);
        const t = it.type;

        /* --- Основное --- */
        const title = triField(it.title, { cls: 'title-input', placeholder: t === 'gallery' ? 'Название альбома' : 'Заголовок', big: true });
        const main = h('section.card',
            h('h2.card-h', 'Основное'),
            h('label.field', h('span.field-label', t === 'gallery' ? 'Название альбома' : 'Заголовок'), title));

        const dateField = h('label.field.narrow', h('span.field-label', 'Дата'), h('input.input', { type: 'date', value: it.date || '', onchange: (e) => { it.date = e.target.value; markDirty(); } }));
        if (t === 'competition') {
            const place = triField(it.event.place, { placeholder: 'Например: Астана, ЛАСК Qazaqstan' });
            main.appendChild(h('div.grid2',
                h('label.field', h('span.field-label', 'Даты проведения'),
                    h('div.date-range', h('input.input', { type: 'date', value: it.event.from || '', onchange: (e) => { it.event.from = e.target.value; if (!it.event.to) it.event.to = ''; markDirty(); } }), h('span', '—'),
                        h('input.input', { type: 'date', value: it.event.to || '', onchange: (e) => { it.event.to = e.target.value; markDirty(); } }))),
                h('label.field', h('span.field-label', 'Место'), place)));
            main.appendChild(h('div.grid2',
                h('div.field', h('span.field-label', 'Статус'), FF.segmented(STATUS, it.event.status || 'none', (v) => { it.event.status = v; markDirty(); })),
                dateField));
            main.appendChild(h('div.grid2',
                h('label.field', h('span.field-label', 'Ссылка на регистрацию'), h('input.input', { type: 'text', value: it.event.regUrl || '', placeholder: 'https://… (необязательно)', list: 'site-pages', oninput: (e) => { it.event.regUrl = e.target.value.trim(); markDirty(); } })),
                h('label.field', h('span.field-label', 'Ссылка на результаты'), h('input.input', { type: 'text', value: it.event.resultsUrl || '', placeholder: 'https://… или /news20', list: 'site-pages', oninput: (e) => { it.event.resultsUrl = e.target.value.trim(); markDirty(); } }))));
        } else {
            main.appendChild(dateField);
        }

        if (t !== 'gallery') {
            const sum = triField(it.summary, { multiline: true, rows: 3, placeholder: 'Одно-два предложения для карточки на главной и в разделах' });
            const counter = h('span.counter');
            const paint = () => { const n = sum.value.length; counter.textContent = `${n} / 170`; counter.classList.toggle('over', n > 170); };
            sum.addEventListener('input', paint);
            paint();
            main.appendChild(h('label.field', h('span.field-label', 'Краткое описание для карточки'), sum, counter, h('span.field-hint', 'Если оставить пустым, возьмётся начало первого текста.')));
            main.appendChild(coverSection());
        }
        if (t === 'doc') {
            main.appendChild(h('div.field', h('span.field-label', 'Куда ведёт карточка документа'),
                FF.segmented([[false, 'На страницу документа'], [true, 'Сразу на файл']], !!it.options.directFile, (v) => { it.options.directFile = v === true || v === 'true'; markDirty(); }),
                h('span.field-hint', 'Страница документа показывает описание, PDF прямо на странице и кнопку «Скачать». «Сразу на файл» открывает PDF или скачивает файл.')));
        }
        body.appendChild(main);

        /* --- Содержание --- */
        const blocksCard = h('section.card', h('h2.card-h', t === 'gallery' ? 'Фото и видео' : 'Содержание'));
        const list = h('div#blocks.blocks');
        blocksCard.appendChild(list);
        renderBlocks(list);
        blocksCard.appendChild(h('div.palette-wrap', h('h3', 'Добавить блок'), palette((type) => addBlock(type), false)));
        body.appendChild(blocksCard);

        body.appendChild(h('datalist#site-pages', sitePages().map((p) => h('option', { value: p[0] }, p[1]))));
    }

    function sitePages() {
        const base = [['/', 'Главная'], ['/news', 'Новости'], ['/competitions', 'Соревнования'], ['/docs', 'Документы'], ['/media', 'Медиа'], ['/about', 'О нас']];
        (S.state.items || []).filter((i) => i.url).forEach((i) => base.push([i.url, i.title]));
        return base;
    }

    function triField(obj, o) {
        const lang = S.lang;
        const el = h(o.multiline ? 'textarea.input' : 'input.input', { type: o.multiline ? null : 'text', rows: o.multiline ? o.rows : null, spellcheck: 'true', class: (o.cls || '') + (o.big ? ' big' : '') });
        el.value = obj[lang] || '';
        el.placeholder = lang !== 'ru' && obj.ru ? obj.ru : (o.placeholder || '');
        el.classList.toggle('ph-source', lang !== 'ru' && !!obj.ru);
        el.addEventListener('input', () => { obj[lang] = el.value; markDirty(); });
        return el;
    }

    /* --- Обложка с выбором главной части кадра --- */
    function coverSection() {
        const it = S.item;
        const box = h('div.field.cover-field', h('span.field-label', it.type === 'doc' ? 'Обложка (превью документа)' : 'Обложка'));
        const upload = (files) => B.runImages(files, ctx, 'Загрузка обложки', async (f) => {
            it.cover = Object.assign(await FF.Media.cover(f, it.id, { x: 50, y: 50 }), { focus: { x: 50, y: 50 } });
            renderEditorBody();
        });
        if (!it.cover) {
            box.appendChild(B.dropzone({ icon: 'image', title: 'Перетащите фото или нажмите, чтобы выбрать', sub: 'Показывается на карточках и вверху страницы. Лучше горизонтальное фото.', accept: 'image/*', onFiles: upload }));
            if (it.type === 'doc') {
                const pdf = firstPdf();
                if (pdf) box.appendChild(h('button.btn.small', { type: 'button', onclick: async () => { try { await coverFromPdfUrl(pdf.src); renderEditorBody(); } catch (e) { FF.toast('Не получилось сделать обложку из PDF: ' + e.message, { type: 'error' }); } } }, FF.icon('file', 15), 'Сделать из первой страницы PDF'));
            }
            return box;
        }
        const c = it.cover;
        const marker = h('i.focus-dot', { style: { left: c.focus.x + '%', top: c.focus.y + '%' } });
        const big = h('div.cover-pick', h('img', { src: c.full, alt: '' }), marker);
        const card = h('img.cover-card', { src: c.card, alt: '' });
        let timer = null;
        big.addEventListener('click', (e) => {
            const r = big.getBoundingClientRect();
            c.focus = { x: Math.round((e.clientX - r.left) / r.width * 100), y: Math.round((e.clientY - r.top) / r.height * 100) };
            marker.style.left = c.focus.x + '%'; marker.style.top = c.focus.y + '%';
            clearTimeout(timer);
            timer = setTimeout(async () => {
                try {
                    const n = await FF.Media.recard(c, it.id, c.focus);
                    Object.assign(c, n);
                    card.src = c.card;
                    markDirty();
                } catch (err) { FF.toast(err.message, { type: 'error' }); }
            }, 500);
        });
        box.appendChild(h('div.cover-wrap',
            h('div', big, h('span.field-hint', 'Кликните по фото, чтобы выбрать главную часть кадра: карточка обрежется вокруг этой точки.')),
            h('div.cover-side', h('span.field-label', 'Так на карточке'), card,
                h('div.row-btns2',
                    B.dropzone({ compact: true, icon: 'upload', title: 'Заменить', accept: 'image/*', onFiles: upload }),
                    h('button.btn.small.ghost', { type: 'button', onclick: () => { it.cover = null; markDirty(); renderEditorBody(); } }, FF.icon('trash', 15), 'Убрать')))));
        return box;
    }

    function firstPdf() {
        for (const b of S.item.blocks) if (b.type === 'file') for (const f of b.files) if (f.ext === 'pdf') return f;
        return null;
    }

    async function coverFromPdfUrl(src) {
        const pr = B.progress('Делаю обложку из PDF…');
        try {
            const blob = await (await fetch(src)).blob();
            S.item.cover = Object.assign(await FF.Media.pdfCover(blob, S.item.id), { focus: { x: 50, y: 12 } });
            markDirty();
        } finally { pr.done(); }
    }

    async function autoPdfCover(file) {
        const it = S.item;
        if (it.type !== 'doc' || it.cover) return;
        try {
            const pr = B.progress('Делаю обложку из первой страницы PDF…');
            try {
                it.cover = Object.assign(await FF.Media.pdfCover(file, it.id), { focus: { x: 50, y: 12 } });
            } finally { pr.done(); }
            markDirty();
            const field = document.querySelector('.cover-field');
            if (field) field.replaceWith(coverSection());
            FF.toast('Обложка сделана из первой страницы PDF. Её можно заменить.', { type: 'ok' });
        } catch (e) {
            console.warn('Обложка из PDF не создана:', e);
            FF.toast('Обложку из PDF сделать не удалось — загрузите её вручную.', { type: 'info' });
        }
    }

    /* --- Блоки --- */
    function renderBlocks(list) {
        FF.clear(list);
        const it = S.item;
        if (!it.blocks.length) list.appendChild(h('div.empty.small', 'Блоков пока нет. Добавьте первый ниже.'));
        it.blocks.forEach((b, i) => {
            list.appendChild(insertPoint(i));
            list.appendChild(blockCard(b, i));
        });
        if (it.blocks.length) list.appendChild(insertPoint(it.blocks.length));
        setupBlockDnD(list);
    }

    function insertPoint(index) {
        const btn = h('button.insert-btn', { type: 'button', title: 'Добавить блок сюда' }, FF.icon('plus', 15));
        const wrap = h('div.insert', { dataset: { index: String(index) } }, h('span.insert-line'), btn, h('span.insert-line'));
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const pop = h('div.palette-pop', palette((type) => { pop.remove(); addBlock(type, index); }, true));
            document.body.appendChild(pop);
            const r = btn.getBoundingClientRect();
            const w = pop.offsetWidth;
            pop.style.top = (r.bottom + window.scrollY + 8) + 'px';
            pop.style.left = Math.max(10, Math.min(r.left + window.scrollX - w / 2, window.innerWidth - w - 14)) + 'px';
            const off = (ev) => { if (!pop.contains(ev.target)) { pop.remove(); document.removeEventListener('mousedown', off, true); } };
            setTimeout(() => document.addEventListener('mousedown', off, true), 0);
        });
        return wrap;
    }

    function palette(onPick, compact) {
        const types = B.paletteFor(S.item.type);
        return h('div.palette' + (compact ? '.compact' : ''), types.map((k) => {
            const t = B.types[k];
            return h('button.pal-item', { type: 'button', title: t.hint, onclick: () => onPick(k) }, FF.icon(t.icon, compact ? 18 : 22), h('b', t.label), compact ? null : h('span', t.hint));
        }));
    }

    function addBlock(type, index) {
        FF.RichText.flushAll();
        const b = B.create(type);
        const at = typeof index === 'number' ? index : S.item.blocks.length;
        S.item.blocks.splice(at, 0, b);
        markDirty();
        const list = document.getElementById('blocks');
        renderBlocks(list);
        const el = list.querySelector(`[data-id="${b.id}"]`);
        if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); const ed = el.querySelector('.rt,input.input,textarea'); if (ed) setTimeout(() => ed.focus({ preventScroll: true }), 300); }
    }

    function blockCard(b, i) {
        const T = B.types[b.type];
        const body = h('div.block-body');
        const bctx = Object.create(ctx);
        bctx.refresh = () => { FF.clear(body); body.appendChild(T.editor(b, bctx)); };
        bctx.refresh();
        const it = S.item;
        const move = (d) => {
            FF.RichText.flushAll();
            const j = i + d; if (j < 0 || j >= it.blocks.length) return;
            [it.blocks[i], it.blocks[j]] = [it.blocks[j], it.blocks[i]];
            markDirty(); renderBlocks(document.getElementById('blocks'));
            const el = document.querySelector(`[data-id="${b.id}"]`); if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        };
        const dup = () => {
            FF.RichText.flushAll();
            const c = JSON.parse(JSON.stringify(b));
            c.id = FF.uid('b');
            it.blocks.splice(i + 1, 0, c);
            markDirty(); renderBlocks(document.getElementById('blocks'));
        };
        const del = () => {
            FF.RichText.flushAll();
            const [rm] = it.blocks.splice(i, 1);
            markDirty(); renderBlocks(document.getElementById('blocks'));
            FF.toast('Блок удалён', { action: { label: 'Вернуть', fn: () => { it.blocks.splice(i, 0, rm); markDirty(); renderBlocks(document.getElementById('blocks')); } }, ms: 6000 });
        };
        const card = h('section.block', { dataset: { id: b.id, type: b.type } },
            h('header.block-head',
                h('span.drag', { title: 'Перетащить' }, FF.icon('drag', 16)),
                h('span.block-type', FF.icon(T.icon, 16), T.label),
                h('div.block-tools',
                    h('button.icon-btn', { type: 'button', title: 'Выше', disabled: i === 0, onclick: () => move(-1) }, FF.icon('up', 16)),
                    h('button.icon-btn', { type: 'button', title: 'Ниже', disabled: i === it.blocks.length - 1, onclick: () => move(1) }, FF.icon('down', 16)),
                    h('button.icon-btn', { type: 'button', title: 'Дублировать', onclick: dup }, FF.icon('copy', 16)),
                    h('button.icon-btn.danger', { type: 'button', title: 'Удалить блок', onclick: del }, FF.icon('trash', 16)))),
            body);
        return card;
    }

    /* Перетаскивание блоков за «ручку» */
    function setupBlockDnD(list) {
        let from = -1;
        list.querySelectorAll('.block').forEach((blk, i) => {
            const handle = blk.querySelector('.drag');
            handle.addEventListener('mousedown', () => { blk.draggable = true; });
            blk.addEventListener('dragstart', (e) => {
                if (!blk.draggable || e.target !== blk) return;
                from = i; blk.classList.add('dragging');
                e.dataTransfer.effectAllowed = 'move';
                try { e.dataTransfer.setData('text/plain', 'block'); } catch (x) { /* не критично */ }
            });
            blk.addEventListener('dragend', () => { blk.draggable = false; blk.classList.remove('dragging'); list.querySelectorAll('.drop-before,.drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after')); from = -1; });
            blk.addEventListener('dragover', (e) => {
                if (from < 0) return;
                e.preventDefault();
                const r = blk.getBoundingClientRect();
                const after = e.clientY > r.top + r.height / 2;
                blk.classList.toggle('drop-after', after); blk.classList.toggle('drop-before', !after);
            });
            blk.addEventListener('dragleave', () => blk.classList.remove('drop-before', 'drop-after'));
            blk.addEventListener('drop', (e) => {
                if (from < 0) return;
                e.preventDefault();
                const r = blk.getBoundingClientRect();
                let to = e.clientY > r.top + r.height / 2 ? i + 1 : i;
                const [m] = S.item.blocks.splice(from, 1);
                if (to > from) to--;
                S.item.blocks.splice(to, 0, m);
                from = -1;
                markDirty(); renderBlocks(list);
            });
        });
    }

    /* Фото, добавленные вставкой или перетаскиванием на страницу */
    async function addImages(files, afterBlock) {
        const it = S.item;
        if (!it) return;
        let at = it.blocks.length;
        if (afterBlock) { const k = it.blocks.indexOf(afterBlock); if (k >= 0) at = k + 1; }
        const results = [];
        await B.runImages(files, ctx, 'Загрузка фото', async (f) => { results.push(await FF.Media.image(f, it.id)); });
        if (!results.length) return;
        FF.RichText.flushAll();
        if (results.length === 1 && it.type !== 'gallery') {
            const b = B.create('image'); Object.assign(b, results[0]);
            it.blocks.splice(at, 0, b);
        } else {
            let g = it.type === 'gallery' ? it.blocks.find((b) => b.type === 'gallery') : null;
            if (!g) { g = B.create('gallery'); it.blocks.splice(at, 0, g); }
            results.forEach((r) => g.items.push({ src: r.src, th: r.th, w: r.w, h: r.h, caption: FF.tri() }));
        }
        markDirty();
        const list = document.getElementById('blocks');
        if (list) renderBlocks(list);
    }

    /* Вставка и перетаскивание вне полей: фото -> блоки, текст -> новый текстовый блок */
    document.addEventListener('paste', (e) => {
        if (S.route.name !== 'edit' || !S.item) return;
        const t = e.target;
        if (t.closest && t.closest('input,textarea,select,[contenteditable="true"]')) return;
        const cd = e.clipboardData;
        if (!cd) return;
        const files = Array.from(cd.files || []).filter((f) => /^image\//.test(f.type));
        if (files.length) { e.preventDefault(); addImages(files); return; }
        const html = cd.getData('text/html'), text = cd.getData('text/plain');
        if (!(html || text).trim()) return;
        e.preventDefault();
        const b = B.create('text');
        b.html[S.lang] = html && html.trim() ? FF.Sanitize.clean(html, { mode: 'paste', wrap: true }) : FF.Sanitize.fromPlain(text, { messenger: FF.Sanitize.looksLikeMessenger(text) });
        S.item.blocks.push(b);
        markDirty();
        renderBlocks(document.getElementById('blocks'));
        FF.toast('Текст вставлен новым блоком', { type: 'ok' });
    });

    ['dragover', 'drop'].forEach((ev) => document.addEventListener(ev, (e) => {
        if (S.route.name !== 'edit') return;
        const hasFiles = e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
        if (!hasFiles) return;
        e.preventDefault();                                 // браузер не должен открывать файл вместо загрузки
        if (ev === 'drop' && !e.target.closest('.dropzone,.rt')) {
            const files = Array.from(e.dataTransfer.files).filter((f) => /^image\//.test(f.type));
            if (files.length) addImages(files);
        }
    }));

    /* --- Предпросмотр --- */
    async function openPreview() {
        if (!(await flushSave())) return;
        const frame = h('iframe.preview-frame', { src: '/preview/' + S.item.id, title: 'Предпросмотр' });
        const m = FF.modal({ title: 'Предпросмотр страницы', wide: true });
        m.body.classList.add('flush');
        const bar = h('div.preview-bar',
            FF.segmented([['d', 'Компьютер'], ['m', 'Телефон']], 'd', (v) => { frame.classList.toggle('phone', v === 'm'); }),
            h('a.btn.small', { href: '/preview/' + S.item.id, target: '_blank', rel: 'noopener' }, FF.icon('ext', 14), 'В новой вкладке'),
            h('span.muted', 'Язык переключается кнопкой RU в самой странице.'));
        m.body.appendChild(bar);
        m.body.appendChild(h('div.preview-stage', frame));
    }

    /* ======================================================================
       Шаг 3. Куда опубликовать
       ====================================================================== */
    function hasMedia(it) {
        return it.blocks.some((b) => (b.type === 'image' && b.src) || (b.type === 'split' && b.src) || (b.type === 'gallery' && b.items.length) || (b.type === 'video' && (b.url || b.src)));
    }

    function destOrder(type) { return S.state.allowed[type]; }

    async function renderDest() {
        const it = S.item;
        const t = TYPES[it.type];
        const required = S.state.required[it.type] || [];
        const hasPage = it.type !== 'gallery' && !it.options.directFile;

        if ((hasPage || it.type === 'gallery') && !it.slug) {
            try { it.slug = (await FF.api('GET', `/api/slug?title=${encodeURIComponent(FF.plain(it.title.ru))}&id=${it.id}`)).slug; markDirty(); } catch (e) { /* адрес можно задать вручную */ }
        }

        const tabs = h('div.seg.preview-tabs');
        const frameBox = h('div.dest-frame');
        const note = h('p.muted.small', '');
        let currentTab = null;

        const showTab = async (key) => {
            currentTab = key;
            tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === key));
            FF.clear(frameBox);
            await flushSave();
            const src = key === 'page' ? `/preview/${it.id}` : `/preview-page/${DEST[key].host}/${it.id}#cms-${it.id}`;
            const f = h('iframe.dest-iframe', { src, title: 'Предпросмотр' });
            frameBox.appendChild(f);
            note.textContent = key === 'page' ? 'Так выглядит отдельная страница материала.' : `Так материал выглядит на странице «${DEST[key].title.replace(/Страница |«|»/g, '')}». Рамка — окно сайта, листайте внутри.`;
        };
        const refreshTabs = () => {
            FF.clear(tabs);
            const keys = [];
            if (hasPage) keys.push(['page', 'Страница материала']);
            destOrder(it.type).filter((k) => it.dest[k]).forEach((k) => keys.push([k, DEST[k].title.replace('Страница ', '')]));
            keys.forEach(([k, l]) => tabs.appendChild(h('button', { type: 'button', dataset: { v: k }, onclick: () => showTab(k) }, l)));
            if (!keys.length) { FF.clear(frameBox); frameBox.appendChild(h('div.empty', 'Отметьте хотя бы одну страницу слева')); return; }
            if (!keys.some(([k]) => k === currentTab)) showTab(keys[0][0]); else showTab(currentTab);
        };

        const tiles = h('div.dest-list', destOrder(it.type).map((k) => {
            const d = DEST[k];
            const locked = required.includes(k);
            const noMedia = k === 'media' && it.type !== 'gallery' && !hasMedia(it);
            const input = h('input', { type: 'checkbox', checked: !!it.dest[k] || locked, disabled: locked || noMedia, onchange: (e) => { it.dest[k] = e.target.checked; markDirty(); card.classList.toggle('on', e.target.checked); refreshTabs(); } });
            const card = h('label.dest' + (it.dest[k] || locked ? '.on' : '') + (noMedia ? '.off' : ''),
                input, h('span.dest-ic', FF.icon(d.icon, 22)),
                h('span.dest-t', h('b', d.title), h('span', d.sub(it.type)), noMedia ? h('em', 'В материале нет фото и видео — добавьте их на шаге «Содержание»') : (locked ? h('em', 'Обязательно для этого типа') : null)),
                h('span.dest-check', FF.icon('check', 16)));
            if (locked) it.dest[k] = true;
            return card;
        }));

        let slugBox = null;
        if (hasPage) {
            const url = h('span.slug-url');
            const status = h('span.slug-status');
            const input = h('input.input', { type: 'text', value: it.slug || '', spellcheck: 'false' });
            const base = (S.state.config.siteUrl || '').replace(/\/$/, '');
            const paint = async () => {
                const v = input.value.trim().toLowerCase();
                url.textContent = `${base}/p/${v}`;
                if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v)) { status.className = 'slug-status bad'; status.textContent = 'Только латиница, цифры и дефис'; return; }
                try {
                    const r = await FF.api('GET', `/api/slug?title=x&id=${it.id}&check=${encodeURIComponent(v)}`);
                    status.className = 'slug-status ' + (r.taken ? 'bad' : 'ok');
                    status.textContent = r.taken ? 'Этот адрес уже занят' : 'Адрес свободен';
                } catch (e) { status.textContent = ''; }
            };
            const upd = FF.debounce(paint, 400);
            input.addEventListener('input', () => { it.slug = input.value.trim().toLowerCase(); markDirty(); upd(); });
            const regen = h('button.btn.small', { type: 'button', onclick: async () => {
                const r = await FF.api('GET', `/api/slug?title=${encodeURIComponent(FF.plain(it.title.ru))}&id=${it.id}`);
                it.slug = r.slug; input.value = r.slug; markDirty(); paint();
            } }, 'Из заголовка');
            paint();
            slugBox = h('section.card', h('h2.card-h', 'Адрес страницы'), h('div.slug-row', h('span.slug-pre', '/p/'), input, regen), url, status,
                h('span.field-hint', 'Адрес можно менять, пока материал не опубликован: потом старые ссылки перестанут работать.'));
        }

        mount(topbar('dest'),
            h('main.dest-page',
                h('div.dest-left',
                    h('section.card', h('h2.card-h', 'Куда опубликовать «' + (FF.plain(it.title.ru) || 'без названия') + '»'),
                        h('p.muted', `Для типа «${t.label}» подходят только эти страницы. Можно выбрать несколько.`), tiles),
                    slugBox,
                    h('div.nav-row', h('a.btn', { href: '#/edit/' + it.id }, FF.icon('left', 16), 'Назад к содержанию'),
                        h('button.btn.primary', { type: 'button', onclick: toPublish }, 'Далее — публикация', FF.icon('right', 16)))),
                h('div.dest-right', h('section.card.sticky', h('h2.card-h', 'Предпросмотр'), tabs, frameBox, note))));
        refreshTabs();
    }

    async function toPublish() {
        const it = S.item;
        if (!Object.keys(it.dest).some((k) => it.dest[k])) { FF.toast('Отметьте хотя бы одну страницу', { type: 'error' }); return; }
        if (!(await flushSave())) return;
        go('#/publish/' + it.id);
    }

    /* ======================================================================
       Шаг 4. Публикация
       ====================================================================== */
    async function renderPublish() {
        const it = S.item;
        const t = TYPES[it.type];
        const checkBox = h('div.checks');
        const out = h('div#publishOut');
        let canPublish = true;

        mount(topbar('publish'), h('main.publish-page', h('section.card', h('h2.card-h', 'Проверка'), h('div.muted', 'Проверяю материал…'))));

        let check;
        try { check = await FF.api('POST', `/api/items/${it.id}/validate`); } catch (e) { FF.toast(e.message, { type: 'error' }); return; }
        if (check.slug && !it.slug) it.slug = check.slug;
        canPublish = !check.errors.length;
        check.errors.forEach((m) => checkBox.appendChild(h('div.check.bad', FF.icon('x', 16), m)));
        check.warnings.forEach((m) => checkBox.appendChild(h('div.check.warn', FF.icon('warn', 16), m)));
        if (!check.errors.length && !check.warnings.length) checkBox.appendChild(h('div.check.ok', FF.icon('check', 16), 'Всё в порядке'));

        const lines = [];
        const base = (S.state.config.siteUrl || '').replace(/\/$/, '');
        if (it.type !== 'gallery' && !it.options.directFile) lines.push(['Страница материала', `${base}/p/${it.slug}`]);
        destOrder(it.type).filter((k) => it.dest[k]).forEach((k) => lines.push([DEST[k].title, DEST[k].sub(it.type)]));

        const publishBtn = h('button.btn.primary.big', { type: 'button', disabled: !canPublish, onclick: () => doPublish() }, FF.icon('send', 18), it.status === 'published' ? 'Обновить на сайте' : 'Опубликовать');
        const cover = it.cover ? h('img.sum-cover', { src: it.cover.card || it.cover.full, alt: '' }) : h('div.sum-cover.ph', FF.icon(t.icon, 28));

        const doPublish = async () => {
            publishBtn.disabled = true;
            publishBtn.classList.add('loading');
            try {
                const r = await FF.api('POST', `/api/items/${it.id}/publish`);
                it.status = 'published';
                FF.clear(out);
                out.appendChild(buildResult(r));
                out.scrollIntoView({ behavior: 'smooth', block: 'start' });
                publishBtn.textContent = 'Опубликовано';
            } catch (e) {
                publishBtn.disabled = false;
                if (e.data && e.data.errors) { FF.toast(e.data.errors.join(' '), { type: 'error' }); } else FF.toast(e.message, { type: 'error' });
            } finally { publishBtn.classList.remove('loading'); }
        };

        mount(topbar('publish'),
            h('main.publish-page',
                h('section.card.summary',
                    cover,
                    h('div.sum-main', h('span.type-chip.t-' + it.type, t.label), h('h2', FF.plain(it.title.ru) || 'Без названия'), h('span.muted', FF.fmtDate(it.date)))),
                h('section.card', h('h2.card-h', 'Что произойдёт'),
                    h('ul.will', lines.map(([a, b2]) => h('li', h('b', a), h('span', b2)))),
                    check.files && check.files.count ? h('p.hint', `Загруженных файлов: ${check.files.count}, общий размер ${FF.fmtBytes(check.files.bytes)}. Лишние файлы, на которые материал больше не ссылается, удалятся при публикации.`) : null),
                h('section.card', h('h2.card-h', 'Проверка'), checkBox),
                h('div.nav-row', h('a.btn', { href: '#/dest/' + it.id }, FF.icon('left', 16), 'Назад'), publishBtn),
                out));
    }

    function buildResult(r) {
        const wrap = h('section.card.result');
        wrap.appendChild(h('div.result-head', h('span.result-ic', FF.icon('check', 22)), h('div', h('h2', 'Готово: собрано на этом компьютере'),
            h('p.muted', 'Чтобы материал появился на сайте для посетителей, отправьте изменения. Это следующий шаг.'))));
        if (r.warnings && r.warnings.length) r.warnings.forEach((w) => wrap.appendChild(h('div.check.warn', FF.icon('warn', 16), w)));
        const links = h('div.result-links');
        if (r.url) links.appendChild(h('a.btn.small', { href: r.url, target: '_blank', rel: 'noopener' }, FF.icon('ext', 14), 'Открыть страницу (локально)'));
        links.appendChild(h('a.btn.small', { href: '/', target: '_blank', rel: 'noopener' }, FF.icon('home', 14), 'Главная (локально)'));
        wrap.appendChild(links);
        const gitHost = h('div.git-host');
        wrap.appendChild(gitHost);
        renderPushPanel(gitHost, `Публикация: ${FF.plain(S.item.title.ru).slice(0, 80)}`);
        return wrap;
    }

    /* ======================================================================
       Отправка на сайт (git)
       ====================================================================== */
    async function renderPushPanel(host, defaultMessage) {
        FF.clear(host);
        host.appendChild(h('h3', 'Отправка на сайт'));
        const body = h('div.push-body', h('span.muted', 'Смотрю, что изменилось…'));
        host.appendChild(body);
        let g;
        try { g = await FF.api('GET', '/api/git/status'); } catch (e) { FF.clear(body); body.appendChild(h('span.muted', 'Не удалось проверить git: ' + e.message)); return; }
        FF.clear(body);
        if (g.error) { body.appendChild(h('div.check.bad', FF.icon('x', 16), g.error)); return; }
        const mine = g.files.filter((f) => f.mine);
        const other = g.files.filter((f) => !f.mine);
        if (!mine.length && !other.length) { body.appendChild(h('div.check.ok', FF.icon('check', 16), 'Все изменения уже отправлены.')); return; }

        const checks = new Map();
        const row = (f) => {
            const cb = h('input', { type: 'checkbox', checked: f.mine });
            checks.set(f.path, cb);
            return h('label.file-line', cb, h('span.fk.' + f.kind, { new: 'новый', deleted: 'удалён', changed: 'изменён' }[f.kind]), h('span.fp', f.path));
        };
        body.appendChild(h('p.muted', `Ветка «${g.branch}». Будут отправлены отмеченные файлы:`));
        const list = h('div.file-list', mine.map(row));
        body.appendChild(list);
        if (other.length) {
            body.appendChild(h('details.other', h('summary', `Другие изменения в проекте (${other.length}) — не относятся к публикации, по умолчанию не отправляются`), h('div.file-list', other.map(row))));
        }
        const msg = h('input.input', { type: 'text', value: defaultMessage || 'Публикация из админки' });
        const btn = h('button.btn.primary', { type: 'button' }, FF.icon('cloud', 16), 'Отправить на сайт');
        const log = h('div.push-log');
        body.appendChild(FF.field('Название изменения (для истории)', msg));
        body.appendChild(btn);
        body.appendChild(log);

        btn.addEventListener('click', async () => {
            const paths = [...checks.entries()].filter(([, cb]) => cb.checked).map(([p]) => p);
            if (!paths.length) { FF.toast('Нечего отправлять: ничего не отмечено', { type: 'error' }); return; }
            btn.disabled = true; btn.classList.add('loading');
            FF.clear(log);
            log.appendChild(h('div.muted', 'Отправляю… Файлы с фото и видео могут грузиться пару минут.'));
            try {
                const r = await FF.api('POST', '/api/git/push', { paths, message: msg.value || 'Публикация из админки' });
                FF.clear(log);
                r.log.forEach((s) => log.appendChild(h('div.log-step' + (s.ok ? '.ok' : '.bad'), FF.icon(s.ok ? 'check' : 'x', 14), s.title)));
                log.appendChild(h('div.check.ok', FF.icon('check', 16), 'Отправлено на GitHub. Сайт обновится после автоматической сборки.'));
                watchDeploy(log, r.sha);
                btn.textContent = 'Отправлено';
            } catch (e) {
                FF.clear(log);
                const d = e.data;
                if (d && d.log) d.log.forEach((s) => { log.appendChild(h('div.log-step' + (s.ok ? '.ok' : '.bad'), FF.icon(s.ok ? 'check' : 'x', 14), s.title, s.ok ? null : h('pre', s.text))); });
                log.appendChild(h('div.check.bad', FF.icon('x', 16), d && d.conflict ? 'Конфликт с изменениями на GitHub. Слияние отменено, ничего не потеряно. Попросите помощника объединить изменения.' : 'Отправка не удалась: ' + e.message));
                btn.disabled = false;
            } finally { btn.classList.remove('loading'); }
        });
    }

    async function watchDeploy(log, sha) {
        const line = h('div.deploy', h('span.spin'), h('span', 'Жду, пока Vercel соберёт сайт…'));
        log.appendChild(line);
        const labels = { pending: 'Vercel принял изменения…', queued: 'В очереди на сборку…', in_progress: 'Идёт сборка сайта…' };
        for (let i = 0; i < 45; i++) {
            await new Promise((r) => setTimeout(r, 6000));
            if (!line.isConnected) return;
            let d;
            try { d = await FF.api('GET', '/api/deploy?sha=' + sha); } catch (e) { continue; }
            if (d.state === 'success') {
                FF.clear(line); line.className = 'deploy ok';
                line.appendChild(FF.icon('check', 16));
                line.appendChild(h('span', 'Сайт обновлён на Vercel. '));
                if (d.url) line.appendChild(h('a', { href: d.url, target: '_blank', rel: 'noopener' }, 'Открыть сборку'));
                return;
            }
            if (d.state === 'failure' || d.state === 'error') {
                FF.clear(line); line.className = 'deploy bad';
                line.appendChild(FF.icon('x', 16)); line.appendChild(h('span', 'Сборка на Vercel завершилась с ошибкой. Откройте проект на vercel.com → Deployments.'));
                return;
            }
            if (d.state !== 'unknown' && d.state !== 'none') line.querySelector('span:last-child').textContent = labels[d.state] || 'Идёт сборка сайта…';
        }
        FF.clear(line); line.className = 'deploy';
        line.appendChild(h('span.muted', 'Статус сборки не удалось получить. Загляните на vercel.com → Deployments.'));
    }

    function pushDialog(msg) {
        const m = FF.modal({ title: 'Отправка на сайт', wide: true });
        const host = h('div.git-host');
        m.body.appendChild(host);
        renderPushPanel(host, msg || 'Обновление сайта');
    }

    /* ======================================================================
       Старт
       ====================================================================== */
    route();
})();
