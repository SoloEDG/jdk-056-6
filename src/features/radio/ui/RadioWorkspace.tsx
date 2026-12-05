import type { ShowPlan } from "../../../shared/document";
import type { ControlConfig, CommandSettings } from "../../../shared/control";
import { useEffect, useMemo, useState } from "react";
import {
  actualFlight,
  buildSchedule,
  ChannelCanvas,
  defaultCommandSettings,
  defaultConfig,
  downloadControlBundle,
  LegTimeline,
  LinkPanel,
  makeCommands,
  nominalAt,
  RadioPanel,
  recheck,
  riskPreview,
  SlotPanel,
  DeviationPanel,
} from "..";

/**
 * 控制信道工作台：输入发射方向/允许频段/消息大小/截止偏移，
 * 生成发送与转发时隙，并用真实轨迹做风险预览。
 */
export function RadioWorkspace({
  plan,
  time,
  seek,
}: {
  plan: ShowPlan;
  time: number;
  seek: (time: number) => void;
}) {
  const [config, setConfig] = useState<ControlConfig>(defaultConfig);
  const [settings, setSettings] = useState<CommandSettings>(defaultCommandSettings);
  const [selected, setSelected] = useState<string | null>(null);
  const [minimum, setMinimum] = useState(2.4);

  const commands = useMemo(() => makeCommands(plan, config, settings), [plan, config, settings]);
  const built = useMemo(() => buildSchedule(plan, config, commands), [plan, config, commands]);
  // 路径或时刻改变后按新几何重查时隙：调度结果与几何签名一致时无需重查
  const geometry = useMemo(
    () => plan.legs.map((leg) => `${leg.start}:${leg.duration}`).join("|"),
    [plan.legs],
  );
  const checked = useMemo(() => recheck(built.schedule, plan), [built.schedule, plan, geometry]);
  const schedule = checked.schedule;
  const flight = useMemo(() => actualFlight(plan, schedule), [plan, schedule]);
  const risk = useMemo(() => riskPreview(plan, flight, minimum), [plan, flight, minimum]);

  const positions = useMemo(() => {
    if (time <= 0) return Array.from({ length: plan.count }, (_, aircraft) => nominalAt(plan, 0, aircraft));
    return Array.from({ length: plan.count }, (_, aircraft) => flight.at(aircraft, Math.min(time, flight.total)));
  }, [plan, time, flight]);

  // 画布只画当前时刻正在发射的时隙（同一频段并行数即空间复用）
  const activeSlots = useMemo(
    () =>
      schedule.slots.filter(
        (slot) => slot.hops.length && slot.start <= time && slot.hops[slot.hops.length - 1].arrival >= time,
      ),
    [schedule.slots, time],
  );
  const slotDeadline = schedule.legs[0]?.deadline ?? 0;
  const selectedLeg = schedule.slots.find((slot) => slot.commandId === selected)?.legIndex ?? 0;
  const leg = schedule.legs[selectedLeg];
  const legSlots = schedule.slots.filter((slot) => slot.legIndex === selectedLeg);
  const bandsInUse = config.ground.allowedBandIds;

  useEffect(() => {
    if (!selected && schedule.slots.length) setSelected(schedule.slots[0].commandId);
  }, [selected, schedule.slots]);

  return (
    <div className="radio-workspace">
      <div className="radio-toolbar">
        <span className="mono">
          控制时隙 {schedule.slots.length} · 重查 {checked.rechecked} 条 · 改路后失效 {checked.broken.length} 条
        </span>
        <span className="mono">
          按时 {schedule.onTime} · 迟到 {schedule.late} · 未达 {schedule.failed} · 展示时刻 {time.toFixed(1)} s
        </span>
      </div>
      <div className="radio-body">
        <div className="radio-config">
          <RadioPanel
            ground={config.ground}
            power={config.ground.powerDbm}
            gain={config.ground.antennaGainDbi}
            beamwidth={config.ground.beamwidthDeg}
            azimuth={config.ground.azimuthDeg}
            elevation={config.ground.elevationDeg}
            field={config.ground.fieldOfRegardDeg}
            bands={config.ground.allowedBandIds}
            onBands={(bandIds) => setConfig((current) => ({ ...current, ground: { ...current.ground, allowedBandIds: bandIds } }))}
            onGround={(next) => setConfig((current) => ({ ...current, ground: { ...current.ground, ...next } }))}
            sendWindow={config.sendWindowSec}
            relayEvery={config.aircraft.relayEvery}
            onWindow={(value) => setConfig((current) => ({ ...current, sendWindowSec: value }))}
            onRelayEvery={(value) => setConfig((current) => ({ ...current, aircraft: { ...current.aircraft, relayEvery: value } }))}
          />
          <MessagePanel settings={settings} onChange={setSettings} legCount={plan.legs.length} />
        </div>
        <div className="radio-stage">
          <ChannelCanvas
            positions={positions}
            config={config}
            slots={activeSlots}
            time={time}
            selected={selected}
            onSelect={setSelected}
          />
          <div className="leg-switch">
            {schedule.legs.map((entry) => (
              <button
                key={entry.legIndex}
                aria-pressed={selectedLeg === entry.legIndex}
                onClick={() => {
                  setSelected(schedule.slots.find((slot) => slot.legIndex === entry.legIndex)?.commandId ?? selected);
                  seek(Math.max(0, entry.windowStart));
                }}
              >
                第 {entry.legIndex + 1} 段
                <span className={`mono ${entry.failed ? "warning" : ""}`}>
                  {entry.onTime}/{entry.direct + entry.relayed}
                </span>
              </button>
            ))}
          </div>
          <LegTimeline
            slots={legSlots}
            config={config}
            deadline={leg?.deadline ?? 0}
            windowStart={leg?.windowStart ?? 0}
            bandIds={bandsInUse}
            selected={selected}
            onSelect={(commandId) => {
              setSelected(commandId);
              const slot = schedule.slots.find((entry) => entry.commandId === commandId);
              if (slot) seek(Math.max(0, slot.start - 0.4));
            }}
          />
          <p className="mono leg-note">
            当前段截止 {slotDeadline.toFixed(1)} s；点击色块跳到该时隙前 0.4 s。
          </p>
        </div>
        <div className="radio-side">
          <LinkPanel schedule={schedule} minimum={minimum} onMinimum={setMinimum} selected={selected} />
          <DeviationPanel plan={plan} flight={flight} time={time} seek={seek} />
        </div>
      </div>
      <div className="radio-lower">
        <SlotPanel
          schedule={schedule}
          risk={risk}
          selected={selected}
          onSelect={(commandId) => {
            setSelected(commandId);
            const slot = schedule.slots.find((entry) => entry.commandId === commandId);
            if (slot) seek(Math.max(0, slot.start - 0.4));
          }}
          seek={seek}
          onDownload={() => downloadControlBundle(plan, schedule, flight, risk)}
        />
      </div>
    </div>
  );
}

function MessagePanel({
  settings,
  onChange,
  legCount,
}: {
  settings: CommandSettings;
  onChange: (next: CommandSettings) => void;
  legCount: number;
}) {
  return (
    <section>
      <h2>
        控制消息
        <span className="mono">逐段</span>
      </h2>
      <div className="message-grid">
        {Array.from({ length: legCount }, (_, legIndex) => (
          <div key={legIndex} className="message-row">
            <strong>段 {legIndex + 1}</strong>
            <label>
              大小 bit
              <input
                aria-label={`第 ${legIndex + 1} 段消息大小`}
                type="number"
                min={256}
                max={65536}
                step={256}
                value={settings.bitsPerLeg[legIndex] ?? 0}
                onChange={(event) =>
                  onChange({
                    ...settings,
                    bitsPerLeg: pad(settings.bitsPerLeg, legIndex, Math.max(256, +event.target.value), legCount),
                  })
                }
              />
            </label>
            <label>
              提前量 s
              <input
                aria-label={`第 ${legIndex + 1} 段提前量`}
                type="number"
                min={-6}
                max={6}
                step={0.1}
                value={settings.leadSecPerLeg[legIndex] ?? 0}
                onChange={(event) =>
                  onChange({
                    ...settings,
                    leadSecPerLeg: pad(settings.leadSecPerLeg, legIndex, clamp(+event.target.value, -6, 6), legCount),
                  })
                }
              />
            </label>
            <label>
              截止偏移 s
              <input
                aria-label={`第 ${legIndex + 1} 段截止偏移`}
                type="number"
                min={-2}
                max={6}
                step={0.1}
                value={settings.deadlineOffsetPerLeg[legIndex] ?? 0}
                onChange={(event) =>
                  onChange({
                    ...settings,
                    deadlineOffsetPerLeg: pad(settings.deadlineOffsetPerLeg, legIndex, clamp(+event.target.value, -2, 6), legCount),
                  })
                }
              />
            </label>
          </div>
        ))}
      </div>
    </section>
  );
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

function pad(list: number[], index: number, value: number, length: number) {
  const next = Array.from({ length }, (_, i) => list[i] ?? 0);
  next[index] = value;
  return next;
}
