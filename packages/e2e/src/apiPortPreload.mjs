/**
 * Node preload (`--import`) used when spawning packages/api/src/server.ts.
 *
 * server.ts listens on a hardcoded port (3000) and has no port setting. To run the REAL,
 * unmodified server on a free port, this redirects `listen({ port: 3000 })` to the port in
 * DTAPLINE_E2E_API_PORT. If server.ts ever gains a PORT setting, this file can be deleted.
 */
import net from "node:net"
import process from "node:process"

const HARDCODED_PORT = 3000
const port = Number(process.env.DTAPLINE_E2E_API_PORT)

if (Number.isInteger(port) && port > 0) {
  const originalListen = net.Server.prototype.listen
  net.Server.prototype.listen = function(...args) {
    const [first] = args
    if (first === HARDCODED_PORT) {
      args[0] = port
    } else if (first !== null && typeof first === "object" && first.port === HARDCODED_PORT) {
      args[0] = { ...first, port }
    }
    return originalListen.apply(this, args)
  }
}
