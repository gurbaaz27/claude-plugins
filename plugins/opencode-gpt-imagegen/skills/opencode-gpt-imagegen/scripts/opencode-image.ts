#!/usr/bin/env bun
/// <reference types="bun" />
/**
 * Generates or edits images with OpenAI's GPT Image 2.6 models, billed through
 * an OpenCode Go subscription instead of an OpenAI API key.
 *
 *   bun run opencode-image.ts --prompt "..." --out cover.png [flags]
 *   bun run opencode-image.ts --prompt "make the sky orange" --edit in.png --out out.png
 *
 * OpenCode Go exposes no `/v1/images/generations` route (it 404s). What it does
 * expose is `/v1/responses`, which passes OpenAI's hosted `image_generation`
 * tool straight through — so one forced tool call on the cheapest text model
 * returns the PNG inline. That indirection is the whole reason this script
 * exists: every image parameter lives on the tool, not on the request.
 *
 * Run `--help` for the full flag list.
 */

import { basename, dirname, extname, join } from "node:path"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { Database } from "bun:sqlite"

const ENDPOINT = "https://opencode.ai/inference/go/v1/responses"

/**
 * The text model never writes a word of output — it exists only to invoke the
 * image tool — so the cheapest one is the right one. Override with --text-model
 * if Go ever retires it.
 */
const DEFAULT_TEXT_MODEL = "gpt-6-luna"

const MODEL_ALIASES: Record<string, string> = {
  flare: "gpt-image-2.6-flare",
  sunburst: "gpt-image-2.6-sunburst",
  "2.6-flare": "gpt-image-2.6-flare",
  "2.6-sunburst": "gpt-image-2.6-sunburst",
  "2.5-flare": "gpt-image-2.5-flare",
  "2.5-sunburst": "gpt-image-2.5-sunburst",
}

const QUALITIES = ["auto", "low", "medium", "high", "xhigh", "max"]
/**
 * Verified against the live endpoint, which rejects anything else by name. Note
 * this is wider than the published docs, which list only low/medium/high.
 */
const COMPLEXITIES = ["none", "low", "medium", "high", "xhigh", "max"]
const FORMATS = ["png", "jpeg", "webp"]
const BACKGROUNDS = ["auto", "opaque", "transparent"]

const MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
}

const USAGE = `opencode-image — GPT Image 2.6 through an OpenCode Go subscription

  bun run opencode-image.ts --prompt "<spec>" --out <path> [flags]

Required
  --prompt TEXT        what to draw. Prefer a structured spec (see references/prompting.md)
  --prompt-file PATH   read the prompt from a file instead (use for long specs)
  --out PATH           where to write the image. The extension sets --format unless given

Model and rendering
  --model NAME         flare (default, fast) | sunburst (detailed/precise edits)
                       or a full id like gpt-image-2.6-sunburst
  --quality Q          ${QUALITIES.join(" | ")}   (default: the model's own auto)
  --complexity C       ${COMPLEXITIES.join(" | ")}   how much the model plans before rendering
  --size WxH           1024x1024 | 1536x1024 | 1024x1536 | auto | custom (both dims /16, ratio 1:3..3:1)
  --background B       ${BACKGROUNDS.join(" | ")}   transparent needs png or webp
  --format F           ${FORMATS.join(" | ")}   (default: inferred from --out)
  --compression N      0-100, jpeg/webp only

Editing
  --edit PATH          edit this image instead of drawing from scratch. Repeatable
                       for multi-image composition. Pass --size to pin the output
                       dimensions; an edit otherwise picks its own.

Running
  --count N            generate N independent variations (writes out-1.ext, out-2.ext, ...)
  --text-model ID      model that drives the tool call (default: ${DEFAULT_TEXT_MODEL})
  --timeout MS         per-request timeout (default: 600000)
  --session ID         x-opencode-session value, for grouping a batch
  --dry-run            print the request body and exit without calling
  --json               print one JSON line per image instead of human text
  -h, --help           this text

Auth
  OPENCODE_GO_API_KEY, falling back to an auth.json written by a client that
  stores an opencode-go key: ~/.local/share/opencode/auth.json, then
  ~/.pi/agent/auth.json, then ~/.local/share/opencode/opencode.db.

Exit codes
  0 ok · 1 bad usage or request · 2 rate limited / out of quota (retry later) · 3 auth
`

// ---------------------------------------------------------------------------
// arguments
// ---------------------------------------------------------------------------

type Options = {
  prompt: string
  out: string
  model: string
  textModel: string
  quality: string | null
  complexity: string | null
  size: string | null
  background: string | null
  format: string | null
  compression: number | null
  edits: string[]
  count: number
  timeoutMs: number
  session: string | null
  dryRun: boolean
  json: boolean
}

async function parseArgs(argv: string[]): Promise<Options> {
  const o: Options = {
    prompt: "",
    out: "",
    model: MODEL_ALIASES.flare,
    textModel: DEFAULT_TEXT_MODEL,
    quality: null,
    complexity: null,
    size: null,
    background: null,
    format: null,
    compression: null,
    edits: [],
    count: 1,
    timeoutMs: 600_000,
    session: null,
    dryRun: false,
    json: false,
  }

  let promptFile: string | null = null

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    const value = () => {
      const next = argv[i + 1]
      if (next === undefined) throw new Error(`${arg} needs a value`)
      i += 1
      return next
    }
    switch (arg) {
      case "-h":
      case "--help":
        console.log(USAGE)
        process.exit(0)
      case "--prompt":
        o.prompt = value()
        break
      case "--prompt-file":
        promptFile = value()
        break
      case "--out":
        o.out = value()
        break
      case "--model":
        o.model = value()
        break
      case "--text-model":
        o.textModel = value()
        break
      case "--quality":
        o.quality = value()
        break
      case "--complexity":
        o.complexity = value()
        break
      case "--size":
        o.size = value()
        break
      case "--background":
        o.background = value()
        break
      case "--format":
        o.format = value()
        break
      case "--compression":
        o.compression = Number(value())
        break
      case "--edit":
        o.edits.push(value())
        break
      case "--count":
        o.count = Number(value())
        break
      case "--timeout":
        o.timeoutMs = Number(value())
        break
      case "--session":
        o.session = value()
        break
      case "--dry-run":
        o.dryRun = true
        break
      case "--json":
        o.json = true
        break
      default:
        throw new Error(`Unknown argument: ${arg}`)
    }
  }

  if (promptFile) {
    if (o.prompt) throw new Error("Pass --prompt or --prompt-file, not both")
    o.prompt = (await readFile(promptFile, "utf8")).trim()
  }
  if (!o.prompt) throw new Error("--prompt (or --prompt-file) is required")
  if (!o.out) throw new Error("--out is required")

  o.model = MODEL_ALIASES[o.model] ?? o.model

  // Catching these here rather than at the API keeps a typo from costing a
  // round trip, and the message names the alternatives.
  const oneOf = (name: string, value: string | null, allowed: string[]) => {
    if (value !== null && !allowed.includes(value)) {
      throw new Error(`--${name} must be one of: ${allowed.join(", ")} (got "${value}")`)
    }
  }
  oneOf("quality", o.quality, QUALITIES)
  oneOf("complexity", o.complexity, COMPLEXITIES)
  oneOf("background", o.background, BACKGROUNDS)
  oneOf("format", o.format, FORMATS)

  // The file extension is the most obvious statement of intent, so it sets the
  // format; an explicit --format still wins.
  if (!o.format) {
    const ext = extname(o.out).toLowerCase()
    if (ext === ".jpg" || ext === ".jpeg") o.format = "jpeg"
    else if (ext === ".webp") o.format = "webp"
    else if (ext === ".png") o.format = "png"
  }

  if (o.background === "transparent" && o.format === "jpeg") {
    throw new Error("--background transparent needs png or webp output; jpeg has no alpha channel")
  }
  if (o.compression !== null) {
    if (!Number.isFinite(o.compression) || o.compression < 0 || o.compression > 100) {
      throw new Error("--compression must be between 0 and 100")
    }
    if (o.format === "png") throw new Error("--compression applies to jpeg and webp only")
  }
  if (o.size && !/^(auto|\d+x\d+)$/.test(o.size)) {
    throw new Error(`--size must be auto or WIDTHxHEIGHT (got "${o.size}")`)
  }
  if (!Number.isFinite(o.count) || o.count < 1) throw new Error("--count must be a positive number")
  if (!Number.isFinite(o.timeoutMs) || o.timeoutMs < 1000) {
    throw new Error("--timeout must be at least 1000 (milliseconds)")
  }
  return o
}

// ---------------------------------------------------------------------------
// auth
// ---------------------------------------------------------------------------

/**
 * Auth files known to hold an `opencode-go` key, in the order they are tried.
 * They share one shape: `{ "opencode-go": { "type": "api_key", "key": "oc_sk_..." } }`.
 */
function authPaths(): { files: string[]; database: string } {
  const home = process.env.HOME ?? ""
  const dataHome = process.env.XDG_DATA_HOME || join(home, ".local/share")
  return {
    files: [
      join(dataHome, "opencode/auth.json"), // opencode's own, written by `/connect`
      join(home, ".pi/agent/auth.json"), // pi's agent store
    ],
    database: join(dataHome, "opencode/opencode.db"), // OpenCode's credential store
  }
}

/** Read the Go API key stored as JSON in OpenCode's credential database. */
async function keyFromDatabase(path: string): Promise<string | null> {
  if (!(await Bun.file(path).exists())) return null
  try {
    const db = new Database(path, { readonly: true, create: false })
    try {
      const row = db
        .query("SELECT value FROM credential WHERE label = ?")
        .get("OpenCode Go") as { value?: unknown } | null
      if (typeof row?.value !== "string") return null
      const credential = JSON.parse(row.value)
      const key = credential?.key
      return typeof key === "string" && key ? key : null
    } finally {
      db.close()
    }
  } catch {
    // Missing table, invalid database, or unreadable file: continue to auth error.
    return null
  }
}

/** The key a client stored after signing in, unless the environment overrides it. */
async function resolveKey(): Promise<string> {
  if (process.env.OPENCODE_GO_API_KEY) return process.env.OPENCODE_GO_API_KEY
  const { files, database } = authPaths()
  for (const path of files) {
    const auth = await Bun.file(path)
      .json()
      .catch(() => null)
    const key = auth?.["opencode-go"]?.key
    if (typeof key === "string" && key) return key
  }
  const databaseKey = await keyFromDatabase(database)
  if (databaseKey) return databaseKey

  throw new AuthError(
    "No OpenCode Go key found. Set OPENCODE_GO_API_KEY, or sign in with opencode or pi.\n" +
      `Looked for an "opencode-go" key in: ${[...files, database].join(", ")}`
  )
}

class AuthError extends Error {}
class RateLimitError extends Error {}

// ---------------------------------------------------------------------------
// request
// ---------------------------------------------------------------------------

type ImageTool = Record<string, unknown> & { type: "image_generation" }

function buildTool(o: Options): ImageTool {
  const tool: ImageTool = { type: "image_generation", model: o.model }
  if (o.size) tool.size = o.size
  if (o.quality) tool.quality = o.quality
  if (o.complexity) tool.complexity = o.complexity
  if (o.background) tool.background = o.background
  if (o.format) tool.output_format = o.format
  if (o.compression !== null) tool.output_compression = o.compression
  return tool
}

async function buildInput(o: Options): Promise<unknown> {
  // The instruction is explicit about "exactly ONE" because the text model is
  // otherwise free to interpret a rich spec as a request for variations, and
  // every extra call is billed.
  const instruction = o.edits.length
    ? `Using the image generation tool, edit the provided image${o.edits.length > 1 ? "s" : ""} exactly as described. Produce exactly ONE image. Change only what the description asks for and leave the rest of the image untouched.\n\n${o.prompt}`
    : `Generate exactly ONE image with the image generation tool, matching this specification precisely. Do not produce variants.\n\n${o.prompt}`

  if (o.edits.length === 0) return instruction

  const content: unknown[] = [{ type: "input_text", text: instruction }]
  for (const path of o.edits) {
    const ext = extname(path).toLowerCase()
    const mime = MIME[ext]
    if (!mime) throw new Error(`--edit ${path}: unsupported image type "${ext || "(none)"}"`)
    const bytes = await readFile(path).catch(() => {
      throw new Error(`--edit ${path}: cannot read file`)
    })
    content.push({
      type: "input_image",
      image_url: `data:${mime};base64,${bytes.toString("base64")}`,
    })
  }
  return [{ role: "user", content }]
}

/**
 * Anything matching these means the subscription is out of image generations
 * or is being throttled — the one failure where retrying the same call now is
 * pointless, so it gets its own exit code and the caller can back off.
 */
const RATE_LIMIT_PATTERNS = [
  /rate[\s_-]?limit/i,
  /usage limit/i,
  /quota/i,
  /too many requests/i,
  /limit (reached|exceeded)/i,
  /insufficient_quota/i,
  /try again (in|later|after)/i,
]

type Generated = { bytes: Buffer; revisedPrompt: string | null }

async function generate(o: Options, key: string, session: string): Promise<Generated> {
  const body = {
    model: o.textModel,
    input: await buildInput(o),
    tools: [buildTool(o)],
    // Without this the text model may reply in prose and never call the tool.
    tool_choice: { type: "image_generation" },
  }

  let response: Response
  try {
    response = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        // Go asks clients to name themselves and to send a stable session id.
        "User-Agent": "opencode-gpt-imagegen/1.0",
        "x-opencode-session": session,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(o.timeoutMs),
    })
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(
      /timeout|aborted/i.test(reason)
        ? `Request exceeded the ${Math.round(o.timeoutMs / 1000)}s timeout. A sunburst run at max quality can take several minutes — raise --timeout or drop --quality.`
        : `Request failed: ${reason}`
    )
  }

  const text = await response.text()
  let payload: any = null
  try {
    payload = JSON.parse(text)
  } catch {
    // Not JSON: the status line and the raw body are all there is to report.
  }

  // Only a failed turn gets classified. A successful body is mostly base64,
  // and matching error patterns against that produces false positives — image
  // bytes will eventually contain any short string you look for.
  const apiError = payload?.error ?? null
  if (!response.ok || apiError) {
    const message: string = (apiError?.message ?? text).slice(0, 600)
    if (response.status === 401 || apiError?.type === "authentication_error") {
      throw new AuthError(
        `OpenCode rejected the key (HTTP 401): ${message}\n` +
          "An expired key is not renewed by signing in again — create a new one in the OpenCode Console " +
          "and update OPENCODE_GO_API_KEY."
      )
    }
    if (response.status === 429 || RATE_LIMIT_PATTERNS.some((p) => p.test(message))) {
      throw new RateLimitError(`Image generation is throttled or exhausted: ${message}`)
    }
    const param = apiError?.param ? ` (parameter: ${apiError.param})` : ""
    throw new Error(`HTTP ${response.status}${param}: ${message}`)
  }

  const call = payload?.output?.find(
    (item: any) => item?.type === "image_generation_call" && item.result
  )
  if (!call) {
    // A completed turn with no image usually means a content-policy refusal,
    // and the assistant's own words explain it better than a generic message.
    const said = payload?.output
      ?.flatMap((item: any) => item?.content ?? [])
      ?.map((part: any) => part?.text)
      ?.filter(Boolean)
      ?.join(" ")
      ?.trim()
    throw new Error(
      `No image came back.${said ? ` The model said: ${said.slice(0, 400)}` : ` Raw response: ${text.slice(0, 400)}`}`
    )
  }

  return {
    bytes: Buffer.from(call.result, "base64"),
    revisedPrompt: typeof call.revised_prompt === "string" ? call.revised_prompt : null,
  }
}

// ---------------------------------------------------------------------------
// output
// ---------------------------------------------------------------------------

/**
 * Reading the dimensions back out of the bytes is the only honest confirmation
 * that --size did what was asked: an edit silently picks its own size when none
 * is pinned, and a caller composing a layout needs to know that happened.
 */
function dimensions(bytes: Buffer): string | null {
  // PNG: IHDR width/height sit at a fixed offset.
  if (bytes.length > 24 && bytes.toString("ascii", 1, 4) === "PNG") {
    return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`
  }
  // WebP: lossy (VP8 ), lossless (VP8L) and extended (VP8X) each pack it differently.
  if (bytes.length > 30 && bytes.toString("ascii", 0, 4) === "RIFF") {
    const chunk = bytes.toString("ascii", 12, 16)
    if (chunk === "VP8 ") {
      return `${bytes.readUInt16LE(26) & 0x3fff}x${bytes.readUInt16LE(28) & 0x3fff}`
    }
    if (chunk === "VP8L") {
      const bits = bytes.readUInt32LE(21)
      return `${(bits & 0x3fff) + 1}x${((bits >> 14) & 0x3fff) + 1}`
    }
    if (chunk === "VP8X") {
      const read24 = (at: number) => bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16)
      return `${read24(24) + 1}x${read24(27) + 1}`
    }
  }
  // JPEG: walk the segment chain to the start-of-frame marker.
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let at = 2
    while (at + 9 < bytes.length) {
      if (bytes[at] !== 0xff) break
      const marker = bytes[at + 1]
      const length = bytes.readUInt16BE(at + 2)
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return `${bytes.readUInt16BE(at + 7)}x${bytes.readUInt16BE(at + 5)}`
      }
      at += 2 + length
    }
  }
  return null
}

function numberedPath(out: string, index: number): string {
  const ext = extname(out)
  return join(dirname(out), `${basename(out, ext)}-${index}${ext}`)
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const options = await parseArgs(Bun.argv.slice(2))

  if (options.dryRun) {
    console.log(
      JSON.stringify(
        {
          endpoint: ENDPOINT,
          model: options.textModel,
          tools: [buildTool(options)],
          tool_choice: { type: "image_generation" },
          // The full base64 of an edit input would bury everything else.
          input: options.edits.length
            ? `<${options.edits.length} input image(s)> + instruction + prompt`
            : options.prompt,
        },
        null,
        2
      )
    )
    return
  }

  const key = await resolveKey()
  const base = options.session ?? `imagegen-${Date.now().toString(36)}`

  // Variations run together because each is an independent model call and the
  // slow part is entirely server side.
  const tasks = Array.from({ length: options.count }, (_, index) => {
    const path = options.count > 1 ? numberedPath(options.out, index + 1) : options.out
    return generate(options, key, options.count > 1 ? `${base}-${index + 1}` : base).then(
      (image) => ({ path, image })
    )
  })

  const results = await Promise.allSettled(tasks)
  await mkdir(dirname(options.out), { recursive: true }).catch(() => {})

  let failure: unknown = null
  for (const result of results) {
    if (result.status === "rejected") {
      failure ??= result.reason
      continue
    }
    const { path, image } = result.value
    await writeFile(path, image.bytes)
    const size = dimensions(image.bytes)
    if (options.json) {
      console.log(
        JSON.stringify({
          path,
          bytes: image.bytes.byteLength,
          dimensions: size,
          model: options.model,
          revised_prompt: image.revisedPrompt,
        })
      )
    } else {
      const kb = (image.bytes.byteLength / 1024).toFixed(0)
      console.log(`✓ ${path}  ${size ?? "?"}  ${kb} KB  (${options.model})`)
    }
  }

  // One image failing out of several is still worth reporting as a failure, so
  // a caller scripting this never silently ships a short batch.
  if (failure) throw failure
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error)
  console.error(`✗ ${message}`)
  if (error instanceof AuthError) process.exitCode = 3
  else if (error instanceof RateLimitError) process.exitCode = 2
  else process.exitCode = 1
})
