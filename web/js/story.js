import { mountAtlas } from './storyAtlas.js';
import { mountBridge } from './storyBridge.js';
import { mountFlow } from './storyFlow.js';
import { mountTrace } from './storyTrace.js';
import { mountGaps } from './storyGaps.js';
import { mountCommunity } from './storyCommunity.js';

const chapters = [
  { name: 'atlas', mount: mountAtlas, duration: 12 },
  { name: 'bridge', mount: mountBridge, duration: 20 },
  { name: 'flow', mount: mountFlow, duration: 20 },
  { name: 'trace', mount: mountTrace, duration: 22 },
  { name: 'gaps', mount: mountGaps, duration: 26 },
  { name: 'community', mount: mountCommunity, duration: 18 },
];

const byId = id => document.getElementById(id);

export function createStory(dataset, showDashboard) {
  const story = byId('story');
  const lab = byId('explore');
  const copy = byId('story-copy');
  const art = byId('story-art');
  const links = [...byId('chapters').querySelectorAll('a')];
  const back = byId('tour-prev');
  const next = byId('tour-next');
  const play = byId('tour-play');
  const method = byId('method');
  const fullscreen = byId('full-screen');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let index = -1;
  let unmount;
  let cues = [];
  let playing = false;
  let elapsed = 0;
  let previousTime;
  let frame;
  let edited = false;
  let traceEntry;
  let flowSettings;

  function playback(active) {
    playing = active;
    previousTime = null;
    play.setAttribute('aria-pressed', String(active));
    play.querySelector('span').textContent = active ? '暂停演示' : '自动演示';
    play.querySelector('path').setAttribute('d', active ? 'M6 4h4v16H6zM14 4h4v16h-4z' : 'M7 4l12 8-12 8z');
    cancelAnimationFrame(frame);
    if (active) frame = requestAnimationFrame(tick);
  }

  function tick(time) {
    if (previousTime !== null) elapsed += Math.min(250, time - previousTime) / 1000;
    previousTime = time;
    for (const cue of cues) {
      if (cue.done || elapsed < cue.seconds) continue;
      cue.done = true;
      cue.callback();
    }
    const progress = Math.min(elapsed / chapters[index].duration, 1);
    links[index].style.setProperty('--progress', progress * 100 + '%');
    if (progress >= 1) {
      if (index === chapters.length - 1) {
        playback(false);
        return;
      }
      history.replaceState(null, '', links[index + 1].hash);
      flowSettings = null;
      mount(index + 1);
    }
    frame = requestAnimationFrame(tick);
  }

  function track(preset) {
    // Store only IDs and analysis settings. Back/forward and reload can restore
    // this particular group without putting students in the shared page URL.
    history.pushState({ trace: preset }, '', '#trace');
    route(true);
  }

  // Keep the selected chapter and its controls mounted during a drill-down.
  function explore(preset) {
    if (location.hash !== '#explore') history.pushState(null, '', '#explore');
    playback(false);
    story.hidden = true;
    lab.hidden = false;
    document.body.dataset.view = 'explore';
    byId('tour-link').removeAttribute('aria-current');
    byId('lab-link').setAttribute('aria-current', 'page');
    showDashboard(preset, track);
    window.scrollTo(0, 0);
  }

  // A phone may show the introduction and the chart on separate screens.
  function revealChart() {
    if (!window.matchMedia('(max-width: 900px)').matches) return;
    const footer = play.closest('footer').offsetHeight;
    const rect = art.getBoundingClientRect();
    const movement = Math.min(rect.top, rect.bottom + footer + 12 - innerHeight);
    if (movement > 0) window.scrollBy({ top: movement, behavior: reducedMotion.matches ? 'instant' : 'smooth' });
  }

  function mount(position, restart = false) {
    const origin = unmount?.(chapters[position].name);
    index = position;
    elapsed = 0;
    previousTime = null;
    cues = [];
    const chapter = chapters[index];
    const gapEntry = chapter.name === 'gaps' && !restart ? history.state?.gaps : null;
    edited = Boolean(gapEntry);
    traceEntry = chapter.name === 'trace' ? history.state?.trace : null;
    story.dataset.chapter = chapter.name;
    byId('tour-link').href = links[index].hash;
    links.forEach((link, i) => {
      if (i === index) link.setAttribute('aria-current', 'step');
      else link.removeAttribute('aria-current');
      link.style.removeProperty('--progress');
    });
    back.disabled = index === 0;
    next.disabled = index === chapters.length - 1;
    copy.replaceChildren();
    art.replaceChildren();
    const actions = {
      explore,
      track,
      rememberFlow: settings => { flowSettings = settings; },
      rememberGaps: gaps => {
        if (location.hash === '#gaps') history.replaceState({ gaps }, '');
      },
      next: () => next.click(),
      cue: (seconds, callback) => cues.push({ seconds, callback, done: false }),
    };
    unmount = chapter.mount({ copy, art, dataset, actions, origin, traceEntry, flowSettings, gapEntry });
    actions.cue(3, revealChart);
    if (!reducedMotion.matches) {
      copy.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }],
        { duration: 410, easing: 'ease-out' });
      art.animate([{ opacity: 0.15 }, { opacity: 1 }], { duration: 420 });
    }
    window.scrollTo(0, 0);
  }

  function route(force = false) {
    if (location.hash === '#explore') return explore(history.state?.analysis);
    playback(false);
    lab.hidden = true;
    story.hidden = false;
    document.body.dataset.view = 'story';
    byId('lab-link').removeAttribute('aria-current');
    byId('tour-link').setAttribute('aria-current', 'page');
    const position = Math.max(0, links.findIndex(link => link.hash === location.hash));
    const groupChanged = chapters[position].name === 'trace' &&
      JSON.stringify(history.state?.trace) !== JSON.stringify(traceEntry);
    if (force || position !== index || groupChanged) mount(position);
    window.scrollTo(0, 0);
  }

  window.addEventListener('hashchange', () => route());
  // A normal link back to the tour has no history state. Retain an ad hoc
  // group while the active scene is still mounted.
  byId('tour-link').addEventListener('click', event => {
    if (story.hidden && traceEntry && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      event.preventDefault();
      history.pushState({ trace: traceEntry }, '', '#trace');
      route();
    }
  });
  back.onclick = () => links[index - 1]?.click();
  next.onclick = () => links[index + 1]?.click();
  play.onclick = () => {
    if (elapsed >= chapters[index].duration) {
      history.replaceState(null, '', links[0].hash);
      mount(0);
    } else if (edited) {
      flowSettings = null;
      mount(index, true);
    }
    playback(!playing);
  };
  function interrupt() {
    if (playing) playback(false);
    edited = true;
  }
  const stage = story.querySelector('.story-stage');
  stage.addEventListener('pointerdown', interrupt, true);
  stage.addEventListener('keydown', interrupt, true);
  window.addEventListener('keydown', event => {
    if (story.hidden || method.open || event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey ||
        event.target.closest('input, select, textarea, [role="slider"], [role="radiogroup"], canvas')) return;
    if (event.key === 'ArrowRight') next.click();
    if (event.key === 'ArrowLeft') back.click();
  });
  byId('method-open').onclick = () => {
    playback(false);
    method.showModal();
  };
  method.addEventListener('click', event => {
    if (event.target !== method) return;
    const rect = method.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) method.close();
  });
  fullscreen.hidden = !document.fullscreenEnabled;
  fullscreen.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      fullscreen.hidden = true;
    }
  };
  document.addEventListener('fullscreenchange', () => {
    const full = Boolean(document.fullscreenElement);
    fullscreen.title = full ? '退出全屏' : '进入全屏';
    fullscreen.setAttribute('aria-label', fullscreen.title);
    fullscreen.querySelector('path').setAttribute('d', full
      ? 'M9 4v5H4m16 0h-5V4m0 16v-5h5M4 15h5v5'
      : 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5');
  });
  route();
}
