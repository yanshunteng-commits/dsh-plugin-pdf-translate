// Host half of the PDF click-to-translate bundle (v0.2).
// Registers same-origin HTTP routes under /api/pdf-translate and talks to the
// local Python extractor / OCR / image localizer, the LLM service and the
// attachment service.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { randomUUID, createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'

const execFileP = promisify(execFile)

export const name = 'pdf-translate'
export const inject = ['webServer', 'llm', 'attachments', 'agentDefaultModel']

const PREFIX = '/api/pdf-translate'
const HERE = path.dirname(fileURLToPath(import.meta.url))

const docs = new Map()          // docId -> manifest
const textCache = new Map()     // hash / image key -> translation
let textCacheLoaded = false
const glossaries = new Map()    // docId -> glossary text
const ocrCache = new Map()      // docId|imageId -> lines[]
const pending = new Map()

const BLOCK_SYSTEM = '你是学术论文翻译。把用户给出的英文段落翻译成准确、通顺的简体中文。只输出译文，不要解释，不要加引号或前后缀。保留数字、单位、公式、文献引用编号和专有名词；术语首次出现时可括注英文原文。'
const IMAGE_SYSTEM = '你是学术论文插图翻译助手。用户会给你一张论文插图。请识别图中全部文字（标题、坐标轴、图例、标注等），逐项翻译成简体中文。每行一条，格式：原文 => 译文。保留数字、单位、缩写与数学符号；如果图中没有文字，只回答「（图片无文字）」。不要解释。'

function errText(e) { return e && e.message ? e.message : String(e) }
function sha1(s) { return createHash('sha1').update(s, 'utf8').digest('hex') }
function hasLetters(s) { return /[A-Za-z\u4e00-\u9fff]/.test(String(s || '')) }

function dshHome() { return process.env.DSH_HOME || path.join(os.homedir(), '.dsh') }
function dataDir(config) { return (config && typeof config.dataDir === 'string' && config.dataDir) || path.join(dshHome(), 'pdf-translate') }
function docsRoot(config) { return path.join(dataDir(config), 'docs') }
function exportsRoot(config) {
  if (config && typeof config.exportsDir === 'string' && config.exportsDir) return config.exportsDir
  return path.join(dataDir(config), 'exports')
}

function safeName(name) {
  let s = String(name || '').replace(/\.pdf$/i, '').trim()
  s = s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!s) return ''
  return s.length > 80 ? s.slice(0, 80) : s
}

function resolvePython(config) {
  const candidates = []
  if (config && typeof config.pythonPath === 'string' && config.pythonPath) candidates.push(config.pythonPath)
  if (process.env.DSH_PYTHON) candidates.push(process.env.DSH_PYTHON)
  candidates.push(path.join(dshHome(), 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'python', 'python.exe'))
  candidates.push('python')
  for (const c of candidates) {
    if (c === 'python' || fs.existsSync(c)) return c
  }
  return 'python'
}

function pyEnv() {
  const env = { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' }
  const pylibs = path.join(HERE, 'pylibs')
  if (fs.existsSync(pylibs)) env.PYTHONPATH = pylibs + (env.PYTHONPATH ? ';' + env.PYTHONPATH : '')
  return env
}

async function runPy(config, script, args, timeoutMs = 180000) {
  const py = resolvePython(config)
  const r = await execFileP(py, ['-X', 'utf8', path.join(HERE, 'scripts', script), ...args], {
    env: pyEnv(), timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, windowsHide: true,
  })
  return r.stdout || ''
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (c) => {
      size += c.length
      if (size > limit) {
        reject(new Error('请求体超过大小限制'))
        try { req.destroy() } catch { /* ignore */ }
      } else chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

function sendJson(res, status, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8')
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

function sendText(res, status, text) {
  const body = Buffer.from(text, 'utf8')
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': body.length })
  res.end(body)
}

// ---------------------------------------------------------------- persistence
function cachePath(config) { return path.join(dataDir(config), 'cache', 'text-cache.json') }

async function ensureTextCache(config) {
  if (textCacheLoaded) return
  textCacheLoaded = true
  try {
    const raw = await fsp.readFile(cachePath(config), 'utf8')
    const obj = JSON.parse(raw)
    for (const k of Object.keys(obj)) if (typeof obj[k] === 'string') textCache.set(k, obj[k])
  } catch { /* first run */ }
}

async function saveTextCache(config) {
  try {
    await fsp.mkdir(path.dirname(cachePath(config)), { recursive: true })
    await fsp.writeFile(cachePath(config), JSON.stringify(Object.fromEntries(textCache)), 'utf8')
  } catch { /* best effort */ }
}

function glossaryPath(config, docId) { return path.join(docsRoot(config), docId, 'glossary.txt') }

async function getGlossary(config, docId) {
  if (glossaries.has(docId)) return glossaries.get(docId)
  let text = ''
  try { text = await fsp.readFile(glossaryPath(config, docId), 'utf8') } catch { /* none */ }
  glossaries.set(docId, text)
  return text
}

function textKey(text, glossary) {
  const g = glossary && glossary.trim() ? '\n##GLOSSARY##\n' + glossary.trim() : ''
  return sha1(text + g)
}

// ---------------------------------------------------------------- manifest
async function getManifest(config, docId) {
  if (docs.has(docId)) return docs.get(docId)
  const p = path.join(docsRoot(config), docId, 'extracted', 'manifest.json')
  const m = JSON.parse(await fsp.readFile(p, 'utf8'))
  m.docId = docId
  docs.set(docId, m)
  return m
}

function findBlock(manifest, blockId) {
  for (const page of manifest.pages || []) {
    for (const b of page.blocks || []) if (b.id === blockId) return b
  }
  return null
}

function findImage(manifest, imageId) {
  for (const page of manifest.pages || []) {
    for (const im of page.images || []) if (im.id === imageId) return im
  }
  return null
}

function blockContext(manifest, blockId) {
  for (const page of manifest.pages || []) {
    const bl = (page.blocks || []).filter((b) => !b.kind || b.kind === 'text')
    const idx = bl.findIndex((b) => b.id === blockId)
    if (idx >= 0) {
      const parts = []
      if (idx > 0) parts.push('上一段：' + bl[idx - 1].text.slice(0, 500))
      if (idx < bl.length - 1) parts.push('下一段：' + bl[idx + 1].text.slice(0, 500))
      return parts.join('\n')
    }
  }
  return ''
}

// ---------------------------------------------------------------- OCR
function ocrPath(config, docId, imageId) { return path.join(docsRoot(config), docId, 'extracted', 'ocr-' + imageId + '.json') }

async function getOcrLines(config, docId, imageId, force = false) {
  const key = docId + '|' + imageId
  if (!force && ocrCache.has(key)) return ocrCache.get(key)
  if (!force) {
    try {
      const j = JSON.parse(await fsp.readFile(ocrPath(config, docId, imageId), 'utf8'))
      if (Array.isArray(j.lines)) { ocrCache.set(key, j.lines); return j.lines }
    } catch { /* run OCR */ }
  }
  const manifest = await getManifest(config, docId)
  const image = findImage(manifest, imageId)
  if (!image) throw new Error('找不到该图片')
  const file = path.join(docsRoot(config), docId, 'extracted', image.file)
  const stdout = await runPy(config, 'ocr.py', [file], 240000)
  let parsed = null
  const linesOut = String(stdout).trim().split(/\r?\n/)
  for (let i = linesOut.length - 1; i >= 0; i--) {
    try { parsed = JSON.parse(linesOut[i]); break } catch { /* keep looking */ }
  }
  if (!parsed) throw new Error('OCR 返回无法解析')
  if (parsed.error) throw new Error('OCR 失败：' + parsed.error)
  const lines = Array.isArray(parsed.lines) ? parsed.lines : []
  try { await fsp.writeFile(ocrPath(config, docId, imageId), JSON.stringify({ lines }), 'utf8') } catch { /* ignore */ }
  ocrCache.set(key, lines)
  return lines
}

// ---------------------------------------------------------------- LLM
function pickLeastEffort(info) {
  const efforts = info && info.reasoning && Array.isArray(info.reasoning.efforts) ? info.reasoning.efforts : []
  return efforts.length > 0 ? efforts[0].id : undefined
}

async function streamLlm(ctx, { system, content, maxTokens }) {
  const sel = ctx.agentDefaultModel.currentSelection()
  if (!sel || !sel.provider || !sel.model) throw new Error('未找到默认模型（agentDefaultModel.currentSelection() 为空）')
  let effort
  try {
    const info = await ctx.llm.resolveModelInfo(sel.provider, sel.model)
    effort = pickLeastEffort(info)
  } catch { /* leave default */ }
  const options = {
    provider: sel.provider,
    model: sel.model,
    system,
    messages: [{ role: 'user', content }],
    maxTokens,
  }
  if (effort !== undefined) options.reasoningEffort = effort
  try { options.signal = AbortSignal.timeout(90000) } catch { /* older runtime */ }
  let out = ''
  let finish
  for await (const chunk of ctx.llm.stream(options)) {
    if (!chunk || typeof chunk !== 'object') continue
    if (chunk.type === 'text-delta' && typeof chunk.text === 'string') out += chunk.text
    else if (chunk.type === 'finish') finish = chunk.reason
  }
  if (finish && finish.kind === 'error') throw new Error((finish.failure && finish.failure.message) || '模型调用失败')
  if (finish && finish.kind === 'aborted') throw new Error('模型调用被取消或超时（90 秒）')
  if (finish && finish.kind === 'max-tokens') throw new Error('译文达到输出上限被截断，请重试')
  const text = out.trim()
  if (!text) throw new Error('模型返回了空译文')
  return text
}

function chunkText(text, maxLen = 1800) {
  if (text.length <= maxLen) return [text]
  const out = []
  let cur = ''
  const flush = () => { if (cur.trim()) out.push(cur.trim()); cur = '' }
  for (const line of text.split(/\n+/)) {
    if ((cur + '\n' + line).length <= maxLen) {
      cur = cur ? cur + '\n' + line : line
      continue
    }
    flush()
    if (line.length <= maxLen) { cur = line; continue }
    let rest = line
    while (rest.length > maxLen) {
      let cut = rest.lastIndexOf('. ', maxLen)
      if (cut < maxLen * 0.5) cut = rest.lastIndexOf(' ', maxLen)
      if (cut < 0) cut = maxLen
      out.push(rest.slice(0, cut + 1).trim())
      rest = rest.slice(cut + 1)
    }
    cur = rest
  }
  flush()
  return out.length ? out : [text]
}

async function translateText(ctx, config, text, opts = {}) {
  await ensureTextCache(config)
  const glossary = (opts.glossary || '').trim()
  const context = (opts.context || '').trim()
  const force = opts.force === true
  const key = textKey(text, glossary)
  if (!force && textCache.has(key)) return { translation: textCache.get(key), cached: true }
  const chunks = chunkText(text, 1800)
  const parts = []
  for (let i = 0; i < chunks.length; i++) {
    let sys = BLOCK_SYSTEM
    if (glossary) sys += '\n\n术语表（必须严格遵守）：\n' + glossary
    const prompt = []
    if (context) prompt.push('上下文（同一页相邻段落，仅供理解，不要翻译）：\n' + context)
    if (chunks.length > 1) prompt.push('这是长段落的第 ' + (i + 1) + '/' + chunks.length + ' 部分，请只翻译这一部分。')
    prompt.push('请翻译下面这段文字：\n' + chunks[i])
    const translation = await streamLlm(ctx, { system: sys, content: [{ type: 'text', text: prompt.join('\n\n') }], maxTokens: 4096 })
    parts.push(translation)
  }
  const result = parts.join('\n\n')
  textCache.set(key, result)
  await saveTextCache(config)
  return { translation: result, cached: false }
}

async function mapPool(items, limit, fn) {
  const out = new Array(items.length)
  let i = 0
  async function worker() {
    while (i < items.length) {
      const idx = i++
      out[idx] = await fn(items[idx], idx)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()))
  return out
}

// ---------------------------------------------------------------- handlers
async function handleUpload(ctx, config, req, res, url) {
  const name = url.searchParams.get('name') || 'document.pdf'
  const buf = await readBody(req, 80 * 1024 * 1024)
  if (!buf.length) return sendJson(res, 400, { error: '上传内容为空' })
  if (buf.slice(0, 5).toString('latin1') !== '%PDF-') return sendJson(res, 400, { error: '不是有效的 PDF 文件' })

  const docId = 'doc-' + Date.now().toString(36) + '-' + randomUUID().slice(0, 8)
  const docDir = path.join(docsRoot(config), docId)
  const outDir = path.join(docDir, 'extracted')
  await fsp.mkdir(outDir, { recursive: true })
  const pdfPath = path.join(docDir, 'source.pdf')
  await fsp.writeFile(pdfPath, buf)

  const dpi = (config && Number.isFinite(config.dpi) && config.dpi > 0) ? Math.round(config.dpi) : 110
  try {
    await runPy(config, 'extract.py', [pdfPath, outDir, String(dpi)], 180000)
  } catch (e) {
    const detail = (e && e.stderr) ? String(e.stderr).slice(-800) : ''
    throw new Error('PDF 解析失败：' + errText(e) + (detail ? ' | ' + detail : ''))
  }
  const manifest = JSON.parse(await fsp.readFile(path.join(outDir, 'manifest.json'), 'utf8'))
  if (!manifest || !manifest.pageCount || !Array.isArray(manifest.pages) || manifest.pages.length === 0) {
    throw new Error('PDF 没有可显示的页面')
  }
  manifest.docId = docId
  manifest.name = name
  manifest.createdAt = Date.now()
  manifest.glossary = ''
  docs.set(docId, manifest)
  // persist name/docId so a Host restart can still find them
  try { await fsp.writeFile(path.join(outDir, 'manifest.json'), JSON.stringify(manifest), 'utf8') } catch { /* ignore */ }
  sendJson(res, 200, manifest)
}

async function handleFile(ctx, config, req, res, sub) {
  const parts = sub.split('/').filter(Boolean) // ['file', docId, filename]
  if (parts.length !== 3) return sendText(res, 400, 'bad file path')
  const docId = parts[1]
  const file = parts[2]
  if (!/^[A-Za-z0-9_.-]+$/.test(docId) || !/^[A-Za-z0-9_.-]+$/.test(file)) return sendText(res, 400, 'bad file path')
  const f = path.join(docsRoot(config), docId, 'extracted', file)
  let st
  try { st = await fsp.stat(f) } catch { return sendText(res, 404, 'not found') }
  if (!st.isFile()) return sendText(res, 404, 'not found')
  const ext = path.extname(file).toLowerCase()
  const type = ext === '.png' ? 'image/png' : (ext === '.jpg' || ext === '.jpeg') ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : 'application/octet-stream'
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': 'private, max-age=3600' })
  fs.createReadStream(f).pipe(res)
}

async function handleExportFile(ctx, config, req, res, sub) {
  const parts = sub.split('/').filter(Boolean) // ['export-file', docId, filename]
  if (parts.length !== 3) return sendText(res, 400, 'bad export path')
  const docId = parts[1]
  const file = parts[2]
  if (!/^[A-Za-z0-9_.-]+$/.test(docId) || !/^[A-Za-z0-9_.-]+$/.test(file)) return sendText(res, 400, 'bad export path')
  let folder = ''
  try {
    const m = await getManifest(config, docId)
    folder = safeName(m.name) || docId
  } catch { folder = docId }
  const f = path.join(exportsRoot(config), folder, file)
  let st
  try { st = await fsp.stat(f) } catch { return sendText(res, 404, 'not found') }
  if (!st.isFile()) return sendText(res, 404, 'not found')
  res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': st.size, 'Cache-Control': 'no-store' })
  fs.createReadStream(f).pipe(res)
}

async function handleTranslate(ctx, config, req, res) {
  const body = JSON.parse((await readBody(req, 2 * 1024 * 1024)).toString('utf8') || '{}')
  const docId = String(body.docId || '')
  const blockId = String(body.blockId || '')
  if (!docId || !blockId) return sendJson(res, 400, { error: '缺少 docId 或 blockId' })
  const manifest = await getManifest(config, docId)
  const block = findBlock(manifest, blockId)
  if (!block) return sendJson(res, 404, { error: '找不到该段落' })
  const glossary = await getGlossary(config, docId)
  const context = blockContext(manifest, blockId)
  try {
    const r = await translateText(ctx, config, block.text, { context, glossary, force: body.force === true })
    sendJson(res, 200, { translation: r.translation, cached: r.cached })
  } catch (e) {
    sendJson(res, 502, { error: '翻译失败：' + errText(e) })
  }
}

async function handleTranslateLine(ctx, config, req, res) {
  const body = JSON.parse((await readBody(req, 2 * 1024 * 1024)).toString('utf8') || '{}')
  const docId = String(body.docId || '')
  const imageId = String(body.imageId || '')
  const lineId = String(body.lineId || '')
  if (!docId || !imageId || !lineId) return sendJson(res, 400, { error: '缺少 docId / imageId / lineId' })
  try {
    const lines = await getOcrLines(config, docId, imageId)
    const line = lines.find((l) => l.id === lineId)
    if (!line) return sendJson(res, 404, { error: '找不到该行文字' })
    if (!hasLetters(line.text)) return sendJson(res, 200, { translation: line.text, cached: true })
    const glossary = await getGlossary(config, docId)
    const context = lines.map((l) => l.text).join(' / ').slice(0, 600)
    const r = await translateText(ctx, config, line.text, { context, glossary, force: body.force === true })
    sendJson(res, 200, { translation: r.translation, cached: r.cached })
  } catch (e) {
    sendJson(res, 502, { error: '翻译失败：' + errText(e) })
  }
}

async function handleOcr(ctx, config, req, res) {
  const body = JSON.parse((await readBody(req, 1024 * 1024)).toString('utf8') || '{}')
  const docId = String(body.docId || '')
  const imageId = String(body.imageId || '')
  if (!docId || !imageId) return sendJson(res, 400, { error: '缺少 docId 或 imageId' })
  try {
    const lines = await getOcrLines(config, docId, imageId, body.force === true)
    sendJson(res, 200, { lines })
  } catch (e) {
    sendJson(res, 500, { error: 'OCR 失败：' + errText(e) })
  }
}

async function handleExportImage(ctx, config, req, res) {
  const body = JSON.parse((await readBody(req, 2 * 1024 * 1024)).toString('utf8') || '{}')
  const docId = String(body.docId || '')
  const imageId = String(body.imageId || '')
  const edits = (body.edits && typeof body.edits === 'object') ? body.edits : {}
  if (!docId || !imageId) return sendJson(res, 400, { error: '缺少 docId 或 imageId' })
  try {
    const manifest = await getManifest(config, docId)
    const image = findImage(manifest, imageId)
    if (!image) return sendJson(res, 404, { error: '找不到该图片' })
    const lines = await getOcrLines(config, docId, imageId)
    if (!lines.length) return sendJson(res, 400, { error: '这张图没有识别到文字' })
    await ensureTextCache(config)
    const glossary = await getGlossary(config, docId)
    const context = lines.map((l) => l.text).join(' / ').slice(0, 600)

    const zhByLine = new Map()
    const todo = []
    for (const line of lines) {
      if (!hasLetters(line.text)) continue
      const edited = edits && typeof edits[line.id] === 'string' ? edits[line.id].trim() : ''
      if (edited) { zhByLine.set(line.id, edited); continue }
      const k = textKey(line.text, glossary)
      if (textCache.has(k)) { zhByLine.set(line.id, textCache.get(k)); continue }
      todo.push(line)
    }
    if (todo.length) {
      await mapPool(todo, 3, async (line) => {
        const r = await translateText(ctx, config, line.text, { context, glossary })
        zhByLine.set(line.id, r.translation)
      })
    }

    const payload = lines.map((l) => ({ bbox: l.bbox, zh: zhByLine.get(l.id) || '' }))
    const tmpDir = path.join(dataDir(config), 'tmp')
    await fsp.mkdir(tmpDir, { recursive: true })
    const tmpJson = path.join(tmpDir, docId + '-' + imageId + '.json')
    await fsp.writeFile(tmpJson, JSON.stringify(payload), 'utf8')

    const folder = safeName(manifest.name) || docId
    const outDir = path.join(exportsRoot(config), folder)
    await fsp.mkdir(outDir, { recursive: true })
    const outPath = path.join(outDir, imageId + '_zh.png')
    const src = path.join(docsRoot(config), docId, 'extracted', image.file)
    await runPy(config, 'localize.py', [src, outPath, tmpJson], 120000)

    const url = PREFIX + '/export-file/' + encodeURIComponent(docId) + '/' + encodeURIComponent(imageId + '_zh.png')
    sendJson(res, 200, { ok: true, imageId, path: outPath, url, lines: payload.length })
  } catch (e) {
    sendJson(res, 500, { error: '导出失败：' + errText(e) })
  }
}

async function handleTranslateImage(ctx, config, req, res) {
  const body = JSON.parse((await readBody(req, 2 * 1024 * 1024)).toString('utf8') || '{}')
  const docId = String(body.docId || '')
  const imageId = String(body.imageId || '')
  if (!docId || !imageId) return sendJson(res, 400, { error: '缺少 docId 或 imageId' })
  const manifest = await getManifest(config, docId)
  const image = findImage(manifest, imageId)
  if (!image) return sendJson(res, 404, { error: '找不到该图片' })
  await ensureTextCache(config)
  const cacheKey = 'image:' + docId + ':' + imageId
  if (!body.force && textCache.has(cacheKey)) return sendJson(res, 200, { translation: textCache.get(cacheKey), cached: true })
  if (pending.has(cacheKey)) {
    try { return sendJson(res, 200, { translation: await pending.get(cacheKey), cached: true }) } catch (e) { return sendJson(res, 502, { error: errText(e) }) }
  }
  const job = (async () => {
    const file = path.join(docsRoot(config), docId, 'extracted', image.file)
    const data = await fsp.readFile(file)
    const ext = path.extname(image.file).toLowerCase()
    const mediaType = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : 'image/png'
    const ref = await ctx.attachments.saveImage({ data: new Uint8Array(data), mediaType, name: imageId + ext })
    const glossary = await getGlossary(config, docId)
    let sys = IMAGE_SYSTEM
    if (glossary.trim()) sys += '\n\n术语表（必须严格遵守）：\n' + glossary.trim()
    const text = await streamLlm(ctx, {
      system: sys,
      content: [
        { type: 'text', text: '请识别并翻译这张论文图片中的全部文字。' },
        { type: 'image', attachment: ref },
      ],
      maxTokens: 4096,
    })
    textCache.set(cacheKey, text)
    await saveTextCache(config)
    return text
  })()
  pending.set(cacheKey, job)
  try {
    const translation = await job
    sendJson(res, 200, { translation, cached: false })
  } catch (e) {
    sendJson(res, 502, { error: '图片翻译失败：' + errText(e) })
  } finally {
    pending.delete(cacheKey)
  }
}

async function handleGlossary(ctx, config, req, res) {
  const body = JSON.parse((await readBody(req, 1024 * 1024)).toString('utf8') || '{}')
  const docId = String(body.docId || '')
  const text = typeof body.text === 'string' ? body.text : ''
  if (!docId) return sendJson(res, 400, { error: '缺少 docId' })
  try {
    await fsp.writeFile(glossaryPath(config, docId), text, 'utf8')
    glossaries.set(docId, text)
    sendJson(res, 200, { ok: true, chars: text.length })
  } catch (e) {
    sendJson(res, 500, { error: '保存术语表失败：' + errText(e) })
  }
}

async function handle(ctx, config, req, res, prefix) {
  const url = new URL(req.url || '/', 'http://dsh.local')
  const base = prefix || PREFIX
  let sub = url.pathname
  if (sub.startsWith(base)) sub = sub.slice(base.length)
  if (!sub.startsWith('/')) sub = '/' + sub
  try {
    if (sub === '/health' && req.method === 'GET') {
      let sel = null
      try { sel = ctx.agentDefaultModel.currentSelection() } catch { /* ignore */ }
      return sendJson(res, 200, {
        ok: true,
        model: sel,
        python: resolvePython(config),
        dataDir: docsRoot(config),
        docs: [...docs.keys()],
        textCache: textCache.size,
        ocrCache: ocrCache.size,
        exportsRoot: exportsRoot(config),
      })
    }
    if (sub === '/upload' && req.method === 'POST') return await handleUpload(ctx, config, req, res, url)
    if (sub.startsWith('/file/') && req.method === 'GET') return await handleFile(ctx, config, req, res, sub)
    if (sub.startsWith('/export-file/') && req.method === 'GET') return await handleExportFile(ctx, config, req, res, sub)
    if (sub === '/translate' && req.method === 'POST') return await handleTranslate(ctx, config, req, res)
    if (sub === '/translate-line' && req.method === 'POST') return await handleTranslateLine(ctx, config, req, res)
    if (sub === '/translate-image' && req.method === 'POST') return await handleTranslateImage(ctx, config, req, res)
    if (sub === '/ocr-image' && req.method === 'POST') return await handleOcr(ctx, config, req, res)
    if (sub === '/export-image' && req.method === 'POST') return await handleExportImage(ctx, config, req, res)
    if (sub === '/glossary' && req.method === 'POST') return await handleGlossary(ctx, config, req, res)
    return sendJson(res, 404, { error: 'not found: ' + sub })
  } catch (e) {
    try { sendJson(res, 500, { error: errText(e) }) } catch { /* ignore */ }
  }
}

export function apply(ctx, config = {}) {
  ctx.effect(() => {
    const offs = []
    const mount = (prefix, extra) => {
      const off = ctx.webServer.register(Object.assign({
        kind: 'prefix',
        path: prefix,
        handler: (req, res) => { handle(ctx, config, req, res, prefix).catch((e) => { try { sendJson(res, 500, { error: errText(e) }) } catch { /* ignore */ } }) },
      }, extra || {}))
      offs.push(off)
    }
    mount(PREFIX)
    // Local-only test alias. Enabled only when the row config sets devOpen: true.
    if (config && config.devOpen === true) mount(PREFIX + '-dev', { auth: 'anonymous' })
    return () => { for (const off of offs) { try { off() } catch { /* ignore */ } } }
  }, 'pdf-translate: HTTP routes')
}
