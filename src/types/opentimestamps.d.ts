declare module 'opentimestamps' {
  export namespace Ops {
    export class OpSHA256 {
      constructor();
    }
    
    export class OpSHA1 {
      constructor();
    }
    
    export class OpRIPEMD160 {
      constructor();
    }
  }

  export class DetachedTimestampFile {
    static fromHash(op: any, hash: string): DetachedTimestampFile;
    static fromBytes(op: any, data: Buffer): DetachedTimestampFile;
    static deserialize(bytes: Buffer): DetachedTimestampFile;
    
    serializeToBytes(): Uint8Array;
    digest(): Buffer;
  }

  export function stamp(detached: DetachedTimestampFile): Promise<void>;
  export function info(detached: DetachedTimestampFile): string;
  export function upgrade(detached: DetachedTimestampFile): Promise<boolean>;
  export function verify(detachedOts: DetachedTimestampFile, detachedOriginal: DetachedTimestampFile, options?: any): Promise<any>;
}