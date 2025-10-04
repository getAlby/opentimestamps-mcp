import {
  Config,
  OtsError,
  OtsErrorCode,
  CalculateHashArgs,
  HashResult,
  StampHashArgs,
  StampResult,
  LoadProofArgs,
  LoadProofResult,
  InfoProofArgs,
  InfoResult,
  UpgradeProofArgs,
  UpgradeResult,
  VerifyProofArgs,
  VerifyResult,
  GetFullProofArgs,
  GetFullProofResult,
} from "./types.js";
import logger from "./utils/logger.js";
import * as fs from "fs";
import * as crypto from "crypto";
import { createRequire } from "module";

// Use createRequire to load the CommonJS opentimestamps module
const require = createRequire(import.meta.url);
let OpenTimestamps: any;

/**
 * Default OpenTimeStamps calendar servers
 */
const DEFAULT_CALENDAR_SERVERS = [
  'https://alice.btc.calendar.opentimestamps.org',
  'https://bob.btc.calendar.opentimestamps.org',
  'https://finney.calendar.eternitywall.com'
];

/**
 * OtsClient provides a high-level interface for interacting with OpenTimeStamps
 * It wraps the OpenTimeStamps library and provides error handling
 */
export class OtsClient {
  private calendarServers: string[];
  private bitcoinRpcUrl?: string;
  private bitcoinRpcUser?: string;
  private bitcoinRpcPassword?: string;
  private initialized = false;
  // Simple in-memory storage for OTS proofs
  private otsProofCache = new Map<string, string>();

  /**
   * Creates a new OtsClient instance
   * @param config - Configuration containing calendar servers and Bitcoin node settings
   */
  constructor(config: Config) {
    this.calendarServers = config.calendarServers || DEFAULT_CALENDAR_SERVERS;
    this.bitcoinRpcUrl = config.bitcoinRpcUrl;
    this.bitcoinRpcUser = config.bitcoinRpcUser;
    this.bitcoinRpcPassword = config.bitcoinRpcPassword;

    logger.debug({ 
      calendars: this.calendarServers,
      hasBitcoinNode: !!this.bitcoinRpcUrl 
    }, "Initializing OtsClient");
  }

  /**
   * Initialize the OpenTimeStamps library
   */
  private async init(): Promise<void> {
    if (this.initialized) return;
    
    try {
      logger.debug("Loading OpenTimeStamps library using require...");
      // Use require for the CommonJS module
      OpenTimestamps = require('opentimestamps');
      
      logger.debug({ 
        mainKeys: Object.keys(OpenTimestamps),
        hasOps: !!OpenTimestamps.Ops,
        hasDetachedTimestampFile: !!OpenTimestamps.DetachedTimestampFile,
        hasStamp: !!OpenTimestamps.stamp
      }, "OpenTimeStamps library loaded, checking structure");
      
      // Basic validation - just check the most essential exports exist
      if (!OpenTimestamps.Ops || !OpenTimestamps.DetachedTimestampFile || !OpenTimestamps.stamp) {
        logger.error({
          hasOps: !!OpenTimestamps.Ops,
          hasDetachedTimestampFile: !!OpenTimestamps.DetachedTimestampFile,
          hasStamp: !!OpenTimestamps.stamp,
          actualKeys: Object.keys(OpenTimestamps)
        }, "Missing expected exports from OpenTimeStamps library");
        throw new Error("OpenTimeStamps library missing required exports (Ops, DetachedTimestampFile, or stamp)");
      }
      
      // Check that required Ops are available
      if (!OpenTimestamps.Ops.OpSHA256 || !OpenTimestamps.Ops.OpSHA1 || !OpenTimestamps.Ops.OpRIPEMD160) {
        logger.error({
          opsKeys: Object.keys(OpenTimestamps.Ops),
          hasOpSHA256: !!OpenTimestamps.Ops.OpSHA256,
          hasOpSHA1: !!OpenTimestamps.Ops.OpSHA1,
          hasOpRIPEMD160: !!OpenTimestamps.Ops.OpRIPEMD160
        }, "Missing required hash operations");
        throw new Error("OpenTimeStamps library missing required hash operations");
      }
      
      this.initialized = true;
      logger.info("OpenTimeStamps library initialized successfully");
      
    } catch (error) {
      logger.error({ 
        error, 
        stack: error instanceof Error ? error.stack : undefined 
      }, "Failed to load OpenTimeStamps library");
      
      if (error instanceof Error && error.message.includes('Cannot find module')) {
        throw new OtsError(
          "OpenTimeStamps library not found. Please ensure 'opentimestamps' package is installed: npm install opentimestamps",
          OtsErrorCode.HASH_ERROR,
          500,
        );
      }
      
      throw new OtsError(
        `Failed to initialize OpenTimeStamps library: ${error instanceof Error ? error.message : 'Unknown error'}`,
        OtsErrorCode.HASH_ERROR,
        500,
      );
    }
  }

  /**
   * Calculates the hash of data
   * @param args - Data and algorithm specification
   * @returns Promise resolving to the hash result
   * @throws {OtsError} When hashing fails
   */
  async calculateHash(args: CalculateHashArgs): Promise<HashResult> {
    try {
      logger.debug({ algorithm: args.algorithm }, "Calculating hash");

      let data: Buffer;
      if (typeof args.data === 'string') {
        data = Buffer.from(args.data, 'utf8');
      } else {
        data = args.data;
      }

      let hash: Buffer;
      switch (args.algorithm) {
        case 'sha256':
          hash = crypto.createHash('sha256').update(data).digest();
          break;
        case 'sha1':
          hash = crypto.createHash('sha1').update(data).digest();
          break;
        case 'ripemd160':
          hash = crypto.createHash('ripemd160').update(data).digest();
          break;
        default:
          throw new Error(`Unsupported algorithm: ${args.algorithm}`);
      }

      const result = {
        hash: hash.toString('hex'),
        algorithm: args.algorithm,
      };

      logger.info({ hash: result.hash, algorithm: result.algorithm }, "Hash calculated successfully");
      return result;

    } catch (error) {
      logger.error({ error, args }, "Failed to calculate hash");
      throw new OtsError(
        "Failed to calculate hash",
        OtsErrorCode.HASH_ERROR,
        500,
      );
    }
  }

  /**
   * Submits a hash for timestamping
   * @param args - Hash and algorithm to timestamp
   * @returns Promise resolving to the stamp result
   * @throws {OtsError} When stamping fails
   */
  async stampHash(args: StampHashArgs): Promise<StampResult> {
    try {
      await this.init();
      logger.debug({ hash: args.hash, algorithm: args.algorithm }, "Submitting hash for stamping");

      // Create operation based on algorithm
      let op;
      switch (args.algorithm) {
        case 'sha256':
          op = new OpenTimestamps.Ops.OpSHA256();
          break;
        case 'sha1':
          op = new OpenTimestamps.Ops.OpSHA1();
          break;
        case 'ripemd160':
          op = new OpenTimestamps.Ops.OpRIPEMD160();
          break;
        default:
          throw new Error(`Unsupported algorithm: ${args.algorithm}`);
      }

      // Convert hex string to Buffer - the library expects Buffer not hex string
      const hashBuffer = Buffer.from(args.hash, 'hex');
      logger.debug(`Hash buffer length: ${hashBuffer.length} bytes`);

      // Create detached timestamp file from hash
      const detached = OpenTimestamps.DetachedTimestampFile.fromHash(op, hashBuffer);

      logger.debug("Calling OpenTimestamps.stamp() - this will use the library's default calendar servers");
      
      // Submit to calendar servers with timeout
      // Wrap the stamp operation in a timeout to prevent hanging
      const STAMP_TIMEOUT = 30000; // 30 seconds
      const stampPromise = OpenTimestamps.stamp(detached);
      
      const timeoutPromise = new Promise<never>((_, reject) => {
        setTimeout(() => {
          reject(new Error(`Stamping operation timed out after ${STAMP_TIMEOUT / 1000} seconds`));
        }, STAMP_TIMEOUT);
      });

      logger.debug(`Setting ${STAMP_TIMEOUT / 1000}s timeout for stamp operation`);
      await Promise.race([stampPromise, timeoutPromise]);

      logger.debug("Successfully called OpenTimestamps.stamp(), serializing proof");

      // Serialize the timestamp proof
      const otsBytes = detached.serializeToBytes();
      const otsHex = this.bytesToHex(otsBytes);

      // Store the full OTS proof in the cache
      this.otsProofCache.set(args.hash, otsHex);

      const result = {
        hash: args.hash,
        ots: otsHex,
        calendars: this.calendarServers,
      };

      logger.info({ 
        hash: result.hash,
        calendars: result.calendars,
        otsLength: otsHex.length 
      }, "Hash stamped successfully");

      return result;

    } catch (error) {
      logger.error({ error, args, stack: error instanceof Error ? error.stack : undefined }, "Failed to stamp hash");
      
      // Provide more specific error information
      let errorMessage = "Failed to stamp hash";
      if (error instanceof Error) {
        if (error.message.includes('timeout') || error.message.includes('timed out')) {
          errorMessage = "Timeout error: OpenTimeStamps operation took too long. This may be due to network issues or high server load. Please try again.";
        } else if (error.message.includes('fetch')) {
          errorMessage = "Network error: Unable to connect to OpenTimeStamps calendar servers. Please check your internet connection.";
        } else if (error.message.includes('ENOTFOUND') || error.message.includes('ECONNREFUSED')) {
          errorMessage = "Connection error: Cannot reach OpenTimeStamps calendar servers. Please check your network connectivity.";
        } else {
          errorMessage = `OpenTimeStamps library error: ${error.message}`;
        }
      }
      
      throw new OtsError(
        errorMessage,
        OtsErrorCode.STAMP_ERROR,
        500,
      );
    }
  }

  /**
   * Loads an OTS proof from data or file
   * @param args - OTS data or file path
   * @returns Promise resolving to the loaded proof
   * @throws {OtsError} When loading fails
   */
  async loadProof(args: LoadProofArgs): Promise<LoadProofResult> {
    try {
      await this.init();
      logger.debug({ isFilePath: args.isFilePath }, "Loading OTS proof");

      let otsBytes: Buffer;
      
      if (args.isFilePath) {
        // Load from file
        if (typeof args.otsData !== 'string') {
          throw new Error("File path must be a string");
        }
        otsBytes = fs.readFileSync(args.otsData);
      } else {
        // Parse from hex string or buffer
        if (typeof args.otsData === 'string') {
          otsBytes = Buffer.from(args.otsData, 'hex');
        } else {
          otsBytes = args.otsData;
        }
      }

      // Deserialize the timestamp
      const detached = OpenTimestamps.DetachedTimestampFile.deserialize(otsBytes);
      
      // Get info about the proof
      const info = OpenTimestamps.info(detached);

      const result = {
        ots: this.bytesToHex(otsBytes),
        info: info,
      };

      logger.info("OTS proof loaded successfully");
      return result;

    } catch (error) {
      logger.error({ error, args }, "Failed to load OTS proof");
      throw new OtsError(
        "Failed to load OTS proof",
        OtsErrorCode.LOAD_ERROR,
        500,
      );
    }
  }

  /**
   * Gets information about an OTS proof
   * @param args - OTS proof data
   * @returns Promise resolving to proof information
   * @throws {OtsError} When getting info fails
   */
  async getProofInfo(args: InfoProofArgs): Promise<InfoResult> {
    try {
      await this.init();
      logger.debug("Getting OTS proof information");

      let otsBytes: Buffer;
      if (typeof args.otsData === 'string') {
        otsBytes = Buffer.from(args.otsData, 'hex');
      } else {
        otsBytes = args.otsData;
      }

      // Deserialize the OTS proof
      const detachedOts = OpenTimestamps.DetachedTimestampFile.deserialize(otsBytes);

      // Get detailed info
      const info = OpenTimestamps.info(detachedOts);

      // Extract hash and attestations
      const hash = detachedOts.digest().toString('hex');
      const attestations = this.extractAttestations(detachedOts);

      const result = {
        info: info,
        hash: hash,
        attestations: attestations,
      };

      logger.info({ hash, attestationCount: attestations.length }, "Got OTS proof information");
      return result;

    } catch (error) {
      logger.error({ error, args }, "Failed to get OTS proof information");
      throw new OtsError(
        "Failed to get OTS proof information",
        OtsErrorCode.INFO_ERROR,
        500,
      );
    }
  }

  /**
   * Upgrades an incomplete OTS proof
   * @param args - OTS proof to upgrade
   * @returns Promise resolving to upgrade result
   * @throws {OtsError} When upgrade fails
   */
  async upgradeProof(args: UpgradeProofArgs): Promise<UpgradeResult> {
    try {
      await this.init();
      logger.debug("Upgrading OTS proof");

      let otsBytes: Buffer;
      if (typeof args.otsData === 'string') {
        otsBytes = Buffer.from(args.otsData, 'hex');
      } else {
        otsBytes = args.otsData;
      }

      // Deserialize the timestamp
      const detached = OpenTimestamps.DetachedTimestampFile.deserialize(otsBytes);
      
      // Get attestations before upgrade
      const attestationsBefore = this.extractAttestations(detached);
      
      // Attempt to upgrade
      const upgraded = await OpenTimestamps.upgrade(detached);

      // Get attestations after upgrade
      const attestationsAfter = this.extractAttestations(detached);
      const newAttestations = attestationsAfter.length - attestationsBefore.length;

      // Serialize the upgraded timestamp
      const upgradedOtsBytes = detached.serializeToBytes();
      const upgradedOtsHex = this.bytesToHex(upgradedOtsBytes);

      const result = {
        upgraded: upgraded,
        ots: upgradedOtsHex,
        newAttestations: newAttestations,
      };

      logger.info({ 
        upgraded: result.upgraded,
        newAttestations: result.newAttestations 
      }, "OTS proof upgrade completed");

      return result;

    } catch (error) {
      logger.error({ error, args }, "Failed to upgrade OTS proof");
      throw new OtsError(
        "Failed to upgrade OTS proof",
        OtsErrorCode.UPGRADE_ERROR,
        500,
      );
    }
  }

  /**
   * Verifies an OTS proof against original data
   * @param args - OTS proof and original data/hash
   * @returns Promise resolving to verification result
   * @throws {OtsError} When verification fails
   */
  async verifyProof(args: VerifyProofArgs): Promise<VerifyResult> {
    try {
      await this.init();
      logger.debug("Verifying OTS proof");

      let otsBytes: Buffer;
      if (typeof args.otsData === 'string') {
        otsBytes = Buffer.from(args.otsData, 'hex');
      } else {
        otsBytes = args.otsData;
      }

      // Deserialize the OTS proof
      const detachedOts = OpenTimestamps.DetachedTimestampFile.deserialize(otsBytes);

      // Create detached file from original data or hash
      let detachedOriginal;
      if (args.originalData) {
        let data: Buffer;
        if (typeof args.originalData === 'string') {
          data = Buffer.from(args.originalData, 'utf8');
        } else {
          data = args.originalData;
        }

        let op;
        switch (args.algorithm) {
          case 'sha256':
            op = new OpenTimestamps.Ops.OpSHA256();
            break;
          case 'sha1':
            op = new OpenTimestamps.Ops.OpSHA1();
            break;
          case 'ripemd160':
            op = new OpenTimestamps.Ops.OpRIPEMD160();
            break;
          default:
            throw new Error(`Unsupported algorithm: ${args.algorithm}`);
        }

        detachedOriginal = OpenTimestamps.DetachedTimestampFile.fromBytes(op, data);
      } else if (args.originalHash) {
        let op;
        switch (args.algorithm) {
          case 'sha256':
            op = new OpenTimestamps.Ops.OpSHA256();
            break;
          case 'sha1':
            op = new OpenTimestamps.Ops.OpSHA1();
            break;
          case 'ripemd160':
            op = new OpenTimestamps.Ops.OpRIPEMD160();
            break;
          default:
            throw new Error(`Unsupported algorithm: ${args.algorithm}`);
        }

        // Convert hex string to Buffer for the library
        const originalHashBuffer = Buffer.from(args.originalHash, 'hex');
        detachedOriginal = OpenTimestamps.DetachedTimestampFile.fromHash(op, originalHashBuffer);
      } else {
        throw new Error("Either originalData or originalHash must be provided");
      }

      // Verify the timestamp
      const verifyOptions: any = {};
      
      // Configure Bitcoin node if available
      if (this.bitcoinRpcUrl) {
        verifyOptions.ignoreBitcoinNode = false;
        // Note: The opentimestamps library doesn't directly support custom RPC settings
        // in the verify function, so we'll let it try the default connection
      } else {
        verifyOptions.ignoreBitcoinNode = true;
      }

      const verifyResult = await OpenTimestamps.verify(detachedOts, detachedOriginal, verifyOptions);

      // Process verification results
      const attestations = [];
      let verified = false;

      if (verifyResult && Object.keys(verifyResult).length > 0) {
        verified = true;
        for (const [blockchain, result] of Object.entries(verifyResult) as [string, any][]) {
          attestations.push({
            blockchain: blockchain,
            blockHeight: result.height || 0,
            timestamp: result.timestamp || 0,
            blockTime: result.timestamp ? new Date(result.timestamp * 1000).toISOString() : '',
          });
        }
      }

      const result = {
        verified: verified,
        attestations: attestations,
        error: verified ? undefined : "No valid attestations found or pending confirmation",
      };

      logger.info({ 
        verified: result.verified,
        attestationCount: result.attestations.length 
      }, "OTS proof verification completed");

      return result;

    } catch (error) {
      logger.error({ error, args }, "Failed to verify OTS proof");
      
      return {
        verified: false,
        attestations: [],
        error: error instanceof Error ? error.message : "Verification failed",
      };
    }
  }

  /**
   * Converts bytes to hex string
   */
  private bytesToHex(bytes: Uint8Array): string {
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  }

  /**
   * Extracts attestation information from a detached timestamp
   */
  private extractAttestations(detached: any): Array<{
    type: string;
    url?: string;
    blockHeight?: number;
    pending?: boolean;
  }> {
    const attestations = [];
    
    // This is a simplified extraction - the actual implementation would need
    // to traverse the timestamp structure more comprehensively
    try {
      // The opentimestamps library doesn't expose a direct way to extract attestations
      // so we'll parse them from the info string for now
      const info = OpenTimestamps.info(detached);
      const lines = info.split('\n');
      
      for (const line of lines) {
        if (line.includes('PendingAttestation')) {
          const urlMatch = line.match(/PendingAttestation\('([^']+)'/);
          if (urlMatch) {
            attestations.push({
              type: 'pending',
              url: urlMatch[1],
              pending: true,
            });
          }
        } else if (line.includes('BitcoinBlockHeaderAttestation')) {
          const heightMatch = line.match(/BitcoinBlockHeaderAttestation\((\d+)\)/);
          if (heightMatch) {
            attestations.push({
              type: 'bitcoin',
              blockHeight: parseInt(heightMatch[1]),
              pending: false,
            });
          }
        }
      }
    } catch (error) {
      logger.warn({ error }, "Failed to extract attestations");
    }

    return attestations;
  }

  /**
   * Retrieves the full OTS proof for a given hash
   * @param hash - Hash of the data
   * @returns Promise resolving to the full OTS proof
   */
  async getFullOtsProof(hash: string): Promise<string | undefined> {
    return this.otsProofCache.get(hash);
  }

  /**
   * Gets the full OTS proof for a hash that was previously stamped
   * @param args - Hash to retrieve proof for
   * @returns Promise resolving to the full proof result
   */
  async getFullProof(args: GetFullProofArgs): Promise<GetFullProofResult> {
    logger.debug({ hash: args.hash }, "Getting full OTS proof");
    
    const ots = this.otsProofCache.get(args.hash);
    
    const result = {
      hash: args.hash,
      ots: ots,
      found: !!ots,
    };

    logger.info({ hash: result.hash, found: result.found }, "Full OTS proof lookup completed");
    return result;
  }
}
