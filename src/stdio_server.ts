import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
} from "@modelcontextprotocol/sdk/types.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  Config,
  OtsServer,
  OtsError,
  CalculateHashArgs,
  CalculateHashSchema,
  StampHashArgs,
  StampHashSchema,
  LoadProofArgs,
  LoadProofSchema,
  InfoProofArgs,
  InfoProofSchema,
  UpgradeProofArgs,
  UpgradeProofSchema,
  VerifyProofArgs,
  VerifyProofSchema,
} from "./types.js";
import { OtsClient } from "./ots-client.js";
import logger from "./utils/logger.js";

/**
 * OpenTimeStamps MCP Server using STDIO transport
 */
export class OtsStdioServer implements OtsServer {
  private server: Server;
  private client: OtsClient;

  constructor(config: Config) {
    this.client = new OtsClient(config);

    this.server = new Server(
      {
        name: "opentimestamps-mcp",
        version: "0.1.0",
      },
      {
        capabilities: {
          tools: {},
        },
      },
    );

    this.setupToolHandlers();
    this.setupErrorHandling();
  }

  private setupToolHandlers(): void {
    this.server.setRequestHandler(ListToolsRequestSchema, async () => {
      return {
        tools: [
          {
            name: "calculate_hash",
            description:
              "Calculate the hash of data using the specified algorithm (sha256, sha1, or ripemd160)",
            inputSchema: {
              type: "object",
              properties: {
                data: {
                  type: "string",
                  description: "The data to hash (as string)",
                },
                algorithm: {
                  type: "string",
                  enum: ["sha256", "sha1", "ripemd160"],
                  default: "sha256",
                  description: "Hash algorithm to use",
                },
              },
              required: ["data"],
            },
          },
          {
            name: "stamp_hash",
            description:
              "Submit a hash for timestamping using OpenTimeStamps calendar servers",
            inputSchema: {
              type: "object",
              properties: {
                hash: {
                  type: "string",
                  description: "Hex-encoded hash to timestamp",
                },
                algorithm: {
                  type: "string",
                  enum: ["sha256", "sha1", "ripemd160"],
                  default: "sha256",
                  description: "Hash algorithm used",
                },
              },
              required: ["hash"],
            },
          },
          {
            name: "load_proof",
            description:
              "Load an OTS proof from hex data or file path",
            inputSchema: {
              type: "object",
              properties: {
                otsData: {
                  type: "string",
                  description: "OTS proof data (hex string or file path)",
                },
                isFilePath: {
                  type: "boolean",
                  default: false,
                  description: "Whether otsData is a file path",
                },
              },
              required: ["otsData"],
            },
          },
          {
            name: "get_proof_info",
            description:
              "Display information about an OTS proof",
            inputSchema: {
              type: "object",
              properties: {
                otsData: {
                  type: "string",
                  description: "OTS proof data (hex string)",
                },
              },
              required: ["otsData"],
            },
          },
          {
            name: "upgrade_proof",
            description:
              "Upgrade an incomplete OTS proof by fetching missing attestations",
            inputSchema: {
              type: "object",
              properties: {
                otsData: {
                  type: "string",
                  description: "OTS proof data (hex string)",
                },
              },
              required: ["otsData"],
            },
          },
          {
            name: "verify_proof",
            description:
              "Verify an OTS proof against original data or hash",
            inputSchema: {
              type: "object",
              properties: {
                otsData: {
                  type: "string",
                  description: "OTS proof data (hex string)",
                },
                originalData: {
                  type: "string",
                  description: "Original data to verify against",
                },
                originalHash: {
                  type: "string",
                  description: "Original hash to verify against (hex string)",
                },
                algorithm: {
                  type: "string",
                  enum: ["sha256", "sha1", "ripemd160"],
                  default: "sha256",
                  description: "Hash algorithm used",
                },
              },
              required: ["otsData"],
            },
          },
        ],
      };
    });

    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;

      try {
        switch (name) {
          case "calculate_hash": {
            const validatedArgs = CalculateHashSchema.parse(args);
            const result = await this.client.calculateHash(validatedArgs);
            return {
              content: [
                {
                  type: "text",
                  text: `Hash calculated successfully:\n\nAlgorithm: ${result.algorithm}\nHash: ${result.hash}`,
                },
              ],
            };
          }

          case "stamp_hash": {
            const validatedArgs = StampHashSchema.parse(args);
            const result = await this.client.stampHash(validatedArgs);
            return {
              content: [
                {
                  type: "text",
                  text: `Hash stamped successfully:\n\nHash: ${result.hash}\nOTS Proof: ${result.ots}\nCalendars used: ${result.calendars.join(", ")}`,
                },
              ],
            };
          }

          case "load_proof": {
            const validatedArgs = LoadProofSchema.parse(args);
            const result = await this.client.loadProof(validatedArgs);
            return {
              content: [
                {
                  type: "text",
                  text: `OTS proof loaded successfully:\n\n${result.info}`,
                },
              ],
            };
          }

          case "get_proof_info": {
            const validatedArgs = InfoProofSchema.parse(args);
            const result = await this.client.getProofInfo(validatedArgs);
            return {
              content: [
                {
                  type: "text",
                  text: `OTS Proof Information:\n\nOriginal Hash: ${result.hash}\nAttestations: ${result.attestations.length}\n\n${result.info}`,
                },
              ],
            };
          }

          case "upgrade_proof": {
            const validatedArgs = UpgradeProofSchema.parse(args);
            const result = await this.client.upgradeProof(validatedArgs);
            return {
              content: [
                {
                  type: "text",
                  text: `OTS proof upgrade ${result.upgraded ? "successful" : "not needed"}:\n\nNew attestations: ${result.newAttestations}\nUpgraded OTS: ${result.ots}`,
                },
              ],
            };
          }

          case "verify_proof": {
            const validatedArgs = VerifyProofSchema.parse(args);
            const result = await this.client.verifyProof(validatedArgs);
            
            let attestationText = "";
            if (result.attestations.length > 0) {
              attestationText = result.attestations
                .map(
                  (att) =>
                    `- ${att.blockchain.toUpperCase()}: Block ${att.blockHeight} at ${att.blockTime}`
                )
                .join("\n");
            }

            return {
              content: [
                {
                  type: "text",
                  text: `OTS proof verification: ${result.verified ? "SUCCESS" : "FAILED"}\n\n${
                    result.verified
                      ? `Attestations:\n${attestationText}`
                      : `Error: ${result.error}`
                  }`,
                },
              ],
            };
          }

          default:
            throw new McpError(
              ErrorCode.MethodNotFound,
              `Unknown tool: ${name}`,
            );
        }
      } catch (error) {
        logger.error({ error, tool: name, args }, "Tool execution failed");

        if (error instanceof OtsError) {
          throw new McpError(
            ErrorCode.InternalError,
            `OpenTimeStamps operation failed: ${error.message}`,
          );
        }

        throw new McpError(
          ErrorCode.InternalError,
          error instanceof Error ? error.message : "Unknown error occurred",
        );
      }
    });
  }

  private setupErrorHandling(): void {
    this.server.onerror = (error) => logger.error({ error }, "Server error");

    process.on("SIGINT", async () => {
      logger.info("Received SIGINT, shutting down gracefully...");
      await this.server.close();
      process.exit(0);
    });

    process.on("SIGTERM", async () => {
      logger.info("Received SIGTERM, shutting down gracefully...");
      await this.server.close();
      process.exit(0);
    });
  }

  async start(): Promise<void> {
    logger.info("Starting OpenTimeStamps MCP STDIO server...");

    const transport = new StdioServerTransport();
    await this.server.connect(transport);

    logger.info("OpenTimeStamps MCP STDIO server started successfully");
  }

  async shutdown(): Promise<never> {
    logger.info("Shutting down OpenTimeStamps MCP STDIO server...");
    await this.server.close();
    process.exit(0);
  }
}
