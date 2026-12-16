import { Chess } from 'chess.js';
import type { LocalComputeCapabilities, PieceType } from '../types/chess';

// Minimal WebGPU type declarations so TypeScript builds cleanly without @webgpu/types
interface MinimalGPUBuffer {
  getMappedRange: () => ArrayBuffer;
  unmap: () => void;
  mapAsync: (mode: number) => Promise<void>;
  destroy: () => void;
}

interface MinimalGPUDevice {
  createShaderModule: (desc: { code: string }) => unknown;
  createComputePipeline: (desc: unknown) => {
    getBindGroupLayout: (index: number) => unknown;
  };
  createBuffer: (desc: { size: number; usage: number; mappedAtCreation?: boolean }) => MinimalGPUBuffer;
  createBindGroup: (desc: unknown) => unknown;
  createCommandEncoder: () => {
    beginComputePass: () => {
      setPipeline: (p: unknown) => void;
      setBindGroup: (index: number, bg: unknown) => void;
      dispatchWorkgroups: (x: number) => void;
      end: () => void;
    };
    copyBufferToBuffer: (
      src: MinimalGPUBuffer,
      srcOffset: number,
      dst: MinimalGPUBuffer,
      dstOffset: number,
      size: number
    ) => void;
    finish: () => unknown;
  };
  queue: {
    submit: (cmds: unknown[]) => void;
  };
}

interface MinimalGPUAdapter {
  info?: { description?: string; vendor?: string; architecture?: string };
  requestDevice: () => Promise<MinimalGPUDevice>;
}

interface NavigatorWithGPU {
  gpu?: {
    requestAdapter: (opts?: { powerPreference?: string }) => Promise<MinimalGPUAdapter | null>;
  };
}

// WGSL Compute Shader: evaluates a batch of chess successor boards in parallel on the local GPU
// Board encoding: 64 i32 values per board (+1..+6 = White P,N,B,R,Q,K; -1..-6 = Black; 0 = empty)
const CHESS_EVAL_WGSL = /* wgsl */ `
struct Params {
  boardCount: u32,
  sideSign: i32,
};

@group(0) @binding(0) var<storage, read> boards: array<i32>;
@group(0) @binding(1) var<storage, read_write> scores: array<i32>;
@group(0) @binding(2) var<uniform> params: Params;

fn pieceBaseValue(absType: i32) -> i32 {
  if (absType == 1) { return 88; }
  if (absType == 2) { return 320; }
  if (absType == 3) { return 345; }
  if (absType == 4) { return 495; }
  if (absType == 5) { return 990; }
  return 0;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let bIdx = gid.x;
  if (bIdx >= params.boardCount) {
    return;
  }

  let offset = bIdx * 64u;
  var whiteScore: i32 = 0;

  for (var sq: u32 = 0u; sq < 64u; sq = sq + 1u) {
    let cell = boards[offset + sq];
    if (cell == 0) {
      continue;
    }

    let isWhite = cell > 0;
    let absType = abs(cell);
    let rank = i32(sq / 8u);
    let file = i32(sq % 8u);

    // Center proximity bonus (d4/e4/d5/e5 highest)
    let centerFile = 3 - abs(file * 2 - 7) / 2;
    let centerRank = 3 - abs(rank * 2 - 7) / 2;
    let centerBonus = (centerFile + centerRank) * 6;

    // Advancement bonus for pawns and minor pieces
    var advance = 0;
    if (isWhite) {
      advance = (7 - rank) * 5;
    } else {
      advance = rank * 5;
    }

    var val = pieceBaseValue(absType);
    if (absType == 1) {
      val = val + advance + centerBonus / 2;
    } else if (absType == 2 || absType == 3) {
      val = val + centerBonus + advance / 2;
    } else if (absType == 4) {
      val = val + centerBonus / 3;
    } else if (absType == 5) {
      val = val + centerBonus / 2;
    }

    if (isWhite) {
      whiteScore = whiteScore + val;
    } else {
      whiteScore = whiteScore - val;
    }
  }

  scores[bIdx] = whiteScore * params.sideSign;
}
`;

const PIECE_CODE: Record<PieceType, number> = {
  p: 1,
  n: 2,
  b: 3,
  r: 4,
  q: 5,
  k: 6,
};

// WebGPU buffer usage & map mode bitmasks per W3C spec
const GPUBufferUsage = {
  MAP_READ: 0x0001,
  COPY_SRC: 0x0004,
  COPY_DST: 0x0008,
  UNIFORM: 0x0040,
  STORAGE: 0x0080,
};
const GPUMapMode = { READ: 0x0001 };

class LocalGPUAccelerator {
  private device: MinimalGPUDevice | null = null;
  private pipeline: { getBindGroupLayout: (index: number) => unknown } | null = null;
  private initPromise: Promise<void> | null = null;
  private capabilities: LocalComputeCapabilities;

  constructor() {
    const cpuCores =
      typeof navigator !== 'undefined' && navigator.hardwareConcurrency
        ? navigator.hardwareConcurrency
        : 2;
    const workerThreads = Math.max(1, Math.min(4, Math.floor(cpuCores * 0.75)));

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

      // 1. Try native WebGPU Compute first (desktop Chrome/Edge/Safari & modern mobile GPUs)
      const nav = navigator as unknown as NavigatorWithGPU;
      if (nav.gpu) {
        try {
          const adapter = await nav.gpu.requestAdapter({ powerPreference: 'high-performance' });
          if (adapter) {
            const device = await adapter.requestDevice();
            const shaderModule = device.createShaderModule({ code: CHESS_EVAL_WGSL });
            const pipeline = device.createComputePipeline({
              layout: 'auto',
              compute: {
                module: shaderModule,
                entryPoint: 'main',
              },
            });

            this.device = device;
            this.pipeline = pipeline;
            const desc = adapter.info?.description || adapter.info?.vendor || 'Local WebGPU';
            this.capabilities = {
              ...this.capabilities,
              gpuBackend: 'WebGPU Compute',
              gpuLabel: desc.trim() || 'Local WebGPU',
            };
            return;
          }
        } catch {
          // Fall through cleanly to WebGL2 detection
        }
      }

      // 2. Fallback: verify WebGL2 local GPU hardware compositing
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

  public isWebGPUComputeActive(): boolean {
    return Boolean(this.device && this.pipeline);
  }

  /**
   * Encodes all legal successor positions and scores them in parallel on the local GPU
   * via our WGSL compute shader to guide root move ordering before CPU search.
   */
  public async prescoreLegalMovesOnGPU(
    fen: string,
    legalMoveSans: string[]
  ): Promise<number[] | null> {
    if (!this.device || !this.pipeline || legalMoveSans.length === 0) {
      return null;
    }

    let boardBuf: MinimalGPUBuffer | null = null;
    let scoreBuf: MinimalGPUBuffer | null = null;
    let readBuf: MinimalGPUBuffer | null = null;
    let paramsBuf: MinimalGPUBuffer | null = null;

    try {
      const chess = new Chess(fen);
      const sideSign = chess.turn() === 'w' ? 1 : -1;
      const count = legalMoveSans.length;
      const packed = new Int32Array(count * 64);

      for (let i = 0; i < count; i++) {
        const applied = chess.move(legalMoveSans[i]);
        if (!applied) continue;
        const board = chess.board();
        const base = i * 64;
        for (let r = 0; r < 8; r++) {
          for (let c = 0; c < 8; c++) {
            const cell = board[r][c];
            if (!cell) continue;
            const code = PIECE_CODE[cell.type];
            packed[base + r * 8 + c] = cell.color === 'w' ? code : -code;
          }
        }
        chess.undo();
      }

      boardBuf = this.device.createBuffer({
        size: packed.byteLength,
        usage: GPUBufferUsage.STORAGE,
        mappedAtCreation: true,
      });
      new Int32Array(boardBuf.getMappedRange()).set(packed);
      boardBuf.unmap();

      const scoreByteSize = count * 4;
      scoreBuf = this.device.createBuffer({
        size: scoreByteSize,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
      });

      readBuf = this.device.createBuffer({
        size: scoreByteSize,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });

      paramsBuf = this.device.createBuffer({
        size: 16,
        usage: GPUBufferUsage.UNIFORM,
        mappedAtCreation: true,
      });
      const paramsView = new DataView(paramsBuf.getMappedRange());
      paramsView.setUint32(0, count, true);
      paramsView.setInt32(4, sideSign, true);
      paramsBuf.unmap();

      const bindGroup = this.device.createBindGroup({
        layout: this.pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: boardBuf } },
          { binding: 1, resource: { buffer: scoreBuf } },
          { binding: 2, resource: { buffer: paramsBuf } },
        ],
      });

      const encoder = this.device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(this.pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(Math.ceil(count / 64));
      pass.end();
      encoder.copyBufferToBuffer(scoreBuf, 0, readBuf, 0, scoreByteSize);

      this.device.queue.submit([encoder.finish()]);
      await readBuf.mapAsync(GPUMapMode.READ);
      const out = Array.from(new Int32Array(readBuf.getMappedRange().slice(0)));
      readBuf.unmap();

      return out;
    } catch {
      return null;
    } finally {
      boardBuf?.destroy();
      scoreBuf?.destroy();
      readBuf?.destroy();
      paramsBuf?.destroy();
    }
  }
}

export const gpuAccelerator = new LocalGPUAccelerator();
