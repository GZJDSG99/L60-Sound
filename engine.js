'use strict';

const engines = {
  v8:  { cylinders: 8, idle: 760, limit: 7000, scale: 8, response: 0.64 },
  v12: { cylinders: 12, idle: 950, limit: 9000, scale: 10, response: 0.49 },
  i6:  { cylinders: 6, idle: 820, limit: 7000, scale: 8, response: 0.56 }
};

const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
const approach = (value, target, dt, tau) =>
  value + (target - value) * (1 - Math.exp(-dt / tau));

// Speed in km/h at the redline in each virtual gear.
const gears = [49, 84, 128, 178, 224, 280];

class Engine {
  constructor(id) {
    this.id = id;
    this.rpm = this.load = this.time = this.shift = this.speed = 0;
    this.gear = 0;
  }

  step(dt, throttle, speed = null) {
    const { idle, limit, response } = engines[this.id];
    this.time += dt;
    this.shift = Math.max(0, this.shift - dt);
    let target = idle;
    let load = 0;
    if (speed === null || speed < 2) {
      this.gear = 0;
      this.speed = this.shift = 0;
      if (throttle) {
        target = limit * 1.07;
        load = 1;
      }
    } else {
      const previous = this.gear;
      this.gear = previous || 1;
      if (!this.shift) {
        while (this.gear < gears.length && speed > gears[this.gear - 1] * 0.91) this.gear++;
        while (this.gear > 1 && speed < gears[this.gear - 2] * 0.68) this.gear--;
        if (previous && previous !== this.gear) this.shift = 0.22;
      }
      const acceleration = (speed - this.speed) / Math.max(dt, 0.001);
      this.speed = speed;
      target = Math.max(idle, speed / gears[this.gear - 1] * limit);
      load = this.shift > 0.11 ? 0 : clamp(0.26 + acceleration / 16, 0, 1);
    }
    if (this.time < 0.65) {
      target = this.time < 0.18 ? 330 : idle * 1.95;
      load = 0.48;
    }
    this.load = approach(this.load, load, dt, 0.09);
    const tau = this.time < 0.65 ? 0.09 : this.gear ? 0.12 : target > this.rpm ? response : 0.46;
    this.rpm = approach(this.rpm, Math.min(limit, target), dt, tau);
    this.cutting = this.rpm > limit - 100 && this.time % 0.145 < 0.061;
    if (this.cutting) this.rpm -= dt * 950;
  }
}

function demoSpeed(t) {
  if (t < 7.5) return t * 16.8;
  return Math.max(0, 126 - (t - 7.5) * 28);
}

class SpeedTracker {
  constructor() {
    this.reset();
  }

  reset() {
    this.point = null;
    this.last = this.speed = this.target = 0;
  }

  accept({ coords, timestamp }, now) {
    const { accuracy, latitude, longitude, speed } = coords;
    if (![timestamp, accuracy, latitude, longitude].every(Number.isFinite) ||
        accuracy < 0 || accuracy > 40 || Math.abs(now - timestamp) >= 5000 ||
        (this.point && timestamp <= this.point.timestamp)) return false;

    const prev = this.point;
    const point = { latitude, longitude, accuracy, timestamp };
    let ms = speed;
    if (!Number.isFinite(ms) || ms < 0) {
      if (!prev || timestamp - prev.timestamp > 5000) {
        this.point = point;
        return false;
      }
      const seconds = (timestamp - prev.timestamp) / 1000;
      if (seconds < 0.8) return false;
      const distance = Math.hypot(latitude - prev.latitude,
        (longitude - prev.longitude) * Math.cos(latitude * Math.PI / 180)) * 111320;
      ms = distance <= Math.max(3, accuracy, prev.accuracy) ? 0 : distance / seconds;
    }
    if (ms > 90) return false;
    const kmh = ms < 0.85 ? 0 : ms * 3.6;
    if (this.last && Math.abs(kmh - this.target) > 25 + (timestamp - this.last) * 0.04) return false;
    this.point = point;
    this.last = timestamp;
    this.target = kmh;
    return true;
  }

  read(now, dt) {
    if (!this.last || now - this.last >= 5000 || now < this.last) {
      if (this.last) this.reset();
      return null;
    }
    this.speed = approach(this.speed, this.target, dt, 0.55);
    return this.speed;
  }
}

if (typeof module !== 'undefined') module.exports = { Engine, SpeedTracker, demoSpeed, engines };
