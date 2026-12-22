import { ServerDecoder, type ServerMsg } from "@echo/shared";
import type { Conn } from "../src/room.js";

/** A fake connection that decodes what the room sends. */
export class FakeConn implements Conn {
  got: ServerMsg[] = [];
  closed: { code: number; reason: string } | null = null;
  buffered = 0;
  private readonly dec = new ServerDecoder(); // one stream decoder per connection, like the client's
  send(data: Uint8Array): void {
    this.got.push(this.dec.decode(data));
  }
  close(code: number, reason: string): void {
    this.closed = { code, reason };
  }
  last<T extends ServerMsg["t"]>(t: T): Extract<ServerMsg, { t: T }> | undefined {
    return this.got.filter((m) => m.t === t).at(-1) as Extract<ServerMsg, { t: T }> | undefined;
  }
}
