import { connect, type Socket } from 'node:net';

/** What clamd said about one stream. */
export type ScanVerdict =
  { readonly status: 'clean' } | { readonly status: 'infected'; readonly signature: string };

/** clamd could not give a verdict (unreachable, timeout, size limit, protocol error). */
export class ClamdError extends Error {
  constructor(
    message: string,
    /** True when clamd refused the stream as too large; retrying will not help. */
    readonly sizeLimit = false,
  ) {
    super(message);
    this.name = 'ClamdError';
  }
}

export interface ClamdOptions {
  readonly host: string;
  readonly port: number;
  readonly timeoutMs: number;
}

/** Largest chunk sent in one INSTREAM frame. */
const MAX_CHUNK = 64 * 1024;
const END_OF_STREAM = Buffer.alloc(4);

/** One INSTREAM frame: 4-byte big-endian length, then the bytes. */
export function frame(chunk: Buffer): Buffer {
  const header = Buffer.alloc(4);
  header.writeUInt32BE(chunk.length, 0);
  return Buffer.concat([header, chunk]);
}

/** Splits a buffer into frames of at most MAX_CHUNK bytes. */
export function* frames(chunk: Buffer): Generator<Buffer> {
  for (let offset = 0; offset < chunk.length; offset += MAX_CHUNK) {
    yield frame(chunk.subarray(offset, offset + MAX_CHUNK));
  }
}

/**
 * Parses clamd's reply to a z-command (NUL-terminated):
 * "stream: OK", "stream: Eicar-Test-Signature FOUND", or "... ERROR".
 */
export function parseReply(reply: string): ScanVerdict {
  const text = reply.replace(/\0+$/, '').trim();
  if (/^(stream|\d+): OK$/.test(text)) {
    return { status: 'clean' };
  }
  const found = /^(?:stream|\d+): (.+) FOUND$/.exec(text);
  if (found?.[1]) {
    return { status: 'infected', signature: found[1].trim() };
  }
  if (/size limit exceeded/i.test(text)) {
    throw new ClamdError(text, true);
  }
  throw new ClamdError(`Unexpected clamd reply: ${text.slice(0, 200)}`);
}

/**
 * Streams bytes to clamd with INSTREAM (https://docs.clamav.net/manual/Usage/Scanning.html)
 * and returns its verdict. Never resolves "clean" unless clamd said OK.
 */
export function scanStream(
  options: ClamdOptions,
  source: AsyncIterable<Buffer | Uint8Array | string>,
): Promise<ScanVerdict> {
  return new Promise<ScanVerdict>((resolve, reject) => {
    const socket = connect({ host: options.host, port: options.port });
    let reply = '';
    let settled = false;

    const finish = (outcome: { verdict: ScanVerdict } | { error: Error }): void => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if ('verdict' in outcome) resolve(outcome.verdict);
      else reject(outcome.error);
    };
    const settleFromReply = (): void => {
      try {
        finish({ verdict: parseReply(reply) });
      } catch (error) {
        finish({ error: error as Error });
      }
    };

    socket.setTimeout(options.timeoutMs, () =>
      finish({ error: new ClamdError(`clamd timed out after ${options.timeoutMs} ms`) }),
    );
    socket.on('data', (data: Buffer) => {
      reply += data.toString('utf8');
      if (reply.includes('\0')) settleFromReply();
    });
    socket.on('end', () => {
      if (reply.length > 0) settleFromReply();
      else finish({ error: new ClamdError('clamd closed the connection without a reply') });
    });
    socket.on('error', (error) => {
      // clamd may close mid-upload after a size-limit reply; prefer the reply.
      if (reply.length > 0) settleFromReply();
      else finish({ error: new ClamdError(`clamd connection failed: ${error.message}`) });
    });
    socket.on('connect', () => {
      void pump(socket, source).catch((error: unknown) => {
        if (reply.length > 0) settleFromReply();
        else finish({ error: new ClamdError(`Reading the file failed: ${String(error)}`) });
      });
    });
  });
}

async function pump(
  socket: Socket,
  source: AsyncIterable<Buffer | Uint8Array | string>,
): Promise<void> {
  await write(socket, Buffer.from('zINSTREAM\0'));
  for await (const chunk of source) {
    if (socket.destroyed) return;
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    for (const piece of frames(buffer)) {
      await write(socket, piece);
    }
  }
  if (!socket.destroyed) await write(socket, END_OF_STREAM);
}

function write(socket: Socket, data: Buffer): Promise<void> {
  return new Promise((resolve, reject) => {
    if (socket.destroyed) {
      resolve();
      return;
    }
    socket.write(data, (error) => (error ? reject(error) : resolve()));
  });
}

/** PING/PONG health check. */
export function ping(options: ClamdOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: options.host, port: options.port });
    let reply = '';
    const done = (ok: boolean): void => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(Math.min(options.timeoutMs, 5_000), () => done(false));
    socket.on('connect', () => socket.write('zPING\0'));
    socket.on('data', (data: Buffer) => {
      reply += data.toString('utf8');
      if (reply.includes('\0')) done(reply.startsWith('PONG'));
    });
    socket.on('error', () => done(false));
    socket.on('end', () => done(reply.startsWith('PONG')));
  });
}
