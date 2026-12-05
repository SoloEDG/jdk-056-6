import type { GroundStation } from "../../../shared/control";

/**
 * 地面站与飞机电台参数输入。
 * 天线方向由方位角/仰角/电扫视场决定，频段由允许列表决定。
 */
export function RadioPanel({
  ground,
  power,
  gain,
  beamwidth,
  azimuth,
  elevation,
  field,
  onGround,
  sendWindow,
  relayEvery,
  onWindow,
  onRelayEvery,
  bands,
  onBands,
}: {
  ground: GroundStation;
  power: number;
  gain: number;
  beamwidth: number;
  azimuth: number;
  elevation: number;
  field: number;
  onGround: (next: Partial<GroundStation>) => void;
  bands: string[];
  onBands: (bandIds: string[]) => void;
  sendWindow: number;
  relayEvery: number;
  onWindow: (value: number) => void;
  onRelayEvery: (value: number) => void;
}) {
  return (
    <section>
      <h2>
        地面站与电台
        <span className="mono">GS-01</span>
      </h2>
      <label>
        发射功率 <output>{power} dBm</output>
        <input
          aria-label="地面发射功率"
          type="range"
          min={10}
          max={40}
          value={power}
          onChange={(event) => onGround({ powerDbm: +event.target.value })}
        />
      </label>
      <label>
        天线增益 <output>{gain} dBi</output>
        <input
          aria-label="地面天线增益"
          type="range"
          min={4}
          max={18}
          value={gain}
          onChange={(event) => onGround({ antennaGainDbi: +event.target.value })}
        />
      </label>
      <label>
        波束宽度 <output>{beamwidth}°</output>
        <input
          aria-label="地面波束宽度"
          type="range"
          min={6}
          max={40}
          value={beamwidth}
          onChange={(event) => onGround({ beamwidthDeg: +event.target.value })}
        />
      </label>
      <div className="timing-fields">
        <label>
          方位角°
          <input
            aria-label="发射方位角"
            type="number"
            min={-45}
            max={45}
            value={azimuth}
            onChange={(event) => onGround({ azimuthDeg: +event.target.value })}
          />
        </label>
        <label>
          仰角°
          <input
            aria-label="发射仰角"
            type="number"
            min={5}
            max={60}
            value={elevation}
            onChange={(event) => onGround({ elevationDeg: +event.target.value })}
          />
        </label>
      </div>
      <label>
        电扫视场半角 <output>±{field}°</output>
        <input
          aria-label="电扫视场半角"
          type="range"
          min={2}
          max={30}
          value={field}
          onChange={(event) => onGround({ fieldOfRegardDeg: +event.target.value })}
        />
      </label>
      <div className="timing-fields">
        <label>
          发送窗口 s
          <input
            aria-label="发送窗口"
            type="number"
            min={1}
            max={10}
            step={0.1}
            value={sendWindow}
            onChange={(event) => onWindow(Math.max(1, +event.target.value))}
          />
        </label>
        <label>
          中继间隔 架
          <input
            aria-label="中继机间隔"
            type="number"
            min={2}
            max={10}
            value={relayEvery}
            onChange={(event) => onRelayEvery(Math.max(2, +event.target.value))}
          />
        </label>
      </div>
      <div className="check-row">
        <span>允许频段</span>
        {(["low", "mid", "high"] as const).map((id) => (
          <label key={id} className="check">
            <input
              type="checkbox"
              checked={bands.includes(id)}
              onChange={(event) =>
                onBands(
                  event.target.checked
                    ? [...bands, id]
                    : bands.filter((band) => band !== id).length
                      ? bands.filter((band) => band !== id)
                      : bands,
                )
              }
            />
            {id === "low" ? "UHF" : id === "mid" ? "L 段" : "C 段"}
          </label>
        ))}
      </div>
      <p>方位/仰角决定主瓣指向；电扫视场外的目标只能靠机载电台转发。</p>
    </section>
  );
}
