import type { ShowPlan, Vec3 } from "../../../shared/document";
import type { ControlSchedule, FlightLeg, FlightResult } from "../../../shared/control";
import { bezier } from "../../paths";
import { shapePoints } from "../../formations";

function rebase(
  nominal: ShowPlan["legs"][number]["paths"][number],
  start: Vec3,
  finish: Vec3,
): [Vec3, Vec3, Vec3, Vec3] {
  const [p0, p1, p2, p3] = nominal.points;
  return [
    start,
    { x: start.x + (p1.x - p0.x), y: start.y + (p1.y - p0.y), z: start.z + (p1.z - p0.z) },
    { x: finish.x + (p2.x - p3.x), y: finish.y + (p2.y - p3.y), z: finish.z + (p2.z - p3.z) },
    finish,
  ];
}

export type ActualFlight = FlightResult & {
  at: (aircraft: number, time: number) => Vec3;
};

/**
 * 真实轨迹：每条指令在「实际生效时刻」生效，飞机从当时所在位置改飞剩余
 * 贝塞尔航迹；未送达的指令不改变航向，飞机继续执行旧指令直到演出结束。
 */
export function actualFlight(plan: ShowPlan, schedule: ControlSchedule): ActualFlight {
  const byCommand = new Map(schedule.slots.map((slot) => [slot.commandId, slot]));
  const initial = shapePoints(plan.formations[0], plan.count);
  const current = initial.map((point) => ({ ...point }));
  const flights: FlightLeg[][] = Array.from({ length: plan.count }, () => []);
  const completedAt: (number | null)[] = new Array(plan.count).fill(null);
  const lateAircraftSet = new Set<number>();

  for (let aircraft = 0; aircraft < plan.count; aircraft++) {
    for (let legIndex = 0; legIndex < plan.legs.length; legIndex++) {
      const leg = plan.legs[legIndex];
      const slot = byCommand.get(`L${legIndex}-A${aircraft}`);
      const delivered = slot?.delivered ?? false;
      const sendTime = delivered ? slot!.start : Number.NaN;
      const commandArrival = delivered ? slot!.arrival : Number.POSITIVE_INFINITY;
      const target = shapePoints(
        plan.formations.find((formation) => formation.id === leg.to)!,
        plan.count,
      )[aircraft];
      if (!delivered) {
        // 未送达：不改变航向，停在上一指令的终点（旧指令继续有效）
        flights[aircraft].push({
          legIndex,
          aircraft,
          sendTime,
          commandArrival,
          start: leg.start,
          end: leg.end,
          delivered: false,
          points: [current[aircraft], current[aircraft], current[aircraft], current[aircraft]],
        });
        continue;
      }
      const start = Math.max(leg.start, commandArrival);
      const end = start + leg.duration;
      flights[aircraft].push({
        legIndex,
        aircraft,
        sendTime,
        commandArrival,
        start,
        end,
        delivered: true,
        points: rebase(leg.paths[aircraft], current[aircraft], target),
      });
      current[aircraft] = target;
      if (legIndex === plan.legs.length - 1) completedAt[aircraft] = end;
      if (commandArrival > leg.start + 1e-6) lateAircraftSet.add(aircraft);
    }
  }

  const at = (aircraft: number, time: number): Vec3 => {
    const own = flights[aircraft];
    const running = own.find((leg) => time >= leg.start && time < leg.end);
    if (running) {
      const progress = (time - running.start) / Math.max(0.001, running.end - running.start);
      return bezier(
        { drone: aircraft, points: running.points },
        Math.min(1, Math.max(0, progress)),
      );
    }
    const done = own.filter((leg) => time >= leg.end).at(-1);
    if (done) return bezier({ drone: aircraft, points: done.points }, 1);
    const next = own.find((leg) => time < leg.start);
    if (next) return bezier({ drone: aircraft, points: next.points }, 0);
    return initial[aircraft];
  };

  const stranded: number[] = [];
  for (let aircraft = 0; aircraft < plan.count; aircraft++) {
    if (completedAt[aircraft] === null) stranded.push(aircraft);
  }

  return {
    kind: "flight-result",
    version: 2,
    units: "meters-seconds",
    flights,
    completedAt,
    stranded,
    lateAircraft: [...lateAircraftSet].sort((a, b) => a - b),
    total: plan.total,
    generatedAt: new Date().toISOString(),
    at,
  };
}
