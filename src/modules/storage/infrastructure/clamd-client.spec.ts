import { createServer, type AddressInfo, type Server } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { ClamdError, frame, frames, parseReply, ping, scanStream } from './clamd-client.js';

describe('INSTREAM framing', () => {
  it('prefixes each chunk with its 4-byte big-endian length', () => {
    const framed = frame(Buffer.from('abc'));
    expect([...framed.subarray(0, 4)]).toEqual([0, 0, 0, 3]);
    expect(framed.subarray(4).toString()).toBe('abc');
  });

  it('splits large chunks into 64 KiB frames', () => {
    const parts = [...frames(Buffer.alloc(64 * 1024 * 2 + 10))];
    expect(parts.map((part) => part.readUInt32BE(0))).toEqual([65_536, 65_536, 10]);
  });
});

describe('parseReply', () => {
  it('reads clean, infected and error replies', () => {
    expect(parseReply('stream: OK\0')).toEqual({ status: 'clean' });
    expect(parseReply('stream: Eicar-Test-Signature FOUND\0')).toEqual({
      status: 'infected',
      signature: 'Eicar-Test-Signature',
    });
    expect(() => parseReply('INSTREAM size limit exceeded. ERROR\0')).toThrow(ClamdError);
    try {
      parseReply('INSTREAM size limit exceeded. ERROR');
    } catch (error) {
      expect((error as ClamdError).sizeLimit).toBe(true);
    }
    expect(() => parseReply('UNKNOWN COMMAND\0')).toThrow(/Unexpected clamd reply/);
  });
});

/** A tiny fake clamd: decodes INSTREAM frames and answers from the payload. */
function fakeClamd(answer: (payload: Buffer) => string): Promise<Server> {
  const server = createServer((socket) => {
    let buffer = Buffer.alloc(0);
    let commandRead = false;
    const chunks: Buffer[] = [];
    socket.on('data', (data: Buffer) => {
      buffer = Buffer.concat([buffer, data]);
      if (!commandRead) {
        const end = buffer.indexOf(0);
        if (end === -1) return;
        const command = buffer.subarray(0, end).toString();
        buffer = buffer.subarray(end + 1);
        commandRead = true;
        if (command === 'zPING') {
          socket.end('PONG\0');
          return;
        }
      }
      while (buffer.length >= 4) {
        const length = buffer.readUInt32BE(0);
        if (length === 0) {
          socket.end(answer(Buffer.concat(chunks)));
          return;
        }
        if (buffer.length < 4 + length) return;
        chunks.push(buffer.subarray(4, 4 + length));
        buffer = buffer.subarray(4 + length);
      }
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

let server: Server | undefined;
afterEach(() => {
  server?.close();
  server = undefined;
});

function optionsFor(target: Server) {
  return { host: '127.0.0.1', port: (target.address() as AddressInfo).port, timeoutMs: 2_000 };
}

async function* chunksOf(...parts: string[]) {
  for (const part of parts) yield Buffer.from(part);
}

describe('scanStream', () => {
  it('streams every byte and reports clean files', async () => {
    let received = '';
    server = await fakeClamd((payload) => {
      received = payload.toString();
      return 'stream: OK\0';
    });
    await expect(scanStream(optionsFor(server), chunksOf('hello ', 'world'))).resolves.toEqual({
      status: 'clean',
    });
    expect(received).toBe('hello world');
  });

  it('reports the signature of an infected file', async () => {
    server = await fakeClamd(() => 'stream: Eicar-Test-Signature FOUND\0');
    await expect(scanStream(optionsFor(server), chunksOf('X5O!P%@AP'))).resolves.toEqual({
      status: 'infected',
      signature: 'Eicar-Test-Signature',
    });
  });

  it('fails (never "clean") when clamd is unreachable', async () => {
    server = await fakeClamd(() => 'stream: OK\0');
    const options = optionsFor(server);
    server.close();
    server = undefined;
    await expect(scanStream(options, chunksOf('data'))).rejects.toBeInstanceOf(ClamdError);
  });

  it('answers PING', async () => {
    server = await fakeClamd(() => '');
    await expect(ping(optionsFor(server))).resolves.toBe(true);
  });
});
