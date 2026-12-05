import type { ControlSchedule, ControlSlot, FlightResult } from "../../../shared/control";
import type { ShowPlan } from "../../../shared/document";

/**
 * 控制计划下载内容：时隙表 + 每条指令的到达/截止/余量 + 频段与转发路由。
 * 与飞行结果一一对应，便于事后复核「是否按时送达」。
 */
export function controlPlanPayload(plan: ShowPlan, schedule: ControlSchedule) {
  return {
    kind: "control-plan",
    version: 2,
    units: "meters-seconds",
    generatedAt: new Date().toISOString(),
    show: {
      totalSeconds: plan.total,
      aircraft: plan.count,
      legs: plan.legs.map((leg) => ({
        from: leg.from,
        to: leg.to,
        start: leg.start,
        end: leg.end,
        duration: leg.duration,
      })),
    },
    radio: {
      ground: schedule.config.ground,
      aircraft: schedule.config.aircraft,
      bands: schedule.config.bands,
      link: {
        noiseDbmPerHz: schedule.config.noiseDbmPerHz,
        requiredSinrDb: schedule.config.requiredSinrDb,
        implementationMarginDb: schedule.config.implementationMarginDb,
        processingMs: schedule.config.processingMs,
        hiddenMarginDb: schedule.config.hiddenMarginDb,
      },
    },
    slots: schedule.slots.map((slot) => ({
      id: slot.id,
      legIndex: slot.legIndex,
      aircraft: slot.aircraft,
      sender: slot.sender.label,
      route: slot.hops.map((hop) => ({
        from: hop.from === "ground" ? "ground" : hop.from,
        to: hop.to,
        band: hop.bandName,
        start: round(hop.start),
        end: round(hop.end),
        arrival: round(hop.arrival),
        meters: round(hop.meters, 1),
        sinrDb: round(hop.sinrDb, 1),
      })),
      sendTime: round(slot.start),
      arrival: round(slot.arrival),
      deadline: round(slot.deadline),
      linkDelayMs: round(slot.linkDelayMs, 1),
      sinrDb: round(slot.sinrDb, 1),
      marginDb: round(slot.marginDb, 1),
      status: slot.status,
      lateSec: round(slot.lateSec, 2),
      channelReuse: slot.channelUse,
      issues: slot.issues,
    })),
    summary: {
      onTime: schedule.onTime,
      late: schedule.late,
      failed: schedule.failed,
      relaysUsed: schedule.relaysUsed,
      worstMarginDb: round(schedule.worstMarginDb, 1),
      worstLateSec: round(schedule.worstLateSec, 2),
      legs: schedule.legs,
    },
  };
}

/** 飞行结果下载内容：每架飞机实际执行的航段（迟到/未达时从当时位置改飞）。 */
export function flightResultPayload(flight: FlightResult, schedule: ControlSchedule) {
  return {
    kind: "flight-result",
    version: 2,
    units: "meters-seconds",
    generatedAt: flight.generatedAt,
    aircraft: flight.flights.length,
    totalSeconds: round(flight.total),
    controlPlanSummary: {
      onTime: schedule.onTime,
      late: schedule.late,
      failed: schedule.failed,
    },
    aircraftResults: flight.flights.map((legs, aircraft) => ({
      aircraft,
      completedAt: flight.completedAt[aircraft] === null ? null : round(flight.completedAt[aircraft]!),
      stranded: flight.stranded.includes(aircraft),
      legs: legs.map((leg) => ({
        legIndex: leg.legIndex,
        delivered: leg.delivered,
        sendTime: Number.isFinite(leg.sendTime) ? round(leg.sendTime) : null,
        commandArrival: Number.isFinite(leg.commandArrival) ? round(leg.commandArrival) : null,
        start: round(leg.start),
        end: round(leg.end),
        path: leg.points.map((point) => ({ ...roundVec(point) })),
      })),
    })),
    riskNote:
      flight.stranded.length > 0
        ? `有 ${flight.stranded.length} 架飞机未收到全部改航指令，末段未按计划抵达`
        : "全部飞机完成计划航段",
  };
}

const round = (value: number, digits = 3) =>
  Number.isFinite(value) ? Number(value.toFixed(digits)) : null;
const roundVec = (point: { x: number; y: number; z: number }) => ({
  x: round(point.x, 2),
  y: round(point.y, 2),
  z: round(point.z, 2),
});

export type SlotAt = ControlSlot;

/** 控制计划 + 飞行结果打包下载。 */
export function downloadControlBundle(
  plan: ShowPlan,
  schedule: ControlSchedule,
  flight: FlightResult,
  risk: { points: unknown[]; minimum: number; worst: number },
) {
  const bundle = {
    kind: "control-and-flight",
    version: 2,
    generatedAt: new Date().toISOString(),
    units: "meters-seconds",
    controlPlan: controlPlanPayload(plan, schedule),
    flightResult: flightResultPayload(flight, schedule),
    riskPreview: {
      minimumMeters: risk.minimum,
      worstMeters: Number(risk.worst.toFixed(2)),
      points: risk.points,
    },
  };
  save(JSON.stringify(bundle, null, 2), "drone-show-control-and-flight.json");
}

export function downloadSchedule(schedule: ControlSchedule) {
  save(JSON.stringify(schedule, null, 2), "drone-show-control-schedule.json");
}

function save(content: string, name: string) {
  const blob = new Blob([content], { type: "application/json" });
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}
