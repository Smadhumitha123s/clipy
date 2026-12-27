import { mkdtempSync, openSync, closeSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readPiece } from "../src/localWorker.js";

describe("localWorker readPiece", () => {
  it("loops across short reads until the full piece is filled", () => {
    const pcm = Buffer.alloc(8);
    pcm.writeInt16LE(16384, 0);
    pcm.writeInt16LE(-16384, 2);
    pcm.writeInt16LE(8192, 4);
    pcm.writeInt16LE(-8192, 6);

    let calls = 0;
    const positions: Array<number | null> = [];
    const fakeRead = ((_fd: number, buf: Uint8Array, offset: number, length: number, position: number | null) => {
      calls += 1;
      positions.push(position);
      const take = Math.min(3, length);
      pcm.copy(Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength), offset, position! - 44, position! - 44 + take);
      return take;
    }) as typeof import("node:fs").readSync;

    const samples = readPiece(
      0,
      { path: "test.wav", dataOffset: 44, dataBytes: 8, sampleRate: 4 },
      { index: 0, startSec: 0, durSec: 1 },
      fakeRead,
    );

    expect(calls).toBe(3);
    expect(positions).toEqual([44, 47, 50]);
    expect(Array.from(samples)).toEqual([0.5, -0.5, 0.25, -0.25]);
  });

  it("throws on a truncated WAV instead of returning zero-filled silence", () => {
    const dir = mkdtempSync(join(tmpdir(), "clipy-worker-test-"));
    const wavPath = join(dir, "truncated.wav");
    try {
      // Header claims 8 bytes of PCM, file holds only 4.
      writeFileSync(wavPath, Buffer.concat([Buffer.alloc(44), Buffer.from([1, 0, 2, 0])]));
      const fd = openSync(wavPath, "r");
      try {
        expect(() =>
          readPiece(
            fd,
            { path: wavPath, dataOffset: 44, dataBytes: 8, sampleRate: 4 },
            { index: 0, startSec: 0, durSec: 1 },
          ),
        ).toThrow(/unexpected end of audio.*read 4 of 8 bytes/);
      } finally {
        closeSync(fd);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
