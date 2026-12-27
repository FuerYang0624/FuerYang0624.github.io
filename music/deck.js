// Visual transport only. The native media element owns all playback decisions.
(() => {
  'use strict';
  const art = document.querySelector('.art');
  const audio = document.getElementById('audio');
  const play = document.getElementById('play');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  document.getElementById('deck-toggle').onclick = () => play.click();

  const arm = art.querySelector('.arm-tracking');
  function followGroove() {
    // Follow the groove from the edge of the record to the runout.
    const progress = audio.duration ? audio.currentTime / audio.duration : 0;
    arm.setAttribute('transform', 'rotate(' + (progress * 19) + ' 1220 127)');
  }
  audio.addEventListener('timeupdate', followGroove);
  audio.addEventListener('emptied', followGroove);

  const duration = 1500;
  const glide = 'cubic-bezier(.35,0,.2,1)';
  function choreograph(selector, frames) {
    // Hold the edge poses during the other parts' movements.
    if (frames[0].offset > 0) frames.unshift({...frames[0], offset:0});
    if (frames.at(-1).offset < 1) frames.push({...frames.at(-1), offset:1});
    const animation = art.querySelector(selector).animate(frames, {duration, fill:'both'});
    animation.pause();
    animation.currentTime = 0;
    return animation;
  }
  // Switch layers only while the whole record is clear of the sleeve.
  const sequence = [
    choreograph('.sleeve', [
      {transform:'translate(2%,3%) scale(.91) rotate(-4deg)', zIndex:2, easing:glide},
      {transform:'translate(1%,0) scale(.64) rotate(-3deg)', zIndex:2, offset:.36},
      {transform:'translate(1%,0) scale(.64) rotate(-3deg)', zIndex:0, offset:.37, easing:glide},
      {transform:'translate(3%,4%) scale(.78) rotate(-6deg)', zIndex:0, offset:.61},
    ]),
    choreograph('.vinyl', [
      {transform:'translateX(44%) scale(.94)', easing:glide},
      {transform:'translateX(73%) scale(.65)', offset:.36, easing:glide},
      {transform:'translateX(31%) scale(1)', offset:.61},
    ]),
    choreograph('.sleeve span', [
      {opacity:1, offset:.37},
      {opacity:0, offset:.45},
    ]),
    choreograph('.tonearm', [
      {opacity:0, offset:.46},
      {opacity:1, offset:.61},
    ]),
    choreograph('.arm-lift', [
      {transform:'rotate(-16deg) scale(1.02)', offset:.61, easing:glide},
      {transform:'rotate(0deg) scale(1.02)', filter:'drop-shadow(2px 5px 2px #03060899)', offset:.89, easing:'ease-in'},
      {transform:'rotate(0deg) scale(1)', filter:'drop-shadow(1px 1px 1px #03060899)'},
    ]),
  ];

  let source = audio.src;
  let rate = 0;
  let sounding = !audio.paused && audio.readyState >= 3;
  function sync() {
    const active = !audio.paused && !audio.ended && !audio.error;
    if (reduce.matches) {
      source = audio.src;
      rate = 0;
      for (const animation of sequence) {
        animation.pause();
        animation.currentTime = active ? duration : 0;
      }
      art.classList.remove('spinning');
      return;
    }
    const elapsed = sequence[0].currentTime;
    if (elapsed <= 0) source = audio.src;
    const swap = source !== audio.src;
    const engage = active && !swap;
    const seated = elapsed >= duration;
    art.classList.toggle('spinning', engage && seated && sounding);

    // Reverse in place on rapid pause/resume. For a new source, first stow the old disc.
    const target = engage ? (seated ? 0 : 1) : (elapsed <= 0 ? 0 : swap ? -3.4 : -1.6);
    if (target === rate) return;
    rate = target;
    if (!rate) return;
    for (const animation of sequence) {
      animation.playbackRate = rate;
      animation.play();
    }
  }
  sequence[0].onfinish = sync;
  for (const event of ['play','playing','pause','waiting','ended','error','emptied','loadstart']) {
    audio.addEventListener(event, () => {
      sounding = event === 'playing';
      sync();
    });
  }
  reduce.addEventListener('change', sync);
  sync();
})();
