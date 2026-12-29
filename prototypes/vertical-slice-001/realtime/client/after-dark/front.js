import { perkTiers, skinOptions } from '../../shared/loadouts.js';
import { appearanceFor, roster, rosterById } from '../../shared/roster.js';
import { characterScene, promotionalScenes } from './manifest.js';
import { createArchive, mediaURL } from './archive.js';

export const characterPortrait = (id, role = 'survivor', skin) => {
  const art = appearanceFor(id,role,skin)?.portrait;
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

export function frontEnd({ preferences, audioPreferences, openSettings, menuAudio, menuCue, deepLink, getProfile, editProfile }) {
  const root = $('#lobby'), body = $('.ad-body'), back = $('#ad-back');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const panels = {
    home: $('#ad-home'), create: $('#ad-access'), join: $('#ad-access'), roster: $('#ad-roster'),
    profile: $('#ad-profile'), gallery: $('#ad-gallery'), settings: $('#ad-settings'),
    lobby: $('#seated'), loading: $('#ad-loading'), results: $('#results'),
  };
  let current, phase = null, available = false, connected = false, busy = false, selected, tab = 'display', role = 'survivor';
  let scene, introTimer, profile, loadoutMessage = '';
  const drafts = new Map();
  const reelDialog = $('#ad-reel-player');
  const reelVideo = reelDialog.querySelector('video');
  const reelStatus = reelDialog.querySelector('[role="status"]');
  const useArchive = () => current !== 'game' && current !== 'gallery' && current !== 'lobby';
  const useMenuAudio = () => useArchive() && current !== 'loading';
  const archive = createArchive($('#archive-frames'), next => {
    scene = next;
    $('#archive-caption').textContent = next && next.id !== 'fallback' ? next.name : '';
    menuAudio(useMenuAudio(), next);
  });
  reelDialog.addEventListener('close', () => {
    if (reelDialog.open) return;
    reelVideo.pause();
    reelVideo.removeAttribute('src');
    reelVideo.removeAttribute('poster');
    reelVideo.load();
  });
  reelVideo.addEventListener('error', () => {
    if (!reelDialog.open) return;
    reelStatus.textContent = 'This clip couldn’t load.';
    reelStatus.hidden = false;
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && reelDialog.open) reelVideo.pause();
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
    const accessLoadout = $('#access-loadout');
    accessLoadout.hidden = !available || !['create','join'].includes(current);
    $('#equipped-summary').textContent = profile ? ['survivor','killer'].map(mode =>
      (mode === 'survivor' ? 'SURVIVØR' : 'KILLER') + ' · ' + (rosterById.get(profile.equipped[mode])?.name ?? 'Select Degen')).join('   /   ') : '';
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
    $('#ad-back-label').textContent = next === 'profile' ? 'The Degen List' : phase === 'lobby' ? 'Lobby' : 'Home';
    body.scrollTop = 0;
    if (!keepMessage) $('#lobby-message').textContent = '';
    if (next !== 'home') endIntro();
    if (['create', 'join'].includes(next)) {
      $('#ad-access-title').textContent = next + ' lobby';
      manageAccess();
    } else if (next === 'roster') drawRoster();
    else if (next === 'profile') { drawProfile(); void refreshProfile(); }
    else if (next === 'gallery') drawGallery();
    else if (next === 'settings') settings();
    if (next !== 'gallery' && reelDialog.open) {
      reelVideo.pause();
      reelDialog.close();
    }
    if (next !== 'profile') clearProfile();
    archive.activate(useArchive(), next === 'profile' ? profileBackdrop() : null);
    menuAudio(useMenuAudio(), scene);
    if (focus) (next === 'home' ? $('#ad-home button') : panels[next]?.querySelector('h2'))?.focus({preventScroll:true});
  }
  function drawRoster() {
    const list = $('#ad-cast');
    list.replaceChildren(...roster.map(person => {
      const tile = action('', () => {
        menuCue();
        selected = person.id;
        loadoutMessage = '';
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
  function drawGallery() {
    const grid = $('#ad-reels');
    if (grid.childElementCount) return;
    grid.append(...promotionalScenes.map(clip => {
      const cover = tag('img');
      cover.alt = '';
      cover.loading = 'lazy';
      cover.decoding = 'async';
      cover.src = mediaURL(clip.poster);
      const play = action('', () => {
        menuCue();
        $('#ad-reel-title').textContent = clip.name;
        reelStatus.hidden = true;
        reelVideo.poster = mediaURL(clip.poster);
        reelVideo.src = mediaURL(clip.src);
        const audio = audioPreferences();
        reelVideo.muted = audio.muted || audio.gains.master === 0;
        reelVideo.volume = audio.gains.master;
        reelDialog.showModal();
        void reelVideo.play().catch(() => {});
      }, 'ad-reel');
      play.setAttribute('aria-haspopup','dialog');
      const icon = tag('span', '▶', 'ad-reel-icon');
      icon.setAttribute('aria-hidden','true');
      play.append(cover, icon, tag('strong', clip.name));
      return play;
    }));
  }
  const profileBackdrop = () => characterScene(rosterById.get(selected),role);
  async function refreshProfile() {
    if (!available) return;
    try {
      const next = await getProfile();
      if (!available || profile?.revision > next.revision) return;
      profile = next;
      manageAccess();
      if (current === 'profile' && !drafts.has(selected + ':' + role)) drawProfile();
    } catch (error) {
      if (current === 'profile') $('#loadout-message').textContent = error.message;
    }
  }

  function loadoutEditor(character, mode, portrait) {
    const editor = tag('section', '', 'ad-loadout');
    const live = tag('p', loadoutMessage);
    live.id = 'loadout-message'; live.setAttribute('role','status');
    if (!profile) {
      live.textContent = available ? 'Loading your account loadouts…' : 'Sign in to save and equip a loadout.';
      editor.append(live);
      if (!available) editor.append(action('Sign in', () => go('create')));
      return editor;
    }
    const key = character + ':' + mode;
    const saved = profile.loadouts[character][mode];
    const draft = drafts.get(key) ?? { ...saved };
    const fields = tag('div', '', 'ad-loadout-fields');
    function field(name, value, choices, onChange, disabled = false) {
      const label = tag('label',name), select = tag('select');
      for (const option of choices) {
        const control = tag('option',option.name);
        control.value = option.id; control.disabled = option.disabled === true;
        select.append(control);
      }
      select.value = value ?? ''; select.disabled = disabled;
      select.addEventListener('change', () => {
        onChange(select.value || null);
        drafts.set(key, draft);
      });
      label.append(select); fields.append(label);
    }
    field('SKIN',draft.skin,skinOptions(character,mode),value=>{draft.skin=value;portrait.src=mediaURL(appearanceFor(character,mode,value).art);});
    for (const tier of perkTiers) {
      const options = profile.perks.filter(perk => perk.tier === tier && perk.character === character && perk.roles.includes(mode));
      const label = tier === 'minor' ? 'MINØR' : 'MAJØR';
      field(label,draft[tier],[{id:'',name:options.length?'Empty':'Empty · perks unavailable'},
        ...options.map(perk=>({...perk,name:perk.name+(perk.unlocked?'':' · locked'),disabled:!perk.unlocked}))],
      value=>{draft[tier]=value;},!options.length);
    }
    const equipped = profile.equipped[mode] === character;
    const controls = tag('div','','ad-tabs');
    async function change(operation) {
      if (operation === 'equip' && Object.keys(saved).some(field => saved[field] !== draft[field])) {
        live.textContent = 'Save this loadout before equipping it.'; return;
      }
      for (const button of controls.children) button.disabled = true;
      const label = operation === 'save' ? 'Loadout saved.' : 'Equipped for ' + (mode === 'killer'?'Killer.':'Survivør.');
      try {
        profile = await editProfile({ action:operation, character, role:mode, loadout:draft, revision:profile.revision });
        drafts.delete(key); manageAccess();
        if (current === 'profile' && selected === character && role === mode) {
          loadoutMessage = label; drawProfile();
          $('#loadout-message').focus({preventScroll:true});
        }
      } catch (error) {
        live.textContent = error.message;
        for (const button of controls.children) button.disabled = false;
        if (error.status === 409 && /loadouts changed/i.test(error.message)) await refreshProfile();
      }
    }
    controls.append(action('SAVE',()=>change('save')),action(equipped?'EQUIPPED':'EQUIP',()=>change('equip')));
    controls.lastChild.disabled = equipped;
    live.tabIndex = -1; editor.append(fields,controls,live);
    return editor;
  }

  function drawProfile() {
    const info = rosterById.get(selected);
    const section = $('#ad-profile');
    const heading = tag('h2', info.name);
    heading.tabIndex = -1;
    const copy = tag('div', '', 'cast-copy');
    const art = tag('div', '', 'cast-art');
    const portrait = tag('img');
    portrait.alt = info.name + ' · ' + (role==='killer'?'Killer':'Survivør');
    const activeSkin=drafts.get(info.id+':'+role)?.skin??profile?.loadouts[info.id]?.[role]?.skin;
    portrait.src = mediaURL(appearanceFor(info.id,role,activeSkin).art);
    art.append(portrait);
    const tabs = tag('div', '', 'ad-tabs');
    for (const mode of ['survivor','killer']) {
      const control = action(mode==='killer'?'KILLER':'SURVIVØR', () => {
        if (role === mode) return;
        menuCue();
        role = mode;
        loadoutMessage = '';
        drawProfile();
        archive.activate(true,profileBackdrop());
        section.querySelector('[aria-pressed="true"]')?.focus();
      });
      control.setAttribute('aria-pressed',String(role===mode));
      tabs.append(control);
    }
    copy.append(heading,tabs,loadoutEditor(info.id,role,portrait));
    info.kits[role].forEach((skill,index) => {
      const card = tag('article','','ad-kit');
      const slot = ['Passive',role==='killer'?'Basic attack':'Ability 1',role==='killer'?'Special':'Ability 2'][index];
      card.append(tag('small',slot),tag('h3',skill.label),tag('p',skill.text));
      if(skill.target!=='passive'){
        const cooldown=skill.cooldown ? skill.cooldown+'s shared cooldown' : 'Tuning provisional';
        card.append(tag('small',skill.target.replaceAll('survivor','Degen').replaceAll('-',' ')+' · '+cooldown));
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
    if (reelDialog.open) {
      if (event.key === 'Escape' && !document.fullscreenElement) {
        event.preventDefault();
        reelDialog.close();
      }
      return;
    }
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
      const signedIn = !available && nextAvailable;
      available = nextAvailable; connected = nextConnected; busy = nextBusy;
      if (!available) { profile = undefined; drafts.clear(); }
      if (signedIn) void refreshProfile();
      manageAccess();
    },
    sync(nextPhase) {
      if (nextPhase === phase) return;
      phase = nextPhase;
      go(({ active:'game', lobby:'lobby', loading:'loading', finished:'results' })[phase] ?? 'home', {keepMessage:true});
    },
    refreshProfile,
    get screen() { return current; },
    get quality() { return archive.quality; },
  };
}
