// Pulse Duo v7.4.0
import './v65-preinit.js?v=7.4.0';
import './app.js';
import { applyV65Hardening } from './v65-hardening.js?v=7.4.0';
import { applyV70TurboCore } from './v70-turbo-core.js?v=7.4.0';
import { applyV72Upgrade } from './v72-parallel-backend.js?v=7.4.0';
import { applyV74CalendarTurbo } from './v74-calendar-turbo.js?v=7.4.0';
if (window.app) {
  applyV65Hardening(window.app);
  applyV70TurboCore(window.app);
  applyV72Upgrade(window.app);
  applyV74CalendarTurbo(window.app);
}
