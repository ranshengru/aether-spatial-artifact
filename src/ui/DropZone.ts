import { analyzePhotoLocally, tryEnhanceWithCloudTune } from '../core/photoAnalyzer';
import { store } from '../core/state';

export class DropZone {
  private dragDepth = 0;

  constructor(
    private viewportEl: HTMLElement,
    private dropVeilEl: HTMLElement,
    private inputEl: HTMLInputElement,
    private onPhotoLoaded: (img: HTMLImageElement) => void
  ) {
    this.bindEvents();
  }

  private bindEvents(): void {
    this.inputEl.addEventListener('change', () => {
      const file = this.inputEl.files?.[0];
      if (file) void this.handleFile(file);
      this.inputEl.value = '';
    });

    this.viewportEl.addEventListener('dragenter', (e) => {
      e.preventDefault();
      this.dragDepth++;
      this.dropVeilEl.classList.add('is-dragging');
    });

    this.viewportEl.addEventListener('dragover', (e) => {
      e.preventDefault();
    });

    this.viewportEl.addEventListener('dragleave', (e) => {
      e.preventDefault();
      this.dragDepth = Math.max(0, this.dragDepth - 1);
      if (this.dragDepth === 0) {
        this.dropVeilEl.classList.remove('is-dragging');
      }
    });

    this.viewportEl.addEventListener('drop', (e) => {
      e.preventDefault();
      this.dragDepth = 0;
      this.dropVeilEl.classList.remove('is-dragging');
      const file = e.dataTransfer?.files?.[0];
      if (file && file.type.startsWith('image/')) {
        void this.handleFile(file);
      }
    });
  }

  private async handleFile(file: File): Promise<void> {
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImage(url);
      const profile = analyzePhotoLocally(img, file.name);
      store.patch({
        photoProfile: profile,
        photoDeveloping: 1,
      });
      this.onPhotoLoaded(img);

      // 若部署了可选的云端多模态接口，后台无感微调天气/电台独白
      void tryEnhanceWithCloudTune(img).then((enhanced) => {
        if (!enhanced || store.current.photoProfile !== profile) return;
        const merged = {
          ...profile,
          ...enhanced,
        };
        store.patch({
          photoProfile: merged,
          radioText: merged.monologue,
        });
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}
