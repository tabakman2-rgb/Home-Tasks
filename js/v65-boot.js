// Pulse Duo v7.0.5
import './v65-preinit.js';
import './app.js';
import { applyV65Hardening } from './v65-hardening.js';
import { applyV70TurboCore } from './v70-turbo-core.js';
if (window.app) {
applyV65Hardening(window.app);
applyV70TurboCore(window.app);
}
