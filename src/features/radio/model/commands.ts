import type { ShowPlan, Vec3 } from "../../../shared/document";
import type { CommandSettings, ControlCommand, ControlConfig } from "../../../shared/control";
import { bezier } from "../../paths";
import { shapePoints } from "../../formations";

/**
 * 把每段转场拆成逐机控制消息。最迟生效时刻 = 该段开始，
 * 飞机须在此刻前拿到新航向，否则继续执行旧指令。
 */
export function makeCommands(plan: ShowPlan, config: ControlConfig, settings: CommandSettings): ControlCommand[] {
  return plan.legs.flatMap((leg, legIndex) =>
    Array.from({ length: plan.count }, (_, aircraft) => {
      const override = settings.overrides[`${legIndex}:${aircraft}`];
      const bits = Math.max(1, override?.bits ?? settings.bitsPerLeg[legIndex] ?? 2048);
      const leadSec = override?.leadSec ?? settings.leadSecPerLeg[legIndex] ?? 0;
      const lead = Math.min(config.sendWindowSec, leadSec > 0 ? leadSec : config.sendWindowSec / 2);
      const offset = override?.deadlineOffset ?? settings.deadlineOffsetPerLeg[legIndex] ?? 0;
      const deadline = Math.max(0, leg.start + offset);
      return {
        id: `L${legIndex}-A${aircraft}`,
        legIndex,
        aircraft,
        bits,
        deadline,
        windowStart: Math.max(0, deadline - lead),
      };
    }),
  );
}

/** 名义航迹：飞机完全按计划执行时的位置，发送时隙的空间关系以此为准。 */
export function nominalPositions(plan: ShowPlan, time: number): Vec3[] {
  const moving = plan.legs.find((leg) => time >= leg.start && time < leg.end);
  if (moving) {
    const progress = (time - moving.start) / moving.duration;
    return moving.paths.map((path) => bezier(path, progress));
  }
  const arrived = plan.legs.filter((leg) => time >= leg.end).at(-1);
  const formation = plan.formations.find((item) => item.id === (arrived?.to ?? plan.formations[0].id))!;
  return shapePoints(formation, plan.count);
}

export function nominalAt(plan: ShowPlan, time: number, aircraft: number): Vec3 {
  const positions = nominalPositions(plan, Math.max(0, time));
  return positions[Math.min(aircraft, plan.count - 1)];
}
