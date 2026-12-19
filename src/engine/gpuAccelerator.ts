import type { LocalComputeCapabilities } from '../types/chess';

interface NavigatorWithGPU {
  gpu?: {
    requestAdapter: (opts?: { powerPreference?: string }) => Promise<{
      info?: { description?: string; vendor?: string; architecture?: string };
    } | null>;
  };
}

class LocalGPUAccelerator {
  private initPromise: Promise<void> | null = null;
  private capabilities: LocalComputeCapabilities;

  constructor() {
    const cpuCores =
      typeof navigator !== 'undefined' && navigator.hardwareConcurrency
        ? navigator.hardwareConcurrency
        : 2;
    const workerThreads = Math.max(1, Math.min(2, Math.floor(cpuCores * 0.75)));

    this.capabilities = {
      cpuCores,
      workerThreads,
      gpuBackend: 'Standard Compositor',
      gpuLabel: 'Hardware Composited',
      offlineReady: typeof navigator !== 'undefined' && 'serviceWorker' in navigator,
    };
  }

  public async initialize(): Promise<LocalComputeCapabilities> {
    if (this.initPromise) {
      await this.initPromise;
      return this.capabilities;
    }

    this.initPromise = (async () => {
      if (typeof window === 'undefined') return;

      // Probe WebGPU adapter for hardware capability display
      const nav = navigator as unknown as NavigatorWithGPU;
      if (nav.gpu) {
        try {
          const adapter = await nav.gpu.requestAdapter({ powerPreference: 'high-performance' });
          if (adapter) {
            const desc = adapter.info?.description || adapter.info?.vendor || 'Local WebGPU';
            this.capabilities = {
              ...this.capabilities,
              gpuBackend: 'WebGPU Adapter',
              gpuLabel: desc.trim() || 'Local WebGPU',
            };
            return;
          }
        } catch {
          // Fall through cleanly to WebGL2 detection
        }
      }

      // Probe WebGL2 local GPU hardware compositing for 3D board rendering
      try {
        const canvas = document.createElement('canvas');
        const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
        if (gl) {
          const ext = gl.getExtension('WEBGL_debug_renderer_info');
          const renderer = ext
            ? (gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) as string | null)
            : null;
          this.capabilities = {
            ...this.capabilities,
            gpuBackend: 'WebGL2 Hardware',
            gpuLabel: renderer ? renderer.slice(0, 48) : 'Local GPU',
          };
          gl.getExtension('WEBGL_lose_context')?.loseContext();
        }
      } catch {
        // Keep standard compositor label
      }
    })();

    await this.initPromise;
    return this.capabilities;
  }

  public getCapabilitiesSync(): LocalComputeCapabilities {
    return this.capabilities;
  }
}

export const gpuAccelerator = new LocalGPUAccelerator();
