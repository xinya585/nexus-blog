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

  function tickUptime() {
    var nodes = document.querySelectorAll('.uptime[data-since]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var since = Number(el.dataset.since);
      if (!isFinite(since)) continue;
      el.textContent = (el.dataset.prefix || '') + fmt(Math.max(0, Math.floor((Date.now() - since) / 1000)));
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

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindCopy);
  else bindCopy();

  tickUptime();
  setInterval(tickUptime, 1000);
})();
