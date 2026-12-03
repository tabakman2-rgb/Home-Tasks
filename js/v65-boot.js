// Pulse Duo v6.8.2 Entrypoint — Deterministic Load Order
import './v65-preinit.js';
import './app.js';
import { applyV65Hardening } from './v65-hardening.js';

if (window.app) {
  applyV65Hardening(window.app);
}
