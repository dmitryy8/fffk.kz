'use strict';
/* Модель материала: типы, допустимые места публикации, проверки, нормализация. */

const LANGS = ['ru', 'kz', 'en'];

/* Куда какой материал можно отправить.
   home        — главная (index.html): лента новостей или лента документов
   news        — страница «Новости»
   competitions— страница «Соревнования»
   docs        — страница «Документы»
   media       — страница «Медиа» (галерея)
   Правило «фото для галереи нельзя отправить в соревнования» живёт здесь. */
const ALLOWED = {
    news: ['home', 'news', 'competitions', 'media'],
    competition: ['competitions', 'home', 'news', 'media'],
    doc: ['docs', 'home'],
    gallery: ['media', 'home', 'news'],
};

/* Обязательные места: без них материал просто некуда положить */
const REQUIRED = {
    gallery: ['media'],
};

/* Тип -> есть ли у него собственная страница по умолчанию */
const HAS_PAGE = { news: true, competition: true, doc: true, gallery: false };

const BLOCK_TYPES = [
    'text', 'heading', 'image', 'split', 'gallery', 'video', 'file',
    'quote', 'callout', 'buttons', 'table', 'divider', 'html',
];

const COLLECTION_FOLDERS = ['images/cms', 'videos/cms', 'files/cms'];

/* ---------- Транслитерация для адреса страницы ---------- */
const TR = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
    н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
    ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
    ә: 'a', ғ: 'g', қ: 'k', ң: 'n', ө: 'o', ұ: 'u', ү: 'u', һ: 'h', і: 'i',
};

function slugify(str) {
    let out = '';
    for (const ch of String(str || '').toLowerCase()) {
        if (TR[ch] !== undefined) out += TR[ch];
        else if (/[a-z0-9]/.test(ch)) out += ch;
        else out += '-';
    }
    return out.replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 60).replace(/-$/, '');
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ID_RE = /^[a-z]{3,12}-\d{8}-[a-z0-9]{4}$/;

function genId(type) {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    const rnd = Math.random().toString(36).slice(2, 6).padEnd(4, '0');
    return `${type.slice(0, 4)}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${rnd}`;
}

function today() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/* ---------- Пустой материал ---------- */
function tri() { return { ru: '', kz: '', en: '' }; }

function newItem(type) {
    const id = genId(type);
    const item = {
        v: 1,
        id,
        type,
        status: 'draft',
        slug: '',
        date: today(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        publishedAt: null,
        title: tri(),
        summary: tri(),
        cover: null,
        blocks: [],
        dest: {},
        options: { page: HAS_PAGE[type], directFile: false },
        event: { from: '', to: '', place: tri(), status: 'none', regUrl: '', resultsUrl: '' },
    };
    for (const d of REQUIRED[type] || []) item.dest[d] = true;
    if (type === 'news') item.dest.news = true;
    if (type === 'competition') item.dest.competitions = true;
    if (type === 'doc') item.dest.docs = true;
    return item;
}

/* ---------- Нормализация того, что прислал браузер ---------- */
function str(v, max = 20000) { return typeof v === 'string' ? v.slice(0, max) : ''; }

function triOf(v, max) {
    const o = tri();
    if (v && typeof v === 'object') for (const l of LANGS) o[l] = str(v[l], max);
    else if (typeof v === 'string') o.ru = str(v, max);
    return o;
}

function normalizeItem(raw, prev) {
    if (!raw || typeof raw !== 'object') throw new Error('Пустой материал');
    const type = raw.type;
    if (!ALLOWED[type]) throw new Error('Неизвестный тип материала');
    if (!ID_RE.test(raw.id || '')) throw new Error('Неверный идентификатор');

    const base = newItem(type);
    const it = Object.assign(base, {
        id: raw.id,
        status: raw.status === 'published' ? 'published' : 'draft',
        slug: str(raw.slug, 80).toLowerCase(),
        date: /^\d{4}-\d{2}-\d{2}$/.test(raw.date || '') ? raw.date : today(),
        createdAt: str(raw.createdAt, 40) || base.createdAt,
        updatedAt: new Date().toISOString(),
        publishedAt: raw.publishedAt || null,
        title: triOf(raw.title, 300),
        summary: triOf(raw.summary, 600),
    });
    if (prev) { it.createdAt = prev.createdAt || it.createdAt; }

    const c = raw.cover;
    it.cover = c && typeof c === 'object' && str(c.full, 300)
        ? {
            full: str(c.full, 300), card: str(c.card, 300) || str(c.full, 300),
            w: +c.w || 0, h: +c.h || 0, cw: +c.cw || 0, ch: +c.ch || 0,
            focus: { x: clamp(c.focus && c.focus.x, 0, 100, 50), y: clamp(c.focus && c.focus.y, 0, 100, 50) },
        }
        : null;

    it.blocks = (Array.isArray(raw.blocks) ? raw.blocks : [])
        .filter((b) => b && BLOCK_TYPES.includes(b.type))
        .slice(0, 300)
        .map((b, i) => Object.assign({}, b, { id: str(b.id, 24) || 'b' + i }));

    it.dest = {};
    for (const d of ALLOWED[type]) if (raw.dest && raw.dest[d]) it.dest[d] = true;
    for (const d of REQUIRED[type] || []) it.dest[d] = true;

    const o = raw.options || {};
    const direct = !!o.directFile && type === 'doc';
    it.options = { page: HAS_PAGE[type] && !direct, directFile: direct };

    const e = raw.event || {};
    it.event = {
        from: /^\d{4}-\d{2}-\d{2}$/.test(e.from || '') ? e.from : '',
        to: /^\d{4}-\d{2}-\d{2}$/.test(e.to || '') ? e.to : '',
        place: triOf(e.place, 200),
        status: ['none', 'upcoming', 'live', 'finished'].includes(e.status) ? e.status : 'none',
        regUrl: safeUrl(e.regUrl),
        resultsUrl: safeUrl(e.resultsUrl),
    };
    return it;
}

function clamp(v, a, b, d) { v = parseFloat(v); return Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d; }

function safeUrl(u) {
    u = str(u, 600).trim();
    if (!u) return '';
    if (/^(https?:\/\/|mailto:|tel:|\/|#)/i.test(u)) return u;
    if (/^[\w.-]+\.[a-z]{2,}([/?#]|$)/i.test(u)) return 'https://' + u;
    return '';
}

/* ---------- Какие файлы использует материал ---------- */
function collectFiles(item) {
    const set = new Set();
    const re = /^\/(images|videos|files)\/cms\//;
    (function walk(v) {
        if (typeof v === 'string') { if (re.test(v)) set.add(v.split('#')[0].split('?')[0]); }
        else if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    })(item);
    // файлы могут быть вставлены внутрь HTML текстов
    const html = JSON.stringify(item).match(/\/(?:images|videos|files)\/cms\/[A-Za-z0-9_./-]+/g) || [];
    html.forEach((p) => set.add(p));
    return set;
}

function hasPhotos(item) {
    return (item.blocks || []).some((b) =>
        (b.type === 'image' && b.src) || (b.type === 'split' && b.src) || (b.type === 'gallery' && (b.items || []).length));
}

function firstFile(item) {
    for (const b of item.blocks || []) {
        if (b.type === 'file' && (b.files || []).length) return b.files[0];
    }
    return null;
}

function plain(html) {
    return String(html || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
}

/* ---------- Проверка перед публикацией ---------- */
function validate(item, ctx) {
    const errors = [];
    const warnings = [];
    const used = Object.keys(item.dest || {}).filter((k) => item.dest[k]);

    if (!plain(item.title.ru)) errors.push('Не заполнен заголовок на русском.');
    if (!used.length) errors.push('Не выбрано, куда опубликовать материал.');

    if (item.options.page || (item.type === 'gallery')) {
        if (!SLUG_RE.test(item.slug || '')) errors.push('Адрес страницы (латиница, цифры и дефис) заполнен неверно.');
        else if (ctx && ctx.slugTaken && ctx.slugTaken(item.slug)) errors.push(`Адрес «${item.slug}» уже занят другим материалом или файлом сайта.`);
    }

    const blocks = item.blocks || [];
    if (item.type === 'gallery') {
        const n = blocks.filter((b) => (b.type === 'gallery' && (b.items || []).length) || (b.type === 'image' && b.src) || (b.type === 'video' && (b.url || b.src))).length;
        if (!n) errors.push('В альбоме нет ни фото, ни видео.');
    }
    if (item.type === 'doc') {
        const f = firstFile(item);
        if (!f && !blocks.some((b) => b.type === 'text')) errors.push('Добавьте файл документа или текст.');
        if (item.options.directFile && !f) errors.push('Включена ссылка прямо на файл, но файл не добавлен.');
    }
    if (item.dest.media && item.type !== 'gallery' && !hasPhotos(item) && !blocks.some((b) => b.type === 'video')) {
        errors.push('Выбрана публикация в галерею, но в материале нет фото и видео.');
    }
    for (const b of blocks) {
        if (b.type === 'image' && !b.src) errors.push('Есть блок «Фото» без изображения.');
        if (b.type === 'video' && !(b.url || b.src)) errors.push('Есть блок «Видео» без ссылки или файла.');
    }

    if (!plain(item.title.kz) || !plain(item.title.en)) warnings.push('Заголовок не переведён на казахский или английский — на этих языках покажется русский.');
    if (!plain(item.summary.ru) && item.type !== 'gallery') warnings.push('Нет краткого описания для карточки — возьмётся начало первого текста.');
    if (!item.cover && item.type !== 'gallery' && (item.dest.home || item.dest.news || item.dest.competitions || item.dest.docs)) {
        warnings.push('Нет обложки — на карточке будет заглушка с логотипом.');
    }
    const missingT = blocks.some((b) => b.type === 'text' && plain(b.html && b.html.ru) && (!plain(b.html.kz) || !plain(b.html.en)));
    if (missingT) warnings.push('Часть текстов не переведена — на других языках покажется русский.');
    if (ctx && ctx.bigFiles && ctx.bigFiles.length) warnings.push('Тяжёлые файлы: ' + ctx.bigFiles.join(', ') + '. GitHub не принимает файлы больше 100 МБ.');
    return { errors, warnings };
}

module.exports = {
    LANGS, ALLOWED, REQUIRED, HAS_PAGE, BLOCK_TYPES, COLLECTION_FOLDERS, SLUG_RE, ID_RE,
    slugify, genId, today, tri, newItem, normalizeItem, collectFiles, hasPhotos, firstFile, plain, validate, safeUrl,
};
