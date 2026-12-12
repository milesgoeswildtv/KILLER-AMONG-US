import { suspects } from '../../../../../public/characters.js';
import { artwork, profileMedia, scenes } from './manifest.js';
import { createArchive, mediaURL } from './archive.js';

const files = import.meta.glob('../../../../../public/characters/*/{suspect,killer,profile}.webp', {
  eager: true, query: '?url', import: 'default',
});
const cardURL = path => files['../../../../../public' + path];
export const characterPortrait = id => artwork[id] ? mediaURL(artwork[id].portrait) : null;
const sections = [['display','Graphics'], ['audio','Audio'], ['controls','Controls'], ['files','Load Files']];
const $ = selector => document.querySelector(selector);
function tag(name, text, className) {
  const el = document.createElement(name);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
}
function action(label, handler, className) {
  const el = tag('button', label, className);
  el.type = 'button';
  el.onclick = handler;
  return el;
}

export function frontEnd({ preferences, openSettings, menuAudio, menuCue, deepLink }) {
  const root = $('#lobby'), body = $('.ad-body'), back = $('#ad-back');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const panels = {
    home: $('#ad-home'), create: $('#ad-access'), join: $('#ad-access'), roster: $('#ad-roster'),
    profile: $('#ad-profile'), settings: $('#ad-settings'), lobby: $('#seated'), loading: $('#ad-loading'), results: $('#results'),
  };
  let current, phase = null, available = false, connected = false, busy = false, selected, tab = 'display', role = 'survivor', preview = null;
  let roster = suspects, scene, introTimer;
  const archive = createArchive($('#archive-frames'), next => {
    scene = next;
    $('#archive-caption').textContent = next && next.id !== 'fallback' ? next.name : '';
    menuAudio(current !== 'game' && current !== 'loading', next);
  });
  function configure() {
    const options = preferences();
    root.dataset.reduced = String(options.motion === false || reduced.matches);
    root.dataset.effects = String(options.effects !== false);
    archive.configure(options);
  }
  configure();
  function manageAccess() {
    $('#create-form').hidden = current !== 'create' || !available;
    $('#join-form').hidden = current !== 'join';
    $('#account').hidden = available || !connected;
    $('#ad-access').setAttribute('aria-busy', String(busy));
    $('#create').disabled = busy || !available;
    $('#join-form button').disabled = busy || !available;
    $('#ad-retry').hidden = connected || busy;
  }
  function endIntro() {
    clearTimeout(introTimer);
    delete root.dataset.intro;
    $('#skip-intro').hidden = true;
    if (!sessionStorage.getItem('kau-after-dark-intro')) sessionStorage.setItem('kau-after-dark-intro', 'seen');
  }
  function go(next, { focus = true, keepMessage = false } = {}) {
    if (current === next) return;
    current = next;
    root.dataset.screen = next;
    root.hidden = next === 'game';
    document.documentElement.classList.toggle('in-match', next === 'game');
    $('#game').hidden = next !== 'game';
    for (const panel of new Set(Object.values(panels))) panel.hidden = panel !== panels[next];
    back.hidden = ['home', 'lobby', 'loading', 'results', 'game'].includes(next);
    $('#ad-back-label').textContent = next === 'profile' ? 'The Shit List' : phase === 'lobby' ? 'Lobby' : 'Home';
    body.scrollTop = 0;
    if (!keepMessage) $('#lobby-message').textContent = '';
    if (next !== 'home') endIntro();
    if (['create', 'join'].includes(next)) {
      $('#ad-access-title').textContent = next + ' lobby';
      manageAccess();
    } else if (next === 'roster') drawRoster();
    else if (next === 'profile') drawProfile();
    else if (next === 'settings') settings();
    if (next !== 'profile') clearProfile();
    archive.activate(next !== 'game' && next !== 'loading', next === 'profile' ? profileBackdrop() : null);
    menuAudio(next !== 'game' && next !== 'loading', scene);
    if (focus) (next === 'home' ? $('#ad-home button') : panels[next]?.querySelector('h2'))?.focus({preventScroll:true});
  }
  function drawRoster() {
    const list = $('#ad-cast');
    list.replaceChildren(...roster.map(person => {
      const tile = action('', () => {
        menuCue();
        selected = person.id;
        role = 'survivor';
        preview = null;
        go('profile');
      }, 'cast-entry');
      const art = tag('img');
      art.alt = '';
      art.loading = 'lazy';
      art.decoding = 'async';
      art.src = characterPortrait(person.id);
      tile.append(art, tag('strong', person.name), tag('small', person.title));
      return tile;
    }));
  }
  function clearProfile() {
    const section = $('#ad-profile');
    const video = section.querySelector('video');
    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
    section.replaceChildren();
  }
  function profileBackdrop() {
    const custom = profileMedia[selected];
    const fallback = scenes.find(entry => entry.id === 'portrait-' + selected);
    const requested = scenes.find(entry => entry.id === (custom?.roles?.[role]?.backdrop ?? custom?.backdrop));
    const backdrop = requested?.type === 'image' ? requested : fallback;
    return {...backdrop,id:backdrop.id + ':' + role,audio:custom?.roles?.[role]?.audio ?? backdrop.audio};
  }
  function drawProfile() {
    const info = roster.find(person => person.id === selected);
    const section = $('#ad-profile');
    const heading = tag('h2', info.name);
    heading.tabIndex = -1;
    const art = tag('div', '', 'cast-art');
    const data = profileMedia[info.id];
    const cards = () => cardURL(role === 'survivor' ? info.goldCard : info.killerCard);
    const featured = data?.previews?.find(entry => entry.id === preview && (!entry.role || entry.role === role));
    const media = featured ?? data?.roles?.[role] ?? (role === 'survivor' ? data?.idle : null);
    function showStill(source, label) {
      const portrait = tag('img');
      portrait.alt = label ?? info.name + ' · ' + role + ' card';
      portrait.src = source;
      art.replaceChildren(portrait);
    }
    if (media?.src && media.type === 'image') showStill(mediaURL(media.src), media.label);
    else if (media?.src && preferences().motion !== false && preferences().animate !== false && !reduced.matches) {
      const video = tag('video');
      video.muted = video.loop = video.playsInline = video.autoplay = true;
      video.src = mediaURL(media.src);
      if (media.poster) video.poster = mediaURL(media.poster);
      video.setAttribute('aria-label', media.label ?? info.name + ' idle animation');
      video.onerror = () => showStill(media.poster ? mediaURL(media.poster) : cards(), media.label);
      art.append(video);
    } else showStill(media?.poster ? mediaURL(media.poster) : cards(), media?.label);
    const tabs = tag('div', '', 'ad-tabs');
    for (const mode of ['survivor', 'killer']) {
      const control = action(mode, () => {
        if (role === mode) return;
        menuCue();
        role = mode;
        preview = null;
        drawProfile();
        archive.activate(true, profileBackdrop());
        section.querySelector('[aria-pressed="true"]')?.focus();
      });
      control.setAttribute('aria-pressed', String(role === mode));
      tabs.append(control);
    }
    const copy = tag('div', '', 'cast-copy');
    copy.append(heading, tag('p', info.title, 'cast-title'), tabs);
    const previews = data?.previews?.filter(entry => !entry.role || entry.role === role);
    if (previews?.length) {
      const options = tag('select');
      const picker = tag('label', 'Character presentation');
      for (const [id,label] of [['','Default'],...previews.map(entry => [entry.id,entry.label])]) {
        const option = tag('option',label);
        option.value = id;
        options.append(option);
      }
      options.value = preview ?? '';
      options.onchange = () => {
        preview = options.value;
        drawProfile();
        section.querySelector('select')?.focus();
      };
      picker.append(options);
      copy.append(picker);
    }
    for (const [label, value] of [['Biography',data?.bio], ['Personality',data?.personality], ['Signature weapon',data?.weapon],
      ['Role',data?.role], ['Abilities',data?.abilities?.[role]?.join(' · ')], ['Status effects',data?.statuses?.[role]?.join(' · ')],
      ['Cosmetics',data?.cosmetics?.join(' · ')]]) {
      if (value) copy.append(tag('h3', label), tag('p', value));
    }
    const dossier = cardURL(info.profile);
    if (dossier) {
      const link = tag('a','Open character artwork', 'ad-text');
      Object.assign(link, {href:dossier,target:'_blank',rel:'noopener'});
      copy.append(link);
    }
    clearProfile();
    section.append(copy, art);
  }
  function settings() {
    const nav = $('#ad-settings-nav');
    nav.replaceChildren(...sections.map(([id, title]) => {
      const control = action(title, () => {
        tab = id;
        menuCue();
        settings();
        nav.querySelector('[aria-pressed="true"]')?.focus();
      });
      control.setAttribute('aria-pressed', String(tab === id));
      return control;
    }));
    const area = $('#ad-setting-area');
    area.hidden = tab === 'files';
    $('#ad-files').hidden = tab !== 'files';
    if (tab !== 'files') openSettings(tab, area);
    if (tab === 'files' && $('#prepare-files').hidden) $('#prepare-status').textContent = 'Package preparation is unavailable in this browser or build.';
  }
  for (const control of document.querySelectorAll('[data-screen-target]')) control.onclick = () => {
    menuCue();
    go(control.dataset.screenTarget);
  };
  back.onclick = () => {
    const from = current;
    menuCue();
    go(from === 'profile' ? 'roster' : phase === 'lobby' ? 'lobby' : 'home');
    if (from === 'profile') {
      const index = roster.findIndex(person => person.id === selected);
      $('#ad-cast').children[index]?.focus();
    } else if (!phase) document.querySelector('#ad-home [data-screen-target="' + from + '"]')?.focus();
  };
  $('#skip-intro').onclick = endIntro;
  $('#ad-title').addEventListener('animationend', event => {
    if (event.animationName === 'ad-intro-wordmark') endIntro();
  });
  window.addEventListener('keydown', event => {
    if (current === 'game' || root.hidden) return;
    if (root.dataset.intro && (event.key === 'Escape' || event.key === 'Enter' && event.target === document.body)) {
      endIntro();
      $('#ad-home button')?.focus();
      event.preventDefault();
    } else if (!back.hidden && event.key === 'Escape') {
      back.click();
      event.preventDefault();
    }
  });
  document.addEventListener('visibilitychange', () => {
    const video = $('#ad-profile video');
    if (video) {
      if (document.hidden) video.pause();
      else void video.play().catch(() => {});
    }
  });
  reduced.addEventListener('change', () => {
    configure();
    if (reduced.matches) endIntro();
    if (current === 'profile') drawProfile();
  });
  go(deepLink ? 'join' : 'home', {focus:false});
  if (!deepLink && !reduced.matches && preferences().motion !== false && !sessionStorage.getItem('kau-after-dark-intro')) {
    root.dataset.intro = 'true';
    $('#skip-intro').hidden = false;
    introTimer = setTimeout(endIntro, 3700);
  }
  delete root.dataset.boot;
  return {
    configure,
    access(nextAvailable, nextConnected, nextBusy = busy) {
      available = nextAvailable; connected = nextConnected; busy = nextBusy;
      manageAccess();
    },
    roster(next) {
      const names = new Map(next.map(person => [person.id, person]));
      roster = suspects.map(person => ({ ...person, ...(names.get(person.id) ?? (person.id === 'sam' ? {name:'Samoxic'} : {})) }));
      if (current === 'roster') drawRoster();
    },
    sync(nextPhase) {
      if (nextPhase === phase) return;
      phase = nextPhase;
      go(({ active:'game', lobby:'lobby', loading:'loading', finished:'results' })[phase] ?? 'home', {keepMessage:true});
    },
    get screen() { return current; },
    get quality() { return archive.quality; },
  };
}
