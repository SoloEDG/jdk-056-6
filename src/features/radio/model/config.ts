import type { CommandSettings, ControlConfig, ControlBand } from "../../../shared/control";

export const bands: ControlBand[] = [
  { id: "low", name: "UHF 窄带", centerHz: 433e6, bandwidthHz: 25e3, efficiency: 1.4 },
  { id: "mid", name: "L 段窄带", centerHz: 915e6, bandwidthHz: 50e3, efficiency: 1.8 },
  { id: "high", name: "C 段遥测", centerHz: 2.4e9, bandwidthHz: 100e3, efficiency: 2.2 },
];

export const defaultConfig: ControlConfig = {
  bands,
  ground: {
    id: "ground",
    name: "地面站 GS-01",
    position: { x: 0, y: -160, z: 10 },
    powerDbm: 20,
    antennaGainDbi: 12,
    azimuthDeg: 0,
    elevationDeg: 18,
    beamwidthDeg: 12,
    channels: 2,
    fieldOfRegardDeg: 8.5,
    allowedBandIds: ["low", "mid", "high"],
  },
  aircraft: {
    powerDbm: 26,
    antennaGainDbi: 3,
    beamwidthDeg: 24,
    noiseFigureDb: 6,
    relayTurnaroundMs: 5,
    relayEvery: 5,
    oddBands: ["mid", "high"],
    evenBands: ["low", "mid"],
  },
  noiseDbmPerHz: -174,
  requiredSinrDb: 7,
  implementationMarginDb: 3,
  processingMs: 3,
  propagationSpeed: 300000,
  hiddenMarginDb: 3,
  slotOverheadMs: 0.5,
  sendWindowSec: 6,
};

export const defaultCommandSettings: CommandSettings = {
  bitsPerLeg: [4096, 4096, 4096, 2048],
  leadSecPerLeg: [6, 6, 6, 5],
  deadlineOffsetPerLeg: [0, 0, 0, 0],
  overrides: {},
};

export function bandById(config: ControlConfig, id: string): ControlBand {
  return config.bands.find((band) => band.id === id) ?? config.bands[0];
}

export function allowedBands(config: ControlConfig, aircraft: number) {
  const own = aircraft % 2 ? config.aircraft.oddBands : config.aircraft.evenBands;
  return own.filter((id) => config.ground.allowedBandIds.includes(id));
}

export function isRelay(config: ControlConfig, aircraft: number) {
  return aircraft % config.aircraft.relayEvery === 0;
}
