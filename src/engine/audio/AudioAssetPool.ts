import { tryLoadAudioBuffer } from './noiseBuffers';

export interface SoundCatalogEntry {
  id: string;
  name: string;
  type: 'bed' | 'event' | 'synth' | 'radio';
  category: string;
  srcBase?: string;
  hasM4a?: boolean;
  synthPreset?: string;
  defaultGain: number;
  tags: string[];
  opusBytes?: number;
}

export interface SoundCatalogManifest {
  version: number;
  count: number;
  bedsCount: number;
  eventsCount: number;
  synthsCount: number;
  sounds: SoundCatalogEntry[];
}

interface CacheEntry {
  id: string;
  buffer: AudioBuffer;
  pcmBytes: number;
  refCount: number;
  lastUsed: number;
}

const MAX_PCM_BYTES = 64 * 1024 * 1024; // 64 MB decoded Float32 PCM hard cap

/**
 * 64 MB LRU + RefCount 音频资产缓存池：
 * - 运行时探测浏览器 Opus 支持，不支持时自动回退至同路径 .m4a（Safari/iOS 兼容）
 * - 按解码后 Float32 PCM 字节数严格计量（48kHz 立体声 20s ≈ 7.68 MB）
 * - 活跃引用计数（refCount > 0）锁定不可淘汰，防止切主场景误杀自由叠音层
 */
export class AudioAssetPool {
  private catalog = new Map<string, SoundCatalogEntry>();
  private catalogList: SoundCatalogEntry[] = [];
  private cache = new Map<string, CacheEntry>();
  private inflight = new Map<string, Promise<AudioBuffer | null>>();
  private totalPcmBytes = 0;
  private preferM4a = false;
  private loaded = false;

  constructor(private ctx: AudioContext) {
    this.preferM4a = this.detectPreferM4a();
  }

  private detectPreferM4a(): boolean {
    try {
      const ua = navigator.userAgent || '';
      const isIOS =
        /iPad|iPhone|iPod/.test(ua) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      const isSafari = /^((?!chrome|android|crios|fxios).)*safari/i.test(ua);
      // Safari / iOS WebKit decodeAudioData reliably decodes AAC (.m4a) faster than Ogg/Opus
      if (isIOS || isSafari) return true;

      const audio = document.createElement('audio');
      const opusSupport = audio.canPlayType('audio/ogg; codecs="opus"') || audio.canPlayType('audio/webm; codecs="opus"');
      const m4aSupport = audio.canPlayType('audio/mp4; codecs="mp4a.40.2"');
      // Only fall back to M4A when Opus is unsupported and M4A is supported
      return !opusSupport && Boolean(m4aSupport);
    } catch {
      return false;
    }
  }

  async loadCatalog(): Promise<SoundCatalogEntry[]> {
    if (this.loaded) return this.catalogList;
    try {
      const resp = await fetch('/audio/sounds.json');
      if (resp.ok) {
        const data = (await resp.json()) as SoundCatalogManifest;
        this.catalogList = data.sounds ?? [];
        this.catalog.clear();
        for (const entry of this.catalogList) {
          this.catalog.set(entry.id, entry);
        }
        this.loaded = true;
      }
    } catch {
      // Fallback gracefully if offline
    }
    return this.catalogList;
  }

  getEntry(id: string): SoundCatalogEntry | undefined {
    return this.catalog.get(id);
  }

  getAllEntries(): SoundCatalogEntry[] {
    return this.catalogList;
  }

  isSensitive(id: string): boolean {
    const entry = this.catalog.get(id);
    if (!entry) return false;
    return entry.tags.includes('sensitive_scrape') || entry.tags.includes('sensitive_whisper');
  }

  acquire(id: string): void {
    const item = this.cache.get(id);
    if (item) {
      item.refCount += 1;
      item.lastUsed = performance.now();
    }
  }

  release(id: string): void {
    const item = this.cache.get(id);
    if (item && item.refCount > 0) {
      item.refCount -= 1;
      item.lastUsed = performance.now();
    }
  }

  async getBuffer(id: string, fallbackUrl?: string): Promise<AudioBuffer | null> {
    const existing = this.cache.get(id);
    if (existing) {
      existing.lastUsed = performance.now();
      return existing.buffer;
    }

    const pending = this.inflight.get(id);
    if (pending) return pending;

    const entry = this.catalog.get(id);
    const urls: string[] = [];
    if (entry?.srcBase) {
      if (this.preferM4a && entry.hasM4a) {
        urls.push(`${entry.srcBase}.m4a`, `${entry.srcBase}.opus`);
      } else {
        urls.push(`${entry.srcBase}.opus`);
        if (entry.hasM4a) urls.push(`${entry.srcBase}.m4a`);
      }
    } else if (fallbackUrl) {
      urls.push(fallbackUrl);
    }

    if (urls.length === 0) return null;

    const promise = (async () => {
      let decoded: AudioBuffer | null = null;
      for (const u of urls) {
        decoded = await tryLoadAudioBuffer(this.ctx, u);
        if (decoded) break;
      }
      this.inflight.delete(id);
      if (!decoded) return null;

      const pcmBytes = decoded.length * decoded.numberOfChannels * 4;
      this.cache.set(id, {
        id,
        buffer: decoded,
        pcmBytes,
        refCount: 0,
        lastUsed: performance.now(),
      });
      this.totalPcmBytes += pcmBytes;
      this.evictIfNeeded(id);
      return decoded;
    })();

    this.inflight.set(id, promise);
    return promise;
  }

  getStats(): { cachedCount: number; pcmMB: number; maxMB: number } {
    return {
      cachedCount: this.cache.size,
      pcmMB: Number((this.totalPcmBytes / (1024 * 1024)).toFixed(2)),
      maxMB: MAX_PCM_BYTES / (1024 * 1024),
    };
  }

  private evictIfNeeded(protectedId: string): void {
    if (this.totalPcmBytes <= MAX_PCM_BYTES) return;
    const candidates = Array.from(this.cache.values())
      .filter((e) => e.refCount === 0 && e.id !== protectedId)
      .sort((a, b) => a.lastUsed - b.lastUsed);

    for (const c of candidates) {
      if (this.totalPcmBytes <= MAX_PCM_BYTES) break;
      this.cache.delete(c.id);
      this.totalPcmBytes = Math.max(0, this.totalPcmBytes - c.pcmBytes);
    }
  }
}
