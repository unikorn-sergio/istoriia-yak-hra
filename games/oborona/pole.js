/* Поле персонажів — рушій «Поля» хаба (characters_generator/) і гри «Оборона».
   ДЖЕРЕЛО — characters_generator/pole.js; games/oborona/pole.js — КОПІЯ, її
   пише tools/oborona-sync.py --write, руками не правити.
   Три варіанти: «Сторінка гри», «Арена — бій», «Оборона — точка» (cfg.only
   лишає один, без перемикача). Усі шляхи — від сторінки, що лежить на рівень
   нижче кореня платформи (хаб і games/*.html), тож ../data/ однаковий.

   PoleField.mount({
     view: document.getElementById("view"),   // куди покласти розділ
     only: "defense",                         // необов'язково: лише цей варіант, без перемикачів хаба
     art: "oborona/maneken/",                 // необов'язково: тека кадрів (типово maneken/ хаба)
     scene: "oborona/scene.js",               // необов'язково: тло й плитки (типово ../data/narrative/viraska.js)
     gameId: "oborona",                       // необов'язково: id сесії HLGAnalytics (лише гра)
     stateKey: "histgame_oborona",            // необов'язково: ключ localStorage стану (типово pole_oborona_v1 хаба)
     about: "…",                              // необов'язково: опис гри під полем у режимі only
     foldable, live, list, stagesOf, loadScripts   // необов'язково: послуги хаба
   });
*/
(function(){
  "use strict";
  function el(tag, cls, text){
    const n = document.createElement(tag);
    if(cls) n.className = cls;
    if(text != null) n.textContent = text;
    return n;
  }
  /* <script>, а не fetch: і хаб, і гра відкриваються з file:// */
  const loaded = {};
  function ownLoad(p){
    if(!p.scripts || !p.scripts.length) return Promise.resolve(true);
    if(!loaded[p.id]){
      loaded[p.id] = p.scripts.reduce((chain, src)=>chain.then(ok=>new Promise(res=>{
        const s = document.createElement("script");
        s.src = src;
        s.onload = ()=>res(ok);
        s.onerror = ()=>res(false);
        document.body.appendChild(s);
      })), Promise.resolve(true));
    }
    return loaded[p.id];
  }
  let CFG = null;
  const loadScripts = p=>(CFG.loadScripts || ownLoad)(p);

  const POLE = { cell: 152, reserve: 0.7, feet: 22, gap: 84, edge: 40, away: 280,
                 rest: [1500, 4500], act: 0.35, postAct: 0.55, wrapRest: [2500, 8000],
                 miraSpeed: 2.0 * 152 / 1000 };           // WALK_SPEED гри (клітинок/с) → px/мс
  const SCREENS = [["12x7", "1920 × 1080 — 12 × 7", 12, 7], ["8x5", "1366 × 768 — 8 × 5", 8, 5],
                   ["16x9", "2560 × 1440 — 16 × 9", 16, 9]];
  const GROUPS = [["mira", "Міра"], ["skelety", "Скелети-вороги"], ["zahin", "Загін найманців"], ["inshi", "Інші з хаба"]];
  let ART = "maneken/";                                    // кадри найманців і скелетів: у хабі — maneken/, у грі — своя копія
  const poleScripts = ()=>[ART + "zahin/zahin.js", ART + "skelet/vorog/vorog.js", SCENE];
  const GAME_ROOT = "../";                                  // корінь платформи відносно хаба
  let SCENE = GAME_ROOT + "data/narrative/viraska.js";              // тло й плитки; гра бере свою вибірку (scene.js)

  /* Хто на полі: група, фігура (FIGS), де стоїть (bottom — нижній рядок, top —
     верхній, ledge — уступ обабіч панелі), скільки. Загін — 3 списники,
     2 арбалетники й оператор «Пушкаря», як у контракті гри. */
  const CAST = [
    ["mira", "mira", "bottom"],
    ["zahin", "spysnyk", "bottom", 3], ["zahin", "arbaletnyk", "bottom", 2], ["zahin", "pushkar", "bottom"],
    ["zahin", "spysnyk-kolino", "ledge"], ["zahin", "arbaletnyk-kolino", "ledge"],
    ["skelety", "skelet-spys", "top", 2], ["skelety", "skelet-shchyt", "top", 2], ["skelety", "skelet-luk", "top"],
    ["skelety", "skelet-luk", "ledge"],
    ["inshi", "tristan", "bottom"], ["inshi", "opolchenets", "bottom"],
    ["inshi", "skelet", "top"], ["inshi", "maneken", "top"], ["inshi", "vershnyk", "top"],
    ["inshi", "luchnyk-skelet", "ledge"], ["inshi", "luchnyk", "ledge"], ["inshi", "kozak", "ledge"],
    ["inshi", "spysnyk-polia", "ledge"], ["inshi", "vespera", "ledge"],
  ];
  /* Уступи роздаються згори вниз: скелети вище (як орда на драбинах), загін нижче. */
  const LEDGE_ORDER = ["skelety", "inshi", "zahin", "mira"];

  /* Фігура поля: files[стан] = { r, l } (адреси від хаба), axis — вісь кожного
     боку (px від лівого краю файла; від'ємна — від правого), sole — рядок
     підошв, ms[стан] — тривалість разового стану, idle і walk — стани спокою й
     ходи, speed — px за мс, actions — разові дії (стан або [стан, стан…]),
     mode — walker (ходить рядком), post (стоїть на місці), wrap (проходить
     полем з краю в край і зникає). Стан без файла в бік погляду — дзеркало
     файла другого боку навколо тієї ж осі. */
  const sumMs = st=>st && st.ms ? st.ms.reduce((a, b)=>a + b, 0) : 0;
  function hubFigure(D, base, id, extra){
    const f = D && D.figures && D.figures[id];
    if(!f) return null;
    const files = {}, ms = {};
    Object.entries(f.states).forEach(([s, st])=>{
      files[s] = { r: base + st.file, l: f.l && f.l.files && f.l.files[s] ? base + f.l.files[s] : null };
      ms[s] = sumMs(st);
    });
    const mv = f.states.move;
    /* кадр удару (hit — номер кадру, з 0) → мс від початку стану; хвіст болта чи стріли → зсув від осі й підошв */
    const hit = {};
    Object.entries(f.states).forEach(([s, st])=>{ if(st.hit != null && st.ms) hit[s] = st.ms.slice(0, st.hit).reduce((a, b)=>a + b, 0); });
    const pj = f.bolt || f.arrow, lt = f.l && (f.l.bolt_tail || f.l.arrow_tail);
    const tail = pj && pj.tail ? { r: [pj.tail[0] - f.axis, pj.tail[1] - D.ground],
                                   l: lt ? [lt[0] - f.l.axis, lt[1] - D.ground] : null } : null;
    return Object.assign({ files, ms, hit, tail, axis: { r: f.axis, l: f.l ? f.l.axis : f.axis }, sole: D.ground,
                           idle: "idle", walk: mv ? "move" : null,
                           speed: mv && mv.advance ? mv.advance / mv.ms[0] : 0, actions: [] }, extra);
  }
  /* Стани з іншої фігури (на коліні) під новими іменами — зі своєю віссю
     (files[стан].axis) і своїм хвостом болта (stateTail[стан]). */
  function withStates(fig, other, map){
    if(!fig || !other) return fig;
    fig.stateTail = fig.stateTail || {};
    Object.entries(map).forEach(([name, s])=>{
      if(!other.files[s]) return;
      fig.files[name] = Object.assign({ axis: other.axis }, other.files[s]);
      fig.ms[name] = other.ms[s];
      if(other.hit[s] != null) fig.hit[name] = other.hit[s];
      if(other.tail) fig.stateTail[name] = other.tail;
    });
    return fig;
  }
  function listFigure(id, stagePrefix, extra){
    const p = CFG.list.find(x=>x.id === id);
    if(!p) return null;
    const st = stagePrefix == null ? CFG.stagesOf(p)[0]
             : CFG.stagesOf(p).find(s=>s.title && s.title.startsWith(stagePrefix));
    if(!st || !st.files) return null;
    const pad = (st.pad != null ? st.pad : p.pad) || 0;
    const a = pad + (p.frame || 64) / 2;                   // вісь — середина базового кадру після запасу під тінь
    const files = {};
    Object.entries(st.files).forEach(([s, d])=>{
      files[s] = { r: d.r ? p.base + d.r : null, l: d.l ? p.base + d.l : null };
    });
    const walk = extra.walk === undefined ? "move" : extra.walk;
    const mv = walk && p.states.find(r=>r[0] === walk);
    const opt = (mv && mv[3]) || {};
    /* файл ліворуч із запасом генератор дзеркалить до запасу — вісь та сама;
       без запасу — дзеркало всього кадру, вісь від правого краю */
    return Object.assign({ files, ms: {}, axis: { r: a, l: pad ? a : -a },
                           sole: st.ground != null ? st.ground : p.ground,
                           idle: "idle", walk, speed: opt.advance ? opt.advance / opt.ms : 0, actions: [] }, extra);
  }
  function miraFigure(){
    const V = window.VIRASKA_DATA;
    const m = V && V.sprites && V.sprites.mira;
    if(!m) return null;
    const base = GAME_ROOT + V.basePath, files = {};
    Object.entries(m).forEach(([s, d])=>{ files[s] = { r: d.r ? base + d.r : null, l: d.l ? base + d.l : null }; });
    /* тривалості — з самих .gif (4 × 160 мс), як у грі; підошви — рядок 106 (stage.css) */
    return { name: "Міра", files, axis: { r: 64, l: 64 }, sole: 106, idle: "idle", walk: "walk", speed: POLE.miraSpeed,
             ms: { attack: 640, attackHard: 640, attackDown: 640, ready: 1280, celebration: 1280, idleBow: 1280 },
             actions: ["attack", "attackHard", "ready", "celebration", "idleBow"] };
  }
  const Z = ()=>window.ZAHIN_DATA, S = ()=>window.SKELET_DATA;
  const FIGS = {
    "mira":              ()=>miraFigure(),
    /* kneel / kneelAttack — ті самі найманці на коліні (арена: щитоносець прикриває, передній арбалетник сідає) */
    "spysnyk":           ()=>withStates(hubFigure(Z(), ART, "spysnyk", { name: "Списник загону", actions: ["attack"] }),
                                        hubFigure(Z(), ART, "spysnyk-kolino"), { kneel: "idle" }),
    "arbaletnyk":        ()=>withStates(hubFigure(Z(), ART, "arbaletnyk", { name: "Арбалетник загону", actions: ["attack"] }),
                                        hubFigure(Z(), ART, "arbaletnyk-kolino"), { kneel: "idle", kneelAttack: "attack" }),
    "pushkar":           ()=>hubFigure(Z(), ART, "pushkar", { name: "Оператор «Пушкаря»", actions: ["attack"] }),
    "spysnyk-kolino":    ()=>hubFigure(Z(), ART, "spysnyk-kolino", { name: "Списник на коліні" }),
    "arbaletnyk-kolino": ()=>hubFigure(Z(), ART, "arbaletnyk-kolino", { name: "Арбалетник на коліні", actions: ["attack"] }),
    "skelet-spys":       ()=>hubFigure(S(), ART, "skelet-spys", { name: "Скелет зі списом", actions: ["ready", "attack", "jump"] }),
    "skelet-shchyt":     ()=>hubFigure(S(), ART, "skelet-shchyt", { name: "Скелет зі списом і щитом", actions: ["ready", "attack", "jump"] }),
    "skelet-luk":        ()=>hubFigure(S(), ART, "skelet-luk", { name: "Скелет-лучник", actions: ["ready", "attack"] }),
    "tristan":           ()=>listFigure("tristan", "Етап 1", { name: "Трістан", ms: { guard: 1900, attack: 1250 }, actions: ["guard", "attack"] }),
    "opolchenets":       ()=>listFigure("maneken", "Проба 3 — ополченець зі списом", { name: "Ополченець зі списом", idle: null, mode: "wrap" }),
    "skelet":            ()=>listFigure("skelet", null, { name: "Скелет", idle: "idle_spear", ms: { guard: 1200, attack: 1250 }, actions: ["guard", "attack"] }),
    "maneken":           ()=>listFigure("maneken", "Без одягу", { name: "Манекен", idle: "guard", ms: { attack: 1250, jump: 960 }, actions: ["attack", "jump"] }),
    "vershnyk":          ()=>listFigure("kin", "Трістан 1 верхи", { name: "Трістан 1 верхи", idle: null, walk: "gallop", mode: "wrap" }),
    "luchnyk":           ()=>listFigure("luchnyk", "Манекен", { name: "Лучник-манекен", walk: null, ms: { nock: 1420, shot: 1430 }, actions: [["nock", "shot"]] }),
    "luchnyk-skelet":    ()=>listFigure("luchnyk", "Скелет", { name: "Лучник-скелет", walk: null, ms: { nock: 1420, shot: 1430 }, actions: [["nock", "shot"]] }),
    "kozak":             ()=>listFigure("arbaletnyk", "«Козак» у бою", { name: "Арбалетник «Козак»", walk: null, idle: "shot" }),
    "spysnyk-polia":     ()=>listFigure("maneken", "Списник «Поля»", { name: "Списник «Поля»", walk: null, idle: "guard",
                                        ms: { attack: 1250, block: 960, block_persp: 960 }, actions: ["attack", "block", "block_persp"] }),
    /* барикада «Оборони» — без кадрів: коричневий квадрат малює CSS (.pole-barykada) */
    "barykada":          ()=>({ name: "Барикада", point: true, files: {}, ms: {}, hit: {}, axis: { r: 0, l: 0 }, sole: 90,
                                idle: null, walk: null, speed: 0, actions: [] }),
    "vespera":           ()=>{ const p = CFG.list.find(x=>x.id === "vespera");
                               return p ? { name: p.name, octopus: p, actions: ["talk", "dance", "secret"],
                                            ms: { talk: 2400, dance: 2400, secret: 2400 } } : null; },
  };

  /* Сітка й панель — як layoutGrid() гри (MIN_RING = 1); земля — повні рядки,
     уступи — вільні клітинки обабіч панелі. */
  function poleLayout(cols, rows){
    const C = POLE.cell;
    const bw = Math.max(1, Math.min(cols - 2, Math.round(cols * POLE.reserve)));
    const bh = Math.max(1, Math.min(rows - 2, Math.round(rows * POLE.reserve)));
    const box = { col: Math.floor((cols - bw) / 2), row: Math.floor((rows - bh) / 2), w: bw, h: bh };
    const inBox = (c, r)=>c >= box.col && c < box.col + bw && r >= box.row && r < box.row + bh;
    const terrain = {}, full = [], ledges = [];
    for(let r = 0; r < rows; r++){
      const isFull = r < box.row || r >= box.row + bh;
      if(isFull) full.push(r);
      for(let c = 0; c < cols; c++) if(!inBox(c, r)) terrain[c + ":" + r] = isFull ? "ground" : "platform";
      if(isFull) continue;
      if(box.col > 0) ledges.push({ row: r, side: "l", x0: 0, x1: box.col * C });
      if(box.col + bw < cols) ledges.push({ row: r, side: "r", x0: (box.col + bw) * C, x1: cols * C });
    }
    return { cols, rows, w: cols * C, h: rows * C, box, terrain, full, ledges };
  }
  function poleTile(V, L, kind, c, r){
    const entry = V.terrain && V.terrain[kind];
    if(!entry) return null;
    let list = entry;
    if(!Array.isArray(entry)){
      const l = L.terrain[(c - 1) + ":" + r] === kind, rr = L.terrain[(c + 1) + ":" + r] === kind;
      list = l && rr ? entry.mid : l ? entry.right : rr ? entry.left : entry.solo;
      if(typeof list === "string") list = [list];
    }
    return list && list.length ? list[(Math.floor(c) * 7 + r * 13) % list.length] : null;   // хеш клітинки, як у грі
  }

  /* ---------- арена ----------
     Те саме тло й плитки, але без панелі: ціле поле для бою на кількох рівнях.
     Підлога — нижній рядок на всю ширину; обабіч — платформи сходами (висота
     2, 4, 6… клітинок від низу, вищі коротші на клітинку); посередині —
     платформа ARENA.mid клітинок на висоті ARENA.midH, під нею простір.
     Середня платформа стоїть рівно посередині поля, тож на парній ширині
     зсунута на пів клітинки від сітки. Ліворуч — Міра, загін і чесний люд,
     праворуч — скелети; нові скелети заходять хвилями з правого краю підлоги й
     правих платформ. Удар і постріл — у кадрі hit файла (zahin.js, vorog.js),
     болти, стріли й «Джмелик» летять окремими спрайтами від хвоста на ложі чи
     тятиві; з рівня на рівень — стрибком: угору на 1–2 рядки, униз — з краю
     платформи на перший рівень під ним (arenaLinks). Числа бою — ARENA і FIGHT;
     підібрані на око, з грою не звірені.
     Найманці (слово куратора 2026-12-14; клітинка — 152 px рівня від його лівого
     краю):
     • щитоносець (списник загону) завжди йде стати перед арбалетником — між ним
       і найближчим ворогом; на одній клітинці з арбалетником сідає на коліно
       щитом уперед, і удари спереду по ньому й по арбалетниках за ним слабшають
       удвічі (ARENA.cover); ворог на відстані удару — б'є стоячи, як і був;
     • арбалетник на клітинці з щитоносцем стоїть; двоє арбалетників на клітинці —
       ближчий до ворога сідає й стріляє, задній стріляє після нього;
     • арбалетник тікає від ворога з ближньою зброєю на своєму рівні
       (ARENA.flee), якщо між ними немає щитоносця, що його прикриває;
     • оператор «Пушкаря» йде на найвищу платформу й так само тікає.
     Щитоносців роздає assignGuards: на кожну клітинку з арбалетниками —
     найближчий вільний списник загону; решта б'ється, як звичайний списник. */
  const VARIANTS = [["page", "Сторінка гри"], ["arena", "Арена — бій"], ["defense", "Оборона — точка"]];
  const ARENA = { mid: 3, midH: 3, step: 2, jumpMs: 620, jumpH: 60, jumpReach: 2,
                  flee: 1.6, cover: 0.5,                  // тікати від ворога ближче 1,6 клітинки; прикриття — ½ шкоди спереду
                  think: 220, wave: 16, maxAlive: 8, spawn: [1800, 4200], restart: 6000,
                  spawnKinds: [["skelet-spys", 0.45], ["skelet-shchyt", 0.35], ["skelet-luk", 0.2]],
                  shots: { bolt: { src: "maneken/zahin/bolt_r.png", speed: 1.1 },
                           dzhmelyk: { src: "maneken/zahin/dzhmelyk_r.png", speed: 0.7 },
                           arrow: { speed: 0.8, flip: true } },          // стріла — arrow_l.png гри, дивиться вліво
                  blast: { src: "maneken/zahin/dzhmelyk-vybukh_r.png", at: [48, 52], ms: 820 } };
  /* Хто на арені: бік, група (прапорці), фігура, де стоїть, скільки, [клітинка].
     where: floor — підлога, center — середня платформа, low / high — нижня й
     верхня бічна платформа свого боку (немає — нижча, далі підлога); клітинка —
     номер від внутрішнього краю платформи (0 — крайня до середини), усі на ній
     разом. Загін — як у контракті гри: 3 списники-щитоносці, 2 арбалетники,
     оператор «Пушкаря»; на коліно сідають самі (стани kneel). */
  const ARENA_CAST = [
    ["svoi", "mira", "mira", "floor"],
    ["svoi", "zahin", "spysnyk", "floor", 2], ["svoi", "zahin", "pushkar", "floor"],
    ["svoi", "zahin", "arbaletnyk", "low", 2, 1], ["svoi", "zahin", "spysnyk", "low", 1, 1],
    ["svoi", "inshi", "spysnyk-polia", "center"], ["svoi", "inshi", "kozak", "high"],
    ["skelety", "skelety", "skelet-spys", "floor", 2], ["skelety", "skelety", "skelet-shchyt", "floor", 2],
    ["skelety", "skelety", "skelet-spys", "center"], ["skelety", "skelety", "skelet-luk", "low"], ["skelety", "skelety", "skelet-luk", "high"],
  ];
  const TEAMS = { svoi: "Свої", skelety: "Скелети" };
  /* Бій кожної фігури: hp; melee — шкода удару, reach — відстань осей, з якої
     б'є; shot — снаряд (ARENA.shots), dmg — його шкода, blast — радіус вибуху;
     block — імовірність відбити удар спереду (стан blockState); cd — пауза
     після удару; jump — стани стрибка [угору, униз]; решта станів — типові
     (hurt, dead, dead-still); стану без файла фігура просто не показує.
     Без melee й shot фігура лише стоїть. Хто без кадрів падіння, той після
     смерті тане. guard — щитоносець, volley — арбалетник у парі, flee — тікає
     від ворога, high — іде на найвищу платформу (правила найманців — над ARENA). */
  const FIGHT = {
    "mira":              { hp: 160, melee: 34, reach: 70, idle: "ready", attack: ["attack", "attackHard"], hit: 320,
                           hurt: "damage", hurtMs: 400, jump: ["jumpUp", "jumpDown"], win: "celebration" },
    "spysnyk":           { hp: 110, melee: 30, reach: 118, guard: true },
    "spysnyk-polia":     { hp: 120, melee: 30, reach: 118, hit: 830, block: 0.3, blockState: "block", dead: "fall", ms: { fall: 850 } },
    "arbaletnyk":        { hp: 80, shot: "bolt", dmg: 45, cd: [500, 1400], flee: true, volley: true },
    "kozak":             { hp: 80, shot: "bolt", dmg: 45, cd: [0, 0], attack: ["shot"], hit: 1560, dead: "fall",
                           ms: { shot: 2070, fall: 850 }, tail: { r: [42, -76] } },     // як арбалетник загону: та сама поза й вісь
    "pushkar":           { hp: 90, shot: "dzhmelyk", dmg: 55, blast: 95, cd: [800, 1600], flee: true, high: true },
    "skelet-spys":       { hp: 90, melee: 22, reach: 118, idle: "ready", jump: ["jump", "jump"] },
    "skelet-shchyt":     { hp: 110, melee: 22, reach: 118, idle: "ready", block: 0.35, blockState: "ready", jump: ["jump", "jump"] },
    "skelet-luk":        { hp: 60, shot: "arrow", dmg: 18, cd: [700, 1600], idle: "ready", jump: ["jump", "jump"] },
    "barykada":          { hp: 400, point: true },                                // барикада оборони: лише стоїть і тримає удари
  };

  /* ---------- оборона ----------
     Третій варіант (2026-12-19, слово куратора): загін найманців без Міри
     тримає оборону, скелети заходять хвилями з правого боку, і кожна хвиля
     більша за попередню (DEF.waveSize). Друге слово того ж дня: справа лишається
     нижня половина бічних платформ (arenaLayout, trimRight); на підлозі перед
     найманцями — барикада, коричневий квадрат з характеристиками точки
     оборони (здоров'я; з четвертого слова не відбудовується); знято здоров'я —
     квадрат зникає. Поки барикада стоїть, скелети б'ють і стріляють лише в неї
     (meleeTarget, shotTarget), і крізь неї по підлозі не ходить ніхто
     (D.clamp у walk). Хвилю програно, коли не стоїть ні барикада, ні найманець.
     Сторінка — як арена-пісочниця: ліворуч закріплені питання, праворуч ресурс,
     найм і поле.
     Третє слово того ж дня: оплату за хвилю вимкнено (DEF.payWave = false, код
     лишився); кнопки «Почати заново» немає — полягли всі найманці, і гра сама
     починається з першої хвилі й стартового загону; замість «Укріпити» —
     «Барикада»: ще один квадрат за клітинку від попереднього, ближче до
     скелетів, до DEF.barMax; скелети б'ють найближчу барикаду, до якої є шлях.
     Четверте слово того ж дня: барикади НЕ відновлюються — знищена зникає
     назавжди (місце звільняється для нової), пошкоджена переходить у наступну
     хвилю з тим здоров'ям, що лишилося (st.barricades: місце й здоров'я);
     вишкіл видно зірочками над головою найманця — рівень L дає L − 1 зірочок,
     по DEF.starRow у ряд, межі рівнів немає. Ресурс — монети за
     відповіді на питання з фактів платформи (FactsAdapter, одне питання,
     відповідь і факт одразу); за них — найм до DEF.cap найманців і вишкіл
     кожного роду військ (рівень множить здоров'я й шкоду). Між хвилями —
     перерва: загін стає на місця, живі одужують; полеглий зникає із загону.
     Стан — localStorage DEF.key (у try/catch: без сховища гра йде в пам'яті).
     Інвентар і зачарування арени-пісочниці — oborona-inventar.js поруч: правила
     перенесено, але поле його НЕ вантажить, доки немає інвентаря платформи.
     Числа — на око, як і на арені. Стенд: OBORONA у консолі (coins, wave, win). */
  const DEF = { key: "pole_oborona_v1", cap: 15, start: { spysnyk: 3, arbaletnyk: 2, pushkar: 1 }, coins: 30,
                hire: { spysnyk: 20, arbaletnyk: 25, pushkar: 45 },
                train: 15,                    // вишкіл L → L+1 коштує train × L
                hpStep: 0.2, dmgStep: 0.15,   // рівень L: здоров'я × (1 + 0,2(L−1)), шкода × (1 + 0,15(L−1))
                barMax: 4, barPrice: n=>30 * Math.max(1, n),   // ще одна барикада: до 4 разом, ціна 30 × скільки вже стоїть (30, 60, 90)
                starRow: 5,                   // зірочок вишколу в ряду над головою
                reward: 5, streakStep: 2,     // за відповідь: 5, 7, 9, 11… серією; помилка обнуляє серію
                waveReward: w=>5 + 3 * w,     // відбита хвиля — оплату ВИМКНЕНО (payWave), куратор задіє її пізніше
                payWave: false,
                waveSize: w=>4 + 2 * (w - 1), // 4, 6, 8, 10…
                skelStep: 0.06,               // скелети хвилі w: здоров'я й шкода × (1 + 0,06(w−1))
                maxAlive: w=>Math.min(14, 5 + Math.floor(w / 2)),
                kinds: w=>{ const luk = Math.min(0.35, 0.12 + 0.02 * w), shch = Math.min(0.4, 0.2 + 0.02 * w);
                            return [["skelet-spys", 1 - luk - shch], ["skelet-shchyt", shch], ["skelet-luk", luk]]; },
                spawn: [1200, 3000], after: 3500, hold: 2,     // hold — списники не женуться далі 2 клітинок за барикаду
                barW: 76, barReach: 60,                         // ширина квадрата; з якої відстані скелет б'є барикаду
                cropTop: 2,
                hideCols: 2, minScale: 0.6 };                   // поле не дрібніше 0,6 — інакше до 2 правих клітинок ховаються (прокрутка)                                   // поле нижче на 2 клітинки: верхні рядки порожні (слово куратора 2026-12-19)                       // ширина квадрата; з якої відстані скелет б'є барикаду
  const DEF_UNITS = [["spysnyk", "Списник-щитоносець"], ["arbaletnyk", "Арбалетник"], ["pushkar", "Оператор «Пушкаря»"]];
  const DEF_FACTS = ["../data/facts/_schema.js", "../data/facts/_templates.js", "../data/facts/_index.js", "../shared/js/facts-adapter.js"];
  /* Рівні арени: підлога, бічні сходи, середня платформа. */
  function arenaLayout(cols, rows, trimRight, cropTop){
    const C = POLE.cell, W = cols * C, terrain = {}, levels = [];
    const add = (row, c0, n, kind, where, side)=>{
      for(let i = 0; i < n; i++) terrain[(c0 + i) + ":" + row] = kind;
      levels.push({ id: levels.length, row, x0: c0 * C, x1: (c0 + n) * C, where, side, y: (row + 1) * C - POLE.feet });
    };
    add(rows - 1, 0, cols, "ground", "floor", null);
    const sw = Math.max(2, Math.floor((cols - ARENA.mid) / 2) - 1);   // між бічною й середньою — до півтори клітинки
    const names = ["low", "high", "top"];
    const sides = Math.floor((rows - 2) / ARENA.step), keepR = trimRight ? Math.ceil(sides / 2) : sides;
    for(let h = ARENA.step, k = 0; rows - 1 - h >= 1; h += ARENA.step, k++){
      const w = Math.max(2, sw - k), row = rows - 1 - h, where = names[Math.min(k, names.length - 1)];
      add(row, 0, w, "platform", where, "l");
      if(k < keepR) add(row, cols - w, w, "platform", where, "r");
    }
    if(rows - 1 - ARENA.midH >= 1) add(rows - 1 - ARENA.midH, (cols - ARENA.mid) / 2, ARENA.mid, "platform", "center", null);
    /* cropTop — зрізати згори порожні рядки (не глибше найвищого рівня) */
    const cut = Math.max(0, Math.min(cropTop || 0, Math.min(...levels.map(v=>v.row))));
    const kept = {};
    Object.entries(terrain).forEach(([k, kind])=>{ const [c, r] = k.split(":").map(Number); if(r >= cut) kept[c + ":" + (r - cut)] = kind; });
    levels.forEach(v=>{ v.row -= cut; v.y -= cut * C; });
    const L = { arena: true, cols, rows: rows - cut, cut, w: W, h: (rows - cut) * C, box: null, terrain: kept, levels };
    L.links = arenaLinks(L);
    return L;
  }
  /* Стрибки: угору — на край платформи, вищої на 1–2 рядки, з місця поруч під
     нею; униз — з краю платформи на перший рівень під точкою приземлення. */
  function arenaLinks(L){
    const C = POLE.cell, out = [];
    const clamp = (v, a, b)=>Math.max(a, Math.min(b, v));
    L.levels.forEach(A=>L.levels.forEach(B=>{
      if(A === B || A.row === B.row) return;
      const up = B.row < A.row;
      if(up && A.row - B.row > 2) return;
      const E = up ? B : A;
      [[E.x0, -1], [E.x1, 1]].forEach(([ex, d])=>{
        if(ex <= 0 || ex >= L.w) return;                         // край поля — не край платформи
        let take, land;
        if(up){
          land = ex - d * 36;
          take = clamp(ex + d * 64, A.x0 + 20, A.x1 - 20);
          if(take > B.x0 && take < B.x1) return;                 // під платформою — голова в стелю
        } else {
          take = ex - d * 24; land = ex + d * 56;
          if(land < B.x0 + 20 || land > B.x1 - 20) return;
          if(L.levels.some(M=>M.row > A.row && M.row < B.row && land >= M.x0 && land <= M.x1)) return;
        }
        if(Math.abs(take - land) > ARENA.jumpReach * C) return;
        out.push({ from: A, to: B, take, land });
      });
    }));
    return out;
  }

  function field(){
    if(!CFG.only) document.title = "Поле — персонажі";              // гра має свій <title>
    const card = el("section", "card");
    const h2 = el("h2", null, "Поле");
    card.appendChild(h2);
    const about = card.appendChild(el("p", "about",
      "Два варіанти. «Сторінка гри» — типова сторінка «Шляху Міри»: сітка клітинок 152 px, панель завдання в центрі, " +
      "ліс, земля й уступи — і на ній Міра, скелети-вороги, загін найманців та решта персонажів хаба; вони ходять " +
      "своїм рядком, стоять і часом діють, клік по фігурі — дія одразу. «Арена — бій» — те саме поле без панелі: " +
      "підлога, платформи сходами обабіч і платформа на три клітинки на висоті трьох; Міра із загоном ліворуч " +
      "б'ються зі скелетами, що підходять хвилями справа, і перестрибують з рівня на рівень. «Оборона — точка» — та сама " +
      "арена без Міри: ліворуч закріплені питання, праворуч поле; загін найманців стоїть за барикадою, яку скелети, " +
      "що йдуть хвилями, щоразу більшими, б'ють першою; монети за відповіді йдуть на найм (до 15) і вишкіл загону. Піксель гри = піксель файла; " +
      "«вмістити» стискає поле до ширини сторінки, без нього масштаб — угорі сторінки (×1 — як у грі)."));
    const source = card.appendChild(el("p", "source",
      "Плитки, тло й Міра — data/narrative/viraska.js; найманці й скелети — maneken/zahin/zahin.js, maneken/skelet/vorog/vorog.js; " +
      "решта — characters.js; хто де стоїть — CAST і ARENA_CAST, числа бою — ARENA і FIGHT в index.html"));
    const form = el("div", "field-controls");
    const mk = (label, node)=>{ const l = el("label", null, label); l.appendChild(node); form.appendChild(l); return node; };
    const check = (label, on)=>{
      const l = el("label", "-check"), c = el("input");
      c.type = "checkbox"; c.checked = on;
      l.appendChild(c); l.appendChild(document.createTextNode(label));
      form.appendChild(l);
      return c;
    };
    const vSel = mk("Варіант", el("select"));
    VARIANTS.forEach(([v, t])=>vSel.appendChild(new Option(t, v)));
    const scr = mk("Екран", el("select"));
    SCREENS.forEach(([v, t])=>scr.appendChild(new Option(t, v)));
    const groupBoxes = GROUPS.map(([g, name])=>[g, check(name, true)]);
    const cPanel = check("панель завдання", true), cGrid = check("сітка", true);
    const cNames = check("імена", false), cFit = check("вмістити", true);
    const cLoop = check("по колу", true);
    const loopLabel = cLoop.parentNode;
    loopLabel.title = "Після кінця бою — наново за " + ARENA.restart / 1000 + " с";
    const pause = el("button", null, "Пауза"); pause.type = "button"; form.appendChild(pause);
    const again = el("button", null, "Наново"); again.type = "button"; form.appendChild(again);
    card.appendChild(form);
    /* сцена: в «Обороні» — ліворуч закріплені питання (dSide), праворуч ресурс і найм (dBar) над полем */
    const stage = card.appendChild(el("div", "pole-stage"));
    const dSide = stage.appendChild(el("aside", "def-side def-only"));
    const main = stage.appendChild(el("div", "pole-main"));
    const dBar = main.appendChild(el("div", "def-bar def-only"));
    const wrap = el("div", "pole-wrap");
    const box = el("div", "pole-box");
    const pole = el("div", "pole");
    const lTiles = el("div", "pole-layer"), lPanel = el("div", "pole-layer"), lActors = el("div", "pole-layer");
    const lShots = el("div", "pole-layer"), banner = el("div", "pole-banner");
    banner.hidden = true;
    pole.append(lTiles, lPanel, lActors, lShots, banner);
    box.appendChild(pole);
    wrap.appendChild(box);
    main.appendChild(wrap);
    const info = el("p", "field-info");
    const legend = el("ul", "pole-legend");
    main.append(info, legend);
    CFG.view.appendChild(card);
    CFG.foldable({ key: "pole|pole", section: card, head: h2, desc: [about, source], anim: [form, stage] });
    if(CFG.only){                                                   // гра: один варіант, без перемикачів хаба
      vSel.value = CFG.only;
      form.style.display = "none";
      source.style.display = "none";
      h2.style.display = "none";                                   // назва гри — у шапці сторінки
      /* жодного пояснювального тексту (слово куратора 2026-12-19): лише керування й поле */
      [about, info, legend].forEach(n=>{ n.style.display = "none"; });
    }

    let alive = true, raf = 0, paused = 0, L = null, actors = [], seq = 0, octo = [], lastFit = 0, scaleSig = "";
    let mode = "page";
    /* арена: свій годинник T (стоїть на паузі), снаряди, вибухи, хвиля */
    let uidSeq = 0, nextGuards = 0;
    let T = 0, shots = [], blasts = [], reserve = 0, nextSpawn = 0, ended = 0, killed = { svoi: 0, skelety: 0 }, outsiders = [];
    CFG.live.push({ destroy(){ alive = false; cancelAnimationFrame(raf); octo.forEach(o=>o.destroy()); } });
    const rand = ([a, b])=>a + Math.random() * (b - a);
    const pick = list=>list[Math.floor(Math.random() * list.length)];

    /* масштаб: «вмістити» — до ширини сторінки (не більше 1:1), інакше — кнопки масштабу хаба (64 px клітинки = 1:1) */
    const oneColumn = ()=>matchMedia("(max-width: 900px)").matches;   // те саме, що @media у pole.css
    function fit(force){
      if(!L) return;
      const hub = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--cell")) || 128;
      let s = cFit.checked ? Math.min(1, (wrap.clientWidth || L.w) / L.w) : hub / 64;
      if(cFit.checked && mode === "defense"){
        /* поле — у вікні з прокруткою (слово куратора 2026-12-19, адаптивність): поки поле
           ціле не дрібніше DEF.minScale, воно вміщається повністю; на вужчому екрані
           воно не меншає далі, а до DEF.hideCols крайніх правих клітинок ховаються за
           край вікна — їх видно прокруткою */
        const W = wrap.clientWidth || L.w, C = POLE.cell;
        const sFull = W / L.w, sCut = W / Math.max(C, L.w - DEF.hideCols * C);
        s = Math.min(1, Math.max(sFull, Math.min(sCut, DEF.minScale)));
        /* рядок керування й поле — разом у висоту вікна; в одну колонку (вузький екран) —
           від верху сцени, бо питання стоять нижче поля */
        const above = oneColumn() ? wrap.getBoundingClientRect().top - stage.getBoundingClientRect().top
                    : wrap.getBoundingClientRect().top - (CFG.only ? -scrollY : stage.getBoundingClientRect().top);
        s = Math.min(s, Math.max(0.15, (innerHeight - above - 16) / L.h));
      }
      const sig = s.toFixed(4) + "|" + L.w + "|" + L.h;
      if(!force && sig === scaleSig) return;
      scaleSig = sig;
      pole.style.transform = "scale(" + s + ")";
      box.style.width = L.w * s + "px";
      box.style.height = L.h * s + "px";
    }

    /* ---------- місцевість ---------- */
    function buildTerrain(V){
      lTiles.replaceChildren(); lPanel.replaceChildren();
      const C = POLE.cell, base = GAME_ROOT + (V.basePath || "");
      Object.assign(pole.style, { width: L.w + "px", height: L.h + "px",
        backgroundImage: (V.backdrop || []).slice().reverse().map(f=>'url("' + base + f + '")').join(", ") });
      Object.entries(L.terrain).forEach(([key, kind])=>{
        const [c, r] = key.split(":").map(Number);
        const n = el("div", "pole-cell" + (kind === "platform" ? " -platform" : ""));
        Object.assign(n.style, { left: c * C + "px", top: r * C + "px" });
        const t = poleTile(V, L, kind, c, r);
        if(t) n.style.backgroundImage = 'url("' + base + t + '")';
        lTiles.appendChild(n);
      });
      /* трава й гриби на землі — той самий хеш, що в грі (buildGridView) */
      const scatter = (V.decor && V.decor.scatter) || [], lift = (V.grid && V.grid.surface) || 0;
      Object.entries(L.terrain).forEach(([key, kind])=>{
        if(kind !== "ground" || !scatter.length) return;
        const [c, r] = key.split(":").map(Number), hash = c * 7 + r * 13;
        if(hash % 3 !== 0) return;
        const n = el("div", "pole-decor"), img = new Image();
        img.alt = ""; img.src = base + scatter[hash % scatter.length];
        n.appendChild(img);
        Object.assign(n.style, { left: (c + 0.5 + ((hash % 5) - 2) * 0.12) * C + "px", top: (r + 1) * C - lift + "px" });
        lTiles.appendChild(n);
      });
      if(!L.box) return;                                     // арена — без панелі
      const p = el("div", "pole-panel");
      Object.assign(p.style, { left: L.box.col * C + "px", top: L.box.row * C + "px",
                               width: L.box.w * C + "px", height: L.box.h * C + "px" });
      p.appendChild(el("strong", null, "Панель завдання"));
      p.appendChild(el("small", null, "Тут у грі — вікно Wordwall; Міра й решта до нього не заходять."));
      lPanel.appendChild(p);
    }

    /* ---------- актори ---------- */
    function spriteOf(fig, state, facing){
      const f = state && fig.files && fig.files[state];
      if(!f) return null;
      const other = facing === "r" ? "l" : "r", ax = f.axis || fig.axis;     // стан з іншої фігури — зі своєю віссю
      if(f[facing]) return { src: f[facing], axis: ax[facing], flip: false };
      if(f[other]) return { src: f[other], axis: ax[other], flip: true };
      return null;
    }
    function applyAxis(a){
      if(!a.img) return;
      const ax = a.axis < 0 ? (a.img.naturalWidth || 0) + a.axis : a.axis;
      a.img.style.transformOrigin = ax + "px 0";
      a.img.style.transform = "translateX(" + (-ax) + "px)" + (a.flip ? " scaleX(-1)" : "");
    }
    /* показати стан; fresh — нова адреса, щоб разова анімація пішла з першого кадру */
    function show(a, state, fresh){
      if(a.oct){ a.oct.setState(state || "idle"); a.oct.setFacing(a.facing === "r" ? "right" : "left"); a.state = state; return true; }
      const sp = spriteOf(a.fig, state, a.facing);
      if(!sp) return false;
      const src = fresh ? sp.src + (sp.src.includes("?") ? "&" : "?") + "n=" + (++seq) : sp.src;
      a.state = state; a.axis = sp.axis; a.flip = sp.flip;
      if(a.src !== src){ a.src = src; a.img.src = src; }
      applyAxis(a);
      return true;
    }
    function place(a){
      a.node.style.left = Math.round(a.x) + "px";
      a.node.style.top = Math.round(a.y != null ? a.y : (a.row + 1) * POLE.cell - POLE.feet) + "px";
      a.node.style.zIndex = String(a.row * 10000 + 5000 - Math.round(a.x));  // ліві — поверх: тінь падає ліворуч
    }
    function visible(a){ return a.on && !a.away && !a.broken; }
    function refreshVisibility(){ actors.forEach(a=>{ a.node.hidden = !visible(a); }); }

    function makeActor(group, figId, fig, spot){
      const a = { group, figId, fig, name: fig.name, on: true, away: false, broken: false, row: spot.row,
                  x0: spot.x0, x1: spot.x1, x: spot.x, facing: spot.facing || (Math.random() < 0.5 ? "r" : "l"),
                  mode: fig.mode || (fig.walk && fig.idle ? "walker" : "post"), task: "rest", until: 0, queue: [],
                  target: null, avoid: 0, node: el("div", "pole-actor") };
      const label = el("span", "pole-name", fig.name);
      label.style.top = -((fig.sole || 110) - 4) + "px";
      if(fig.octopus){
        const c = el("canvas");
        c.setAttribute("role", "img"); c.setAttribute("aria-label", fig.name);
        c.title = fig.name;
        a.node.append(c, label);
        a.canvas = c;
        loadScripts(fig.octopus).then(()=>{
          if(!alive || !window.OctopusSprite || !window.OCTOPUS_ART){ a.broken = true; refreshVisibility(); return; }
          a.oct = OctopusSprite.create(c, { cell: 1, state: "idle", fit: "state" });   // cell 1 — у зріст людей поля
          octo.push(a.oct);
          show(a, "idle");
        });
      } else if(fig.point){
        a.node.append(el("div", "pole-barykada"), label);
      } else {
        a.img = new Image();
        a.img.alt = fig.name; a.img.title = fig.name;
        a.img.style.top = -fig.sole + "px";
        a.img.onload = ()=>applyAxis(a);
        a.img.onerror = ()=>{ a.broken = true; refreshVisibility(); showLegend(); };
        a.node.append(a.img, label);
      }
      a.node.addEventListener("click", ()=>poke(a));
      lActors.appendChild(a.node);
      return a;
    }

    /* ---------- поведінка ---------- */
    function rest(a, now, ms){
      a.task = "rest"; a.until = now + (ms != null ? ms : rand(POLE.rest));
      if(a.mode !== "wrap") show(a, a.fig.idle || a.fig.walk);
    }
    function act(a, now, action){
      a.queue = [].concat(action);
      nextInQueue(a, now);
    }
    function nextInQueue(a, now){
      const st = a.queue.shift();
      if(!st) return rest(a, now);
      a.task = "act";
      if(a.oct){ show(a, st); a.until = now + (a.fig.ms[st] || 2000); return; }
      if(!show(a, st, true)) return nextInQueue(a, now);
      a.until = now + (a.fig.ms[st] || 1000);
    }
    function walkTo(a, now){
      const lo = a.x0 + POLE.edge, hi = a.x1 - POLE.edge;
      if(hi - lo < 40){ return rest(a, now); }
      let t;
      if(a.avoid){                                   // уникав сусіда — іде в протилежний бік
        t = a.avoid > 0 ? a.x + 60 + Math.random() * Math.max(0, hi - a.x - 60) : lo + Math.random() * Math.max(0, a.x - 60 - lo);
        a.avoid = 0;
      } else {
        for(let k = 0; k < 6; k++){ t = lo + Math.random() * (hi - lo); if(Math.abs(t - a.x) > 120) break; }
      }
      a.target = Math.max(lo, Math.min(hi, t));
      if(Math.abs(a.target - a.x) < 8) return rest(a, now);
      a.facing = a.target > a.x ? "r" : "l";
      a.task = "walk";
      show(a, a.fig.walk);
    }
    function decide(a, now){
      const acts = a.fig.actions || [];
      if(a.mode === "post") return acts.length && Math.random() < POLE.postAct ? act(a, now, pick(acts)) : rest(a, now);
      if(acts.length && Math.random() < POLE.act) return act(a, now, pick(acts));
      walkTo(a, now);
    }
    function poke(a){
      const now = performance.now();
      if(paused || a.mode === "wrap" || mode !== "page") return;
      const acts = a.fig.actions || [];
      if(acts.length){ a.poked = ((a.poked || 0) + 1) % acts.length; act(a, now, acts[a.poked]); }
      else if(a.mode === "walker") walkTo(a, now);
    }
    /* прохожий: з-за краю поля в інший край, далі пауза за полем */
    function wrapStart(a, now){
      const both = a.fig.files[a.fig.walk] && a.fig.files[a.fig.walk].l;
      a.facing = both ? (a.facing === "r" ? "l" : "r") : "r";
      a.x = a.facing === "r" ? -POLE.away : L.w + POLE.away;
      a.away = false; a.task = "walk";
      show(a, a.fig.walk);
      refreshVisibility();
    }
    function blockedAhead(a){
      const d = a.facing === "r" ? 1 : -1;
      return actors.some(o=>o !== a && visible(o) && o.mode !== "wrap" && o.row === a.row &&
                         (o.x - a.x) * d > 0 && (o.x - a.x) * d < POLE.gap);
    }
    function tick(a, now, dt){
      if(!a.on || a.broken) return;
      if(a.mode === "wrap"){
        if(a.away){ if(now >= a.until) wrapStart(a, now); return; }
        a.x += (a.facing === "r" ? 1 : -1) * a.fig.speed * dt;
        if(a.x < -POLE.away - 1 || a.x > L.w + POLE.away + 1){ a.away = true; a.until = now + rand(POLE.wrapRest); refreshVisibility(); }
        return;
      }
      if(a.task === "walk"){
        if(blockedAhead(a)){ a.avoid = a.facing === "r" ? -1 : 1; return rest(a, now, 500 + Math.random() * 900); }
        const step = a.fig.speed * dt, d = a.target - a.x;
        if(Math.abs(d) <= step){ a.x = a.target; return decide(a, now); }
        a.x += Math.sign(d) * step;
        return;
      }
      if(now < a.until) return;
      if(a.task === "act") return nextInQueue(a, now);
      decide(a, now);
    }

    /* ---------- розстановка ---------- */
    function build(){
      mode = vSel.value;
      const scrRow = SCREENS.find(s=>s[0] === scr.value) || SCREENS[0];
      L = mode === "page" ? poleLayout(scrRow[2], scrRow[3]) : arenaLayout(scrRow[2], scrRow[3], mode === "defense", mode === "defense" ? DEF.cropTop : 0);
      const V = window.VIRASKA_DATA || {};
      buildTerrain(V);
      octo.forEach(o=>o.destroy()); octo = [];
      lActors.replaceChildren(); actors = [];
      lShots.replaceChildren(); shots = []; blasts = [];
      banner.hidden = true;
      build.missing = []; build.noRoom = [];
      if(mode === "arena") buildArena(V); else if(mode === "defense") buildDefense(V); else buildPage();
      refreshVisibility();
      flags();
      showLegend();
      fit(true);
      if(mode === "defense") D.fitQuiz();
    }
    function buildPage(){
      const rowOf = { top: L.full[0], bottom: L.full[L.full.length - 1] };
      const missing = build.missing, noRoom = build.noRoom;
      const entries = [];
      CAST.forEach(([group, figId, where, n])=>{
        for(let i = 0; i < (n || 1); i++){
          const fig = FIGS[figId] && FIGS[figId]();
          if(!fig){ if(!i) missing.push(figId); continue; }
          entries.push({ group, figId, fig, where });
        }
      });
      /* рядки: рівно розкласти, кожному — своє місце з невеликим розкидом */
      ["top", "bottom"].forEach(where=>{
        const list = entries.filter(e=>e.where === where && (e.fig.mode !== "wrap"));
        const span = L.w - 2 * POLE.edge;
        list.forEach((e, i)=>{
          const x = POLE.edge + (i + 0.5) * span / list.length + (Math.random() - 0.5) * 24;
          actors.push(makeActor(e.group, e.figId, e.fig, { row: rowOf[where], x0: 0, x1: L.w, x }));
        });
        entries.filter(e=>e.where === where && e.fig.mode === "wrap").forEach(e=>{
          const a = makeActor(e.group, e.figId, e.fig, { row: rowOf[where], x0: 0, x1: L.w, x: -POLE.away });
          a.away = true; a.facing = Math.random() < 0.5 ? "r" : "l";
          actors.push(a);
        });
      });
      /* уступи: згори вниз, лівий і правий по черзі; дивляться до панелі */
      const ledgeList = entries.filter(e=>e.where === "ledge")
        .sort((p, q)=>LEDGE_ORDER.indexOf(p.group) - LEDGE_ORDER.indexOf(q.group));
      ledgeList.forEach((e, i)=>{
        const lg = L.ledges[i];
        if(!lg){ noRoom.push(e.fig.name); return; }
        actors.push(makeActor(e.group, e.figId, e.fig, { row: lg.row, x0: lg.x0, x1: lg.x1, x: (lg.x0 + lg.x1) / 2,
                                                         facing: lg.side === "l" ? "r" : "l" }));
      });
      const now = performance.now();
      actors.forEach(a=>{
        a.on = groupOn(a.group);
        if(a.mode === "wrap"){ a.until = now + rand([500, 4000]); }
        else rest(a, now, Math.random() * 2000);
        place(a);
      });
    }
    const groupOn = g=>{ const b = groupBoxes.find(([k])=>k === g); return !b || b[1].checked; };

    /* ---------- арена: бій ---------- */
    const fighting = a=>a.fs && !a.dead;
    const enemyOf = (a, b)=>b.team !== a.team && fighting(b);
    const msOf = (a, st)=>(a.fs.ms && a.fs.ms[st]) || (a.fig.ms && a.fig.ms[st]) || 800;
    const hasFile = (a, st)=>!!(st && a.fig.files && a.fig.files[st]);
    function levelFor(team, where){
      const side = team === "svoi" ? "l" : "r";
      const chain = { center: ["center", "floor"], top: ["top", "high", "low", "floor"], high: ["high", "low", "floor"],
                      low: ["low", "floor"], floor: ["floor"] }[where] || ["floor"];
      for(const w of chain){
        const lv = L.levels.find(v=>v.where === w && (w === "floor" || w === "center" || v.side === side));
        if(lv) return lv;
      }
      return L.levels[0];
    }
    function fighter(team, group, figId, lv, x, facing){
      const fig = FIGS[figId] && FIGS[figId]();
      if(!fig) return null;
      const a = makeActor(group, figId, fig, { row: lv.row, x0: lv.x0, x1: lv.x1, x, facing });
      const fs = Object.assign({ hurt: "hurt", hurtMs: 420, dead: "dead", still: "dead-still", attack: ["attack"],
                                 cd: [250, 700], idle: fig.idle }, FIGHT[figId]);
      fs.attack = fs.attack.filter(s=>hasFile({ fig }, s));
      if(!hasFile({ fig }, fs.idle)) fs.idle = fig.idle;
      Object.assign(a, { team, fs, level: lv, y: lv.y, hp: fs.hp || 80, maxHp: fs.hp || 80, home: x,
                         ready: 0, task: "idle", until: 0, think: 0, dead: false, homeLevel: lv, uid: ++uidSeq,
                         pose: null, ward: null, front: null, shotN: 0, shotT: 0, lastFront: 0 });
      a.bar = el("div", "pole-hp -" + team);
      a.barFill = el("i");
      a.bar.appendChild(a.barFill);
      a.bar.style.top = -((fig.sole || 110) - 6) + "px";
      a.node.appendChild(a.bar);
      actors.push(a);
      return a;
    }
    function buildArena(V){
      T = 0; ended = 0; nextGuards = 0; killed = { svoi: 0, skelety: 0 };
      ARENA.shots.arrow.src = V.projectiles && V.projectiles.arrow && V.projectiles.arrow.l
        ? GAME_ROOT + V.basePath + V.projectiles.arrow.l : null;
      const groups = {}, cells = {};
      ARENA_CAST.forEach(([team, group, figId, where, n, col])=>{
        if(!groupOn(group)) return;
        const lv = levelFor(team, where);
        if(col != null){                                         // уся група — на одній клітинці
          const key = team + "|" + lv.id + "|" + col;
          (cells[key] = cells[key] || { team, lv, col, list: [] }).list.push(...Array(n || 1).fill([group, figId]));
          return;
        }
        const key = team + "|" + lv.id;
        (groups[key] = groups[key] || { team, lv, list: [] }).list.push(...Array(n || 1).fill([group, figId]));
      });
      Object.values(cells).forEach(({ team, lv, col, list })=>{
        const C = POLE.cell, k = Math.min(col, Math.floor((lv.x1 - lv.x0) / C) - 1);
        const mid = lv.side === "l" ? lv.x1 - (k + 0.5) * C : lv.x0 + (k + 0.5) * C;
        list.forEach(([group, figId], i)=>{
          const a = fighter(team, group, figId, lv, mid + (i - (list.length - 1) / 2) * 30, team === "svoi" ? "r" : "l");
          if(!a && !build.missing.includes(figId)) build.missing.push(figId);
        });
      });
      Object.values(groups).forEach(({ team, lv, list })=>{
        const n = list.length, left = team === "svoi";
        let a0 = lv.x0 + 30, a1 = lv.x1 - 30;
        if(lv.where === "floor"){ a0 = left ? L.w * 0.05 : L.w * 0.64; a1 = left ? L.w * 0.36 : L.w * 0.95; }
        if(lv.where === "center"){ a0 = left ? lv.x0 + 40 : lv.x1 - 40 - 90 * (n - 1); a1 = a0 + 90 * (n - 1); }
        list.forEach(([group, figId], i)=>{
          const x = n > 1 ? a0 + (a1 - a0) * i / (n - 1) : (lv.where === "center" ? a0 : (a0 + a1) / 2);
          const a = fighter(team, group, figId, lv, x, left ? "r" : "l");
          if(!a && !build.missing.includes(figId)) build.missing.push(figId);
        });
      });
      reserve = groupOn("skelety") ? ARENA.wave : 0;
      nextSpawn = rand(ARENA.spawn);
      /* хто з хаба лишився на «Сторінці гри»: немає кадрів удару й падіння */
      const inArena = new Set(ARENA_CAST.map(r=>r[2]).concat(["spysnyk-kolino", "arbaletnyk-kolino"]));   // на коліні — стани kneel
      outsiders = [...new Set(CAST.map(r=>r[1]).filter(id=>!inArena.has(id)))]
        .map(id=>{ const f = FIGS[id] && FIGS[id](); return f ? f.name : null; }).filter(Boolean);
      actors.forEach(a=>{ idle(a, Math.random() * 600); place(a); hpBar(a); });
    }
    function hpBar(a){ if(a.barFill) a.barFill.style.width = Math.max(0, a.hp / a.maxHp * 100) + "%"; }
    function idle(a, ms){
      a.task = "idle"; a.until = T + (ms || 0);
      show(a, ended && a.team === winner() && a.fs.win ? a.fs.win : a.pose && hasFile(a, a.pose) ? a.pose : a.fs.idle);
    }
    /* free — іти крізь своїх (стрій найманців, утеча); у ході ніхто не на коліні */
    function walk(a, x, free){
      const lv = a.level;
      a.free = !!free;
      if(!a.fig.walk || !a.fig.speed) return idle(a, 400);
      a.pose = null;
      a.target = Math.max(lv.x0 + 16, Math.min(lv.x1 - 16, x));
      if(mode === "defense") a.target = D.clamp(a, a.target);
      if(Math.abs(a.target - a.x) < 4) return idle(a, 120);
      a.facing = a.target > a.x ? "r" : "l";
      a.task = "walk";
      show(a, a.fig.walk);
    }
    function attack(a, t){
      /* на коліні — постріл з коліна (арбалетник); щитоносець б'є стоячи: kneelAttack у нього немає */
      const st = a.pose === "kneel" && hasFile(a, "kneelAttack") ? "kneelAttack"
               : a.fs.attack[Math.floor(Math.random() * a.fs.attack.length)];
      if(!st) return idle(a, 600);
      a.facing = t.x >= a.x ? "r" : "l";
      a.task = "attack"; a.tgt = t; a.struck = false;
      show(a, st, true);
      const ms = msOf(a, st);
      a.until = T + ms;
      a.hitAt = T + (a.fs.hit || (a.fig.hit && a.fig.hit[st]) || ms * 0.5);
      a.ready = a.until + rand(a.fs.cd);
    }
    function jump(a, link){
      const up = link.to.y < a.y, js = a.fs.jump;
      a.task = "jump";
      a.jump = { x0: a.x, y0: a.y, x1: link.land, y1: link.to.y, t: 0, to: link.to,
                 ms: ARENA.jumpMs + Math.abs(link.to.y - a.y) * 0.5, h: ARENA.jumpH + Math.max(0, a.y - link.to.y) };
      a.facing = link.land >= a.x ? "r" : "l";
      a.level = null; a.row = link.to.row;
      show(a, js ? js[up ? 0 : 1] : null, true) || show(a, a.fig.walk) || show(a, a.fs.idle);
    }
    /* шлях між рівнями: найменше стрибків; перший стрибок — найближчий до фігури */
    /* в обороні найманець не стрибає туди, де приземлиться чи відштовхнеться перед барикадою */
    const linkOk = (a, k)=>!(a && mode === "defense" && a.team === "svoi") || D.linkOk(a, k);
    function hops(from, a){
      const res = L.levels.map(()=>null), q = [from];
      res[from.id] = { d: 0, first: null };
      while(q.length){
        const c = q.shift();
        L.links.forEach(k=>{
          if(k.from !== c || res[k.to.id] || !linkOk(a, k)) return;
          res[k.to.id] = { d: res[c.id].d + 1, first: res[c.id].first || k };
          q.push(k.to);
        });
      }
      return res;
    }
    function meleeTarget(a){
      const res = hops(a.level, a);
      const only = mode === "defense" && a.team === "skelety"              // скелети — спершу барикади, до яких є шлях
        ? D.barriers().filter(b=>b.level && res[b.level.id]) : [];
      let best = null, cost = Infinity;
      actors.forEach(e=>{
        if(!enemyOf(a, e) || !e.level || (only.length && !only.includes(e))) return;
        const r = res[e.level.id];
        if(!r) return;
        const c = r.d * 900 + Math.abs(e.x - a.x);
        if(c < cost){ cost = c; best = { t: e, first: r.first }; }
      });
      if(best && best.first){
        const to = best.first.to;
        best.link = L.links.filter(k=>k.from === a.level && k.to === to && linkOk(a, k))
          .reduce((p, k)=>!p || Math.abs(k.take - a.x) < Math.abs(p.take - a.x) ? k : p, null);
      }
      return best;
    }
    function shotTarget(a){
      const only = mode === "defense" && a.team === "skelety" ? D.barriers() : [];   // лучник — у найближчу барикаду
      let best = null, dist = Infinity;
      actors.forEach(e=>{
        if(!enemyOf(a, e) || (only.length && !only.includes(e))) return;
        const d = Math.hypot(e.x - a.x, e.y - a.y);
        if(d < dist){ dist = d; best = e; }
      });
      return best;
    }
    /* ---------- найманці: щитоносець, пара арбалетників, утеча, висота ---------- */
    const landed = a=>fighting(a) && !!a.level && a.task !== "jump";
    const cellOf = a=>a.level ? a.level.id + ":" + Math.floor((a.x - a.level.x0) / POLE.cell) : null;
    function cellBounds(a){
      const lv = a.level, x0 = lv.x0 + Math.floor((a.x - lv.x0) / POLE.cell) * POLE.cell;
      return [Math.max(lv.x0, x0), Math.min(lv.x1, x0 + POLE.cell)];
    }
    function nearestEnemy(a, pred){
      let best = null, dist = Infinity;
      actors.forEach(e=>{
        if(!enemyOf(a, e) || (pred && !pred(e))) return;
        const d = Math.hypot(e.x - a.x, e.y - a.y);
        if(d < dist){ dist = d; best = e; }
      });
      return best;
    }
    function enemyDir(a){
      const e = nearestEnemy(a);
      return e ? (e.x >= a.x ? 1 : -1) : (a.team === "svoi" ? 1 : -1);
    }
    function nearestTake(a, to, pred){
      return L.links.filter(k=>k.from === a.level && (!to || k.to === to) && (!pred || pred(k)) && linkOk(a, k))
        .reduce((p, k)=>!p || Math.abs(k.take - a.x) < Math.abs(p.take - a.x) ? k : p, null);
    }
    /* дійти до рівня lv і точки x: стрибками, якщо треба; false — уже там або шляху немає */
    function go(a, lv, x, free){
      if(a.level !== lv){
        const r = hops(a.level, a)[lv.id];
        const k = r && r.first && nearestTake(a, r.first.to);
        if(!k) return false;
        if(Math.abs(a.x - k.take) < 6) jump(a, k); else walk(a, k.take, free);
        return true;
      }
      if(Math.abs(a.x - x) <= 6) return false;
      walk(a, x, free);
      return true;
    }
    /* щитоносець на коліні на тій самій клітинці — прикриває себе й арбалетників за собою */
    function coverOf(t){
      if(!t.fs.guard && !t.fs.volley) return null;
      const key = cellOf(t);
      return key && actors.find(g=>g.fs.guard && landed(g) && g.state === "kneel" && cellOf(g) === key) || null;
    }
    /* ворог з ближньою зброєю на тому ж рівні ближче ARENA.flee клітинки, і між нами немає щитоносця */
    function threat(a){
      let best = null, d0 = ARENA.flee * POLE.cell;
      actors.forEach(e=>{
        if(!enemyOf(a, e) || !e.fs.melee || e.level !== a.level || !a.level) return;
        const d = Math.abs(e.x - a.x);
        if(d >= d0) return;
        if(actors.some(g=>(g.fs.guard || g.fig.point) && g.team === a.team && landed(g) && g.level === a.level &&
                          (g.x - a.x) * (e.x - g.x) >= 0 && Math.abs(g.x - a.x) <= d)) return;
        d0 = d; best = e;
      });
      return best;
    }
    function runAway(a, th){
      const lv = a.level, away = a.x >= th.x ? 1 : -1;
      const tx = Math.max(lv.x0 + 16, Math.min(lv.x1 - 16, a.x + away * POLE.cell * 1.5));
      if(Math.abs(tx - a.x) > 24){ a.home = tx; a.homeLevel = lv; walk(a, tx, true); return true; }
      /* край рівня: стрибок, що веде геть від ворога */
      const k = nearestTake(a, null, k=>(k.take - th.x) * away > 0 && (k.land - th.x) * away > 0);
      if(!k) return false;                                          // загнали в кут — стоїть і стріляє
      if(Math.abs(a.x - k.take) < 6) jump(a, k); else walk(a, k.take, true);
      return true;
    }
    /* оператор «Пушкаря»: найвища платформа, до якої є шлях; з двох — свого боку */
    function highUp(a){
      const res = hops(a.level, a), side = a.team === "svoi" ? "l" : "r";
      const reach = L.levels.filter(v=>res[v.id]);
      const top = Math.min(...reach.map(v=>v.row));
      const lv = reach.filter(v=>v.row === top)
        .sort((p, q)=>((p.side === side ? 0 : 9) + res[p.id].d) - ((q.side === side ? 0 : 9) + res[q.id].d))[0];
      if(!lv) return false;
      if(a.level !== lv) return go(a, lv, (lv.x0 + lv.x1) / 2, true);
      if(a.homeLevel !== lv){                                       // місце, найдальше від своїх на платформі
        const mates = actors.filter(o=>o !== a && o.team === a.team && landed(o) && o.level === lv);
        let best = (lv.x0 + lv.x1) / 2, room = -1;
        if(mates.length) for(let x = lv.x0 + 30; x <= lv.x1 - 30; x += 10){
          const r = mates.reduce((m, o)=>Math.min(m, Math.abs(o.x - x)), Infinity);
          if(r > room){ room = r; best = x; }
        }
        a.home = best; a.homeLevel = lv;
      }
      return false;
    }
    /* арбалетники на клітинці: ближчий до ворога сідає попереду, решта стоїть за ним
       і стріляє після нього; щитоносцю лишається місце ще ближче до ворога */
    function formation(a){
      a.front = null;
      if(!landed(a)) return;
      const key = cellOf(a), dir = enemyDir(a), [c0, c1] = cellBounds(a), mid = (c0 + c1) / 2;
      const mates = actors.filter(o=>o.fs.volley && o.team === a.team && landed(o) && cellOf(o) === key)
        .sort((p, q)=>(q.x - p.x) * dir || p.uid - q.uid);
      const guarded = actors.some(g=>g.fs.guard && fighting(g) && g.ward && g.team === a.team && fighting(g.ward) && cellOf(g.ward) === key);
      const clamp = x=>Math.max(c0 + 8, Math.min(c1 - 8, x));
      if(mates.length > 1){
        const i = mates.indexOf(a);
        a.home = clamp(mid - dir * (i ? 40 + (i - 1) * 28 : 4)); a.homeLevel = a.level;
        a.pose = i ? null : "kneel";
        if(i) a.front = mates[0];
      } else {
        a.pose = null;
        if(guarded){ a.home = clamp(mid - dir * 4); a.homeLevel = a.level; }
      }
    }
    /* щитоносці: кожній клітинці з арбалетниками — один, найближчий вільний */
    const gapTo = (g, w)=>Math.abs(g.x - w.x) + (g.level === w.level ? 0 : 2000);
    function assignGuards(){
      const guards = actors.filter(g=>g.fs.guard && fighting(g));
      const keyOf = w=>landed(w) ? cellOf(w) : w;                  // у стрибку — сам арбалетник
      const byKey = new Map();
      guards.forEach(g=>{
        if(g.ward && !fighting(g.ward)){ g.ward = null; g.pose = null; }
        if(!g.ward) return;
        const k = keyOf(g.ward), o = byKey.get(k);
        if(!o) return byKey.set(k, g);
        const far = gapTo(g, g.ward) > gapTo(o, o.ward) ? g : o;
        far.ward = null; far.pose = null;
        byKey.set(k, far === g ? o : g);
      });
      const cells = new Map();
      actors.forEach(o=>{ if(o.fs.volley && fighting(o) && !cells.has(keyOf(o))) cells.set(keyOf(o), o); });
      cells.forEach((w, k)=>{
        if(byKey.has(k)) return;
        let best = null, bd = Infinity;
        guards.forEach(g=>{ if(g.ward || g.team !== w.team) return; const d = gapTo(g, w); if(d < bd){ bd = d; best = g; } });
        if(best){ best.ward = w; byKey.set(k, best); }
      });
    }
    /* щитоносець при арбалетнику: ворог на відстані удару — б'є стоячи; інакше
       йде стати перед арбалетником і сідає на коліно щитом до ворога */
    function guardWard(a){
      const w = a.ward;
      const e = nearestEnemy(a, e=>e.level === a.level && !!a.level && Math.abs(e.x - a.x) <= a.fs.reach);
      if(e && T >= a.ready){ attack(a, e); return true; }
      if(!landed(w)){ idle(a, 200); return true; }
      const dir = enemyDir(w), [c0, c1] = cellBounds(w);
      const gx = Math.max(c0 + 8, Math.min(c1 - 8, (c0 + c1) / 2 + dir * 44));
      if(a.level !== w.level || Math.abs(a.x - gx) > 6){
        if(!go(a, w.level, gx, true)) idle(a, 300);
        return true;
      }
      a.facing = dir > 0 ? "r" : "l";
      a.pose = "kneel";
      idle(a, e ? Math.min(250, a.ready - T) : 250);
      return true;
    }
    function think(a){
      const fs = a.fs;
      a.think = T + ARENA.think;
      if(ended){ a.pose = null; return idle(a, 700); }
      if(fs.flee && a.level){ const th = threat(a); if(th && runAway(a, th)) return; }
      if(fs.high && a.level && highUp(a)) return;
      if(fs.volley) formation(a);
      if(fs.shot){
        if(a.homeLevel !== a.level){ a.home = a.x; a.homeLevel = a.level; }
        if(Math.abs(a.x - a.home) > 6 && a.fig.walk){
          const pose = a.pose;
          walk(a, a.home, !!(fs.volley || fs.high));
          a.pose = pose;                                            // сяде, щойно дійде
          return;
        }
        const t = shotTarget(a);
        /* задній у парі чекає пострілу переднього (не довше 4 с) */
        const f = a.front, wait = !!f && fighting(f) && f.shotN <= a.lastFront && T - f.shotT < 4000;
        if(t && T >= a.ready && !wait){ if(f) a.lastFront = f.shotN; return attack(a, t); }
        if(t) a.facing = t.x >= a.x ? "r" : "l";
        return idle(a, t ? (wait ? 150 : Math.min(300, a.ready - T)) : 400);
      }
      if(fs.guard && a.ward && guardWard(a)) return;
      if(fs.guard) a.pose = null;
      if(!fs.melee) return idle(a, 800);
      const p = meleeTarget(a);
      if(!p) return idle(a, 400);
      if(mode === "defense" && a.merc && !D.inReach(p.t)){         // далі межі — не женеться, вертається на місце
        if(!go(a, a.homeLevel, a.home)) idle(a, 400);
        return;
      }
      if(p.link){
        if(Math.abs(a.x - p.link.take) < 6) return jump(a, p.link);
        return walk(a, p.link.take);
      }
      const d = p.t.x - a.x, reach = p.t.fig.point ? DEF.barReach : fs.reach;
      if(Math.abs(d) <= reach){
        a.facing = d >= 0 ? "r" : "l";
        if(T >= a.ready) return attack(a, p.t);
        return idle(a, Math.min(300, a.ready - T));
      }
      walk(a, p.t.x - Math.sign(d) * (reach - 12));
    }
    function allyAhead(a){
      const lv = a.level, d = a.facing === "r" ? 1 : -1;
      if(a.x < lv.x0 || a.x > lv.x1) return false;               // ще заходить з-за краю
      return actors.some(o=>o !== a && o.team === a.team && fighting(o) && o.level === lv &&
                         (o.x - a.x) * d > 0 && (o.x - a.x) * d < POLE.gap * 0.8);
    }
    function hurt(t, dmg, from){
      if(t.dead) return;
      const fs = t.fs;
      if(fs.block && from && from.fs.melee && t.task !== "attack" && t.task !== "jump" &&
         (from.x >= t.x) === (t.facing === "r") && Math.random() < fs.block){
        t.task = "idle"; t.until = T + 420;
        show(t, fs.blockState, true);
        return;
      }
      if(from){                                                     // прикриття щитом на коліні — лише спереду
        const g = coverOf(t);
        if(g && (from.x >= g.x) === (g.facing === "r")) dmg *= ARENA.cover;
      }
      t.hp -= dmg;
      hpBar(t);
      if(t.hp <= 0) return die(t);
      if(t.task === "jump") return;
      if(t.fs.guard && t.state === "kneel") return;                // на коліні удар іде в щит — не встає
      t.task = "hurt"; t.until = T + fs.hurtMs;
      show(t, fs.hurt, true);
    }
    function die(t){
      if(t.task === "jump"){                                        // падає вже на рівні, куди стрибав
        const j = t.jump;
        Object.assign(t, { level: j.to, x: j.x1, y: j.to.y, row: j.to.row });
      }
      t.dead = true; t.task = "dead"; t.still = false;
      killed[t.team]++;
      if(mode === "defense") D.fell(t);
      t.node.classList.add("-dead");
      t.until = T + msOf(t, t.fs.dead);
      if(!show(t, t.fs.dead, true)) t.until = T;
    }
    function tailOf(a){
      const tl = (a.fig.stateTail && a.fig.stateTail[a.state]) || a.fs.tail || a.fig.tail;
      if(!tl) return [a.facing === "r" ? 30 : -30, -70];
      return a.facing === "r" ? tl.r : (tl.l || [-tl.r[0], tl.r[1]]);
    }
    function fire(a, t){
      const P = ARENA.shots[a.fs.shot];
      if(!P || !P.src) return;
      a.shotN++; a.shotT = T;
      const tl = tailOf(a), sx = a.x + tl[0], sy = a.y + tl[1];
      const tx = t.x, ty = t.y - 62, dist = Math.hypot(tx - sx, ty - sy) || 1;
      const node = el("img", "pole-shot");
      node.alt = ""; node.src = P.src;
      node.style.transform = "translate(-50%, -50%) rotate(" + Math.atan2(ty - sy, tx - sx) + "rad)" + (P.flip ? " scaleX(-1)" : "");
      lShots.appendChild(node);
      shots.push({ node, x: sx, y: sy, vx: (tx - sx) / dist * P.speed, vy: (ty - sy) / dist * P.speed,
                   left: dist + 40, team: a.team, from: a, dmg: a.fs.dmg, blast: a.fs.blast });
    }
    function strike(a){
      const t = a.tgt;
      if(a.fs.shot) return t && fighting(t) ? fire(a, t) : null;
      if(t && fighting(t) && t.level === a.level && Math.abs(t.x - a.x) <= a.fs.reach + 30) hurt(t, a.fs.melee, a);
    }
    function boom(s){
      const B = ARENA.blast, img = el("img", "pole-blast");
      img.alt = ""; img.src = B.src + "?n=" + (++seq);
      Object.assign(img.style, { left: Math.round(s.x - B.at[0]) + "px", top: Math.round(s.y - B.at[1]) + "px" });
      lShots.appendChild(img);
      blasts.push({ node: img, until: T + B.ms });
      actors.forEach(e=>{
        if(e.team !== s.team && fighting(e) && Math.hypot(e.x - s.x, e.y - 50 - s.y) <= s.blast) hurt(e, s.dmg, s.from);
      });
    }
    function shotTick(s, dt){
      s.x += s.vx * dt; s.y += s.vy * dt;
      s.left -= Math.hypot(s.vx, s.vy) * dt;
      const hit = actors.find(e=>e.team !== s.team && fighting(e) && Math.abs(e.x - s.x) < 18 &&
                                 s.y > e.y - 110 && s.y < e.y - 8);
      if(hit){ if(s.blast) boom(s); else hurt(hit, s.dmg, s.from); s.done = true; }
      else if(s.left <= 0 || s.x < -60 || s.x > L.w + 60 || s.y > L.h){ if(s.blast) boom(s); s.done = true; }
      if(s.done){ s.node.remove(); return; }
      s.node.style.left = Math.round(s.x) + "px";
      s.node.style.top = Math.round(s.y) + "px";
    }
    function fightTick(a, dt){
      if(!a.fs) return;
      if(a.task === "dead"){
        if(!a.still && T >= a.until){
          a.still = true;
          if(!show(a, a.fs.still)) a.node.classList.add("-fade");
        }
        return;
      }
      if(a.task === "jump"){
        const j = a.jump;
        j.t += dt;
        const k = Math.min(1, j.t / j.ms);
        a.x = j.x0 + (j.x1 - j.x0) * k;
        a.y = j.y0 + (j.y1 - j.y0) * k - 4 * j.h * k * (1 - k);
        if(k >= 1){ a.level = j.to; a.y = j.to.y; a.row = j.to.row; a.x0 = j.to.x0; a.x1 = j.to.x1; think(a); }
        return;
      }
      if(a.task === "attack" && !a.struck && T >= a.hitAt){ a.struck = true; strike(a); }
      if(a.task === "walk"){
        if(!a.free && allyAhead(a)){
          if(a.fs.shot) a.home = a.x;                              // стрілець — стає, де спинився
          return idle(a, 300);
        }
        const step = a.fig.speed * dt, d = a.target - a.x;
        if(Math.abs(d) <= step){ a.x = a.target; return think(a); }
        a.x += Math.sign(d) * step;
        if(T >= a.think) think(a);
        return;
      }
      if(T >= a.until) think(a);
    }
    function spawn(){
      reserve--;
      const kinds = mode === "defense" ? DEF.kinds(D.wave()) : ARENA.spawnKinds;
      let r = Math.random(), kind = kinds[0][0];
      for(const [k, p] of kinds){ if(r < p){ kind = k; break; } r -= p; }
      const archer = FIGHT[kind] && FIGHT[kind].shot;
      const doors = L.levels.filter(v=>v.x1 >= L.w && (archer ? v.where !== "floor" : v.where === "floor" || v.where === "low"));
      const lv = doors.length ? doors[Math.floor(Math.random() * doors.length)] : L.levels[0];
      const a = fighter("skelety", "skelety", kind, lv, L.w + 70, "l");
      if(!a) return;
      a.home = archer ? lv.x0 + (lv.x1 - lv.x0) * (0.3 + Math.random() * 0.4) : a.x;
      if(mode === "defense") strengthen(a, 1 + DEF.skelStep * (D.wave() - 1));
      hpBar(a); think(a); place(a);
    }
    const aliveOf = team=>actors.filter(a=>a.team === team && fighting(a)).length;
    function winner(){ return !ended ? null : aliveOf("svoi") ? "svoi" : "skelety"; }
    function arenaFrame(dt){
      T += dt;
      if(T >= nextGuards){ nextGuards = T + 300; assignGuards(); }
      if(!ended && reserve > 0 && T >= nextSpawn){
        const def = mode === "defense";
        if(aliveOf("skelety") < (def ? DEF.maxAlive(D.wave()) : ARENA.maxAlive)) spawn();
        nextSpawn = T + rand(def ? DEF.spawn : ARENA.spawn);
      }
      actors.forEach(a=>{ fightTick(a, dt); place(a); });
      shots.forEach(s=>shotTick(s, dt));
      shots = shots.filter(s=>!s.done);
      blasts = blasts.filter(b=>{ if(T < b.until) return true; b.node.remove(); return false; });
      if(mode === "defense") return D.frame();
      if(!ended){
        const svoi = aliveOf("svoi"), skel = aliveOf("skelety");
        if(T > 1000 && (!svoi || (!skel && !reserve))){
          ended = T;
          banner.textContent = svoi ? "Чесний люд вистояв" : skel ? "Скелети взяли поле" : "Полягли всі";
          banner.hidden = false;
          actors.forEach(a=>{ if(fighting(a) && a.task !== "jump") idle(a, 700); });
        }
      } else if(cLoop.checked && T - ended > ARENA.restart) build();
    }
    function arenaInfo(){
      const svoi = actors.filter(a=>a.team === "svoi");
      const centre = L.levels.find(v=>v.where === "center");
      info.textContent = "Арена " + L.cols + " × " + L.rows + " клітинок по " + POLE.cell + " px: підлога, " +
        (centre ? "середня платформа " + ARENA.mid + " клітинки на висоті " + ARENA.midH + ", " : "") +
        "бічних платформ " + L.levels.filter(v=>v.side).length + ", стрибків між рівнями " + L.links.length + ". " +
        TEAMS.svoi + ": " + aliveOf("svoi") + " з " + svoi.length + " на ногах; " + TEAMS.skelety.toLowerCase() + ": " +
        aliveOf("skelety") + " на полі, " + reserve + " у підкріпленні, полягло " + killed.skelety + ".";
    }
    function showLegend(){
      legend.replaceChildren();
      GROUPS.forEach(([g, name])=>{
        const here = actors.filter(a=>a.group === g && !a.fig.point);
        if(!here.length) return;
        const count = {};
        here.forEach(a=>{ count[a.name] = (count[a.name] || 0) + 1; });
        const li = el("li", null, name + ": " + Object.entries(count).map(([n, k])=>k > 1 ? n + " × " + k : n).join(", ") + ".");
        const broken = [...new Set(here.filter(a=>a.broken).map(a=>a.name))];
        if(broken.length) li.appendChild(el("span", "-warn", " Не вантажиться: " + broken.join(", ") +
          (broken.includes("Трістан") ? " (файли Трістана вище кореня сервера — відкрийте хаб з file://)." : ".")));
        legend.appendChild(li);
      });
      if(mode !== "page" && outsiders.length)
        legend.appendChild(el("li", null, "Поза ареною (немає кадрів удару чи падіння) — на «Сторінці гри»: " + outsiders.join(", ") + "."));
      if(build.noRoom && build.noRoom.length)
        legend.appendChild(el("li", "-warn", "Не вистачило уступів: " + build.noRoom.join(", ") + " — візьміть більший екран."));
      if(build.missing && build.missing.length)
        legend.appendChild(el("li", "-warn", "Немає даних: " + build.missing.join(", ") + "."));
      if(mode === "arena") return arenaInfo();
      if(mode === "defense") return D.info();
      info.textContent = "Сітка " + L.cols + " × " + L.rows + " клітинок по " + POLE.cell + " px (" + L.w + " × " + L.h +
        " px гри); панель — " + L.box.w + " × " + L.box.h + " клітинок; уступів " + L.ledges.length +
        ". Хода — виміряний крок файла; Міра — швидкість гри, " + (POLE.miraSpeed * 1000 / POLE.cell).toFixed(1).replace(".", ",") + " клітинки за секунду.";
    }

    /* ---------- оборона: стан, хвилі, найм, вишкіл, питання (опис — над DEF) ---------- */
    function strengthen(a, k, kd){
      kd = kd == null ? k : kd;
      a.maxHp = Math.round(a.maxHp * k); a.hp = Math.round(a.hp * k);
      if(a.fs.melee) a.fs.melee = Math.round(a.fs.melee * kd);
      if(a.fs.dmg) a.fs.dmg = Math.round(a.fs.dmg * kd);
      hpBar(a);
    }
    function buildDefense(V){ D.build(V); }
    const D = (()=>{
      const C = POLE.cell;
      const fresh = ()=>({ coins: DEF.coins, wave: 1, best: 0, streak: 0, asked: 0, right: 0, topic: "",
                           barricades: [{ slot: 0, hp: FIGHT.barykada.hp }],
                           squad: Object.assign({}, DEF.start), lvl: { spysnyk: 1, arbaletnyk: 1, pushkar: 1 } });
      let st = fresh(), persistent = true;
      try { const raw = localStorage.getItem(DEF.key); if(raw) st = Object.assign(fresh(), JSON.parse(raw)); }
      catch(e){ persistent = false; }
      if(!Array.isArray(st.barricades)){                            // збереження з часів «bars: N» — усі цілі
        st.barricades = Array.from({ length: Math.max(1, Math.min(DEF.barMax, st.bars || 1)) }, (_, i)=>({ slot: i, hp: FIGHT.barykada.hp }));
        delete st.bars;
      }
      const save = ()=>{ if(!persistent) return; try { localStorage.setItem(DEF.key, JSON.stringify(st)); } catch(e){ persistent = false; } };
      let sess = { asked: 0, right: 0 };
      if(window.HLGAnalytics && CFG.gameId) HLGAnalytics.startSession(CFG.gameId);
      let barSpan = null, phase = "pause", bars = [], bx = 0, msg = "", topics = null, quiz = null, opened = false;
      const hpK = L=>1 + DEF.hpStep * (L - 1), dmgK = L=>1 + DEF.dmgStep * (L - 1);
      const size = ()=>DEF_UNITS.reduce((n, [id])=>n + (st.squad[id] || 0), 0);
      const unitName = id=>(DEF_UNITS.find(u=>u[0] === id) || [id, id])[1];
      const streakGain = n=>DEF.reward + DEF.streakStep * Math.max(0, n - 1);
      const floor = ()=>levelFor("svoi", "floor");

      /* ліворуч — питання; праворуч над полем — ресурс і рядок найму й вишколу */
      const qBox = dSide.appendChild(el("div", "def-quiz"));
      const res = dBar.appendChild(el("div", "def-res"));
      const shop = dBar.appendChild(el("div", "def-shop"));
      const say = t=>{ msg = t; renderRes(); };
      function btn(text, on, disabled, title){
        const b = el("button", null, text); b.type = "button"; b.disabled = !!disabled;
        if(title) b.title = title;
        b.onclick = on;
        return b;
      }

      function merc(id, lv, x){
        const a = fighter("svoi", "zahin", id, lv, x, "r");
        if(!a){ if(!build.missing.includes(id)) build.missing.push(id); return null; }
        a.merc = true; a.home = x; a.homeLevel = lv;
        strengthen(a, hpK(st.lvl[id] || 1), dmgK(st.lvl[id] || 1));
        stars(a);
        return a;
      }
      /* зірочки вишколу над головою: L − 1 штук, по DEF.starRow у ряд, ряди складаються вгору */
      function stars(a){
        if(a.stars){ a.stars.remove(); a.stars = null; }
        const n = (st.lvl[a.figId] || 1) - 1;
        if(n < 1) return;
        const box = el("div", "pole-stars");
        for(let i = 0; i < n; i += DEF.starRow) box.appendChild(el("div", null, "★".repeat(Math.min(DEF.starRow, n - i))));
        box.style.top = -((a.fig.sole || 110) - 6) - 2 + "px";      // над смугою здоров'я
        box.title = "Вишкіл: рівень " + (n + 1);
        a.node.appendChild(box);
        a.stars = box;
      }
      /* розстановка: барикада на підлозі за клітинку до середньої платформи (стрибок з неї
         приземляє скелета ПЕРЕД квадратом); арбалетники — по двоє на клітинку лівих
         платформ знизу вгору (щитоносців до них роздає assignGuards), решта — на підлозі за барикадою */
      function buildD(V){
        T = 0; ended = 0; nextGuards = 0; killed = { svoi: 0, skelety: 0 }; outsiders = [];
        phase = "pause"; reserve = 0; nextSpawn = 0;
        ARENA.shots.arrow.src = V.projectiles && V.projectiles.arrow && V.projectiles.arrow.l
          ? GAME_ROOT + V.basePath + V.projectiles.arrow.l : null;
        const fl = floor(), centre = L.levels.find(v=>v.where === "center");
        bx = centre ? Math.max(C * 1.5, centre.x0 - C) : (Math.floor(L.cols * 0.3) + 0.5) * C;
        bars = [];
        st.barricades.forEach(addBar);                              // лише ті, що вціліли, і з тим здоров'ям
        const behind = bx - DEF.barW / 2 - 24;                         // найдальше місце за барикадою
        const spots = [];
        L.levels.filter(v=>v.side === "l").sort((p, q)=>q.row - p.row).forEach(lv=>{
          for(let k = 0; k < Math.floor((lv.x1 - lv.x0) / C); k++) spots.push([lv, lv.x1 - (k + 0.5) * C]);
        });
        for(let i = 0; i < (st.squad.arbaletnyk || 0); i++){
          const s = spots[Math.floor(i / 2)];
          if(s) merc("arbaletnyk", s[0], s[1] + (i % 2 ? 15 : -15));
          else merc("arbaletnyk", fl, Math.min(behind, C * (0.5 + 0.25 * (i - 2 * spots.length))));
        }
        const n = st.squad.spysnyk || 0, x0 = Math.min(C * 0.9, behind), step = n > 1 ? Math.min(C * 0.42, (behind - x0) / (n - 1)) : 0;
        for(let i = 0; i < n; i++) merc("spysnyk", fl, behind - i * step);
        const top = topLeft();
        for(let i = 0; i < (st.squad.pushkar || 0); i++)
          merc("pushkar", top || fl, top ? top.x0 + C * (0.3 + 0.25 * i) : C * (0.35 + 0.2 * i));
        actors.forEach(a=>{ idle(a, Math.random() * 600); place(a); hpBar(a); });
        render();
        if(!opened){ opened = true; loadFacts().then(nextQuestion); }
      }
      /* барикада на місці slot — на slot клітинок ближче до скелетів від першого місця */
      /* найвища ліва платформа — місце оператора «Пушкаря» (правило найманців: найвища точка свого боку) */
      const topLeft = ()=>L.levels.filter(v=>v.side === "l").sort((p, q)=>p.row - q.row)[0] || null;
      /* стрибок найманця: точка відштовху й приземлення на підлозі — по його бік барикад */
      function linkOk(a, k){
        const fl = floor(), probe = { x: a.x, level: fl };
        return (k.from !== fl || clamp(probe, k.take) === k.take) && (k.to !== fl || clamp(probe, k.land) === k.land);
      }
      function addBar(e){
        const b = fighter("svoi", "zahin", "barykada", floor(), Math.min(L.w - C, bx + e.slot * C), "r");
        b.node.classList.add("-point");
        b.slot = e.slot;
        b.hp = Math.max(1, Math.min(b.maxHp, e.hp));
        hpBar(b);
        bars.push(b);
        return b;
      }
      const barsNow = ()=>bars.filter(fighting).map(b=>({ slot: b.slot, hp: Math.max(1, Math.round(b.hp)) }));
      function startWave(){
        if(phase !== "pause" || ended) return;
        phase = "fight"; reserve = DEF.waveSize(st.wave); nextSpawn = T + 600;
        msg = ""; render();
      }
      function end(won){
        ended = T;
        if(won){
          const g = DEF.payWave ? DEF.waveReward(st.wave) : 0;     // оплату за хвилю поки вимкнено
          st.coins += g; st.best = Math.max(st.best, st.wave);
          st.barricades = barsNow();                                // пошкоджені так і лишаються
          msg = "Хвилю " + st.wave + " відбито" + (g ? ": +" + g + " монет." : ".");
          banner.textContent = "Хвилю " + st.wave + " відбито" + (g ? " · +" + g : "");
          st.wave++;
        } else {                                                    // полягли всі найманці — гра сама починається заново
          const lost = st.wave, topic = st.topic, best = Math.max(st.best, lost - 1);
          if(window.HLGAnalytics && CFG.gameId){                    // гра скінчилась: сесія — відповіді від минулого старту
            HLGAnalytics.endSession({ score: sess.right, total: sess.asked, won: lost > 1 });
            HLGAnalytics.startSession(CFG.gameId);
          }
          sess = { asked: 0, right: 0 };
          st = fresh(); st.topic = topic; st.best = best;
          msg = "Загін полягло на хвилі " + lost + " — гра почалася заново: хвиля 1, стартовий загін, " + DEF.coins + " монет.";
          banner.textContent = "Загін полягло — усе заново";
        }
        banner.hidden = false;
        save(); render();
        actors.forEach(a=>{ if(fighting(a) && a.task !== "jump") idle(a, 700); });
      }
      function frame(){
        if(phase !== "fight") return;
        if(!ended){
          if(!actors.some(a=>a.merc && fighting(a))) end(false);   // жодного найманця на ногах
          else if(!reserve && !aliveOf("skelety")) end(true);
        } else if(T - ended > DEF.after) build();                   // перерва: загін на місця, живі одужують
      }
      function fell(t){
        if(t.fig.point){                                            // барикада знищена назавжди
          st.barricades = st.barricades.filter(e=>e.slot !== t.slot);
          save(); render();
          return;
        }
        if(!t.merc) return;
        st.squad[t.figId] = Math.max(0, (st.squad[t.figId] || 0) - 1);
        save(); render();
      }
      const inReach = t=>t.x <= bx + DEF.hold * C;
      const barriers = ()=>bars.filter(fighting);
      /* по підлозі крізь барикаду не ходить ніхто: кожен лишається зі свого боку кожної */
      function clamp(a, x){
        const g = DEF.barW / 2 + 16;
        barriers().forEach(b=>{
          if(a === b || a.level !== b.level) return;
          x = a.x <= b.x ? Math.min(x, b.x - g) : Math.max(x, b.x + g);
        });
        return x;
      }

      /* ---------- розвиток загону ---------- */
      function hire(id){
        const price = DEF.hire[id];
        if(size() >= DEF.cap) return say("Загін повний: " + DEF.cap + " найманців.");
        if(st.coins < price) return say("Бракує монет: найм коштує " + price + ".");
        st.coins -= price; st.squad[id] = (st.squad[id] || 0) + 1; save();
        msg = "Найнято: " + unitName(id).toLowerCase() + " (−" + price + ").";
        if(phase === "fight" && !ended){                            // посеред бою — стає в тилу, біля лівого краю
          const top = id === "pushkar" && topLeft();
          const a = top ? merc(id, top, top.x0 + C * 0.3) : merc(id, floor(), C * 0.5);
          if(a){ idle(a, 0); place(a); }
          render();
        } else if(!ended) build(); else render();
      }
      function train(id){
        const L0 = st.lvl[id] || 1, price = DEF.train * L0;
        if(st.coins < price) return say("Бракує монет: вишкіл коштує " + price + ".");
        st.coins -= price; st.lvl[id] = L0 + 1; save();
        actors.forEach(a=>{ if(a.merc && a.figId === id && fighting(a)){ strengthen(a, hpK(L0 + 1) / hpK(L0), dmgK(L0 + 1) / dmgK(L0)); stars(a); } });
        say(unitName(id) + ": рівень " + (L0 + 1) + " (−" + price + ").");
        renderShop();
      }
      /* нова барикада — на перше вільне місце від загону (знищена звільнила своє) */
      function addBarricade(){
        if(phase === "fight" && !ended) st.barricades = barsNow();  // посеред бою — з поточним здоров'ям
        const n = st.barricades.length, price = DEF.barPrice(n);
        if(n >= DEF.barMax) return say("Барикад уже " + DEF.barMax + " — більше не поставити.");
        if(st.coins < price) return say("Бракує монет: барикада коштує " + price + ".");
        let slot = 0;
        while(st.barricades.some(e=>e.slot === slot)) slot++;
        const e = { slot, hp: FIGHT.barykada.hp };
        st.coins -= price; st.barricades.push(e); st.barricades.sort((p, q)=>p.slot - q.slot); save();
        msg = "Барикада на місці " + (slot + 1) + " (−" + price + ").";
        if(phase === "fight" && !ended){ const b = addBar(e); idle(b, 0); place(b); render(); }
        else if(!ended) build(); else render();
      }

      /* ---------- питання: факти платформи, одне на екрані, відповідь і факт одразу ---------- */
      function loadFacts(){
        return loadScripts({ id: "facts", scripts: DEF_FACTS }).then(()=>{
          if(!window.FACTS_INDEX || !window.FactsAdapter){ topics = []; return; }
          const list = window.FACTS_INDEX.filter(t=>t.renderable >= 4);
          return loadScripts({ id: "facts-topics", scripts: list.map(t=>"../data/facts/" + t.slug + ".js") }).then(()=>{
            topics = list.filter(t=>window.FACTS && window.FACTS[t.slug]);
          });
        });
      }
      function nextQuestion(){
        quiz = null;
        if(topics && topics.length){
          const pool = topics.filter(t=>!st.topic || t.slug === st.topic);
          for(let k = 0; k < 20 && pool.length; k++){
            const t = pick(pool), q = (window.FactsAdapter.toQuiz(t.slug, { count: 1, seed: Math.floor(Math.random() * 1e9) }) || {}).questions;
            if(q && q[0] && q[0].type === "choice"){ quiz = { topic: t, q: q[0], answered: false }; break; }
          }
        }
        renderQuiz();
      }
      function renderQuiz(){
        qBox.replaceChildren(el("h3", null, "Питання — монети загону"));
        if(!topics){ qBox.appendChild(el("p", "def-fact", "Вантажу факти платформи…")); return; }
        if(!topics.length){ qBox.appendChild(el("p", "def-fact", "Немає фактів: поле шукає ../data/facts/ і ../shared/js/facts-adapter.js.")); return; }
        const sel = el("select");
        sel.appendChild(new Option("Усі теми", ""));
        topics.forEach(t=>sel.appendChild(new Option(t.slug.slice(0, 2) + ". " + t.title, t.slug)));
        sel.value = st.topic || "";
        sel.onchange = ()=>{ st.topic = sel.value; save(); nextQuestion(); };
        qBox.appendChild(sel);
        if(!quiz){ qBox.appendChild(el("p", "def-fact", "У цій темі немає питань із варіантами — виберіть іншу.")); return; }
        qBox.appendChild(el("p", "def-fact", quiz.topic.title));
        qBox.appendChild(el("p", "def-q", quiz.q.text));
        if(quiz.q.quote) qBox.appendChild(el("blockquote", "def-fact", quiz.q.quote));
        const opts = qBox.appendChild(el("div", "def-opts"));
        quiz.q.options.forEach(o=>{
          const b = btn(o, ()=>answer(o, b, opts));
          opts.appendChild(b);
        });
        fitQuiz();
      }
      function answer(choice, b, opts){
        if(quiz.answered) return;
        quiz.answered = true;
        const ok = choice === quiz.q.correct;
        [...opts.children].forEach(x=>{ x.disabled = true; if(x.textContent === quiz.q.correct) x.classList.add("-right"); });
        let gain = 0;
        st.asked++;
        if(ok){ st.streak++; st.right++; gain = streakGain(st.streak); st.coins += gain; }
        else { b.classList.add("-wrong"); st.streak = 0; }
        save();
        sess.asked++; if(ok) sess.right++;
        if(window.HLGAnalytics && CFG.gameId){
          const T0 = (window.FACTS || {})[quiz.topic.slug], f = T0 && T0.facts.find(x=>x.id === quiz.q.factId);
          HLGAnalytics.answer((f && f.requires && f.requires[0]) || quiz.topic.slug + ":" + quiz.q.factId, ok);
        }
        qBox.appendChild(el("p", "def-verdict " + (ok ? "-ok" : "-bad"), ok ? "Правильно! +" + gain + " монет" : "Ні. Правильно: " + quiz.q.correct));
        if(quiz.q.explain) qBox.appendChild(el("p", "def-fact", quiz.q.explain));
        const next = btn("Наступне питання", nextQuestion);
        next.className = "-next";
        qBox.appendChild(next);
        next.focus();
        render();
        fitQuiz();
      }

      /* ---------- панель ---------- */
      /* питання вдвічі більші (CSS, em від .def-quiz), але мусять уміститися у висоту
         вікна разом із полем: не влазить — шрифт меншає кроками до половини */
      function fitQuiz(){
        if(mode !== "defense") return;
        if(oneColumn()){ dSide.style.maxHeight = ""; qBox.style.fontSize = ""; return; }   // питання під полем, гортаються
        const top = CFG.only ? dSide.getBoundingClientRect().top + scrollY : 8;
        const avail = Math.max(200, innerHeight - top - 8);
        dSide.style.maxHeight = avail + "px";
        let k = 1;
        qBox.style.fontSize = "";
        while(dSide.scrollHeight > avail + 1 && k > 0.5){ k -= 0.05; qBox.style.fontSize = k.toFixed(2) + "rem"; }
      }
      addEventListener("resize", ()=>{ if(alive) fitQuiz(); });
      function renderRes(){
        res.replaceChildren();
        const item = (label, value)=>{ const s = el("span", null, label + ": "); s.appendChild(el("b", null, String(value))); res.appendChild(s); };
        item("Монети", st.coins);
        item("Серія", st.streak ? st.streak + " (наступна +" + streakGain(st.streak + 1) + ")" : "0");
        item("Хвиля", st.wave + " — скелетів " + DEF.waveSize(st.wave));
        item("Загін", size() + " / " + DEF.cap);
        item("Барикади", "");
        barSpan = res.lastChild.lastChild;
        if(st.best) item("Найдальша відбита", st.best);
        const wb = res.appendChild(btn(phase === "fight" && !ended ? "Хвиля йде…" : "Почати хвилю " + st.wave, startWave,
                            phase !== "pause" || !!ended || !L || !L.arena));
        wb.classList.add("def-wave");
        if(!persistent) res.appendChild(el("span", "-note", "Сховище недоступне — стан живе лише до перезавантаження."));
        res.appendChild(el("span", "-note def-msg", msg));
      }
      function renderShop(){
        shop.replaceChildren();
        const full = size() >= DEF.cap;
        DEF_UNITS.forEach(([id, name])=>{
          const u = shop.appendChild(el("div", "def-unit")), L0 = st.lvl[id] || 1;
          u.appendChild(el("span", null, name + " × " + (st.squad[id] || 0) + ", рів. " + L0));
          u.appendChild(btn("Найняти — " + DEF.hire[id], ()=>hire(id), full || st.coins < DEF.hire[id],
                            full ? "Загін повний: " + DEF.cap : "Новий найманець рівня " + L0)).classList.add("def-hire", "-" + id);
          u.appendChild(btn("Вишкіл → " + (L0 + 1) + " — " + DEF.train * L0, ()=>train(id), st.coins < DEF.train * L0,
                            "Усім цього роду: здоров'я × " + hpK(L0 + 1).toFixed(2) + ", шкода × " + dmgK(L0 + 1).toFixed(2)));
        });
        const n = st.barricades.length, fp = DEF.barPrice(n), u = shop.appendChild(el("div", "def-unit"));
        u.appendChild(el("span", null, "Барикади × " + n + " з " + DEF.barMax));
        u.appendChild(btn(n >= DEF.barMax ? "Барикада — усі 4" : "Барикада — " + fp, addBarricade, n >= DEF.barMax || st.coins < fp,
                          "Ще один квадрат на " + FIGHT.barykada.hp + " здоров'я на перше вільне місце; знищені й пошкоджені не відновлюються"));
      }
      function render(){ renderRes(); renderShop(); }
      function infoText(){
        if(!L) return;
        const up = barriers(), hp = !bars.length ? "немає" : up.length + " з " + bars.length + " стоять" +
          (up.length ? " (" + up.map(b=>Math.round(b.hp)).join(" / ") + ")" : "");
        if(barSpan) barSpan.textContent = hp;
        info.textContent = "Оборона: поле " + L.cols + " × " + L.rows + " клітинок (" + L.cut + " порожні рядки згори зрізано); справа лишилася нижня половина бічних платформ. " +
          "Барикади — " + hp + ". " +
          (ended ? "Хвилю скінчено — загін стає на місця. "
                 : phase === "fight" ? "Хвиля " + st.wave + ": скелетів на полі " + aliveOf("skelety") + ", у підкріпленні " + reserve + ". "
                 : "Перерва перед хвилею " + st.wave + ". ") +
          "Найманців на ногах " + actors.filter(a=>a.merc && fighting(a)).length + "; полягло скелетів " + killed.skelety +
          ". Поки стоїть хоч одна барикада, скелети б'ють лише найближчу; списники не женуться далі " + DEF.hold + " клітинок за першу.";
      }
      window.OBORONA = {                                            // стенд у консолі
        get state(){ return st; },
        coins(n){ st.coins += n; save(); render(); },
        wave(n){ st.wave = Math.max(1, n | 0); save(); build(); },
        win(){ reserve = 0; actors.forEach(a=>{ if(a.team === "skelety" && fighting(a)) die(a); }); },
        actors(){ return actors.filter(fighting).map(a=>({ id: a.figId, x: Math.round(a.x), lv: a.level && a.level.where,
                                                       task: a.task, state: a.state, hp: Math.round(a.hp) })); },
      };
      return { build: buildD, fitQuiz, frame, fell, inReach, barriers, clamp, linkOk, info: infoText, wave: ()=>st.wave };
    })();

    /* ---------- цикл ---------- */
    let last = performance.now();
    function loop(now){
      if(!alive) return;
      const dt = Math.min(50, now - last); last = now;
      if(!paused){
        if(mode !== "page") arenaFrame(dt);
        else actors.forEach(a=>{ tick(a, now, dt); if(visible(a)) place(a); });
      }
      if(now - lastFit > 300){ lastFit = now; fit(); if(mode === "arena") arenaInfo(); else if(mode === "defense") D.info(); }
      raf = requestAnimationFrame(loop);
    }

    vSel.onchange = scr.onchange = again.onclick = ()=>build();
    groupBoxes.forEach(([, b])=>{ b.onchange = ()=>{
      if(mode === "defense") return;                              // в обороні склад — загін гравця
      if(mode === "arena") return build();                        // на арені група — склад бою
      actors.forEach(a=>{ a.on = groupOn(a.group); }); refreshVisibility();
    }; });
    function flags(){
      lPanel.hidden = !cPanel.checked || mode !== "page";
      cPanel.disabled = mode !== "page";
      stage.classList.toggle("-def", mode === "defense");
      groupBoxes.forEach(([, b])=>{ b.disabled = mode === "defense"; });
      loopLabel.hidden = mode !== "arena";
      pole.classList.toggle("-grid", cGrid.checked);
      pole.classList.toggle("-names", cNames.checked);
    }
    cPanel.onchange = cGrid.onchange = cNames.onchange = flags;
    cFit.onchange = ()=>fit(true);
    pause.onclick = ()=>{
      const now = performance.now();
      if(paused){ const d = now - paused; if(mode === "page") actors.forEach(a=>{ a.until += d; }); paused = 0; }
      else paused = now;
      pause.textContent = paused ? "Далі" : "Пауза";
    };
    flags();
    info.textContent = "Вантажу дані поля…";
    loadScripts({ id: "pole", scripts: poleScripts() }).then(()=>{
      if(!alive) return;
      if(!window.VIRASKA_DATA) info.textContent = "Не завантажено ../data/narrative/viraska.js — поле без лісу й без Міри.";
      build();
      raf = requestAnimationFrame(loop);
    });
  }

  function mount(cfg){
    CFG = Object.assign({ list: [], stagesOf: p=>p.stages || [p], live: [], foldable: ()=>{} }, cfg);
    if(cfg.art) ART = cfg.art;
    if(cfg.scene) SCENE = cfg.scene;
    if(cfg.stateKey) DEF.key = cfg.stateKey;                        // гра й хаб на одному сервері не ділять стан
    ARENA.shots.bolt.src = ART + "zahin/bolt_r.png";
    ARENA.shots.dzhmelyk.src = ART + "zahin/dzhmelyk_r.png";
    ARENA.blast.src = ART + "zahin/dzhmelyk-vybukh_r.png";
    field();
  }
  window.PoleField = { mount };
})();
