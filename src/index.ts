export { OtsClient } from "./ots-client.js";
export * from "./types.js";

import { config } from "dotenv";
import { OtsSseServer } from "./sse_server.js";
import { OtsStdioServer } from "./stdio_server.js";
import { Config, ServerConfig, ServerMode } from "./types.js";
import logger from "./utils/logger.js";

// Load environment variables
config();

/**
 * Starts the OpenTimeStamps MCP server
 */
export async function main() {
  // Get configuration from environment
  const calendarServers = process.env.OTS_CALENDAR_SERVERS?.split(",") || [];
  const bitcoinRpcUrl = process.env.BITCOIN_RPC_URL || "";
  const bitcoinRpcUser = process.env.BITCOIN_RPC_USER || "";
  const bitcoinRpcPassword = process.env.BITCOIN_RPC_PASSWORD || "";
  
  const config: Config = {
    calendarServers: calendarServers.length > 0 ? calendarServers : undefined,
    bitcoinRpcUrl: bitcoinRpcUrl || undefined,
    bitcoinRpcUser: bitcoinRpcUser || undefined,
    bitcoinRpcPassword: bitcoinRpcPassword || undefined,
  };
  
  const mode =
    (process.env.SERVER_MODE?.toLowerCase() as ServerMode) || ServerMode.STDIO;

  const serverConfig: ServerConfig = {
    port: parseInt(process.env.PORT || "3000"),
    mode,
  };

  try {
    const server =
      mode === "sse"
        ? new OtsSseServer(config, serverConfig)
        : new OtsStdioServer(config);

    await server.start();
  } catch (error) {
    logger.error({ error }, "Failed to start server");
    process.exit(1);
  }
}

// Only run if this file is being executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    logger.error({ error }, "Unhandled error");
    process.exit(1);
  });
}
