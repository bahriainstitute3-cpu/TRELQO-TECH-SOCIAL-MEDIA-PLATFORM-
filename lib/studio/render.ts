import type { FilterName, Project } from './timeline';

/**
 * Single drawing path used by both the preview and the export, so what the user
 * sees is what gets encoded. Filters are applied to pixels because
 * CanvasRenderingContext2D.filter is not available in Safari.
 */
export type Drawable = CanvasImageSource & { width?: number; height?: number; videoWidth?: number; videoHeight?: number };

const MATRICES: Record<FilterName, number[]> = {
  none: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  mono: [.299, .587, .114, .299, .587, .114, .299, .587, .114],
  sepia: [.393, .769, .189, .349, .686, .168, .272, .534, .131],
  warm: [1.12, 0, 0, 0, 1.02, 0, 0, 0, .86],
  cool: [.88, 0, 0, 0, 1, 0, 0, 0, 1.14],
  vivid: [1.3, -.18, -.12, -.12, 1.25, -.13, -.12, -.18, 1.3],
};

export function applyPixels(data: Uint8ClampedArray, project: Pick<Project, 'filter' | 'brightness' | 'contrast' | 'saturation'>) {
  const { filter, brightness, contrast, saturation } = project;
  if (filter === 'none' && !brightness && contrast === 1 && saturation === 1) return;
  const m = MATRICES[filter];
  for (let i = 0; i < data.length; i += 4) {
    let r = m[0] * data[i] + m[1] * data[i + 1] + m[2] * data[i + 2];
    let g = m[3] * data[i] + m[4] * data[i + 1] + m[5] * data[i + 2];
    let b = m[6] * data[i] + m[7] * data[i + 1] + m[8] * data[i + 2];
    const grey = .299 * r + .587 * g + .114 * b;
    r = grey + (r - grey) * saturation; g = grey + (g - grey) * saturation; b = grey + (b - grey) * saturation;
    data[i] = (r - 128) * contrast + 128 + brightness * 255;
    data[i + 1] = (g - 128) * contrast + 128 + brightness * 255;
    data[i + 2] = (b - 128) * contrast + 128 + brightness * 255;
  }
}

export function renderFrame(ctx: CanvasRenderingContext2D, source: Drawable | null, project: Project, time: number) {
  const { width, height } = ctx.canvas;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);
  if (source) {
    const sw = Number(source.videoWidth || source.width || 0);
    const sh = Number(source.videoHeight || source.height || 0);
    if (sw && sh) {
      const sideways = project.rotate % 180 !== 0;
      const rw = sideways ? sh : sw;
      const rh = sideways ? sw : sh;
      const scale = (project.fit === 'cover' ? Math.max(width / rw, height / rh) : Math.min(width / rw, height / rh)) * project.zoom;
      ctx.save();
      ctx.translate(width / 2 + project.panX * width, height / 2 + project.panY * height);
      ctx.rotate(project.rotate * Math.PI / 180);
      ctx.drawImage(source, -sw * scale / 2, -sh * scale / 2, sw * scale, sh * scale);
      ctx.restore();
      if (project.filter !== 'none' || project.brightness || project.contrast !== 1 || project.saturation !== 1) {
        const image = ctx.getImageData(0, 0, width, height);
        applyPixels(image.data, project);
        ctx.putImageData(image, 0, 0);
      }
    }
  }
  for (const overlay of project.overlays) {
    if (project.mode === 'video' && (time < overlay.start || time >= overlay.end)) continue;
    const size = overlay.size * width;
    ctx.font = `700 ${size}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = overlay.color;
    ctx.lineWidth = size / 10;
    ctx.strokeStyle = 'rgba(0,0,0,.55)';
    ctx.lineJoin = 'round';
    const lines = overlay.text.split('\n');
    lines.forEach((line, index) => {
      const x = overlay.x * width;
      const y = overlay.y * height + (index - (lines.length - 1) / 2) * size * 1.2;
      if (overlay.type === 'text') ctx.strokeText(line, x, y);
      ctx.fillText(line, x, y);
    });
  }
}
