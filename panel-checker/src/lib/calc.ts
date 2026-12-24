import { IntervalDatum, LoadEntry, PanelInputs, PanelVerdict } from '../types';
import { isRemovalLoadType } from './loadRules';

export function effectiveDemandFactorPercent(
  load: Pick<LoadEntry, 'demandFactorPercent' | 'loadManagedZero'>
): number {
  if (load.loadManagedZero) {
    return 0;
  }
  const factor = load.demandFactorPercent;
  if (typeof factor !== 'number' || !Number.isFinite(factor)) {
    return 100;
  }
  return Math.max(0, Math.min(200, factor));
}

export function signedLoadBaseAmps(load: Pick<LoadEntry, 'amps' | 'loadType'>): number {
  if (!Number.isFinite(load.amps)) {
    return 0;
  }
  if (isRemovalLoadType(load.loadType)) {
    return -Math.abs(load.amps);
  }
  return load.amps;
}

export function effectiveLoadAmps(
  load: Pick<LoadEntry, 'amps' | 'loadType' | 'demandFactorPercent' | 'loadManagedZero'>
): number {
  if (load.loadManagedZero) {
    return 0;
  }
  return signedLoadBaseAmps(load) * (effectiveDemandFactorPercent(load) / 100);
}

export function diversifiedLoad(loads: LoadEntry[]): number {
  return loads.reduce((sum, load) => sum + effectiveLoadAmps(load), 0);
}

export interface PanelCalculationSummary {
  baselineDemandAmps: number;
  rawExistingAmps: number;
  effectiveAdjustmentPercent: number;
  adjustedExistingAmps: number;
  evaluatedExistingAmps: number;
  demandFloorApplied: boolean;
  proposedLoadsAmps: number;
  totalAugmentedAmps: number;
  totalAugmentedKw: number;
  limitingBreakerAmps: number;
  effectiveBreakerPercent: number;
  effectiveCapacityAmps: number;
  effectiveCapacityKw: number;
  availableMarginAmps: number;
  utilizationPercent: number;
  serviceUpgradeNeeded: boolean;
  verdict: PanelVerdict;
}

export function computePanelSummary(inputs: PanelInputs, demandAmps: number): PanelCalculationSummary {
  const rawExistingAmps = diversifiedLoad(inputs.existingLoads);
  const effectiveAdjustmentPercent = inputs.existingAdjustmentEnabled ? inputs.existingAdjustmentPercent : 100;
  const adjustedExistingAmps = rawExistingAmps * (effectiveAdjustmentPercent / 100);
  const evaluatedExistingAmps = Math.max(adjustedExistingAmps, demandAmps);
  const demandFloorApplied = evaluatedExistingAmps - adjustedExistingAmps > 1e-9;
  const proposedLoadsAmps = diversifiedLoad(inputs.newLoads);
  // Clamp total augmented service demand at 0 A so removed-load credits cannot produce negative service demand.
  const totalAugmentedAmps = Math.max(0, evaluatedExistingAmps + proposedLoadsAmps);
  const limitingBreakerAmps = Math.min(inputs.mainBreaker, inputs.serviceRating);
  const effectiveBreakerPercent = inputs.breakerLoadingEnabled ? inputs.breakerLoadingPercent : 100;
  const effectiveCapacityAmps = limitingBreakerAmps * (effectiveBreakerPercent / 100);
  const availableMarginAmps = effectiveCapacityAmps - totalAugmentedAmps;
  const utilizationPercent =
    effectiveCapacityAmps > 0 ? (totalAugmentedAmps / effectiveCapacityAmps) * 100 : totalAugmentedAmps > 0 ? 100 : 0;

  let status: PanelVerdict['status'] = 'OK';
  let message = 'Demand appears to be within the main breaker allowance.';

  const serviceUpgradeNeeded = inputs.mainBreaker > inputs.serviceRating;

  if (serviceUpgradeNeeded) {
    status = 'Upgrade';
    message = 'Service size increase required to match the main breaker rating.';
  }

  if (availableMarginAmps < 0 && !serviceUpgradeNeeded) {
    status = 'Upgrade';
    message = 'Calculated load exceeds the effective main breaker capacity; consider an upgrade.';
  }

  const verdict: PanelVerdict = {
    diversifiedLoad: totalAugmentedAmps,
    availableMargin: availableMarginAmps,
    status,
    message,
    proposedLoads: inputs.newLoads.map((load: LoadEntry) => ({
      name: load.name,
      amps: load.amps,
      continuous: load.continuous,
      loadType: load.loadType,
      inputValue: load.inputValue,
      inputUnit: load.inputUnit,
      demandFactorPercent: effectiveDemandFactorPercent(load),
      loadManagedZero: Boolean(load.loadManagedZero),
      notes: load.notes
    }))
  };

  return {
    baselineDemandAmps: demandAmps,
    rawExistingAmps,
    effectiveAdjustmentPercent,
    adjustedExistingAmps,
    evaluatedExistingAmps,
    demandFloorApplied,
    proposedLoadsAmps,
    totalAugmentedAmps,
    totalAugmentedKw: (totalAugmentedAmps * inputs.voltage) / 1000,
    limitingBreakerAmps,
    effectiveBreakerPercent,
    effectiveCapacityAmps,
    effectiveCapacityKw: (effectiveCapacityAmps * inputs.voltage) / 1000,
    availableMarginAmps,
    utilizationPercent,
    serviceUpgradeNeeded,
    verdict
  };
}

export function calculateVerdict(inputs: PanelInputs, demandAmps: number): PanelVerdict {
  return computePanelSummary(inputs, demandAmps).verdict;
}

export function provenDemandAmps(records: IntervalDatum[]): number {
  if (!records.length) return 0;
  let peak = 0;
  for (let i = 0; i < records.length; i += 1) {
    if (records[i].amps > peak) {
      peak = records[i].amps;
    }
  }
  return peak;
}

export function defaultPanelInputs(): PanelInputs {
  return {
    serviceRating: 100,
    mainBreaker: 100,
    breakerLoadingEnabled: true,
    breakerLoadingPercent: 80,
    busRating: 225,
    voltage: 240,
    existingLoads: [],
    newLoads: [],
    existingAdjustmentEnabled: false,
    existingAdjustmentPercent: 125
  };
}
