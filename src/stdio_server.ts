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
  GetFullProofArgs,
  GetFullProofSchema,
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
          {
            name: "get_full_proof",
            description:
              "Get the full OTS proof from a given hash",
            inputSchema: {
              type: "object",
              properties: {
                hash: {
                  type: "string",
                  description: "Hex-encoded hash to get full proof for",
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
        ],
      };
    });

    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;

      try {
        logger.debug({ tool: name, args }, "Executing tool");

        switch (name) {
          case "calculate_hash": {
            logger.debug("Validating calculate_hash arguments");
            const validatedArgs = CalculateHashSchema.parse(args);
            logger.debug("Calling client.calculateHash");
            const result = await this.client.calculateHash(validatedArgs);
            logger.debug({ result }, "calculate_hash completed successfully");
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
            logger.debug("Validating stamp_hash arguments");
            const validatedArgs = StampHashSchema.parse(args);
            logger.debug("Calling client.stampHash");
            
            try {
              const result = await this.client.stampHash(validatedArgs);
              logger.debug({ resultLength: result.ots.length }, "stamp_hash completed successfully");
              
              // Truncate the OTS proof in the response to avoid transport issues
              const truncatedOts = result.ots.length > 200 
                ? `${result.ots.substring(0, 200)}...(${result.ots.length - 200} more characters)`
                : result.ots;
              
              return {
                content: [
                  {
                    type: "text",
                    text: `Hash timestamped successfully!\n\nHash: ${result.hash}\nOTS Proof Length: ${result.ots.length} characters\nOTS Proof (truncated): ${truncatedOts}\nCalendars: ${result.calendars.join(", ")}\n\nThe complete OTS proof has been generated and can be used for verification.`,
                  },
                ],
              };
            } catch (stampError) {
              logger.error({ stampError, stack: stampError instanceof Error ? stampError.stack : undefined }, "stamp_hash failed");
              throw stampError;
            }
          }

          case "load_proof": {
            logger.debug("Validating load_proof arguments");
            const validatedArgs = LoadProofSchema.parse(args);
            logger.debug("Calling client.loadProof");
            const result = await this.client.loadProof(validatedArgs);
            logger.debug("load_proof completed successfully");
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
            logger.debug("Validating get_proof_info arguments");
            const validatedArgs = InfoProofSchema.parse(args);
            logger.debug("Calling client.getProofInfo");
            const result = await this.client.getProofInfo(validatedArgs);
            logger.debug("get_proof_info completed successfully");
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
            logger.debug("Validating upgrade_proof arguments");
            const validatedArgs = UpgradeProofSchema.parse(args);
            logger.debug("Calling client.upgradeProof");
            const result = await this.client.upgradeProof(validatedArgs);
            logger.debug("upgrade_proof completed successfully");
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
            logger.debug("Validating verify_proof arguments");
            const validatedArgs = VerifyProofSchema.parse(args);
            logger.debug("Calling client.verifyProof");
            const result = await this.client.verifyProof(validatedArgs);
            logger.debug("verify_proof completed successfully");
            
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

          case "get_full_proof": {
            logger.debug("Validating get_full_proof arguments");
            const validatedArgs = GetFullProofSchema.parse(args);
            logger.debug("Calling client.getFullProof");
            const result = await this.client.getFullProof(validatedArgs);
            logger.debug("get_full_proof completed successfully");
            
            if (!result.found || !result.ots) {
              return {
                content: [
                  {
                    type: "text",
                    text: `OTS proof not found for hash: ${result.hash}\n\nThis hash may not have been stamped yet, or the proof may not be cached in this session.`,
                  },
                ],
              };
            }
            
            return {
              content: [
                {
                  type: "text",
                  text: `Full OTS proof for hash ${result.hash}:\n\n${result.ots}`,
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
        logger.error({ error, tool: name, args, stack: error instanceof Error ? error.stack : undefined }, "Tool execution failed");

        if (error instanceof OtsError) {
          throw new McpError(
            ErrorCode.InternalError,
            `OpenTimeStamps operation failed: ${error.message}`,
          );
        }

        // Make sure we don't crash the server on any error
        const errorMessage = error instanceof Error ? error.message : "Unknown error occurred";
        logger.error({ errorMessage }, "Throwing MCP error");
        
        throw new McpError(
          ErrorCode.InternalError,
          `MCP error -${ErrorCode.InternalError}: ${errorMessage}`,
        );
      }
    });
  }

  private setupErrorHandling(): void {
    this.server.onerror = (error) => logger.error({ error }, "Server error");

    process.on("uncaughtException", (error) => {
      logger.error({ error, stack: error.stack }, "Uncaught exception");
      // Don't exit on uncaught exceptions during tool execution
    });

    process.on("unhandledRejection", (reason, promise) => {
      logger.error({ reason, promise }, "Unhandled rejection");
      // Don't exit on unhandled rejections during tool execution
    });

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
