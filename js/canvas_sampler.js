export function sampleLayerColor(canvases, clientX, clientY) {
  // The paint layer is displayed above the base image.
  for (const canvas of [canvases[1], canvases[0]]) {
    if (!canvas) continue;
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) continue;
    const x = Math.floor((clientX - bounds.left) * canvas.width / bounds.width);
    const y = Math.floor((clientY - bounds.top) * canvas.height / bounds.height);
    if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) continue;
    try {
      const pixel = canvas.getContext("2d")?.getImageData(x, y, 1, 1).data;
      if (pixel && pixel[3] > 0) {
        return `#${[...pixel].slice(0, 3).map((part) => part.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
      }
    } catch (error) {
      console.warn("[Mask Editor DLC] Canvas color sampling failed", error);
    }
  }
  return null;
}
