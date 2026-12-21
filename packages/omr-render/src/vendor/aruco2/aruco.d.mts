/** Types for the vendored js-aruco2 ES module (upstream is untyped). */
declare const DICTIONARIES: Record<
  string,
  { nBits: number; markSize?: number; codeList: Array<number | number[]> }
>;

export const AR: {
  DICTIONARIES: typeof DICTIONARIES;
  Detector: new (opts?: { dictionaryName?: string }) => {
    detectImage: (
      w: number,
      h: number,
      data: Uint8Array | Uint8ClampedArray,
    ) => Array<{ id: number; corners: Array<{ x: number; y: number }> }>;
  };
};
