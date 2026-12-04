import { store, type MixerLayerState, type SavedRecipe } from '../core/state';
import type { SoundCatalogEntry } from '../engine/audio/AudioAssetPool';
import type { AudioEngine } from '../engine/audio/AudioEngine';

const MAX_MIXER_LAYERS = 5;

const CATEGORIES = [
  { id: 'all', label: '全部' },
  { id: 'tactile', label: '材质 ASMR' },
  { id: 'nature', label: '自然气候' },
  { id: 'indoor', label: '室内情景' },
  { id: 'healing', label: '疗愈乐器' },
  { id: 'synth', label: '程序拟音' },
];

export class MixerDrawer {
  private open = false;
  private catalog: SoundCatalogEntry[] = [];
  private activeCat = 'all';
  private searchQuery = '';

  constructor(
    private drawerEl: HTMLElement,
    private toggleBtn: HTMLButtonElement,
    private audio: AudioEngine,
    private onApplyRecipe: (recipe: SavedRecipe) => void
  ) {
    this.toggleBtn.addEventListener('click', () => {
      void this.toggle();
    });

    store.subscribe((s, key) => {
      this.updateToggleBadge(s.mixerLayers.length);
      if (this.open && (key === 'mixerLayers' || key === 'triggerDensity' || key === 'misophoniaFilter')) {
        this.render();
      }
    });
  }

  isOpen(): boolean {
    return this.open;
  }

  async toggle(force?: boolean): Promise<void> {
    this.open = force !== undefined ? force : !this.open;
    this.drawerEl.classList.toggle('is-open', this.open);
    this.toggleBtn.setAttribute('aria-pressed', String(this.open));
    document.getElementById('viewport')?.classList.toggle('mixer-open', this.open);

    if (this.open) {
      if (this.catalog.length === 0) {
        this.catalog = await this.audio.getCatalog();
      }
      this.render();
    }
  }

  private updateToggleBadge(count: number): void {
    const label = this.toggleBtn.querySelector('.micro-label');
    if (label) {
      label.textContent = count > 0 ? `叠音台 · ${count}` : '叠音台';
    }
  }

  private toggleLayer(soundId: string): void {
    const cur = store.current.mixerLayers;
    const exists = cur.find((l) => l.soundId === soundId);
    let next: MixerLayerState[];
    if (exists) {
      next = cur.filter((l) => l.soundId !== soundId);
    } else {
      if (cur.length >= MAX_MIXER_LAYERS) {
        next = [...cur.slice(1), { soundId, gain: 0.65, pan: 0, density: 1.0 }];
      } else {
        next = [...cur, { soundId, gain: 0.65, pan: 0, density: 1.0 }];
      }
    }
    store.patch({ mixerLayers: next });
    this.audio.playRatchetClick(0.6);
    this.audio.syncFromState();
  }

  private updateLayer(soundId: string, patch: Partial<MixerLayerState>): void {
    const next = store.current.mixerLayers.map((l) =>
      l.soundId === soundId ? { ...l, ...patch } : l
    );
    store.patch({ mixerLayers: next });
    this.audio.syncFromState();
  }

  private render(): void {
    const s = store.current;
    const stats = this.audio.getPoolStats();
    const recipes = store.loadRecipes();

    const filtered = this.catalog.filter((item) => {
      if (this.activeCat === 'synth') {
        if (item.type !== 'synth') return false;
      } else if (this.activeCat !== 'all') {
        if (item.category !== this.activeCat) return false;
      }
      if (this.searchQuery) {
        const q = this.searchQuery.toLowerCase();
        const hit =
          item.name.toLowerCase().includes(q) ||
          item.id.toLowerCase().includes(q) ||
          item.tags.some((t) => t.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });

    const activeIds = new Set(s.mixerLayers.map((l) => l.soundId));

    this.drawerEl.innerHTML = `
      <div class="mixer-sheet-handle" aria-hidden="true"></div>
      <div class="mixer-head">
        <div>
          <div class="mixer-title">自由叠音台 · Layer Mixer</div>
          <div class="mixer-sub">主场景 + 最多 ${MAX_MIXER_LAYERS} 路叠层 · PCM 缓存 ${stats.pcmMB} / ${stats.maxMB} MB · 共 ${this.catalog.length} 声源</div>
        </div>
        <button type="button" class="mixer-close" data-action="close" aria-label="关闭叠音台">×</button>
      </div>

      <div class="mixer-controls-row">
        <button type="button" class="mixer-chip ${s.triggerDensity === 'slow' ? 'is-active' : ''}" data-density="slow">慢速助眠</button>
        <button type="button" class="mixer-chip ${s.triggerDensity === 'active' ? 'is-active' : ''}" data-density="active">密集强触发</button>
        <button type="button" class="mixer-chip ${s.misophoniaFilter ? 'is-active' : ''}" data-action="misophonia">
          恐音症静音：${s.misophoniaFilter ? '已开启' : '关闭'}
        </button>
        ${s.mixerLayers.length > 0 ? '<button type="button" class="mixer-chip" data-action="clear-layers">清空叠层</button>' : ''}
      </div>

      <div class="mixer-section">
        <div class="mixer-sec-label">当前叠加声层 (${s.mixerLayers.length}/${MAX_MIXER_LAYERS})</div>
        ${
          s.mixerLayers.length === 0
            ? '<div class="mixer-empty">尚未叠加自定义声层，从下方声音库点击任意声源即可叠入。</div>'
            : `<div class="mixer-active-list">${s.mixerLayers
                .map((layer) => {
                  const meta = this.catalog.find((c) => c.id === layer.soundId);
                  const isSynth = meta?.type === 'synth' || meta?.type === 'event';
                  return `
                    <div class="mixer-layer-card" data-layer-id="${layer.soundId}">
                      <div class="mixer-layer-top">
                        <span class="mixer-layer-name">${meta?.name ?? layer.soundId}</span>
                        <button type="button" class="mixer-layer-rm" data-rm="${layer.soundId}">移除</button>
                      </div>
                      <div class="mixer-sliders">
                        <label><span>音量</span><input type="range" min="0" max="1" step="0.02" value="${layer.gain}" data-field="gain" data-id="${layer.soundId}" /></label>
                        <label><span>声像</span><input type="range" min="-1" max="1" step="0.05" value="${layer.pan}" data-field="pan" data-id="${layer.soundId}" /></label>
                        ${
                          isSynth
                            ? `<label><span>频率</span><input type="range" min="0.3" max="2" step="0.1" value="${layer.density}" data-field="density" data-id="${layer.soundId}" /></label>`
                            : ''
                        }
                      </div>
                    </div>`;
                })
                .join('')}</div>`
        }
      </div>

      <div class="mixer-section">
        <div class="mixer-sec-label">声景配方（本地保存）</div>
        <div class="mixer-recipe-bar">
          <input type="text" class="mixer-input" id="recipe-name-input" placeholder="给当前声景起个名字…" maxlength="20" />
          <button type="button" class="mixer-chip is-active" data-action="save-recipe">保存配方</button>
        </div>
        ${
          recipes.length > 0
            ? `<div class="mixer-recipe-list">${recipes
                .map(
                  (r) => `
                  <div class="mixer-recipe-item">
                    <button type="button" class="mixer-recipe-load" data-load-recipe="${r.name}">${r.name} (${r.mixerLayers.length}层)</button>
                    <button type="button" class="mixer-recipe-del" data-del-recipe="${r.name}">×</button>
                  </div>`
                )
                .join('')}</div>`
            : ''
        }
      </div>

      <div class="mixer-section mixer-lib-section">
        <div class="mixer-sec-label">声音资产库（点击叠入 / 移除）</div>
        <div class="mixer-cat-bar">
          ${CATEGORIES.map(
            (c) => `<button type="button" class="mixer-chip ${this.activeCat === c.id ? 'is-active' : ''}" data-cat="${c.id}">${c.label}</button>`
          ).join('')}
        </div>
        <input type="search" class="mixer-input mixer-search" id="sound-search-input" placeholder="搜索声音：颂钵、采耳、雨、猫…" value="${this.searchQuery}" />
        <div class="mixer-sound-grid">
          ${filtered
            .map((item) => {
              const isOn = activeIds.has(item.id);
              const isSens = item.tags.includes('sensitive_scrape') || item.tags.includes('sensitive_whisper');
              const badge = item.type === 'synth' ? '拟音' : isSens ? '敏感' : '';
              return `
                <button type="button" class="mixer-sound-pill ${isOn ? 'is-on' : ''}" data-toggle-sound="${item.id}">
                  <span>${item.name}</span>
                  ${badge ? `<em class="mixer-badge">${badge}</em>` : ''}
                </button>`;
            })
            .join('')}
        </div>
      </div>
    `;

    // Bind events cleanly
    this.drawerEl.querySelector('[data-action="close"]')?.addEventListener('click', () => {
      void this.toggle(false);
    });
    this.drawerEl.querySelector('[data-action="misophonia"]')?.addEventListener('click', () => {
      store.patch({ misophoniaFilter: !store.current.misophoniaFilter });
      this.audio.syncFromState();
    });
    this.drawerEl.querySelector('[data-action="clear-layers"]')?.addEventListener('click', () => {
      store.patch({ mixerLayers: [] });
      this.audio.syncFromState();
    });
    this.drawerEl.querySelectorAll<HTMLButtonElement>('[data-density]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.patch({ triggerDensity: btn.dataset.density as 'slow' | 'active' });
        this.audio.syncFromState();
      });
    });
    this.drawerEl.querySelectorAll<HTMLButtonElement>('[data-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeCat = btn.dataset.cat ?? 'all';
        this.render();
      });
    });
    this.drawerEl.querySelectorAll<HTMLButtonElement>('[data-toggle-sound]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.dataset.toggleSound;
        if (sid) this.toggleLayer(sid);
      });
    });
    this.drawerEl.querySelectorAll<HTMLButtonElement>('[data-rm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.dataset.rm;
        if (sid) this.toggleLayer(sid);
      });
    });
    this.drawerEl.querySelectorAll<HTMLInputElement>('input[type="range"]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const id = inp.dataset.id;
        const field = inp.dataset.field as 'gain' | 'pan' | 'density';
        if (id && field) {
          this.updateLayer(id, { [field]: Number(inp.value) });
        }
      });
    });

    const searchInp = this.drawerEl.querySelector<HTMLInputElement>('#sound-search-input');
    searchInp?.addEventListener('input', () => {
      this.searchQuery = searchInp.value;
      this.render();
      // Keep focus and caret at end
      const nextInp = this.drawerEl.querySelector<HTMLInputElement>('#sound-search-input');
      if (nextInp) {
        nextInp.focus();
        nextInp.setSelectionRange(nextInp.value.length, nextInp.value.length);
      }
    });

    this.drawerEl.querySelector('[data-action="save-recipe"]')?.addEventListener('click', () => {
      const nameInp = this.drawerEl.querySelector<HTMLInputElement>('#recipe-name-input');
      store.saveRecipe(nameInp?.value ?? '');
      this.audio.playRatchetClick(0.8);
      this.render();
    });

    this.drawerEl.querySelectorAll<HTMLButtonElement>('[data-load-recipe]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const r = store.loadRecipes().find((x) => x.name === btn.dataset.loadRecipe);
        if (r) this.onApplyRecipe(r);
      });
    });

    this.drawerEl.querySelectorAll<HTMLButtonElement>('[data-del-recipe]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.delRecipe) {
          store.deleteRecipe(btn.dataset.delRecipe);
          this.render();
        }
      });
    });
  }
}
