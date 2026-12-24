// Loudness of the song, two samples per second, 0 (silent) to 9 (loudest).
const LOUDNESS = '66754444454455554443232000056666665666545677765555302776651576776376677656566506788876767776786655476544400367566436666534677776455442100047677776656555545566554434420004666530666650077687656545300676666466665565776555576405797787676876375556556655420006656554545665467677645344310005877898775444544556644432442000167567647677406777877763540067667657755643778987675676208889997769988776888977855300005667650057567620077687666664443200079899786766544300377666443443435332000000';

const LINES = [
  { text: '', ms: 17000 },
  { text: 'Voices like these deserve to be recorded beautifully.', ms: 8000 },
  { text: 'So…', ms: 2500 },
];
const FADE_MS = 800;

const $ = id => document.getElementById(id);
const audio = $('audio');
const gift = $('gift');
const line = $('line');
const body = document.body;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

let step = 0;
let fadeTimer, stepTimer;

function narrate() {
  if (step === LINES.length) return reveal();
  const { text, ms } = LINES[step];
  line.classList.add('hidden');
  fadeTimer = setTimeout(() => {
    line.textContent = text;
    line.classList.remove('hidden');
  }, FADE_MS);
  stepTimer = setTimeout(advance, FADE_MS + ms);
}

function advance() {
  clearTimeout(fadeTimer);
  clearTimeout(stepTimer);
  step++;
  narrate();
}

function untie() {
  body.dataset.stage = 'untied';
  gift.setAttribute('aria-label', 'Lift the lid');
  $('hint').textContent = 'Now lift the lid.';
}

function open() {
  body.dataset.stage = 'open';
  audio.currentTime = 0;
  audio.play().catch(syncSongButton);
  planComets();
  narrate();
}

function reveal() {
  body.dataset.stage = 'revealed';
  line.classList.add('hidden');
  $('card').focus({ preventScroll: true });
}

gift.addEventListener('click', event => {
  const act = { wrapped: untie, untied: open }[body.dataset.stage];
  if (!act) return;
  event.stopPropagation();
  act();
});

document.addEventListener('click', event => {
  if (body.dataset.stage === 'open' && event.detail < 2) advance();
});

function syncSongButton() {
  $('song').textContent = audio.paused ? 'Play the song' : 'Pause the song';
}
for (const event of ['play', 'pause', 'ended']) audio.addEventListener(event, syncSongButton);
$('song').addEventListener('click', () => audio.paused ? audio.play() : audio.pause());
$('rewrap').addEventListener('click', () => location.reload());

// Snow falls until the box opens. Then lights rise from it whenever the choir sings.
const canvas = $('air');
const ctx = canvas.getContext('2d');
let width, height;

function resize() {
  width = innerWidth;
  height = innerHeight;
  canvas.width = width * devicePixelRatio;
  canvas.height = height * devicePixelRatio;
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
}
addEventListener('resize', resize);
resize();

const glow = document.createElement('canvas');
glow.width = glow.height = 64;
{
  const g = glow.getContext('2d');
  const fill = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  fill.addColorStop(0, 'rgba(255,250,225,1)');
  fill.addColorStop(.2, 'rgba(255,224,150,.85)');
  fill.addColorStop(1, 'rgba(255,200,110,0)');
  g.fillStyle = fill;
  g.fillRect(0, 0, 64, 64);
}

// Every pine starts dark. Comets from the box light them, then scatter stars.
const pineLights = [...document.querySelectorAll('.woods use')].map(pine => {
  const lights = pine.cloneNode();
  lights.setAttribute('href', '#lights');
  lights.classList.add('lights');
  pine.after(lights);
  return lights;
});
const STAR_COUNT = 9;
const COMET_FLIGHT = 1.5;
let launches = [];
let comets = [];
let sparks = [];
let stars = [];
let untilLaunch = 1.2;
let cometGap;

const shuffled = items => items
  .map(item => [Math.random(), item])
  .sort((a, b) => a[0] - b[0])
  .map(([, item]) => item);

function planComets() {
  const onScreen = lights => {
    const { left, right } = lights.getBoundingClientRect();
    return left > 0 && right < innerWidth;
  };
  const visible = calm ? [] : pineLights.filter(onScreen);
  for (const lights of pineLights) if (!visible.includes(lights)) lights.classList.add('lit');

  const toPines = visible.map(lights => () => {
    const pine = lights.getBoundingClientRect();
    return { x: pine.left + pine.width / 2, y: pine.top, land: () => lights.classList.add('lit') };
  });
  const toSky = Array.from({ length: STAR_COUNT }, (_, i) => () => {
    const x = width * (i + .2 + Math.random() * .6) / STAR_COUNT;
    const y = height * (.12 + Math.random() * .28);
    return { x, y, land: () => stars.push({ x, y, age: 0 }) };
  });
  launches = shuffled([...toPines, ...toSky]);
  cometGap = (LINES[0].ms / 1000 - 3) / launches.length;
}

function launchComet() {
  const box = gift.getBoundingClientRect();
  const from = { x: box.left + box.width / 2, y: box.top + box.height * .4 };
  const to = launches.pop()();
  const bend = { x: (from.x + to.x) / 2 + (from.x - to.x) * .35, y: Math.min(from.y, to.y) - height * .18 };
  comets.push({ from, bend, to, age: 0 });
}

function sprite(x, y, size, alpha) {
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.drawImage(glow, x - size / 2, y - size / 2, size, size);
}

function spark(x, y, speed, life) {
  const angle = Math.random() * Math.PI * 2;
  const v = speed * (.4 + Math.random() * .6);
  sparks.push({ x, y, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v, age: 0, life });
}

function drawComets(dt) {
  untilLaunch -= dt;
  if (launches.length && untilLaunch <= 0) {
    launchComet();
    untilLaunch = cometGap;
  }
  for (const comet of comets) {
    comet.age += dt;
    const t = Math.min(1, comet.age / COMET_FLIGHT);
    const along = axis =>
      (1 - t) ** 2 * comet.from[axis] + 2 * t * (1 - t) * comet.bend[axis] + t * t * comet.to[axis];
    const x = along('x'), y = along('y');
    sprite(x, y, 34, 1);
    spark(x, y, 14, .9);
    if (t === 1) {
      comet.to.land();
      for (let i = 0; i < 26; i++) spark(x, y, 95, 1.3);
    }
  }
  comets = comets.filter(comet => comet.age < COMET_FLIGHT);

  for (const s of sparks) {
    s.age += dt;
    s.vy += 30 * dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    sprite(s.x, s.y, 9, 1 - s.age / s.life);
  }
  sparks = sparks.filter(s => s.age < s.life);

  for (const star of stars) {
    star.age += dt;
    const alpha = Math.min(1, star.age * 2) * (.75 + .25 * Math.sin(star.age * 3 + star.x));
    const ray = 11 + 3 * Math.sin(star.age * 2 + star.y);
    sprite(star.x, star.y, 22, alpha);
    ctx.fillStyle = '#fff3cf';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 ? ray * .16 : ray;
      ctx.lineTo(star.x + Math.sin(i * Math.PI / 4) * r, star.y - Math.cos(i * Math.PI / 4) * r);
    }
    ctx.fill();
  }
}

const snow = Array.from({ length: 110 }, () => ({
  x: Math.random(), y: Math.random(), r: .8 + Math.random() * 2, phase: Math.random() * 7,
}));
let lights = [];
let snowfall = 1;
let last = performance.now();

function emitLights(dt) {
  if (audio.paused) return;
  const loudness = Number(LOUDNESS[Math.floor(audio.currentTime * 2)] ?? 0);
  if (Math.random() > loudness * 2.2 * dt) return;
  const box = gift.getBoundingClientRect();
  lights.push({
    x: box.left + box.width * (.25 + Math.random() * .5),
    y: box.top + box.height * .4,
    vx: (Math.random() - .5) * 34,
    vy: -(35 + Math.random() * 45),
    size: 10 + Math.random() * 6 + loudness * 1.6,
    age: 0,
    life: 7 + Math.random() * 5,
  });
}

function frame(now) {
  const dt = Math.min((now - last) / 1000, .1);
  last = now;
  ctx.clearRect(0, 0, width, height);

  const opened = ['open', 'revealed'].includes(body.dataset.stage);
  if (opened) snowfall = Math.max(0, snowfall - dt / 8);
  ctx.fillStyle = '#fff';
  ctx.globalAlpha = .75 * snowfall;
  for (const flake of snow) {
    flake.y = (flake.y + flake.r * 14 * dt / height) % 1;
    const x = flake.x * width + Math.sin(now / 1800 + flake.phase) * 14;
    ctx.beginPath();
    ctx.arc(x, flake.y * height, flake.r, 0, 7);
    ctx.fill();
  }

  emitLights(dt);
  lights = lights.filter(light => light.age < light.life);
  for (const light of lights) {
    light.age += dt;
    light.x += (light.vx + Math.sin(light.age * 1.5 + light.life) * 12) * dt;
    light.y += light.vy * dt;
    sprite(light.x, light.y, light.size, Math.min(light.age * 2, (light.life - light.age) / 2.5));
  }
  if (opened) drawComets(dt);
  requestAnimationFrame(frame);
}
if (!calm) requestAnimationFrame(frame);
