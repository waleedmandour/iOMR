// Spike 0.1 - TrOCR-small-handwritten harness (Node, CPU).
//
// Implements the HANDWRITING POLICY mechanically:
//   greedy literal reading -> teacher-forced scoring of accepted variants and
//   a contrast set of near-misses -> three-zone decision (AUTO_CORRECT /
//   AUTO_INCORRECT / REVIEW). No spellchecker, dictionary or n-gram anywhere:
//   the contrast set only proves the image does NOT fit a misspelling better
//   than the key, and is never an accepted answer.
//
// Speed path (the Phase 4 requirement "run the encoder once and cache it"):
// the encoder session runs once per crop, then accepted variants + contrast
// set go through the decoder session in ONE batched call (right-padding is
// safe under causal attention). Direct ONNX session access mirrors the
// library's own decoder_forward feed construction.
//
// Usage: node harness.mjs [--limit N]
import("node:fs").then(async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const { env, AutoProcessor, AutoTokenizer, AutoModelForVision2Seq, RawImage, Tensor }
    = await import("@huggingface/transformers");

  const HERE = path.dirname(new URL(import.meta.url).pathname);
  env.localModelPath = path.join(HERE, "models");
  env.allowRemoteModels = false;

  // fail fast if the offline cache is incomplete or tampered (review C-05)
  const { createHash } = await import("node:crypto");
  const manifest = JSON.parse(fs.readFileSync(path.join(HERE, "models", "manifest.json"), "utf8"));
  for (const [rel, meta] of Object.entries(manifest)) {
    const p = path.join(HERE, "models", "Xenova", "trocr-small-handwritten", rel);
    if (!fs.existsSync(p)) throw new Error(`model file missing: ${rel} - run download-model.py`);
    const h = createHash("sha256").update(fs.readFileSync(p)).digest("hex");
    if (h !== meta.sha256) throw new Error(`hash mismatch: ${rel} - re-run download-model.py`);
  }
  console.log(`model cache verified: ${Object.keys(manifest).length} files OK`);

  const MODEL = "Xenova/trocr-small-handwritten";
  const limit = (() => {
    const i = process.argv.indexOf("--limit");
    return i > 0 ? parseInt(process.argv[i + 1]) : Infinity;
  })();

  const processor = await AutoProcessor.from_pretrained(MODEL);
  const tokenizer = await AutoTokenizer.from_pretrained(MODEL);
  // token ids from the tokenizer, never hardcoded (review C-02:
  // bos=0, eos=2, pad=1 for this model - pad was wrongly EOS before)
  const BOS = tokenizer.bos_token_id ?? 0;
  const EOS = tokenizer.eos_token_id ?? 2;
  const PAD = tokenizer.pad_token_id ?? 1;
  const model = await AutoModelForVision2Seq.from_pretrained(MODEL, {
    dtype: { encoder_model: "q8", decoder_model_merged: "q8" },
  });

  const encSession = model.sessions["model"];
  const decSession = model.sessions["decoder_model_merged"];
  const numHeads = model.config?.normalized_config?.num_heads ?? 12;
  const cacheNames = decSession.inputNames.filter((n) => n.startsWith("past_key_values."));

  function contrastSet(word, cap = 40) {
    const set = new Set();
    const add = (s) => { if (s && s !== word && /^[a-z]+$/.test(s)) set.add(s); };
    for (let i = 0; i < word.length - 1; i++)
      add(word.slice(0, i) + word[i + 1] + word[i] + word.slice(i + 2)); // transposition
    for (let i = 0; i < word.length; i++) {
      add(word.slice(0, i) + word.slice(i + 1));                     // deletion
      add(word.slice(0, i) + word[i] + word[i] + word.slice(i + 1)); // doubling
    }
    const swaps = [["ie", "ei"], ["ei", "ie"], ["a", "e"], ["e", "a"], ["o", "u"], ["u", "o"]];
    for (const [a, b] of swaps) {
      const p = word.indexOf(a);
      if (p >= 0) add(word.slice(0, p) + b + word.slice(p + a.length));
    }
    return [...set].slice(0, cap);
  }

  // teacher-forced log-likelihood, length-normalised; encoder runs once.
  // Correct alignment (review C-02): decoder INPUT = [BOS, ...ids],
  // TARGETS = [...ids, EOS]; logits[b, j] predicts targets[j].
  // tokenizer.encode() already returns [BOS, ...ids, EOS], so strip specials.
  async function scoreBatch(pixel_values, texts) {
    const t0 = Date.now();
    const enc = await encSession.handler.run(
      { pixel_values: pixel_values.ort_tensor }, { last_hidden_state: null }, {});
    const lhs = enc.last_hidden_state; // ORT tensor [1, N, C]
    const [_, N, C] = lhs.dims;
    const rows = texts.map((t) => [BOS, ...tokenizer.encode(t, { add_special_tokens: false })]);
    const L = Math.max(...rows.map((r) => r.length));
    const B = rows.length;
    const idsData = new BigInt64Array(B * L).fill(BigInt(PAD)); // pad with pad_token_id
    rows.forEach((r, b) => r.forEach((id, i) => { idsData[b * L + i] = BigInt(id); }));
    const encData = new Float32Array(B * N * C);
    for (let b = 0; b < B; b++) encData.set(lhs.data, b * N * C);
    const feeds = {
      input_ids: new Tensor("int64", idsData, [B, L]).ort_tensor,
      encoder_hidden_states: new Tensor("float32", encData, [B, N, C]).ort_tensor,
      use_cache_branch: new Tensor("bool", [false], [1]).ort_tensor,
    };
    for (const name of cacheNames) {
      const meta = decSession.inputMetadata.find((m) => m.name === name);
      const shape = meta.shape.map((d) =>
        typeof d === "string" ? (d.includes("num_heads") ? B * numHeads : B) : d);
      const cls = { float32: Float32Array, float16: Uint16Array, int64: BigInt64Array }[meta.type] ?? Float32Array;
      feeds[name] = new Tensor(meta.type, new cls(shape.reduce((a, b) => a * b, 1)), shape).ort_tensor;
    }
    const out = await decSession.handler.run(feeds, { logits: null }, {});
    const logits = new Tensor("float32", out.logits.data, out.logits.dims); // [B, L, V]
    const V = logits.dims[2];
    const scores = [];
    for (let b = 0; b < B; b++) {
      const row = rows[b];
      const targets = [...row.slice(1), EOS]; // [...ids, EOS], length == row.length
      let sum = 0, n = 0;
      for (let j = 0; j < targets.length; j++) {
        const off = (b * L + j) * V;
        const rowData = logits.data.subarray(off, off + V);
        let mx = -Infinity;                       // max-shifted logsumexp
        for (let v = 0; v < V; v++) if (rowData[v] > mx) mx = rowData[v];
        let lse = 0;
        for (let v = 0; v < V; v++) lse += Math.exp(rowData[v] - mx);
        sum += (rowData[targets[j]] - mx) - Math.log(lse);
        n++;
      }
      scores.push(n > 0 ? sum / n : -Infinity);
    }
    return { scores, ms: Date.now() - t0, L };
  }

  function editDistance(a, b) {
    const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 0; j <= b.length; j++) dp[0][j] = j;
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++)
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1,
                            dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return dp[a.length][b.length];
  }

  const labels = JSON.parse(fs.readFileSync(path.join(HERE, "out", "synth", "labels.json")));
  const subset = labels.slice(0, Number.isFinite(limit) ? limit : labels.length);

  const results = [];
  const timings = { greedy: [], scoreBatch: [], scorePerVariant: [] };
  const tStart = Date.now();

  for (const row of subset) {
    const img = await RawImage.read(path.join(HERE, "out", "synth", row.file));
    const procOut = await processor(img);
    const pixel_values = procOut.pixel_values ?? procOut;
    const rec = { ...row, literal: "", zone: "", detail: {} };

    if (row.condition === "blank" || row.ink < 0.01) {
      // NOTE (review C-02): row.ink covers the whole padded square; real
      // printed boxes (border + baseline) carry ~2-3% dark pixels, above this
      // gate. Product blank detection must use excess ink above the printed
      // template - see docs/HANDWRITING-POLICY.md.
      rec.literal = "";
      rec.zone = "AUTO_INCORRECT";
      rec.detail.blank = true;
      results.push(rec);
      continue;
    }

    const t1 = Date.now();
    const gen = await model.generate(procOut, { max_new_tokens: 12 });
    rec.literal = tokenizer.batch_decode(gen, { skip_special_tokens: true })[0].trim().toLowerCase();
    timings.greedy.push(Date.now() - t1);

    const accepted = [row.key];
    const contrast = contrastSet(row.key);
    const { scores, ms } = await scoreBatch(pixel_values, [...accepted, ...contrast]);
    timings.scoreBatch.push(ms);
    timings.scorePerVariant.push(ms / (accepted.length + contrast.length));

    const accScore = scores[0];
    let bestCon = { v: null, s: -Infinity };
    contrast.forEach((v, i) => { if (scores[i + 1] > bestCon.s) bestCon = { v, s: scores[i + 1] }; });

    const literalMatches = accepted.includes(rec.literal);
    const dLitKey = editDistance(rec.literal, row.key);
    // zone decided at margin M; metrics computed per M in the sweep below
    const zoneAt = (M) =>
      rec.literal === "" ? "AUTO_INCORRECT"
      : literalMatches && accScore > bestCon.s + M ? "AUTO_CORRECT"
      : !literalMatches && accScore < bestCon.s - M && dLitKey >= 1 ? "AUTO_INCORRECT"
      : "REVIEW";
    rec.zone = zoneAt(1.0); // provisional for per-crop record; sweep in metrics
    rec.detail = {
      accScore: +accScore.toFixed(3),
      bestContrast: bestCon.v, bestContrastScore: +bestCon.s.toFixed(3),
      editLiteralKey: dLitKey, literalMatches,
    };
    results.push(rec);
  }

  const graded = results.filter((r) => r.condition !== "blank");
  const misspelled = graded.filter((r) => r.written !== r.key);
  const correct = graded.filter((r) => r.written === r.key);
  const exact = graded.filter((r) => r.literal === r.written).length;
  const cer = graded.reduce((s, r) => s + editDistance(r.literal, r.written) / Math.max(1, r.written.length), 0) / graded.length;

  function metricsAt(M) {
    const zone = (r) => r.condition === "blank" ? "AUTO_INCORRECT"
      : ((r.literal === "" ? "AUTO_INCORRECT"
          : r.detail.literalMatches && r.detail.accScore > r.detail.bestContrastScore + M ? "AUTO_CORRECT"
          : !r.detail.literalMatches && r.detail.accScore < r.detail.bestContrastScore - M && r.detail.editLiteralKey >= 1 ? "AUTO_INCORRECT"
          : "REVIEW"));
    const g = graded.map((r) => ({ ...r, z: zone(r) }));
    const autoAccepted = g.filter((r) => r.z === "AUTO_CORRECT");
    const wrongAutoAccepted = g.filter((r) => r.written !== r.key && r.z === "AUTO_CORRECT").length;
    return {
      margin: M,
      // P(AUTO_CORRECT | written != key) - silent autocorrection of misspellings
      silentAutocorrectRate: +(wrongAutoAccepted / Math.max(1, misspelled.length)).toFixed(3),
      // P(written != key | AUTO_CORRECT) - false-discovery of auto-accepts
      // (review C-02: the old "falseAcceptRate" reused the same numerator over
      // all crops, which made it dataset-composition-dependent, not behaviour)
      autoAcceptFalseDiscovery: +(wrongAutoAccepted / Math.max(1, autoAccepted.length)).toFixed(3),
      autoAcceptOfCorrectRate: +(correct.filter((r) => r.z === "AUTO_CORRECT").length / Math.max(1, correct.length)).toFixed(3),
      // P(AUTO_INCORRECT | written == key) - correct answers auto-marked wrong
      falseAutoIncorrectRate: +(correct.filter((r) => r.z === "AUTO_INCORRECT").length / Math.max(1, correct.length)).toFixed(3),
      reviewRate: +(g.filter((r) => r.z === "REVIEW").length / g.length).toFixed(3),
    };
  }

  const med = (a) => a.length ? a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)] : null;
  const byVariant = {};
  for (const v of ["padded", "squashed"]) {
    const g = graded.filter((r) => r.variant === v);
    byVariant[v] = {
      exactMatch: +(g.filter((r) => r.literal === r.written).length / g.length).toFixed(3),
      meanCer: +(g.reduce((s, r) => s + editDistance(r.literal, r.written) / Math.max(1, r.written.length), 0) / g.length).toFixed(3),
    };
  }
  const out = {
    model: MODEL + " q8",
    nCrops: results.length,
    recognition: {
      exactMatchRate: +(exact / graded.length).toFixed(3),
      meanCharErrorRate: +cer.toFixed(3),
    },
    zoneSweep: [0, 0.5, 1.0, 1.5, 2.0, 3.0].map(metricsAt), // risk-coverage curve
    byVariant,
    timingsMs: {
      greedyPerCropMedian: med(timings.greedy),
      scoreBatchMedian: med(timings.scoreBatch),
      scorePerVariantMedian: +med(timings.scorePerVariant).toFixed(1),
      totalWallSeconds: +((Date.now() - tStart) / 1000).toFixed(1),
    },
    note: "synthetic font-rendered smoke data - not a pass/fail claim; real metrics need eval/private data",
    results,
  };
  fs.writeFileSync(path.join(HERE, "out", "0.1-results.json"), JSON.stringify(out, null, 1));
  console.log(JSON.stringify({
    recognition: out.recognition, zoneSweep: out.zoneSweep,
    byVariant: out.byVariant, timingsMs: out.timingsMs,
  }, null, 1));
  console.log("saved -> out/0.1-results.json");
  process.exit(0);
});
