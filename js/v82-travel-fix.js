// Pulse Duo v8.3.1 — Backward-Compatibility Bridge (routes cleanly to split Turbo-Boot modules)
import { applyV83BootGuard, ensureTravelUILoaded } from './v82-ios-guard.js';
export function applyV82TravelFix(app) {
  applyV83BootGuard(app);
  return ensureTravelUILoaded(app);
}
