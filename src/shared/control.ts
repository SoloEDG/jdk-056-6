import type { Vec3 } from "./document";

export type ControlBand = {
  id: string;
  name: string;
  centerHz: number;
  bandwidthHz: number;
  /** bit/s/Hz */
  efficiency: number;
};

export type GroundStation = {
  id: "ground";
  name: string;
  position: Vec3;
  powerDbm: number;
  antennaGainDbi: number;
  /** 主瓣指向：方位角自 +Y 向 +X 旋转，仰角相对水平面（度） */
  azimuthDeg: number;
  elevationDeg: number;
  beamwidthDeg: number;
  /** 每频段可同时发射的通道数（相控阵多波束） */
  channels: number;
  /** 波束可电扫范围（相对输入指向的半角，度） */
  fieldOfRegardDeg: number;
  allowedBandIds: string[];
};

export type AircraftRadio = {
  powerDbm: number;
  antennaGainDbi: number;
  /** 机载定向天线半功率波束宽度（主瓣对准地面站） */
  beamwidthDeg: number;
  noiseFigureDb: number;
  /** 转发前的额外处理时间（ms） */
  relayTurnaroundMs: number;
  /** 每隔多少架布置一台可转发的机载电台 */
  relayEvery: number;
  /** 奇/偶机号可用频段 */
  oddBands: string[];
  evenBands: string[];
};

export type ControlConfig = {
  bands: ControlBand[];
  ground: GroundStation;
  aircraft: AircraftRadio;
  noiseDbmPerHz: number;
  requiredSinrDb: number;
  implementationMarginDb: number;
  processingMs: number;
  propagationSpeed: number;
  /** 隐藏终端判定的保护余量 */
  hiddenMarginDb: number;
  /** 每时隙固定开销（前导/保护间隔） */
  slotOverheadMs: number;
  /** 最迟提前多少秒开始发送 */
  sendWindowSec: number;
};

export type ControlCommand = {
  id: string;
  legIndex: number;
  aircraft: number;
  bits: number;
  /** 最迟生效时刻（演出秒） */
  deadline: number;
  /** 允许开始发送的时刻 */
  windowStart: number;
};

export type CommandSettings = {
  /** 每段每条控制消息的大小（bit） */
  bitsPerLeg: number[];
  /** 提前量（秒）：发送窗口从截止前多少秒开启 */
  leadSecPerLeg: number[];
  /** 截止偏移（秒，≤0）：最迟生效时刻 = 该段开始 + 偏移 */
  deadlineOffsetPerLeg: number[];
  /** key = `${legIndex}:${aircraft}` 允许逐机覆写 */
  overrides: Record<string, { bits?: number; leadSec?: number; deadlineOffset?: number }>;
};

export type TxHop = {
  from: "ground" | number;
  to: number;
  bandId: string;
  bandName: string;
  start: number;
  end: number;
  /** 该跳在本接收机处完成解调的时刻 */
  arrival: number;
  sinrDb: number;
  requiredDb: number;
  meters: number;
  hidden: boolean;
  note: string;
};

export type SlotSender =
  | { kind: "ground"; label: string; transmitter: "ground" }
  | { kind: "aircraft"; label: string; transmitter: number };

export type ControlSlot = {
  id: string;
  commandId: string;
  legIndex: number;
  aircraft: number;
  sender: SlotSender;
  bandId: string;
  bandName: string;
  start: number;
  end: number;
  linkDelayMs: number;
  /** 指令生效时刻（演出秒） */
  arrival: number;
  deadline: number;
  sinrDb: number;
  requiredSnrDb: number;
  marginDb: number;
  status: "on-time" | "late" | "failed";
  lateSec: number;
  delivered: boolean;
  issues: string[];
  hops: TxHop[];
  /** 同频同时并行的其它发射数（空间复用） */
  channelUse: number;
};

export type RelayAssignment = {
  aircraft: number;
  relay: number;
  meters: number;
};

export type LegSummary = {
  legIndex: number;
  deadline: number;
  windowStart: number;
  direct: number;
  relayed: number;
  onTime: number;
  late: number;
  failed: number;
  reuse: number;
};

export type ControlSchedule = {
  kind: "control-schedule";
  version: 2;
  units: "meters-seconds";
  config: ControlConfig;
  commands: ControlCommand[];
  slots: ControlSlot[];
  relays: RelayAssignment[];
  legs: LegSummary[];
  total: number;
  onTime: number;
  late: number;
  failed: number;
  worstMarginDb: number;
  worstLateSec: number;
  relaysUsed: number;
};

export type FlightLeg = {
  legIndex: number;
  aircraft: number;
  /** 指令开始发送与生效的时刻 */
  sendTime: number;
  commandArrival: number;
  start: number;
  end: number;
  delivered: boolean;
  points: [Vec3, Vec3, Vec3, Vec3];
};

export type FlightResult = {
  kind: "flight-result";
  version: 2;
  units: "meters-seconds";
  flights: FlightLeg[][];
  /** 按实际轨迹抵达最终图形的时间，未完成为 null */
  completedAt: (number | null)[];
  stranded: number[];
  lateAircraft: number[];
  total: number;
  generatedAt: string;
};

export type RiskPoint = {
  time: number;
  distance: number;
  first: number;
  second: number;
  legIndex: number;
  reason: "missing-instruction" | "late-instruction" | "path-shift";
};

export type RiskReport = {
  kind: "risk-report";
  version: 2;
  minimum: number;
  points: RiskPoint[];
  worst: number;
  total: number;
};
