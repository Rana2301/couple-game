import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_FRAME_BYTES = 64 * 1024; // 64 KB cap per WebSocket message to prevent DoS

function encodeFrame(opcode, payloadBuf) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

export class WebSocketConnection extends EventEmitter {
  constructor(socket, context = {}) {
    super();
    this.socket = socket;
    this.context = context;
    this.closed = false;
    this.buffer = Buffer.alloc(0);
    this.fragmentOpcode = null;
    this.fragmentChunks = [];
    this.fragmentTotalBytes = 0;
    this.isAlive = true;

    socket.on('data', (chunk) => this.onData(chunk));
    socket.on('close', () => this.cleanup());
    socket.on('error', () => this.cleanup());
  }

  sendJson(obj) {
    if (this.closed) return;
    const data = Buffer.from(JSON.stringify(obj), 'utf8');
    if (data.length > MAX_FRAME_BYTES) return;
    try {
      this.socket.write(encodeFrame(0x1, data));
    } catch {
      this.cleanup();
    }
  }

  ping() {
    if (this.closed) return;
    try {
      this.socket.write(encodeFrame(0x9, Buffer.alloc(0)));
    } catch {
      this.cleanup();
    }
  }

  close(code = 1000, reason = '') {
    if (this.closed) return;
    this.closed = true;
    try {
      const reasonBuf = Buffer.from(reason.slice(0, 120), 'utf8');
      const buf = Buffer.alloc(2 + reasonBuf.length);
      buf.writeUInt16BE(code, 0);
      reasonBuf.copy(buf, 2);
      this.socket.end(encodeFrame(0x8, buf));
    } catch {
      this.socket.destroy();
    }
    this.emit('close');
  }

  cleanup() {
    if (this.closed) return;
    this.closed = true;
    this.emit('close');
  }

  onData(chunk) {
    if (this.closed) return;
    if (this.buffer.length + chunk.length > MAX_FRAME_BYTES * 2) {
      this.close(1009, 'Frame buffer exceeded');
      return;
    }
    this.buffer = Buffer.concat([this.buffer, chunk]);

    while (this.buffer.length >= 2) {
      const firstByte = this.buffer[0];
      const secondByte = this.buffer[1];
      const fin = (firstByte & 0x80) !== 0;
      const opcode = firstByte & 0x0f;
      const masked = (secondByte & 0x80) !== 0;
      let payloadLen = secondByte & 0x7f;
      let offset = 2;

      if (!masked) {
        // RFC 6455 requires all client-to-server frames to be masked
        this.close(1002, 'Unmasked client frame');
        return;
      }

      if (payloadLen === 126) {
        if (this.buffer.length < offset + 2) return;
        payloadLen = this.buffer.readUInt16BE(offset);
        offset += 2;
      } else if (payloadLen === 127) {
        if (this.buffer.length < offset + 8) return;
        const bigLen = this.buffer.readBigUInt64BE(offset);
        if (bigLen > BigInt(MAX_FRAME_BYTES)) {
          this.close(1009, 'Payload too large');
          return;
        }
        payloadLen = Number(bigLen);
        offset += 8;
      }

      if (payloadLen > MAX_FRAME_BYTES) {
        this.close(1009, 'Payload too large');
        return;
      }

      if (this.buffer.length < offset + 4 + payloadLen) return;

      const maskKey = this.buffer.subarray(offset, offset + 4);
      offset += 4;
      const maskedPayload = this.buffer.subarray(offset, offset + payloadLen);
      this.buffer = this.buffer.subarray(offset + payloadLen);

      const payload = Buffer.alloc(payloadLen);
      for (let i = 0; i < payloadLen; i++) {
        payload[i] = maskedPayload[i] ^ maskKey[i % 4];
      }

      this.handleFrame(fin, opcode, payload);
    }
  }

  handleFrame(fin, opcode, payload) {
    if (opcode === 0x8) {
      this.close(1000, 'Normal closure');
      return;
    }
    if (opcode === 0x9) {
      // Ping -> Pong
      try {
        this.socket.write(encodeFrame(0xA, payload));
      } catch {
        this.cleanup();
      }
      return;
    }
    if (opcode === 0xA) {
      this.isAlive = true;
      return;
    }

    if (opcode === 0x1 || opcode === 0x2) {
      if (fin) {
        if (opcode === 0x1) {
          this.emit('message', payload.toString('utf8'));
        }
      } else {
        this.fragmentOpcode = opcode;
        this.fragmentChunks = [payload];
        this.fragmentTotalBytes = payload.length;
      }
      return;
    }

    if (opcode === 0x0 && this.fragmentOpcode !== null) {
      this.fragmentTotalBytes += payload.length;
      if (this.fragmentTotalBytes > MAX_FRAME_BYTES) {
        this.close(1009, 'Fragmented message too large');
        return;
      }
      this.fragmentChunks.push(payload);
      if (fin) {
        const full = Buffer.concat(this.fragmentChunks);
        const op = this.fragmentOpcode;
        this.fragmentOpcode = null;
        this.fragmentChunks = [];
        this.fragmentTotalBytes = 0;
        if (op === 0x1) {
          this.emit('message', full.toString('utf8'));
        }
      }
    }
  }
}

export function upgradeToWebSocket(req, socket, head, context = {}) {
  const key = req.headers['sec-websocket-key'];
  const upgradeHeader = (req.headers.upgrade || '').toLowerCase();
  if (!key || upgradeHeader !== 'websocket') {
    socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
    socket.destroy();
    return null;
  }

  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  const headers = [
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${accept}`,
    '\r\n'
  ];
  socket.write(headers.join('\r\n'));

  const ws = new WebSocketConnection(socket, context);
  if (head && head.length > 0) {
    ws.onData(head);
  }
  return ws;
}
