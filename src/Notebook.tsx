import { useEffect, useRef, useState } from "react";
import { Camera, ChevronLeft, ChevronRight, Expand, Images, Minus, Play, Plus, Trash2, X } from "lucide-react";
import "./notebook.css";

type Page = { id: string; photo: Blob };
type Sheet = { day: string; pages: Page[] };
type Edit = { add: Page[] } | { remove: string[] };
const maxPages = 12;

function applyEdit(pages: Page[], edit?: Edit) {
  if (!edit) return pages;
  if ("remove" in edit) return pages.filter(p => !edit.remove.includes(p.id));
  return [...pages, ...edit.add];
}

// A single local record per family. Read, expire and edit within one transaction
// so adding from another tab cannot resurrect a removed page.
async function updateBook(family: string, day: string, edit?: Edit): Promise<Page[]> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("homework-notebook", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("pages");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise<Page[]>((resolve, reject) => {
      const transaction = db.transaction("pages", "readwrite");
      const store = transaction.objectStore("pages");
      const read = store.get(family);
      let pages: Page[] = [];
      read.onsuccess = () => {
        const old: Sheet | undefined = read.result;
        // A suspended tab displaying yesterday must not overwrite today's pages.
        if (old && old.day > day) return;
        const current = old?.day === day ? old.pages : [];
        pages = applyEdit(current, edit);
        if (pages.length > maxPages) {
          pages = current;
          return;
        }
        if (pages.length && edit) store.put({ day, pages }, family);
        else if (old && !pages.length) store.delete(family);
      };
      transaction.oncomplete = () => resolve(pages);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

async function readPhoto(file: File) {
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml") throw new Error();
  // Keep the original bytes and discard the filename. Check local decoding only;
  // no OCR, external URL, image conversion, or synced backup is involved.
  const photo = file.slice(0, file.size, file.type);
  const src = URL.createObjectURL(photo);
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    return { id: crypto.randomUUID(), photo };
  } finally {
    URL.revokeObjectURL(src);
  }
}

export function useNotebook(familyCode: string, today: string) {
  const scope = JSON.stringify([familyCode, today]);
  const [data, setData] = useState({ scope, pages: [] as Page[], index: 0, busy: true, localOnly: false, error: "" });
  const session = useRef(0);
  const stale = data.scope !== scope;
  const pages = stale ? [] : data.pages;
  const index = stale ? 0 : data.index;

  useEffect(() => {
    const token = ++session.current;
    const finish = (pages: Page[], localOnly: boolean) => {
      if (token === session.current) setData({ scope, pages, index: 0, busy: false, localOnly, error: "" });
    };
    updateBook(familyCode, today).then(pages => finish(pages, false), () => finish([], true));
    return () => { session.current++; };
  }, [familyCode, today, scope]);

  async function change(files?: File[], clear = false) {
    if (stale || data.busy || (files && !files.length)) return;
    if (files && pages.length + files.length > maxPages) {
      setData({ ...data, error: "一天最多放 " + maxPages + " 张，请少选几张。" });
      return;
    }
    if (!files && !window.confirm(clear ? "清空今天的作业本照片？" : "移除这张照片？")) return;
    const token = session.current;
    setData({ ...data, busy: true, error: "" });
    const add: Page[] = [];
    try {
      // Decode in sequence to keep memory use bounded on tablets.
      for (const file of files ?? []) {
        add.push(await readPhoto(file));
        if (token !== session.current) return;
      }
    } catch {
      if (token === session.current) setData({ ...data, error: "照片打不开，请改选 JPG 或 PNG 照片。" });
      return;
    }
    const edit = files ? { add } : { remove: clear ? pages.map(p => p.id) : [pages[index].id] };
    try {
      const next = data.localOnly ? applyEdit(pages, edit) : await updateBook(familyCode, today, edit);
      if (token !== session.current) return;
      const selected = files ? next.findIndex(p => p.id === add[0].id) : Math.min(index, next.length - 1);
      setData({ ...data, pages: next, index: Math.max(0, selected), busy: false,
        error: files && selected < 0 ? "作业本已变化，请确认页数再试。" : "" });
    } catch {
      if (token === session.current) setData({ ...data, error: "未能保存改动，请检查本机存储空间后重试。" });
    }
  }

  return {
    ready: pages.length > 0, busy: stale || data.busy, count: pages.length, index,
    current: pages[index], error: stale ? "" : data.error, localOnly: !stale && data.localOnly,
    select: (index: number) => {
      if (pages[index]) setData(previous => ({ ...previous, index }));
    },
    add: (files: File[]) => change(files),
    remove: (clear: boolean) => change(undefined, clear),
  };
}

export type NotebookBook = ReturnType<typeof useNotebook>;

function PageNav({ book }: { book: NotebookBook }) {
  return <div className="notebook-nav">
    <button type="button" aria-label="作业本上一张" disabled={!book.index} onClick={() => book.select(book.index - 1)}><ChevronLeft/></button>
    <span aria-live="polite">{book.index + 1} / {book.count}</span>
    <button type="button" aria-label="作业本下一张" disabled={book.index + 1 >= book.count} onClick={() => book.select(book.index + 1)}><ChevronRight/></button>
  </div>;
}

function PhotoDialog({ book, src, close }: { book: NotebookBook; src: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [fit, setFit] = useState(0);
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  useEffect(() => {
    // A just-disabled zoom/page button can leave focus on document.body.
    // Intercept Escape before the timer underneath handles the same key.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
    };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [close]);
  useEffect(() => {
    const area = scroller.current!;
    const image = area.querySelector("img")!;
    const measure = () => {
      if (!image.naturalHeight) return;
      setFit(Math.min(area.clientWidth, area.clientHeight * image.naturalWidth / image.naturalHeight));
    };
    area.scrollTo(0, 0);
    setZoom(1);
    image.addEventListener("load", measure);
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    return () => {
      image.removeEventListener("load", measure);
      observer.disconnect();
    };
  }, [src]);
  const scale = (next: number) => {
    const area = scroller.current!;
    const x = (area.scrollLeft + area.clientWidth / 2) / area.scrollWidth;
    const y = (area.scrollTop + area.clientHeight / 2) / area.scrollHeight;
    setZoom(next);
    requestAnimationFrame(() => area.scrollTo(
      area.scrollWidth * x - area.clientWidth / 2, area.scrollHeight * y - area.clientHeight / 2,
    ));
  };
  return <dialog ref={dialog} className="notebook-dialog" aria-label="作业本原图"
    onCancel={e => { e.preventDefault(); close(); }}>
    <div className="notebook-toolbar">
      {book.count > 1 ? <PageNav book={book}/> : <strong>作业本</strong>}
      <div className="notebook-scale">
        <button type="button" aria-label="缩小图片" disabled={zoom <= 1} onClick={() => scale(zoom - .5)}><Minus size={20}/></button>
        <button type="button" aria-label="适应窗口" onClick={() => scale(1)}>{zoom === 1 ? "适应" : zoom + "×"}</button>
        <button type="button" aria-label="放大图片" disabled={zoom >= 4} onClick={() => scale(zoom + .5)}><Plus size={20}/></button>
      </div>
      <button type="button" aria-label="关闭作业本原图" onClick={close}><X/></button>
    </div>
    <div ref={scroller} className="notebook-paper">
      <img src={src} alt={"作业本第 " + (book.index + 1) + " 张"} draggable={false}
        style={{ width: fit ? fit * zoom : "100%" }} />
    </div>
  </dialog>;
}

export function NotebookViewer({ book }: { book: NotebookBook }) {
  const [open, setOpen] = useState(false);
  const [image, setImage] = useState("");
  const page = book.current;
  useEffect(() => {
    if (!page) {
      setOpen(false);
      setImage("");
      return;
    }
    const src = URL.createObjectURL(page.photo);
    setImage(src);
    return () => URL.revokeObjectURL(src);
  }, [page]);
  if (!page || !image) return null;
  return <div className="notebook-view">
    <button type="button" className="notebook-preview" aria-label="放大作业本" onClick={() => setOpen(true)}>
      <img src={image} alt="" /><span><Expand size={17}/>看原图</span>
    </button>
    {book.count > 1 && <PageNav book={book}/>}
    {open && <PhotoDialog book={book} src={image} close={() => setOpen(false)}/>}
  </div>;
}

export function Notebook({ book, onStart, disabled }: { book: NotebookBook; onStart: () => void; disabled: boolean }) {
  const camera = useRef<HTMLInputElement>(null);
  const album = useRef<HTMLInputElement>(null);
  const busy = disabled || book.busy;
  const pick = (input: HTMLInputElement) => {
    const files = Array.from(input.files ?? []);
    input.value = "";
    void book.add(files);
  };
  return <section className="notebook" aria-label="作业本照片">
    <input hidden ref={camera} type="file" aria-label="拍摄作业本" accept="image/*" capture="environment"
      disabled={busy} onChange={e => pick(e.currentTarget)} />
    <input hidden ref={album} type="file" aria-label="选择作业本照片" accept="image/*" multiple
      disabled={busy} onChange={e => pick(e.currentTarget)} />
    <div className="notebook-main">
      <div className="notebook-content">
        {book.ready ? <NotebookViewer book={book}/> : <h3>拍下作业本，照着写就好</h3>}
        <div className="notebook-tools">
          {book.count < maxPages && <>
            <button type="button" className="secondary-button" disabled={busy} onClick={() => camera.current?.click()}>
              <Camera size={18}/>{book.ready ? "再拍一张" : "拍作业本"}
            </button>
            <button type="button" className="secondary-button" disabled={busy} onClick={() => album.current?.click()}>
              <Images size={18}/>从相册选
            </button>
          </>}
          {book.ready && <button type="button" disabled={busy} onClick={() => book.remove(false)}><Trash2 size={16}/>移除本张</button>}
          {book.count > 1 && <button type="button" disabled={busy} onClick={() => book.remove(true)}>清空</button>}
        </div>
      </div>
      {book.ready && <button type="button" className="primary-button" disabled={busy} onClick={onStart}>
        <Play size={19} fill="currentColor"/>开始总计时
      </button>}
    </div>
    {book.busy && <p role="status">正在整理照片…</p>}
    {book.error && <p role="alert">{book.error}</p>}
    <p>{book.localOnly ? "本机存储不可用，刷新后照片会消失。" : "照片只存本机，次日打开自动清除。"}不上传，不识别。</p>
  </section>;
}
