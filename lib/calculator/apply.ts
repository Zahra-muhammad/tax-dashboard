/**
 * Puts the tax figures from `tax_rules` (lib/calculator/rules.ts) into the calculator engine.
 *
 * The engine reads one shared settings object. In the browser there is one calculator per
 * page, so the page applies its settings before it calculates. On the server, requests share
 * the engine, so `withCalculatorSettings` applies them, runs the (synchronous) calculation and
 * puts the built-in values back straight after; nothing else can run in between.
 */
import { setLateFilingRule } from "@/lib/calculator/engine/deadlines";
import { applySettings, resetSettings } from "@/lib/calculator/engine/settings";
import type { CalculatorSettings } from "./rules";

/** Use these settings from now on (null = the engine's built-in values). */
export function applyCalculatorSettings(settings: CalculatorSettings | null): void {
  resetSettings();
  setLateFilingRule(undefined);
  if (!settings) return;
  applySettings(settings.values);
  setLateFilingRule(settings.lateFilingRule);
}

/** Runs `fn` with these settings, then goes back to the built-in values. `fn` must be synchronous. */
export function withCalculatorSettings<T>(settings: CalculatorSettings, fn: () => T): T {
  applyCalculatorSettings(settings);
  try {
    const result = fn();
    if (result instanceof Promise) throw new Error("withCalculatorSettings needs a synchronous function.");
    return result;
  } finally {
    applyCalculatorSettings(null);
  }
}
