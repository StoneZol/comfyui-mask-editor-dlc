export const MAX_COLORS = 20;

export function normalizeColor(value) {
  if (typeof value !== "string") return null;
  const color = value.trim().toUpperCase();
  if (/^#[0-9A-F]{6}$/.test(color)) return color;
  if (/^#[0-9A-F]{3}$/.test(color)) {
    return `#${color[1]}${color[1]}${color[2]}${color[2]}${color[3]}${color[3]}`;
  }
  return null;
}

export function promoteColor(colors, value, limit = MAX_COLORS) {
  const color = normalizeColor(value);
  if (!color) return colors;
  return [color, ...colors.filter((item) => item !== color)].slice(0, limit);
}

export function removeColor(colors, value) {
  const color = normalizeColor(value);
  if (!color) return colors;
  return colors.filter((item) => item !== color);
}

export function parseHistory(raw, limit = MAX_COLORS) {
  try {
    const values = JSON.parse(raw);
    if (!Array.isArray(values)) return [];
    return values.reduce((history, value) => {
      const color = normalizeColor(value);
      return color && !history.includes(color) && history.length < limit
        ? [...history, color]
        : history;
    }, []);
  } catch {
    return [];
  }
}
