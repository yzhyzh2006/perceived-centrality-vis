import { playbackIds } from './linkedPairs.js';
import { motionOK } from './motion.js';

export function revealPair(grid) {
  const rect = grid.getBoundingClientRect();
  if (rect.top >= 0 && rect.bottom <= innerHeight) return;
  grid.scrollIntoView({ behavior: motionOK() ? 'smooth' : 'instant', block: rect.height > innerHeight ? 'start' : 'center' });
}

// This player has no write access to the dashboard selection or its undo
// stack. The last frame restores the exact cohort and manual network class.
export function createLinkedPlayback(grid, show) {
  const play = grid.querySelector('#link-play');
  const title = play.querySelector('span');
  const icon = play.querySelector('path');
  const next = grid.querySelector('#link-next');
  const stop = grid.querySelector('#link-stop');
  const position = grid.querySelector('#link-position');
  const bar = grid.querySelector('.link-console');
  let ids = [], index = -1, timer;

  function sync() {
    const playing = !!timer;
    const replay = ids.length === 1;
    title.textContent = playing ? '暂停' : replay ? '重播联动' : index < 0 ? '逐人播放' : '继续播放';
    play.title = playing ? '暂停在当前学生' : replay ? '重播此人的双图联动' : '依次预览范围内的学生，保留原选择';
    icon.setAttribute('d', playing ? 'M6 5h4v14H6zM14 5h4v14h-4z' : 'M7 5l11 7-11 7z');
    position.hidden = stop.hidden = index < 0;
    next.hidden = replay;
    next.disabled = play.disabled = !ids.length;
    position.textContent = index < 0 ? '' : `${index + 1} / ${ids.length}`;
    bar.style.setProperty('--progress', (index < 0 ? 0 : 100 * (index + 1) / ids.length) + '%');
  }

  function pause() {
    clearTimeout(timer);
    timer = null;
    sync();
  }
  function reset() {
    index = -1;
    pause();
  }
  function finish() {
    reset();
    show(null);
  }
  function advance() {
    if (index + 1 === ids.length) return finish();
    index++;
    show(ids[index]);
    schedule();
  }
  function schedule() {
    timer = setTimeout(advance, 2700);
    sync();
  }
  play.onclick = () => {
    if (timer) return pause();
    revealPair(grid);
    if (index < 0 || ids.length === 1) {
      index = 0;
      show(ids[index]);
    }
    schedule();
  };
  next.onclick = () => {
    revealPair(grid);
    index = (index + 1) % ids.length;
    pause();
    show(ids[index]);
  };
  stop.onclick = finish;
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && index >= 0) finish();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && timer) pause();
  });
  return {
    reset,
    update({ nodes, selectedIds, selectionSource, reversal }, currentClass) {
      const scope = selectedIds.size || selectionSource ? selectedIds : null;
      ids = playbackIds(nodes, scope, reversal.ids, currentClass);
      reset();
    },
  };
}
