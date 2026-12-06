/* Public-site behaviours: copy buttons inside code blocks + lazy video posters. */
(function () {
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
            btn.textContent = 'copied';
            setTimeout(function () {
              btn.textContent = 'copy';
            }, 1400);
          },
          function () {
            btn.textContent = 'failed';
          }
        );
      });
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindCopy);
  else bindCopy();
})();
