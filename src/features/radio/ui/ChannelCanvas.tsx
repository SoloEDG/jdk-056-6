import { useEffect, useRef } from "react";
import type { ControlConfig, ControlSlot } from "../../../shared/control";
import type { Vec3 } from "../../../shared/document";
import { bandById } from "../model/config";

const TONE: Record<string, string> = { low: "#e4c173", mid: "#8fd6c8", high: "#c8a8ff" };
const tone = (bandId: string) => TONE[bandId] ?? "#e4c173";

/**
 * 空中态势：地面站、飞机当前位置与正在使用的控制波束。
 * 波束从地面站画向接收机，按频段着色；转发用虚线表示机间链路。
 */
export function ChannelCanvas({
  positions,
  config,
  slots,
  time,
  selected,
  onSelect,
}: {
  positions: Vec3[];
  config: ControlConfig;
  slots: ControlSlot[];
  time: number;
  selected: string | null;
  onSelect: (commandId: string) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    canvas.width = 900;
    canvas.height = 320;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#0d1728";
    context.fillRect(0, 0, 900, 320);
    const ground = config.ground.position;
    const toScreen = (point: Vec3) => ({
      x: 450 + (point.x - ground.x) * 4.2,
      y: 300 - (point.z - 20) * 4.1 + (point.y - ground.y) * 0.5,
    });

    context.strokeStyle = "#22314b";
    context.lineWidth = 1;
    for (let z = 20; z <= 80; z += 10) {
      const y = toScreen({ x: 0, y: 0, z }).y;
      context.beginPath();
      context.moveTo(40, y);
      context.lineTo(860, y);
      context.stroke();
    }

    const active = slots.filter((slot) => slot.start <= time && slot.end >= time);
    active.forEach((slot) => {
      const aircraft = positions[slot.aircraft];
      const receiver = toScreen(aircraft);
      const painter = toScreen(ground);
      context.strokeStyle = tone(slot.bandId);
      context.globalAlpha = selected === slot.commandId ? 0.9 : 0.45;
      context.lineWidth = selected === slot.commandId ? 2.4 : 1.2;
      context.beginPath();
      context.moveTo(painter.x, painter.y);
      context.lineTo(receiver.x, receiver.y);
      context.stroke();
      if (slot.sender.kind === "aircraft") {
        const relay = toScreen(positions[slot.sender.transmitter as number]);
        context.setLineDash([4, 4]);
        context.beginPath();
        context.moveTo(relay.x, relay.y);
        context.lineTo(receiver.x, receiver.y);
        context.stroke();
        context.setLineDash([]);
      }
      context.globalAlpha = 1;
    });

    positions.forEach((point, aircraft) => {
      const screen = toScreen(point);
      const hue = 190 + (aircraft / positions.length) * 125;
      context.fillStyle = `hsl(${hue} 90% 74%)`;
      context.beginPath();
      context.arc(screen.x, screen.y, aircraft === 0 ? 3.2 : 2.2, 0, Math.PI * 2);
      context.fill();
    });

    const station = toScreen(ground);
    context.fillStyle = "#e4c173";
    context.beginPath();
    context.arc(station.x, station.y, 5, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#eef4ff";
    context.font = "11px IBM Plex Mono, monospace";
    context.fillText("GS-01", station.x + 9, station.y + 4);
    context.fillStyle = "#93a6c8";
    context.fillText(
      `T ${time.toFixed(1)} s · 在空 ${active.length} 路 · 频段 ${[...new Set(active.map((s) => s.bandId))].join(" / ") || "—"}`,
      14,
      22,
    );
  }, [positions, config, slots, time, selected]);

  return <canvas ref={ref} aria-label="空中态势与控制波束" className="channel-canvas" onClick={() => {
    if (slots[0]) onSelect(slots[0].commandId);
  }} />;
}

/** 每段的时间轴：显示该段的时隙占用、复用密度与迟到/未达。 */
export function LegTimeline({
  slots,
  config,
  deadline,
  windowStart,
  bandIds,
  onSelect,
  selected,
}: {
  slots: ControlSlot[];
  config: ControlConfig;
  deadline: number;
  windowStart: number;
  bandIds: string[];
  onSelect: (commandId: string) => void;
  selected: string | null;
}) {
  const span = Math.max(deadline - windowStart, 0.5);
  return (
    <div className="leg-timeline">
      {bandIds.map((bandId) => (
        <div className="leg-lane" key={bandId}>
          <span className="mono" style={{ color: tone(bandId) }}>
            {bandById(config, bandId).name}
          </span>
          {slots
            .filter((slot) => slot.bandId === bandId)
            .map((slot) => (
              <button
                key={slot.id}
                className={`leg-slot ${slot.status} ${selected === slot.commandId ? "selected" : ""}`}
                aria-label={`${slot.id} 时隙`}
                style={{
                  left: `${((slot.start - windowStart) / span) * 100}%`,
                  width: `${Math.max(0.6, ((slot.end - slot.start) / span) * 100)}%`,
                  background: slot.delivered ? tone(bandId) : undefined,
                }}
                title={`${slot.id} 发送 ${slot.start.toFixed(3)}s 到达 ${slot.arrival.toFixed(3)}s 截止 ${deadline.toFixed(1)}s`}
                onClick={() => onSelect(slot.commandId)}
              />
            ))}
        </div>
      ))}
      <div className="leg-scale mono">
        <span>窗口 {windowStart.toFixed(1)}s</span>
        <span>截止 {deadline.toFixed(1)}s</span>
      </div>
    </div>
  );
}
