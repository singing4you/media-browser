// 书签脚本「存到 MediaTube」：在 ltxlib 作品页运行，把页面上已经显示出来的 magnet / ed2k 链接存到本机 MediaTube。
// 只读取当前页面、页面自己复制到剪贴板的内容和页面的标题/封面；不访问站点的任何接口，不翻页，不自动点击。
// 用法见 docs/crawl-tab/ltxlib-assistant.md；后端通过 GET /api/jav/bookmarklet 下发这段源码。
(function () {
  var API = 'http://127.0.0.1:3002/api/jav/import';
  var RE = /magnet:\?[^\s"'<>]+|ed2k:\/\/[^\s"'<>]+/gi;
  var seen = {};
  var parts = location.pathname.split('/').filter(Boolean);
  var code = decodeURIComponent(parts[parts.length - 1] || '').toUpperCase();
  var h1 = document.querySelector('h1');
  var title = ((h1 && h1.innerText) || document.title || '').replace(/\s+/g, ' ').trim();
  var coverMeta = document.querySelector('meta[property="og:image"]');
  var cover = coverMeta ? coverMeta.content || '' : '';

  function extract(text) {
    var found = String(text || '').match(RE) || [];
    var out = [];
    for (var i = 0; i < found.length; i++) {
      if (!seen[found[i]]) {
        seen[found[i]] = 1;
        out.push(found[i]);
      }
    }
    return out;
  }

  function note(message, isError) {
    var el = document.getElementById('__ltx_save_note');
    if (!el) {
      el = document.createElement('div');
      el.id = '__ltx_save_note';
      el.style.cssText =
        'position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:360px;padding:10px 14px;' +
        'border-radius:10px;font:13px/1.5 system-ui,sans-serif;color:#fff;box-shadow:0 8px 24px rgba(0,0,0,.5)';
      document.body.appendChild(el);
    }
    el.style.background = isError ? '#7f1d1d' : '#1e1f29';
    el.textContent = message;
    clearTimeout(el.__timer);
    el.__timer = setTimeout(function () {
      el.remove();
    }, 6000);
  }

  function send(links) {
    if (!links.length) return;
    fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ items: [{ code: code, title: title, cover: cover, source: location.href, links: links }] }),
    })
      .then(function (res) {
        return res.json().then(function (data) {
          return { ok: res.ok, status: res.status, data: data };
        });
      })
      .then(function (res) {
        if (!res.ok) throw new Error(res.data.error || 'HTTP ' + res.status);
        note('已保存 ' + links.length + ' 条链接到 MediaTube（库内共 ' + res.data.total + ' 部 / ' + res.data.links + ' 条）');
      })
      .catch(function (error) {
        note('保存失败：' + error.message + '（确认 MediaTube 后端在运行）', true);
      });
  }

  // 扫一遍当前页面：链接、任意属性值、可见文字里出现的 magnet / ed2k
  function scan() {
    var links = [];
    var anchors = document.querySelectorAll('a[href]');
    for (var i = 0; i < anchors.length; i++) links = links.concat(extract(anchors[i].getAttribute('href')));
    var all = document.querySelectorAll('*');
    for (var k = 0; k < all.length; k++) {
      var attrs = all[k].attributes;
      for (var a = 0; a < attrs.length; a++) {
        var value = attrs[a].value;
        if (value && value.length < 4000 && /^(magnet:|ed2k:)/i.test(value)) links = links.concat(extract(value));
      }
    }
    return links.concat(extract(document.body ? document.body.innerText : ''));
  }

  // 页面自己的「复制 ed2k / 复制链接」按钮通常走剪贴板 API：挂钩它，按钮一按就把复制的内容存下来
  try {
    var clip = navigator.clipboard;
    if (clip && clip.writeText) {
      var writeText = clip.writeText.bind(clip);
      clip.writeText = function (text) {
        send(extract(text));
        return writeText(text);
      };
    }
  } catch (error) {
    /* 没有剪贴板 API：只靠页面扫描 */
  }
  try {
    var execCommand = document.execCommand;
    document.execCommand = function (command) {
      if (String(command).toLowerCase() === 'copy') {
        var active = document.activeElement;
        send(extract((active && (active.value || active.textContent)) || ''));
        send(extract(String(window.getSelection ? window.getSelection() : '')));
      }
      return execCommand.apply(this, arguments);
    };
  } catch (error) {
    /* 忽略 */
  }

  var found = scan();
  send(found);
  note(
    found.length
      ? '页面上找到 ' + found.length + ' 条链接，正在保存…'
      : '已就绪：点页面上的「复制 ed2k / 复制链接」，链接会自动存到 MediaTube',
  );
})();
