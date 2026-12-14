import { roster, rosterById } from '../../shared/roster.js';
import { characterScene } from './manifest.js';
import { createArchive, mediaURL } from './archive.js';

export const characterPortrait = (id, role = 'survivor') => {
  const art = rosterById.get(id)?.variants[role]?.portrait;
  return art ? mediaURL(art) : null;
};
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
  let current, phase = null, available = false, connected = false, busy = false, selected, tab = 'display', role = 'survivor';
  let scene, introTimer;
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
    archive.activate(next !== 'game', next === 'profile' ? profileBackdrop() : null);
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
        go('profile');
      }, 'cast-entry');
      const art = tag('img');
      art.alt = '';
      art.loading = 'lazy';
      art.decoding = 'async';
      art.src = characterPortrait(person.id);
      tile.append(art, tag('strong', person.name));
      return tile;
    }));
  }
  function clearProfile() {
    $('#ad-profile').replaceChildren();
  }
  const profileBackdrop = () => characterScene(rosterById.get(selected),role);
  function drawProfile() {
    const info = rosterById.get(selected);
    const section = $('#ad-profile');
    const heading = tag('h2', info.name);
    heading.tabIndex = -1;
    const copy = tag('div', '', 'cast-copy');
    const art = tag('div', '', 'cast-art');
    const portrait = tag('img');
    portrait.alt = info.name + ' · ' + role;
    portrait.src = mediaURL(info.variants[role].art);
    art.append(portrait);
    const tabs = tag('div', '', 'ad-tabs');
    for (const mode of ['survivor','killer']) {
      const control = action(mode, () => {
        if (role === mode) return;
        menuCue();
        role = mode;
        drawProfile();
        archive.activate(true,profileBackdrop());
        section.querySelector('[aria-pressed="true"]')?.focus();
      });
      control.setAttribute('aria-pressed',String(role===mode));
      tabs.append(control);
    }
    copy.append(heading,tabs);
    info.kits[role].forEach((skill,index) => {
      const card = tag('article','','ad-kit');
      const slot = ['Passive',role==='killer'?'Basic attack':'Ability 1',role==='killer'?'Special':'Ability 2'][index];
      card.append(tag('small',slot),tag('h3',skill.label),tag('p',skill.text));
      if(skill.target!=='passive'){
        const cooldown=skill.cooldown ? skill.cooldown+'s shared cooldown' : 'Tuning provisional';
        card.append(tag('small',skill.target.replaceAll('-',' ')+' · '+cooldown));
      }
      copy.append(card);
    });
    section.replaceChildren(copy,art);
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
    sync(nextPhase) {
      if (nextPhase === phase) return;
      phase = nextPhase;
      go(({ active:'game', lobby:'lobby', loading:'loading', finished:'results' })[phase] ?? 'home', {keepMessage:true});
    },
    get screen() { return current; },
    get quality() { return archive.quality; },
  };
}
