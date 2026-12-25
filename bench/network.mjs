// A slow mobile network in user space: a TCP proxy that adds round-trip time,
// TCP slow start and one shared bandwidth-limited link per direction.
//
// Chrome's own throttling delays whole requests and ignores connection setup.
// Here the real TLS and HTTP/2 bytes go through the slow link, so handshakes,
// request chains and competing downloads cost what they cost on a phone.
// No root access and no `tc` are necessary.

import net from 'node:net';

const MSS = 1460;
const INITIAL_WINDOW = 10 * MSS; // RFC 6928

/** Lighthouse "Slow 4G": 150 ms RTT, 1.6 Mbit/s down, 750 kbit/s up. */
export const SLOW_4G = { rttMs: 150, downKbps: 1600, upKbps: 750 };

/** One direction of the shared radio link: packets leave one after the other. */
class Link {
  constructor(kbps) {
    this.bytesPerMs = kbps / 8;
    this.freeAt = 0;
  }
  /** Returns the ms until `bytes` have fully left the link. */
  send(bytes) {
    const now = performance.now();
    this.freeAt = Math.max(now, this.freeAt) + bytes / this.bytesPerMs;
    return this.freeAt - now;
  }
}

export async function startSlowProxy(targetPort, profile = SLOW_4G) {
  const oneWay = profile.rttMs / 2;
  const state = { down: 0, up: 0, connections: 0, offline: false };
  const down = new Link(profile.downKbps);
  const up = new Link(profile.upKbps);
  const sockets = new Set();

  const server = net.createServer({ noDelay: true }, (client) => {
    if (state.offline) return client.destroy();
    state.connections++;
    const origin = net.connect({ port: targetPort, host: '127.0.0.1', noDelay: true });
    sockets.add(client).add(origin);
    // The kernel accepted this connection at once. A real SYN/SYN-ACK takes one
    // round trip, so the first client bytes wait for that time.
    const established = performance.now() + profile.rttMs;

    let upChain = Promise.resolve();
    client.on('data', (chunk) => {
      state.up += chunk.length;
      const deliverAt =
        performance.now() +
        Math.max(0, established - performance.now()) +
        up.send(chunk.length) +
        oneWay;
      upChain = upChain.then(
        () =>
          new Promise((resolve) =>
            setTimeout(
              () => {
                if (origin.writable) origin.write(chunk);
                resolve();
              },
              Math.max(0, deliverAt - performance.now()),
            ),
          ),
      );
    });

    let window = INITIAL_WINDOW;
    let inFlight = 0;
    let pendingWrites = 0;
    let originEnded = false;
    const queue = [];
    const maybeEndClient = () => {
      if (originEnded && queue.length === 0 && pendingWrites === 0 && !client.destroyed) {
        client.end();
      }
    };
    let downChain = Promise.resolve();
    const pump = () => {
      while (queue.length > 0 && inFlight < window) {
        const packet = queue.shift();
        inFlight += packet.length;
        pendingWrites++;
        const wait = down.send(packet.length) + oneWay;
        const deliverAt = performance.now() + wait;
        downChain = downChain.then(
          () =>
            new Promise((resolve) =>
              setTimeout(
                () => {
                  state.down += packet.length;
                  if (client.writable) client.write(packet);
                  pendingWrites--;
                  maybeEndClient();
                  resolve();
                },
                Math.max(0, deliverAt - performance.now()),
              ),
            ),
        );
        setTimeout(() => {
          inFlight -= packet.length;
          window += packet.length; // slow start, no loss
          pump();
        }, wait + oneWay);
      }
      if (queue.length > 200) origin.pause();
      else origin.resume();
    };
    origin.on('data', (chunk) => {
      for (let i = 0; i < chunk.length; i += MSS) queue.push(chunk.subarray(i, i + MSS));
      pump();
    });
    origin.on('end', () => {
      originEnded = true;
      maybeEndClient();
    });

    const close = () => {
      client.destroy();
      origin.destroy();
      sockets.delete(client);
      sockets.delete(origin);
    };
    client.on('close', close).on('error', close);
    origin.on('error', close);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: server.address().port,
    state,
    setOffline(offline) {
      state.offline = offline;
      if (offline) for (const s of sockets) s.destroy();
    },
    close() {
      for (const s of sockets) s.destroy();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
