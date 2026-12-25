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

    client.on('data', (chunk) => {
      state.up += chunk.length;
      const wait = Math.max(0, established - performance.now()) + up.send(chunk.length) + oneWay;
      setTimeout(() => origin.writable && origin.write(chunk), wait);
    });

    let window = INITIAL_WINDOW;
    let inFlight = 0;
    const queue = [];
    const pump = () => {
      while (queue.length > 0 && inFlight < window) {
        const packet = queue.shift();
        inFlight += packet.length;
        const wait = down.send(packet.length) + oneWay;
        setTimeout(() => {
          state.down += packet.length;
          if (client.writable) client.write(packet);
        }, wait);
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

    const close = () => {
      client.destroy();
      origin.destroy();
      sockets.delete(client);
      sockets.delete(origin);
    };
    for (const s of [client, origin]) s.on('close', close).on('error', close);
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
