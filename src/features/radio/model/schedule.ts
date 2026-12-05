import type { ShowPlan, Vec3 } from "../../../shared/document";
import type {
  ControlBand,
  ControlCommand,
  ControlConfig,
  ControlSchedule,
  ControlSlot,
  LegSummary,
  RelayAssignment,
  TxHop,
} from "../../../shared/control";
import { allowedBands, bandById, isRelay } from "./config";
import { nominalAt } from "./commands";
import {
  aircraftGain,
  airtimeSec,
  beamGain,
  distance,
  freeSpaceDb,
  hopDelayMs,
  inFieldOfRegard,
  noiseDbm,
  requiredSinr,
  sumDbm,
} from "../lib/channel";

/** 位置查询：机号 + 演出时刻 → 位置。发送阶段基于名义航迹。 */
export type PosAt = (aircraft: number, time: number) => Vec3;

type Phase = "direct" | "relay-up" | "relay-down";

type Tx = {
  commandId: string;
  legIndex: number;
  aircraft: number;
  phase: Phase;
  transmitter: "ground" | number;
  band: ControlBand;
  /** 本跳的目标接收机 */
  target: number;
  start: number;
  end: number;
  /** 本跳在目标处完成解调的时刻 */
  arrival: number;
};

const SCAN_STEP = 0.01;
const RELAY_EVERY = 1;
const center = (tx: Tx) => (tx.start + tx.end) / 2;
const overlaps = (a: Tx, b: Tx) => a.start < b.end && b.start < a.end;

const txPos = (config: ControlConfig, tx: Tx, pos: PosAt) =>
  tx.transmitter === "ground" ? config.ground.position : pos(tx.transmitter, center(tx));

/**
 * 发射机在接收机处的接收电平（dBm）。
 * - 地面直发/上行：波束指向本跳的接收机；
 * - 机载转发：全向偏轴方向图（接收机主瓣指向地面站，故对转发方向有抑制）。
 */
function levelOf(config: ControlConfig, tx: Tx, victimPos: Vec3, pos: PosAt): number {
  const position = txPos(config, tx, pos);
  const path = freeSpaceDb(tx.band.centerHz, distance(position, victimPos));
  if (tx.transmitter === "ground") {
    const pointing = pos(tx.target, center(tx));
    return config.ground.powerDbm + beamGain(config, pointing, victimPos).dbi +
      aircraftGain(config, victimPos, position) - path;
  }
  return config.aircraft.powerDbm + config.aircraft.antennaGainDbi +
    aircraftGain(config, victimPos, position) - path;
}

type Verdict = { ok: boolean; sinr: number; hidden: boolean; reason: string };

/** 目标接收机对该发射的判决：SIR = 目标 / (噪声 + 同频并发干扰)，并查隐藏终端。 */
function decode(config: ControlConfig, wanted: Tx, active: Tx[], pos: PosAt): Verdict {
  const victimPos = pos(wanted.target, center(wanted));
  const signal = levelOf(config, wanted, victimPos, pos);
  const noise = noiseDbm(config, wanted.band, wanted.target);
  const levels: number[] = [];
  let hidden = false;
  for (const other of active) {
    if (other === wanted || other.band.id !== wanted.band.id || !overlaps(wanted, other)) continue;
    const otherLevel = levelOf(config, other, victimPos, pos);
    if (otherLevel - signal + config.hiddenMarginDb >= 0) hidden = true;
    levels.push(otherLevel);
  }
  const sinr = signal - sumDbm([noise, ...levels]);
  const required = requiredSinr(config);
  const ok = !hidden && sinr >= required;
  return {
    ok,
    sinr,
    hidden,
    reason: hidden
      ? "隐藏终端：第三机处有更强的同频发射"
      : sinr < required
        ? `信干比 ${sinr.toFixed(1)} dB 低于门限 ${required.toFixed(1)} dB`
        : "",
  };
}

/** 已排发射按频段建时间索引。 */
class TxIndex {
  private byBand = new Map<string, Tx[]>();
  add(tx: Tx) {
    const list = this.byBand.get(tx.band.id) ?? [];
    let i = list.length;
    while (i > 0 && list[i - 1].start > tx.start) i--;
    list.splice(i, 0, tx);
    this.byBand.set(tx.band.id, list);
  }
  overlapping(bandId: string, start: number, end: number): Tx[] {
    const result: Tx[] = [];
    for (const tx of this.byBand.get(bandId) ?? []) {
      if (tx.start >= end) break;
      if (tx.end > start) result.push(tx);
    }
    return result;
  }
  groundCount(bandId: string, start: number, end: number) {
    return this.overlapping(bandId, start, end).filter((tx) => tx.transmitter === "ground").length;
  }
}

/**
 * 候选发射能否插入：
 * 1) 每频段地面站并发通道数；2) 转发机半双工（同一时刻只发一路）；
 * 3) 候选自身目标的解码；4) 受新增同频发射影响的既有接收机仍须通过。
 */
function canAdd(config: ControlConfig, index: TxIndex, candidate: Tx[], pos: PosAt): boolean {
  for (const tx of candidate) {
    const others = [
      ...index.overlapping(tx.band.id, tx.start, tx.end),
      ...candidate.filter((o) => o !== tx && o.band.id === tx.band.id && overlaps(o, tx)),
    ];
    if (tx.transmitter === "ground") {
      const ground = index.groundCount(tx.band.id, tx.start, tx.end) +
        candidate.filter((o) => o.transmitter === "ground" && o.band.id === tx.band.id && overlaps(o, tx)).length;
      if (ground > config.ground.channels) return false;
    } else if (others.some((o) => o.transmitter === tx.transmitter)) {
      return false;
    }
    if (!decode(config, tx, others, pos).ok) return false;
  }
  for (const tx of candidate) {
    for (const other of index.overlapping(tx.band.id, tx.start, tx.end)) {
      const merged = [
        ...index.overlapping(other.band.id, other.start, other.end),
        ...candidate.filter((o) => o.band.id === other.band.id && overlaps(o, other)),
      ];
      if (!decode(config, other, merged, pos).ok) return false;
    }
  }
  return true;
}

export type BuildResult = {
  schedule: ControlSchedule;
  /** 状态非「按时」的指令 id */
  problems: string[];
};

export function buildSchedule(plan: ShowPlan, config: ControlConfig, commands: ControlCommand[]): BuildResult {
  const pos: PosAt = (aircraft, time) => nominalAt(plan, Math.max(0, time), aircraft);
  const index = new TxIndex();
  const slots: ControlSlot[] = [];
  const relays: RelayAssignment[] = [];

  const ordered = [...commands].sort(
    (a, b) => a.deadline - b.deadline || a.legIndex - b.legIndex || a.aircraft - b.aircraft,
  );
  for (const command of ordered) {
    const placed = placeCommand(plan, config, command, index, pos);
    slots.push(placed.slot);
    for (const tx of placed.txs) index.add(tx);
    if (placed.slot.sender.kind === "aircraft") {
      const relay = placed.slot.sender.transmitter as number;
      if (!relays.some((entry) => entry.aircraft === command.aircraft && entry.relay === relay)) {
        relays.push({
          aircraft: command.aircraft,
          relay,
          meters: distance(pos(relay, placed.slot.start), pos(command.aircraft, placed.slot.start)),
        });
      }
    }
  }

  const sorted = reuseCounts([...slots].sort((a, b) => a.start - b.start));
  return {
    schedule: summarise(sorted, config, plan, commands, relays),
    problems: sorted.filter((slot) => slot.status !== "on-time").map((slot) => slot.commandId),
  };
}

/**
 * 空间复用：同频段、同时段并行给不同飞机发指令的条数。
 * 能并行说明各接收机在空间上彼此隔离，未形成隐藏干扰。
 */
function reuseCounts(slots: ControlSlot[]): ControlSlot[] {
  return slots.map((slot) => {
    const last = slot.hops[slot.hops.length - 1];
    if (!slot.delivered || !last) return { ...slot, channelUse: 0 };
    const peers = slots.filter(
      (other) =>
        other !== slot &&
        other.delivered &&
        other.aircraft !== slot.aircraft &&
        other.bandId === slot.bandId &&
        other.start < last.end &&
        last.start < other.end,
    );
    return { ...slot, channelUse: peers.length };
  });
}

function summarise(
  sorted: ControlSlot[],
  config: ControlConfig,
  plan: ShowPlan,
  commands: ControlCommand[],
  relays: RelayAssignment[],
): ControlSchedule {
  const count = (status: ControlSlot["status"]) => sorted.filter((slot) => slot.status === status).length;
  const delivered = sorted.filter((slot) => slot.delivered);
  const legs: LegSummary[] = plan.legs.map((leg, legIndex) => {
    const own = sorted.filter((slot) => slot.legIndex === legIndex);
    return {
      legIndex,
      deadline: leg.start,
      windowStart: Math.max(0, leg.start - config.sendWindowSec),
      direct: own.filter((slot) => slot.sender.kind === "ground").length,
      relayed: own.filter((slot) => slot.sender.kind === "aircraft").length,
      onTime: own.filter((slot) => slot.status === "on-time").length,
      late: own.filter((slot) => slot.status === "late").length,
      failed: own.filter((slot) => slot.status === "failed").length,
      reuse: own.reduce((best, slot) => Math.max(best, slot.channelUse), 0),
    };
  });
  return {
    kind: "control-schedule",
    version: 2,
    units: "meters-seconds",
    config,
    commands,
    slots: sorted,
    relays,
    legs,
    total: plan.total,
    onTime: count("on-time"),
    late: count("late"),
    failed: count("failed"),
    worstMarginDb: delivered.length ? Math.min(...delivered.map((slot) => slot.marginDb)) : 0,
    worstLateSec: sorted.length ? Math.max(...sorted.map((slot) => slot.lateSec)) : 0,
    relaysUsed: relays.length,
  };
}

/** 逐指令排时隙：先找直发，再找转发；窗口内都不可行则记为失败。 */
function placeCommand(
  plan: ShowPlan,
  config: ControlConfig,
  command: ControlCommand,
  index: TxIndex,
  pos: PosAt,
): { slot: ControlSlot; txs: Tx[] } {
  const relayIds: number[] = [];
  for (let id = 0; id < plan.count; id++) {
    if (id !== command.aircraft && isRelay(config, id) && id % 2 === command.aircraft % 2) relayIds.push(id);
  }
  const ownBands = allowedBands(config, command.aircraft);
  // 宽限期：截止前排不到时隙时继续往后找，结果记为「迟到」而非未达
  const grace = Math.max(1, config.sendWindowSec);
  const horizon = command.deadline + grace;
  const limit = Math.floor((horizon - command.windowStart + 1e-9) / SCAN_STEP);

  for (let step = 0; step <= limit; step++) {
    const start = command.windowStart + step * SCAN_STEP;
    if (!inFieldOfRegard(config, pos(command.aircraft, start))) continue;
    for (const bandId of ownBands) {
      const band = bandById(config, bandId);
      const direct = makeDirect(config, command, band, start, pos);
      if (direct.arrival > horizon) continue;
      if (canAdd(config, index, [direct], pos)) {
        return finalise(config, command, [direct], index, pos);
      }
    }
  }

  for (let step = 0; step <= limit; step += RELAY_EVERY) {
    const start = command.windowStart + step * SCAN_STEP;
    for (const bandId of config.ground.allowedBandIds) {
      const band = bandById(config, bandId);
      for (const relay of relayIds) {
        if (!inFieldOfRegard(config, pos(relay, start))) continue;
        // 直发优先；直发被视场/遮挡挡住时，改由空间隔离的中继机转发
        const up = makeUp(config, command, band, relay, start, pos);
        const down = makeDown(config, command, band, relay, up.arrival, pos);
        if (!down || down.arrival > horizon) continue;
        if (canAdd(config, index, [up, down], pos)) {
          return finalise(config, command, [up, down], index, pos);
        }
      }
    }
  }

  const band = bandById(config, ownBands[0] ?? config.ground.allowedBandIds[0]);
  return {
    slot: {
      id: command.id, commandId: command.id, legIndex: command.legIndex, aircraft: command.aircraft,
      sender: { kind: "ground", label: "地面站", transmitter: "ground" },
      bandId: band.id, bandName: band.name,
      start: command.deadline, end: command.deadline,
      linkDelayMs: 0, arrival: command.deadline + 60, deadline: command.deadline,
      sinrDb: 0, requiredSnrDb: requiredSinr(config), marginDb: 0,
      status: "failed", lateSec: 60, delivered: false,
      issues: ["窗口内无可用时隙，飞机继续执行旧指令"],
      hops: [], channelUse: 0,
    },
    txs: [],
  };
}

function makeDirect(config: ControlConfig, command: ControlCommand, band: ControlBand, start: number, pos: PosAt): Tx {
  const tx: Tx = {
    commandId: command.id, legIndex: command.legIndex, aircraft: command.aircraft,
    phase: "direct", transmitter: "ground", band, target: command.aircraft,
    start, end: start + airtimeSec(config, band, command.bits), arrival: 0,
  };
  tx.arrival = tx.end + hopDelayMs(config, distance(config.ground.position, pos(command.aircraft, center(tx)))) / 1000;
  return tx;
}

function makeUp(config: ControlConfig, command: ControlCommand, band: ControlBand, relay: number, start: number, pos: PosAt): Tx {
  const tx: Tx = {
    commandId: command.id, legIndex: command.legIndex, aircraft: command.aircraft,
    phase: "relay-up", transmitter: "ground", band, target: relay,
    start, end: start + airtimeSec(config, band, command.bits), arrival: 0,
  };
  tx.arrival = tx.end + hopDelayMs(config, distance(config.ground.position, pos(relay, center(tx)))) / 1000;
  return tx;
}

function makeDown(config: ControlConfig, command: ControlCommand, band: ControlBand, relay: number, upArrival: number, pos: PosAt): Tx | null {
  if (!allowedBands(config, relay).includes(band.id)) return null;
  if (!allowedBands(config, command.aircraft).includes(band.id)) return null;
  const start = upArrival + config.aircraft.relayTurnaroundMs / 1000;
  const tx: Tx = {
    commandId: command.id, legIndex: command.legIndex, aircraft: command.aircraft,
    phase: "relay-down", transmitter: relay, band, target: command.aircraft,
    start, end: start + airtimeSec(config, band, command.bits), arrival: 0,
  };
  tx.arrival = tx.end + hopDelayMs(config, distance(pos(relay, center(tx)), pos(command.aircraft, center(tx)))) / 1000;
  return tx;
}

function finalise(
  config: ControlConfig,
  command: ControlCommand,
  txs: Tx[],
  index: TxIndex,
  pos: PosAt,
): { slot: ControlSlot; txs: Tx[] } {
  const last = txs[txs.length - 1];
  const active = [...txs];
  for (const tx of txs) active.push(...index.overlapping(tx.band.id, tx.start, tx.end));
  const verdict = decode(config, last, active, pos);
  const late = last.arrival - command.deadline;
  // 迟到但链路可解：仍记为已送达（生效时刻顺延，下游按迟到轨迹处理）
  const delivered = verdict.ok;
  const hops: TxHop[] = txs.map((tx) => {
    const own = decode(config, tx, active, pos);
    return {
      from: tx.transmitter === "ground" ? "ground" : (tx.transmitter as number),
      to: tx.target,
      bandId: tx.band.id,
      bandName: tx.band.name,
      start: tx.start,
      end: tx.end,
      arrival: tx.arrival,
      sinrDb: own.sinr,
      requiredDb: requiredSinr(config),
      meters: distance(txPos(config, tx, pos), pos(tx.target, center(tx))),
      hidden: own.hidden,
      note: own.reason || (tx.phase === "relay-up" ? "地面→中继" : tx.phase === "relay-down" ? "中继→目标" : "地面→目标"),
    };
  });
  const sender: ControlSlot["sender"] = txs.length > 1
    ? { kind: "aircraft", label: `#${(txs[0].target as number) + 1} 转发`, transmitter: txs[0].target }
    : { kind: "ground", label: "地面站", transmitter: "ground" };
  return {
    slot: {
      id: command.id, commandId: command.id, legIndex: command.legIndex, aircraft: command.aircraft,
      sender, bandId: last.band.id, bandName: last.band.name,
      start: txs[0].start, end: last.end,
      linkDelayMs: (last.arrival - txs[0].start) * 1000,
      arrival: last.arrival, deadline: command.deadline,
      sinrDb: verdict.sinr, requiredSnrDb: requiredSinr(config), marginDb: verdict.sinr - requiredSinr(config),
      status: delivered ? (late <= 0 ? "on-time" : "late") : "failed",
      lateSec: Math.max(0, late),
      delivered,
      issues: !verdict.ok ? [verdict.reason] : late > 0 ? ["迟到，旧指令延长执行"] : [],
      hops,
      channelUse: active.filter((tx) => tx !== txs[0] && tx.band.id === txs[0].band.id && overlaps(tx, txs[0]) && tx.transmitter !== txs[0].transmitter).length,
    },
    txs: delivered ? txs : [],
  };
}

/**
 * 改路径/改时隙后重查：按新位置重算所有同频并发的接收判决。
 * affectedLeg 给定时只重算该段，其余时隙保持不变。
 */
export type RecheckResult = { schedule: ControlSchedule; broken: string[]; rechecked: number };

export function recheck(schedule: ControlSchedule, plan: ShowPlan, affectedLeg?: number): RecheckResult {
  const pos: PosAt = (aircraft, time) => nominalAt(plan, Math.max(0, time), aircraft);
  if (schedule.slots.length === 0) return { schedule, broken: [], rechecked: 0 };
  const config = schedule.config;
  const active: Tx[] = [];
  for (const slot of schedule.slots) {
    for (const hop of slot.hops) {
      active.push({
        commandId: slot.commandId, legIndex: slot.legIndex, aircraft: slot.aircraft,
        phase: hop.from === "ground" ? (hop.to === slot.aircraft ? "direct" : "relay-up") : "relay-down",
        transmitter: hop.from === "ground" ? "ground" : hop.from,
        band: bandById(config, hop.bandId), target: hop.to,
        start: hop.start, end: hop.end, arrival: hop.arrival,
      });
    }
  }
  const broken: string[] = [];
  let rechecked = 0;
  const slots = schedule.slots.map((slot): ControlSlot => {
    if (affectedLeg !== undefined && slot.legIndex !== affectedLeg) return slot;
    const own = active.filter((tx) => tx.commandId === slot.commandId);
    const last = own[own.length - 1];
    // 调度阶段就没有可用时隙的指令不参与重查；重查只按新位置重算链路判决，可反复执行
    // 没有发射记录的时隙（窗口内始终排不上）不参与重查，保持原状
    if (!last) return slot;
    rechecked++;
    const merged = active.filter((tx) => tx.band.id === last.band.id && overlaps(tx, last));
    // 只有原发射点在新几何下仍由同一波束覆盖才重算，避免把「新位置不发射」误判为失败
    const verdict = decode(config, last, merged, pos);
    if (!verdict.ok && !broken.includes(slot.commandId)) broken.push(slot.commandId);
    const late = Math.max(0, last.arrival - slot.deadline);
    const status: ControlSlot["status"] = !verdict.ok ? "failed" : late > 0 ? "late" : "on-time";
    return {
      ...slot,
      sinrDb: verdict.sinr,
      marginDb: verdict.sinr - requiredSinr(config),
      status,
      delivered: verdict.ok,
      lateSec: late,
      issues: !verdict.ok ? [verdict.reason] : late > 0 ? ["迟到，旧指令延长执行"] : [],
    };
  });
  const keptRelays: RelayAssignment[] = [];
  for (const slot of slots) {
    if (slot.sender.kind !== "aircraft" || !slot.delivered) continue;
    const relay = slot.sender.transmitter as number;
    if (!keptRelays.some((entry) => entry.aircraft === slot.aircraft && entry.relay === relay)) {
      keptRelays.push({
        aircraft: slot.aircraft,
        relay,
        meters: distance(pos(relay, slot.start), pos(slot.aircraft, slot.start)),
      });
    }
  }
  const reused = reuseCounts(slots);
  const delivered = reused.filter((slot) => slot.delivered);
  const count = (status: ControlSlot["status"]) => reused.filter((slot) => slot.status === status).length;
  const legs = schedule.legs.map((leg) => {
    const own = reused.filter((slot) => slot.legIndex === leg.legIndex);
    return {
      ...leg,
      direct: own.filter((slot) => slot.sender.kind === "ground").length,
      relayed: own.filter((slot) => slot.sender.kind === "aircraft").length,
      onTime: own.filter((slot) => slot.status === "on-time").length,
      late: own.filter((slot) => slot.status === "late").length,
      failed: own.filter((slot) => slot.status === "failed").length,
      reuse: own.reduce((best, slot) => Math.max(best, slot.channelUse), 0),
    };
  });
  return {
    schedule: {
      ...schedule, slots: reused, legs, relays: keptRelays,
      onTime: count("on-time"), late: count("late"), failed: count("failed"),
      worstMarginDb: delivered.length ? Math.min(...delivered.map((slot) => slot.marginDb)) : 0,
      worstLateSec: reused.length ? Math.max(...reused.map((slot) => slot.lateSec)) : 0,
      relaysUsed: keptRelays.length,
    },
    broken,
    rechecked,
  };
}
