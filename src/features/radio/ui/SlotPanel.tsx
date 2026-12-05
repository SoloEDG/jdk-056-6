import type { ControlSchedule, ControlSlot } from "../../../shared/control";

const statusLabel: Record<ControlSlot["status"], string> = {
  "on-time": "按时",
  late: "迟到",
  failed: "未达",
};

const reasonLabel = (reason: string) => {
  if (reason === "missing-instruction") return "缺指令延续";
  if (reason === "late-instruction") return "迟到改航";
  return "改路径偏移";
};

/**
 * 时隙清单 + 风险预览。风险点来自「旧指令继续飞行」的真实轨迹。
 */
export function SlotPanel({
  schedule,
  risk,
  onSelect,
  selected,
  seek,
  onDownload,
}: {
  schedule: ControlSchedule;
  risk: { points: { time: number; distance: number; first: number; second: number; reason: string }[]; worst: number; minimum: number };
  onSelect: (commandId: string) => void;
  selected: string | null;
  seek: (time: number) => void;
  onDownload: () => void;
}) {
  const issues = schedule.slots.filter((slot) => slot.status !== "on-time").slice(0, 8);
  return (
    <>
      <section>
        <h2>
          风险预览
          <span className={risk.points.length ? "warning" : "success"}>
            {risk.points.length ? risk.points.length + " 处越限" : "未见越限"}
          </span>
        </h2>
        <dl>
          <div>
            <dt>真实轨迹最近间距</dt>
            <dd>{risk.worst.toFixed(2)} m</dd>
          </div>
          <div>
            <dt>安全门限</dt>
            <dd>{risk.minimum.toFixed(1)} m</dd>
          </div>
        </dl>
        <ol className="risk-list">
          {risk.points.slice(0, 8).map((point, index) => (
            <li key={index}>
              <button onClick={() => seek(point.time)}>
                <span>
                  #{point.first + 1} / #{point.second + 1}
                </span>
                <span>
                  {point.distance.toFixed(2)} m · {point.time.toFixed(1)} s · {reasonLabel(point.reason)}
                </span>
              </button>
            </li>
          ))}
        </ol>
        <p>风险点由迟到或缺失指令后继续旧航向的真实轨迹采样得到。</p>
      </section>
      <section>
        <h2>
          需要关注
          <span className="mono">{issues.length}</span>
        </h2>
        <ol className="slot-list">
          {issues.map((slot) => (
            <li key={slot.id}>
              <button
                aria-pressed={selected === slot.commandId}
                onClick={() => onSelect(slot.commandId)}
              >
                <span className="mono">{slot.id}</span>
                <span className={slot.status === "failed" ? "warning" : ""}>{statusLabel[slot.status]}</span>
                <span>{slot.sender.label}</span>
                <span className="mono">{slot.lateSec > 0 ? `+${slot.lateSec.toFixed(2)} s` : slot.issues[0]}</span>
              </button>
            </li>
          ))}
          {!issues.length && <li className="empty">全部时隙按时且链路余量充足。</li>}
        </ol>
        <button className="primary full" onClick={onDownload}>
          下载控制计划与飞行结果
        </button>
      </section>
    </>
  );
}
