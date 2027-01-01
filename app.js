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
    const g = topics[state.code].unit.grade;
    $('grades').innerHTML = [1, 2, 3, 4, 5, 6].map(n =>
      `<button type="button" data-g="${n}"${n === g ? ' aria-current="true"' : ''}>${n}<span>학년</span></button>`).join('');
  }

  function drawTopics() {
    const g = topics[state.code].unit.grade, list = units.filter(u => u.grade === g);
    const link = t => `<li><a href="#${t.code}"${t.code === state.code ? ' aria-current="page"' : ''}>${t.title}${t.note ? `<small>${t.note}</small>` : ''}</a></li>`;
    $('topics').innerHTML = [1, 2].map(s => `<h2>${s}학기</h2>` + list.filter(u => u.sem === s)
      .map(u => `<h3>${u.name}</h3><ul>${u.topics.map(link).join('')}</ul>`).join('')).join('');
    $('topicPick').innerHTML = list.map(u => `<optgroup label="${u.sem}학기 ${u.name}">${u.topics
      .map(t => `<option value="${t.code}"${t.code === state.code ? ' selected' : ''}>${t.title}${t.note ? ` (${t.note})` : ''}</option>`).join('')}</optgroup>`).join('');
    // 고른 유형이 안 보일 때만 목록을 움직인다
    const box = $('topics'), on = box.querySelector('[aria-current]');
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

  function drawAll() { drawGrades(); drawTopics(); drawSizes(); drawSheets(); }

  // 주소의 #번호가 지금 보고 있는 문제지다. #유형코드만 있으면 새 문제지를 만든다.
  // 뒤에 -A와 문제 수 단계(0~2)가 붙으면 QR로 들어온 정답지다.
  function route() {
    const h = decodeURIComponent(location.hash.slice(1)), qr = h.match(/^(.+)-A([0-2])$/i), id = parseId(qr ? qr[1] : h);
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
    if (id && qr && innerWidth <= 960) $('sheets').scrollIntoView();
  }
  const open = hash => { if (location.hash === '#' + hash) route(); else location.hash = hash; };
  const leave = () => { state.mode = 'q'; state.only = null; }; // 다른 유형으로 옮길 때
  const remember = () => store.save({ size: state.size, copies: state.copies });

  // ───── 조작 ─────
  $('copies').innerHTML = Array.from({ length: 20 }, (_, i) => `<option value="${i + 1}">${i + 1}장</option>`).join('');
  $('copies').value = state.copies;

  addEventListener('hashchange', route);
  $('grades').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    leave();
    open(units.find(u => u.grade === Number(b.dataset.g)).topics[0].code);
    $('grades').querySelector('[aria-current]')?.focus();
  });
  $('topics').addEventListener('click', e => { if (e.target.closest('a')) leave(); });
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
    const a4 = 210 / 25.4 * 96;
    $('sheets').style.setProperty('--z', Math.min(1.15, e.contentRect.width / a4).toFixed(3));
  });
  fit.observe($('sheets'));

  route();
}
