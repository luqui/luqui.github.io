// Loudness of the song, two samples per second, 0 (silent) to 9 (loudest).
const LOUDNESS = '66754444454455554443232000056666665666545677765555302776651576776376677656566506788876767776786655476544400367566436666534677776455442100047677776656555545566554434420004666530666650077687656545300676666466665565776555576405797787676876375556556655420006656554545665467677645344310005877898775444544556644432442000167567647677406777877763540067667657755643778987675676208889997769988776888977855300005667650057567620077687666664443200079899786766544300377666443443435332000000';

const LINES = [
  { text: 'Listen…', ms: 9000 },
  { text: 'That’s the Threshold Singers.', ms: 7000 },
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

document.addEventListener('click', () => {
  if (body.dataset.stage === 'open') advance();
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
    ctx.globalAlpha = Math.min(1, light.age * 2, (light.life - light.age) / 2.5);
    ctx.drawImage(glow, light.x - light.size / 2, light.y - light.size / 2, light.size, light.size);
  }
  requestAnimationFrame(frame);
}
if (!calm) requestAnimationFrame(frame);
