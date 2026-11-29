// ui.js — the DOM around the canvas: the top toolbar, the left scene
// panel, and the bottom status bar. It builds the buttons from the tool
// and scene lists so the two never drift apart, and it owns the result
// message line. It never touches physics.

import { TOOLS } from './tools.js';
import { SCENES } from './scenes.js';
import { GRAVITY_LABELS } from './world.js';

/** Crisp inline SVG mini-icons for every build tool (no external assets). */
const TOOL_ICONS = {
  grab: '<svg class="tool-icon" viewBox="0 0 16 16"><path fill="currentColor" d="M6 2v6H4.5a1 1 0 0 0-1 1v1.5L6.5 14h5l1.5-5V6a1 1 0 0 0-2 0V5a1 1 0 0 0-2 0V4a1 1 0 0 0-2 0V2a1 1 0 0 0-1 0z"/></svg>',
  box: '<svg class="tool-icon" viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12" rx="1.5" fill="#c98f4e" stroke="#5a3816" stroke-width="1.5"/><path d="M4 6h8M4 10h8" stroke="#7d4f20" stroke-width="1"/></svg>',
  plank: '<svg class="tool-icon" viewBox="0 0 16 16"><rect x="1" y="5.5" width="14" height="5" rx="1" fill="#d9a860" stroke="#5a3816" stroke-width="1.4"/></svg>',
  ball: '<svg class="tool-icon" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="#e2574c" stroke="#6e211b" stroke-width="1.4"/><circle cx="6" cy="6" r="1.6" fill="rgba(255,255,255,0.5)"/></svg>',
  wheel: '<svg class="tool-icon" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="#3a3f47" stroke="#1e2228" stroke-width="1.4"/><circle cx="8" cy="8" r="2.8" fill="#c8ccd4"/></svg>',
  motor: '<svg class="tool-icon" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="#4a7fb5" stroke="#23415e" stroke-width="1.4"/><circle cx="8" cy="8" r="2.8" fill="#c8ccd4"/><circle cx="8" cy="8" r="1.3" fill="#ffd166"/></svg>',
  rope: '<svg class="tool-icon" viewBox="0 0 16 16"><circle cx="8" cy="2.5" r="2" fill="#8a6238"/><path d="M8 4.5 Q11 8 8 11 Q6 13 8 15" fill="none" stroke="#a9803e" stroke-width="2" stroke-linecap="round"/></svg>',
  pin: '<svg class="tool-icon" viewBox="0 0 16 16"><circle cx="8" cy="8" r="5" fill="#8a94a6" stroke="#3e4652" stroke-width="1.5"/><circle cx="8" cy="8" r="2" fill="#4b5360"/></svg>',
  spring: '<svg class="tool-icon" viewBox="0 0 16 16"><path d="M2 8 L4 4 L6.5 12 L9.5 4 L12 12 L14 8" fill="none" stroke="#599142" stroke-width="2" stroke-linejoin="round"/></svg>',
  wrecker: '<svg class="tool-icon" viewBox="0 0 16 16"><line x1="8" y1="1" x2="8" y2="7" stroke="#8a6238" stroke-width="1.6"/><circle cx="8" cy="10.5" r="4.5" fill="#5b6470" stroke="#2c3138" stroke-width="1.3"/><circle cx="6.5" cy="9" r="1.1" fill="rgba(255,255,255,0.45)"/></svg>',
  erase: '<svg class="tool-icon" viewBox="0 0 16 16"><path d="M3 10 L9 4 L13 8 L8 13 H4 Z" fill="#e89a94" stroke="#6e2e2a" stroke-width="1.3"/></svg>',
  freeze: '<svg class="tool-icon" viewBox="0 0 16 16"><path d="M8 2v12M2 8h12M4 4l8 8M12 4l-8 8" stroke="#4b8be0" stroke-width="1.6" stroke-linecap="round"/></svg>',
};

/**
 * Build the toolbar, scene panel and status bar.
 * callbacks: {onTool(id), onScene(id), onPause(), onGravity(), onReset(),
 *             onClear(), onMute(muted)}
 * Returns handles for updating the status bar.
 */
export function buildUI(callbacks) {
  const toolbar = document.getElementById('toolbar');
  const sceneList = document.getElementById('scene-list');
  const status = document.getElementById('status');
  const result = document.getElementById('result');
  const hint = document.getElementById('hint');

  const toolButtons = new Map();
  for (const tool of TOOLS) {
    const btn = document.createElement('button');
    btn.className = 'tool-btn';
    btn.dataset.tool = tool.id;
    btn.title = `${tool.name} (${tool.key}) — ${tool.hint}`;
    const icon = TOOL_ICONS[tool.id] || '';
    btn.innerHTML = `<span class="tool-key">${tool.key}</span>${icon}<span>${tool.name}</span>`;
    btn.addEventListener('click', () => callbacks.onTool(tool.id));
    toolbar.appendChild(btn);
    toolButtons.set(tool.id, btn);
  }

  const sep = document.createElement('span');
  sep.className = 'toolbar-sep';
  toolbar.appendChild(sep);

  const actionDefs = [
    { id: 'pause', label: 'Pause', key: 'Space', fn: () => callbacks.onPause() },
    { id: 'gravity', label: 'Gravity', key: 'G', fn: () => callbacks.onGravity() },
    { id: 'reset', label: 'Reset', key: 'R', fn: () => callbacks.onReset() },
    { id: 'clear', label: 'Clear', key: 'C', fn: () => callbacks.onClear() },
    { id: 'mute', label: 'Sound', key: 'M', fn: () => callbacks.onMute() },
  ];
  for (const def of actionDefs) {
    const btn = document.createElement('button');
    btn.className = 'tool-btn action-btn';
    btn.id = `action-${def.id}`;
    btn.title = `${def.label} (${def.key})`;
    btn.innerHTML = `<span class="tool-key">${def.key}</span> ${def.label}`;
    btn.addEventListener('click', def.fn);
    toolbar.appendChild(btn);
  }

  const sceneButtons = new Map();
  for (const scene of SCENES) {
    const btn = document.createElement('button');
    btn.className = 'scene-btn';
    btn.dataset.scene = scene.id;
    btn.innerHTML = `<strong>${scene.name}</strong><span>${scene.hint}</span>`;
    btn.addEventListener('click', () => callbacks.onScene(scene.id));
    sceneList.appendChild(btn);
    sceneButtons.set(scene.id, btn);
  }

  function setActiveTool(id) {
    for (const [tid, btn] of toolButtons) {
      btn.classList.toggle('active', tid === id);
    }
    const tool = TOOLS.find((t) => t.id === id);
    if (tool && hint) hint.textContent = tool.hint;
  }

  function setActiveScene(id) {
    for (const [sid, btn] of sceneButtons) {
      btn.classList.toggle('active', sid === id);
    }
  }

  function setPaused(paused) {
    const btn = document.getElementById('action-pause');
    if (btn) btn.textContent = paused ? '▶ Resume' : '❚❚ Pause';
  }

  function setMuted(muted) {
    const btn = document.getElementById('action-mute');
    if (btn) btn.textContent = muted ? 'Sound off' : 'Sound on';
  }

  /** status: {parts, fps, gravity, paused, knocked, targetTotal} */
  function updateStatus(s) {
    if (!status) return;
    const bits = [
      `${s.parts} parts`,
      `${s.fps} FPS`,
      `Gravity: ${GRAVITY_LABELS[s.gravity] || s.gravity}`,
      s.paused ? 'Paused' : 'Running',
    ];
    if (s.targetTotal > 0) bits.push(`Targets: ${s.knocked}/${s.targetTotal}`);
    status.textContent = bits.join('  ·  ');
  }

  function showResult(text) {
    if (result) result.textContent = text || '';
  }

  return { setActiveTool, setActiveScene, setPaused, setMuted, updateStatus, showResult };
}
