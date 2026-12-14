// Class video player: a YouTube embed (live or recorded) wrapped in our own controls, with the viewer's name/email floating over the picture.
//  * YouTube's own bar is turned off (controls=0, fs=0); we talk to the embed with postMessage (no extra script needed).
//  * Our own fullscreen button fullscreens the whole box, so the watermark stays on the picture.
//  * If YouTube does not answer (blocked / old browser), the player falls back to YouTube's normal controls after a few seconds.
import { bn, $ } from './lib.js';

const YT = 'https://www.youtube-nocookie.com';
const RATES = [0.75, 1, 1.25, 1.5, 2];
const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60, p = (n) => String(n).padStart(2, '0'); return bn(h ? `${h}:${p(m)}:${p(x)}` : `${m}:${p(x)}`); };
const SVG = {
  play: '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
  back: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/><text x="12" y="15.5" font-size="7" font-weight="700" fill="currentColor" stroke="none" text-anchor="middle">15</text></svg>',
  fwd: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/><text x="12" y="15.5" font-size="7" font-weight="700" fill="currentColor" stroke="none" text-anchor="middle">15</text></svg>',
  vol: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M3 9v6h4l5 4V5L7 9z"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  mute: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M3 9v6h4l5 4V5L7 9z"/><path d="M16 9l5 6M21 9l-5 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  full: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  exit: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>',
};

/** box: the .lv-video element. opts: { src, title, mark, live, autoplay } */
export function mountPlayer(box, { src, title = '', mark = '', live = false, iframeId = 'yt' }) {
  const base = src.replace(/[?&]autoplay=1/, '');
  const join = base.includes('?') ? '&' : '?';
  const ctl = `${base}${join}enablejsapi=1&controls=0&disablekb=1&fs=0&iv_load_policy=3&modestbranding=1&playsinline=1&autoplay=1&origin=${encodeURIComponent(location.origin)}`;
  box.classList.add('lvp');
  box.innerHTML = `<iframe id="${iframeId}" src="${ctl}" title="${title.replace(/"/g, '&quot;')}" allow="autoplay; encrypted-media; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin"></iframe>
    <div class="lvp-click" aria-hidden="true"></div>
    ${live ? '<span class="lv-badge lvp-live">● Live</span>' : ''}
    <div class="lvp-wm" aria-hidden="true"></div><div class="lvp-wm2" aria-hidden="true"></div>
    <div class="lvp-wait">ভিডিও লোড হচ্ছে…</div>
    <div class="lvp-bar">
      <input type="range" class="lvp-seek" min="0" max="1000" value="0" step="1" aria-label="সময়" disabled>
      <div class="lvp-row">
        <button type="button" class="lvp-b" data-a="back" aria-label="১৫ সেকেন্ড পেছনে">${SVG.back}</button>
        <button type="button" class="lvp-b big" data-a="play" aria-label="চালান/থামান">${SVG.play}</button>
        <button type="button" class="lvp-b" data-a="fwd" aria-label="১৫ সেকেন্ড সামনে">${SVG.fwd}</button>
        <span class="lvp-time" data-t></span>
        <span class="grow"></span>
        ${live ? '<button type="button" class="lvp-b txt" data-a="golive" hidden>● লাইভে যান</button>' : ''}
        <button type="button" class="lvp-b" data-a="mute" aria-label="শব্দ">${SVG.vol}</button>
        <input type="range" class="lvp-vol" min="0" max="100" value="100" aria-label="ভলিউম">
        <div class="lvp-menu-wrap"><button type="button" class="lvp-b txt" data-a="speed" aria-label="গতি">1×</button>
          <div class="lvp-menu" hidden>${RATES.map((r) => `<button type="button" data-r="${r}">${bn(r)}×</button>`).join('')}</div></div>
        <button type="button" class="lvp-b" data-a="full" aria-label="ফুলস্ক্রিন">${SVG.full}</button>
      </div>
    </div>`;
  const ifr = $('iframe', box), bar = $('.lvp-bar', box), seek = $('.lvp-seek', box), vol = $('.lvp-vol', box), timeEl = $('[data-t]', box), wait = $('.lvp-wait', box);
  const wm = $('.lvp-wm', box), wm2 = $('.lvp-wm2', box), menu = $('.lvp-menu', box);
  wm.textContent = wm2.textContent = mark;

  const st = { playing: false, cur: 0, dur: 0, rate: 1, volume: 100, muted: false, got: false, dragging: false, dead: false };
  const send = (func, args = []) => { try { ifr.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args }), YT); } catch { /* not ready */ } };
  const timers = [];
  const cleanup = () => { st.dead = true; timers.forEach(clearInterval); timers.forEach(clearTimeout); removeEventListener('message', onMsg); document.removeEventListener('fullscreenchange', onFs); document.removeEventListener('webkitfullscreenchange', onFs); };

  // ---- messages from the embed
  function onMsg(e) {
    if (e.source !== ifr.contentWindow) return;
    let d = e.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch { return; } }
    if (!d || typeof d !== 'object') return;
    if (d.event === 'onReady') { st.got = true; }
    const info = d.event === 'infoDelivery' || d.event === 'initialDelivery' ? d.info : null;
    if (!info) return;
    st.got = true; wait.hidden = true;
    if (info.playerState != null) st.playing = info.playerState === 1 || info.playerState === 3;
    if (info.currentTime != null) st.cur = info.currentTime;
    if (info.duration != null) st.dur = info.duration;
    if (info.playbackRate != null) st.rate = info.playbackRate;
    if (info.volume != null) st.volume = info.volume;
    if (info.muted != null) st.muted = !!info.muted;
    paint();
  }
  addEventListener('message', onMsg);
  // say hello until the embed answers
  let tries = 0;
  const hello = () => { if (st.got || st.dead) return; tries++; try { ifr.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), YT); } catch { /* ignore */ } };
  ifr.addEventListener('load', () => { hello(); timers.push(setInterval(hello, 600)); });
  // no answer at all → give the student YouTube's normal player
  timers.push(setTimeout(() => {
    if (st.got || st.dead) return;
    ifr.src = `${base}${join}autoplay=1&rel=0`; ifr.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen'); ifr.setAttribute('allowfullscreen', '');
    $('.lvp-click', box)?.remove(); bar.remove(); wait.remove(); box.classList.add('lvp-native');
  }, 9000));

  // ---- paint
  function paint() {
    $('[data-a=play]', box).innerHTML = st.playing ? SVG.pause : SVG.play;
    $('[data-a=mute]', box).innerHTML = st.muted || st.volume === 0 ? SVG.mute : SVG.vol;
    $('[data-a=speed]', box).textContent = `${bn(st.rate)}×`;
    $$menu().forEach((b) => b.classList.toggle('on', Number(b.dataset.r) === st.rate));
    const hasDur = st.dur > 1;
    seek.disabled = !hasDur;
    if (hasDur && !st.dragging) seek.value = Math.round((st.cur / st.dur) * 1000);
    const behind = hasDur ? st.dur - st.cur : 0;
    timeEl.textContent = live ? (behind > 12 ? `${fmt(st.cur)} · লাইভ থেকে ${fmt(behind)} পিছনে` : 'সরাসরি') : hasDur ? `${fmt(st.cur)} / ${fmt(st.dur)}` : fmt(st.cur);
    const gl = $('[data-a=golive]', box); if (gl) gl.hidden = !(hasDur && behind > 12);
    box.classList.toggle('paused', !st.playing);
    if (!st.dragging) vol.value = st.muted ? 0 : st.volume;
  }
  const $$menu = () => [...menu.querySelectorAll('button')];

  // ---- actions
  const toggle = () => { send(st.playing ? 'pauseVideo' : 'playVideo'); st.playing = !st.playing; paint(); };
  const jump = (to) => { const t = Math.max(0, st.dur > 1 ? Math.min(to, st.dur) : to); send('seekTo', [t, true]); st.cur = t; paint(); };
  const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
  function toggleFs() {
    if (fsEl() === box || box.classList.contains('lvp-pseudo')) {
      box.classList.remove('lvp-pseudo'); document.body.classList.remove('lvp-lock');
      (document.exitFullscreen || document.webkitExitFullscreen)?.call(document); screen.orientation?.unlock?.();
    } else if (box.requestFullscreen || box.webkitRequestFullscreen) {
      Promise.resolve((box.requestFullscreen || box.webkitRequestFullscreen).call(box)).then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => pseudo());
    } else pseudo();
    function pseudo() { box.classList.add('lvp-pseudo'); document.body.classList.add('lvp-lock'); onFs(); }
    setTimeout(onFs, 150);
  }
  function onFs() { const on = fsEl() === box || box.classList.contains('lvp-pseudo'); $('[data-a=full]', box).innerHTML = on ? SVG.exit : SVG.full; box.classList.toggle('lvp-full', on); }
  document.addEventListener('fullscreenchange', onFs); document.addEventListener('webkitfullscreenchange', onFs);

  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-a],[data-r]'); if (!b || !box.contains(b)) return;
    if (b.dataset.r) { send('setPlaybackRate', [Number(b.dataset.r)]); st.rate = Number(b.dataset.r); menu.hidden = true; paint(); return; }
    const a = b.dataset.a;
    if (a === 'play') toggle(); else if (a === 'back') jump(st.cur - 15); else if (a === 'fwd') jump(st.cur + 15);
    else if (a === 'golive') jump(st.dur);
    else if (a === 'mute') { if (st.muted || st.volume === 0) { send('unMute'); send('setVolume', [st.volume || 100]); st.muted = false; } else { send('mute'); st.muted = true; } paint(); }
    else if (a === 'speed') menu.hidden = !menu.hidden;
    else if (a === 'full') toggleFs();
  });
  $('.lvp-click', box).addEventListener('click', () => { if (!menu.hidden) { menu.hidden = true; return; } toggle(); });
  $('.lvp-click', box).addEventListener('dblclick', toggleFs);
  seek.addEventListener('input', () => { st.dragging = true; });
  seek.addEventListener('change', () => { st.dragging = false; if (st.dur > 1) jump((Number(seek.value) / 1000) * st.dur); });
  vol.addEventListener('input', () => { const v = Number(vol.value); st.volume = v; st.muted = v === 0; send('setVolume', [v]); send(v === 0 ? 'mute' : 'unMute'); paint(); });
  box.tabIndex = 0;
  box.addEventListener('keydown', (e) => {
    if (e.target.matches('input')) return;
    if (e.key === ' ' || e.key === 'k') { e.preventDefault(); toggle(); } else if (e.key === 'ArrowLeft') jump(st.cur - 10); else if (e.key === 'ArrowRight') jump(st.cur + 10) ; else if (e.key === 'f') toggleFs();
  });

  // ---- bar auto-hide while playing
  let hideT = 0;
  const wake = () => { box.classList.add('lvp-show'); clearTimeout(hideT); hideT = setTimeout(() => { if (st.playing && menu.hidden) box.classList.remove('lvp-show'); }, 3000); };
  ['mousemove', 'touchstart', 'pointerdown', 'focusin'].forEach((ev) => box.addEventListener(ev, wake, { passive: true }));
  wake();

  // ---- the floating name: jumps to a new place every few seconds so it cannot simply be cropped out
  const spots = [[4, 6], [60, 8], [30, 38], [62, 52], [6, 62], [38, 22], [55, 30], [10, 40]];
  let sp = Math.floor(Math.random() * spots.length);
  const move = () => { sp = (sp + 1 + Math.floor(Math.random() * (spots.length - 1))) % spots.length; wm.style.left = spots[sp][0] + '%'; wm.style.top = spots[sp][1] + '%'; };
  move(); timers.push(setInterval(move, 7000));

  return { destroy: cleanup, el: box };
}
