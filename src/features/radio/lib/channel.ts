import type { Vec3 } from "../../../shared/document";
import type { ControlBand, ControlConfig } from "../../../shared/control";

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const radians = (degrees: number) => (degrees * Math.PI) / 180;
const degrees = (rad: number) => (rad * 180) / Math.PI;

export function direction(from: Vec3, to: Vec3): Vec3 {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const length = Math.hypot(dx, dy, dz) || 1;
  return { x: dx / length, y: dy / length, z: dz / length };
}

export function distance(a: Vec3, b: Vec3) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function angleBetween(a: Vec3, b: Vec3) {
  const cosine = clamp(a.x * b.x + a.y * b.y + a.z * b.z, -1, 1);
  return degrees(Math.acos(cosine));
}

/** 地面站天线输入的基准指向（方位角自 +Y 向 +X 旋转，仰角相对水平面）。 */
export function boresight(config: ControlConfig): Vec3 {
  const azimuth = radians(config.ground.azimuthDeg);
  const elevation = radians(config.ground.elevationDeg);
  return {
    x: Math.cos(elevation) * Math.sin(azimuth),
    y: Math.cos(elevation) * Math.cos(azimuth),
    z: Math.sin(elevation),
  };
}

/** 目标是否在电扫视场内：超出即无法直发/无法作为上行接收方。 */
export function inFieldOfRegard(config: ControlConfig, target: Vec3) {
  const axis = boresight(config);
  const toTarget = direction(config.ground.position, target);
  return angleBetween(axis, toTarget) <= config.ground.fieldOfRegardDeg;
}

/** 地面站单波束方向图：以半功率波束宽度归一化，主瓣内 12 dB 衰减，旁瓣封顶 30 dB。 */
export function beamGain(config: ControlConfig, pointing: Vec3, target: Vec3) {
  const axis = direction(config.ground.position, pointing);
  const toTarget = direction(config.ground.position, target);
  const angle = angleBetween(axis, toTarget);
  const offset = angle / Math.max(0.5, config.ground.beamwidthDeg / 2);
  return {
    dbi: config.ground.antennaGainDbi - Math.min(30, 12 * offset * offset),
    angle,
  };
}

export function freeSpaceDb(frequencyHz: number, meters: number) {
  const d = Math.max(0.1, meters);
  return 32.44 + 20 * Math.log10(frequencyHz / 1e6) + 20 * Math.log10(d / 1000);
}

export function noiseDbm(config: ControlConfig, band: ControlBand, aircraft: number) {
  const figure = config.aircraft.noiseFigureDb + (aircraft % 4) * 0.5;
  return config.noiseDbmPerHz + 10 * Math.log10(band.bandwidthHz) + figure;
}

export function requiredSinr(config: ControlConfig) {
  return config.requiredSinrDb + config.implementationMarginDb;
}

/** 时隙空中占用时间（秒）：比特数 / (带宽 × 频谱效率) + 固定开销。 */
export function airtimeSec(config: ControlConfig, band: ControlBand, bits: number) {
  return bits / (band.bandwidthHz * band.efficiency) + config.slotOverheadMs / 1000;
}

/** 一跳的链路延时：传播 + 基带处理（ms）。 */
export function hopDelayMs(config: ControlConfig, meters: number) {
  return (meters / config.propagationSpeed) * 1000 + config.processingMs;
}

export function dbToMw(db: number) {
  return 10 ** (db / 10);
}

export function sumDbm(values: number[]) {
  if (!values.length) return -Infinity;
  return 10 * Math.log10(values.reduce((sum, value) => sum + dbToMw(value), 0));
}



/** 机载定向天线主瓣对准地面站时，在 senderPos 方向的接收增益（dB）。 */
export function aircraftGain(config: ControlConfig, victimPos: Vec3, senderPos: Vec3) {
  const axis = direction(victimPos, config.ground.position);
  const toSender = direction(victimPos, senderPos);
  const angle = angleBetween(axis, toSender);
  const offset = angle / Math.max(0.5, config.aircraft.beamwidthDeg / 2);
  return config.aircraft.antennaGainDbi - Math.min(30, 12 * offset * offset);
}
