"use client";

import { useState, useEffect } from "react";
import type { Placement } from "@/lib/world-engine/chunk-utils";
import {
  INFRASTRUCTURE_LIMITS,
  snapInfrastructurePosition,
  snapInfrastructureRotation,
} from "@/lib/world-assets/infrastructure-safety";

type Triple = [number, number, number];

interface Props {
  placement: Placement;
  gridSnap: boolean;
  onGridSnapChange: (value: boolean) => void;
  onApply: (
    candidate: Placement,
    align: boolean,
    duplicate: boolean
  ) => string | null;
}

export function InfrastructureTransformPanel({
  placement,
  gridSnap,
  onGridSnapChange,
  onApply,
}: Props) {
  const [position, setPosition] = useState(
    placement.position.map(String)
  );
  const [scale, setScale] = useState(
    placement.scale.map(String)
  );
  const [rotation, setRotation] = useState(
    String(Math.round(placement.rotation[1] * 180 / Math.PI * 100) / 100)
  );
  const [rotationSnap, setRotationSnap] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setPosition(placement.position.map(String));
    setScale(placement.scale.map(String));
    setRotation(String(
      Math.round(placement.rotation[1] * 180 / Math.PI * 100) / 100
    ));
    setNotice(null);
  }, [placement]);

  function apply(align = false, duplicate = false) {
    const values = [...position, ...scale, rotation];

    if (values.some(value =>
      !value.trim() || !Number.isFinite(Number(value))
    )) {
      setNotice("Enter valid numeric transformation values.");
      return;
    }

    const nextPosition = position.map(Number) as Triple;
    const nextScale = scale.map(Number) as Triple;

    if (gridSnap) {
      nextPosition[0] = snapInfrastructurePosition(nextPosition[0]);
      nextPosition[2] = snapInfrastructurePosition(nextPosition[2]);
    }

    if (duplicate) {
      nextPosition[0] += 2;
    }

    const radians = (Number(rotation) % 360) * Math.PI / 180;

    const yaw = rotationSnap
      ? snapInfrastructureRotation(radians)
      : ((radians % (2 * Math.PI)) + 2 * Math.PI) %
        (2 * Math.PI);

    const candidate: Placement = {
      ...placement,
      position: nextPosition,
      rotation: [0, yaw, 0],
      scale: nextScale,
    };

    setNotice(onApply(candidate, align, duplicate));
  }

  function fields(
    name: string,
    values: string[],
    setter: (values: string[]) => void,
    step: number,
    min: number,
    max: number
  ) {
    return (
      <fieldset className="world-studio-transform-fieldset">
        <legend>{name}</legend>
        <div className="world-studio-axis-grid">
          {["X", "Y", "Z"].map((axis, index) => (
            <label key={axis}>
              <span data-axis={axis}>{axis}</span>
              <input
                type="number"
                aria-label={`${name} ${axis}`}
                value={values[index]}
                step={step}
                min={name === "Position" && index === 1
                  ? INFRASTRUCTURE_LIMITS.minElevation : min}
                max={name === "Position" && index === 1
                  ? INFRASTRUCTURE_LIMITS.maxElevation : max}
                onChange={event => setter(values.map(
                  (value, i) => i === index
                    ? event.target.value : value
                ))}
              />
            </label>
          ))}
        </div>
      </fieldset>
    );
  }

  return (
    <div className="world-studio-transform">
      <div className="world-studio-free-label">
        FREE INFRASTRUCTURE
      </div>

      {fields("Position", position, setPosition, 0.1, -100, 100)}

      <fieldset className="world-studio-transform-fieldset">
        <legend>Horizontal rotation</legend>
        <label className="world-studio-rotation">
          <span data-axis="Y">Y</span>
          <input type="number"
            aria-label="Rotation in degrees"
            value={rotation}
            step={rotationSnap ? 15 : 1}
            onChange={event => setRotation(event.target.value)}
          />
          <span>degrees</span>
        </label>
        <div className="world-studio-transform-actions">
          <button type="button"
            onClick={() => setRotation(String(Number(rotation) - 15))}>
            Rotate -15°
          </button>
          <button type="button"
            onClick={() => setRotation(String(Number(rotation) + 15))}>
            Rotate +15°
          </button>
        </div>
      </fieldset>

      {fields(
        "Scale", scale, setScale, 0.05,
        INFRASTRUCTURE_LIMITS.minScale,
        INFRASTRUCTURE_LIMITS.maxScale
      )}

      <label className="world-studio-transform-toggle">
        <input type="checkbox" checked={gridSnap}
          onChange={event => onGridSnapChange(event.target.checked)}
        />
        Grid snapping · 1 unit
      </label>

      <label className="world-studio-transform-toggle">
        <input type="checkbox" checked={rotationSnap}
          onChange={event => setRotationSnap(event.target.checked)}
        />
        Rotation snapping · 15°
      </label>

      <button type="button"
        className="world-studio-transform-primary"
        onClick={() => apply()}>
        Apply Transform
      </button>

      <div className="world-studio-transform-actions">
        <button type="button" onClick={() => apply(true)}>
          Align to Terrain
        </button>
        <button type="button" onClick={() => apply(false, true)}>
          Duplicate
        </button>
        <button type="button" onClick={() => setRotation("0")}>
          Reset Rotation
        </button>
        <button type="button" onClick={() => setScale(["1", "1", "1"])}>
          Reset Scale
        </button>
      </div>

      {notice && (
        <div className="world-studio-transform-error" role="alert">
          {notice}
        </div>
      )}

      <p className="world-studio-transform-help">
        Apply changes before saving your world.
        Terrain alignment adjusts elevation without changing terrain geometry.
      </p>
    </div>
  );
}
