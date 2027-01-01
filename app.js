{
  const $ = id => document.getElementById(id);
  const { units, topics, SEEDS, sheetId, parseId, makeSheet, draw } = MathGen;

  // 문제 수·장수·종이 종류는 이 브라우저에 기억해 둔다
  const store = {
    load() { try { return JSON.parse(localStorage.getItem('everyday-math')) || {}; } catch { return {}; } },
    save(v) { try { localStorage.setItem('everyday-math', JSON.stringify(v)); } catch { /* 저장이 막힌 환경에서도 동작 */ } },
  };
  const saved = store.load();
  const state = {
    code: '1103', seed: 0,
    size: [0, 1, 2].includes(saved.size) ? saved.size : 1,
    copies: saved.copies >= 1 && saved.copies <= 20 ? Math.floor(saved.copies) : 1,
    mode: 'q',
    only: null, // 번호나 QR로 찾은 정답지에만 쓰는 문제 수. 고른 문제 수(size)는 그대로 둔다
    all: false, // 모아보기 페이지를 보고 있는지
    closed: new Set(Array.isArray(saved.closed) ? saved.closed : []), // 왼쪽 목록에서 접은 단원
    opened: new Set(Array.isArray(saved.opened) ? saved.opened : []), // 모아보기에서 편 단원
  };
  const newSeed = () => Math.floor(Math.random() * SEEDS);

  // ───── 문제지 한 장 ─────
  // QR은 휴대폰으로 찍으므로, 파일로 연 문제지에도 공개 사이트 주소를 넣는다
  const SITE = location.protocol === 'https:' ? location.origin + location.pathname.replace(/[^/]*$/, '') : 'https://shiner4g.github.io/everyday-math/';
  function answerQR(id) {
    const m = makeQR(`${SITE}#${id}-A${sizeIndex(topics[state.code])}`);
    if (!m) return '';
    const d = m.map((r, y) => r.map((v, x) => v ? `M${x} ${y}h1v1h-1z` : '').join('')).join('');
    return `<div class="qr"><svg viewBox="0 0 ${m.length} ${m.length}" role="img" aria-label="정답 QR코드"><path d="${d}"/></svg><span>정답 보기</span></div>`;
  }

  function sheet(T, seed, rows, answer) {
    const { cols, size } = T.layout, id = sheetId(T.code, seed), U = T.unit;
    const items = makeSheet(T.code, seed, cols * rows)
      .map((p, i) => `<li><em>${i + 1}</em>${draw(p)}</li>`).join('');
    return `<article class="sheet${answer ? ' key' : ''}" style="--cols:${cols};--rows:${rows};--fs:${size}mm">
      <header>
        <div class="ttl"><p>${U.grade}학년 ${U.sem}학기 · ${U.name}</p><h2>${T.title}</h2>${T.note ? `<p>${T.note}</p>` : ''}</div>
        <div class="no"><span>문제지번호</span><strong>${id}</strong>${answer ? '<b>정답지</b>' : ''}</div>${answer ? '' : answerQR(id)}
      </header>
      ${answer ? '' : '<div class="who"><span>날짜</span><span>이름</span><span>걸린 시간</span><span>맞은 개수</span></div>'}
      <p class="inst">${T.inst.replace(/</g, '&lt;')}</p>
      <ol>${items}</ol>
    </article>`;
  }

  // ───── 화면 ─────
  function drawGrades() {
    const g = state.all ? 0 : topics[state.code].unit.grade;
    $('grades').innerHTML = [1, 2, 3, 4, 5, 6].map(n =>
      `<button type="button" data-g="${n}"${n === g ? ' aria-current="true"' : ''}>${n}<span>학년</span></button>`).join('') +
      `<button type="button" data-g="all" aria-label="전체 학년 단원 모아보기"${state.all ? ' aria-current="true"' : ''}>전체<span>보기</span></button>`;
  }

  // 단원 묶음. 접고 편 상태는 왼쪽 목록(기본 펼침)과 모아보기(기본 접힘)가 따로 기억한다
  const unitKey = u => `${u.grade}${u.sem}${u.name}`;
  const isOpen = (u, all) => all ? state.opened.has(unitKey(u)) : !state.closed.has(unitKey(u));
  function unitBlock(u, all) {
    const on = !all && u === topics[state.code].unit;
    const link = t => `<li><a href="#${t.code}"${on && t.code === state.code ? ' aria-current="page"' : ''}>${t.title}${t.note ? `<small>${t.note}</small>` : ''}</a></li>`;
    return `<details data-unit="${unitKey(u)}"${isOpen(u, all) ? ' open' : ''}${on ? ' class="on"' : ''}><summary>${u.name}<small>${u.topics.length}</small></summary><ul>${u.topics.map(link).join('')}</ul></details>`;
  }
  const semester = (g, s, all) => units.filter(u => u.grade === g && u.sem === s).map(u => unitBlock(u, all)).join('');

  function drawTopics() {
    const U = topics[state.code].unit, g = U.grade, list = units.filter(u => u.grade === g);
    // 다른 유형으로 옮겨 오면 그 유형이 든 단원은 펴 준다
    if (state.shown !== state.code) { state.closed.delete(unitKey(U)); state.shown = state.code; }
    $('topics').innerHTML = [1, 2].map(s => `<h2>${s}학기</h2>${semester(g, s, false)}`).join('');
    $('topicPick').innerHTML = list.map(u => `<optgroup label="${u.sem}학기 ${u.name}">${u.topics
      .map(t => `<option value="${t.code}"${t.code === state.code ? ' selected' : ''}>${t.title}${t.note ? ` (${t.note})` : ''}</option>`).join('')}</optgroup>`).join('');
    // 고른 유형이 안 보일 때만 목록을 움직인다. 단원을 접어 두었으면 단원 이름을 기준으로 한다
    const box = $('topics'), unit = box.querySelector('.on'), on = unit.querySelector(unit.open ? '[aria-current]' : 'summary');
    const a = on.getBoundingClientRect(), b = box.getBoundingClientRect();
    if (a.top < b.top || a.bottom > b.bottom) box.scrollTop += a.top - b.top - b.height / 3;
  }

  const sizeIndex = T => Math.min(state.only ?? state.size, T.layout.rows.length - 1);

  function drawSizes() {
    const T = topics[state.code];
    $('sizes').innerHTML = T.layout.rows.map((n, i) =>
      `<label><input type="radio" name="size" id="size${i}" value="${i}"${i === sizeIndex(T) ? ' checked' : ''}><span>${n * T.layout.cols}</span></label>`).join('');
  }

  function drawSheets() {
    const T = topics[state.code], rows = T.layout.rows[sizeIndex(T)];
    const seeds = Array.from({ length: state.copies }, (_, i) => (state.seed + i) % SEEDS);
    $('sheets').innerHTML = (state.mode === 'a' ? [] : seeds.map(s => sheet(T, s, rows, false)))
      .concat(state.mode === 'q' ? [] : seeds.map(s => sheet(T, s, rows, true))).join('');
    document.querySelector(`#mode input[value="${state.mode}"]`).checked = true;
    document.title = `${T.title} ${sheetId(T.code, state.seed)} | 매일 연산`;
  }

  function drawOverview() {
    $('allUnits').innerHTML = [1, 2, 3, 4, 5, 6].map(g => `<section><h2>${g}학년</h2>${[1, 2].map(s =>
      `<div><h3>${s}학기</h3>${semester(g, s, true)}</div>`).join('')}</section>`).join('');
    document.title = '전체 학년 단원 모아보기 | 매일 연산';
  }

  function drawAll() {
    drawGrades();
    $('sheetView').hidden = state.all;
    $('allView').hidden = !state.all;
    if (state.all) { drawOverview(); return; }
    drawTopics(); drawSizes(); drawSheets();
  }

  // 주소의 #번호가 지금 보고 있는 문제지다. #유형코드만 있으면 새 문제지를 만든다.
  // 뒤에 -A와 문제 수 단계(0~2)가 붙으면 QR로 들어온 정답지다.
  let allTop = [0, 0]; // 모아보기로 돌아왔을 때 보던 자리
  function route() {
    const h = decodeURIComponent(location.hash.slice(1)), qr = h.match(/^(.+)-A([0-2])$/i), id = parseId(qr ? qr[1] : h);
    const was = state.all;
    if (was) allTop = [scrollY, $('allView').scrollTop];
    state.all = h === 'all';
    if (state.all) {
      drawAll();
      scrollTo(0, allTop[0]);
      $('allView').scrollTop = allTop[1];
      return;
    }
    if (id && qr) Object.assign(state, { mode: 'a', only: Number(qr[2]), copies: 1 });
    if (id) Object.assign(state, id);
    else {
      if (topics[h]) state.code = h;
      state.seed = newSeed();
      history.replaceState(null, '', '#' + sheetId(state.code, state.seed));
    }
    $('copies').value = state.copies;
    drawAll();
    document.querySelector('.work').scrollTop = 0;
    if (was) scrollTo(0, 0);
    if (id && qr && innerWidth <= 960) $('sheets').scrollIntoView();
  }
  const open = hash => { if (location.hash === '#' + hash) route(); else location.hash = hash; };
  const leave = () => { state.mode = 'q'; state.only = null; }; // 다른 유형으로 옮길 때
  const remember = () => store.save({ size: state.size, copies: state.copies, closed: [...state.closed], opened: [...state.opened] });

  // ───── 조작 ─────
  $('copies').innerHTML = Array.from({ length: 20 }, (_, i) => `<option value="${i + 1}">${i + 1}장</option>`).join('');
  $('copies').value = state.copies;

  addEventListener('hashchange', route);
  // 접기·펴기. toggle 은 위로 전달되지 않으므로 내려가는 단계에서 받는다
  document.addEventListener('toggle', e => {
    const d = e.target, key = d.dataset?.unit;
    if (!key || !d.isConnected) return;
    const all = $('allView').contains(d), set = all ? state.opened : state.closed;
    if (d.open === all) set.add(key); else set.delete(key);
    remember();
  }, true);
  for (const [bar, box] of [['sideFold', 'topics'], ['allFold', 'allUnits']])
    $(bar).addEventListener('click', e => {
      const b = e.target.closest('button');
      if (b) for (const d of $(box).querySelectorAll('details')) d.open = b.dataset.open === '1';
    });
  $('grades').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    leave();
    open(b.dataset.g === 'all' ? 'all' : units.find(u => u.grade === Number(b.dataset.g)).topics[0].code);
    $('grades').querySelector('[aria-current]')?.focus();
  });
  for (const box of ['topics', 'allUnits']) $(box).addEventListener('click', e => { if (e.target.closest('a')) leave(); });
  $('topicPick').addEventListener('change', e => { leave(); open(e.target.value); });
  $('mode').addEventListener('change', e => { state.mode = e.target.value; drawSheets(); });
  $('size').addEventListener('change', e => { state.size = Number(e.target.value); state.only = null; remember(); drawSheets(); });
  $('copies').addEventListener('change', e => { state.copies = Number(e.target.value); remember(); drawSheets(); });
  $('again').addEventListener('click', () => { if (state.mode === 'a') state.mode = 'q'; state.only = null; open(sheetId(state.code, newSeed())); });
  $('print').addEventListener('click', () => print());

  $('find').addEventListener('submit', e => {
    e.preventDefault();
    const id = parseId($('sheetNo').value), msg = $('findMsg');
    if (!id) {
      msg.textContent = '없는 번호입니다. 문제지 오른쪽 위의 8자리 번호를 확인해 주세요.';
      $('sheetNo').focus();
      return;
    }
    msg.textContent = '';
    // 예전 문제지가 몇 문제짜리였는지는 번호에 없으므로 가장 많은 문제 수로 보여 준다
    state.mode = 'a'; state.only = 2; state.copies = 1;
    open(sheetId(id.code, id.seed));
  });
  $('sheetNo').addEventListener('input', () => { $('findMsg').textContent = ''; });

  // 종이를 화면 폭에 맞춰 줄인다. 인쇄할 때는 CSS가 원래 크기로 되돌린다.
  const fit = new ResizeObserver(([e]) => {
    if (!e.contentRect.width) return; // 모아보기를 보는 동안
    const a4 = 210 / 25.4 * 96;
    $('sheets').style.setProperty('--z', Math.min(1.15, e.contentRect.width / a4).toFixed(3));
  });
  fit.observe($('sheets'));

  route();
}
