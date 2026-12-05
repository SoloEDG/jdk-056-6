import type { LegSummary, ControlSchedule } from "../../../shared/control";

/**
 * 链路预算与整场统计：接收信干比、链路延时、转发数与空间复用。
 */
export function LinkPanel({
  schedule,
  minimum,
  onMinimum,
  selected,
}: {
  schedule: ControlSchedule;
  minimum: number;
  onMinimum: (value: number) => void;
  selected: string | null;
}) {
  const pick = schedule.slots.find((slot) => slot.commandId === selected) ?? schedule.slots[0];
  const worst = schedule.slots.reduce(
    (best, slot) => (slot.delivered && slot.marginDb < best.marginDb ? slot : best),
    schedule.slots.find((slot) => slot.delivered) ?? schedule.slots[0],
  );
  return (
    <section className="link-panel">
      <h2>
        控制信道
        <span className={schedule.failed || schedule.late ? "warning" : "success"}>
          {schedule.onTime} 按时 / {schedule.late} 迟到 / {schedule.failed} 未达
        </span>
      </h2>
      <div className="radio-budget">
        <strong>{schedule.onTime}</strong>
        <span>条指令按时生效</span>
        <span>最差余量</span>
        <span className="mono">{worst ? worst.marginDb.toFixed(1) : "—"} dB</span>
        <span>最大链路延时</span>
        <span className="mono">
          {Math.max(...schedule.slots.map((slot) => slot.linkDelayMs)).toFixed(1)} ms
        </span>
        <span>转发 / 空间复用</span>
        <span className="mono">
          {schedule.relaysUsed} 对 · {schedule.slots.filter((slot) => slot.channelUse > 0).length} 次
        </span>
      </div>
      <label>
        安全间距 <output>{minimum} m</output>
        <input
          aria-label="安全间距"
          type="range"
          min={1}
          max={6}
          step={.2}
          value={minimum}
          onChange={(event) => onMinimum(+event.target.value)}
        />
      </label>
      {pick && (
        <div className="hop-card">
          <span className="mono">
            {pick.id} · {pick.sender.label} · {pick.bandName}
          </span>
          {pick.hops.map((hop, index) => (
            <p key={index}>
              {hop.from === "ground" ? "地面站" : `#${(hop.from as number) + 1}`} → #
              {hop.to + 1} {hop.meters.toFixed(0)} m · 信干比 {hop.sinrDb.toFixed(1)} dB ·
              {" "}{((hop.arrival - hop.start) * 1000).toFixed(1)} ms
            </p>
          ))}
          <p className={pick.delivered ? "success" : "warning"}>
            {pick.delivered
              ? `到达 ${pick.arrival.toFixed(3)} s，截止 ${pick.deadline.toFixed(3)} s${
                  pick.channelUse > 0 ? `，与 ${pick.channelUse} 路同频并行` : ""
                }`
              : pick.issues.join("；")}
          </p>
        </div>
      )}
      <ol className="leg-table">
        {schedule.legs.map((leg: LegSummary) => (
          <li key={leg.legIndex}>
            <span className="mono">第 {leg.legIndex + 1} 段</span>
            <span>
              直发 {leg.direct} · 转发 {leg.relayed}
            </span>
            <span className={leg.failed ? "warning" : ""}>
              {leg.onTime} 按时{leg.failed ? ` · ${leg.failed} 未达` : ""}
            </span>
            <span className="mono">复用 {leg.reuse}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
