import { z } from "zod";

export const ConfigSchema = z.object({
  // Optional calendar servers, defaults to standard OTS servers if not provided
  calendarServers: z
    .array(z.string().url("Invalid calendar server URL"))
    .optional(),
  // Optional Bitcoin node configuration for verification
  bitcoinRpcUrl: z.string().url("Invalid Bitcoin RPC URL").optional(),
  bitcoinRpcUser: z.string().optional(),
  bitcoinRpcPassword: z.string().optional(),
});

export type Config = z.infer<typeof ConfigSchema>;

export const PostNoteSchema = z.object({
  content: z.string().min(1, "Note content cannot be empty"),
});

export type PostNoteArgs = z.infer<typeof PostNoteSchema>;

export interface PostedNote {
  id: string;
  content: string;
  pubkey: string;
}

export const PostCommentSchema = z.object({
  rootId: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/i, "rootId must be a 64-char hex string"),
  content: z.string().min(1, "Comment content cannot be empty"),
  parentId: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/i, "parentId must be a 64-char hex string")
    .optional(),
});

export type PostCommentArgs = z.infer<typeof PostCommentSchema>;

export interface PostedComment {
  id: string;
  content: string;
  pubkey: string;
  rootId: string;
  parentId: string;
  tags: string[][];
}

// Calculate hash of data
export const CalculateHashSchema = z.object({
  data: z.union([
    z.string().min(1, "Data cannot be empty"),
    z.instanceof(Buffer, { message: "Data must be a string or Buffer" })
  ]),
  algorithm: z.enum(["sha256", "sha1", "ripemd160"]).default("sha256"),
});

export type CalculateHashArgs = z.infer<typeof CalculateHashSchema>;

export interface HashResult {
  hash: string; // hex encoded hash
  algorithm: string;
}

// Submit hash for attestation (stamping)
export const StampHashSchema = z.object({
  hash: z.string().regex(/^[0-9a-fA-F]+$/, "Hash must be hex encoded"),
  algorithm: z.enum(["sha256", "sha1", "ripemd160"]).default("sha256"),
});

export type StampHashArgs = z.infer<typeof StampHashSchema>;

export interface StampResult {
  hash: string;
  ots: string; // hex encoded OTS proof
  calendars: string[]; // calendar servers used
}

// Load OTS proof from file/data
export const LoadProofSchema = z.object({
  otsData: z.union([
    z.string().min(1, "OTS data cannot be empty"),  // hex string or file path
    z.instanceof(Buffer, { message: "OTS data must be a string or Buffer" })
  ]),
  isFilePath: z.boolean().default(false), // whether otsData is a file path
});

export type LoadProofArgs = z.infer<typeof LoadProofSchema>;

export interface LoadProofResult {
  ots: string; // hex encoded OTS proof
  info: string; // human readable info about the proof
}

// Display OTS proof information
export const InfoProofSchema = z.object({
  otsData: z.union([
    z.string().min(1, "OTS data cannot be empty"),
    z.instanceof(Buffer, { message: "OTS data must be a string or Buffer" })
  ]),
});

export type InfoProofArgs = z.infer<typeof InfoProofSchema>;

export interface InfoResult {
  info: string; // human readable proof information
  hash: string; // original file hash
  attestations: Array<{
    type: string;
    url?: string;
    blockHeight?: number;
    pending?: boolean;
  }>;
}

// Upgrade OTS proof 
export const UpgradeProofSchema = z.object({
  otsData: z.union([
    z.string().min(1, "OTS data cannot be empty"),
    z.instanceof(Buffer, { message: "OTS data must be a string or Buffer" })
  ]),
});

export type UpgradeProofArgs = z.infer<typeof UpgradeProofSchema>;

export interface UpgradeResult {
  upgraded: boolean;
  ots: string; // hex encoded upgraded OTS proof
  newAttestations: number;
}

// Verify OTS proof
export const VerifyProofSchema = z.object({
  otsData: z.union([
    z.string().min(1, "OTS data cannot be empty"),
    z.instanceof(Buffer, { message: "OTS data must be a string or Buffer" })
  ]),
  originalData: z.union([
    z.string().min(1, "Original data cannot be empty"),
    z.instanceof(Buffer, { message: "Original data must be a string or Buffer" })
  ]).optional(),
  originalHash: z.string().regex(/^[0-9a-fA-F]+$/, "Hash must be hex encoded").optional(),
  algorithm: z.enum(["sha256", "sha1", "ripemd160"]).default("sha256"),
}).refine((data) => data.originalData || data.originalHash, {
  message: "Either originalData or originalHash must be provided",
  path: ["originalData"],
});

export type VerifyProofArgs = z.infer<typeof VerifyProofSchema>;

export interface VerifyResult {
  verified: boolean;
  attestations: Array<{
    blockchain: string;
    blockHeight: number;
    timestamp: number; // unix timestamp
    blockTime: string; // human readable time
  }>;
  error?: string;
}

export const GetFullProofSchema = z.object({
  hash: z.string(),
});

export type GetFullProofArgs = z.infer<typeof GetFullProofSchema>;

export interface GetFullProofResult {
  hash: string;
  ots?: string;
  found: boolean;
}

/**
 * Error codes for OpenTimeStamps operations
 */
export enum OtsErrorCode {
  HASH_ERROR = "hash_error",
  STAMP_ERROR = "stamp_error",
  LOAD_ERROR = "load_error",
  INFO_ERROR = "info_error",
  UPGRADE_ERROR = "upgrade_error",
  VERIFY_ERROR = "verify_error",
  INVALID_DATA = "invalid_data",
  NETWORK_ERROR = "network_error",
  BITCOIN_NODE_ERROR = "bitcoin_node_error",
}

export class OtsError extends Error {
  constructor(
    message: string,
    public readonly code: OtsErrorCode | string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "OtsError";
  }
}

export enum ServerMode {
  STDIO = "stdio",
  SSE = "sse",
}

export interface ServerConfig {
  mode: ServerMode;
  port?: number; // For SSE mode
}

export interface OtsServer {
  start(): Promise<void>;
  shutdown(code?: number): Promise<never>;
}
