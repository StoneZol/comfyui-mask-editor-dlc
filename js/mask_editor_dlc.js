import { app } from "../../scripts/app.js";
import { normalizeColor, parseHistory, promoteColor, removeColor } from "./color_history.js";
import { hexToHsv, hsvToHex } from "./color_math.js";
import { sampleLayerColor } from "./canvas_sampler.js";

const STORAGE_KEY = "comfyui-mask-editor-dlc.recent-colors.v1";
const ROOT_SELECTOR = '[data-testid="mask-editor-root"]';
const COLOR_SELECTOR = 'input[type="color"]';

let history = readHistory();
let currentInput = null;
let inlineHistoryGrid = null;
let popupHistoryGrid = null;
let pickerButton = null;
let eyedropperButton = null;
let colorSection = null;
let picker = null;
let pickerHsv = null;
let pendingColor = null;
let updatingEditorColor = false;
let stopCanvasEyedropper = null;

function readHistory() {
  try {
    return parseHistory(localStorage.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
}

function saveHistory() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
  } catch (error) {
    console.warn("[Mask Editor DLC] Could not save color history", error);
  }
}

function rememberColor(value) {
  const next = promoteColor(history, value);
  if (next === history) return;
  history = next;
  saveHistory();
  renderHistory();
}

function forgetColor(value) {
  history = removeColor(history, value);
  saveHistory();
  renderHistory();
}

function setEditorColor(value, commit = true, fromHsv = false) {
  const color = normalizeColor(value);
  if (!color || !currentInput?.isConnected) return;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  if (setter) setter.call(currentInput, color);
  else currentInput.value = color;
  updatingEditorColor = true;
  currentInput.dispatchEvent(new Event("input", { bubbles: true }));
  if (commit) {
    currentInput.dispatchEvent(new Event("change", { bubbles: true }));
    rememberColor(color);
  }
  updatingEditorColor = false;
  if (picker) {
    if (!fromHsv) pickerHsv = hexToHsv(color);
    renderPicker(color);
  }
}

function renderHistory() {
  const selected = normalizeColor(currentInput?.value);
  for (const grid of [inlineHistoryGrid, popupHistoryGrid]) {
    if (!grid) continue;
    grid.replaceChildren();
    for (const color of history) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "medlc-swatch";
      button.style.backgroundColor = color;
      button.title = `${color} · ПКМ — удалить`;
      button.setAttribute("aria-label", `Выбрать цвет ${color}`);
      button.setAttribute("aria-pressed", String(color === selected));
      button.addEventListener("click", () => setEditorColor(color));
      button.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        event.stopPropagation();
        forgetColor(color);
      });
      grid.append(button);
    }
  }
}

function onNativeInput() {
  const color = normalizeColor(currentInput?.value);
  if (pickerButton && color) pickerButton.style.backgroundColor = color;
  if (picker && color && !updatingEditorColor) {
    updatePickerFromColor(color);
  }
}

function onNativeChange() {
  rememberColor(currentInput?.value);
}

function detach() {
  closePicker();
  stopCanvasEyedropper?.();
  currentInput?.removeEventListener("input", onNativeInput);
  currentInput?.removeEventListener("change", onNativeChange);
  currentInput?.removeEventListener("click", onOriginalClick, true);
  if (currentInput) currentInput.style.display = "";
  pickerButton?.remove();
  eyedropperButton?.remove();
  inlineHistoryGrid?.remove();
  colorSection?.classList.remove("medlc-color-section");
  currentInput = null;
  inlineHistoryGrid = null;
  popupHistoryGrid = null;
  pickerButton = null;
  eyedropperButton = null;
  colorSection = null;
  picker = null;
  pickerHsv = null;
  pendingColor = null;
}

function onOriginalClick(event) {
  event.preventDefault();
  if (!picker) openPicker();
}

function onColorHotkey(event) {
  if (event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
  if (event.code !== "KeyC" && event.key?.toLowerCase() !== "c") return;
  if (!currentInput?.isConnected || !pickerButton?.isConnected) return;
  const target = event.target;
  if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"]')) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  void pickScreenColor();
}

function pointInZone(zone, x, y) {
  if (!zone) return false;
  const bounds = zone.getBoundingClientRect();
  return x >= bounds.left && x < bounds.right && y >= bounds.top && y < bounds.bottom;
}

function sampleCanvasColor(clientX, clientY) {
  const root = document.querySelector(ROOT_SELECTOR);
  const zone = root?.querySelector('[data-testid="pointer-zone"]');
  if (!pointInZone(zone, clientX, clientY)) return null;
  const canvases = root.querySelectorAll("#maskEditorCanvasContainer canvas");
  return sampleLayerColor(canvases, clientX, clientY);
}

function closePicker() {
  if (!picker) return;
  if (pendingColor) setEditorColor(pendingColor, true, true);
  pendingColor = null;
  picker.remove();
  picker = null;
  pickerHsv = null;
  popupHistoryGrid = null;
  pickerButton?.setAttribute("aria-expanded", "false");
  document.removeEventListener("pointerdown", onOutsidePointer, true);
  document.removeEventListener("keydown", onPickerKey, true);
}

function onOutsidePointer(event) {
  if (!picker?.contains(event.target) && !pickerButton?.contains(event.target)) closePicker();
}

function onPickerKey(event) {
  if (event.key === "Escape") {
    event.stopPropagation();
    closePicker();
    pickerButton?.focus();
  } else if (picker?.contains(event.target)) {
    event.stopPropagation();
  }
}

function startCanvasEyedropper() {
  stopCanvasEyedropper?.();
  const root = document.querySelector(ROOT_SELECTOR);
  const zone = root?.querySelector('[data-testid="pointer-zone"]');
  if (!zone) return;
  root.classList.add("medlc-sampling");
  const stop = () => {
    root.classList.remove("medlc-sampling");
    document.removeEventListener("pointerdown", sample, true);
    document.removeEventListener("keydown", onKey, true);
    stopCanvasEyedropper = null;
  };
  const onKey = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      stop();
    }
  };
  const sample = (event) => {
    if (!pointInZone(zone, event.clientX, event.clientY)) {
      stop();
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    const color = sampleCanvasColor(event.clientX, event.clientY);
    stop();
    if (color) setEditorColor(color);
  };
  stopCanvasEyedropper = stop;
  document.addEventListener("pointerdown", sample, true);
  document.addEventListener("keydown", onKey, true);
}

function updatePickerFromColor(color) {
  if (!picker) return;
  pickerHsv = hexToHsv(color);
  renderPicker(color);
}

function renderPicker(color) {
  if (!picker) return;
  const plane = picker.querySelector(".medlc-plane");
  const cursor = picker.querySelector(".medlc-plane-cursor");
  const hue = picker.querySelector(".medlc-hue");
  const preview = picker.querySelector(".medlc-preview");
  const field = picker.querySelector(".medlc-picker-hex");
  plane.style.backgroundColor = `hsl(${pickerHsv.h} 100% 50%)`;
  cursor.style.left = `${pickerHsv.s * 100}%`;
  cursor.style.top = `${(1 - pickerHsv.v) * 100}%`;
  hue.value = String(Math.round(pickerHsv.h));
  preview.style.backgroundColor = color;
  if (document.activeElement !== field) field.value = color;
}

function previewHsv(commit = false) {
  const color = hsvToHex(pickerHsv);
  pendingColor = commit ? null : color;
  setEditorColor(color, commit, true);
}

function openPicker() {
  if (!pickerButton || !currentInput) return;
  if (picker) {
    closePicker();
    return;
  }
  const popup = document.createElement("div");
  popup.className = "medlc-picker";
  popup.setAttribute("role", "dialog");
  popup.setAttribute("aria-label", "Выбор цвета кисти");

  const plane = document.createElement("div");
  plane.className = "medlc-plane";
  plane.setAttribute("role", "slider");
  plane.setAttribute("aria-label", "Насыщенность и яркость");
  plane.tabIndex = 0;
  const cursor = document.createElement("span");
  cursor.className = "medlc-plane-cursor";
  plane.append(cursor);
  const moveOnPlane = (event) => {
    const bounds = plane.getBoundingClientRect();
    pickerHsv.s = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
    pickerHsv.v = 1 - Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height));
    previewHsv();
  };
  plane.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    plane.setPointerCapture(event.pointerId);
    moveOnPlane(event);
  });
  plane.addEventListener("pointermove", (event) => {
    if (plane.hasPointerCapture(event.pointerId)) moveOnPlane(event);
  });
  plane.addEventListener("pointerup", (event) => {
    if (plane.hasPointerCapture(event.pointerId)) {
      moveOnPlane(event);
      plane.releasePointerCapture(event.pointerId);
      previewHsv(true);
    }
  });
  plane.addEventListener("keydown", (event) => {
    const step = event.shiftKey ? 0.1 : 0.01;
    if (event.key === "ArrowLeft") pickerHsv.s = Math.max(0, pickerHsv.s - step);
    else if (event.key === "ArrowRight") pickerHsv.s = Math.min(1, pickerHsv.s + step);
    else if (event.key === "ArrowUp") pickerHsv.v = Math.min(1, pickerHsv.v + step);
    else if (event.key === "ArrowDown") pickerHsv.v = Math.max(0, pickerHsv.v - step);
    else return;
    event.preventDefault();
    previewHsv(true);
  });

  const hue = document.createElement("input");
  hue.className = "medlc-hue";
  hue.type = "range";
  hue.min = "0";
  hue.max = "359";
  hue.setAttribute("aria-label", "Цветовой тон");
  hue.addEventListener("input", () => {
    pickerHsv.h = Number(hue.value);
    previewHsv();
  });
  hue.addEventListener("change", () => previewHsv(true));

  const footer = document.createElement("div");
  footer.className = "medlc-picker-footer";
  const preview = document.createElement("span");
  preview.className = "medlc-preview";
  const field = document.createElement("input");
  field.className = "medlc-picker-hex";
  field.type = "text";
  field.maxLength = 7;
  field.setAttribute("aria-label", "Цвет в формате HEX");
  field.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Enter") {
      event.preventDefault();
      field.blur();
    }
  });
  field.addEventListener("change", () => {
    const color = normalizeColor(field.value);
    if (color) setEditorColor(color);
    else field.value = normalizeColor(currentInput?.value) ?? "";
  });
  footer.append(preview, field);
  popup.append(plane, hue, footer);
  if (!inlineHistoryGrid) {
    const historyTitle = document.createElement("div");
    historyTitle.className = "medlc-heading";
    historyTitle.textContent = "Последние цвета";
    popupHistoryGrid = createHistoryGrid();
    popup.append(historyTitle, popupHistoryGrid);
  }
  const root = document.querySelector(ROOT_SELECTOR);
  root.append(popup);
  picker = popup;
  renderHistory();
  const rect = pickerButton.getBoundingClientRect();
  const preferredLeft = rect.left - popup.offsetWidth - 8;
  popup.style.left = `${Math.max(8, Math.min(preferredLeft, window.innerWidth - popup.offsetWidth - 8))}px`;
  popup.style.top = `${Math.max(8, Math.min(rect.top - 80, window.innerHeight - popup.offsetHeight - 8))}px`;
  updatePickerFromColor(normalizeColor(currentInput.value) ?? "#FF0000");
  pickerButton.setAttribute("aria-expanded", "true");
  document.addEventListener("pointerdown", onOutsidePointer, true);
  document.addEventListener("keydown", onPickerKey, true);
}

function createPickerButton(input) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "medlc-picker-button";
  button.title = "Выбрать цвет кисти";
  button.setAttribute("aria-label", "Выбрать цвет кисти");
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-expanded", "false");
  button.style.backgroundColor = normalizeColor(input.value) ?? "#FF0000";
  button.addEventListener("click", openPicker);
  input.style.display = "none";
  input.parentElement.append(button);
  pickerButton = button;
  input.addEventListener("click", onOriginalClick, true);

  const section = input.closest(".maskEditor_sidePanel") ? input.parentElement : null;
  if (section) {
    colorSection = section;
    section.classList.add("medlc-color-section");
    const eyedropper = document.createElement("button");
    eyedropper.type = "button";
    eyedropper.className = "medlc-eyedropper-icon";
    eyedropper.title = "Взять цвет с экрана";
    eyedropper.setAttribute("aria-label", "Взять цвет с экрана");
    eyedropper.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m2 22 6-6"/><path d="m9 15 7-7"/><path d="m14 5 5 5"/><path d="M16 3a3 3 0 0 1 4 0l1 1a3 3 0 0 1 0 4l-3 3-5-5z"/><path d="m7 17 2 2"/></svg>';
    eyedropper.addEventListener("click", pickScreenColor);
    section.append(eyedropper);
    eyedropperButton = eyedropper;
    inlineHistoryGrid = createHistoryGrid();
    section.append(inlineHistoryGrid);
    renderHistory();
  }
}

function createHistoryGrid() {
  const grid = document.createElement("div");
  grid.className = "medlc-grid";
  grid.setAttribute("role", "group");
  grid.setAttribute("aria-label", "Последние выбранные цвета");
  return grid;
}

async function pickScreenColor() {
  closePicker();
  if (typeof window.EyeDropper === "function") {
    try {
      const result = await new window.EyeDropper().open();
      setEditorColor(result.sRGBHex);
      return;
    } catch (error) {
      if (error?.name === "AbortError") return;
      console.warn("[Mask Editor DLC] Screen eyedropper failed; using canvas sampling", error);
    }
  }
  startCanvasEyedropper();
}

function synchronize() {
  const root = document.querySelector(ROOT_SELECTOR);
  const input = root?.querySelector(COLOR_SELECTOR);
  if (!input) {
    if (currentInput) detach();
    return;
  }
  if (input === currentInput && pickerButton?.isConnected) {
    if (colorSection && inlineHistoryGrid && !inlineHistoryGrid.isConnected) {
      colorSection.append(inlineHistoryGrid);
      renderHistory();
    }
    return;
  }
  detach();
  currentInput = input;
  currentInput.addEventListener("input", onNativeInput);
  currentInput.addEventListener("change", onNativeChange);
  createPickerButton(input);
}

function installStyles() {
  if (document.getElementById("medlc-styles")) return;
  const link = document.createElement("link");
  link.id = "medlc-styles";
  link.rel = "stylesheet";
  link.href = new URL("./mask_editor_dlc.css", import.meta.url).href;
  document.head.append(link);
}

app.registerExtension({
  name: "MaskEditor.DLC.ColorHistory",
  setup() {
    installStyles();
    document.addEventListener("keydown", onColorHotkey, true);
    let scheduled = false;
    const observer = new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        synchronize();
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });
    synchronize();
  },
});
