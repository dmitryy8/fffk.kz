'use strict';
/* Превращает материал в HTML: страница, карточки лент, альбом для «Медиа». */

const { LANGS, plain, firstFile, safeUrl } = require('./model');

const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* ---------- Тексты интерфейса на трёх языках ---------- */
const UI = {
    news: { ru: 'Новость', kz: 'Жаңалық', en: 'News' },
    competition: { ru: 'Соревнование', kz: 'Жарыс', en: 'Competition' },
    doc: { ru: 'Документ', kz: 'Құжат', en: 'Document' },
    gallery: { ru: 'Фотоальбом', kz: 'Фотоальбом', en: 'Photo album' },
    backNews: { ru: 'Все новости', kz: 'Барлық жаңалықтар', en: 'All news' },
    backComp: { ru: 'Все соревнования', kz: 'Барлық жарыстар', en: 'All competitions' },
    backDocs: { ru: 'Все документы', kz: 'Барлық құжаттар', en: 'All documents' },
    download: { ru: 'Скачать', kz: 'Жүктеп алу', en: 'Download' },
    open: { ru: 'Открыть', kz: 'Ашу', en: 'Open' },
    viewPhotos: { ru: 'Смотреть фото', kz: 'Фотоларды көру', en: 'View photos' },
    readNews: { ru: 'Читать материал', kz: 'Материалды оқу', en: 'Read the article' },
    upcoming: { ru: 'Скоро', kz: 'Жақында', en: 'Upcoming' },
    live: { ru: 'Идёт сейчас', kz: 'Қазір өтуде', en: 'Live now' },
    finished: { ru: 'Завершено', kz: 'Аяқталды', en: 'Finished' },
    register: { ru: 'Регистрация', kz: 'Тіркелу', en: 'Register' },
    results: { ru: 'Результаты', kz: 'Нәтижелер', en: 'Results' },
    video: { ru: 'Видео', kz: 'Бейне', en: 'Video' },
    langName: { ru: 'Русский', kz: 'Қазақша', en: 'English' },
    mb: { ru: 'МБ', kz: 'МБ', en: 'MB' },
    kb: { ru: 'КБ', kz: 'КБ', en: 'KB' },
};

const MONTHS = {
    ru: ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'],
    kz: ['қаңтар', 'ақпан', 'наурыз', 'сәуір', 'мамыр', 'маусым', 'шілде', 'тамыз', 'қыркүйек', 'қазан', 'қараша', 'желтоқсан'],
    en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};

function ymd(d) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || '');
    return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
}
const p2 = (n) => String(n).padStart(2, '0');
function shortDate(d) { const x = ymd(d); return x ? `${p2(x.d)}.${p2(x.m)}.${x.y}` : ''; }

function longDate(d) {
    const x = ymd(d);
    if (!x) return null;
    const o = {};
    for (const l of LANGS) o[l] = `${x.d} ${MONTHS[l][x.m - 1]} ${x.y}`;
    return o;
}

/* «14–16 августа 2026» / «30 августа – 2 сентября 2026» */
function rangeText(from, to) {
    const a = ymd(from), b = ymd(to);
    if (!a) return null;
    if (!b || (a.y === b.y && a.m === b.m && a.d === b.d)) return longDate(from);
    const o = {};
    for (const l of LANGS) {
        if (a.y === b.y && a.m === b.m) o[l] = `${a.d}–${b.d} ${MONTHS[l][a.m - 1]} ${a.y}`;
        else if (a.y === b.y) o[l] = `${a.d} ${MONTHS[l][a.m - 1]} – ${b.d} ${MONTHS[l][b.m - 1]} ${a.y}`;
        else o[l] = `${a.d} ${MONTHS[l][a.m - 1]} ${a.y} – ${b.d} ${MONTHS[l][b.m - 1]} ${b.y}`;
    }
    return o;
}

function shortRange(from, to) {
    const a = ymd(from), b = ymd(to);
    if (!a) return '';
    if (!b || (a.y === b.y && a.m === b.m && a.d === b.d)) return shortDate(from);
    if (a.y === b.y && a.m === b.m) return `${p2(a.d)}–${p2(b.d)}.${p2(a.m)}.${a.y}`;
    return `${shortDate(from)} – ${shortDate(to)}`;
}

/* ---------- Многоязычный вывод ---------- */
function isEmptyHtml(v) { return !plain(v) && !/<(img|hr|table|iframe)\b/i.test(v || ''); }

/* Три языка одним куском. Если все три одинаковы — выводим без обёрток.
   opts.html — значение уже безопасный HTML; opts.block — обёртка div вместо span. */
function tri(obj, opts) {
    opts = opts || {};
    const src = obj && typeof obj === 'object' ? obj : { ru: obj || '' };
    const base = src.ru || '';
    const val = {};
    for (const l of LANGS) {
        let v = src[l];
        const empty = opts.html ? isEmptyHtml(v || '') : !String(v || '').trim();
        if (empty) v = base;
        val[l] = v;
    }
    const out = (v) => (opts.html ? cleanRich(v) : esc(v));
    if (val.ru === val.kz && val.ru === val.en) return out(val.ru);
    const tag = opts.block ? 'div' : 'span';
    return LANGS.map((l) => `<${tag} class="cms-l ${l}">${out(val[l])}</${tag}>`).join('');
}

function pick(obj, l) {
    if (!obj) return '';
    if (typeof obj === 'string') return obj;
    return obj[l] || obj.ru || '';
}

/* ---------- Чистка HTML текста (вторая линия защиты; основная — в браузере) ---------- */
function fluid(m, n) {
    n = parseFloat(n);
    if (!(n > 26)) return m;
    const min = Math.max(18, Math.round(n * 0.55));
    return `font-size:clamp(${min}px,${(n / 10).toFixed(1)}vw,${Math.round(n)}px)`;
}

function cleanRich(html) {
    let s = String(html || '');
    s = s.replace(/<(script|style|iframe|object|svg|math|template)\b[\s\S]*?<\/\1\s*>/gi, '');
    s = s.replace(/<\/?(script|style|iframe|object|embed|link|meta|base|form|input|button|svg|math|template)\b[^>]*>/gi, '');
    s = s.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    s = s.replace(/\s(href|src|xlink:href)\s*=\s*(["'])\s*(javascript|data|vbscript):[^"']*\2/gi, ' $1="#"');
    s = s.replace(/font-size:\s*(\d+(?:\.\d+)?)px/gi, fluid);
    return s;
}

/* Свой HTML-блок: разрешаем iframe только по https и без скриптов */
function cleanCustomHtml(html) {
    let s = String(html || '');
    s = s.replace(/<(script|style|object|embed|template)\b[\s\S]*?<\/\1\s*>/gi, '');
    s = s.replace(/<\/?(script|style|object|embed|link|meta|base|form|template)\b[^>]*>/gi, '');
    s = s.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    s = s.replace(/\s(href|src)\s*=\s*(["'])\s*(javascript|vbscript):[^"']*\2/gi, ' $1="#"');
    s = s.replace(/<iframe\b([^>]*?)\ssrc\s*=\s*(["'])(?!https:\/\/)[^"']*\2/gi, '<iframe$1 data-blocked="1"');
    return s;
}

/* ---------- Видео ---------- */
function parseVideo(url) {
    url = String(url || '').trim();
    let m;
    if ((m = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([\w-]{11})/i))) {
        return { kind: 'youtube', id: m[1] };
    }
    if ((m = url.match(/vimeo\.com\/(?:video\/)?(\d+)/i))) return { kind: 'vimeo', id: m[1] };
    if ((m = url.match(/rutube\.ru\/(?:video|play\/embed)\/([a-f0-9]{32})/i))) return { kind: 'rutube', id: m[1] };
    if ((m = url.match(/vk(?:video)?\.(?:com|ru)\/video(-?\d+)_(\d+)/i))) return { kind: 'vk', oid: m[1], id: m[2] };
    return null;
}

function ytThumb(id) {
    return `<img src="https://i.ytimg.com/vi/${id}/maxresdefault.jpg" alt="" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='https://i.ytimg.com/vi/${id}/hqdefault.jpg'">`;
}

function videoBox(v, label) {
    if (!v) return '';
    if (v.kind === 'youtube') {
        return `<div class="cms-video-box"><button type="button" class="cms-yt" data-yt="${esc(v.id)}" aria-label="${esc(label || 'YouTube')}">${ytThumb(v.id)}<span class="cms-play"></span></button></div>`;
    }
    let src = '';
    if (v.kind === 'vimeo') src = `https://player.vimeo.com/video/${v.id}`;
    if (v.kind === 'rutube') src = `https://rutube.ru/play/embed/${v.id}`;
    if (v.kind === 'vk') src = `https://vk.com/video_ext.php?oid=${v.oid}&id=${v.id}&hd=2`;
    return `<div class="cms-video-box"><iframe src="${esc(src)}" loading="lazy" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen title="${esc(label || 'Видео')}"></iframe></div>`;
}

/* ---------- Файлы ---------- */
function sizeTri(bytes) {
    if (!bytes) return null;
    const mb = bytes / 1048576;
    const num = mb >= 1 ? mb.toFixed(1) : Math.max(1, Math.round(bytes / 1024));
    const o = {};
    for (const l of LANGS) o[l] = `${num} ${mb >= 1 ? UI.mb[l] : UI.kb[l]}`;
    return o;
}

/* ---------- Блоки страницы ---------- */
function colorOk(c) { return /^#[0-9a-f]{3,8}$/i.test(c || '') ? c : ''; }
function num(v, list, d) { v = +v; return list.includes(v) ? v : d; }
function oneOf(v, list, d) { return list.includes(v) ? v : d; }

function imgTag(src, w, h, alt, extra) {
    const wh = w && h ? ` width="${+w}" height="${+h}"` : '';
    return `<img src="${esc(src)}"${wh} alt="${esc(alt)}" loading="lazy" decoding="async" class="no-loader"${extra || ''}>`;
}

function capAttrs(cap) {
    if (!cap) return '';
    let s = '';
    for (const l of LANGS) { const v = pick(cap, l); if (v) s += ` data-cap-${l}="${esc(v)}"`; }
    return s;
}

const BLOCKS = {
    text(b) {
        return `<div class="cms-b cms-rt">${tri(b.html, { html: true, block: true })}</div>`;
    },

    heading(b) {
        const lvl = b.level === 3 ? 3 : 2;
        const col = colorOk(b.color);
        const al = oneOf(b.align, ['left', 'center', 'right'], 'left');
        return `<h${lvl} class="cms-b cms-h cms-align-${al}"${col ? ` style="color:${col}"` : ''}>${tri(b.text)}</h${lvl}>`;
    },

    image(b, item) {
        if (!b.src) return '';
        const size = num(b.size, [25, 33, 50, 66, 75, 100], 100);
        const al = oneOf(b.align, ['left', 'center', 'right'], 'center');
        const alt = pick(b.caption, 'ru') || pick(item.title, 'ru');
        let img = imgTag(b.src, b.w, b.h, alt);
        const link = safeUrl(b.link);
        if (link) img = `<a href="${esc(link)}"${/^https?:/i.test(link) ? ' target="_blank" rel="noopener"' : ''}>${img}</a>`;
        // без своей ссылки фото открывается на весь экран (афиши и схемы с мелким текстом)
        else img = `<a class="cms-zoom" href="${esc(b.src)}" data-cms-lb="cms-imgs"${capAttrs(b.caption)}>${img}</a>`;
        const cap = plain(b.caption && Object.values(b.caption).join('')) ? `<figcaption class="cms-cap">${tri(b.caption)}</figcaption>` : '';
        return `<figure class="cms-b cms-img s${size} a-${al}${b.round === false ? '' : ' round'}">${img}${cap}</figure>`;
    },

    split(b, item) {
        const side = b.imgSide === 'right' ? 'right' : 'left';
        const w = num(b.imgSize, [25, 33, 40, 50], 40);
        const alt = pick(b.caption, 'ru') || pick(item.title, 'ru');
        const media = b.src
            ? `<figure class="cms-split-media">${imgTag(b.src, b.w, b.h, alt)}${plain(b.caption && Object.values(b.caption).join('')) ? `<figcaption class="cms-cap">${tri(b.caption)}</figcaption>` : ''}</figure>`
            : '';
        return `<div class="cms-b cms-split ${side}" style="--w:${w}%">${media}<div class="cms-split-text cms-rt">${tri(b.html, { html: true, block: true })}</div></div>`;
    },

    gallery(b, item) {
        const items = (b.items || []).filter((x) => x && (x.src || x.th));
        if (!items.length) return '';
        const layout = oneOf(b.layout, ['masonry', 'grid', 'slider'], 'masonry');
        const cols = num(b.cols, [2, 3, 4, 5], 3);
        const alt0 = pick(item.title, 'ru');
        const links = items.map((x) => {
            const full = x.src || x.th;
            const th = x.th || x.src;
            const alt = pick(x.caption, 'ru') || alt0;
            return `<a href="${esc(full)}" data-cms-lb="g-${esc(b.id)}"${capAttrs(x.caption)}>${imgTag(th, x.w, x.h, alt)}</a>`;
        }).join('');
        return `<div class="cms-b cms-gallery ${layout}" style="--cols:${cols}">${links}</div>`;
    },

    video(b, item) {
        const cap = plain(b.caption && Object.values(b.caption).join('')) ? `<figcaption class="cms-cap">${tri(b.caption)}</figcaption>` : '';
        if (b.kind === 'file' && b.src) {
            const wh = b.w && b.h ? ` width="${+b.w}" height="${+b.h}"` : '';
            const poster = b.poster ? ` poster="${esc(b.poster)}"` : '';
            return `<figure class="cms-b cms-video cms-video-file"><video controls preload="none" playsinline${poster}${wh}><source src="${esc(b.src)}" type="video/mp4"></video>${cap}</figure>`;
        }
        const v = parseVideo(b.url);
        if (!v) return '';
        return `<figure class="cms-b cms-video">${videoBox(v, pick(item.title, 'ru'))}${cap}</figure>`;
    },

    file(b) {
        const files = (b.files || []).filter((f) => f && f.src);
        if (!files.length) return '';
        const rows = files.map((f) => {
            const ext = String(f.ext || (f.src.split('.').pop() || '')).toLowerCase().replace(/[^a-z0-9]/g, '');
            const isPdf = ext === 'pdf';
            const sz = sizeTri(f.size);
            const metaObj = {};
            for (const l of LANGS) {
                metaObj[l] = [ext.toUpperCase(), sz && sz[l], ['ru', 'kz', 'en'].includes(f.lang) && UI.langName[f.lang]].filter(Boolean).join(' · ');
            }
            const title = plain(f.title && Object.values(f.title).join('')) ? tri(f.title) : esc(f.name || 'Файл');
            const open = isPdf ? `<a class="btn btn-secondary" href="${esc(f.src)}" target="_blank" rel="noopener">${tri(UI.open)}</a>` : '';
            const dl = `<a class="btn btn-primary" href="${esc(f.src)}" download>${tri(UI.download)}</a>`;
            const embed = isPdf && f.embed ? `<iframe class="cms-pdf" src="${esc(f.src)}#toolbar=1&navpanes=0" loading="lazy" title="${esc(pick(f.title, 'ru') || f.name || 'PDF')}"></iframe>` : '';
            return `<div class="cms-file-wrap"><div class="cms-file"><div class="cms-file-ic ${esc(ext)}">${esc((ext || 'file').toUpperCase().slice(0, 4))}</div><div class="cms-file-main"><div class="cms-file-title">${title}</div><div class="cms-file-meta">${tri(metaObj)}</div></div>${open}${dl}</div>${embed}</div>`;
        }).join('');
        return `<div class="cms-b cms-files">${rows}</div>`;
    },

    quote(b) {
        const hasAuthor = plain(b.author && Object.values(b.author).join(''));
        return `<blockquote class="cms-b cms-quote"><p>${tri(b.text)}</p>${hasAuthor ? `<cite>${tri(b.author)}</cite>` : ''}</blockquote>`;
    },

    callout(b) {
        const st = oneOf(b.style, ['blue', 'gold', 'light', 'dark'], 'blue');
        return `<div class="cms-b cms-callout ${st}${b.align === 'left' ? ' left' : ''}"><div class="cms-rt">${tri(b.html, { html: true, block: true })}</div></div>`;
    },

    buttons(b) {
        const items = (b.items || []).filter((x) => x && safeUrl(x.url) && plain(x.label && Object.values(x.label).join('')));
        if (!items.length) return '';
        const al = oneOf(b.align, ['left', 'center', 'right'], 'center');
        const btns = items.map((x) => {
            const url = safeUrl(x.url);
            const ext = /^https?:/i.test(url) || x.newTab;
            return `<a class="btn ${x.style === 'secondary' ? 'btn-secondary' : 'btn-primary'}" href="${esc(url)}"${ext ? ' target="_blank" rel="noopener"' : ''}>${tri(x.label)}</a>`;
        }).join('');
        return `<div class="cms-b cms-buttons ${al}">${btns}</div>`;
    },

    table(b) {
        const rows = (b.rows || []).filter((r) => Array.isArray(r) && r.length);
        if (!rows.length) return '';
        const cell = (c, tag) => `<${tag}>${tri(c)}</${tag}>`;
        let head = '';
        let body = rows;
        if (b.header !== false) {
            head = `<thead><tr>${rows[0].map((c) => cell(c, 'th')).join('')}</tr></thead>`;
            body = rows.slice(1);
        }
        const tb = `<tbody>${body.map((r) => `<tr>${r.map((c) => cell(c, 'td')).join('')}</tr>`).join('')}</tbody>`;
        return `<div class="cms-b cms-table-wrap"><table class="cms-table${b.medals ? ' medals' : ''}">${head}${tb}</table></div>`;
    },

    divider(b) {
        if (b.style === 'space') return `<div class="cms-b cms-spacer ${oneOf(b.size, ['s', 'm', 'l'], 'm')}" aria-hidden="true"></div>`;
        return '<hr class="cms-b cms-hr">';
    },

    html(b) {
        const code = cleanCustomHtml(b.code);
        return code.trim() ? `<div class="cms-b cms-html">${code}</div>` : '';
    },
};

function renderBlocks(item) {
    return (item.blocks || []).map((b) => (BLOCKS[b.type] ? BLOCKS[b.type](b, item) : '')).filter(Boolean).join('\n');
}

/* ---------- Краткое описание ---------- */
function summaryOf(item) {
    const out = {};
    const firstText = (item.blocks || []).find((b) => b.type === 'text' && b.html);
    for (const l of LANGS) {
        let s = plain(item.summary && item.summary[l]);
        if (!s && l !== 'ru') s = plain(item.summary && item.summary.ru);
        if (!s && firstText) s = plain(firstText.html[l]) || plain(firstText.html.ru);
        if (s.length > 170) s = s.slice(0, 167).replace(/\s+\S*$/, '') + '…';
        out[l] = s;
    }
    return out;
}

/* ---------- Адреса ---------- */
function pageUrl(item) { return `/p/${item.slug}`; }

function cardHref(item) {
    if (item.type === 'doc' && item.options.directFile) { const f = firstFile(item); if (f) return f.src; }
    if (item.type === 'gallery' || !item.options.page) return `/media#album-${item.slug || item.id}`;
    return pageUrl(item);
}

/* ---------- Карточки лент ---------- */
function coverImg(item) {
    const c = item.cover;
    const alt = esc(pick(item.title, 'ru'));
    if (c && c.card) {
        // карточка уже обрезана 3:2 вокруг выбранной точки кадра, дополнительного сдвига не нужно
        const wh = c.cw && c.ch ? ` width="${+c.cw}" height="${+c.ch}"` : ' width="720" height="480"';
        return `<img src="${esc(c.card)}"${wh} alt="${alt}" loading="lazy" decoding="async" fetchpriority="low">`;
    }
    return '<div class="cms-card-ph"><img src="/images/logos/footer-logo.png" width="360" height="345" alt="" loading="lazy" decoding="async"></div>';
}

function firstPhoto(item) {
    for (const b of item.blocks || []) {
        if (b.type === 'gallery' && (b.items || []).length) return { th: b.items[0].th || b.items[0].src, w: b.items[0].w, h: b.items[0].h };
        if ((b.type === 'image' || b.type === 'split') && b.src) return { th: b.th || b.src, w: b.w, h: b.h };
    }
    return null;
}

function newsCard(item) {
    const isAlbum = item.type === 'gallery';
    const isComp = item.type === 'competition';
    let when = shortDate(item.date);
    let badge = '';
    if (isComp) {
        const r = shortRange(item.event.from, item.event.to);
        if (r) when = r;
        const st = item.event.status;
        if (st && st !== 'none') badge = ` <span class="cms-badge ${st}">${tri(UI[st])}</span>`;
    }
    if (isAlbum) badge = ` <span class="cms-badge">${tri(UI.gallery)}</span>`;
    const place = isComp && plain(item.event.place && Object.values(item.event.place).join(''))
        ? ` · ${tri(item.event.place)}` : '';
    const sum = summaryOf(item);
    const excerpt = plain(sum.ru) ? `<div class="news-excerpt">${tri(sum)}</div>` : '<div class="news-excerpt"></div>';

    let img = coverImg(item);
    if (!item.cover && (isAlbum || item.dest.media)) {
        const ph = firstPhoto(item);
        if (ph) img = `<img src="${esc(ph.th)}"${ph.w && ph.h ? ` width="${+ph.w}" height="${+ph.h}"` : ' width="480" height="320"'} alt="${esc(pick(item.title, 'ru'))}" loading="lazy" decoding="async" fetchpriority="low">`;
    }
    const btn = isAlbum || !item.options.page
        ? `<a href="${esc(cardHref(item))}" class="btn btn-primary">${tri(UI.viewPhotos)}</a>`
        : `<a href="${esc(cardHref(item))}" class="btn btn-primary" data-translate="read_more">Подробнее</a>`;

    return `<article class="news-card fade-in cms-card" id="cms-${esc(item.id)}" data-cms="${esc(item.id)}">
    ${img}
    <div class="news-content">
        <div class="news-date">${esc(when)}${place}${badge}</div>
        <div class="news-title">${tri(item.title)}</div>
        ${excerpt}
        ${btn}
    </div>
</article>`;
}

function docCard(item) {
    const f = firstFile(item);
    const ext = f ? String(f.ext || f.src.split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '') : '';
    const c = item.cover;
    let media;
    if (c && c.card) {
        media = `<img src="${esc(c.card)}"${c.cw && c.ch ? ` width="${+c.cw}" height="${+c.ch}"` : ''} alt="${esc(pick(item.title, 'ru'))}" loading="lazy" decoding="async" fetchpriority="low">`;
    } else {
        media = `<div class="cms-doc-ph ${esc(ext)}">${esc((ext || 'DOC').toUpperCase().slice(0, 4))}</div>`;
    }
    const direct = item.options.directFile && f;
    const btn = direct
        ? `<a href="${esc(f.src)}" class="btn btn-primary" style="margin-top: auto;" target="_blank" rel="noopener">${tri(ext === 'pdf' ? UI.open : UI.download)}</a>`
        : `<a href="${esc(pageUrl(item))}" class="btn btn-primary" style="margin-top: auto;" data-translate="read_more">Подробнее</a>`;
    return `<div class="doc-card fade-in cms-card" id="cms-${esc(item.id)}" data-cms="${esc(item.id)}">
    <div class="news-date">${esc(shortDate(item.date))}</div>
    <div class="news-title">${tri(item.title)}</div>
    ${media}
    ${btn}
</div>`;
}

/* ---------- Альбом на странице «Медиа» ---------- */
function collectMedia(item) {
    const photos = [];
    const videos = [];
    let intro = null;
    for (const b of item.blocks || []) {
        if (b.type === 'gallery') for (const x of b.items || []) if (x && (x.src || x.th)) photos.push(x);
        if ((b.type === 'image' || b.type === 'split') && b.src) photos.push({ src: b.src, th: b.th || b.src, w: b.w, h: b.h, caption: b.caption });
        if (b.type === 'video') videos.push(b);
        if (!intro && b.type === 'text' && b.html && !isEmptyHtml(b.html.ru)) intro = b;
    }
    return { photos, videos, intro };
}

function album(item) {
    const { photos, videos, intro } = collectMedia(item);
    const id = `album-${item.slug || item.id}`;
    const alt0 = pick(item.title, 'ru');
    const grid = photos.length
        ? `<div class="cms-album-grid">${photos.map((x) => `<a href="${esc(x.src || x.th)}" data-cms-lb="${esc(id)}"${capAttrs(x.caption)}>${imgTag(x.th || x.src, x.w, x.h, pick(x.caption, 'ru') || alt0)}</a>`).join('')}</div>`
        : '';
    const vids = videos.map((b) => {
        if (b.kind === 'file' && b.src) {
            return `<div class="cms-video-box"><video controls preload="none" playsinline${b.poster ? ` poster="${esc(b.poster)}"` : ''}><source src="${esc(b.src)}" type="video/mp4"></video></div>`;
        }
        return videoBox(parseVideo(b.url), alt0);
    }).filter(Boolean);
    const note = `<p class="cms-album-note">${esc(shortDate(item.date))}</p>`;
    const introHtml = intro && item.type === 'gallery' ? `<div class="cms-rt">${tri(intro.html, { html: true, block: true })}</div>` : '';
    const more = item.type !== 'gallery' && item.options.page
        ? `<div class="cms-album-links"><a class="btn btn-secondary" href="${esc(pageUrl(item))}">${tri(UI.readNews)}</a></div>` : '';
    return `<div class="asian-gallery-section cms-album fade-in cms-card" id="${esc(id)}" data-cms="${esc(item.id)}">
    <h3>${tri(item.title)}</h3>
    ${note}
    ${introHtml}
    ${grid}
    ${vids.length ? `<div class="cms-album-videos">${vids.join('')}</div>` : ''}
    ${more}
</div>`;
}

/* ---------- Страница материала ---------- */
function renderArticle(item) {
    const kicker = UI[item.type];
    const chips = [];
    const ld = longDate(item.date);
    if (item.type === 'competition') {
        const r = rangeText(item.event.from, item.event.to);
        if (r) chips.push(`<li class="cms-chip">📅 ${tri(r)}</li>`);
        else if (ld) chips.push(`<li class="cms-chip">📅 ${tri(ld)}</li>`);
        if (plain(item.event.place && Object.values(item.event.place).join(''))) chips.push(`<li class="cms-chip">📍 ${tri(item.event.place)}</li>`);
        const st = item.event.status;
        if (st && st !== 'none') chips.push(`<li class="cms-chip cms-status ${st}">${tri(UI[st])}</li>`);
    } else if (ld) {
        chips.push(`<li class="cms-chip">📅 ${tri(ld)}</li>`);
    }

    const evBtns = [];
    if (item.type === 'competition') {
        if (item.event.regUrl) evBtns.push(`<a class="btn btn-primary" href="${esc(item.event.regUrl)}"${/^https?:/i.test(item.event.regUrl) ? ' target="_blank" rel="noopener"' : ''}>${tri(UI.register)}</a>`);
        if (item.event.resultsUrl) evBtns.push(`<a class="btn btn-secondary" href="${esc(item.event.resultsUrl)}"${/^https?:/i.test(item.event.resultsUrl) ? ' target="_blank" rel="noopener"' : ''}>${tri(UI.results)}</a>`);
    }

    const c = item.cover;
    const portrait = c && c.w && c.h && c.h > c.w * 1.05;
    const cover = c && c.full
        ? `<figure class="cms-cover${portrait ? ' portrait' : ''}"><img src="${esc(c.full)}"${c.w && c.h ? ` width="${+c.w}" height="${+c.h}"` : ''} alt="${esc(pick(item.title, 'ru'))}" loading="eager" fetchpriority="high" decoding="async" class="no-loader"></figure>`
        : '';

    const back = item.type === 'doc' ? ['/docs', UI.backDocs] : item.type === 'competition' ? ['/competitions', UI.backComp] : ['/news', UI.backNews];

    return `    <article class="cms-article" data-cms="${esc(item.id)}">
        <div class="cms-head">
            <div class="cms-kicker">${tri(kicker)}</div>
            <h1 class="cms-title">${tri(item.title)}</h1>
            ${chips.length ? `<ul class="cms-meta">${chips.join('')}</ul>` : ''}
            ${evBtns.length ? `<div class="cms-buttons center" style="margin-top:18px">${evBtns.join('')}</div>` : ''}
        </div>
        ${cover}
        <div class="cms-body">
${renderBlocks(item)}
        </div>
        <div class="cms-actions">
            <a href="${back[0]}" class="btn btn-secondary">${tri(back[1])}</a>
        </div>
    </article>`;
}

function renderMeta(item, cfg) {
    const site = (cfg.siteUrl || '').replace(/\/$/, '');
    const url = `${site}${pageUrl(item)}`;
    const title = plain(item.title.ru);
    const desc = summaryOf(item).ru || title;
    const img = item.cover && item.cover.full ? site + item.cover.full : site + '/images/logos/logo.png';
    const sub = ' — Казахстанская Федерация функционального многоборья';
    return `<title>${esc(title + sub)}</title>
    <meta name="description" content="${esc(desc)}">
    <link rel="canonical" href="${esc(url)}" />

    <!-- Open Graph / Facebook / VK -->
    <meta property="og:type" content="article" />
    <meta property="og:url" content="${esc(url)}" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(desc)}" />
    <meta property="og:image" content="${esc(img)}" />
    ${item.cover && item.cover.w ? `<meta property="og:image:width" content="${+item.cover.w}" />\n    <meta property="og:image:height" content="${+item.cover.h}" />` : ''}
    <meta property="og:locale" content="ru_RU" />
    <meta property="og:site_name" content="КФФМ — Федерация функционального многоборья Казахстана" />

    <!-- Twitter Card -->
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(title)}" />
    <meta name="twitter:description" content="${esc(desc)}" />
    <meta name="twitter:image" content="${esc(img)}" />`;
}

const LANG_BOOT = `<script>try{var l=localStorage.getItem('site_lang');if(l==='kz'||l==='en')document.documentElement.lang=l}catch(e){}</script>`;

function renderPage(item, template, cfg, ver) {
    const v = ver ? `?v=${ver}` : '';
    return template
        .replace('{{HEAD_META}}', () => `<!-- cms:generated ${item.id} -->\n    ${renderMeta(item, cfg)}`)
        .replace('{{HEAD_EXTRA}}', () => `    <link rel="stylesheet" href="/cms.css${v}">\n    ${LANG_BOOT}`)
        .replace('{{ARTICLE}}', () => renderArticle(item))
        .replace('{{BODY_EXTRA}}', () => `    <script src="/cms.js${v}" defer></script>`);
}

module.exports = {
    esc, tri, UI, parseVideo, renderBlocks, renderArticle, renderPage, newsCard, docCard, album,
    pageUrl, cardHref, summaryOf, shortDate, cleanRich, collectMedia, firstPhoto,
};
