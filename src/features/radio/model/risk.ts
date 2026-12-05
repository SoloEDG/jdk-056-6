import type { ShowPlan } from "../../../shared/document";
import type { RiskPoint, RiskReport } from "../../../shared/control";
import type { ActualFlight } from "./flight";
import { distance } from "../lib/channel";
import { nominalPositions } from "./commands";

const STEP = 0.05;

/**
 * 真实轨迹的风险预览：以 50 ms 采样逐机对查。只报告「偏离指令后新出现」
 * 的间距不足（名义计划本身已不足的不重复计入），并区分缺指令延续、
 * 迟到改航与改路径偏移三种成因。
 */
export function riskPreview(plan: ShowPlan, actual: ActualFlight, minimum: number): RiskReport {
  const points: RiskPoint[] = [];
  const seen = new Set<string>();
  const horizon = Math.max(plan.total, ...actual.completedAt.filter((value): value is number => value !== null));
  let worst = Infinity;

  for (let time = 0; time <= horizon; time += STEP) {
    const positions = Array.from({ length: plan.count }, (_, aircraft) => actual.at(aircraft, time));
    const nominal = nominalPositions(plan, Math.min(time, plan.total));
    for (let first = 0; first < plan.count; first++) {
      for (let second = first + 1; second < plan.count; second++) {
        const gap = distance(positions[first], positions[second]);
        // 最近间距只在「名义计划本身达标」的机对上统计，避免混入编队固有的近距
        const nominalGap = distance(nominal[first], nominal[second]);
        if (nominalGap >= minimum && gap < worst) worst = gap;
        if (gap >= minimum) continue;
        // 只报「偏离指令造成的新风险」：名义计划本身已不足的不重复计入
        if (nominalGap < minimum) continue;
        const key = `${first}-${second}`;
        if (seen.has(key)) continue;
        const firstLeg = legAt(actual, first, time);
        const secondLeg = legAt(actual, second, time);
        const reason = reasonFor(plan, actual, first, second, firstLeg, secondLeg);
        seen.add(key);
        points.push({
          time,
          distance: gap,
          first,
          second,
          legIndex: Math.max(firstLeg, secondLeg),
          reason,
        });
      }
    }
    if (points.length > 400) break;
  }

  return {
    kind: "risk-report",
    version: 2,
    minimum,
    points: points.sort((a, b) => a.time - b.time),
    worst: Number.isFinite(worst) ? worst : 0,
    total: plan.total,
  };
}

function legAt(actual: ActualFlight, aircraft: number, time: number) {
  const own = actual.flights[aircraft];
  const running = own.find((leg) => time >= leg.start && time < leg.end);
  if (running) return running.legIndex;
  const done = own.filter((leg) => time >= leg.end).at(-1);
  return done?.legIndex ?? 0;
}

function reasonFor(
  plan: ShowPlan,
  actual: ActualFlight,
  first: number,
  second: number,
  firstLeg: number,
  secondLeg: number,
): RiskPoint["reason"] {
  const missing = (aircraft: number, leg: number) =>
    !actual.flights[aircraft].find((entry) => entry.legIndex === leg)?.delivered;
  if (missing(first, firstLeg) || missing(second, secondLeg)) return "missing-instruction";
  // 该段比名义计划晚开始（指令迟到后顺延），说明偏离源于迟到改航
  const late = (aircraft: number, leg: number) => {
    const entry = actual.flights[aircraft].find((item) => item.legIndex === leg);
    const nominalStart = plan.legs[leg]?.start;
    return entry && nominalStart !== undefined ? entry.start > nominalStart + 1e-3 : false;
  };
  if (late(first, firstLeg) || late(second, secondLeg)) return "late-instruction";
  return "path-shift";
}
