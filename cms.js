/* Скрипт материалов из админки: просмотр фото, слайдер галереи, видео по клику.
   Подключается с defer на страницах-приёмниках и на самих материалах. */
(function () {
    'use strict';

    function curLang() {
        var l = document.documentElement.getAttribute('lang');
        return l === 'kz' || l === 'en' ? l : 'ru';
    }

    /* ---------- Просмотр фото ---------- */
    var box = null, imgEl, capEl, cntEl, group = [], idx = 0, touchX = null;

    function buildBox() {
        box = document.createElement('div');
        box.className = 'cms-lightbox';
        box.setAttribute('role', 'dialog');
        box.setAttribute('aria-modal', 'true');
        box.innerHTML =
            '<button type="button" class="cms-lb-btn cms-lb-close" aria-label="Закрыть">&times;</button>' +
            '<button type="button" class="cms-lb-btn cms-lb-prev" aria-label="Назад">&#8249;</button>' +
            '<img class="cms-lb-img" alt="">' +
            '<button type="button" class="cms-lb-btn cms-lb-next" aria-label="Вперёд">&#8250;</button>' +
            '<div class="cms-lb-info"><span class="cms-lb-cap"></span><span class="cms-lb-count"></span></div>';
        document.body.appendChild(box);
        imgEl = box.querySelector('.cms-lb-img');
        capEl = box.querySelector('.cms-lb-cap');
        cntEl = box.querySelector('.cms-lb-count');
        box.querySelector('.cms-lb-close').addEventListener('click', close);
        box.querySelector('.cms-lb-prev').addEventListener('click', function (e) { e.stopPropagation(); step(-1); });
        box.querySelector('.cms-lb-next').addEventListener('click', function (e) { e.stopPropagation(); step(1); });
        box.addEventListener('click', function (e) { if (e.target === box) close(); });
        box.addEventListener('touchstart', function (e) { touchX = e.touches[0].clientX; }, { passive: true });
        box.addEventListener('touchend', function (e) {
            if (touchX === null) return;
            var dx = e.changedTouches[0].clientX - touchX;
            touchX = null;
            if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1);
        });
    }

    function show() {
        var a = group[idx];
        if (!a) return;
        imgEl.src = a.getAttribute('href');
        var lang = curLang();
        capEl.textContent = a.getAttribute('data-cap-' + lang) || a.getAttribute('data-cap-ru') || '';
        cntEl.textContent = group.length > 1 ? (idx + 1) + ' / ' + group.length : '';
        box.querySelector('.cms-lb-prev').style.display = box.querySelector('.cms-lb-next').style.display = group.length > 1 ? '' : 'none';
        var n = group[(idx + 1) % group.length];
        if (n && group.length > 1) { new Image().src = n.getAttribute('href'); }
    }

    function step(d) { idx = (idx + d + group.length) % group.length; show(); }

    function open(link) {
        if (!box) buildBox();
        var g = link.getAttribute('data-cms-lb');
        group = Array.prototype.slice.call(document.querySelectorAll('a[data-cms-lb="' + g + '"]'));
        idx = Math.max(0, group.indexOf(link));
        box.classList.add('open');
        document.documentElement.style.overflow = 'hidden';
        show();
    }

    function close() {
        if (!box) return;
        box.classList.remove('open');
        document.documentElement.style.overflow = '';
        imgEl.removeAttribute('src');
    }

    document.addEventListener('click', function (e) {
        var link = e.target.closest && e.target.closest('a[data-cms-lb]');
        if (!link) return;
        e.preventDefault();
        open(link);
    });

    document.addEventListener('keydown', function (e) {
        if (!box || !box.classList.contains('open')) return;
        if (e.key === 'Escape') close();
        else if (e.key === 'ArrowLeft') step(-1);
        else if (e.key === 'ArrowRight') step(1);
    });

    /* ---------- Слайдер галереи: стрелки ---------- */
    function initSliders() {
        document.querySelectorAll('.cms-gallery.slider').forEach(function (track) {
            if (track.parentNode.classList.contains('cms-slider-wrap')) return;
            var wrap = document.createElement('div');
            wrap.className = 'cms-slider-wrap';
            track.parentNode.insertBefore(wrap, track);
            wrap.appendChild(track);
            ['prev', 'next'].forEach(function (dir) {
                var b = document.createElement('button');
                b.type = 'button';
                b.className = 'cms-slider-btn ' + dir;
                b.setAttribute('aria-label', dir === 'prev' ? 'Назад' : 'Вперёд');
                b.innerHTML = dir === 'prev' ? '&#8249;' : '&#8250;';
                b.addEventListener('click', function () {
                    track.scrollBy({ left: (dir === 'prev' ? -1 : 1) * track.clientWidth * 0.8, behavior: 'smooth' });
                });
                wrap.appendChild(b);
            });
        });
    }

    /* ---------- Видео: плеер создаётся только по клику ---------- */
    document.addEventListener('click', function (e) {
        var btn = e.target.closest && e.target.closest('.cms-yt');
        if (!btn) return;
        var id = btn.getAttribute('data-yt');
        if (!id) return;
        var f = document.createElement('iframe');
        f.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(id) + '?autoplay=1&rel=0';
        f.allow = 'accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen';
        f.allowFullscreen = true;
        f.title = btn.getAttribute('aria-label') || 'Видео';
        btn.parentNode.replaceChild(f, btn);
    });

    /* ---------- Старт ---------- */
    function init() {
        initSliders();
        var h = location.hash || '';
        if (h.indexOf('#cms-') === 0 || h.indexOf('#album-') === 0) {
            var t = document.getElementById(decodeURIComponent(h.slice(1)));
            if (t && t.scrollIntoView) setTimeout(function () { t.scrollIntoView({ block: 'center', inline: 'center' }); }, 350);
        }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
