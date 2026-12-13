// 书签脚本「存到 MediaTube」：在 ltxlib 作品页运行，把页面上已经显示出来的 magnet / ed2k 链接存到本机 MediaTube。
// 只读取当前页面（页面自带的作品信息、页面自己复制到剪贴板的内容）；不访问站点的任何接口，不翻页，不自动点击。
// 用法见 docs/crawl-tab/ltxlib-assistant.md；后端通过 GET /api/jav/bookmarklet 下发这段源码。
//
// 数据怎么送到本机（按顺序尝试，失败自动换下一种）：
//   1. fetch 直接 POST 到本机接口——多数站点可以；
//   2. ltxlib 这类站点有严格的 CSP（connect-src 只允许它自己），fetch 会被页面自己拦掉，
//      这时开一个小窗口打开本机的桥接页（GET /api/jav/bridge），用 postMessage 把数据交给它，由它保存；
//   3. 弹窗也被拦截时，把数据复制到剪贴板，由用户到 MediaTube 的「粘贴导入」里粘贴。
(function () {
  var ORIGIN = 'http://127.0.0.1:3002';
  var API = ORIGIN + '/api/jav/import';
  var RE = /magnet:\?[^\s"'<>]+|ed2k:\/\/[^\s"'<>]+/gi;
  var seen = {};
  var parts = location.pathname.split('/').filter(Boolean);
  var code = decodeURIComponent(parts[parts.length - 1] || '').toUpperCase();

  // 作品信息：页面自带一份初始数据（<script id="__LTX_INIT__">，里面有 code / 标题 / 女优 / 日期 / 封面），
  // 优先用它；没有或解析失败时退回页面标题与 og:image。
  function readItem() {
    try {
      var el = document.getElementById('__LTX_INIT__');
      if (!el) return null;
      var data = JSON.parse(el.textContent || el.innerText || '');
      var items = (data.firstPage && data.firstPage.items) || [];
      for (var i = 0; i < items.length; i++) {
        if (String(items[i].code || '').toUpperCase() === code) return items[i];
      }
      return null;
    } catch (error) {
      return null;
    }
  }

  var item = readItem();
  // 页面自带的作品目录（列表页会给出一批）：随数据一起发过去，用来给批量复制的链接补标题 / 封面
  var catalog = (function () {
    try {
      var el = document.getElementById('__LTX_INIT__');
      if (!el) return [];
      var data = JSON.parse(el.textContent || el.innerText || '');
      var list = (data.firstPage && data.firstPage.items) || [];
      var out = [];
      for (var i = 0; i < list.length; i++) {
        out.push({
          code: list[i].code,
          title: list[i].title_zh || list[i].title,
          cover: list[i].cover,
          actors: list[i].actors,
          date: list[i].date,
        });
      }
      return out;
    } catch (error) {
      return [];
    }
  })();
  var h1 = document.querySelector('h1');
  var coverMeta = document.querySelector('meta[property="og:image"]');
  var title = item
    ? String(item.title_zh || item.title || '')
    : ((h1 && h1.innerText) || document.title || '').replace(/\s+/g, ' ').trim();
  var cover = item ? String(item.cover || '') : coverMeta ? coverMeta.content || '' : '';
  var actors = item && item.actors && item.actors.length ? item.actors : [];
  var date = item ? String(item.date || '') : '';
  if (item && item.code) code = String(item.code).toUpperCase();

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
    }, 8000);
  }

  // ---- 方式 3：剪贴板（最后兜底）----
  function showText(text) {
    var wrap = document.createElement('div');
    wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center';
    var area = document.createElement('textarea');
    area.value = text;
    area.readOnly = true;
    area.style.cssText = 'width:min(720px,90vw);height:240px;padding:12px;border-radius:10px;border:0;font:12px/1.5 monospace';
    area.addEventListener('focus', function () {
      area.select();
    });
    wrap.appendChild(area);
    wrap.addEventListener('click', function (event) {
      if (event.target === wrap) wrap.remove();
    });
    document.body.appendChild(wrap);
    area.focus();
    area.select();
    note('自动保存被浏览器拦截：请全选复制弹出的文本，再到 MediaTube → 资源 → JAV → 粘贴导入', true);
  }

  function sendViaClipboard(payload) {
    var text = JSON.stringify(payload);
    try {
      var clip = navigator.clipboard;
      if (clip && clip.writeText) {
        clip.writeText(text).then(
          function () {
            note('已复制到剪贴板：到 MediaTube → 资源 → JAV → 粘贴导入，粘贴后点「导入」');
          },
          function () {
            showText(text);
          },
        );
        return;
      }
    } catch (error) {
      /* 落到下面的文本框 */
    }
    showText(text);
  }

  // ---- 方式 2：新窗口桥接页 + postMessage ----
  var bridge = null;
  var bridgeReady = false;
  var queue = [];

  function flush() {
    if (!bridgeReady || !bridge || bridge.closed) return;
    while (queue.length) bridge.postMessage({ type: 'jav-import', payload: queue.shift() }, ORIGIN);
  }

  window.addEventListener('message', function (event) {
    if (event.origin !== ORIGIN) return;
    var data = event.data || {};
    if (data.type === 'jav-bridge-ready') {
      bridgeReady = true;
      flush();
      return;
    }
    if (data.type === 'jav-import-result') {
      clearTimeout(bridgeTimer);
      if (data.ok) note('已保存 ' + data.added + ' 部作品到 MediaTube（库内共 ' + data.total + ' 部 / ' + data.links + ' 条链接）');
      else note('保存失败：' + data.error, true);
    }
  });

  var bridgeTimer = null;

  function sendViaBridge(payload) {
    if (!bridge || bridge.closed) {
      bridge = window.open(ORIGIN + '/api/jav/bridge', 'ltx_mediatube_bridge', 'popup=yes,width=400,height=150,left=24,top=24');
      bridgeReady = false;
    }
    if (!bridge) return false;
    queue.push(payload);
    flush();
    note('正在通过新窗口保存到 MediaTube…');
    // 迟迟收不到结果（后端没起来 / 窗口被关）：同时复制一份到剪贴板，避免数据丢失
    clearTimeout(bridgeTimer);
    bridgeTimer = setTimeout(function () {
      sendViaClipboard(payload);
    }, 10000);
    return true;
  }

  // ---- 方式 1：直接 fetch ----
  var directBlocked = false;

  // rawText：页面复制出来的原始内容（批量复制时里面常有每部作品的标题行，用来给链接归类）
  function send(links, rawText) {
    if (!links.length) return;
    var item = { code: code, title: title, cover: cover, actors: actors, date: date, source: location.href, links: links };
    if (rawText) item.text = String(rawText).slice(0, 200000);
    var payload = {
      items: [item],
      catalog: catalog,
    };
    if (directBlocked) {
      if (!sendViaBridge(payload)) sendViaClipboard(payload);
      return;
    }
    fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(payload) })
      .then(function (res) {
        return res.json().then(function (data) {
          return { ok: res.ok, status: res.status, data: data };
        });
      })
      .then(function (res) {
        if (!res.ok) throw new Error(res.data.error || 'HTTP ' + res.status);
        note('已保存 ' + links.length + ' 条链接到 MediaTube（库内共 ' + res.data.total + ' 部 / ' + res.data.links + ' 条链接）');
      })
      .catch(function () {
        // 第一次失败后记住：这个站点的页面不让 fetch 发到本机，之后直接走桥接页
        directBlocked = true;
        if (!sendViaBridge(payload)) sendViaClipboard(payload);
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

  // 挂钩页面的三种复制方式（页面自己的「复制 ed2k / 复制链接」按钮）：
  // 按钮一按，复制的内容就存下来（不管链接有没有以明文出现在页面结构里）
  try {
    var clip = navigator.clipboard;
    if (clip && clip.writeText) {
      var writeText = clip.writeText.bind(clip);
      clip.writeText = function (text) {
        send(extract(text), text);
        return writeText(text);
      };
    }
    if (clip && clip.write) {
      // ClipboardItem 写法：navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })])
      var write = clip.write.bind(clip);
      clip.write = function (items) {
        try {
          for (var i = 0; i < items.length; i++) {
            var types = items[i].types || [];
            for (var k = 0; k < types.length; k++) {
              if (!/^text\//i.test(types[k])) continue;
              items[i].getType(types[k]).then(function (blob) {
                blob.text().then(function (text) {
                  send(extract(text), text);
                });
              });
            }
          }
        } catch (error) {
          /* 读不到剪贴板内容就跳过 */
        }
        return write(items);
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
        var activeText = (active && (active.value || active.textContent)) || '';
        var selection = String(window.getSelection ? window.getSelection() : '');
        send(extract(activeText), activeText);
        send(extract(selection), selection);
      }
      return execCommand.apply(this, arguments);
    };
  } catch (error) {
    /* 忽略 */
  }
  // 兜底：监听 copy 事件（页面用别的办法触发复制时也能拿到当时选中的文字 / 输入框内容）
  document.addEventListener(
    'copy',
    function () {
      var active = document.activeElement;
      var activeText = (active && (active.value || active.textContent)) || '';
      var selection = String(window.getSelection ? window.getSelection() : '');
      send(extract(activeText), activeText);
      send(extract(selection), selection);
    },
    true,
  );

  var found = scan();
  send(found);
  note(
    found.length
      ? '页面上找到 ' + found.length + ' 条链接，正在保存…'
      : '已就绪：点页面上的「复制 ed2k / 复制链接」，链接会自动存到 MediaTube',
  );
})();
