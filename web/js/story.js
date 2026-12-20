import { mountAtlas } from './storyAtlas.js';
import { mountBridge } from './storyBridge.js';
import { mountFlow } from './storyFlow.js';
import { mountTrace } from './storyTrace.js';
import { mountGaps } from './storyGaps.js';
import { mountCommunity } from './storyCommunity.js';
import { cancelFlight, flyStudents, motionOK } from './motion.js';
import { guidance, tourClock } from './tourTiming.js';

export const chapters = [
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
  const rate = byId('tour-rate');
  const reading = byId('tour-reading');
  const time = byId('tour-time');
  const caption = byId('tour-caption');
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
  let dashboard;
  let transitionFrame;
  let step = 0;

  function showReading() {
    if (index < 0) return;
    const name = chapters[index].name;
    const text = name === 'trace' && traceEntry
      ? (step < 4 ? '沿着选中组的轨迹，对比每个人的三项偏差。' : '切到全体，按反转组合查看每个人的位置。')
      : guidance[name][step] || guidance[name][0];
    const current = tourClock(chapters, index, elapsed);
    if (time.textContent !== current) time.textContent = current;
    if (caption.textContent === text) return;
    caption.textContent = text;
    caption.getAnimations().forEach(a => a.cancel());
    if (motionOK()) caption.animate([{ opacity: .25, transform: 'translateY(3px)' }, { opacity: 1, transform: 'none' }],
      { duration: 290, easing: 'ease-out' });
  }
  function takePositions() {
    cancelAnimationFrame(transitionFrame);
    cancelFlight();
    if (!motionOK()) return;
    return story.hidden ? dashboard?.anchors() : unmount?.anchors?.();
  }
  function arrive(from, target) {
    if (!from?.size || !target?.anchors) return;
    transitionFrame = requestAnimationFrame(() => flyStudents(from, target.anchors()));
  }

  function playback(active) {
    playing = active;
    previousTime = null;
    play.setAttribute('aria-pressed', String(active));
    play.querySelector('span').textContent = active ? '暂停演示' : '自动演示';
    play.querySelector('path').setAttribute('d', active ? 'M6 4h4v16H6zM14 4h4v16h-4z' : 'M7 4l12 8-12 8z');
    cancelAnimationFrame(frame);
    if (active) {
      reading.hidden = false;
      if (elapsed > 3) revealChart(true);
      showReading();
    }
    if (active) frame = requestAnimationFrame(tick);
  }

  function tick(time) {
    if (previousTime !== null) elapsed += Math.min(250, time - previousTime) * Number(rate.value) / 1000;
    previousTime = time;
    for (const cue of cues) {
      if (cue.done || elapsed < cue.seconds) continue;
      cue.done = true;
      if (cue.step) step = cue.step;
      cue.callback();
    }
    const progress = Math.min(elapsed / chapters[index].duration, 1);
    links[index].style.setProperty('--progress', progress * 100 + '%');
    showReading();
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
    const from = takePositions();
    if (location.hash !== '#explore') history.pushState(null, '', '#explore');
    playback(false);
    story.hidden = true;
    lab.hidden = false;
    document.body.dataset.view = 'explore';
    byId('tour-link').removeAttribute('aria-current');
    byId('lab-link').setAttribute('aria-current', 'page');
    window.scrollTo(0, 0);
    dashboard = showDashboard(preset, track);
    if (dashboard && preset?.ids?.length && matchMedia('(max-width: 1199px)').matches) {
      const stacked = matchMedia('(max-width: 760px)').matches;
      fitChart(lab.querySelector(stacked ? '.chart-panel' : '.chart-grid'), 0, true);
    }
    if (motionOK()) {
      lab.getAnimations().forEach(a => a.cancel());
      lab.animate([{ opacity: .3 }, { opacity: 1 }], { duration: 410, easing: 'ease-out' });
    }
    arrive(from, dashboard);
  }

  // A phone may show the introduction and the chart on separate screens.
  function fitChart(element, footer, immediate) {
    const rect = element.getBoundingClientRect();
    const movement = Math.min(rect.top, rect.bottom + footer + 12 - innerHeight);
    if (movement > 0) window.scrollBy({ top: movement, behavior: immediate || reducedMotion.matches ? 'instant' : 'smooth' });
  }

  function revealChart(immediate = false) {
    if (!window.matchMedia('(max-width: 900px)').matches) return;
    fitChart(art, play.closest('footer').offsetHeight, immediate);
  }

  function mount(position, restart = false, previous = null) {
    const direction = index < 0 ? 0 : Math.sign(position - index);
    const from = previous || takePositions();
    const origin = unmount?.(chapters[position].name);
    index = position;
    elapsed = 0;
    step = 0;
    previousTime = null;
    cues = [];
    const chapter = chapters[index];
    const gapEntry = chapter.name === 'gaps' && !restart ? history.state?.gaps : null;
    edited = Boolean(gapEntry || (chapter.name === 'flow' && flowSettings));
    traceEntry = chapter.name === 'trace' ? history.state?.trace : null;
    story.dataset.chapter = chapter.name;
    story.style.setProperty('--chapter', `"${String(index + 1).padStart(2, '0')}"`);
    byId('tour-link').href = links[index].hash;
    links.forEach((link, i) => {
      link.dataset.number = String(i + 1).padStart(2, '0');
      link.classList.toggle('visited', i < index);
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
      revealChart: () => revealChart(true),
      rememberFlow: settings => { flowSettings = settings; },
      rememberGaps: gaps => {
        if (location.hash === '#gaps') history.replaceState({ gaps }, '');
      },
      next: () => next.click(),
      cue: (seconds, callback) => cues.push({ seconds, callback, step: cues.length + 1 }),
    };
    unmount = chapter.mount({ copy, art, dataset, actions, origin, traceEntry, flowSettings, gapEntry });
    cues.push({ seconds: 3, callback: revealChart });
    if (playing) showReading();
    if (!reducedMotion.matches) {
      // Stagger the question, evidence and controls. Never transform the
      // target plot itself: the handoff uses its true screen coordinates.
      [...copy.children].forEach((item, i) => {
        item.animate([
          { opacity: 0, transform: `translate(${direction * 14}px, ${direction ? 5 : 12}px)` },
          { opacity: 1, transform: 'none' },
        ], { delay: Math.min(i, 5) * 60, duration: 460, fill: 'backwards', easing: 'cubic-bezier(.16,.64,.2,1)' });
      });
      // The atlas already passes its projected coordinates to the bridge graph.
      const linked = !origin && from?.size && unmount?.anchors;
      art.getAnimations().forEach(a => a.cancel());
      art.animate([{ opacity: .13 }, { opacity: 1 }], { duration: linked ? 650 : 410, easing: 'ease-out' });
      if (linked) arrive(from, unmount);
    }
    window.scrollTo(0, 0);
  }

  function route(force = false) {
    if (location.hash === '#explore') return explore(history.state?.analysis);
    const previous = story.hidden ? takePositions() : null;
    dashboard?.clearPreview();
    playback(false);
    reading.hidden = true;
    lab.hidden = true;
    story.hidden = false;
    document.body.dataset.view = 'story';
    byId('lab-link').removeAttribute('aria-current');
    byId('tour-link').setAttribute('aria-current', 'page');
    const position = Math.max(0, links.findIndex(link => link.hash === location.hash));
    // Fit a tracked group before the animation samples its destination. Keep
    // ordinary visits at the top so the chapter introduction remains visible.
    const follow = previous || (chapters[position].name === 'trace' && history.state?.trace) ||
      (chapters[position].name === 'flow' && flowSettings);
    const groupChanged = chapters[position].name === 'trace' &&
      JSON.stringify(history.state?.trace) !== JSON.stringify(traceEntry);
    if (force || position !== index || groupChanged) mount(position, false, previous);
    else if (previous) arrive(previous, unmount);
    window.scrollTo(0, 0);
    if (follow) revealChart(true);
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
  // Next and the right arrow use these same links. Carry an explicit flow
  // selection into the trace, while leaving modified clicks as normal links.
  links.find(link => link.hash === '#trace').addEventListener('click', event => {
    if (story.hidden || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (unmount?.follow?.()) event.preventDefault();
  });
  back.onclick = () => links[index - 1]?.click();
  next.onclick = () => links[index + 1]?.click();
  byId('tour-replay').onclick = () => {
    flowSettings = null;
    mount(index, true);
    playback(true);
  };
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
    reading.hidden = true;
    edited = true;
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && playing) playback(false);
  });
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
