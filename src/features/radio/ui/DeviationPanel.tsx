import type { FlightResult } from "../../../shared/control";
import type { ShowPlan } from "../../../shared/document";
import { distance } from "../lib/channel";
import { nominalAt } from "../model/commands";
import { actualFlight } from "../model/flight";

/**
 * 偏离摘要：当前时刻真实位置与名义编队的差距。
 * 迟到或未达的飞机沿用旧航向，就会在这里表现为位置偏差。
 */
export function DeviationPanel({
  plan,
  flight,
  time,
  seek,
}: {
  plan: ShowPlan;
  flight: ReturnType<typeof actualFlight>;
  time: number;
  seek: (time: number) => void;
}) {
  const rows = Array.from({ length: plan.count }, (_, aircraft) => {
    const actual = flight.at(aircraft, time);
    const nominal = nominalAt(plan, time, aircraft);
    return { aircraft, gap: distance(actual, nominal) };
  })
    .filter((row) => row.gap > 0.5)
    .sort((a, b) => b.gap - a.gap);
  const worst = rows[0]?.gap ?? 0;
  const strandedCount = flight.stranded.length;
  return (
    <section>
      <h2>
        轨迹偏离
        <span className={rows.length ? "warning" : "success"}>
          {time.toFixed(1)} s · 最大 {worst.toFixed(1)} m
        </span>
      </h2>
      <dl>
        <div>
          <dt>偏离 ≥0.5 m 的飞机</dt>
          <dd>
            {rows.length} / {plan.count}
          </dd>
        </div>
        <div>
          <dt>未完成最终图形</dt>
          <dd className={strandedCount ? "warning" : ""}>{strandedCount}</dd>
        </div>
      </dl>
      <ol className="deviation-list">
        {rows.slice(0, 8).map((row) => (
          <li key={row.aircraft}>
            <span className="mono">#{row.aircraft + 1}</span>
            <span className="mono">{row.gap.toFixed(1)} m</span>
            <span className="mono">
              {flight.flights[row.aircraft].filter((leg) => leg.delivered).length}/{plan.legs.length} 段
            </span>
          </li>
        ))}
        {!rows.length && <li className="empty">全部飞机仍按计划航迹飞行。</li>}
      </ol>
      <button className="full" onClick={() => seek(Math.max(0, time - 1))}>
        回看 1 秒前
      </button>
    </section>
  );
}

export type { FlightResult };
