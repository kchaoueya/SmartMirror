// L'essayage dessiné DANS la couche XR (XRGPUBinding) : webcam + vêtement, sans aucun décor.
// Shader WGSL écrit pour le projet. Les deux images restent sur la carte graphique, sur le GPUDevice de Three.js.
import { multiply4 } from './xr-space.mjs';

const SHADER = /* wgsl */ `
struct Mirror {
  mvp: mat4x4f,
  extent: vec2f,   // demi-taille de l'image (m)
  cover: vec2f,  // part de la vidéo visible, comme « object-fit: cover »
};
@group(0) @binding(0) var<uniform> u: Mirror;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var webcam: texture_2d<f32>;
@group(0) @binding(3) var garment: texture_2d<f32>;

struct Varying { @builtin(position) position: vec4f, @location(0) p: vec2f };

@vertex fn vs(@builtin(vertex_index) i: u32) -> Varying {
  let corner = vec2f(f32(i & 1u), f32(i >> 1u)) * 2.0 - 1.0;
  var o: Varying;
  o.p = corner * u.extent;
  o.position = u.mvp * vec4f(o.p, 0.0, 1.0);
  return o;
}

fn toSRGB(c: vec3f) -> vec3f {
  let x = clamp(c, vec3f(0.0), vec3f(1.0));
  return select(1.055 * pow(x, vec3f(1.0 / 2.4)) - 0.055, 12.92 * x, x <= vec3f(0.0031308));
}

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  // Webcam en miroir, puis vêtement par-dessus (couleurs linéaires prémultipliées de Three.js).
  let uv = vec2f(0.5 + v.p.x / (2.0 * u.extent.x), 0.5 - v.p.y / (2.0 * u.extent.y));
  let cam = (uv - 0.5) * u.cover;
  let image = textureSampleLevel(webcam, smp, vec2f(0.5 - cam.x, 0.5 + cam.y), 0.0).rgb;
  let g = textureSampleLevel(garment, smp, uv, 0.0);
  return vec4f(mix(image, toSRGB(g.rgb / max(g.a, 1e-4)), g.a), 1.0);
}`;

const MAX_VIEWS = 2;
const SLOT = 256; // alignement minimal garanti d'un uniform WebGPU

/** Part de la vidéo visible quand elle couvre une zone d'un autre format (≤ 1 sur chaque axe). */
export function coverScale(videoAspect, aspect) {
  return videoAspect > aspect ? [aspect / videoAspect, 1] : [1, videoAspect / aspect];
}

/**
 * @param {GPUDevice} device  appareil partagé avec Three.js
 * @param {GPUTextureFormat} format  format de la couche XR
 */
export function createMirrorPanel(device, format) {
  const module = device.createShaderModule({ label: 'Essayage WebXR', code: SHADER });
  const pipeline = device.createRenderPipeline({
    label: 'Essayage WebXR',
    layout: 'auto',
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'triangle-strip' },
  });
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const uniforms = device.createBuffer({ size: SLOT * MAX_VIEWS, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const data = new Float32Array(20);
  let webcam = null, videoTime = -1, groups = null, garmentUsed = null;

  /** Copie la nouvelle image de la webcam, s'il y en a une. */
  function grab(video) {
    const w = video.videoWidth, h = video.videoHeight;
    if (!w || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
    if (!webcam || webcam.width !== w || webcam.height !== h) {
      webcam?.destroy();
      webcam = device.createTexture({
        label: 'Webcam', size: [w, h], format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
      });
      groups = null; videoTime = -1;
    }
    if (video.currentTime === videoTime) return;
    videoTime = video.currentTime;
    device.queue.copyExternalImageToTexture({ source: video }, { texture: webcam }, [w, h]);
  }

  return {
    /**
     * À appeler une fois par image XR, avant draw.
     * @param {{video:HTMLVideoElement, garment:GPUTexture}} source
     * @returns {boolean}  false tant qu'il n'y a pas d'image à montrer
     */
    update({ video, garment }) {
      grab(video);
      if (!webcam || !garment) return false;
      if (!groups || garment !== garmentUsed) {
        garmentUsed = garment;
        groups = Array.from({ length: MAX_VIEWS }, (_, i) => device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: uniforms, offset: i * SLOT, size: 80 } },
            { binding: 1, resource: sampler },
            { binding: 2, resource: webcam.createView() },
            { binding: 3, resource: garment.createView() },
          ],
        }));
      }
      return true;
    },
    /** Dessine l'image dans une vue XR. model : pose de l'image ; halfW, halfH : demi-taille (m). */
    draw(pass, view, i, { model, halfW, halfH }) {
      if (i >= MAX_VIEWS) return;
      data.set(multiply4(view.projectionMatrix, multiply4(view.transform.inverse.matrix, model)));
      data.set([halfW, halfH, ...coverScale(webcam.width / webcam.height, halfW / halfH)], 16);
      device.queue.writeBuffer(uniforms, i * SLOT, data);
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, groups[i]);
      pass.draw(4);
    },
    destroy() { webcam?.destroy(); uniforms.destroy(); webcam = groups = null; },
  };
}
