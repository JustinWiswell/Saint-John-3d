// A simple arcade car: bicycle-model steering, follows the hills (and bridge decks), stops
// when it hits a building, and slows down off the road.
import * as THREE from 'three';
import { ground } from './ground.js';

const WHEELBASE = 2.7;
const MAX_SPEED = 27; // m/s, about 97 km/h
const MAX_REVERSE = 6;
const OFFROAD_SPEED = 9;
const ACCEL = 4.5;
const BRAKE = 9;
const RADIUS = 1.1; // collision circle

export class Car {
  constructor(world) {
    this.world = world;
    this.x = 0;
    this.y = 0;
    this.z = 0;
    this.pitch = 0; // nose up (+) or down, radians
    this.heading = 0; // radians, 0 = facing north (-z), positive = turned left
    this.speed = 0;
    this.steer = 0;
    this.onRoad = null;
    this.bump = 0;
    this.object = makeModel();
    this.object.visible = false;
  }

  /** Forward unit vector on the ground. */
  get fx() { return -Math.sin(this.heading); }
  get fz() { return -Math.cos(this.heading); }

  place(x, z, dirX, dirZ) {
    this.x = x;
    this.z = z;
    this.heading = Math.atan2(-dirX, -dirZ);
    this.speed = 0;
    this.steer = 0;
    // on the bridge deck if the street tapped is a bridge, else on the ground (under any bridge)
    const road = this.world.nearestRoad(x, z, 10);
    this.y = this.surface(x, z, road && (road.road.f || 0) & 2 ? null : ground.heightAt(x, z));
    this.object.visible = true;
    this.sync();
  }

  /** input: { gas: 0..1, brake: 0..1, steer: -1 (right) .. 1 (left) } */
  update(dt, input) {
    // steering eases toward the input so digital buttons feel smooth
    const target = input.steer;
    const rate = target === 0 ? 4 : 2.2;
    this.steer += Math.max(-rate * dt, Math.min(rate * dt, target - this.steer));

    let v = this.speed;
    if (input.gas > 0) {
      if (v < -0.3) v += BRAKE * input.gas * dt;
      else v += ACCEL * input.gas * (1 - Math.max(0, v) / MAX_SPEED) * dt;
    }
    if (input.brake > 0) {
      if (v > 0.3) v -= BRAKE * input.brake * dt;
      else v -= 3 * input.brake * dt * (1 + v / MAX_REVERSE);
    }
    if (!input.gas && !input.brake) {
      // rolling resistance
      const drag = (0.5 + Math.abs(v) * 0.03) * dt;
      v = Math.abs(v) <= drag ? 0 : v - Math.sign(v) * drag;
    }

    const road = this.world.nearestRoad(this.x, this.z, 25);
    this.onRoad = road && road.dist < road.road.w / 2 + 1.5 ? road : null;
    if (!this.onRoad && Math.abs(v) > OFFROAD_SPEED) v -= Math.sign(v) * 7 * dt;
    v = Math.max(-MAX_REVERSE, Math.min(MAX_SPEED, v));

    const maxSteer = 0.6 / (1 + Math.abs(v) / 11);
    const delta = this.steer * maxSteer;
    this.heading += (v / WHEELBASE) * Math.tan(delta) * dt;

    const nx = this.x + this.fx * v * dt;
    const nz = this.z + this.fz * v * dt;
    // Streets always stay drivable: lidar outlines often overhang the road edge.
    const nextRoad = this.world.nearestRoad(nx, nz, 25);
    const staysOnRoad = nextRoad && nextRoad.dist < nextRoad.road.w / 2 + 0.5;
    if (!staysOnRoad && this.world.hitsBuilding(nx, nz, RADIUS)) {
      this.bump = Math.min(1, Math.abs(v) / 10);
      v = -v * 0.25;
    } else {
      const R = this.world.rect;
      this.x = Math.max(R.minX, Math.min(R.maxX, nx));
      this.z = Math.max(R.minZ, Math.min(R.maxZ, nz));
    }
    this.speed = v;
    this.bump = Math.max(0, this.bump - dt * 3);
    this.sync(dt);
  }

  /** Height of the road under (x, z): a bridge deck near the car's height, else the ground. */
  surface(x, z, near) {
    return ground.roadY(x, z, near);
  }

  sync(dt = 0) {
    // wheels on the road: height under the middle, tilt from the front and back axles
    const y = this.surface(this.x, this.z, this.y);
    const half = WHEELBASE / 2 + 0.3;
    const yf = this.surface(this.x + this.fx * half, this.z + this.fz * half, y);
    const yb = this.surface(this.x - this.fx * half, this.z - this.fz * half, y);
    this.y = y;
    const pitch = Math.atan2(yf - yb, half * 2);
    this.pitch += (pitch - this.pitch) * Math.min(1, dt * 12 || 1);
    this.object.position.set(this.x, y, this.z);
    this.object.rotation.set(this.pitch, this.heading, 0, 'YXZ');
    const spin = this.speed * dt / 0.34;
    for (const w of this.object.userData.wheels) {
      w.rotation.x -= spin;
    }
    for (const w of this.object.userData.frontWheels) w.parent.rotation.y = this.steer * 0.5;
  }
}

function makeModel() {
  const car = new THREE.Group();
  const paint = new THREE.MeshLambertMaterial({ color: 0xc0392b });
  const dark = new THREE.MeshLambertMaterial({ color: 0x1d2024 });
  const glass = new THREE.MeshLambertMaterial({ color: 0x9fc3d8 });
  const light = new THREE.MeshBasicMaterial({ color: 0xfff6d5 });

  // Front of the car points toward -z.
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.65, 4.4), paint);
  body.position.y = 0.65;
  car.add(body);
  // Lower, sloping bonnet shown only in driver view so it doesn't hide the road.
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.05, 1.3), paint);
  hood.position.set(0, 0.86, -1.05);
  hood.rotation.x = -0.1;
  hood.visible = false;
  car.add(hood);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.6, 2.2), glass);
  cabin.position.set(0, 1.25, 0.35);
  car.add(cabin);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.08, 1.9), paint);
  roof.position.set(0, 1.58, 0.4);
  car.add(roof);
  for (const sx of [-0.6, 0.6]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.15, 0.05), light);
    lamp.position.set(sx, 0.1, -2.21);
    body.add(lamp);
  }
  const wheels = [];
  const frontWheels = [];
  const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.25, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  for (const [x, z, front] of [[-0.85, -1.4, true], [0.85, -1.4, true], [-0.85, 1.4, false], [0.85, 1.4, false]]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.34, z);
    const w = new THREE.Mesh(wheelGeo, dark);
    pivot.add(w);
    car.add(pivot);
    wheels.push(w);
    if (front) frontWheels.push(w);
  }
  car.userData = { wheels, frontWheels, cabin, roof, body, hood };
  return car;
}
