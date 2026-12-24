import { IntervalDatum, IntervalUnit } from '../types';

export const VOLTAGE_DEFAULT: 120 | 208 | 240 = 240;

function resolveVoltage(voltage: number): number {
  return Number.isFinite(voltage) && voltage > 0 ? voltage : VOLTAGE_DEFAULT;
}

/**
 * Formats amperage with half-away-from-zero rounding so exact decimal midpoints such as
 * 68.05 A (represented as 68.049999999999997 in IEEE-754) display as "68.1" instead of "68.0".
 */
export function formatAmps(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) {
    return (0).toFixed(decimals);
  }
  const factor = 10 ** decimals;
  const sign = value < 0 ? -1 : 1;
  const rounded = (sign * Math.floor(Math.abs(value) * factor + 0.5 + 1e-9)) / factor;
  const normalized = Object.is(rounded, -0) || Math.abs(rounded) < 0.5 / factor ? 0 : rounded;
  return normalized.toFixed(decimals);
}

export function convertToAmps(
  value: number,
  unit: IntervalUnit,
  voltage: number,
  intervalMinutes: number
): number {
  if (unit === 'Amps') {
    return value;
  }

  const effectiveVoltage = resolveVoltage(voltage);

  if (unit === 'kW') {
    return (value * 1000) / effectiveVoltage;
  }

  // kWh per interval -> average kW in that window.
  const hours = intervalMinutes / 60;
  const averageKW = value / hours;
  return (averageKW * 1000) / effectiveVoltage;
}

export function toIntervalDatum(
  timestamp: Date,
  value: number,
  unit: IntervalUnit,
  voltage: number,
  intervalMinutes: number
): IntervalDatum {
  const effectiveVoltage = resolveVoltage(voltage);
  return {
    timestamp,
    value,
    unit,
    amps: convertToAmps(value, unit, effectiveVoltage, intervalMinutes),
    voltage: effectiveVoltage,
    intervalMinutes
  };
}

export function convertToKwh(value: number, unit: IntervalUnit, voltage: number, intervalMinutes: number): number {
  if (unit === 'kWh') {
    return value;
  }

  if (unit === 'kW') {
    return value * (intervalMinutes / 60);
  }

  const kw = (value * resolveVoltage(voltage)) / 1000;
  return kw * (intervalMinutes / 60);
}
