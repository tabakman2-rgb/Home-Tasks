// Pulse Duo v7.0.9
import './v65-preinit.js?v=7.0.9';
import './app.js';
import { applyV65Hardening } from './v65-hardening.js?v=7.0.9';
import { applyV70TurboCore } from './v70-turbo-core.js?v=7.0.9';
if (window.app) {
applyV65Hardening(window.app);
applyV70TurboCore(window.app);
}
