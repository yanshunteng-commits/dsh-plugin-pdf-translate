window.__ModuleLoader__.load({
  id: 'dsh-plugin-pdf-translate',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    // ---------------------------------------------------------------- store
    const listeners = new Set()
    let openState = { open: false, sessionId: null }
    function setOpen(patch) {
      openState = Object.assign({}, openState, patch)
      listeners.forEach(function (fn) { try { fn() } catch (e) { /* ignore */ } })
    }
    function subscribe(fn) {
      listeners.add(fn)
      return function () { listeners.delete(fn) }
    }
    function useOpenState() {
      if (typeof React.useSyncExternalStore === 'function') {
        return React.useSyncExternalStore(subscribe, function () { return openState }, function () { return openState })
      }
      const pair = React.useState(openState)
      React.useEffect(function () { return subscribe(function () { pair[1](openState) }) }, [])
      return pair[0]
    }

    // ---------------------------------------------------------------- helpers
    const API = '/api/pdf-translate'

    function fileUrl(docId, file) {
      return API + '/file/' + encodeURIComponent(docId) + '/' + encodeURIComponent(file)
    }
    function exportUrl(docId, file) {
      return API + '/export-file/' + encodeURIComponent(docId) + '/' + encodeURIComponent(file)
    }
    function hasLetters(s) { return /[A-Za-z\u4e00-\u9fff]/.test(String(s || '')) }
    function cleanDisplayText(text) {
      let t = String(text == null ? '' : text)
      t = t.replace(/\u00AD\s*/g, '')
      t = t.replace(/([A-Za-z])-\s*\n\s*([a-z])/g, '$1-$2')
      t = t.replace(/[\u200B-\u200D\uFEFF]/g, '')
      t = t.replace(/[ \t]*\n[ \t]*/g, ' ')
      t = t.replace(/[ \t]{2,}/g, ' ')
      return t.trim()
    }
    function fitBlockFont(text, wPx, hPx) {
      const len = String(text || '').replace(/\s+/g, ' ').length || 1
      let best = 7
      for (let fs = Math.min(19, Math.max(10, hPx * 0.72)); fs >= 7; fs -= 0.5) {
        const cpl = Math.max(1, Math.floor((wPx - 4) / (fs * 1.03)))
        const lines = Math.max(1, Math.ceil(len / cpl))
        if (lines * fs * 1.28 <= hPx - 2) { best = fs; break }
      }
      return best
    }

    function postJson(path, body, timeoutMs) {
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null
      const ms = timeoutMs || 120000
      const timer = ctrl ? setTimeout(function () { try { ctrl.abort() } catch (e) { /* ignore */ } }, ms) : null
      const opts = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }
      if (ctrl) opts.signal = ctrl.signal
      return fetch(API + path, opts).then(function (res) {
        return res.json().then(function (j) {
          if (!res.ok) throw new Error((j && j.error) || ('HTTP ' + res.status))
          return j
        }, function () {
          if (!res.ok) throw new Error('HTTP ' + res.status)
          return {}
        })
      }).then(function (j) { if (timer) clearTimeout(timer); return j }, function (e) { if (timer) clearTimeout(timer); throw e })
    }

    function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v }
    function pctBox(bbox, pw, ph) {
      const x0 = clamp01(bbox[0] / pw), y0 = clamp01(bbox[1] / ph)
      const x1 = clamp01(bbox[2] / pw), y1 = clamp01(bbox[3] / ph)
      return {
        left: (x0 * 100).toFixed(3) + '%',
        top: (y0 * 100).toFixed(3) + '%',
        width: Math.max(0, (x1 - x0) * 100).toFixed(3) + '%',
        height: Math.max(0, (y1 - y0) * 100).toFixed(3) + '%',
      }
    }

    const C = {
      text: 'var(--dsw-alias-label-primary, #111827)',
      sub: 'var(--dsw-alias-label-secondary, #6b7280)',
      border: 'var(--dsw-alias-border-l1, rgba(0,0,0,.10))',
      border2: 'var(--dsw-alias-border-l2, rgba(0,0,0,.22))',
      bg: 'var(--dsw-alias-bg-overlay, #ffffff)',
      bg1: 'var(--dsw-alias-bg-layer-1, #ffffff)',
      bg2: 'var(--dsw-alias-bg-layer-2, #f3f4f6)',
      brand: 'var(--dsw-alias-brand-primary, #2563eb)',
      err: 'var(--dsw-alias-state-error-primary, #dc2626)',
      ok: 'var(--dsw-alias-state-success-primary, #059669)',
    }

    const btn = {
      height: 28, padding: '0 10px', borderRadius: 8, fontSize: 12, lineHeight: '26px',
      border: '1px solid ' + C.border2, background: 'transparent', color: C.text,
      cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap',
    }
    const btnDisabled = Object.assign({}, btn, { opacity: 0.4, cursor: 'default' })
    const smallBtn = {
      height: 24, padding: '0 8px', borderRadius: 6, fontSize: 11.5, lineHeight: '22px',
      border: '1px solid ' + C.border2, background: 'transparent', color: C.text,
      cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap',
    }
    const taStyle = {
      width: '100%', boxSizing: 'border-box', resize: 'vertical', fontFamily: 'inherit',
      fontSize: 12.5, lineHeight: 1.6, color: C.text, background: C.bg2,
      border: '1px solid ' + C.border2, borderRadius: 6, padding: '6px 8px',
    }
    const linkStyle = {
      display: 'inline-block', height: 28, lineHeight: '26px', padding: '0 10px', borderRadius: 8,
      fontSize: 12, border: '1px solid ' + C.border2, color: C.brand, textDecoration: 'none',
    }

    function visibleBlocks(pageObj, showSmall) {
      if (!pageObj) return []
      return (pageObj.blocks || []).filter(function (b) { return showSmall ? true : (b.kind === 'text' || !b.kind) })
    }

    // ---------------------------------------------------------------- trigger
    function Trigger(props) {
      const pair = React.useState(false)
      const hover = pair[0], setHover = pair[1]
      return h('button', {
        type: 'button',
        title: '上传 PDF，点击段落或图片实时翻译',
        onMouseEnter: function () { setHover(true) },
        onMouseLeave: function () { setHover(false) },
        onClick: function () { setOpen({ open: true, sessionId: (props && props.sessionId) || null }) },
        style: {
          display: 'inline-flex', alignItems: 'center', gap: 6,
          height: 26, padding: '0 10px', borderRadius: 13, fontSize: 12, lineHeight: 1,
          border: '1px solid ' + (hover ? C.brand : C.border),
          background: hover ? C.bg2 : 'transparent',
          color: hover ? C.brand : C.sub,
          cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap',
        },
      }, 'PDF 点选翻译')
    }

    // ---------------------------------------------------------------- overlay
    // Panel stays mounted while closed so the loaded PDF and cached translations
    // survive closing/reopening the overlay.
    function Overlay() {
      const s = useOpenState()
      return h(Panel, { open: s.open, onClose: function () { setOpen({ open: false }) } })
    }

    function Panel(props) {
      const [doc, setDoc] = React.useState(null)
      const [page, setPage] = React.useState(0)
      const [busy, setBusy] = React.useState('')
      const [error, setError] = React.useState('')
      const [sel, setSel] = React.useState(null)
      const [results, setResults] = React.useState({})
      const [drag, setDrag] = React.useState(false)
      const [showSmall, setShowSmall] = React.useState(false)
      const [zoom, setZoom] = React.useState(100)
      const [glossary, setGlossary] = React.useState('')
      const [showGlossary, setShowGlossary] = React.useState(false)
      const [glossaryDraft, setGlossaryDraft] = React.useState('')
      const [ocr, setOcr] = React.useState({})
      const [lineEdits, setLineEdits] = React.useState({})
      const [exports, setExports] = React.useState({})
      const [pre, setPre] = React.useState({ running: false, done: 0, total: 0, page: 0 })
      const [batch, setBatch] = React.useState(null)
      const [lineProg, setLineProg] = React.useState({})
      const [narrow, setNarrow] = React.useState(false)
      const [view, setView] = React.useState('pdf')
      const [pageBoxW, setPageBoxW] = React.useState(600)
      const [pdfViewW, setPdfViewW] = React.useState(1200)

      const fileRef = React.useRef(null)
      const rightPageRef = React.useRef(null)
      const pdfScrollRef = React.useRef(null)
      const resultsRef = React.useRef(results); resultsRef.current = results
      const docRef = React.useRef(doc); docRef.current = doc
      const pageRef = React.useRef(page); pageRef.current = page
      const selRef = React.useRef(sel); selRef.current = sel
      const showSmallRef = React.useRef(showSmall); showSmallRef.current = showSmall
      const ocrRef = React.useRef(ocr); ocrRef.current = ocr
      const lineEditsRef = React.useRef(lineEdits); lineEditsRef.current = lineEdits
      const preRef = React.useRef(pre); preRef.current = pre
      const uploadSeq = React.useRef(0)
      const preRun = React.useRef(0)

      function kBlock(id) { return 'b:' + ((doc && doc.docId) || '') + ':' + id }
      function kLine(imageId, id) { return 'l:' + ((doc && doc.docId) || '') + ':' + imageId + ':' + id }
      function kImage(id) { return 'i:' + ((doc && doc.docId) || '') + ':' + id }

      function findImageById(imageId) {
        const d = docRef.current
        if (!d) return null
        for (let i = 0; i < d.pages.length; i++) {
          const ims = d.pages[i].images || []
          for (let j = 0; j < ims.length; j++) if (ims[j].id === imageId) return ims[j]
        }
        return null
      }
      function findBlockById(blockId) {
        const d = docRef.current
        if (!d) return null
        for (let i = 0; i < d.pages.length; i++) {
          const bs = d.pages[i].blocks || []
          for (let j = 0; j < bs.length; j++) if (bs[j].id === blockId) return bs[j]
        }
        return null
      }
      function findLine(imageId, lineId) {
        const o = ocrRef.current[imageId]
        if (!o || !o.lines) return null
        for (let i = 0; i < o.lines.length; i++) if (o.lines[i].id === lineId) return o.lines[i]
        return null
      }

      React.useEffect(function () {
        function onResize() { setNarrow(window.innerWidth < 900) }
        onResize()
        window.addEventListener('resize', onResize)
        return function () { window.removeEventListener('resize', onResize) }
      }, [])

      // In the bilingual reader, keep the selected paragraph row in view when navigating with keys.
      React.useEffect(function () {
        if (view !== 'bilingual' || !sel || sel.kind !== 'block') return
        try {
          const el = document.querySelector('[data-pt-block="' + sel.id + '"]')
          if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' })
        } catch (e) { /* ignore */ }
      }, [view, sel && sel.kind, sel && sel.id])

      // Measure the translated page in the PDF comparison view so Chinese text fits its blocks.
      React.useEffect(function () {
        if (view !== 'pdf') return undefined
        const el = rightPageRef.current
        if (!el) return undefined
        function measure() {
          try {
            const w = el.clientWidth
            if (w && w > 0) setPageBoxW(function (prev) { return Math.abs(prev - w) > 1 ? w : prev })
          } catch (e) { /* ignore */ }
        }
        measure()
        let ro = null
        if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(measure); ro.observe(el) }
        window.addEventListener('resize', measure)
        return function () { if (ro) ro.disconnect(); window.removeEventListener('resize', measure) }
      }, [view, doc && doc.docId, page, zoom])

      // Measure the PDF comparison scroll viewport so 100% zoom fits both pages to the panel width.
      React.useEffect(function () {
        if (view !== 'pdf') return undefined
        const el = pdfScrollRef.current
        if (!el) return undefined
        function measure() {
          try {
            const w = el.clientWidth
            if (w && w > 0) setPdfViewW(function (prev) { return Math.abs(prev - w) > 1 ? w : prev })
          } catch (e) { /* ignore */ }
        }
        measure()
        let ro = null
        if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(measure); ro.observe(el) }
        window.addEventListener('resize', measure)
        return function () { if (ro) ro.disconnect(); window.removeEventListener('resize', measure) }
      }, [view, doc && doc.docId])

      React.useEffect(function () {
        if (!props.open) return undefined
        function onKey(e) {
          const t = e.target
          if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
          if (e.key === 'Escape') { props.onClose(); return }
          const d = docRef.current
          if (!d) return
          if (e.key === 'ArrowRight') { setPage(function (p) { return Math.min(d.pageCount - 1, p + 1) }); return }
          if (e.key === 'ArrowLeft') { setPage(function (p) { return Math.max(0, p - 1) }); return }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            const pg = d.pages[pageRef.current]
            if (!pg) return
            const bl = visibleBlocks(pg, showSmallRef.current)
            if (!bl.length) return
            const s = selRef.current
            let idx = -1
            if (s && s.kind === 'block') idx = bl.findIndex(function (b) { return b.id === s.id })
            let n = idx + (e.key === 'ArrowDown' ? 1 : -1)
            if (n < 0) n = 0
            if (n >= bl.length) n = bl.length - 1
            translateBlock(bl[n], false)
            e.preventDefault()
          }
        }
        window.addEventListener('keydown', onKey)
        return function () { window.removeEventListener('keydown', onKey) }
      }, [props.open, doc, page, sel, showSmall])

      // auto pre-translate the current page whenever a document/page is shown
      React.useEffect(function () {
        if (!props.open || !doc) return
        if (selRef.current && selRef.current.page !== page) setSel(null)
        startPre(page)
      }, [doc, page, props.open])

      // ------------------------------------------------------------ upload
      function upload(file) {
        if (!file) return
        if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { setError('请选择 PDF 文件'); return }
        if (file.size > 80 * 1024 * 1024) { setError('文件超过 80 MB，暂不支持'); return }
        const seq = ++uploadSeq.current
        setBusy('正在解析 PDF…')
        setError('')
        const reader = new FileReader()
        reader.onload = function () {
          fetch(API + '/upload?name=' + encodeURIComponent(file.name), {
            method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: reader.result,
          }).then(function (res) {
            return res.json().then(function (j) {
              if (!res.ok) throw new Error((j && j.error) || ('HTTP ' + res.status))
              return j
            })
          }).then(function (j) {
            if (seq !== uploadSeq.current) return
            setDoc(j)
            setSel(null)
            setResults({})
            setOcr({})
            setLineEdits({})
            setExports({})
            setGlossary(j.glossary || '')
            setShowGlossary(false)
            setPage(0)
            setZoom(100)
            setBusy('')
          }).catch(function (e) {
            if (seq !== uploadSeq.current) return
            setBusy('')
            setError('解析失败：' + String((e && e.message) || e))
          })
        }
        reader.onerror = function () { setBusy(''); setError('读取文件失败') }
        reader.readAsArrayBuffer(file)
      }

      // ------------------------------------------------------------ translation
      async function translateBlock(block, force, polish) {
        setSel({ kind: 'block', id: block.id, text: block.text, page: page })
        const key = kBlock(block.id)
        const cur = resultsRef.current[key]
        if (!force && !polish && cur && (cur.status === 'loading' || cur.status === 'done')) return
        setResults(function (r) { const n = Object.assign({}, r); n[key] = { status: 'loading' }; return n })
        try {
          const j = await postJson('/translate', { docId: doc.docId, blockId: block.id, force: !!force, polish: !!polish })
          setResults(function (r) { const n = Object.assign({}, r); n[key] = { status: 'done', text: j.translation || '' }; return n })
        } catch (e) {
          setResults(function (r) { const n = Object.assign({}, r); n[key] = { status: 'error', error: String((e && e.message) || e) }; return n })
        }
      }

      async function fetchLineTranslation(imageId, line, force) {
        const key = kLine(imageId, line.id)
        const cur = resultsRef.current[key]
        if (!force && cur && (cur.status === 'loading' || cur.status === 'done')) return
        setResults(function (r) { const n = Object.assign({}, r); n[key] = { status: 'loading' }; return n })
        try {
          const j = await postJson('/translate-line', { docId: doc.docId, imageId: imageId, lineId: line.id, force: !!force })
          setResults(function (r) { const n = Object.assign({}, r); n[key] = { status: 'done', text: j.translation || '' }; return n })
        } catch (e) {
          setResults(function (r) { const n = Object.assign({}, r); n[key] = { status: 'error', error: String((e && e.message) || e) }; return n })
        }
      }

      async function translateLines(imageId, lines) {
        const todo = lines.filter(function (l) { return hasLetters(l.text) })
        let next = 0, done = 0
        setLineProg(function (p) { const n = Object.assign({}, p); n[imageId] = { done: 0, total: todo.length }; return n })
        async function worker() {
          while (next < todo.length) {
            const line = todo[next++]
            await fetchLineTranslation(imageId, line, false)
            done++
            setLineProg(function (p) { const n = Object.assign({}, p); n[imageId] = { done: done, total: todo.length }; return n })
          }
        }
        await Promise.all([worker(), worker()])
      }

      async function translateWholeImage(image, force) {
        const key = kImage(image.id)
        const cur = resultsRef.current[key]
        if (!force && cur && (cur.status === 'loading' || cur.status === 'done')) return
        setResults(function (r) { const n = Object.assign({}, r); n[key] = { status: 'loading' }; return n })
        try {
          const j = await postJson('/translate-image', { docId: doc.docId, imageId: image.id, force: !!force }, 240000)
          setResults(function (r) { const n = Object.assign({}, r); n[key] = { status: 'done', text: j.translation || '' }; return n })
        } catch (e) {
          setResults(function (r) { const n = Object.assign({}, r); n[key] = { status: 'error', error: String((e && e.message) || e) }; return n })
        }
      }

      // ------------------------------------------------------------ OCR + lines
      async function ensureOcr(image, force) {
        const cur = ocrRef.current[image.id]
        if (!force && cur && (cur.status === 'loading' || cur.status === 'done')) return cur.lines || null
        setOcr(function (p) { const n = Object.assign({}, p); n[image.id] = { status: 'loading' }; return n })
        try {
          const j = await postJson('/ocr-image', { docId: doc.docId, imageId: image.id, force: !!force }, 300000)
          const lines = j.lines || []
          setOcr(function (p) { const n = Object.assign({}, p); n[image.id] = { status: 'done', lines: lines }; return n })
          return lines
        } catch (e) {
          setOcr(function (p) { const n = Object.assign({}, p); n[image.id] = { status: 'error', error: String((e && e.message) || e) }; return n })
          return null
        }
      }

      function selectImage(image) {
        setSel({ kind: 'image', id: image.id, page: page })
        if (preRef.current.running) cancelPre()
        ensureOcr(image, false).then(function (lines) {
          if (lines && lines.length) translateLines(image.id, lines)
        })
      }

      function selectLine(image, line) {
        setSel({ kind: 'line', id: line.id, imageId: image.id, text: line.text, page: page })
        fetchLineTranslation(image.id, line, false)
      }

      // ------------------------------------------------------------ pre-translate
      function cancelPre() {
        preRun.current++
        setPre(function (p) { return Object.assign({}, p, { running: false }) })
      }

      async function startPre(p, force) {
        const d = docRef.current
        if (!d) return
        const pageObj = d.pages[p]
        if (!pageObj) return
        const bl = visibleBlocks(pageObj, false)
        const todo = bl.filter(function (b) {
          const cur = resultsRef.current['b:' + d.docId + ':' + b.id]
          if (force) return !(cur && cur.status === 'loading')
          return !(cur && (cur.status === 'loading' || cur.status === 'done'))
        })
        if (!todo.length) {
          setPre({ running: false, done: bl.length, total: bl.length, page: p })
          return
        }
        const runId = ++preRun.current
        let done = 0
        setPre({ running: true, done: 0, total: todo.length, page: p })
        let next = 0
        async function worker() {
          while (next < todo.length && preRun.current === runId) {
            const b = todo[next++]
            const key = 'b:' + d.docId + ':' + b.id
            setResults(function (r) { const n = Object.assign({}, r); n[key] = { status: 'loading' }; return n })
            try {
              const j = await postJson('/translate', { docId: d.docId, blockId: b.id, force: !!force })
              if (preRun.current !== runId) return
              setResults(function (r) { const n = Object.assign({}, r); n[key] = { status: 'done', text: j.translation || '' }; return n })
            } catch (e) {
              if (preRun.current !== runId) return
              setResults(function (r) { const n = Object.assign({}, r); n[key] = { status: 'error', error: String((e && e.message) || e) }; return n })
            }
            done++
            if (preRun.current === runId) setPre(function (prev) { return Object.assign({}, prev, { running: true, done: done, total: todo.length, page: p }) })
          }
        }
        await Promise.all([worker(), worker()])
        if (preRun.current === runId) setPre(function (prev) { return Object.assign({}, prev, { running: false, done: done, total: todo.length, page: p }) })
      }

      // ------------------------------------------------------------ export
      async function doExport(imageId) {
        let lines = ocrRef.current[imageId] && ocrRef.current[imageId].lines
        if (!lines) {
          const image = findImageById(imageId)
          if (!image) throw new Error('找不到该图片')
          lines = await ensureOcr(image, false)
        }
        if (!lines || !lines.length) throw new Error('这张图没有识别到文字')
        const edits = lineEditsRef.current[imageId] || {}
        const j = await postJson('/export-image', { docId: doc.docId, imageId: imageId, edits: edits }, 600000)
        setExports(function (p) { const n = Object.assign({}, p); n[imageId] = { status: 'done', path: j.path, url: j.url }; return n })
        return j
      }

      async function exportOne(imageId) {
        setExports(function (p) { const n = Object.assign({}, p); n[imageId] = { status: 'running' }; return n })
        try { await doExport(imageId) } catch (e) {
          setExports(function (p) { const n = Object.assign({}, p); n[imageId] = { status: 'error', error: String((e && e.message) || e) }; return n })
        }
      }

      async function exportBatch(ids, label) {
        if (!ids.length) { setError(label + '：没有图片'); return }
        setBatch({ running: true, done: 0, total: ids.length, label: label })
        let done = 0, fail = 0
        for (let i = 0; i < ids.length; i++) {
          try { await doExport(ids[i]) } catch (e) { fail++ }
          done++
          setBatch({ running: true, done: done, total: ids.length, label: label })
        }
        setBatch({ running: false, done: done, total: ids.length, label: label + (fail ? '（失败 ' + fail + ' 张）' : ' 完成') })
      }

      function exportPageImages() {
        const d = docRef.current
        if (!d) return
        const pg = d.pages[pageRef.current]
        const ids = (pg.images || []).map(function (im) { return im.id })
        exportBatch(ids, '导出本页图')
      }
      function exportAllImages() {
        const d = docRef.current
        if (!d) return
        const ids = []
        d.pages.forEach(function (p) { (p.images || []).forEach(function (im) { ids.push(im.id) }) })
        exportBatch(ids, '导出全文图')
      }

      // ------------------------------------------------------------ misc
      function copyText(text) {
        try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text) } catch (e) { /* ignore */ }
      }
      function setLineEdit(imageId, lineId, value) {
        setLineEdits(function (p) {
          const n = Object.assign({}, p)
          n[imageId] = Object.assign({}, n[imageId] || {}, { [lineId]: value })
          return n
        })
      }
      async function saveGlossary() {
        try {
          await postJson('/glossary', { docId: doc.docId, text: glossaryDraft })
          setGlossary(glossaryDraft)
          setShowGlossary(false)
        } catch (e) { setError('保存术语表失败：' + String((e && e.message) || e)) }
      }

      // ------------------------------------------------------------ render bits
      function renderBlockDetail() {
        const block = findBlockById(sel.id) || { text: sel.text }
        const key = kBlock(sel.id)
        const r = results[key] || { status: 'loading' }
        const parts = [
          h('div', { key: 't', style: { fontSize: 12, color: C.sub, margin: '0 0 6px' } }, '原文（' + sel.id + '）'),
          h('div', { key: 'o', style: { fontSize: 13, lineHeight: 1.75, whiteSpace: 'pre-wrap', marginBottom: 16, color: C.text } }, cleanDisplayText(block.text || sel.text || '')),
          h('div', { key: 't2', style: { fontSize: 12, color: C.sub, margin: '0 0 6px' } }, '中文译文'),
        ]
        if (r.status === 'loading') parts.push(h('div', { key: 'ld', style: { fontSize: 13, color: C.brand } }, '翻译中…'))
        else if (r.status === 'error') parts.push(h('div', { key: 'er', style: { fontSize: 13, color: C.err, whiteSpace: 'pre-wrap' } }, (r.error || '翻译失败') + '（再点一次可重试）'))
        else {
          parts.push(h('div', { key: 'tr', style: { fontSize: 14, lineHeight: 1.85, whiteSpace: 'pre-wrap', color: C.text } }, r.text || ''))
          parts.push(h('div', { key: 'act', style: { display: 'flex', gap: 8, marginTop: 12 } },
            h('button', { type: 'button', style: btn, onClick: function () { copyText(r.text || '') } }, '复制译文'),
            h('button', { type: 'button', style: btn, onClick: function () { translateBlock(block, true) } }, '重译'),
            h('button', { type: 'button', style: Object.assign({}, btn, { borderColor: C.brand, color: C.brand }), title: '对照英文原文润色中文译文，使表达更通顺', onClick: function () { translateBlock(block, false, true) } }, '润色')
          ))
        }
        return h('div', null, parts)
      }

      function renderLineDetail() {
        const line = findLine(sel.imageId, sel.id) || { id: sel.id, text: sel.text }
        const key = kLine(sel.imageId, sel.id)
        const r = results[key] || { status: 'loading' }
        const parts = [
          h('div', { key: 't', style: { fontSize: 12, color: C.sub, margin: '0 0 6px' } }, '图内文字行 ' + sel.id),
          h('div', { key: 'o', style: { fontSize: 13, lineHeight: 1.7, whiteSpace: 'pre-wrap', marginBottom: 14, color: C.text } }, line.text || sel.text || ''),
          h('div', { key: 't2', style: { fontSize: 12, color: C.sub, margin: '0 0 6px' } }, '中文译文'),
        ]
        if (r.status === 'loading') parts.push(h('div', { key: 'ld', style: { fontSize: 13, color: C.brand } }, '翻译中…'))
        else if (r.status === 'error') parts.push(h('div', { key: 'er', style: { fontSize: 13, color: C.err, whiteSpace: 'pre-wrap' } }, (r.error || '翻译失败') + '（再点一次可重试）'))
        else parts.push(h('div', { key: 'tr', style: { fontSize: 14, lineHeight: 1.85, whiteSpace: 'pre-wrap', color: C.text } }, r.text || ''))
        parts.push(h('div', { key: 'act', style: { display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' } },
          h('button', { type: 'button', style: btn, onClick: function () { fetchLineTranslation(sel.imageId, line, true) } }, '重译'),
          h('button', { type: 'button', style: btn, onClick: function () { setSel({ kind: 'image', id: sel.imageId, page: sel.page }) } }, '返回整张图')
        ))
        return h('div', null, parts)
      }

      function renderImageDetail(image) {
        const o = ocr[image.id]
        const whole = results[kImage(image.id)] || null
        const ex = exports[image.id] || null
        const lp = lineProg[image.id] || null
        const edits = lineEdits[image.id] || {}
        const parts = []
        parts.push(h('div', { key: 't', style: { fontSize: 12, color: C.sub, marginBottom: 6 } },
          '图片 ' + image.id + (o && o.status === 'done' ? ' · OCR ' + o.lines.length + ' 行' : '')))
        parts.push(h('img', { key: 'img', src: fileUrl(doc.docId, image.file), alt: image.id, style: { display: 'block', maxWidth: '100%', maxHeight: 170, borderRadius: 6, border: '1px solid ' + C.border, marginBottom: 10, background: '#fff' } }))

        parts.push(h('div', { key: 'acts', style: { display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 } },
          h('button', { type: 'button', style: btn, onClick: function () { translateWholeImage(image, whole && whole.status === 'done') } }, whole && whole.status === 'done' ? '整图翻译（重试）' : '整图翻译'),
          h('button', { type: 'button', style: Object.assign({}, btn, { borderColor: C.brand, color: C.brand }), onClick: function () { exportOne(image.id) } }, ex && ex.status === 'running' ? '导出中…' : '导出中文图 PNG')
        ))
        if (whole) {
          if (whole.status === 'loading') parts.push(h('div', { key: 'wl', style: { fontSize: 12.5, color: C.brand, marginBottom: 8 } }, '整图翻译中…'))
          else if (whole.status === 'error') parts.push(h('div', { key: 'we', style: { fontSize: 12.5, color: C.err, marginBottom: 8, whiteSpace: 'pre-wrap' } }, whole.error || '整图翻译失败'))
          else parts.push(h('div', { key: 'wd', style: { fontSize: 12.5, lineHeight: 1.7, whiteSpace: 'pre-wrap', marginBottom: 8, color: C.text, background: C.bg2, borderRadius: 6, padding: '6px 8px' } }, whole.text || ''))
        }
        if (ex) {
          if (ex.status === 'running') parts.push(h('div', { key: 'xl', style: { fontSize: 12.5, color: C.brand, marginBottom: 8 } }, '正在导出中文图…'))
          else if (ex.status === 'error') parts.push(h('div', { key: 'xe', style: { fontSize: 12.5, color: C.err, marginBottom: 8, whiteSpace: 'pre-wrap' } }, ex.error || '导出失败'))
          else parts.push(h('div', { key: 'xd', style: { marginBottom: 10 } },
            h('div', { style: { fontSize: 11.5, color: C.ok, wordBreak: 'break-all', marginBottom: 6 } }, '已导出：' + ex.path),
            h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
              h('button', { type: 'button', style: btn, onClick: function () { copyText(ex.path) } }, '复制路径'),
              h('a', { href: ex.url, download: image.id + '_zh.png', style: linkStyle }, '下载 PNG')
            )
          ))
        }

        parts.push(h('div', { key: 'lt', style: { fontSize: 12, color: C.sub, margin: '6px 0 4px' } },
          '图内文字（点行看译文；可改译文后导出）' + (lp ? ' · 行翻译 ' + lp.done + '/' + lp.total : '')))
        if (!o || o.status === 'loading') parts.push(h('div', { key: 'ol', style: { fontSize: 12.5, color: C.brand } }, 'OCR 识别中…'))
        else if (o.status === 'error') parts.push(h('div', { key: 'oe', style: { fontSize: 12.5, color: C.err, whiteSpace: 'pre-wrap' } }, (o.error || 'OCR 失败') + ' ',
          h('button', { type: 'button', style: btn, onClick: function () { ensureOcr(image, true).then(function (lines) { if (lines) translateLines(image.id, lines) }) } }, '重试')))
        else {
          o.lines.forEach(function (line) {
            const key = kLine(image.id, line.id)
            const r = results[key]
            const edited = edits[line.id]
            const value = edited !== undefined ? edited : (r && r.status === 'done' ? r.text : '')
            const ph = r && r.status === 'loading' ? '翻译中…' : (r && r.status === 'error' ? '翻译失败，点这行重试' : '点这行翻译 / 导出时自动译')
            parts.push(h('div', { key: line.id, style: { borderTop: '1px solid ' + C.border, padding: '5px 0' } },
              h('div', {
                style: { fontSize: 11.5, color: (sel && sel.kind === 'line' && sel.id === line.id) ? C.brand : C.sub, cursor: 'pointer', lineHeight: 1.5 },
                title: '点击翻译这一行',
                onClick: function () { selectLine(image, line) },
              }, line.id + ' · ' + line.text),
              h('textarea', {
                value: value, placeholder: ph, rows: 1,
                onChange: function (e) { setLineEdit(image.id, line.id, e.target.value) },
                style: Object.assign({}, taStyle, { marginTop: 3, minHeight: 26 }),
              })
            ))
          })
        }
        return h('div', null, parts)
      }

      function renderGlossaryEditor() {
        return h('div', null,
          h('div', { style: { fontSize: 13, fontWeight: 600, marginBottom: 6 } }, '术语表（可选）'),
          h('div', { style: { fontSize: 12, color: C.sub, lineHeight: 1.6, marginBottom: 8 } }, '每行一条「英文=中文」。翻译时注入提示；保存后对新翻译生效，已缓存的段落点「重译」。'),
          h('textarea', { value: glossaryDraft, onChange: function (e) { setGlossaryDraft(e.target.value) }, rows: 12, style: taStyle }),
          h('div', { style: { display: 'flex', gap: 8, marginTop: 8 } },
            h('button', { type: 'button', style: btn, onClick: saveGlossary }, '保存术语表'),
            h('button', { type: 'button', style: btn, onClick: function () { setShowGlossary(false) } }, '关闭')
          )
        )
      }

      // ------------------------------------------------------------ layout
      const tabStyle = function (active) {
        return {
          height: 26, padding: '0 10px', borderRadius: 8, fontSize: 12, lineHeight: '26px',
          border: '1px solid ' + (active ? C.brand : 'transparent'),
          background: active ? C.bg : 'transparent', color: active ? C.brand : C.sub,
          fontWeight: active ? 600 : 400, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap',
        }
      }

      const header = h('div', {
        style: { display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderBottom: '1px solid ' + C.border, flex: '0 0 auto' },
      },
        h('div', { style: { fontSize: 15, fontWeight: 700, letterSpacing: '.2px', whiteSpace: 'nowrap' } }, 'PDF 点选翻译'),
        doc ? h('div', { style: { fontSize: 12, color: C.sub, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 } }, (doc.name || '') + ' · ' + doc.pageCount + ' 页') : h('div', { style: { flex: 1 } }),
        doc ? h('div', { style: { display: 'flex', gap: 2, padding: 3, borderRadius: 10, background: C.bg2, flex: '0 0 auto' } },
          h('button', { type: 'button', style: tabStyle(view === 'pdf'), onClick: function () { setView('pdf') } }, 'PDF 对照'),
          h('button', { type: 'button', style: tabStyle(view === 'bilingual'), onClick: function () { setView('bilingual') } }, '文本对照'),
          h('button', { type: 'button', style: tabStyle(view === 'page'), onClick: function () { setView('page') } }, '原版页面')
        ) : null,
        doc ? h('button', { type: 'button', style: btn, onClick: function () { setGlossaryDraft(glossary); setShowGlossary(!showGlossary) } }, '术语表') : null,
        doc ? h('button', { type: 'button', style: btn, onClick: function () { if (fileRef.current) fileRef.current.click() } }, '更换 PDF') : null,
        h('button', {
          type: 'button', title: '关闭', onClick: props.onClose,
          style: { width: 30, height: 30, borderRadius: 8, border: '1px solid ' + C.border2, background: 'transparent', color: C.sub, fontSize: 16, cursor: 'pointer', lineHeight: 1 },
        }, '×'),
        h('input', {
          ref: fileRef, type: 'file', accept: '.pdf,application/pdf', style: { display: 'none' },
          onChange: function (e) { const f = e.target.files && e.target.files[0]; if (f) upload(f); e.target.value = '' },
        })
      )

      const rootStyle = { position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(15,23,42,.45)', display: props.open ? 'flex' : 'none', alignItems: 'center', justifyContent: 'center', padding: 18, pointerEvents: 'auto' }

      if (!doc) {
        return h('div', {
          style: rootStyle,
          onMouseDown: function (e) { if (e.target === e.currentTarget) props.onClose() },
        }, h('div', {
          style: { width: 'min(760px, 94vw)', background: C.bg, color: C.text, borderRadius: 16, border: '1px solid ' + C.border, boxShadow: '0 24px 80px rgba(0,0,0,.35)', overflow: 'hidden', fontFamily: 'system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif' },
        },
          header,
          h('div', { style: { padding: 28 } },
            h('div', {
              onClick: function () { if (fileRef.current) fileRef.current.click() },
              onDragOver: function (e) { e.preventDefault(); setDrag(true) },
              onDragLeave: function () { setDrag(false) },
              onDrop: function (e) { e.preventDefault(); setDrag(false); const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) upload(f) },
              style: { border: '2px dashed ' + (drag ? C.brand : C.border2), borderRadius: 14, padding: '48px 24px', textAlign: 'center', cursor: 'pointer', background: drag ? C.bg2 : 'transparent' },
            },
              h('div', { style: { fontSize: 16, fontWeight: 600, marginBottom: 8 } }, '点击选择 PDF，或把 PDF 拖到这里'),
              h('div', { style: { fontSize: 12, color: C.sub, lineHeight: 1.7 } }, '上传后默认进入「PDF 对照」：左边原版页面，右边译文版页面；也可切换「文本对照」「原版页面」做 OCR 行级翻译和导出中文图。'),
              busy ? h('div', { style: { marginTop: 16, fontSize: 13, color: C.brand } }, busy) : null,
              error ? h('div', { style: { marginTop: 16, fontSize: 13, color: C.err, whiteSpace: 'pre-wrap' } }, error) : null
            ),
            h('div', { style: { marginTop: 14, fontSize: 11, color: C.sub, lineHeight: 1.7 } }, '文件只在本机解析（Host 用 PyMuPDF 渲染页面、抽取段落与图片）；段落文字和图片会发给当前默认模型翻译。')
          )
        ))
      }

      const pageObj = doc.pages && doc.pages[page] ? doc.pages[page] : null
      const blocksAll = pageObj ? pageObj.blocks : []
      const blocksVis = visibleBlocks(pageObj, showSmall)
      const hiddenCount = blocksAll.length - blocksVis.length
      const totalImages = doc.pages.reduce(function (n, p) { return n + ((p.images || []).length) }, 0)

      // ---- overlays on the page image ----
      let lineOverlay = null
      if (pageObj && sel && (sel.kind === 'image' || sel.kind === 'line')) {
        const imageId = sel.kind === 'image' ? sel.id : sel.imageId
        const image = pageObj.images.filter(function (im) { return im.id === imageId })[0]
        const o = ocr[imageId]
        if (image && o && o.status === 'done') {
          const iw = image.width || 1, ih = image.height || 1
          const sx = (image.bbox[2] - image.bbox[0]) / iw
          const sy = (image.bbox[3] - image.bbox[1]) / ih
          lineOverlay = o.lines.map(function (line) {
            const lb = line.bbox
            const pb = [image.bbox[0] + lb[0] * sx, image.bbox[1] + lb[1] * sy, image.bbox[0] + lb[2] * sx, image.bbox[1] + lb[3] * sy]
            const active = sel.kind === 'line' && sel.id === line.id
            return h('div', {
              key: 'ln-' + line.id, title: line.text,
              onClick: function (ev) { ev.stopPropagation(); selectLine(image, line) },
              style: Object.assign({
                position: 'absolute', cursor: 'pointer', zIndex: 4, borderRadius: 2,
                outline: active ? '2px solid #7c3aed' : '1px solid rgba(124,58,237,.65)',
                background: active ? 'rgba(124,58,237,.22)' : 'rgba(124,58,237,.05)',
              }, pctBox(pb, pageObj.width, pageObj.height)),
            })
          })
        }
      }

      const zoomWidth = Math.round(840 * zoom / 100)
      const viewer = pageObj ? h('div', {
        style: { position: 'relative', width: 'min(100%, ' + zoomWidth + 'px)', margin: '0 auto', background: '#fff', boxShadow: '0 2px 14px rgba(0,0,0,.16)' },
      },
        h('img', { src: fileUrl(doc.docId, pageObj.file), alt: 'page ' + (page + 1), draggable: false, style: { display: 'block', width: '100%', height: 'auto', userSelect: 'none' } }),
        (pageObj.images || []).map(function (im) {
          const active = sel && sel.kind === 'image' && sel.id === im.id
          return h('div', {
            key: im.id, title: '点击图片 → OCR 行级翻译', onClick: function (ev) { ev.stopPropagation(); selectImage(im) },
            style: Object.assign({
              position: 'absolute', cursor: 'pointer', borderRadius: 4, zIndex: 1,
              outline: active ? '2px solid #f59e0b' : '1px dashed rgba(245,158,11,.75)',
              background: active ? 'rgba(245,158,11,.10)' : 'rgba(245,158,11,.03)',
            }, pctBox(im.bbox, pageObj.width, pageObj.height)),
          })
        }),
        lineOverlay,
        blocksVis.map(function (b) {
          const active = sel && sel.kind === 'block' && sel.id === b.id
          const r = results[kBlock(b.id)]
          const done = r && r.status === 'done'
          const loading = r && r.status === 'loading'
          return h('div', {
            key: b.id, title: b.text.slice(0, 200), onClick: function (ev) { ev.stopPropagation(); translateBlock(b, false) },
            style: Object.assign({
              position: 'absolute', cursor: 'pointer', borderRadius: 2, zIndex: 2,
              outline: active ? '2px solid ' + C.brand : (loading ? '2px solid rgba(37,99,235,.55)' : '1px solid rgba(37,99,235,.22)'),
              background: active ? 'rgba(37,99,235,.20)' : (done ? 'rgba(16,185,129,.10)' : 'rgba(37,99,235,.035)'),
            }, pctBox(b.bbox, pageObj.width, pageObj.height)),
          })
        })
      ) : null

      const thumbs = pageObj && pageObj.images.length > 0 ? h('div', {
        style: { display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center', marginTop: 14 },
      }, pageObj.images.map(function (im) {
        const active = sel && sel.kind === 'image' && sel.id === im.id
        return h('button', {
          key: im.id, type: 'button', title: '点击打开这张图（OCR 行级翻译）', onClick: function () { selectImage(im) },
          style: { padding: 0, border: active ? '2px solid #f59e0b' : '1px solid ' + C.border2, borderRadius: 6, overflow: 'hidden', background: '#fff', cursor: 'pointer', height: 74 },
        }, h('img', { src: fileUrl(doc.docId, im.file), alt: im.id, style: { height: '100%', display: 'block' } }))
      })) : null

      const navRow = h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderBottom: '1px solid ' + C.border, flex: '0 0 auto', fontSize: 12 } },
        h('button', { type: 'button', style: page <= 0 ? btnDisabled : btn, disabled: page <= 0, onClick: function () { setPage(Math.max(0, page - 1)) } }, '‹ 上一页'),
        h('div', { style: { minWidth: 64, textAlign: 'center', color: C.text } }, (page + 1) + ' / ' + doc.pageCount),
        h('button', { type: 'button', style: page >= doc.pageCount - 1 ? btnDisabled : btn, disabled: page >= doc.pageCount - 1, onClick: function () { setPage(Math.min(doc.pageCount - 1, page + 1)) } }, '下一页 ›'),
        h('div', { style: { flex: 1 } }),
        h('div', { style: { color: C.sub } }, '本页 ' + blocksVis.length + ' 段 · ' + (pageObj ? pageObj.images.length : 0) + ' 图')
      )

      const toolRow = h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderBottom: '1px solid ' + C.border, flex: '0 0 auto', fontSize: 12, flexWrap: 'wrap' } },
        h('button', { type: 'button', style: btn, onClick: function () { startPre(page) } }, '翻译本页'),
        h('button', { type: 'button', style: btn, title: '忽略已有缓存，重新翻译本页所有段落', onClick: function () { startPre(page, true) } }, '重译本页'),
        pre.running ? h('span', { style: { color: C.brand } }, '预翻译 ' + pre.done + '/' + pre.total) : null,
        pre.running ? h('button', { type: 'button', style: btn, onClick: cancelPre }, '取消') : null,
        pre.total > 0 && !pre.running ? h('span', { style: { color: C.sub } }, '已译 ' + pre.done + '/' + pre.total) : null,
        h('button', { type: 'button', style: btn, title: '显示/隐藏碎片与页眉', onClick: function () { setShowSmall(!showSmall) } }, showSmall ? '隐藏碎片' : '显示碎片' + (hiddenCount > 0 ? ' (' + hiddenCount + ')' : '')),
        h('span', { style: { width: 1, height: 18, background: C.border, margin: '0 4px' } }),
        h('button', { type: 'button', style: btn, title: '缩小页面', onClick: function () { setZoom(function (z) { return Math.max(50, z - 25) }) } }, '−'),
        h('button', { type: 'button', style: Object.assign({}, btn, { minWidth: 56, textAlign: 'center' }), title: '点击恢复 100%', onClick: function () { setZoom(100) } }, zoom + '%'),
        h('button', { type: 'button', style: btn, title: '放大页面', onClick: function () { setZoom(function (z) { return Math.min(400, z + 25) }) } }, '+'),
        h('div', { style: { flex: 1 } }),
        error ? h('span', { style: { color: C.err } }, error) : null,
        batch ? h('span', { style: { color: batch.running ? C.brand : C.ok } }, batch.label + ' ' + batch.done + '/' + batch.total) : null,
        h('button', { type: 'button', style: btn, onClick: exportPageImages }, '导出本页图'),
        h('button', { type: 'button', style: btn, onClick: exportAllImages }, '导出全文图')
      )

      const bilingualToolRow = h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderBottom: '1px solid ' + C.border, flex: '0 0 auto', fontSize: 12, flexWrap: 'wrap' } },
        h('button', { type: 'button', style: btn, onClick: function () { startPre(page) } }, '翻译本页'),
        h('button', { type: 'button', style: btn, title: '忽略已有缓存，重新翻译本页所有段落', onClick: function () { startPre(page, true) } }, '重译本页'),
        pre.running ? h('span', { style: { color: C.brand } }, '预翻译 ' + pre.done + '/' + pre.total) : null,
        pre.running ? h('button', { type: 'button', style: btn, onClick: cancelPre }, '取消') : null,
        pre.total > 0 && !pre.running ? h('span', { style: { color: C.sub } }, '已译 ' + pre.done + '/' + pre.total) : null,
        h('button', { type: 'button', style: btn, title: '显示/隐藏碎片与页眉', onClick: function () { setShowSmall(!showSmall) } }, showSmall ? '隐藏碎片' : '显示碎片' + (hiddenCount > 0 ? ' (' + hiddenCount + ')' : '')),
        h('div', { style: { flex: 1 } }),
        error ? h('span', { style: { color: C.err } }, error) : null,
        batch ? h('span', { style: { color: batch.running ? C.brand : C.ok } }, batch.label + ' ' + batch.done + '/' + batch.total) : null
      )

      const pdfToolRow = h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderBottom: '1px solid ' + C.border, flex: '0 0 auto', fontSize: 12, flexWrap: 'wrap' } },
        h('button', { type: 'button', style: btn, onClick: function () { startPre(page) } }, '翻译本页'),
        h('button', { type: 'button', style: btn, title: '忽略已有缓存，重新翻译本页所有段落', onClick: function () { startPre(page, true) } }, '重译本页'),
        pre.running ? h('span', { style: { color: C.brand } }, '预翻译 ' + pre.done + '/' + pre.total) : null,
        pre.running ? h('button', { type: 'button', style: btn, onClick: cancelPre }, '取消') : null,
        pre.total > 0 && !pre.running ? h('span', { style: { color: C.sub } }, '已译 ' + pre.done + '/' + pre.total) : null,
        h('button', { type: 'button', style: btn, title: '显示/隐藏碎片与页眉', onClick: function () { setShowSmall(!showSmall) } }, showSmall ? '隐藏碎片' : '显示碎片' + (hiddenCount > 0 ? ' (' + hiddenCount + ')' : '')),
        h('span', { style: { width: 1, height: 18, background: C.border, margin: '0 4px' } }),
        h('button', { type: 'button', style: btn, title: '缩小页面', onClick: function () { setZoom(function (z) { return Math.max(50, z - 25) }) } }, '−'),
        h('button', { type: 'button', style: Object.assign({}, btn, { minWidth: 56, textAlign: 'center' }), title: '点击恢复 100%（适应面板宽度）', onClick: function () { setZoom(100) } }, zoom + '%'),
        h('button', { type: 'button', style: btn, title: '放大页面（最高 400%）', onClick: function () { setZoom(function (z) { return Math.min(400, z + 25) }) } }, '+'),
        h('div', { style: { flex: 1 } }),
        error ? h('span', { style: { color: C.err } }, error) : null,
        batch ? h('span', { style: { color: batch.running ? C.brand : C.ok } }, batch.label + ' ' + batch.done + '/' + batch.total) : null
      )

      const rowGrid = narrow ? '1fr' : 'minmax(0, 1fr) minmax(0, 1fr)'
      const imageStrip = pageObj && pageObj.images.length > 0 ? h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', borderBottom: '1px solid ' + C.border, background: C.bg1, flexWrap: 'wrap', flex: '0 0 auto' } },
        h('span', { style: { fontSize: 12, color: C.sub } }, '本页图片：'),
        pageObj.images.map(function (im) {
          return h('button', {
            key: im.id, type: 'button', title: '点击打开图片 OCR / 行级翻译 / 导出中文图',
            onClick: function () { setView('page'); selectImage(im) },
            style: { padding: 0, border: '1px solid ' + C.border2, borderRadius: 6, overflow: 'hidden', background: '#fff', cursor: 'pointer', height: 54 },
          }, h('img', { src: fileUrl(doc.docId, im.file), alt: im.id, style: { height: '100%', display: 'block' } }))
        }),
        h('span', { style: { fontSize: 11.5, color: C.sub } }, '点击图片进入「原版页面」做 OCR 行级翻译或导出中文图')
      ) : null

      const colHeader = h('div', { style: { position: 'sticky', top: 0, zIndex: 5, display: 'grid', gridTemplateColumns: rowGrid, background: C.bg1, borderBottom: '1px solid ' + C.border, fontSize: 12, color: C.sub, fontWeight: 600 } },
        h('div', { style: { padding: '10px 16px', borderRight: narrow ? 'none' : '1px solid ' + C.border, borderBottom: narrow ? '1px solid ' + C.border : 'none' } }, '原文'),
        h('div', { style: { padding: '10px 16px' } }, '中文译文')
      )

      const bilingualRows = blocksVis.map(function (b, idx) {
        const r = results[kBlock(b.id)] || {}
        const active = sel && sel.kind === 'block' && sel.id === b.id
        const original = cleanDisplayText(b.text)
        let rightCell
        if (r.status === 'done') {
          rightCell = h('div', null,
            h('div', { style: { fontSize: 14, lineHeight: 1.85, whiteSpace: 'pre-wrap', color: C.text } }, r.text || ''),
            h('div', { style: { display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' } },
              h('button', { type: 'button', style: smallBtn, onClick: function (ev) { ev.stopPropagation(); copyText(r.text || '') } }, '复制'),
              h('button', { type: 'button', style: smallBtn, onClick: function (ev) { ev.stopPropagation(); translateBlock(b, true) } }, '重译'),
              h('button', { type: 'button', style: Object.assign({}, smallBtn, { borderColor: C.brand, color: C.brand }), title: '对照英文原文润色中文译文，使表达更通顺', onClick: function (ev) { ev.stopPropagation(); translateBlock(b, false, true) } }, '润色')
            )
          )
        } else if (r.status === 'loading') {
          rightCell = h('div', { style: { fontSize: 13, color: C.brand } }, '翻译中…')
        } else if (r.status === 'error') {
          rightCell = h('div', null,
            h('div', { style: { fontSize: 12.5, color: C.err, whiteSpace: 'pre-wrap' } }, (r.error || '翻译失败')),
            h('button', { type: 'button', style: Object.assign({}, smallBtn, { marginTop: 8 }), onClick: function (ev) { ev.stopPropagation(); translateBlock(b, true) } }, '重试')
          )
        } else {
          rightCell = h('div', { style: { fontSize: 13, color: C.sub } }, '尚未翻译', ' ',
            h('button', { type: 'button', style: Object.assign({}, smallBtn, { marginLeft: 4 }), onClick: function (ev) { ev.stopPropagation(); translateBlock(b, false) } }, '翻译')
          )
        }
        return h('div', {
          key: b.id, 'data-pt-block': b.id,
          onClick: function () { translateBlock(b, false) },
          style: {
            display: 'grid', gridTemplateColumns: rowGrid, cursor: 'pointer',
            borderBottom: '1px solid ' + C.border,
            background: active ? 'rgba(37,99,235,.06)' : 'transparent',
            outline: active ? '1px solid ' + C.brand : 'none', outlineOffset: -1,
          },
        },
          h('div', { style: { padding: '14px 16px', borderRight: narrow ? 'none' : '1px solid ' + C.border, borderBottom: narrow ? '1px solid ' + C.border : 'none', minWidth: 0 } },
            h('div', { style: { fontSize: 11, color: C.sub, marginBottom: 6, display: 'flex', gap: 8, alignItems: 'center' } },
              h('span', null, '第 ' + (idx + 1) + ' 段 · ' + b.id),
              b.kind && b.kind !== 'text' ? h('span', { style: { padding: '1px 6px', borderRadius: 6, background: C.bg2, color: C.sub } }, b.kind) : null
            ),
            h('div', { style: { fontSize: 13.5, lineHeight: 1.8, whiteSpace: 'pre-wrap', color: C.text } }, original)
          ),
          h('div', { style: { padding: '14px 16px', minWidth: 0 } }, rightCell)
        )
      })

      const glossaryModal = showGlossary ? h('div', {
        style: { position: 'absolute', inset: 0, zIndex: 20, background: 'rgba(15,23,42,.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 },
        onMouseDown: function (e) { if (e.target === e.currentTarget) setShowGlossary(false) },
      }, h('div', { style: { width: 'min(560px, 92%)', maxHeight: '86%', overflow: 'auto', background: C.bg, border: '1px solid ' + C.border, borderRadius: 12, padding: 18, boxShadow: '0 20px 60px rgba(0,0,0,.3)' } }, renderGlossaryEditor())) : null

      const bilingual = h('div', { style: { position: 'relative', flex: '1 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column' } },
        navRow, bilingualToolRow, imageStrip,
        h('div', { style: { flex: '1 1 auto', overflow: 'auto', background: C.bg1 } },
          colHeader,
          blocksVis.length ? bilingualRows : h('div', { style: { padding: 24, color: C.sub, fontSize: 13 } }, '本页没有可显示的段落；可点「显示碎片」查看全部文本块。')
        ),
        glossaryModal
      )

      const pdfGap = 16
      const pdfInnerW = Math.max(240, pdfViewW - 32)
      const pdfFitW = narrow ? pdfInnerW : Math.max(220, Math.floor((pdfInnerW - pdfGap) / 2))
      const pdfPageW = Math.max(200, Math.round(pdfFitW * zoom / 100))
      const pdfPageStyle = { position: 'relative', background: '#fff', boxShadow: '0 2px 14px rgba(0,0,0,.16)', width: '100%' }
      const pdfImgStyle = { display: 'block', width: '100%', height: 'auto', userSelect: 'none' }

      function renderImageHotspots(page) {
        if (!page) return null
        return (page.images || []).map(function (im) {
          return h('div', {
            key: 'pimg-' + im.id, title: '点击图片 → OCR 行级翻译 / 导出中文图',
            onClick: function (ev) { ev.stopPropagation(); setView('page'); selectImage(im) },
            style: Object.assign({ position: 'absolute', cursor: 'pointer', borderRadius: 4, zIndex: 1, background: 'transparent' }, pctBox(im.bbox, page.width, page.height)),
          })
        })
      }

      function renderLeftBlockBoxes(page) {
        if (!page) return null
        return blocksVis.map(function (b) {
          const active = sel && sel.kind === 'block' && sel.id === b.id
          const r = results[kBlock(b.id)]
          const done = r && r.status === 'done'
          const loading = r && r.status === 'loading'
          return h('div', {
            key: 'lb-' + b.id, title: cleanDisplayText(b.text).slice(0, 200),
            onClick: function (ev) { ev.stopPropagation(); translateBlock(b, false) },
            style: Object.assign({
              position: 'absolute', cursor: 'pointer', borderRadius: 2, zIndex: 2,
              outline: active ? '2px solid ' + C.brand : (loading ? '2px solid rgba(37,99,235,.55)' : '1px solid rgba(37,99,235,.25)'),
              background: active ? 'rgba(37,99,235,.20)' : (done ? 'rgba(16,185,129,.10)' : 'rgba(37,99,235,.035)'),
            }, pctBox(b.bbox, page.width, page.height)),
          })
        })
      }

      function renderRightBlockPatches(page) {
        if (!page) return null
        return blocksVis.map(function (b) {
          const r = results[kBlock(b.id)] || {}
          const active = sel && sel.kind === 'block' && sel.id === b.id
          const box = pctBox(b.bbox, page.width, page.height)
          const scale = (pageBoxW || 600) / (page.width || 1)
          const wPx = Math.max(10, (b.bbox[2] - b.bbox[0]) * scale)
          const hPx = Math.max(8, (b.bbox[3] - b.bbox[1]) * scale)
          if (r.status === 'done') {
            const fs = fitBlockFont(r.text || '', wPx - 6, hPx - 4)
            return h('div', {
              key: 'rb-' + b.id, title: r.text || '',
              onClick: function (ev) { ev.stopPropagation(); translateBlock(b, false) },
              style: Object.assign({
                position: 'absolute', zIndex: 2, cursor: 'pointer', overflow: 'hidden', boxSizing: 'border-box',
                background: '#fff', color: '#111827', padding: '1px 3px',
                fontSize: fs + 'px', lineHeight: 1.28,
                fontFamily: '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", "Source Han Sans SC", sans-serif',
                outline: active ? '2px solid ' + C.brand : 'none',
              }, box),
            }, r.text || '')
          }
          if (r.status === 'loading') {
            const fs = Math.max(7, Math.min(11, hPx * 0.55))
            return h('div', {
              key: 'rb-' + b.id,
              onClick: function (ev) { ev.stopPropagation(); translateBlock(b, false) },
              style: Object.assign({
                position: 'absolute', zIndex: 2, cursor: 'pointer', overflow: 'hidden', boxSizing: 'border-box',
                background: 'rgba(255,255,255,.9)', border: '1px dashed rgba(37,99,235,.55)', color: '#2563eb',
                display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: fs + 'px',
              }, box),
            }, '翻译中…')
          }
          if (r.status === 'error') {
            const fs = Math.max(7, Math.min(11, hPx * 0.55))
            return h('div', {
              key: 'rb-' + b.id, title: r.error || '翻译失败',
              onClick: function (ev) { ev.stopPropagation(); translateBlock(b, true) },
              style: Object.assign({
                position: 'absolute', zIndex: 2, cursor: 'pointer', overflow: 'hidden', boxSizing: 'border-box',
                background: '#fff', border: '1px dashed #dc2626', color: '#dc2626',
                display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: fs + 'px', textAlign: 'center',
              }, box),
            }, '翻译失败，点击重试')
          }
          return h('div', {
            key: 'rb-' + b.id, title: '点击翻译',
            onClick: function (ev) { ev.stopPropagation(); translateBlock(b, false) },
            style: Object.assign({
              position: 'absolute', zIndex: 2, cursor: 'pointer', borderRadius: 2,
              outline: active ? '2px solid ' + C.brand : '1px dashed rgba(37,99,235,.45)',
              background: 'transparent',
            }, box),
          })
        })
      }

      const pdfDetail = (function () {
        if (!sel || sel.kind !== 'block') return null
        const block = findBlockById(sel.id) || { id: sel.id, text: sel.text || '' }
        const r = results[kBlock(sel.id)] || {}
        const orig = cleanDisplayText(block.text || sel.text || '')
        let zh
        if (r.status === 'done') zh = h('div', { style: { fontSize: 13.5, lineHeight: 1.8, whiteSpace: 'pre-wrap', color: C.text } }, r.text || '')
        else if (r.status === 'loading') zh = h('div', { style: { fontSize: 13, color: C.brand } }, '翻译中…')
        else if (r.status === 'error') zh = h('div', { style: { fontSize: 12.5, color: C.err, whiteSpace: 'pre-wrap' } }, r.error || '翻译失败')
        else zh = h('div', { style: { fontSize: 13, color: C.sub } }, '尚未翻译')
        return h('div', { style: { flex: '0 0 auto', maxHeight: 200, overflow: 'auto', borderTop: '1px solid ' + C.border, background: C.bg1, padding: '10px 16px' } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' } },
            h('div', { style: { fontSize: 12, color: C.sub, flex: 1 } }, '选中段落 · ' + sel.id),
            r.status === 'done' ? h('button', { type: 'button', style: smallBtn, onClick: function () { copyText(r.text || '') } }, '复制译文') : null,
            h('button', { type: 'button', style: smallBtn, onClick: function () { translateBlock(block, true) } }, '重译'),
            h('button', { type: 'button', style: Object.assign({}, smallBtn, { borderColor: C.brand, color: C.brand }), onClick: function () { translateBlock(block, false, true) } }, '润色'),
            h('button', { type: 'button', style: smallBtn, onClick: function () { setSel(null) } }, '关闭')
          ),
          h('div', { style: { display: 'grid', gridTemplateColumns: narrow ? '1fr' : 'minmax(0,1fr) minmax(0,1fr)', gap: 16 } },
            h('div', { style: { minWidth: 0 } },
              h('div', { style: { fontSize: 11, color: C.sub, marginBottom: 4 } }, '原文'),
              h('div', { style: { fontSize: 13, lineHeight: 1.75, whiteSpace: 'pre-wrap', color: C.text } }, orig)
            ),
            h('div', { style: { minWidth: 0 } },
              h('div', { style: { fontSize: 11, color: C.sub, marginBottom: 4 } }, '中文译文'),
              zh
            )
          )
        )
      })()

      const pdfView = h('div', { style: { position: 'relative', flex: '1 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column' } },
        navRow, pdfToolRow,
        h('div', { ref: pdfScrollRef, style: { flex: '1 1 auto', overflow: 'auto', padding: '16px 16px 24px', background: C.bg2 } },
          h('div', { style: { display: 'grid', gridTemplateColumns: narrow ? 'minmax(0, ' + pdfPageW + 'px)' : 'repeat(2, ' + pdfPageW + 'px)', gap: 16, justifyContent: 'center', alignItems: 'start' } },
            h('div', { style: { minWidth: 0 } },
              h('div', { style: { fontSize: 12, color: C.sub, fontWeight: 600, marginBottom: 6, textAlign: 'center' } }, '原文'),
              h('div', { style: pdfPageStyle },
                pageObj ? h('img', { src: fileUrl(doc.docId, pageObj.file), alt: 'original page ' + (page + 1), draggable: false, style: pdfImgStyle }) : null,
                renderImageHotspots(pageObj),
                renderLeftBlockBoxes(pageObj)
              )
            ),
            h('div', { style: { minWidth: 0 } },
              h('div', { style: { fontSize: 12, color: C.sub, fontWeight: 600, marginBottom: 6, textAlign: 'center' } }, '译文'),
              h('div', { ref: rightPageRef, style: pdfPageStyle },
                pageObj ? h('img', { src: fileUrl(doc.docId, pageObj.file), alt: 'translated page ' + (page + 1), draggable: false, style: pdfImgStyle }) : null,
                renderImageHotspots(pageObj),
                renderRightBlockPatches(pageObj)
              )
            )
          )
        ),
        pdfDetail
      )

      const left = h('div', { style: { flex: '1 1 auto', minWidth: 0, display: 'flex', flexDirection: 'column', borderRight: narrow ? 'none' : '1px solid ' + C.border, borderBottom: narrow ? '1px solid ' + C.border : 'none' } },
        navRow, toolRow,
        h('div', { style: { flex: '1 1 auto', overflow: 'auto', padding: '16px 16px 24px', background: C.bg2 } }, viewer, thumbs)
      )

      let rightBody
      if (showGlossary) rightBody = renderGlossaryEditor()
      else if (!sel) {
        rightBody = h('div', { style: { color: C.sub, fontSize: 13, lineHeight: 1.8 } },
          '点击左侧页面中的段落或图片：',
          h('div', null, '· 段落 → 显示原文 + 中文译文（译完的框会变绿）'),
          h('div', null, '· 图片 → OCR 行框 → 点某一行看该行译文 → 可导出中文图'),
          h('div', { style: { marginTop: 12 } }, '本页 ' + blocksVis.length + ' 段 · ' + (pageObj ? pageObj.images.length : 0) + ' 图；全文 ' + totalImages + ' 张图。'),
          h('div', { style: { marginTop: 16, display: 'flex', gap: 8, flexWrap: 'wrap' } },
            h('button', { type: 'button', style: btn, onClick: exportPageImages }, '导出本页图 (' + (pageObj ? pageObj.images.length : 0) + ')'),
            h('button', { type: 'button', style: btn, onClick: exportAllImages }, '导出全文图 (' + totalImages + ')')
          )
        )
      } else if (sel.kind === 'block') rightBody = renderBlockDetail()
      else if (sel.kind === 'line') rightBody = renderLineDetail()
      else {
        const image = pageObj ? pageObj.images.filter(function (im) { return im.id === sel.id })[0] : null
        rightBody = image ? renderImageDetail(image) : h('div', { style: { color: C.sub, fontSize: 13 } }, '图片已不在当前页')
      }

      const right = h('div', {
        style: narrow
          ? { width: '100%', flex: '0 0 auto', maxHeight: '46%', display: 'flex', flexDirection: 'column', minHeight: 0, background: C.bg1 }
          : { width: 380, flex: '0 0 380px', display: 'flex', flexDirection: 'column', minHeight: 0, background: C.bg1 },
      },
        h('div', { style: { padding: '10px 14px', borderBottom: '1px solid ' + C.border, fontSize: 12, color: C.sub } }, '译文 / 导出'),
        h('div', { style: { flex: '1 1 auto', overflow: 'auto', padding: '14px 16px' } }, rightBody),
        h('div', { style: { padding: '8px 14px', borderTop: '1px solid ' + C.border, fontSize: 11, color: C.sub, lineHeight: 1.6 } }, '翻译由当前默认模型完成；段落详情可点「润色」对照原文进一步打磨；图片 OCR 为本地 RapidOCR。快捷键：↑↓ 切段，←→ 翻页，Esc 关闭。')
      )

      return h('div', {
        style: rootStyle,
        onMouseDown: function (e) { if (e.target === e.currentTarget) props.onClose() },
      }, h('div', {
        style: { width: (view === 'bilingual' || view === 'pdf') ? 'min(1680px, 98vw)' : 'min(1320px, 96vw)', height: (view === 'bilingual' || view === 'pdf') ? 'min(960px, 94vh)' : 'min(880px, 92vh)', display: 'flex', flexDirection: 'column', background: C.bg, color: C.text, borderRadius: 16, border: '1px solid ' + C.border, boxShadow: '0 24px 80px rgba(0,0,0,.35)', overflow: 'hidden', fontFamily: 'system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif' },
      }, header, view === 'pdf' ? pdfView : (view === 'bilingual' ? bilingual : h('div', { style: { flex: '1 1 auto', minHeight: 0, display: 'flex', flexDirection: narrow ? 'column' : 'row' } }, left, right))))
    }

    // ---------------------------------------------------------------- plugin
    return {
      inject: ['slots'],
      apply(ctx) {
        // Active conversation: ambient button under the composer.
        ctx.slots.inject('conversation.composer.dock', function () {
          return ctx.slots.register({ name: 'conversation.composer.dock', id: 'pdf-translate-trigger', order: 30 }, Trigger)
        })
        // Blank / new session (hero variant): the composer dock is not rendered there.
        ctx.slots.inject('conversation.hero.options', function () {
          return ctx.slots.register({ name: 'conversation.hero.options', id: 'pdf-translate-hero', order: 30 }, Trigger)
        })
        ctx.slots.inject('shell.overlay', function () {
          return ctx.slots.register({ name: 'shell.overlay', id: 'pdf-translate-overlay', order: 60 }, Overlay)
        })
      },
    }
  },
})
