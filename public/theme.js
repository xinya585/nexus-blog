/* NEXUS 主题：dark / light / auto —— 在 <head> 中同步加载，避免闪烁 */
(function () {
  var KEY = 'nx-theme';
  var root = document.documentElement;
  var mq = window.matchMedia('(prefers-color-scheme: dark)');

  function resolve(mode) {
    if (mode === 'light' || mode === 'dark') return mode;
    return mq.matches ? 'dark' : 'light';
  }

  function paint(mode) {
    var theme = resolve(mode);
    root.setAttribute('data-theme', theme);
    root.setAttribute('data-theme-mode', mode);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#f6f7fb' : '#04060c');
    var btns = document.querySelectorAll('[data-theme-set]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute('aria-pressed', btns[i].getAttribute('data-theme-set') === mode ? 'true' : 'false');
    }
  }

  function stored() {
    try {
      return localStorage.getItem(KEY) || 'auto';
    } catch (e) {
      return 'auto';
    }
  }

  // URL 预览参数优先，但不写入存储
  var param = new URLSearchParams(location.search).get('theme');
  var mode = param === 'light' || param === 'dark' || param === 'auto' ? param : stored();
  paint(mode);

  mq.addEventListener('change', function () {
    if (stored() === 'auto') paint('auto');
  });

  document.addEventListener('DOMContentLoaded', function () {
    paint(root.getAttribute('data-theme-mode') || mode);
  });

  document.addEventListener('click', function (e) {
    var el = e.target;
    var btn = el && el.closest ? el.closest('[data-theme-set]') : null;
    if (!btn) return;
    e.preventDefault();
    mode = btn.getAttribute('data-theme-set') || 'auto';
    try {
      if (param) history.replaceState(null, '', location.pathname);
      localStorage.setItem(KEY, mode);
    } catch (err) {}
    paint(mode);
  });
})();
