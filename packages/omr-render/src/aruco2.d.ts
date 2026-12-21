/** Minimal typing for js-aruco2 (UMD, untyped upstream). */
declare module "js-aruco2" {
  export const AR: {
    DICTIONARIES: Record<
      string,
      { nBits: number; markSize?: number; codeList: Array<number | number[]> }
    >;
    Detector: new (opts?: { dictionaryName?: string }) => {
      detectImage: (w: number, h: number, data: Uint8Array | Uint8ClampedArray) => Array<{
        id: number;
        corners: Array<{ x: number; y: number }>;
      }>;
    };
  };
}
