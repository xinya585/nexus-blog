/* Public-site behaviours: copy buttons inside code blocks + lazy video posters. */
(function () {
  function fmt(sec) {
    var d = Math.floor(sec / 86400);
    var h = Math.floor((sec % 86400) / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    var ss = (s < 10 ? '0' : '') + s;
    if (d > 0) return d + ' 天 ' + h + ' 小时 ' + m + ' 分钟 ' + ss + ' 秒';
    if (h > 0) return h + ' 小时 ' + m + ' 分钟 ' + ss + ' 秒';
    if (m > 0) return m + ' 分钟 ' + ss + ' 秒';
    return s + ' 秒';
  }

  function fmtEn(sec) {
    var d = Math.floor(sec / 86400);
    var h = Math.floor((sec % 86400) / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    var ss = (s < 10 ? '0' : '') + s;
    if (d > 0) return d + 'd ' + h + 'h ' + m + 'm ' + ss + 's';
    if (h > 0) return h + 'h ' + m + 'm ' + ss + 's';
    if (m > 0) return m + 'm ' + ss + 's';
    return s + 's';
  }

  function tickUptime() {
    var nodes = document.querySelectorAll('.uptime[data-since]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var since = Number(el.dataset.since);
      if (!isFinite(since)) continue;
      var sec = Math.max(0, Math.floor((Date.now() - since) / 1000));
      el.textContent = el.dataset.lang === 'en' ? fmtEn(sec) : (el.dataset.prefix || '') + fmt(sec);
    }
  }

  function bindCopy() {
    document.querySelectorAll('.prose pre').forEach(function (pre) {
      var btn = pre.querySelector('.code-copy');
      if (!btn || btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', function () {
        var code = pre.querySelector('code');
        var text = code ? code.innerText : '';
        if (!navigator.clipboard) return;
        navigator.clipboard.writeText(text).then(
          function () {
            btn.textContent = '已复制';
            setTimeout(function () {
              btn.textContent = '复制';
            }, 1400);
          },
          function () {
            btn.textContent = '复制失败';
          }
        );
      });
    });
  }

  function bindZoom() {
    var images = document.querySelectorAll('.prose img, .article-cover img');
    if (!images.length) return;

    var overlay = document.createElement('div');
    overlay.className = 'img-lightbox';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', '图片预览');
    overlay.setAttribute('aria-hidden', 'true');
    overlay.innerHTML =
      '<button type="button" class="img-lightbox-close" aria-label="关闭预览">×</button>' +
      '<div class="img-lightbox-tools">' +
      '<button type="button" class="img-lightbox-zoom" data-zoom="out" aria-label="缩小">−</button>' +
      '<span class="img-lightbox-scale" aria-live="polite">100%</span>' +
      '<button type="button" class="img-lightbox-zoom" data-zoom="in" aria-label="放大">+</button>' +
      '<button type="button" class="img-lightbox-zoom img-lightbox-reset" data-zoom="reset" aria-label="重置缩放">重置</button>' +
      '</div>' +
      '<div class="img-lightbox-stage"><img alt=""></div>' +
      '<p class="img-lightbox-caption"></p>';
    document.body.appendChild(overlay);

    var preview = overlay.querySelector('img');
    var stage = overlay.querySelector('.img-lightbox-stage');
    var caption = overlay.querySelector('.img-lightbox-caption');
    var closeBtn = overlay.querySelector('.img-lightbox-close');
    var scaleLabel = overlay.querySelector('.img-lightbox-scale');
    var lastFocus = null;
    var scale = 1;
    var tx = 0;
    var ty = 0;
    var MIN_SCALE = 1;
    var MAX_SCALE = 4;
    var pointers = {};
    var dragStart = null;
    var pinchStart = null;

    function clamp(value, min, max) {
      return Math.min(max, Math.max(min, value));
    }

    function isOpen() {
      return overlay.classList.contains('is-open');
    }

    function fitOverlay() {
      var vv = window.visualViewport;
      var left = vv ? vv.offsetLeft : 0;
      var top = vv ? vv.offsetTop : 0;
      var width = vv ? vv.width : window.innerWidth;
      var height = vv ? vv.height : window.innerHeight;
      overlay.style.left = left + 'px';
      overlay.style.top = top + 'px';
      overlay.style.width = width + 'px';
      overlay.style.height = height + 'px';
      overlay.style.setProperty('--lb-w', width + 'px');
      overlay.style.setProperty('--lb-h', height + 'px');
    }

    function clampPan() {
      var view = overlay.getBoundingClientRect();
      var rect = stage.getBoundingClientRect();
      var width = view.width || window.innerWidth;
      var height = view.height || window.innerHeight;
      var centerX = rect.left - view.left + rect.width / 2;
      var centerY = rect.top - view.top + rect.height / 2;
      var halfWidth = preview.clientWidth * scale / 2;
      var halfHeight = preview.clientHeight * scale / 2;
      var minX = width - centerX - halfWidth;
      var maxX = halfWidth - centerX;
      var minY = height - centerY - halfHeight;
      var maxY = halfHeight - centerY;
      tx = minX > maxX ? 0 : clamp(tx, minX, maxX);
      ty = minY > maxY ? 0 : clamp(ty, minY, maxY);
    }

    function paintZoom() {
      preview.style.transform = 'translate3d(' + tx + 'px,' + ty + 'px,0) scale(' + scale + ')';
      overlay.classList.toggle('is-zoomed', scale > 1.001);
      scaleLabel.textContent = Math.round(scale * 100) + '%';
    }

    function resetZoom() {
      scale = 1;
      tx = 0;
      ty = 0;
      paintZoom();
    }

    function setScale(next, clientX, clientY) {
      var oldScale = scale;
      next = clamp(next, MIN_SCALE, MAX_SCALE);
      if (Math.abs(next - oldScale) < 0.001) return;

      var rect = stage.getBoundingClientRect();
      var centerX = rect.left + rect.width / 2;
      var centerY = rect.top + rect.height / 2;
      var x = typeof clientX === 'number' ? clientX : centerX;
      var y = typeof clientY === 'number' ? clientY : centerY;
      var ratio = next / oldScale;

      tx = x - centerX - (x - centerX - tx) * ratio;
      ty = y - centerY - (y - centerY - ty) * ratio;
      scale = next;
      clampPan();
      paintZoom();
    }

    function zoomBy(factor, clientX, clientY) {
      setScale(scale * factor, clientX, clientY);
    }

    function distance(a, b) {
      return Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2));
    }

    function close() {
      if (!isOpen()) return;
      overlay.classList.remove('is-open');
      overlay.setAttribute('aria-hidden', 'true');
      document.body.classList.remove('lightbox-open');
      overlay.classList.remove('is-dragging');
      pointers = {};
      dragStart = null;
      pinchStart = null;
      resetZoom();
      preview.removeAttribute('src');
      if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
    }

    function open(img) {
      var src = img.currentSrc || img.getAttribute('src');
      if (!src) return;
      lastFocus = document.activeElement;
      fitOverlay();
      preview.src = src;
      preview.alt = img.alt || '';
      caption.textContent = img.alt || '';
      resetZoom();
      overlay.classList.add('is-open');
      overlay.setAttribute('aria-hidden', 'false');
      document.body.classList.add('lightbox-open');
      closeBtn.focus();
    }

    closeBtn.addEventListener('click', close);
    overlay.querySelectorAll('[data-zoom]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var action = btn.getAttribute('data-zoom');
        if (action === 'reset') resetZoom();
        else zoomBy(action === 'in' ? 1.4 : 1 / 1.4);
      });
    });

    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || e.target === stage || e.target === caption) close();
    });

    overlay.addEventListener('wheel', function (e) {
      if (!isOpen()) return;
      e.preventDefault();
      var delta = e.deltaY;
      if (e.deltaMode === 1) delta *= 16;
      else if (e.deltaMode === 2) delta *= 100;
      var factor = clamp(Math.exp(-delta * 0.0015), 0.72, 1.38);
      zoomBy(factor, e.clientX, e.clientY);
    }, { passive: false });

    preview.addEventListener('dblclick', function (e) {
      e.preventDefault();
      if (scale > 1.01) resetZoom();
      else setScale(2, e.clientX, e.clientY);
    });

    stage.addEventListener('pointerdown', function (e) {
      if (!isOpen() || e.target !== preview) return;
      if (preview.setPointerCapture) preview.setPointerCapture(e.pointerId);
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(pointers);
      if (ids.length === 1) {
        dragStart = { x: e.clientX, y: e.clientY, tx: tx, ty: ty };
      } else if (ids.length === 2) {
        dragStart = null;
        var a = pointers[ids[0]];
        var b = pointers[ids[1]];
        pinchStart = {
          dist: Math.max(1, distance(a, b)),
          scale: scale,
          x: (a.x + b.x) / 2,
          y: (a.y + b.y) / 2
        };
      }
    });

    stage.addEventListener('pointermove', function (e) {
      if (!pointers[e.pointerId]) return;
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(pointers);

      if (ids.length >= 2 && pinchStart) {
        var a = pointers[ids[0]];
        var b = pointers[ids[1]];
        var dist = Math.max(1, distance(a, b));
        setScale(pinchStart.scale * (dist / pinchStart.dist), (a.x + b.x) / 2, (a.y + b.y) / 2);
        return;
      }

      if (dragStart && scale > 1.001) {
        tx = dragStart.tx + (e.clientX - dragStart.x);
        ty = dragStart.ty + (e.clientY - dragStart.y);
        clampPan();
        paintZoom();
        overlay.classList.add('is-dragging');
      }
    });

    function endPointer(e) {
      if (!pointers[e.pointerId]) return;
      delete pointers[e.pointerId];
      pinchStart = null;
      overlay.classList.remove('is-dragging');
      var ids = Object.keys(pointers);
      if (ids.length === 1) {
        var p = pointers[ids[0]];
        dragStart = { x: p.x, y: p.y, tx: tx, ty: ty };
      } else {
        dragStart = null;
      }
      if (preview.releasePointerCapture && e.pointerId !== undefined) {
        try { preview.releasePointerCapture(e.pointerId); } catch (err) {}
      }
    }

    stage.addEventListener('pointerup', endPointer);
    stage.addEventListener('pointercancel', endPointer);

    document.addEventListener('keydown', function (e) {
      if (!isOpen()) return;
      if (e.key === 'Escape') {
        close();
        return;
      }
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        zoomBy(1.4);
        return;
      }
      if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        zoomBy(1 / 1.4);
        return;
      }
      if (e.key === '0') {
        e.preventDefault();
        resetZoom();
        return;
      }
      if (e.key === 'Tab') {
        var focusables = overlay.querySelectorAll('button');
        if (!focusables.length) return;
        var first = focusables[0];
        var last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });
    window.addEventListener('resize', function () {
      if (isOpen()) {
        fitOverlay();
        clampPan();
        paintZoom();
      }
    });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', function () {
        if (isOpen()) {
          fitOverlay();
          clampPan();
          paintZoom();
        }
      });
      window.visualViewport.addEventListener('scroll', function () {
        if (isOpen()) {
          fitOverlay();
          clampPan();
          paintZoom();
        }
      });
    }

    images.forEach(function (img) {
      if (img.dataset.zoomBound) return;
      img.dataset.zoomBound = '1';
      img.classList.add('zoomable');
      img.setAttribute('tabindex', '0');
      img.setAttribute('role', 'button');
      img.setAttribute('aria-label', img.alt ? img.alt + '，点击放大' : '点击放大图片');
      img.addEventListener('click', function (e) {
        e.preventDefault();
        open(img);
      });
      img.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
          e.preventDefault();
          open(img);
        }
      });
    });
  }

  function bindSearch() {
    var modal = document.querySelector('[data-search-modal]');
    if (!modal) return;
    var input = modal.querySelector('[data-search-input]');
    var opener = null;

    function open(trigger) {
      if (!modal.hidden) return;
      opener = trigger || document.activeElement;
      modal.hidden = false;
      document.body.classList.add('search-open');
      setTimeout(function () {
        if (input) input.focus();
      }, 30);
    }

    function close() {
      if (modal.hidden) return;
      modal.hidden = true;
      document.body.classList.remove('search-open');
      if (opener && typeof opener.focus === 'function') opener.focus();
    }

    document.addEventListener('click', function (e) {
      var target = e.target;
      if (!target || !target.closest) return;
      var trigger = target.closest('[data-search-open]');
      if (trigger) {
        e.preventDefault();
        open(trigger);
        return;
      }
      if (target.closest('[data-search-close]')) {
        close();
        return;
      }
      if (target === modal) close();
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !modal.hidden) {
        close();
        return;
      }
      if (e.key === '/' && modal.hidden) {
        var tag = (document.activeElement && document.activeElement.tagName) || '';
        if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
        e.preventDefault();
        open();
      }
    });

    /* ?search=1 直接打开，方便外部入口或截图 */
    if (new URLSearchParams(location.search).get('search') === '1') open();
  }

  function bindFeaturedRotator() {
    var root = document.querySelector('[data-fc-rotator]');
    if (!root) return;
    var slides = root.querySelectorAll('[data-fc-slide]');
    var bodySlides = root.querySelectorAll('[data-fc-body-slide]');
    var dots = root.querySelectorAll('[data-fc-dot]');
    var pauseBtn = root.querySelector('[data-fc-pause]');
    var countEl = root.querySelector('[data-fc-count]');
    var hero = document.querySelector('[data-fc-hero]');
    var count = bodySlides.length;
    if (count <= 1) return;

    var index = 0;
    var timer = null;
    var switchTimer = null;
    var paused = false;
    var hovered = false;
    var interval = Math.max(2500, Number(root.getAttribute('data-fc-interval')) || 4500);
    var anchorInterval = Math.max(interval, Number(root.getAttribute('data-fc-anchor-interval')) || 7000);
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function pad(n) {
      return (n < 10 ? '0' : '') + n;
    }

    function pulse() {
      root.classList.remove('is-switching');
      void root.offsetWidth;
      root.classList.add('is-switching');
      if (switchTimer) clearTimeout(switchTimer);
      switchTimer = setTimeout(function () {
        root.classList.remove('is-switching');
      }, 950);
    }

    function show(n) {
      index = (n + count) % count;
      for (var i = 0; i < slides.length; i++) {
        var slide = slides[i];
        var on = Number(slide.getAttribute('data-fc-slide')) === index;
        slide.classList.toggle('on', on);
        if (on) slide.removeAttribute('aria-hidden');
        else slide.setAttribute('aria-hidden', 'true');
      }
      for (var j = 0; j < dots.length; j++) {
        var active = Number(dots[j].getAttribute('data-fc-dot')) === index;
        dots[j].classList.toggle('on', active);
        dots[j].setAttribute('aria-selected', active ? 'true' : 'false');
      }
      if (countEl) countEl.textContent = pad(index + 1) + ' / ' + pad(count);
      if (hero) {
        var slug = bodySlides[index].getAttribute('data-fc-slug');
        if (slug) hero.setAttribute('href', '/post/' + encodeURIComponent(slug));
      }
      pulse();
    }

    function stop() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    }

    function start() {
      stop();
      if (reduce || paused || hovered || document.hidden) return;
      var wait = bodySlides[index].hasAttribute('data-fc-anchor') ? anchorInterval : interval;
      timer = setTimeout(function () {
        show(index + 1);
        start();
      }, wait);
    }

    for (var k = 0; k < dots.length; k++) {
      dots[k].addEventListener('click', function () {
        show(Number(this.getAttribute('data-fc-dot')));
        start();
      });
    }

    if (pauseBtn) {
      pauseBtn.addEventListener('click', function () {
        paused = !paused;
        pauseBtn.textContent = paused ? '▶' : 'Ⅱ';
        pauseBtn.setAttribute('aria-label', paused ? '继续自动轮换' : '暂停自动轮换');
        pauseBtn.setAttribute('title', paused ? '继续自动轮换' : '暂停自动轮换');
        if (paused) stop();
        else start();
      });
    }

    root.addEventListener('mouseenter', function () {
      hovered = true;
      stop();
    });
    root.addEventListener('mouseleave', function () {
      hovered = false;
      start();
    });
    root.addEventListener('focusin', stop);
    root.addEventListener('focusout', function (e) {
      if (!root.contains(e.relatedTarget)) start();
    });
    document.addEventListener('visibilitychange', start);

    show(0);
    start();
  }

  function initSite() {
    bindCopy();
    bindZoom();
    bindSearch();
    bindFeaturedRotator();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initSite);
  else initSite();

  tickUptime();
  setInterval(tickUptime, 1000);
})();
