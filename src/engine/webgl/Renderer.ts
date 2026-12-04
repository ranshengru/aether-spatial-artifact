import { dampValue } from '../../core/physics';
import { getSceneSpec, type AtmosMode, type VisualTemplateId } from '../../core/scenes';
import type { ArtifactState } from '../../core/state';
import { CAMPFIRE_FRAG, PHOTO_FRAG, RAIN_FRAG, SEA_FRAG, VERTEX_SHADER, WIND_FRAG } from './shaders';

interface ProgramBundle {
  program: WebGLProgram;
  uniforms: Record<string, WebGLUniformLocation | null>;
}

interface PlateTexEntry {
  tex: WebGLTexture;
  aspect: number;
}

const ATMOS_INDEX: Record<AtmosMode, number> = {
  embers: 0,
  rain: 1,
  snow: 2,
  dust: 3,
  ripples: 4,
};

export class OpticalRenderer {
  private gl: WebGL2RenderingContext;
  private programs: Record<VisualTemplateId, ProgramBundle>;
  private vao: WebGLVertexArrayObject;

  private campfireTex: WebGLTexture;
  private rainTex: WebGLTexture;
  private windTex: WebGLTexture;
  private seaTex: WebGLTexture;
  private photoTex: WebGLTexture;

  private hasCampfireTex = false;
  private hasRainTex = false;
  private hasWindTex = false;
  private hasSeaTex = false;
  private hasPhoto = false;
  private hasUserPhoto = false;
  private campfireAspect = 16 / 9;
  private rainAspect = 16 / 9;
  private windAspect = 16 / 9;
  private seaAspect = 16 / 9;
  private photoAspect = 16 / 9;
  private loadedBasePortrait: boolean | null = null;

  // Per-scene lazy-loaded high-atmosphere plates + smooth optical crossfade
  private plateCache = new Map<string, PlateTexEntry>();
  private loadingPlates = new Set<string>();
  private activePlateUrl: string | null = null;
  private prevPlateTex: WebGLTexture | null = null;
  private sceneMix = 1.0;

  // Interactive pointer ripple & halo
  private touchX = 0.5;
  private touchY = 0.5;
  private touchPulse = 0;

  private smoothParallaxX = 0;
  private smoothParallaxY = 0;
  private smoothSubLevel = 1;
  private stokeBurst = 0;
  private wardPulse = 0;
  private radioGlow = 0;
  private develop = 1;
  private startTime = performance.now();

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      throw new Error('WebGL2 is required for the optical viewport.');
    }
    this.gl = gl;

    this.vao = this.createFullscreenQuad();
    this.campfireTex = this.createDefaultTexture();
    this.rainTex = this.createDefaultTexture();
    this.windTex = this.createDefaultTexture();
    this.seaTex = this.createDefaultTexture();
    this.photoTex = this.createDefaultTexture();

    this.programs = {
      campfire: this.compileBundle(VERTEX_SHADER, CAMPFIRE_FRAG),
      rain: this.compileBundle(VERTEX_SHADER, RAIN_FRAG),
      wind: this.compileBundle(VERTEX_SHADER, WIND_FRAG),
      sea: this.compileBundle(VERTEX_SHADER, SEA_FRAG),
      photo: this.compileBundle(VERTEX_SHADER, PHOTO_FRAG),
    };

    this.resize();
    void this.preloadScenePlates(this.isPortrait());
  }

  private isPortrait(): boolean {
    return this.canvas.width / Math.max(1, this.canvas.height) < 0.85;
  }

  private resolvePlateUrl(url: string, portrait: boolean): string {
    if (!portrait) return url;
    if (url.startsWith('/scenes/') && !url.startsWith('/scenes/portrait/')) {
      return url.replace('/scenes/', '/scenes/portrait/');
    }
    return url;
  }

  triggerStokeBurst(strength = 1): void {
    this.stokeBurst = Math.min(1.2, Math.max(this.stokeBurst, strength));
  }

  triggerTouchPulse(normX: number, normY: number): void {
    this.touchX = Math.max(0, Math.min(1, normX));
    this.touchY = Math.max(0, Math.min(1, 1 - normY));
    this.touchPulse = 1.0;
  }

  startDarkroomDevelop(): void {
    this.develop = 0;
  }

  setPhotoImage(img: HTMLImageElement): void {
    this.uploadImageToTexture(this.photoTex, img);
    this.hasPhoto = true;
    this.hasUserPhoto = true;
    this.photoAspect = img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 16 / 9;
    this.develop = 0;
  }

  resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = this.canvas.clientWidth || window.innerWidth;
    const cssH = this.canvas.clientHeight || window.innerHeight;
    const width = Math.max(1, Math.floor(cssW * dpr));
    const height = Math.max(1, Math.floor(cssH * dpr));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.gl.viewport(0, 0, width, height);
    const portraitNow = this.isPortrait();
    if (this.loadedBasePortrait !== null && this.loadedBasePortrait !== portraitNow) {
      void this.preloadScenePlates(portraitNow);
    }
  }

  render(state: Readonly<ArtifactState>, dt: number): void {
    const gl = this.gl;
    const t = (performance.now() - this.startTime) * 0.001;

    this.smoothParallaxX = dampValue(this.smoothParallaxX, state.parallaxX, 6.5, dt);
    this.smoothParallaxY = dampValue(this.smoothParallaxY, state.parallaxY, 6.5, dt);
    this.smoothSubLevel = dampValue(this.smoothSubLevel, state.subLevels[state.scene] ?? 1, 5.5, dt);
    this.stokeBurst = dampValue(this.stokeBurst, 0, 2.4, dt);
    this.wardPulse = dampValue(this.wardPulse, state.wardEnergy, 10, dt);
    this.radioGlow = dampValue(this.radioGlow, state.radioOnAir ? 1 : 0, 3.2, dt);
    this.develop = dampValue(this.develop, state.photoDeveloping, 1.6, dt);
    this.sceneMix = Math.min(1.0, this.sceneMix + dt * 1.35);
    this.touchPulse = dampValue(this.touchPulse, 0, 2.6, dt);

    const spec = getSceneSpec(state.scene);
    const portrait = this.isPortrait();
    const useCustomPlate = Boolean(spec.plateUrl) && state.scene !== 'photo';
    const targetPlateUrl = useCustomPlate && spec.plateUrl ? this.resolvePlateUrl(spec.plateUrl, portrait) : null;

    if (targetPlateUrl && spec.plateUrl) {
      this.ensurePlateLoaded(targetPlateUrl, spec.plateUrl);
      if (this.activePlateUrl !== targetPlateUrl) {
        const prevEntry = this.activePlateUrl ? this.plateCache.get(this.activePlateUrl) : undefined;
        if (prevEntry) {
          this.prevPlateTex = prevEntry.tex;
          this.sceneMix = 0.0;
        }
        this.activePlateUrl = targetPlateUrl;
      }
    }

    const customEntry = targetPlateUrl ? this.plateCache.get(targetPlateUrl) : undefined;
    const visualTemplate: VisualTemplateId = customEntry ? 'photo' : spec.visualTemplate;
    const bundle = this.programs[visualTemplate];
    gl.useProgram(bundle.program);
    gl.bindVertexArray(this.vao);

    const u = bundle.uniforms;
    gl.uniform2f(u.uResolution, this.canvas.width, this.canvas.height);
    gl.uniform1f(u.uTime, t);
    gl.uniform2f(u.uParallax, this.smoothParallaxX, this.smoothParallaxY);
    gl.uniform1f(u.uFireEnergy, state.fireEnergy);
    gl.uniform1f(u.uStokeBurst, this.stokeBurst);
    gl.uniform1f(u.uWindowOpen, state.windowOpen);
    gl.uniform1f(u.uLightning, state.lightningFlash);
    gl.uniform1f(u.uSubLevel, this.smoothSubLevel);
    gl.uniform1f(u.uWardPulse, this.wardPulse);
    gl.uniform1f(u.uRadioGlow, this.radioGlow);
    gl.uniform1f(u.uDevelop, state.scene === 'photo' ? this.develop : 1.0);

    const warmth = state.scene === 'photo' ? (state.photoProfile?.warmth ?? 0.45) : (spec.warmth ?? 0.55);
    const atmos: AtmosMode =
      state.scene === 'photo' ? (state.photoProfile?.climate ?? 'rain') : (spec.atmosMode ?? 'dust');

    gl.uniform1f(u.uWarmth, warmth);
    gl.uniform1i(u.uClimate, ATMOS_INDEX[atmos]);
    gl.uniform2f(u.uTouchPos, this.touchX, this.touchY);
    gl.uniform1f(u.uTouchPulse, this.touchPulse);

    this.bindTex(0, this.campfireTex, u.uCampfireTex, u.uHasCampfireTex, this.hasCampfireTex);
    this.bindTex(1, this.rainTex, u.uRainTex, u.uHasRainTex, this.hasRainTex);
    this.bindTex(2, this.windTex, u.uWindTex, u.uHasWindTex, this.hasWindTex);
    this.bindTex(3, this.seaTex, u.uSeaTex, u.uHasSeaTex, this.hasSeaTex);

    // Bind active plate (either user photo or lazy-loaded scene plate) to TEXTURE4
    const baseTemplateAspect: Record<VisualTemplateId, number> = {
      campfire: this.campfireAspect,
      rain: this.rainAspect,
      wind: this.windAspect,
      sea: this.seaAspect,
      photo: this.photoAspect,
    };
    gl.activeTexture(gl.TEXTURE4);
    if (customEntry) {
      gl.bindTexture(gl.TEXTURE_2D, customEntry.tex);
      gl.uniform1i(u.uPhotoTex, 4);
      gl.uniform1f(u.uHasPhoto, 1);
      gl.uniform1f(u.uPhotoAspect, customEntry.aspect);
    } else {
      gl.bindTexture(gl.TEXTURE_2D, this.photoTex);
      gl.uniform1i(u.uPhotoTex, 4);
      gl.uniform1f(u.uHasPhoto, this.hasPhoto ? 1 : 0);
      gl.uniform1f(u.uPhotoAspect, baseTemplateAspect[visualTemplate]);
    }

    // Bind previous plate to TEXTURE5 for optical crossfade
    gl.activeTexture(gl.TEXTURE5);
    if (customEntry && this.prevPlateTex && this.sceneMix < 0.999) {
      gl.bindTexture(gl.TEXTURE_2D, this.prevPlateTex);
      gl.uniform1i(u.uPrevTex, 5);
      gl.uniform1f(u.uHasPrev, 1);
      gl.uniform1f(u.uSceneMix, this.sceneMix);
    } else {
      gl.bindTexture(gl.TEXTURE_2D, this.photoTex);
      gl.uniform1i(u.uPrevTex, 5);
      gl.uniform1f(u.uHasPrev, 0);
      gl.uniform1f(u.uSceneMix, 1.0);
    }

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private ensurePlateLoaded(url: string, fallbackUrl?: string): void {
    if (this.plateCache.has(url) || this.loadingPlates.has(url)) return;
    this.loadingPlates.add(url);
    void this.loadImage(url)
      .then((img) => img ?? (fallbackUrl && fallbackUrl !== url ? this.loadImage(fallbackUrl) : null))
      .then((img) => {
        this.loadingPlates.delete(url);
        if (!img) return;
        const tex = this.createDefaultTexture();
        this.uploadImageToTexture(tex, img);
        const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
        this.plateCache.set(url, { tex, aspect });
        if (this.activePlateUrl === url) {
          this.sceneMix = 0.0;
        }
      });
  }

  private bindTex(
    unit: number,
    tex: WebGLTexture,
    loc: WebGLUniformLocation | null,
    hasLoc: WebGLUniformLocation | null,
    ready: boolean
  ): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(loc, unit);
    gl.uniform1f(hasLoc, ready ? 1 : 0);
  }

  private async preloadScenePlates(portrait: boolean): Promise<void> {
    this.loadedBasePortrait = portrait;
    const loadOrient = async (base: string) => {
      const target = this.resolvePlateUrl(base, portrait);
      const img = await this.loadImage(target);
      return img ?? (target !== base ? this.loadImage(base) : null);
    };
    await Promise.all([
      loadOrient('/scenes/campfire_plate.jpg').then((img) => {
        if (!img) return;
        this.uploadImageToTexture(this.campfireTex, img);
        this.campfireAspect = img.naturalWidth / Math.max(1, img.naturalHeight);
        this.hasCampfireTex = true;
      }),
      loadOrient('/scenes/rain_plate.jpg').then((img) => {
        if (!img) return;
        this.uploadImageToTexture(this.rainTex, img);
        this.rainAspect = img.naturalWidth / Math.max(1, img.naturalHeight);
        this.hasRainTex = true;
      }),
      loadOrient('/scenes/wind_snow_plate.jpg').then((img) => {
        if (!img) return;
        this.uploadImageToTexture(this.windTex, img);
        this.windAspect = img.naturalWidth / Math.max(1, img.naturalHeight);
        this.hasWindTex = true;
      }),
      loadOrient('/scenes/sea_plate.jpg').then((img) => {
        if (!img) return;
        this.uploadImageToTexture(this.seaTex, img);
        this.seaAspect = img.naturalWidth / Math.max(1, img.naturalHeight);
        this.hasSeaTex = true;
      }),
      loadOrient('/scenes/postcard_default.jpg').then((img) => {
        if (!img || this.hasUserPhoto) return;
        this.uploadImageToTexture(this.photoTex, img);
        this.hasPhoto = true;
        this.photoAspect = img.naturalWidth / Math.max(1, img.naturalHeight);
      }),
    ]);
  }

  private loadImage(src: string): Promise<HTMLImageElement | null> {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  private uploadImageToTexture(tex: WebGLTexture, img: HTMLImageElement): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  private createFullscreenQuad(): WebGLVertexArrayObject {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    if (!vao || !vbo) throw new Error('Failed to create WebGL buffers');

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    return vao;
  }

  private createDefaultTexture(): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture();
    if (!tex) throw new Error('Failed to create texture');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([14, 13, 16, 255])
    );
    return tex;
  }

  private compileBundle(vertSrc: string, fragSrc: string): ProgramBundle {
    const gl = this.gl;
    const vs = this.compileShader(gl.VERTEX_SHADER, vertSrc);
    const fs = this.compileShader(gl.FRAGMENT_SHADER, fragSrc);

    const program = gl.createProgram();
    if (!program) throw new Error('Failed to create shader program');
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.bindAttribLocation(program, 0, 'aPos');
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program);
      throw new Error(`Program link failed: ${log}`);
    }

    gl.deleteShader(vs);
    gl.deleteShader(fs);

    const names = [
      'uResolution',
      'uTime',
      'uParallax',
      'uFireEnergy',
      'uStokeBurst',
      'uWindowOpen',
      'uLightning',
      'uSubLevel',
      'uWardPulse',
      'uRadioGlow',
      'uDevelop',
      'uWarmth',
      'uClimate',
      'uCampfireTex',
      'uHasCampfireTex',
      'uRainTex',
      'uHasRainTex',
      'uWindTex',
      'uHasWindTex',
      'uSeaTex',
      'uHasSeaTex',
      'uPhotoTex',
      'uHasPhoto',
      'uPhotoAspect',
      'uPrevTex',
      'uHasPrev',
      'uSceneMix',
      'uTouchPos',
      'uTouchPulse',
    ];
    const uniforms: Record<string, WebGLUniformLocation | null> = {};
    for (const name of names) {
      uniforms[name] = gl.getUniformLocation(program, name);
    }
    return { program, uniforms };
  }

  private compileShader(type: number, source: string): WebGLShader {
    const gl = this.gl;
    const shader = gl.createShader(type);
    if (!shader) throw new Error('Failed to create shader');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      throw new Error(`Shader compile error: ${log}`);
    }
    return shader;
  }
}
