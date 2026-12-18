'use strict';

const $ = id => document.getElementById(id);
const cards = Array.from(document.querySelectorAll('[data-id]'));
const tracker = new SpeedTracker();
let engine = new Engine('v8');
let sound = null;
let driving = false;
let muted = false;
let pointer = null;
let keyboard = false;
let demoTime = null;
let watchId = null;
let watchVersion = 0;
let lastFrame = 0;
let frameId = 0;

function drawScale() {
  const { scale, limit } = engines[engine.id];
  const ticks = [];
  const angle = n => -136 + 272 * n / scale;
  for (let i = 0; i <= scale * 10; i++) {
    const n = i / 10;
    const deg = angle(n);
    const red = n * 1000 >= limit;
    const major = i % 10 === 0;
    const half = i % 5 === 0;
    const color = red ? '#ff463c' : major ? '#ebedf1' : '#888b94';
    ticks.push(`<g transform="rotate(${deg} 250 250)">
      <path d="M250 26v${major ? 24 : half ? 17 : 10}" stroke="${color}" stroke-width="${major ? 3.8 : 1.7}"/>
      <path d="M250 16v5" stroke="${red ? '#ff382d' : '#51535a'}" stroke-width="${scale === 8 ? 10 : 8}"/>
    </g>`);
    if (major) {
      const rad = deg * Math.PI / 180;
      ticks.push(`<text x="${250 + Math.sin(rad) * 179}" y="${259 - Math.cos(rad) * 179}"
        text-anchor="middle" fill="${color}" font-family="Arial" font-weight="bold" font-size="26">${n}</text>`);
    }
  }
  ticks.push('<text x="250" y="452" text-anchor="middle" fill="#989ba4" font-size="13" font-family="Arial" letter-spacing="2">×1000 RPM</text>');
  $('scale').innerHTML = ticks.join('');
}

function drawWaves() {
  cards.forEach((card, index) => {
    const lines = [];
    for (let i = 0; i < 25; i++) {
      const pulse = Math.abs(Math.sin(i * [0.49, 1.28, 0.79][index] + 0.3));
      const amp = 1 + (4 + 18 * pulse ** 2) * Math.sin(Math.PI * i / 24) ** 0.8;
      lines.push(`M${2 + i * 4} ${25 - amp}v${2 * amp}`);
    }
    card.querySelector('.wave').innerHTML = `<path d="${lines.join('')}"/>`;
  });
}

function text(node, value) {
  if (node.textContent !== value) node.textContent = value;
}

function render() {
  const { scale, limit } = engines[engine.id];
  const deg = -136 + Math.min(engine.rpm / (scale * 1000), 1) * 272;
  $('needle').setAttribute('transform', `rotate(${deg} 250 250)`);
  text($('rpm'), String(Math.round(engine.rpm)));
  text($('gear'), engine.gear ? String(engine.gear) : 'N');
  let state = '已熄火';
  if (sound) {
    if (engine.time < 0.65) state = '启动中';
    else if (demoTime !== null) state = '加速试听';
    else if (driving && engine.gear) state = '跟速中';
    else if (engine.rpm > limit - 110) state = '断油保护';
    else if (pointer !== null || keyboard) state = '加速中';
    else state = '怠速';
  }
  text($('status').querySelector('span'), state);
}

function updateControls() {
  const on = Boolean(sound);
  const demo = demoTime !== null;
  document.body.classList.toggle('running', on);
  $('ignition').setAttribute('aria-pressed', on);
  $('ignition').querySelector('b').textContent = on ? '熄火' : '点火';
  $('ignition').querySelector('span').textContent = on ? 'ENGINE STOP' : 'ENGINE START';
  $('demo').setAttribute('aria-pressed', demo);
  $('demo').querySelector('use').setAttribute('href', demo ? '#stop' : '#play');
  $('demo').querySelector('span').textContent = demo ? '停止试听' : '加速试听';
  $('throttle').setAttribute('aria-pressed', pointer !== null || keyboard);
  $('parkMode').setAttribute('aria-pressed', !driving);
  $('driveMode').setAttribute('aria-pressed', driving);
  $('demo').hidden = $('throttle').hidden = driving;
  $('auto').hidden = $('location').hidden = !driving;
  $('hint').textContent = driving ? '仅模拟声浪，不读取车辆踏板 · 请保持页面在前台'
    : demo ? '自动升降挡试听 · 按住油门可接管'
    : on ? '松开油门回到怠速 · 请保持适当音量'
    : '请先点火，再按住油门或选择加速试听';
}

function updateVolume() {
  const value = muted ? 0 : Number($('volume').value);
  $('volume').style.setProperty('--volume', `${value}%`);
  $('volumeValue').textContent = `${value}%`;
  $('mute').setAttribute('aria-pressed', !value);
  $('mute').setAttribute('aria-label', value ? '静音' : '取消静音');
  $('mute').querySelector('use').setAttribute('href', value ? '#sound' : '#silent');
  if (sound) sound.volume(value / 100);
}

function gpsMessage(message) {
  text($('location').querySelector('span'), message);
}

function stopGPS() {
  watchVersion++;
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
  tracker.reset();
  gpsMessage('点火后申请定位权限 · 位置仅在本机处理');
}

function startGPS() {
  stopGPS();
  if (!window.isSecureContext) return gpsMessage('定位需要 HTTPS 安全连接 · 已保持怠速');
  if (!navigator.geolocation) return gpsMessage('浏览器不支持定位 · 已保持怠速');
  gpsMessage('正在等待定位 · 暂时保持怠速');
  const version = watchVersion;
  try {
    watchId = navigator.geolocation.watchPosition(position => {
      if (version !== watchVersion) return;
      if (tracker.accept(position, Date.now())) gpsMessage('定位正常 · 声浪随估算车速自动变化');
      else if (!tracker.last) gpsMessage('等待可靠的速度数据 · 暂时保持怠速');
    }, error => {
      if (version !== watchVersion) return;
      tracker.reset();
      if (error.code === 1) {
        stopGPS();
        gpsMessage('未获得定位权限 · 授权后请重新点火');
      } else {
        gpsMessage('定位暂不可用 · 已退回怠速');
      }
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 7000 });
  } catch {
    stopGPS();
    gpsMessage('车机无法启动定位 · 已保持怠速');
  }
}

function tick(now) {
  if (!sound) return;
  const dt = clamp((now - lastFrame) / 1000, 0, 0.1);
  lastFrame = now;
  let speed = null;
  if (driving) {
    const hadSignal = tracker.last;
    speed = tracker.read(Date.now(), dt);
    if (hadSignal && speed === null) gpsMessage('定位信号中断 · 已退回怠速');
  } else if (demoTime !== null && engine.time >= 0.65) {
    demoTime += dt;
    speed = demoSpeed(demoTime);
    if (demoTime >= 12) {
      demoTime = null;
      updateControls();
    }
  }
  engine.step(dt, !driving && (keyboard || pointer !== null), speed);
  sound.update(engine);
  render();
  frameId = requestAnimationFrame(tick);
}

function powerOff() {
  cancelAnimationFrame(frameId);
  stopGPS();
  if (sound) sound.close();
  sound = pointer = demoTime = null;
  keyboard = false;
  engine = new Engine(engine.id);
  updateControls();
  render();
}

function audioFailure() {
  powerOff();
  $('hint').textContent = '音频启动失败，请允许网页播放声音或更换浏览器';
}

function powerOn() {
  if (sound) return true;
  try {
    const session = sound = new Sound();
    session.ctx.resume().catch(() => {
      if (session === sound) audioFailure();
    });
    updateVolume();
    updateControls();
    if (driving) startGPS();
    lastFrame = performance.now();
    tick(lastFrame);
    return true;
  } catch {
    audioFailure();
    return false;
  }
}

function setMode(drive) {
  if (driving === drive) return;
  driving = drive;
  pointer = demoTime = null;
  keyboard = false;
  if (drive && sound) startGPS();
  else stopGPS();
  updateControls();
}

cards.forEach(card => card.addEventListener('click', () => {
  engine.id = card.dataset.id;
  cards.forEach(item => item.setAttribute('aria-pressed', item === card));
  drawScale();
  render();
}));
$('ignition').onclick = () => sound ? powerOff() : powerOn();
$('parkMode').onclick = () => setMode(false);
$('driveMode').onclick = () => setMode(true);
$('mute').onclick = () => {
  if (Number($('volume').value) === 0) {
    $('volume').value = 25;
    muted = false;
  } else muted = !muted;
  updateVolume();
};
$('volume').oninput = () => { muted = false; updateVolume(); };
$('demo').onclick = () => {
  if (driving || !powerOn()) return;
  pointer = null;
  keyboard = false;
  demoTime = demoTime === null ? 0 : null;
  updateControls();
};

function release() {
  pointer = null;
  keyboard = false;
  updateControls();
}

const pedal = $('throttle');
pedal.oncontextmenu = e => e.preventDefault();
pedal.onpointerdown = e => {
  if (driving || e.button !== 0 || !e.isPrimary || !powerOn()) return;
  pedal.setPointerCapture(e.pointerId);
  pointer = e.pointerId;
  demoTime = null;
  updateControls();
};
pedal.onpointerup = pedal.onpointercancel = pedal.onlostpointercapture = e => {
  if (pointer === e.pointerId) release();
};
window.addEventListener('keydown', e => {
  if (driving || e.code !== 'Space' || e.altKey || e.ctrlKey || e.metaKey) return;
  // Reserve Space for the pedal even after clicking ignition. Enter still
  // activates the focused button.
  e.preventDefault();
  if (e.repeat || !powerOn()) return;
  keyboard = true;
  demoTime = null;
  updateControls();
});
window.addEventListener('keyup', e => {
  if (e.code === 'Space' && keyboard) release();
});
window.addEventListener('blur', () => {
  if (keyboard || pointer !== null) release();
});
window.addEventListener('pagehide', powerOff);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) powerOff();
});

drawWaves();
drawScale();
updateVolume();
updateControls();
stopGPS();
render();
