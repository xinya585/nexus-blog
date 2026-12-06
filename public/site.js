/* Public-site behaviours: copy buttons inside code blocks + lazy video posters. */
(function () {
  function fmt(mins) {
    var d = Math.floor(mins / 1440);
    var h = Math.floor((mins % 1440) / 60);
    var m = mins % 60;
    if (d > 0) return d + ' 天' + (h > 0 ? ' ' + h + ' 小时' : '');
    if (h > 0) return h + ' 小时' + (m > 0 ? ' ' + m + ' 分钟' : '');
    return m + ' 分钟';
  }

  function tickUptime() {
    var el = document.querySelector('.uptime[data-since]');
    if (!el) return;
    var since = Number(el.dataset.since);
    if (!isFinite(since)) return;
    el.textContent = '已运行 ' + fmt(Math.max(0, Math.floor((Date.now() - since) / 60000)));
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

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindCopy);
  else bindCopy();

  tickUptime();
  setInterval(tickUptime, 30000);
})();
