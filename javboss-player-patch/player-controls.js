/* =============================================================================
 * JavBoss 网页播放器补丁：控制条显隐只跟「鼠标位置」有关。
 *
 * - 只有鼠标进入播放器底部热区（BOTTOM_ZONE 像素）时才给 .video-js 加
 *   javboss-bottom-hover，CSS 据此显示底部控制条（进度条/播放/音量等）。
 * - 键盘快捷键（a/z/s/x/d/c/f/v、空格、方向键等）不会动这个 class，
 *   所以按快捷键永远不会把控制条唤出来。
 * - 窗口模式：底部热区按 .player-shell 计算（控制条条带在 .player-shell 的
 *   padding-bottom 里，鼠标移下去仍算在热区）；全屏模式：按全屏的 .video-js 计算。
 *
 * 与 player-controls.css 配套使用，部署脚本见同目录 apply.ps1。
 * ========================================================================== */
(function () {
  'use strict';

  var BOTTOM_ZONE = 96; // 底部热区高度（px）

  function controlsTarget(el) {
    // 全屏时 video.js 把 .video-js 元素本身全屏，用它的 rect；
    // 窗口模式用 .player-shell（含下方控制条所在条带）。
    if (el.classList.contains('vjs-fullscreen')) return el;
    return el.closest('.player-shell') || el;
  }

  function update(e) {
    var players = document.querySelectorAll('.video-js');
    for (var i = 0; i < players.length; i++) {
      var el = players[i];
      if (!el.isConnected) continue;
      var target = controlsTarget(el);
      var rect = target.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      var inBottom =
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.bottom - BOTTOM_ZONE &&
        e.clientY <= rect.bottom;
      el.classList.toggle('javboss-bottom-hover', inBottom);
    }
  }

  function hideAll() {
    var players = document.querySelectorAll('.video-js.javboss-bottom-hover');
    for (var i = 0; i < players.length; i++) {
      players[i].classList.remove('javboss-bottom-hover');
    }
  }

  document.addEventListener('mousemove', update, { passive: true });
  // 鼠标移出窗口 / 窗口失焦时收起控制条
  document.addEventListener('mouseleave', hideAll);
  window.addEventListener('blur', hideAll);
})();
