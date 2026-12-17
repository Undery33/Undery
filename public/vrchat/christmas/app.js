'use strict';

const $ = (selector, root = document) => root.querySelector(selector);
const node = (tag, className, label) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (label !== undefined) el.textContent = label;
  return el;
};
const panel = $('#card');
const body = $('#card-body');
const ornaments = [
  ['눈꽃 방울', 21, 23, 391],
  ['진저브레드', 424, 22, 398],
  ['종', 838, 26, 382],
  ['양말', 22, 425, 401],
  ['편지', 435, 436, 372],
  ['눈사람', 831, 415, 420],
  ['지팡이 사탕', 22, 834, 412],
  ['별', 435, 850, 367],
  ['선물', 842, 850, 382]
];
// The lights and hit areas share the artwork's original coordinate system.
const art = $('.tree-art');
const artX = x => (x * 100 / +art.getAttribute('width')) + '%';
const artY = y => (y * 100 / +art.getAttribute('height')) + '%';
const positions = [
  [931, 260, 77, -4, 33],
  [843, 359, 81, -10, 31],
  [973, 349, 78, 7, 35],
  [790, 471, 86, -8, 40],
  [921, 491, 96, 5, 33],
  [1041, 495, 91, 6, 32],
  [730, 593, 92, -9, 38],
  [856, 642, 82, 8, 36],
  [973, 665, 90, 5, 42],
  [684, 738, 95, -5, 37],
  [816, 788, 90, 7, 32]
];
const api = '/api/christmas/questions';
const nickname = entry => entry.author || '익명';
const dates = new Intl.DateTimeFormat('ko-KR', {year:'numeric',month:'long',day:'numeric',timeZone:'Asia/Seoul'});
const dateLabel = entry => dates.format(new Date(entry.created));
let noticeTimer;
let tree;
let generation = 0;
let dialogGeneration = 0;
let updating = false;
let posting = false;

async function request(query, payload) {
  const options = {credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(18000)};
  if (payload) {
    options.method = 'POST';
    options.headers = {'Content-Type':'application/json'};
    options.body = JSON.stringify(payload);
  }
  let res, data;
  try {
    res = await fetch(api + query, options);
    data = await res.json();
  } catch { throw new Error('서버에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.'); }
  if (!res.ok || !data.ok) throw new Error(data.message || '요청을 처리할 수 없어요.');
  return data;
}

function feed(view, page) {
  const query = new URLSearchParams({view});
  if (page != null) query.set('page',page);
  return request('?' + query);
}

async function refresh(page, freshId) {
  const current = ++generation;
  updating = true;
  try {
    const result = await feed('tree',page);
    if (current !== generation) return;
    const previous = tree;
    tree = result;
    $('#retry').hidden = true;
    $('#total').textContent = tree.total;
    $('#guide').textContent = tree.total ? '트리 장식을 누르면 질문과 답변을 볼 수 있어요.' : '첫 번째 질문을 남겨 트리에 장식을 달아 주세요.';
    $('#pages').hidden = tree.pages <= 1;
    $('#page-label').textContent = (tree.page+1) + ' / ' + tree.pages;
    if (!freshId && previous && JSON.stringify(previous.entries) === JSON.stringify(tree.entries)) return;
    const latest = tree.entries.at(-1);
    const arrived = previous && tree.total > previous.total && !previous.entries.some(e=>e.id === latest?.id);
    showTree(freshId || (arrived && latest?.id));
  } catch {
    if (current !== generation) return;
    $('#retry').hidden = false;
    $('#guide').textContent = tree ? '새 메시지를 확인하지 못했어요.' : '트리를 불러오지 못했어요.';
  } finally { if (current === generation) updating = false; }
}

function poll() {
  if (document.hidden || panel.open || updating || posting) return;
  // Stay on a previous tree if the visitor is browsing the archive.
  refresh(tree && tree.page < tree.pages-1 ? tree.page : null);
}
$('#retry').onclick = poll;
document.addEventListener('visibilitychange',poll);
setInterval(poll,15000);

function charm(id) {
  const [,x,y,size] = ornaments[id];
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', [x,y,size,size].join(' '));
  svg.setAttribute('class', 'charm');
  svg.setAttribute('data-art', id);
  svg.setAttribute('aria-hidden', 'true');
  const image = document.createElementNS(svgNS, 'image');
  image.setAttribute('href', '/vrchat/christmas/assets/ornaments.webp');
  image.setAttribute('width', '1254');
  image.setAttribute('height', '1254');
  svg.append(image);
  return svg;
}
function notify(message) {
  const toast = $('.toast');
  clearTimeout(noticeTimer);
  $('span',toast).textContent = message;
  toast.hidden = false;
  noticeTimer = setTimeout(() => { toast.hidden = true; }, 2700);
}
function showTree(freshId) {
  const container = $('#baubles');
  container.replaceChildren();
  tree.entries.forEach((entry,i) => {
    const [x,y,w,angle,thread] = positions[i];
    const button = node('button','bauble');
    button.type = 'button';
    button.style.left = artX(x);
    button.style.top = artY(y);
    button.style.setProperty('--width', artX(w));
    button.style.setProperty('--angle', angle+'deg');
    button.style.setProperty('--thread', thread+'%');
    button.setAttribute('aria-label', nickname(entry) + '의 메시지 열기 · ' + ornaments[entry.ornament][0]);
    const inner = node('span', 'bauble-inner');
    inner.append(charm(entry.ornament));
    button.append(inner, node('span','tip',nickname(entry) + '의 메시지'));
    if (freshId === entry.id) {
      button.classList.add('fresh');
      setTimeout(() => button.classList.remove('fresh'), 2600);
    }
    button.onclick = () => showDetail(entry, 'tree', tree);
    container.append(button);
  });
}
function changeTree(step) {
  if (tree && !updating) refresh((tree.page + step + tree.pages) % tree.pages);
}
$('#prev-tree').onclick = () => changeTree(-1);
$('#next-tree').onclick = () => changeTree(1);

function mount(template) {
  dialogGeneration++;
  body.replaceChildren($('#' + template).content.cloneNode(true));
  $('.toast').hidden = true;
}
function present() {
  if (!panel.open) panel.showModal();
  panel.scrollTop = 0;
  $('#card-title').focus({preventScroll:true});
}
panel.addEventListener('cancel', event => { if (posting) event.preventDefault(); });
panel.addEventListener('close', () => { dialogGeneration++; });
$('[data-close]').onclick = () => { if (!posting) panel.close(); };
panel.addEventListener('click', event => {
  if (!posting && event.target === panel) panel.close();
});

function compose(edit = null) {
  mount('new-message');
  const form = $('#letter-form');
  const text = $('#question');
  const author = $('#author');
  const submit = $('.submit');
  for (let i = 0; i < ornaments.length; i++) {
    const label = node('label');
    label.title = ornaments[i][0];
    const radio = node('input');
    radio.type = 'radio';
    radio.name = 'ornament';
    radio.setAttribute('aria-label', ornaments[i][0]);
    radio.value = i;
    radio.checked = i === (edit?.ornament ?? 4);
    label.append(radio, charm(i));
    $('.picker').append(label);
  }
  $('.privacy').textContent = '질문과 닉네임은 모두에게 공개돼요. 개인정보는 적지 마세요.';
  const error = node('p','form-error');
  error.setAttribute('role','alert');
  submit.before(error);
  const requestId = crypto.randomUUID();
  if (edit) {
    $('#card-title').textContent = '메시지 수정';
    author.value = edit.author;
    text.value = edit.text;
    submit.textContent = '수정 완료';
  }
  function sync() {
    $('#length').textContent = text.value.length;
    submit.disabled = !text.value.trim();
  }
  text.oninput = sync;
  sync();
  form.onsubmit = async event => {
    event.preventDefault();
    if (posting || !text.value.trim()) return;
    const input = {
      ...(edit ? { action:'edit', id:edit.id, revision:edit.revision } : { action:'create', requestId }),
      author: author.value.trim(), text: text.value.trim(), ornament: Number(form.elements.ornament.value)
    };
    posting = true;
    submit.disabled = true;
    error.textContent = '';
    for (const field of [text,author,$('fieldset',form)]) field.disabled = true;
    try {
      if (!tree) await refresh();
      const saved = await request('',input);
      panel.close();
      await refresh(saved.page, saved.id);
      notify(edit ? '메시지를 수정했습니다.' : '트리에 메시지를 달았어요!');
    } catch (reason) {
      error.textContent = reason.message;
    } finally {
      posting = false;
      for (const field of [text,author,$('fieldset',form)]) field.disabled = false;
      sync();
    }
  };
  present();
}

async function showList(view = 'all',page = 0,scroll = 0) {
  mount('list');
  const current = dialogGeneration;
  const rows = $('.rows');
  $('.list-write').onclick = () => compose();
  rows.append(node('p','empty','메시지를 불러오고 있어요.'));
  present();
  let data;
  try { data = await feed(view,page); }
  catch (error) {
    if (current === dialogGeneration) rows.replaceChildren(node('p','empty',error.message));
    return;
  }
  if (current !== dialogGeneration || !panel.open) return;
  rows.replaceChildren();
  for (const [key,label,count] of [['all','전체',data.total], ['answered','답변 완료',data.answered], ['mine','내가 쓴 글',data.mine]]) {
    const chip = node('button','', label + ' ' + count);
    chip.setAttribute('aria-pressed', key === view);
    chip.onclick = () => showList(key);
    $('.filters').append(chip);
  }
  if (!data.entries.length) rows.append(node('p','empty','아직 작성한 메시지가 없어요.'));
  for (const entry of data.entries) {
    const button = node('button','entry');
    const desc = node('span');
    desc.append(node('small','', nickname(entry) + ' · ' + dateLabel(entry)), node('strong','',entry.text));
    button.append(charm(entry.ornament), desc, node('em',entry.answer ? '' : 'waiting',entry.answer ? '답변 완료' : '답변 대기'));
    button.onclick = () => showDetail(entry,view,data,rows.scrollTop);
    rows.append(button);
  }
  if (data.pages > 1) {
    const bar = node('div','list-pager');
    const prev = node('button','','← 이전');
    const next = node('button','','다음 →');
    prev.disabled = data.page === 0;
    next.disabled = data.page + 1 >= data.pages;
    prev.onclick = () => showList(view,data.page-1);
    next.onclick = () => showList(view,data.page+1);
    bar.append(prev,node('span','',(data.page+1) + ' / ' + data.pages),next);
    rows.after(bar);
  }
  rows.scrollTop = scroll;
}

function confirmRemove(entry,back) {
  const title = node('h2','','메시지를 삭제할까요?');
  title.id = 'card-title';
  title.tabIndex = -1;
  const actions = node('div','confirm');
  const cancel = node('button','','취소');
  const remove = node('button','delete','삭제');
  const error = node('p','form-error');
  error.setAttribute('role','alert');
  cancel.onclick = back;
  remove.onclick = async () => {
    if (posting) return;
    posting = cancel.disabled = remove.disabled = true;
    try {
      await request('',{action:'delete',id:entry.id,revision:entry.revision});
      panel.close();
      await refresh(tree?.page);
      notify('메시지를 삭제했습니다.');
    } catch (reason) { error.textContent = reason.message; }
    finally { posting = cancel.disabled = remove.disabled = false; }
  };
  actions.append(cancel,remove);
  body.replaceChildren(title,node('p','intro','질문과 답변이 트리에서 사라집니다.'),error,actions);
  present();
}
function showDetail(entry,view,data,scroll = 0) {
  mount('detail');
  const current = dialogGeneration;
  $('.detail-icon').append(charm(entry.ornament));
  $('#card-title').textContent = nickname(entry) + '의 메시지';
  $('.meta').textContent = dateLabel(entry) + (entry.mine ? ' · 내가 쓴 글' : '');
  $('.question').textContent = entry.text;
  $('.reply p').textContent = entry.answer || '아직 답변이 도착하지 않았어요.';
  if (entry.mine) {
    $('.manage').hidden = false;
    $('.edit').hidden = !!entry.answer;
    $('.edit').onclick = () => compose(entry);
    $('.remove').onclick = () => confirmRemove(entry,()=>showDetail(entry,view,data,scroll));
  }
  const index = data.entries.findIndex(row => row.id === entry.id);
  for (const [selector, step] of [['.previous',-1],['.next',1]]) {
    const button = $(selector);
    button.disabled = data.entries.length < 2 && data.pages <= 1;
    button.onclick = async () => {
      const sibling = data.entries[index+step];
      if (sibling) return showDetail(sibling,view,data,scroll);
      button.disabled = true;
      try {
        const more = await feed(view,(data.page + step + data.pages) % data.pages);
        if (current !== dialogGeneration || !panel.open) return;
        const first = more.entries.at(step === 1 ? 0 : -1);
        if (first) showDetail(first,view,more);
        else showList();
      } catch (error) {
        if (current === dialogGeneration) $('.meta').textContent = error.message;
      } finally { button.disabled = false; }
    };
  }
  $('.to-list').onclick = () => view === 'tree' ? showList() : showList(view,data.page,scroll);
  present();
}
panel.addEventListener('keydown', event => {
  if (!$('.detail') || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === 'ArrowLeft') $('.previous').click();
  if (event.key === 'ArrowRight') $('.next').click();
});
$('#open-inbox').onclick = () => showList();
$('#compose').onclick = $('#envelope').onclick = () => compose();
refresh();

function addLights() {
  const glints = [[934,134,80],[938,214,29],[968,263,24],[872,313,22],[929,292,30],
    [828,399,21],[910,418,36],[1002,389,32],[1030,364,31],[818,566,30],[870,592,42],
    [952,597,37],[1068,563,25],[826,733,29],[866,751,30],[730,808,50],[689,810,26]];
  glints.forEach(([x,y,size], i) => {
    const star = node('i');
    star.style.left = artX(x);
    star.style.top = artY(y);
    star.style.setProperty('--size',artX(size));
    star.style.setProperty('--offset', -(i*2.03%3.6) + 's');
    $('.lights').append(star);
  });
}
addLights();

function snowfall() {
  const canvas = $('#snow');
  const ctx = canvas.getContext('2d');
  const toggle = $('#snow-toggle');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let active = !motion.matches;
  let flakes = [], width, height, frame = 0, last = 0;
  function size() {
    const ratio = Math.min(window.devicePixelRatio || 1,2);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    ctx.setTransform(ratio,0,0,ratio,0,0);
    flakes = Array.from({length: Math.min(Math.round(width*height/7900),300)},() => {
      const depth = Math.random();
      return { x:Math.random()*width, y:Math.random()*height, depth, r:.55 + 1.95*depth**3, shift:Math.random()*6.28 };
    });
  }
  function tick(now) {
    if (!active || document.hidden || panel.open) { frame = 0; return; }
    frame = requestAnimationFrame(tick);
    const dt = Math.min(70,now-last);
    if (dt < 32) return;
    last = now;
    ctx.clearRect(0,0,width,height);
    for (const p of flakes) {
      p.y += (12 + p.depth*26)*dt/1000;
      p.x += (4 + Math.cos(p.shift+now/1900)*8)*dt/1000;
      if (p.y > height + 5) { p.y = -5; p.x = Math.random()*width; }
      if (p.x > width + 5) p.x = -5;
      ctx.fillStyle = 'rgba(248,252,255,' + (.25+.5*p.depth) + ')';
      ctx.beginPath(); ctx.arc(p.x,p.y,p.r,0,Math.PI*2); ctx.fill();
      if (p.depth > .85) {
        ctx.fillStyle = '#ebf8ff24';
        ctx.beginPath(); ctx.arc(p.x,p.y,p.r*1.9,0,Math.PI*2); ctx.fill();
      }
    }
  }
  function update() {
    toggle.setAttribute('aria-pressed',String(active));
    toggle.title = active ? '눈 끄기' : '눈 켜기';
    cancelAnimationFrame(frame);
    if (active && !document.hidden && !panel.open) frame=requestAnimationFrame(tick);
    if (!active) ctx.clearRect(0,0,width,height);
  }
  toggle.onclick = () => { active = !active; update(); };
  motion.addEventListener('change', () => { active = !motion.matches; update(); });
  new ResizeObserver(size).observe(canvas);
  document.addEventListener('visibilitychange', update);
  panel.addEventListener('close', update);
  size(); update();
}
snowfall();

// A small original music-box loop. No audio requests or playback before a click.
function musicBox() {
  const toggle = $('#sound-toggle');
  const tune = [
    [62,69,74,78,81,78], [59,66,74,73,71,69], [55,62,71,74,78,76], [57,64,69,73,76,0],
    [62,69,78,81,83,81], [59,66,78,76,74,73], [55,62,71,74,76,73], [62,69,74,78,0,0],
    [55,62,79,78,76,74], [54,61,69,73,74,78], [59,66,78,81,83,78], [57,64,76,74,73,0],
    [55,62,71,74,78,79], [57,64,76,73,69,76], [62,69,74,78,81,86], [50,57,74,0,0,0]
  ].flat();
  let context, master, interval, startTime, step, playing=false;
  function chime(note,time) {
    if (!note) return;
    const frequency = 440 * 2 ** ((note-69)/12);
    for (const [ratio, strength, duration] of [[1,1,2.45],[2.005,.24,.95],[3.002,.075,.65]]) {
      const osc = context.createOscillator();
      const env = context.createGain();
      osc.frequency.value = frequency*ratio;
      env.gain.setValueAtTime(0,time);
      env.gain.linearRampToValueAtTime((note < 67 ? .065 : .092)*strength,time+.012);
      env.gain.exponentialRampToValueAtTime(.00001,time+duration);
      osc.connect(env).connect(master);
      osc.start(time); osc.stop(time+duration+.02);
    }
  }
  function schedule() {
    while (startTime < context.currentTime + .5) {
      chime(tune[step%tune.length], startTime);
      step++;
      startTime += .318;
    }
  }
  function display() {
    toggle.title = playing ? '음악 끄기' : '음악 켜기';
    toggle.setAttribute('aria-pressed',String(playing));
    $('use',toggle).setAttribute('href', playing ? '#i-sound' : '#i-muted');
  }
  function stop() {
    if (!playing) return;
    clearInterval(interval);
    playing = false;
    const old = context;
    master.gain.setTargetAtTime(0,old.currentTime,.04);
    setTimeout(() => old.close().catch(() => {}),230);
    display();
  }
  toggle.onclick = async () => {
    if (playing) return stop();
    try {
      context = new AudioContext();
      master = context.createGain();
      master.gain.value = .44;
      master.connect(context.destination);
      await context.resume();
      playing = true;
      step = 0;
      startTime = context.currentTime+.03;
      schedule();
      interval = setInterval(schedule,150);
      display();
    } catch { notify('이 브라우저에서는 음악을 재생할 수 없습니다.'); }
  };
  window.addEventListener('pagehide',stop);
}
musicBox();
