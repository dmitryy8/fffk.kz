/* Работа с файлами: сжатие фото в браузере, загрузка, видео, обложка из PDF. */
(function () {
    'use strict';
    const M = (FF.Media = {});

    const MAX_FULL = 1920;      // длинная сторона фото на странице и в просмотре
    const MAX_COVER = 1600;     // обложка новости
    const MAX_THUMB = 640;      // превью в галерее
    const CARD_W = 720, CARD_H = 480;   // карточка в ленте: 3:2

    /* ---------- Декодирование и сжатие ---------- */
    async function decode(blob) {
        if ('createImageBitmap' in window) {
            try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch (e) { /* пробуем через <img> */ }
        }
        const url = URL.createObjectURL(blob);
        try {
            const img = new Image();
            img.src = url;
            await img.decode();
            return img;
        } finally { setTimeout(() => URL.revokeObjectURL(url), 5000); }
    }

    const dims = (s) => ({ w: s.width || s.naturalWidth, h: s.height || s.naturalHeight });

    function draw(src, dw, dh, sx, sy, sw, sh) {
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(dw));
        c.height = Math.max(1, Math.round(dh));
        const g = c.getContext('2d');
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = 'high';
        g.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
        return c;
    }

    function toBlob(canvas, quality) {
        return new Promise((resolve, reject) => {
            canvas.toBlob((b) => {
                if (b && b.type === 'image/webp') return resolve({ blob: b, ext: 'webp' });
                // браузер не умеет WebP — отдаём JPEG на белом фоне
                const flat = document.createElement('canvas');
                flat.width = canvas.width; flat.height = canvas.height;
                const g = flat.getContext('2d');
                g.fillStyle = '#fff'; g.fillRect(0, 0, flat.width, flat.height); g.drawImage(canvas, 0, 0);
                flat.toBlob((j) => (j ? resolve({ blob: j, ext: 'jpg' }) : reject(new Error('Не удалось сжать фото'))), 'image/jpeg', quality);
            }, 'image/webp', quality);
        });
    }

    function scaled(src, maxSide) {
        const { w, h } = dims(src);
        const k = Math.min(1, maxSide / Math.max(w, h));
        return { canvas: draw(src, w * k, h * k, 0, 0, w, h), w: Math.round(w * k), h: Math.round(h * k) };
    }

    function baseName(file, fallback) {
        const stem = String(file.name || fallback || 'photo').replace(/\.[^.]+$/, '');
        return (FF.slugify(stem).slice(0, 36) || fallback || 'photo') + '-' + FF.rand4();
    }

    async function put(itemId, kind, name, blob, onProgress) {
        const r = await FF.upload(`/api/upload?item=${encodeURIComponent(itemId)}&kind=${kind}&name=${encodeURIComponent(name)}`, blob, onProgress);
        return r.path;
    }

    const isAsIs = (f) => /^image\/(gif|svg\+xml)$/.test(f.type);

    /* Фото для текста/галереи: полный размер + превью */
    M.image = async function image(file, itemId, opts) {
        opts = opts || {};
        if (!/^image\//.test(file.type)) throw new Error(`«${file.name}» — не изображение`);
        if (/heic|heif/i.test(file.type + file.name)) throw new Error('Формат HEIC браузер не открывает. Сохраните фото как JPG.');
        const base = baseName(file);
        if (isAsIs(file)) {
            const ext = file.type === 'image/gif' ? 'gif' : 'svg';
            const path = await put(itemId, 'image', `${base}.${ext}`, file);
            const src = await decode(file).catch(() => null);
            const d = src ? dims(src) : { w: 0, h: 0 };
            return { src: path, th: path, w: d.w, h: d.h };
        }
        const bmp = await decode(file);
        const full = scaled(bmp, opts.max || MAX_FULL);
        const fb = await toBlob(full.canvas, 0.82);
        const src = await put(itemId, 'image', `${base}.${fb.ext}`, fb.blob);
        let th = src;
        if (opts.thumb !== false) {
            const t = scaled(bmp, MAX_THUMB);
            const tb = await toBlob(t.canvas, 0.78);
            th = await put(itemId, 'image', `${base}-th.${tb.ext}`, tb.blob);
        }
        if (bmp.close) bmp.close();
        return { src, th, w: full.w, h: full.h };
    };

    /* Карточка 3:2 вокруг точки интереса из исходника */
    function cardCanvas(src, focus) {
        const { w, h } = dims(src);
        const fx = (focus && focus.x != null ? focus.x : 50) / 100;
        const fy = (focus && focus.y != null ? focus.y : 50) / 100;
        let sw = w, sh = h;
        if (w / h > CARD_W / CARD_H) sw = h * CARD_W / CARD_H; else sh = w * CARD_H / CARD_W;
        const sx = Math.max(0, Math.min(w - sw, fx * w - sw / 2));
        const sy = Math.max(0, Math.min(h - sh, fy * h - sh / 2));
        const k = Math.min(1, CARD_W / sw);
        return { canvas: draw(src, sw * k, sh * k, sx, sy, sw, sh), cw: Math.round(sw * k), ch: Math.round(sh * k) };
    }

    /* Обложка: большая версия + карточка для лент */
    M.cover = async function cover(fileOrCanvas, itemId, focus) {
        let bmp, name = 'cover';
        if (fileOrCanvas instanceof Blob) {
            if (!/^image\//.test(fileOrCanvas.type)) throw new Error('Обложка должна быть изображением');
            if (/heic|heif/i.test(fileOrCanvas.type + (fileOrCanvas.name || ''))) throw new Error('Формат HEIC браузер не открывает. Сохраните фото как JPG.');
            bmp = await decode(fileOrCanvas);
        } else bmp = fileOrCanvas;
        const rnd = FF.rand4();
        const full = scaled(bmp, MAX_COVER);
        const fb = await toBlob(full.canvas, 0.84);
        const fullPath = await put(itemId, 'image', `${name}-${rnd}.${fb.ext}`, fb.blob);
        const card = cardCanvas(bmp, focus);
        const cb = await toBlob(card.canvas, 0.8);
        const cardPath = await put(itemId, 'image', `${name}-card-${rnd}.${cb.ext}`, cb.blob);
        if (bmp.close) bmp.close();
        return { full: fullPath, card: cardPath, w: full.w, h: full.h, cw: card.cw, ch: card.ch };
    };

    /* Пересобрать только карточку (сменилась точка интереса) из большой версии */
    M.recard = async function recard(cover, itemId, focus) {
        const res = await fetch(cover.full);
        const bmp = await decode(await res.blob());
        const rnd = FF.rand4();
        const card = cardCanvas(bmp, focus);
        const cb = await toBlob(card.canvas, 0.8);
        const cardPath = await put(itemId, 'image', `cover-card-${rnd}.${cb.ext}`, cb.blob);
        if (bmp.close) bmp.close();
        return { card: cardPath, cw: card.cw, ch: card.ch };
    };

    /* ---------- Документы ---------- */
    const FILE_EXTS = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'zip', 'rar', 'txt', 'csv', 'rtf', 'odt', 'ods'];
    M.FILE_ACCEPT = FILE_EXTS.map((e) => '.' + e).join(',');

    M.file = async function file(f, itemId, onProgress) {
        const ext = (f.name.split('.').pop() || '').toLowerCase();
        if (!FILE_EXTS.includes(ext)) throw new Error(`Тип файла .${ext} не поддерживается`);
        if (f.size > 95 * 1048576) throw new Error(`«${f.name}» весит ${FF.fmtBytes(f.size)} — GitHub не принимает файлы больше 100 МБ. Сожмите файл.`);
        const base = baseName(f, 'document');
        const path = await put(itemId, 'file', `${base}.${ext}`, f, onProgress);
        return { src: path, name: f.name, ext, size: f.size };
    };

    /* ---------- Видео ---------- */
    M.video = function video(f, itemId, cb) {
        cb = cb || {};
        return new Promise((resolve, reject) => {
            const x = new XMLHttpRequest();
            x.open('POST', `/api/video?item=${encodeURIComponent(itemId)}&name=${encodeURIComponent(f.name)}`);
            x.setRequestHeader('x-admin-token', FF.TOKEN);
            x.upload.onprogress = (e) => { if (e.lengthComputable && cb.onProgress) cb.onProgress(e.loaded / e.total); };
            x.upload.onload = () => { if (cb.onPhase) cb.onPhase('compress'); };
            x.onload = () => {
                let d = null; try { d = JSON.parse(x.responseText); } catch (e) { /* не json */ }
                if (x.status >= 200 && x.status < 300) resolve(d);
                else reject(new Error((d && d.error) || `Ошибка ${x.status}`));
            };
            x.onerror = () => reject(new Error('Нет связи с админкой'));
            x.send(f);
        });
    };

    /* Кадр-постер из загруженного видео */
    M.poster = async function poster(videoPath, itemId) {
        const v = document.createElement('video');
        v.muted = true; v.preload = 'auto'; v.playsInline = true;
        v.src = videoPath;
        await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('Видео не открылось')); });
        const t = Math.min(Math.max(v.duration * 0.12, 0.5), Math.max(0.5, v.duration - 0.2));
        await new Promise((res) => { v.onseeked = res; v.currentTime = isFinite(t) ? t : 0; });
        const w = v.videoWidth, h = v.videoHeight;
        const k = Math.min(1, 1280 / Math.max(w, h));
        const c = draw(v, w * k, h * k, 0, 0, w, h);
        const b = await toBlob(c, 0.8);
        const path = await put(itemId, 'image', `poster-${FF.rand4()}.${b.ext}`, b.blob);
        return { poster: path, w, h, seconds: v.duration };
    };

    /* ---------- Обложка из первой страницы PDF (pdf.js подгружается по необходимости) ---------- */
    let pdfLib = null;
    async function loadPdfJs() {
        if (pdfLib) return pdfLib;
        const base = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
        await new Promise((res, rej) => {
            const s = document.createElement('script');
            s.src = base + 'pdf.min.js'; s.onload = res; s.onerror = () => rej(new Error('pdf.js не загрузился'));
            document.head.appendChild(s);
        });
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.js';
        pdfLib = window.pdfjsLib;
        return pdfLib;
    }

    M.pdfCover = async function pdfCover(file, itemId) {
        const lib = await loadPdfJs();
        const pdf = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
        const page = await pdf.getPage(1);
        const v0 = page.getViewport({ scale: 1 });
        const scale = 1400 / Math.max(v0.width, v0.height);
        const vp = page.getViewport({ scale });
        const c = document.createElement('canvas');
        c.width = Math.round(vp.width); c.height = Math.round(vp.height);
        const g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: g, viewport: vp }).promise;
        return M.cover(c, itemId, { x: 50, y: 12 });
    };

    /* ---------- Ссылки на видео ---------- */
    M.parseVideo = function parseVideo(url) {
        url = String(url || '').trim();
        let m;
        if ((m = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([\w-]{11})/i))) return { kind: 'youtube', id: m[1], label: 'YouTube', thumb: `https://i.ytimg.com/vi/${m[1]}/mqdefault.jpg` };
        if ((m = url.match(/vimeo\.com\/(?:video\/)?(\d+)/i))) return { kind: 'vimeo', id: m[1], label: 'Vimeo' };
        if ((m = url.match(/rutube\.ru\/(?:video|play\/embed)\/([a-f0-9]{32})/i))) return { kind: 'rutube', id: m[1], label: 'RuTube' };
        if ((m = url.match(/vk(?:video)?\.(?:com|ru)\/video(-?\d+)_(\d+)/i))) return { kind: 'vk', id: m[2], label: 'VK Видео' };
        return null;
    };
})();
