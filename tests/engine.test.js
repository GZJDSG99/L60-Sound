'use strict';
const assert = require('node:assert/strict');
const { Engine, SpeedTracker, demoSpeed, engines } = require('../engine');

for (const [id, spec] of Object.entries(engines)) {
  const engine = new Engine(id);
  const dt = 1 / 60;
  let cuts = 0;
  for (let frame = 0; frame < 360; frame++) {
    engine.step(dt, true);
    if (engine.cutting) cuts++;
    assert(engine.rpm <= spec.limit);
  }
  assert(cuts > 0);
  for (let frame = 0; frame < 300; frame++) engine.step(dt, false);
  assert(Math.abs(engine.rpm - spec.idle) < 1);
  const sequence = [0];
  for (let frame = 0; frame <= 720; frame++) {
    engine.step(dt, false, demoSpeed(frame * dt));
    if (engine.gear !== sequence[sequence.length - 1]) sequence.push(engine.gear);
  }
  assert.deepEqual(sequence, [0, 1, 2, 3, 4, 3, 2, 1, 0]);
  engine.step(dt, false, 50);
  for (let frame = 0; frame < 120; frame++) {
    engine.step(dt, false, 44 + Math.sin(frame) * 2);
    assert.equal(engine.gear, 2);
  }
  engine.step(dt, false, null);
  assert.equal(engine.gear, 0);
}

const gps = new SpeedTracker();
const fix = (timestamp, speed, distance = 0, accuracy = 4) => ({
  timestamp, coords: { speed, latitude: 31 + distance / 111320, longitude: 121, accuracy }
});
assert.equal(gps.read(10000, 1), null);
assert(!gps.accept(fix(4000, 12), 10000));
assert(!gps.accept(fix(10000, 12, 0, 90), 10000));
assert(gps.accept(fix(10000, 12), 10000));
assert(!gps.accept(fix(9900, 20), 10000));
assert(!gps.accept(fix(10100, 80), 10100));
assert(Math.abs(gps.read(14000, 4) - 43.2) < 0.1);
assert.equal(gps.read(15000, 1), null);
assert.equal(gps.point, null);
assert(!gps.accept(fix(16000, null), 16000));
assert(gps.accept(fix(17000, null, 2), 17000));
assert.equal(gps.target, 0);
assert(gps.accept(fix(18000, null, 12), 18000));
assert(Math.abs(gps.target - 36) < 0.01);
assert(!gps.accept(fix(19000, null, 350), 19000));
gps.reset();
assert.equal(gps.read(19000, 1), null);
console.log('PASS: V8 / V12 / I6, limiter, idle, shifts, cruise, GPS fallback and signal loss');
