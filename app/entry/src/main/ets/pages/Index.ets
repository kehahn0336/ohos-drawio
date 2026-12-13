/*
 * Copyright (c) 2026 Huawei Device Co., Ltd.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { webview } from '@kit.ArkWeb';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { common } from '@kit.AbilityKit';
import { BusinessError, deviceInfo, print } from '@kit.BasicServicesKit';
import { window } from '@kit.ArkUI';
import { picker, fileIo as fs, fileShare } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';

const DOMAIN = 0x0000;
const TAG = 'DrawIO';
const SCHEME = 'drawio';
const HOST = 'local';
const RAWFILE_PREFIX = 'drawio/';

interface FileMsg {
  seq: number;
  method: string;
  params: FileMsgParams;
}

interface FileMsgParams {
  name?: string;
  uri?: string;
  content?: string;
  // PDF export (native createPdf): diagram-only HTML + pixel size + optional embedded XML.
  html?: string;
  width?: number;
  height?: number;
  xml?: string;
}

interface FileReplyData {
  name?: string;
  uri?: string;
  content?: string;
}

interface ModifiedMsg {
  evt?: string;
  value?: number;
}

const OPEN_FILTERS: Array<string> = [
  '.drawio', '.mxfile', '.xml', '.svg', '.pdf', '.png', '.jpg', '.jpeg', '.txt', '.json', '.vsdx', '.gliffy'
];

class NativeBridge {
  startMove(): void {
    const w: window.Window | undefined = AppStorage.get<window.Window>('windowClass');
    if (w !== undefined) {
      hilog.info(DOMAIN, TAG, 'startMove via bridge');
      w.startMoving().catch((err: BusinessError) => {
        hilog.warn(DOMAIN, TAG, 'startMoving failed: %{public}s', JSON.stringify(err));
      });
    }
  }
}

const MIME_MAP: Map<string, string> = new Map([
  ['html', 'text/html'],
  ['htm', 'text/html'],
  ['js', 'application/javascript'],
  ['mjs', 'application/javascript'],
  ['css', 'text/css'],
  ['json', 'application/json'],
  ['xml', 'application/xml'],
  ['svg', 'image/svg+xml'],
  ['png', 'image/png'],
  ['gif', 'image/gif'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['ico', 'image/x-icon'],
  ['txt', 'text/plain'],
  ['woff', 'font/woff'],
  ['woff2', 'font/woff2'],
  ['ttf', 'font/ttf'],
  ['otf', 'font/otf'],
  ['map', 'application/json'],
  ['pdf', 'application/pdf'],
  ['properties', 'text/plain'],
  ['md', 'text/markdown'],
  ['mp3', 'audio/mpeg'],
  ['mp4', 'video/mp4'],
  ['wasm', 'application/wasm'],
  ['webp', 'image/webp'],
  ['csv', 'text/csv'],
]);

function getMimeType(path: string): string {
  const idx: number = path.lastIndexOf('.');
  if (idx < 0) {
    return 'application/octet-stream';
  }
  const ext: string = path.substring(idx + 1).toLowerCase();
  const mime: string | undefined = MIME_MAP.get(ext);
  return mime !== undefined ? mime : 'application/octet-stream';
}

@Entry
@Component
struct Index {
  controller: webview.WebviewController = new webview.WebviewController();
  schemeHandler: webview.WebSchemeHandler = new webview.WebSchemeHandler();
  private bridge: NativeBridge = new NativeBridge();
  @State isModified: boolean = false;
  // System floating 3-key rect (vp), written by EntryAbility; draw.io top bar avoids it on the right
  @StorageLink('titleBtnWidth') @Watch('onTitleBtnWidthChange') titleBtnWidth: number = 0;
  // Uri of a file opened from the file manager ("open with"); EntryAbility sets
  // it + bumps externalOpenSeq, and we load it into draw.io once the page &
  // message port are ready (both on cold launch and warm onNewWant).
  @StorageLink('externalOpenUri') @Watch('onExternalOpenUri') externalOpenUri: string = '';
  @StorageLink('externalOpenSeq') @Watch('onExternalOpenUri') externalOpenSeq: number = 0;
  // Fold status of foldable devices (see EntryAbility); on fold/unfold the
  // window resizes and the menu bar (hence the drag-bar height) must be
  // re-measured.
  @StorageLink('foldStatus') @Watch('onFoldStatusChange') foldStatus: number = 0;
  @StorageLink('deviceForm') deviceForm: string = 'phone';
  // Drag layer height in vp, matched to draw.io's menu bar height so the
  // window-drag area does not cover the toolbar below the menu bar.
  @State dragBarHeight: number = 16;
  private menuBarHeightVp: number = 30;
  private initialWebUrl: string = '';
  // Top-layer Web used ONLY to render a diagram-only page for PDF export
  // (native createPdf). It stays hidden (not painting) normally and is shown
  // for the brief moment of an export, because ArkWeb's createPdf only captures
  // a webview that is actually being painted (a hidden/occluded one comes out
  // blank). pdfPanelVisible drives its visibility.
  @State pdfPanelVisible: boolean = false;
  private pdfController: webview.WebviewController = new webview.WebviewController();
  private pdfSchemeHandler: webview.WebSchemeHandler = new webview.WebSchemeHandler();
  private pendingPdfHtml: string = '';
  private pdfLoadResolve: (() => void) | null = null;
  private pdfLoadPromise: Promise<void> = Promise.resolve();
  private pdfExportSeq: number = 0;

  // Tracks the ArkWeb page-scale factor so a trackpad pinch (reported by
  // onScaleChange as a page zoom, not a ctrl+wheel) can be forwarded to the
  // draw.io canvas zoom while the page itself is reset to 100%.
  private lastPageScale: number = 1;

  aboutToAppear(): void {
    const hasExternal: boolean = this.externalOpenUri !== '' && this.externalOpenUri !== undefined;
    this.initialWebUrl = `${SCHEME}://${HOST}/index.html?lang=zh&form=${this.deviceForm}${hasExternal ? '&extopen=1' : ''}`;
    this.setupSchemeHandler();
    this.setupPdfSchemeHandler();
    this.setupWindowCloseGuard();
  }

  aboutToDisappear(): void {
    this.openFiles.forEach((file: fs.File, uri: string) => {
      try {
        fs.closeSync(file);
      } catch (e) {
        hilog.warn(DOMAIN, TAG, 'close fd on disappear failed for %{public}s: %{public}s',
          uri, JSON.stringify(e));
      }
    });
    this.openFiles.clear();
  }

  private setupWindowCloseGuard(): void {
    const w: window.Window | undefined = AppStorage.get<window.Window>('windowClass');
    if (w === undefined) {
      return;
    }
    try {
      w.on('windowWillClose', async (): Promise<boolean> => {
        if (!this.isModified) {
          return false; // allow close, nothing unsaved
        }
        const prompt = this.getUIContext().getPromptAction();
        const result = await prompt.showDialog({
          title: '未保存的更改',
          message: '当前绘图有未保存的更改，确定要退出吗？',
          buttons: [
            { text: '退出', color: '#E84026' },
            { text: '取消', color: '#1677FF' }
          ]
        });
        if (result.index === 0) {
          // User abandons the unsaved changes: drop the draft so the
          // restore prompt does not show up on next launch.
          try {
            await this.controller.runJavaScript(
              "var f = window.__ui && window.__ui.getCurrentFile && window.__ui.getCurrentFile();" +
              "if (f) { f.removeDraft(); } true");
          } catch (e) {
            hilog.warn(DOMAIN, TAG, 'removeDraft failed: %{public}s', JSON.stringify(e));
          }
          return false; // allow close
        }
        return true; // keep window open
      });
      hilog.info(DOMAIN, TAG, 'window close guard installed');
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'setupWindowCloseGuard failed: %{public}s', JSON.stringify(err));
    }
  }

  private setupSchemeHandler(): void {
    this.schemeHandler.onRequestStart((request: webview.WebSchemeHandlerRequest,
      handler: webview.WebResourceHandler): boolean => {
      const url: string = request.getRequestUrl();
      // Parse drawio://local/<path> with tolerance for extra slashes
      // (draw.io sometimes builds drawio:////local/img/... URLs)
      let rel: string = '';
      const slashIdx: number = url.indexOf('://');
      if (slashIdx >= 0) {
        const rest: string = url.substring(slashIdx + 3).replace(/^\/+/, '');
        const hostEnd: number = rest.indexOf('/');
        if (hostEnd >= 0) {
          rel = rest.substring(hostEnd + 1);
        }
      }
      const path: string = RAWFILE_PREFIX + decodeURIComponent(rel.split(/[?#]/)[0]);
      const ctx = getContext(this) as common.UIAbilityContext;
      ctx.resourceManager.getRawFileContent(path).then((data: Uint8Array) => {
        const response: webview.WebSchemeHandlerResponse = new webview.WebSchemeHandlerResponse();
        response.setStatus(200);
        response.setStatusText('OK');
        response.setMimeType(getMimeType(path));
        response.setEncoding('utf-8');
        handler.didReceiveResponse(response);
        const buf: ArrayBuffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
        handler.didReceiveResponseBody(buf);
        handler.didFinish();
      }).catch((err: BusinessError) => {
        hilog.error(DOMAIN, TAG, 'rawfile not found: %{public}s, err: %{public}s', path, JSON.stringify(err));
        const response: webview.WebSchemeHandlerResponse = new webview.WebSchemeHandlerResponse();
        response.setStatus(404);
        response.setStatusText('Not Found');
        handler.didReceiveResponse(response);
        handler.didFinish();
      });
      return true;
    });
  }

  private setupPdfSchemeHandler(): void {
    this.pdfSchemeHandler.onRequestStart((request: webview.WebSchemeHandlerRequest,
      handler: webview.WebResourceHandler): boolean => {
      const url: string = request.getRequestUrl();
      let rel: string = '';
      const slashIdx: number = url.indexOf('://');
      if (slashIdx >= 0) {
        const rest: string = url.substring(slashIdx + 3).replace(/^\/+/, '');
        const hostEnd: number = rest.indexOf('/');
        if (hostEnd >= 0) {
          rel = rest.substring(hostEnd + 1);
        }
      }
      const cleanRel: string = decodeURIComponent(rel.split(/[?#]/)[0]);
      if (cleanRel === '__ohos_pdf_export.html') {
        const encoder: util.TextEncoder = util.TextEncoder.create('utf-8');
        const encoded: Uint8Array = encoder.encodeInto(this.pendingPdfHtml);
        const response: webview.WebSchemeHandlerResponse = new webview.WebSchemeHandlerResponse();
        response.setStatus(200);
        response.setStatusText('OK');
        response.setMimeType('text/html');
        response.setEncoding('utf-8');
        handler.didReceiveResponse(response);
        handler.didReceiveResponseBody(this.toArrayBuffer(encoded));
        handler.didFinish();
        return true;
      }
      const path: string = RAWFILE_PREFIX + cleanRel;
      const ctx = getContext(this) as common.UIAbilityContext;
      ctx.resourceManager.getRawFileContent(path).then((data: Uint8Array) => {
        const response: webview.WebSchemeHandlerResponse = new webview.WebSchemeHandlerResponse();
        response.setStatus(200);
        response.setStatusText('OK');
        response.setMimeType(getMimeType(path));
        response.setEncoding('utf-8');
        handler.didReceiveResponse(response);
        const buf: ArrayBuffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
        handler.didReceiveResponseBody(buf);
        handler.didFinish();
      }).catch((err: BusinessError) => {
        hilog.error(DOMAIN, TAG, 'pdf rawfile not found: %{public}s, err: %{public}s', path, JSON.stringify(err));
        const response: webview.WebSchemeHandlerResponse = new webview.WebSchemeHandlerResponse();
        response.setStatus(404);
        response.setStatusText('Not Found');
        handler.didReceiveResponse(response);
        handler.didFinish();
      });
      return true;
    });
  }

  private filePort: webview.WebMessagePort | undefined = undefined;
  private openFiles: Map<string, fs.File> = new Map();
  private base64Helper: util.Base64Helper = new util.Base64Helper();

  private setupFilePort(): void {
    if (this.filePort !== undefined) {
      // Already established: onControllerAttached schedules retries (3s/8s)
      // and onPageEnd also calls this, so guard against creating a second
      // port pair (leaks the old ports and re-binds the JS side).
      return;
    }
    try {
      const ports: Array<webview.WebMessagePort> = this.controller.createWebMessagePorts();
      this.filePort = ports[0];
      ports[0].onMessageEvent((result: webview.WebMessage) => {
        hilog.info(DOMAIN, TAG, 'port msg: %{public}s', typeof result === 'string' ? result.substring(0, 120) : 'non-string');
        if (typeof result === 'string') {
          if (result.startsWith('{')) {
            try {
              const parsed: object = JSON.parse(result) as object;
              const evt = parsed as ModifiedMsg;
              if (evt.evt === 'modified' && evt.value !== undefined) {
                hilog.info(DOMAIN, TAG, 'modified evt: %{public}d', evt.value);
                this.isModified = evt.value === 1;
                return;
              }
            } catch (e) {
              // fall through to file handler
            }
          }
          this.handleFileMessage(result);
        }
      });
      this.controller.postMessage('__ohos_port', [ports[1]], `${SCHEME}://${HOST}/`);
      hilog.info(DOMAIN, TAG, 'file port established');
      // Consume any cold-launch "open with" URI now that the port exists.
      this.onExternalOpenUri();
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'setupFilePort failed: %{public}s', JSON.stringify(err));
    }
  }

  private reply(seq: number, ok: boolean, data: FileReplyData | undefined, error: string): void {
    const port: webview.WebMessagePort | undefined = this.filePort;
    if (port !== undefined) {
      const body: string = JSON.stringify({
        seq: seq,
        ok: ok,
        data: data,
        error: error
      });
      port.postMessageEvent(body);
    }
  }

  private encodeBase64(bytes: Uint8Array): string {
    if (bytes.length === 0) {
      return '';
    }
    return this.base64Helper.encodeToStringSync(bytes);
  }

  private async readUri(uri: string): Promise<Uint8Array> {
    const file = fs.openSync(uri, fs.OpenMode.READ_ONLY);
    hilog.info(DOMAIN, TAG, 'readUri: opened fd=%{public}d', file.fd);
    try {
      const stat = fs.statSync(file.fd);
      hilog.info(DOMAIN, TAG, 'readUri: size=%{public}d', stat.size);
      const buf: ArrayBuffer = new ArrayBuffer(stat.size);
      if (stat.size > 0) {
        const n: number = fs.readSync(file.fd, buf);
        hilog.info(DOMAIN, TAG, 'readUri: read %{public}d bytes', n);
      }
      return new Uint8Array(buf);
    } finally {
      fs.closeSync(file);
    }
  }

  private toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  }

  private async loadHtmlIntoPdfWeb(html: string): Promise<void> {
    this.pendingPdfHtml = html;
    this.pdfPanelVisible = true;
    await new Promise<void>((resolve) => setTimeout(resolve, 80));

    const token: number = ++this.pdfExportSeq;
    this.pdfLoadPromise = new Promise<void>((resolve) => {
      this.pdfLoadResolve = resolve;
      setTimeout(resolve, 5000);
    });
    this.pdfController.loadUrl(`${SCHEME}://${HOST}/__ohos_pdf_export.html?t=${token}`);
    await this.pdfLoadPromise;

    // Wait for fonts and two animation frames so Blink has finished layout & paint.
    try {
      await this.pdfController.runJavaScript(
        '(function(){return new Promise(function(res){' +
        'var done=function(){requestAnimationFrame(function(){requestAnimationFrame(function(){res("ok");});});};' +
        'if(document.fonts&&document.fonts.ready){document.fonts.ready.then(done,done);}else{done();}' +
        '});})()'
      );
    } catch (e) {
      await new Promise<void>((resolve) => setTimeout(resolve, 200));
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 80));
  }

  // Embeds draw.io XML into a PDF 1.4 byte buffer using a spec-compliant PDF
  // Incremental Update: appends a new /Info dictionary containing
  // /Subject (%3Cmxfile...%3C%2Fmxfile%3E) plus a tiny xref/trailer pointing
  // /Prev to the original startxref. Leaves all original byte offsets intact,
  // stays readable by every PDF viewer, and matches Editor.extractGraphModelFromPdf.
  private embedDiagramXmlInPdf(pdfBytes: Uint8Array, xml: string): Uint8Array {
    if (xml === '' || pdfBytes.length < 64) {
      return pdfBytes;
    }
    try {
      const tailLen: number = Math.min(pdfBytes.length, 4096);
      const tailSlice: Uint8Array = pdfBytes.subarray(pdfBytes.length - tailLen);
      let tailStr: string = '';
      for (let i = 0; i < tailSlice.length; i++) {
        tailStr += String.fromCharCode(tailSlice[i]);
      }

      const startXrefMatch: RegExpExecArray | null = /startxref\s+(\d+)/.exec(tailStr);
      const sizeMatch: RegExpExecArray | null = /\/Size\s+(\d+)/.exec(tailStr);
      const rootMatch: RegExpExecArray | null = /\/Root\s+(\d+\s+\d+\s+R)/.exec(tailStr);
      if (startXrefMatch === null || sizeMatch === null || rootMatch === null) {
        hilog.warn(DOMAIN, TAG, 'embedDiagramXmlInPdf: could not locate PDF 1.4 trailer fields');
        return pdfBytes;
      }

      const prevStartXref: string = startXrefMatch[1];
      const origSize: number = parseInt(sizeMatch[1], 10);
      const origRoot: string = rootMatch[1];
      if (isNaN(origSize) || origSize <= 0) {
        return pdfBytes;
      }

      // encodeURIComponent leaves '(' and ')' unescaped; encode them too so the
      // PDF literal string syntax /Subject (...) stays strictly valid.
      const encodedXml: string = encodeURIComponent(xml)
        .replace(/\(/g, '%28')
        .replace(/\)/g, '%29');

      const newObjNum: number = origSize;
      const objOffset: number = pdfBytes.length + 1; // after leading '\n'
      const objBody: string =
        `${newObjNum} 0 obj\n` +
        `<</Creator (Graphcraft)\n` +
        `/Subject (${encodedXml})>>\n` +
        `endobj\n`;
      const xrefOffset: number = objOffset + objBody.length;
      const paddedOffset: string = objOffset.toString().padStart(10, '0');
      const appendStr: string =
        `\n${objBody}` +
        `xref\n` +
        `${newObjNum} 1\n` +
        `${paddedOffset} 00000 n \n` +
        `trailer\n` +
        `<</Size ${origSize + 1}\n` +
        `/Root ${origRoot}\n` +
        `/Info ${newObjNum} 0 R\n` +
        `/Prev ${prevStartXref}>>\n` +
        `startxref\n` +
        `${xrefOffset}\n` +
        `%%EOF\n`;

      const appendBytes: Uint8Array = new Uint8Array(appendStr.length);
      for (let i = 0; i < appendStr.length; i++) {
        appendBytes[i] = appendStr.charCodeAt(i) & 0xff;
      }

      const merged: Uint8Array = new Uint8Array(pdfBytes.length + appendBytes.length);
      merged.set(pdfBytes, 0);
      merged.set(appendBytes, pdfBytes.length);
      hilog.info(DOMAIN, TAG, 'embedDiagramXmlInPdf: embedded %{public}d chars XML (+%{public}d bytes)',
        xml.length, appendBytes.length);
      return merged;
    } catch (e) {
      hilog.warn(DOMAIN, TAG, 'embedDiagramXmlInPdf failed: %{public}s', JSON.stringify(e));
      return pdfBytes;
    }
  }

  private async handleFileMessage(raw: string): Promise<void> {
    let msg: FileMsg | null = null;
    try {
      const parsed: object = JSON.parse(raw) as object;
      msg = parsed as FileMsg;
    } catch (err) {
      return;
    }
    if (msg === null) {
      return;
    }
    const seq: number = msg.seq;
    const ctx = getContext(this) as common.UIAbilityContext;
    hilog.info(DOMAIN, TAG, 'file msg: %{public}s', msg.method);
    try {
      if (msg.method === 'open') {
        const pickerInst = new picker.DocumentViewPicker(ctx);
        const uris: Array<string> = await pickerInst.select({
          fileSuffixFilters: OPEN_FILTERS,
          maxSelectNumber: 1
        });
        if (uris.length === 0) {
          this.reply(seq, false, undefined, 'canceled');
          return;
        }
        const uri: string = uris[0];
        hilog.info(DOMAIN, TAG, 'picked uri: %{public}s', uri);
        try {
          // Picker grants only temporary access; persist it so "Open Recent"
          // and later reads keep working. Requires FILE_ACCESS_PERSIST.
          await fileShare.persistPermission([{ uri: uri, operationMode: 3 }]);
          hilog.info(DOMAIN, TAG, 'persisted open uri');
        } catch (e) {
          hilog.warn(DOMAIN, TAG, 'persistPermission failed: %{public}s', JSON.stringify(e));
        }
        let name: string = uri.substring(uri.lastIndexOf('/') + 1);
        try {
          name = decodeURIComponent(name);
        } catch (e) {
          // keep raw name
        }
        // Only return metadata here; ohos-files.js reads content lazily via
        // the 'read' method inside handle.getFile(), avoiding reading and
        // base64-encoding the entire file twice.
        this.reply(seq, true, { name: name, uri: uri } as FileReplyData, '');
      } else if (msg.method === 'save') {
        const pickerInst = new picker.DocumentViewPicker(ctx);
        const name: string = (msg.params.name !== undefined && msg.params.name.length > 0) ?
          msg.params.name : 'drawing.drawio';
        const uris: Array<string> = await pickerInst.save({ newFileNames: [name] });
        if (uris.length === 0) {
          this.reply(seq, false, undefined, 'canceled');
          return;
        }
        const uri: string = uris[0];
        hilog.info(DOMAIN, TAG, 'saved uri: %{public}s', uri);
        try {
          await fileShare.persistPermission([{ uri: uri, operationMode: 3 }]);
          hilog.info(DOMAIN, TAG, 'persisted save uri');
        } catch (e) {
          hilog.warn(DOMAIN, TAG, 'persistPermission failed: %{public}s', JSON.stringify(e));
        }
        let savedName: string = uri.substring(uri.lastIndexOf('/') + 1);
        try {
          savedName = decodeURIComponent(savedName);
        } catch (e) {
          // keep raw name
        }
        this.reply(seq, true, { name: savedName, uri: uri } as FileReplyData, '');
      } else if (msg.method === 'read') {
        const uri: string = msg.params.uri ?? '';
        try {
          // The picker grant is temporary and does not survive an app restart;
          // activate the grant persisted at open/save time before reading.
          await fileShare.activatePermission([{ uri: uri, operationMode: 3 }]);
        } catch (e) {
          hilog.warn(DOMAIN, TAG, 'activatePermission failed: %{public}s', JSON.stringify(e));
        }
        const bytes: Uint8Array = await this.readUri(uri);
        this.reply(seq, true, { content: this.encodeBase64(bytes) } as FileReplyData, '');
      } else if (msg.method === 'write' || msg.method === 'append') {
        const uri: string = msg.params.uri ?? '';
        const content: string = msg.params.content ?? '';
        const bytes: Uint8Array = this.base64Helper.decodeSync(content);
        hilog.info(DOMAIN, TAG, 'write: %{public}s bytes=%{public}d', msg.method, bytes.length);
        const existing: fs.File | undefined = this.openFiles.get(uri);
        if (existing !== undefined) {
          fs.writeSync(existing.fd, this.toArrayBuffer(bytes));
          hilog.info(DOMAIN, TAG, 'write: appended to fd=%{public}d', existing.fd);
        } else {
          let file: fs.File;
          try {
            file = fs.openSync(uri,
              fs.OpenMode.READ_WRITE | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
          } catch (firstErr) {
            // Re-activate persisted write grant (e.g. after app restart from
            // Open Recent) and retry once before reporting permission failure.
            try {
              await fileShare.activatePermission([{ uri: uri, operationMode: 3 }]);
              file = fs.openSync(uri,
                fs.OpenMode.READ_WRITE | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
            } catch (secondErr) {
              hilog.warn(DOMAIN, TAG, 'write open failed (read-only or ungranted): %{public}s',
                JSON.stringify(secondErr));
              this.reply(seq, false, undefined, 'EACCES');
              return;
            }
          }
          hilog.info(DOMAIN, TAG, 'write: opened fd=%{public}d', file.fd);
          const n: number = fs.writeSync(file.fd, this.toArrayBuffer(bytes));
          hilog.info(DOMAIN, TAG, 'write: wrote %{public}d bytes', n);
          this.openFiles.set(uri, file);
        }
        this.reply(seq, true, undefined, '');
      } else if (msg.method === 'close') {
        const uri: string = msg.params.uri ?? '';
        const file: fs.File | undefined = this.openFiles.get(uri);
        if (file !== undefined) {
          fs.closeSync(file);
          this.openFiles.delete(uri);
        }
        this.reply(seq, true, undefined, '');
      } else if (msg.method === 'exportPdf') {
        // Vector PDF via ArkWeb print-to-PDF on a diagram-only page: serve the
        // generated HTML through pdfSchemeHandler (avoids loadData's '#'
        // fragment truncation and data-URL size limits, and keeps drawio://local/
        // as the base origin for relative assets), convert px -> inches for
        // PdfConfiguration, and ALWAYS hide the render Web before opening the
        // save picker so canceling or errors never leave a white screen overlay.
        try {
          const html: string = msg.params.html ?? '';
          const reqW: number = (msg.params.width !== undefined && msg.params.width > 0) ? msg.params.width : 1200;
          const reqH: number = (msg.params.height !== undefined && msg.params.height > 0) ? msg.params.height : 900;
          if (html === '') {
            this.reply(seq, false, undefined, 'no pdf html');
            return;
          }

          let bytes: Uint8Array;
          try {
            await this.loadHtmlIntoPdfWeb(html);

            // ArkWeb PdfConfiguration expects width/height in INCHES (96 DPI).
            // Add a 2px safety margin to prevent sub-pixel rounding from
            // spilling onto an extra blank page; clamp to PDF spec 200 in max.
            const DPI = 96;
            const widthIn: number = Math.max(1, Math.min(200, (Math.ceil(reqW) + 2) / DPI));
            const heightIn: number = Math.max(1, Math.min(200, (Math.ceil(reqH) + 2) / DPI));
            hilog.info(DOMAIN, TAG, 'exportPdf: req=%{public}sx%{public}s px -> %{public}sx%{public}s in, htmlLen=%{public}d',
              reqW.toFixed(0), reqH.toFixed(0), widthIn.toFixed(2), heightIn.toFixed(2), html.length);

            const cfg: webview.PdfConfiguration = {
              width: widthIn,
              height: heightIn,
              marginTop: 0,
              marginBottom: 0,
              marginRight: 0,
              marginLeft: 0,
              shouldPrintBackground: true
            };
            const pdfData: webview.PdfData = await new Promise<webview.PdfData>((resolve, reject) => {
              this.pdfController.createPdf(cfg, (err: BusinessError, data: webview.PdfData) => {
                if (err) {
                  reject(err);
                } else {
                  resolve(data);
                }
              });
            });
            bytes = pdfData.pdfArrayBuffer();
            hilog.info(DOMAIN, TAG, 'exportPdf: generated %{public}d bytes', bytes.byteLength);
            const embedXml: string = msg.params.xml ?? '';
            if (embedXml.length > 0) {
              bytes = this.embedDiagramXmlInPdf(bytes, embedXml);
            }
          } finally {
            this.pdfPanelVisible = false;
            this.pendingPdfHtml = '';
            this.pdfLoadResolve = null;
          }

          const baseName: string = (msg.params.name !== undefined && msg.params.name.length > 0) ?
            msg.params.name : 'drawing.pdf';
          const pickerInst = new picker.DocumentViewPicker(ctx);
          const uris: Array<string> = await pickerInst.save({ newFileNames: [baseName] });
          if (uris.length === 0) {
            this.reply(seq, false, undefined, 'canceled');
            return;
          }
          const uri: string = uris[0];
          const file = fs.openSync(uri, fs.OpenMode.READ_WRITE | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
          try {
            fs.writeSync(file.fd, this.toArrayBuffer(bytes));
          } finally {
            fs.closeSync(file);
          }
          hilog.info(DOMAIN, TAG, 'exportPdf: saved to %{public}s bytes=%{public}d', uri, bytes.byteLength);
          this.reply(seq, true, undefined, '');
        } catch (e) {
          this.pdfPanelVisible = false;
          this.pendingPdfHtml = '';
          this.pdfLoadResolve = null;
          hilog.error(DOMAIN, TAG, 'exportPdf failed: %{public}s', JSON.stringify(e));
          this.reply(seq, false, undefined, JSON.stringify(e));
        }
      } else if (msg.method === 'printPdf') {
        // System print preview via HarmonyOS PrintKit + ArkWeb
        // createWebPrintDocumentAdapter on our diagram-only pdfController.
        try {
          const html: string = msg.params.html ?? '';
          const reqW: number = (msg.params.width !== undefined && msg.params.width > 0) ? msg.params.width : 1200;
          const reqH: number = (msg.params.height !== undefined && msg.params.height > 0) ? msg.params.height : 900;
          if (html === '') {
            this.reply(seq, false, undefined, 'no print html');
            return;
          }
          await this.loadHtmlIntoPdfWeb(html);

          let jobName: string = (msg.params.name !== undefined && msg.params.name.length > 0) ?
            msg.params.name : 'drawing.pdf';
          if (!jobName.toLowerCase().endsWith('.pdf')) {
            jobName = jobName + '.pdf';
          }
          const webPrintAdapter: print.PrintDocumentAdapter =
            this.pdfController.createWebPrintDocumentAdapter(jobName);
          const printAttrs: print.PrintAttributes = {
            copyNumber: 1,
            pageSize: print.PrintPageType.PAGE_ISO_A4,
            directionMode: reqW > reqH ?
              print.PrintDirectionMode.DIRECTION_MODE_LANDSCAPE :
              print.PrintDirectionMode.DIRECTION_MODE_PORTRAIT,
            colorMode: print.PrintColorMode.COLOR_MODE_COLOR,
            duplexMode: print.PrintDuplexMode.DUPLEX_MODE_NONE
          };
          hilog.info(DOMAIN, TAG, 'printPdf: launching system print job=%{public}s landscape=%{public}s',
            jobName, reqW > reqH ? 'true' : 'false');
          const printTask: print.PrintTask = await print.print(jobName, webPrintAdapter, printAttrs, ctx);
          const cleanupPrint = (): void => {
            this.pdfPanelVisible = false;
            this.pendingPdfHtml = '';
          };
          try {
            printTask.on('succeed', cleanupPrint);
            printTask.on('block', cleanupPrint);
          } catch (cbErr) {
            hilog.warn(DOMAIN, TAG, 'printTask listener failed: %{public}s', JSON.stringify(cbErr));
          }
          this.reply(seq, true, undefined, '');
        } catch (e) {
          this.pdfPanelVisible = false;
          this.pendingPdfHtml = '';
          this.pdfLoadResolve = null;
          hilog.error(DOMAIN, TAG, 'printPdf failed: %{public}s', JSON.stringify(e));
          this.reply(seq, false, undefined, JSON.stringify(e));
        }
      } else {
        this.reply(seq, false, undefined, 'unknown method: ' + msg.method);
      }
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'file op %{public}s FAILED code=%{public}s msg=%{public}s stack=%{public}s',
        msg.method,
        JSON.stringify((err as BusinessError).code),
        JSON.stringify((err as BusinessError).message),
        JSON.stringify((err as Error).stack));
      this.reply(seq, false, undefined, JSON.stringify(err));
    }
  }

  private onTitleBtnWidthChange(): void {
    // The three window keys have a fixed width, so the clearance is now a fixed
    // CSS value (--ohos-title-pad: 140px in grapheditor.css). No runtime
    // measurement or re-injection is needed — the stylesheet rule below lives in
    // grapheditor.css and persists through draw.io's DOM rebuilds.
  }

  // Phones/foldables have no PC-style window keys, so the fixed 140px
  // reservation in grapheditor.css (--ohos-title-pad) would leave a dead gap on
  // the right of the menubar. Override it to 0px on those devices. 2in1/tablet
  // are left untouched (CSS default 140px applies). The inline style on :root
  // survives draw.io's theme-switch DOM rebuilds.
  private applyDeviceTitlePad(): void {
    const t: string = deviceInfo.deviceType;
    if (t === '2in1' || t === 'tablet') {
      return;
    }
    this.controller.runJavaScript(
      "document.documentElement.style.setProperty('--ohos-title-pad', '0px'); true",
      (err: Error) => {
        if (err) {
          hilog.warn(DOMAIN, TAG, 'applyDeviceTitlePad failed: %{public}s', JSON.stringify(err));
        }
      });
  }

  private onFoldStatusChange(): void {
    // Window size changed (fold/unfold/half-fold): re-measure the menu bar so
    // the drag-bar height stays correct. Draw.io needs a moment to reflow.
    setTimeout(() => {
      this.fetchMenuBarHeight();
    }, 800);
  }

  // Opens a file handed to the app from the file manager ("open with"). The uri
  // was persisted by EntryAbility; PostConfig's App.prototype.loadFile override
  // intercepts file:// and content:// uris, binds a native handle and loads them.
  private onExternalOpenUri(): void {
    const uri: string = this.externalOpenUri;
    if (uri === '' || uri === undefined) {
      return;
    }
    if (this.filePort === undefined) {
      // Wait until setupFilePort() finishes; it calls onExternalOpenUri() again.
      hilog.info(DOMAIN, TAG, 'deferring external open until file port is ready');
      return;
    }
    this.externalOpenUri = '';
    hilog.info(DOMAIN, TAG, 'dispatching external open uri: %{public}s', uri);
    const uriLiteral: string = JSON.stringify(uri);
    const js: string =
      '(function(){ var u = ' + uriLiteral + '; var t = 0; (function retry(){ ' +
      '  if (window.__ui && window.__ui.loadFile && window.__ui.editor && window.__ui.editor.graph && window.__ohosPort) { ' +
      '    window.__ui.loadFile(u); ' +
      '  } else if (t++ < 60) { setTimeout(retry, 200); } ' +
      '})(); })()';
    this.controller.runJavaScript(js, (err: Error) => {
      if (err) {
        hilog.warn(DOMAIN, TAG, 'open external file failed: %{public}s', JSON.stringify(err));
      }
    });
  }

  private fetchMenuBarHeight(attempt: number = 0): void {
    this.controller.runJavaScript(
      "(function(){ var el = document.querySelector('.geMenubar'); " +
      "return (el != null) ? el.offsetHeight : 0; })()",
      (err: Error, result: string) => {
        if (!err) {
          const h: number = parseInt(result, 10);
          if (!isNaN(h) && h > 0) {
            this.menuBarHeightVp = px2vp(h);
            // Generous drag bar so it is easy to grab, but only the menubar
            // strip actually moves the window (see the onTouch y check), so
            // the toolbar below still gets its touches.
            this.dragBarHeight = Math.max(this.menuBarHeightVp + 16, 40);
            hilog.info(DOMAIN, TAG, 'menu bar height: %{public}d px -> %{public}s vp',
              h, this.dragBarHeight.toFixed(1));
            return;
          }
        }
        if (attempt < 20) {
          setTimeout(() => {
            this.fetchMenuBarHeight(attempt + 1);
          }, 250);
        }
      });
  }

  private dragStartX: number = 0;
  private dragStartY: number = 0;
  private dragPressed: boolean = false;
  private moveStarted: boolean = false;

  private startMove(): void {
    const w: window.Window | undefined = AppStorage.get<window.Window>('windowClass');
    if (w !== undefined) {
      hilog.info(DOMAIN, TAG, 'startMove called');
      w.startMoving().catch((err: BusinessError) => {
        hilog.warn(DOMAIN, TAG, 'startMoving failed: %{public}s', JSON.stringify(err));
      });
    }
  }

  build() {
    Stack() {
      Web({ src: this.initialWebUrl, controller: this.controller })
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .fileAccess(true)
        .zoomAccess(true)
        .darkMode(WebDarkMode.Auto)
        .textZoomRatio(100)
        .onScaleChange((event: OnScaleChangeEvent) => {
          const newScale: number = event.newScale;
          const oldScale: number = this.lastPageScale;
          hilog.info(DOMAIN, TAG, 'scale change: old=%{public}s new=%{public}s',
            oldScale.toFixed(3), newScale.toFixed(3));
          if (oldScale > 0 && Math.abs(newScale - oldScale) > 0.005) {
            const ratio: number = newScale / oldScale;
            // Reset the page zoom back to 100% so only the draw.io canvas scales
            this.controller.zoom(1 / newScale);
            const js: string = `(function() {
              try {
                var ui = window.__ui;
                if (ui && ui.editor && ui.editor.graph) {
                  var g = ui.editor.graph;
                  g.zoomTo(g.view.scale * ${ratio}, false);
                }
              } catch (e) {}
            })();`;
            this.controller.runJavaScript(js);
          }
          this.lastPageScale = newScale;
        })
        .width('100%')
        .height('100%')
        .onControllerAttached(() => {
          try {
            this.controller.setWebSchemeHandler(SCHEME, this.schemeHandler);
            this.controller.registerJavaScriptProxy(this.bridge, 'ohosBridge', ['startMove']);
            // onPageEnd can be delayed/hang when external resources time out,
            // so establish the message port with retries after attach.
            setTimeout(() => {
              this.setupFilePort();
            }, 3000);
            setTimeout(() => {
              this.setupFilePort();
            }, 8000);
          } catch (err) {
            hilog.error(DOMAIN, TAG, 'web setup failed: %{public}s', JSON.stringify(err));
          }
        })
        // Window dragging is driven natively by the drag layer's onTouch/onMouse.
        .onPageEnd((event: OnPageEndEvent) => {
          hilog.info(DOMAIN, TAG, 'page loaded: %{public}s', event.url);
          this.setupFilePort();
          this.applyDeviceTitlePad();
          this.onExternalOpenUri();
          // Measure menubar height as soon as draw.io renders it (retries every 250ms).
          this.fetchMenuBarHeight(0);
        })
        .onErrorReceive((event: OnErrorReceiveEvent) => {
          let errUrl: string = '';
          try {
            errUrl = event.request.getRequestUrl();
          } catch (e) {
            // ignore
          }
          hilog.error(DOMAIN, TAG, 'page error: %{public}d %{public}s url=%{public}s',
            event.error.getErrorCode(), event.error.getErrorInfo(), errUrl);
        })

      // Transparent drag layer over the top bar area:
      // - quick click/double-click passes through (system double-click maximize works)
      // - press + move beyond threshold starts window moving
      Column()
        .width('100%')
        .height(this.dragBarHeight)
        .position({ x: 0, y: 0 })
        .hitTestBehavior(HitTestMode.Transparent)
        .onTouch((event: TouchEvent) => {
          if (event.type === TouchType.Down && event.touches.length > 0) {
            this.dragStartX = event.touches[0].x;
            this.dragStartY = event.touches[0].y;
            this.dragPressed = true;
            this.moveStarted = false;
          } else if (event.type === TouchType.Move && this.dragPressed && !this.moveStarted &&
            event.touches.length > 0 && event.touches[0].y < this.menuBarHeightVp) {
            const dx: number = event.touches[0].x - this.dragStartX;
            const dy: number = event.touches[0].y - this.dragStartY;
            if (dx * dx + dy * dy > 16) {
              this.moveStarted = true;
              this.startMove();
            }
          } else if (event.type === TouchType.Up) {
            this.dragPressed = false;
          }
        })
        .onMouse((event: MouseEvent) => {
          if (event.button === MouseButton.Left) {
            if (event.action === MouseAction.Press) {
              this.dragStartX = event.x;
              this.dragStartY = event.y;
              this.dragPressed = true;
              this.moveStarted = false;
            } else if (event.action === MouseAction.Release) {
              this.dragPressed = false;
            } else if (event.action === MouseAction.Move && this.dragPressed && !this.moveStarted) {
              const dx: number = event.x - this.dragStartX;
              const dy: number = event.y - this.dragStartY;
              if (dx * dx + dy * dy > 16) {
                this.moveStarted = true;
                this.startMove();
              }
            }
          }
        })
      // Diagram-only render Web for PDF export. Hidden when idle; briefly
      // made visible (near-transparent & non-interactive so it doesn't flash
      // white over the editor) while createPdf captures the Blink print output.
      Web({ src: 'about:blank', controller: this.pdfController })
        .visibility(this.pdfPanelVisible ? Visibility.Visible : Visibility.Hidden)
        .opacity(0.01)
        .hitTestBehavior(HitTestMode.None)
        .width('100%')
        .height('100%')
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .onControllerAttached(() => {
          try {
            this.pdfController.setWebSchemeHandler(SCHEME, this.pdfSchemeHandler);
          } catch (err) {
            hilog.error(DOMAIN, TAG, 'pdf web setup failed: %{public}s', JSON.stringify(err));
          }
        })
        .onPageEnd((event: OnPageEndEvent) => {
          if (event.url.indexOf('__ohos_pdf_export.html') >= 0 && this.pdfLoadResolve) {
            this.pdfLoadResolve();
            this.pdfLoadResolve = null;
          }
        })
    }
    .width('100%')
    .height('100%')
  }
}


