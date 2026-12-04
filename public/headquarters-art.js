export class HeadquartersArt {
  constructor(map, canvas, doors, lighting, invalidate, fallback) {
    this.canvas = canvas;
    this.abort = new AbortController();
    canvas.dataset.boardArt = 'loading';
    this.fail = () => {
      if (this.abort.signal.aborted) return;
      this.renderer?.dispose();
      this.renderer = null;
      canvas.dataset.boardArt = 'fallback';
      this.abort.abort();
      fallback();
      invalidate();
    };
    const mobile = typeof matchMedia === 'function' && matchMedia('(max-width: 720px)').matches;
    this.ready = import('/generated/headquarters-scene.js')
      .then(({ loadHeadquarters }) => loadHeadquarters(map, doors, lighting, this.fail, this.abort.signal, mobile ? 'lod1' : 'lod0'))
      .then(renderer => {
        if (this.abort.signal.aborted) return;
        if (!renderer) return this.fail();
        this.renderer = renderer;
        canvas.dataset.boardLod = renderer.lod;
        invalidate();
        return renderer;
      })
      .catch(this.fail);
  }

  async enablePresentation(options) {
    const renderer = await this.ready;
    return renderer?.enablePresentation(options);
  }

  draw(...args) {
    if (!this.renderer) return false;
    try {
      this.renderer.draw(...args);
      if (!this.renderer) return false;
      if (this.canvas.dataset.boardArt !== 'full') this.canvas.dataset.boardArt = 'full';
      return true;
    } catch {
      this.fail();
      return false;
    }
  }

  disconnect() {
    this.abort.abort();
    this.renderer = null;
  }
}
